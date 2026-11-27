// Package api defines the wire types shared with the browser through tygo
package api

type Page struct {
	Path     string `json:"path"`
	Content  string `json:"content"`
	Revision string `json:"revision"`
}

type WritePage struct {
	Path     string `json:"path"`
	Content  string `json:"content"`
	Revision string `json:"revision"`
}

type Login struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type Error struct {
	Message string `json:"message"`
}
