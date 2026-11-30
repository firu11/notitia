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
		// built files never end in .md, so page URLs such as /school.md cannot collide with them;
		// anything else that is not a file, including old /school links, also opens the app
		if info, err := fs.Stat(assets, strings.TrimPrefix(r.URL.Path, "/")); err != nil || info.IsDir() {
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
