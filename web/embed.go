package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var files embed.FS

// Assets returns the compiled browser application
func Assets() fs.FS {
	assets, err := fs.Sub(files, "dist")
	if err != nil {
		panic(err)
	}
	return assets
}
