package server

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"time"

	"notes/internal/api"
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
	// compare both so timing does not reveal which one is wrong
	userOK := equal(login.Username, s.config.Username)
	passwordOK := equal(login.Password, s.config.Password)
	if !userOK || !passwordOK {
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

// equal compares secrets in constant time
func equal(a, b string) bool {
	x, y := sha256.Sum256([]byte(a)), sha256.Sum256([]byte(b))
	return subtle.ConstantTimeCompare(x[:], y[:]) == 1
}
