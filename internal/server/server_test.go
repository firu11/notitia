package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"notes/internal/config"
	"notes/internal/store"
	"notes/pkg/api"

	"golang.org/x/crypto/bcrypt"
)

func TestAuthenticationAndAPI(t *testing.T) {
	s, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	hash, err := bcrypt.GenerateFromPassword([]byte("correct password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	handler := New(config.Config{Username: "me", PasswordHash: string(hash), SecureCookie: true}, s, fstest.MapFS{"index.html": {Data: []byte("app")}})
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
	if w := call("GET", "/api/pages", nil, nil, ""); w.Code != 401 {
		t.Fatalf("anonymous access: %d", w.Code)
	}
	if w := call("POST", "/api/login", api.Login{Username: "me", Password: "wrong"}, nil, ""); w.Code != 401 {
		t.Fatalf("wrong password: %d", w.Code)
	}
	w := call("POST", "/api/login", api.Login{Username: "me", Password: "correct password"}, nil, "https://notes.test")
	if w.Code != 200 {
		t.Fatalf("login: %d %s", w.Code, w.Body)
	}
	cookie := w.Result().Cookies()[0]
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteStrictMode {
		t.Fatal("insecure session cookie")
	}
	if w := call("PUT", "/api/pages", api.WritePage{Path: "test.md", Content: "# Test"}, cookie, "https://evil.test"); w.Code != 403 {
		t.Fatalf("cross-origin mutation: %d", w.Code)
	}
	w = call("PUT", "/api/pages", api.WritePage{Path: "test.md", Content: "# Test"}, cookie, "https://notes.test")
	if w.Code != 200 {
		t.Fatalf("write: %d %s", w.Code, w.Body)
	}
	if w := call("PUT", "/api/pages", api.WritePage{Path: "test.md", Content: "stale"}, cookie, ""); w.Code != 409 {
		t.Fatalf("conflict: %d", w.Code)
	}
	if w := call("GET", "/api/pages", nil, cookie, ""); w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("list: %d", w.Code)
	}
	if w := call("POST", "/api/logout", nil, cookie, ""); w.Code != 200 {
		t.Fatalf("logout: %d", w.Code)
	}
	if w := call("GET", "/api/pages", nil, cookie, ""); w.Code != 401 {
		t.Fatalf("revoked session: %d", w.Code)
	}
}
