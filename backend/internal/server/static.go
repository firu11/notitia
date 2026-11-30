package server

import (
	"io/fs"
	"net/http"
	"strings"
)

// static serves the built frontend and falls back to index.html for client routes
func static(assets fs.FS) http.Handler {
	files := http.FileServerFS(assets)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// page names cannot contain dots, so /school is the client route for school.md
		if !strings.Contains(r.URL.Path, ".") {
			http.ServeFileFS(w, r, assets, "index.html")
			return
		}
		// vite puts a content hash in every file name under /assets/
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "max-age=31536000, immutable")
		}
		files.ServeHTTP(w, r)
	})
}
