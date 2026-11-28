package server

import (
	"io/fs"
	"net/http"
	"strings"
)

// static serves the embedded frontend and falls back to index.html for client routes
func static(assets fs.FS) http.Handler {
	files := http.FileServerFS(assets)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// page names cannot contain dots, so /school is the client route for school.md
		if !strings.Contains(r.URL.Path, ".") {
			http.ServeFileFS(w, r, assets, "index.html")
			return
		}
		files.ServeHTTP(w, r)
	})
}
