package server

import (
	"crypto/subtle"
	"net/http"
	"strings"

	"notitia/internal/api"
)

// short share values such as "true" would make public links guessable
const minShareID = 16

// sharedPage returns one page without login if its frontmatter has a matching share ID
func (s *Server) sharedPage(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	p, err := s.store.Read(q.Get("path"))
	share, body := frontmatter(p.Content)
	// one answer for every failure, so links cannot probe which pages exist
	if err != nil || len(share) < minShareID || subtle.ConstantTimeCompare([]byte(share), []byte(q.Get("id"))) != 1 {
		fail(w, http.StatusNotFound, "page not found")
		return
	}
	reply(w, api.Page{Path: p.Path, Content: body})
}

// frontmatter returns the first share value of a leading YAML block and the Markdown after it
func frontmatter(content string) (share, body string) {
	nl := "\n"
	if strings.HasPrefix(content, "---\r\n") {
		nl = "\r\n"
	}
	rest, ok := strings.CutPrefix(content, "---"+nl)
	if !ok {
		return "", content
	}
	meta, body, ok := strings.Cut(rest, nl+"---"+nl)
	if !ok {
		return "", content
	}
	for line := range strings.Lines(meta) {
		if v, ok := strings.CutPrefix(line, "share:"); ok && share == "" {
			share = strings.Trim(strings.TrimSpace(v), `"'`)
		}
	}
	return share, body
}
