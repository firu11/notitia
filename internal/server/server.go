package server

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"sync"
	"time"

	"notes/internal/config"
	"notes/internal/store"
	"notes/pkg/api"

	"golang.org/x/crypto/bcrypt"
)

type Server struct {
	config   config.Config
	store    *store.Store
	mu       sync.Mutex
	sessions map[string]time.Time
	attempts int
	window   time.Time
}

// New builds the application handler
func New(c config.Config, s *store.Store, assets fs.FS) http.Handler {
	app := &Server{config: c, store: s, sessions: make(map[string]time.Time)}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/login", app.login)
	mux.HandleFunc("POST /api/logout", app.protect(app.logout))
	mux.HandleFunc("GET /api/pages", app.protect(app.list))
	mux.HandleFunc("PUT /api/pages", app.protect(app.write))
	mux.HandleFunc("DELETE /api/pages", app.protect(app.delete))
	mux.HandleFunc("GET /api/", func(w http.ResponseWriter, r *http.Request) { fail(w, 404, "not found") })
	mux.Handle("GET /", http.FileServerFS(assets))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			origin := r.Header.Get("Origin")
			if origin != "" {
				u, err := url.Parse(origin)
				if err != nil || u.Host != r.Host || (u.Scheme != "https" && u.Scheme != "http") {
					fail(w, 403, "cross-origin request denied")
					return
				}
			}
			if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
				fail(w, 403, "cross-site request denied")
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}

func reply(w http.ResponseWriter, code int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		slog.Debug("write response", "error", err)
	}
}

func fail(w http.ResponseWriter, code int, message string) {
	reply(w, code, api.Error{Message: message})
}

func decode(w http.ResponseWriter, r *http.Request, value any, limit int64) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(value); err != nil {
		fail(w, 400, "invalid or oversized JSON request")
		return false
	}
	if err := d.Decode(new(any)); err != io.EOF {
		fail(w, 400, "expected one JSON value")
		return false
	}
	return true
}

func (s *Server) cookie(w http.ResponseWriter, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: "notes_session", Value: value, Path: "/", MaxAge: age, HttpOnly: true, Secure: s.config.SecureCookie, SameSite: http.SameSiteStrictMode})
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	if time.Since(s.window) > time.Minute {
		s.window, s.attempts = time.Now(), 0
	}
	s.attempts++
	limited := s.attempts > 20
	s.mu.Unlock()
	if limited {
		w.Header().Set("Retry-After", "60")
		fail(w, 429, "too many login attempts; wait a minute")
		return
	}
	var login api.Login
	if !decode(w, r, &login, 4096) {
		return
	}
	err := bcrypt.CompareHashAndPassword([]byte(s.config.PasswordHash), []byte(login.Password))
	a, b := sha256.Sum256([]byte(login.Username)), sha256.Sum256([]byte(s.config.Username))
	if err != nil || subtle.ConstantTimeCompare(a[:], b[:]) != 1 {
		fail(w, 401, "incorrect username or password")
		return
	}
	token := rand.Text()
	s.mu.Lock()
	for key, expiry := range s.sessions {
		if time.Now().After(expiry) {
			delete(s.sessions, key)
		}
	}
	if len(s.sessions) >= 256 {
		s.mu.Unlock()
		fail(w, 429, "too many active sessions")
		return
	}
	s.sessions[token] = time.Now().Add(30 * 24 * time.Hour)
	s.mu.Unlock()
	s.cookie(w, token, 30*24*60*60)
	reply(w, 200, struct{}{})
}

func (s *Server) protect(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie("notes_session")
		if err != nil {
			fail(w, 401, "sign in to sync")
			return
		}
		s.mu.Lock()
		expiry, ok := s.sessions[cookie.Value]
		s.mu.Unlock()
		if !ok || time.Now().After(expiry) {
			fail(w, 401, "sign in to sync")
			return
		}
		next(w, r)
	}
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	cookie, _ := r.Cookie("notes_session")
	s.mu.Lock()
	delete(s.sessions, cookie.Value)
	s.mu.Unlock()
	s.cookie(w, "", -1)
	reply(w, 200, struct{}{})
}

func storeError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrConflict):
		fail(w, 409, err.Error())
	case errors.Is(err, store.ErrPath), errors.Is(err, store.ErrTooLarge):
		fail(w, 400, err.Error())
	case errors.Is(err, fs.ErrNotExist):
		fail(w, 404, "page not found")
	default:
		slog.Error("filesystem operation", "error", err)
		fail(w, 500, "could not access notes on disk")
	}
}

func (s *Server) list(w http.ResponseWriter, r *http.Request) {
	pages, err := s.store.List()
	if err != nil {
		storeError(w, err)
		return
	}
	reply(w, 200, pages)
}

func (s *Server) write(w http.ResponseWriter, r *http.Request) {
	var input api.WritePage
	if !decode(w, r, &input, 6*store.MaxSize+4096) {
		return
	}
	p, err := s.store.Write(input)
	if err != nil {
		storeError(w, err)
		return
	}
	reply(w, 200, p)
}

func (s *Server) delete(w http.ResponseWriter, r *http.Request) {
	if err := s.store.Delete(r.URL.Query().Get("path"), r.URL.Query().Get("revision")); err != nil {
		storeError(w, err)
		return
	}
	reply(w, 200, struct{}{})
}
