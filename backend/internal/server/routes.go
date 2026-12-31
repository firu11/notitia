package server

import (
	"io/fs"
	"net/http"
)

func (s *Server) routes(assets fs.FS) *http.ServeMux {
	mux := http.NewServeMux()

	// authentication
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/logout", s.logout)

	// pages
	mux.HandleFunc("GET /api/events", s.authorized(s.events))
	mux.HandleFunc("GET /api/pages", s.authorized(s.getPages))
	mux.HandleFunc("PUT /api/pages", s.authorized(s.writePage))
	mux.HandleFunc("DELETE /api/pages", s.authorized(s.deletePage))

	// public read-only links
	mux.HandleFunc("GET /api/share", s.sharedPage)

	// liveness for the deployment health check
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("healthy!"))
	})

	// unknown API routes must not fall through to the frontend
	mux.HandleFunc("GET /api/", func(w http.ResponseWriter, r *http.Request) {
		fail(w, http.StatusNotFound, "not found")
	})

	// frontend
	mux.Handle("GET /", static(assets))

	return mux
}
