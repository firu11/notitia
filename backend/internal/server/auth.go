package server

import (
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"net/http"
	"strconv"
	"strings"
	"time"

	"notitia/internal/api"
	"notitia/internal/config"
)

const (
	cookieName          = "notes_session"
	sessionLifetime     = 30 * 24 * time.Hour
	failedLoginsPerHour = 10
)

// sessionKey derives the cookie signing key, so changing credentials ends all sessions
func sessionKey(c config.Config) []byte {
	// slow derivation keeps a leaked cookie from being a fast password oracle
	key, err := pbkdf2.Key(sha256.New, c.Password, []byte("notes session "+c.Username), 600_000, 32)
	if err != nil {
		panic(err)
	}
	return key
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	if wait := s.allowLogin(); wait > 0 {
		minutes := int(wait.Minutes()) + 1
		w.Header().Set("Retry-After", strconv.Itoa(minutes*60))
		fail(w, http.StatusTooManyRequests, "too many login attempts; try again in "+strconv.Itoa(minutes)+" min")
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
	s.refundLogin()

	expiry := strconv.FormatInt(time.Now().Add(sessionLifetime).Unix(), 10)
	s.setCookie(w, expiry+"."+s.sign(expiry), int(sessionLifetime.Seconds()))
	reply(w, struct{}{})
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	s.setCookie(w, "", -1)
	reply(w, struct{}{})
}

// authorized rejects requests without a valid session cookie
func (s *Server) authorized(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.validSession(r) {
			fail(w, http.StatusUnauthorized, "sign in to sync")
			return
		}
		next(w, r)
	}
}

// validSession checks the cookie signature and expiry
func (s *Server) validSession(r *http.Request) bool {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return false
	}
	expiry, mac, ok := strings.Cut(cookie.Value, ".")
	if !ok || !hmac.Equal([]byte(mac), []byte(s.sign(expiry))) {
		return false
	}
	unix, err := strconv.ParseInt(expiry, 10, 64)
	return err == nil && time.Now().Unix() < unix
}

func (s *Server) sign(expiry string) string {
	m := hmac.New(sha256.New, s.key)
	m.Write([]byte(expiry))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// allowLogin reserves an attempt up front, so concurrent guesses cannot exceed the limit.
// It returns how long to wait when the limit is reached, or zero.
func (s *Server) allowLogin() time.Duration {
	s.mu.Lock()
	defer s.mu.Unlock()
	if time.Since(s.window) > time.Hour {
		s.window, s.logins = time.Now(), 0
	}
	if s.logins >= failedLoginsPerHour {
		return time.Hour - time.Since(s.window)
	}
	s.logins++
	return 0
}

// refundLogin returns the reserved attempt, so only failed logins count
func (s *Server) refundLogin() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.logins > 0 {
		s.logins--
	}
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
