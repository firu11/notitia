package server

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"time"

	"notes/pkg/api"

	"golang.org/x/crypto/bcrypt"
)

const (
	cookieName      = "notes_session"
	sessionLifetime = 30 * 24 * time.Hour
	maxSessions     = 256
	loginsPerMinute = 20
)

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	if !s.allowLogin() {
		w.Header().Set("Retry-After", "60")
		fail(w, http.StatusTooManyRequests, "too many login attempts; wait a minute")
		return
	}
	var login api.Login
	if !decode(w, r, &login, 4096) {
		return
	}
	err := bcrypt.CompareHashAndPassword([]byte(s.config.PasswordHash), []byte(login.Password))
	got, want := sha256.Sum256([]byte(login.Username)), sha256.Sum256([]byte(s.config.Username))
	if err != nil || subtle.ConstantTimeCompare(got[:], want[:]) != 1 {
		fail(w, http.StatusUnauthorized, "incorrect username or password")
		return
	}

	token := rand.Text()
	s.mu.Lock()
	defer s.mu.Unlock()
	for t, expiry := range s.sessions {
		if time.Now().After(expiry) {
			delete(s.sessions, t)
		}
	}
	if len(s.sessions) >= maxSessions {
		fail(w, http.StatusTooManyRequests, "too many active sessions")
		return
	}
	s.sessions[token] = time.Now().Add(sessionLifetime)
	s.setCookie(w, token, int(sessionLifetime.Seconds()))
	reply(w, struct{}{})
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	cookie, _ := r.Cookie(cookieName)
	s.mu.Lock()
	delete(s.sessions, cookie.Value)
	s.mu.Unlock()
	s.setCookie(w, "", -1)
	reply(w, struct{}{})
}

// authorized rejects requests without a live session
func (s *Server) authorized(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie(cookieName)
		if err != nil {
			fail(w, http.StatusUnauthorized, "sign in to sync")
			return
		}
		s.mu.Lock()
		expiry, ok := s.sessions[cookie.Value]
		s.mu.Unlock()
		if !ok || time.Now().After(expiry) {
			fail(w, http.StatusUnauthorized, "sign in to sync")
			return
		}
		next(w, r)
	}
}

func (s *Server) allowLogin() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if time.Since(s.window) > time.Minute {
		s.window, s.logins = time.Now(), 0
	}
	s.logins++
	return s.logins <= loginsPerMinute
}

func (s *Server) setCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   s.config.SecureCookie,
		SameSite: http.SameSiteStrictMode,
	})
}
