package server

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"notitia/internal/api"
	"notitia/internal/config"
	"notitia/internal/logging"
	"notitia/internal/store"
)

func TestAuthenticationAndAPI(t *testing.T) {
	s, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	c := config.Config{Username: "me", Password: "correct password", SecureCookie: true}
	assets := fstest.MapFS{"index.html": {Data: []byte("app")}}
	handler := New(c, s, assets)
	call := func(method, path string, body any, cookie *http.Cookie, origin string) *httptest.ResponseRecorder {
		t.Helper()
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(method, "https://notes.test"+path, bytes.NewReader(data))
		if cookie != nil {
			r.AddCookie(cookie)
		}
		r.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	if w := call("GET", "/api/health", nil, nil, ""); w.Code != 200 {
		t.Fatalf("health: %d", w.Code)
	}
	if w := call("GET", "/api/pages", nil, nil, ""); w.Code != 401 {
		t.Fatalf("anonymous access: %d", w.Code)
	}
	// successful logins do not count toward the limit
	for range failedLoginsPerHour {
		if w := call("POST", "/api/login", api.Login{Username: "me", Password: "correct password"}, nil, ""); w.Code != 200 {
			t.Fatalf("repeated login: %d %s", w.Code, w.Body)
		}
	}
	w := call("POST", "/api/login", api.Login{Username: "me", Password: "correct password"}, nil, "https://notes.test")
	if w.Code != 200 {
		t.Fatalf("login: %d %s", w.Code, w.Body)
	}
	for range failedLoginsPerHour {
		if w := call("POST", "/api/login", api.Login{Username: "me", Password: "wrong"}, nil, ""); w.Code != 401 {
			t.Fatalf("wrong password: %d", w.Code)
		}
	}
	if w := call("POST", "/api/login", api.Login{Username: "me", Password: "correct password"}, nil, ""); w.Code != 429 {
		t.Fatalf("rate limit: %d", w.Code)
	}
	cookie := w.Result().Cookies()[0]
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteStrictMode {
		t.Fatal("insecure session cookie")
	}
	if w := call("PUT", "/api/pages", api.Page{Path: "test.md", Content: "# Test"}, cookie, "https://evil.test"); w.Code != 403 {
		t.Fatalf("cross-origin mutation: %d", w.Code)
	}
	w = call("PUT", "/api/pages", api.Page{Path: "test.md", Content: "# Test"}, cookie, "https://notes.test")
	if w.Code != 200 {
		t.Fatalf("write: %d %s", w.Code, w.Body)
	}
	if w := call("PUT", "/api/pages", api.Page{Path: "test.md", Content: "stale"}, cookie, ""); w.Code != 409 {
		t.Fatalf("conflict: %d", w.Code)
	}
	if w := call("GET", "/api/pages", nil, cookie, ""); w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || strings.Contains(w.Body.String(), "content") {
		t.Fatalf("list: %d %s", w.Code, w.Body)
	}
	if w := call("GET", "/api/pages?path=test.md", nil, cookie, ""); w.Code != 200 || !strings.Contains(w.Body.String(), "# Test") {
		t.Fatalf("read: %d %s", w.Code, w.Body)
	}
	if w := call("GET", "/api/pages?path=missing.md", nil, cookie, ""); w.Code != 404 {
		t.Fatalf("read missing: %d", w.Code)
	}
	handler = New(c, s, assets)
	if w := call("GET", "/api/pages", nil, cookie, ""); w.Code != 200 {
		t.Fatalf("session after restart: %d", w.Code)
	}
	for name, value := range map[string]string{
		"tampered": "9" + cookie.Value,
		"expired":  "1." + (&Server{key: sessionKey(c)}).sign("1"),
	} {
		if w := call("GET", "/api/pages", nil, &http.Cookie{Name: cookieName, Value: value}, ""); w.Code != 401 {
			t.Fatalf("%s session: %d", name, w.Code)
		}
	}
	c.Password = "changed password"
	handler = New(c, s, assets)
	if w := call("GET", "/api/pages", nil, cookie, ""); w.Code != 401 {
		t.Fatalf("session after password change: %d", w.Code)
	}
	w = call("POST", "/api/logout", nil, nil, "")
	if w.Code != 200 || w.Result().Cookies()[0].MaxAge >= 0 {
		t.Fatalf("logout: %d", w.Code)
	}
}

func TestEvents(t *testing.T) {
	s, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	srv := httptest.NewServer(logging.AccessLog(New(config.Config{Username: "me", Password: "correct password"}, s, fstest.MapFS{})))
	defer srv.Close()

	res, err := http.Get(srv.URL + "/api/events")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("anonymous events: %d", res.StatusCode)
	}

	body, err := json.Marshal(api.Login{Username: "me", Password: "correct password"})
	if err != nil {
		t.Fatal(err)
	}
	res, err = http.Post(srv.URL+"/api/login", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 200 || len(res.Cookies()) != 1 {
		t.Fatalf("login: %d", res.StatusCode)
	}
	cookie := res.Cookies()[0]

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", srv.URL+"/api/events", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.AddCookie(cookie)
	stream, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Body.Close()
	if stream.StatusCode != 200 || stream.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("events: %d %s", stream.StatusCode, stream.Header.Get("Content-Type"))
	}
	lines := make(chan string)
	go func() {
		defer close(lines)
		sc := bufio.NewScanner(stream.Body)
		for sc.Scan() {
			lines <- sc.Text()
		}
	}()
	wait := func(want string) {
		t.Helper()
		deadline := time.After(5 * time.Second)
		for {
			select {
			case line, ok := <-lines:
				if !ok {
					t.Fatal("stream closed")
				}
				if line == want {
					return
				}
			case <-deadline:
				t.Fatalf("timed out waiting for %q", want)
			}
		}
	}
	wait(": ok")

	call := func(method, path string, payload any) *http.Response {
		t.Helper()
		data, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		req, err := http.NewRequest(method, srv.URL+path, bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		req.AddCookie(cookie)
		req.Header.Set("Origin", srv.URL)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	res = call("PUT", "/api/pages", api.Page{Path: "live.md", Content: "hello"})
	defer res.Body.Close()
	if res.StatusCode != 200 {
		t.Fatalf("write: %d", res.StatusCode)
	}
	wait("data: changed")
	var saved api.Page
	if err := json.NewDecoder(res.Body).Decode(&saved); err != nil {
		t.Fatal(err)
	}
	res = call("DELETE", "/api/pages?"+url.Values{"path": {"live.md"}, "revision": {saved.Revision}}.Encode(), nil)
	defer res.Body.Close()
	if res.StatusCode != 200 {
		t.Fatalf("delete: %d", res.StatusCode)
	}
	wait("data: changed")
}

func TestPageURLsServeApp(t *testing.T) {
	assets := fstest.MapFS{"index.html": {Data: []byte("app")}, "assets/app.js": {Data: []byte("js")}}
	handler := New(config.Config{Password: "p"}, nil, assets)
	for path, want := range map[string]string{"/school.md": "app", "/Projects/Idea%20one.md": "app", "/v1.2.md": "app", "/assets/app.js.md": "app", "/school": "app", "/": "app", "/assets": "app", "/assets/app.js": "js"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 200 || w.Body.String() != want {
			t.Fatalf("%s: %d %q", path, w.Code, w.Body)
		}
		// only hashed assets may be cached; the app shell must update on deploy
		if immutable := strings.Contains(w.Header().Get("Cache-Control"), "immutable"); immutable != (want == "js") {
			t.Fatalf("%s: Cache-Control %q", path, w.Header().Get("Cache-Control"))
		}
	}
}

func TestSharedPages(t *testing.T) {
	s, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, p := range []api.Page{
		{Path: "public.md", Content: "---\nshare: 0123456789abcdef\n---\n# Hello\n"},
		{Path: "windows.md", Content: "---\r\nshare: 0123456789abcdef\r\n---\r\n# Hello\r\n"},
		{Path: "weak.md", Content: "---\nshare: true\n---\nsecret\n"},
		{Path: "private.md", Content: "secret\n"},
	} {
		if _, err := s.Write(p); err != nil {
			t.Fatal(err)
		}
	}
	handler := New(config.Config{Password: "p"}, s, fstest.MapFS{})
	get := func(path, id string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", "/api/share?"+url.Values{"path": {path}, "id": {id}}.Encode(), nil))
		return w
	}
	w := get("public.md", "0123456789abcdef")
	var p api.Page
	if err := json.NewDecoder(w.Body).Decode(&p); err != nil || w.Code != 200 || p.Content != "# Hello\n" || p.Revision != "" {
		t.Fatalf("shared page: %d %+v", w.Code, p)
	}
	if w := get("windows.md", "0123456789abcdef"); w.Code != 200 || !strings.Contains(w.Body.String(), `"content":"# Hello\r\n"`) {
		t.Fatalf("shared page with CRLF: %d %s", w.Code, w.Body)
	}
	for _, c := range [][2]string{{"public.md", "0123456789abcdeX"}, {"public.md", ""}, {"weak.md", "true"}, {"private.md", ""}, {"missing.md", "0123456789abcdef"}, {"../x.md", ""}} {
		if w := get(c[0], c[1]); w.Code != 404 {
			t.Fatalf("%v: %d", c, w.Code)
		}
	}
}
