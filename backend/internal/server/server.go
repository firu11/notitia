package server

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"notitia/internal/api"
	"notitia/internal/config"
	"notitia/internal/store"
)

const contentSecurityPolicy = "default-src 'self'; " +
	"style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' https: data:; " +
	"object-src 'none'; " +
	"base-uri 'none'; " +
	"frame-ancestors 'none'; " +
	"form-action 'self'"

type Server struct {
	config config.Config
	store  *store.Store

	key []byte

	mu     sync.Mutex
	logins int
	window time.Time
	hub    hub
}

// New returns the application handler
func New(c config.Config, st *store.Store, assets fs.FS) http.Handler {
	s := &Server{config: c, store: st, key: sessionKey(c)}

	csrf := http.NewCrossOriginProtection()
	csrf.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fail(w, http.StatusForbidden, "cross-origin request denied")
	}))

	return secureHeaders(csrf.Handler(s.routes(assets)))
}

func secureHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Security-Policy", contentSecurityPolicy)
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet, noimageindex")
		next.ServeHTTP(w, r)
	})
}

// getPages returns one page when path is set, otherwise every page's revision
func (s *Server) getPages(w http.ResponseWriter, r *http.Request) {
	if name := r.URL.Query().Get("path"); name != "" {
		p, err := s.store.Read(name)
		if err != nil {
			storeError(w, err)
			return
		}
		reply(w, p)
		return
	}
	pages, err := s.store.List()
	if err != nil {
		storeError(w, err)
		return
	}
	reply(w, pages)
}

func (s *Server) writePage(w http.ResponseWriter, r *http.Request) {
	var p api.Page
	// JSON escaping can grow content up to six times
	if !decode(w, r, &p, 6*store.MaxSize+4096) {
		return
	}

	p, err := s.store.Write(p)
	if err != nil {
		storeError(w, err)
		return
	}
	s.hub.publish()
	reply(w, p)
}

func (s *Server) deletePage(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if err := s.store.Delete(q.Get("path"), q.Get("revision")); err != nil {
		storeError(w, err)
		return
	}
	s.hub.publish()
	reply(w, struct{}{})
}

func storeError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrConflict):
		fail(w, http.StatusConflict, err.Error())
	case errors.Is(err, store.ErrPath), errors.Is(err, store.ErrTooLarge), errors.Is(err, store.ErrEncoding):
		fail(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, fs.ErrNotExist):
		fail(w, http.StatusNotFound, "page not found")
	default:
		slog.Error("store", "error", err)
		fail(w, http.StatusInternalServerError, "could not access notes on disk")
	}
}

func decode(w http.ResponseWriter, r *http.Request, v any, limit int64) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		fail(w, http.StatusBadRequest, "invalid or oversized JSON request")
		return false
	}
	return true
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(api.Error{Message: message})
}
