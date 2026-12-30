package store

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"notitia/internal/api"
)

// MaxSize is the largest page in bytes
const MaxSize = 4 << 20

// Index is the default page every notebook starts with
const Index = "index.md"

var (
	ErrConflict = errors.New("page changed on the server; keep both versions")
	ErrEncoding = errors.New("page is not UTF-8")
	ErrPath     = errors.New("use a relative .md path without hidden or empty directories")
	ErrTooLarge = errors.New("page exceeds the 4 MiB limit")
)

// Store keeps Markdown pages inside one directory
type Store struct {
	root *os.Root
	mu   sync.Mutex
	// revisions caches hashes so listing only reads files whose size or mtime changed
	revisions map[string]revision
}

type revision struct {
	size     int64
	modified time.Time
	hash     string
}

// Open opens a store confined to dir
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	s := &Store{root: root}
	entries, err := fs.ReadDir(root.FS(), ".")
	if err == nil && len(entries) == 0 {
		// only a brand-new notebook gets the index page
		_, err = s.Write(api.Page{Path: Index, Content: "# Index\n"})
	}
	if err != nil {
		root.Close()
		return nil, err
	}
	return s, nil
}

// Close closes the store
func (s *Store) Close() error { return s.root.Close() }

// Exclusive runs fn while no page is being written; pages fn changes are read again
func (s *Store) Exclusive(fn func() error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.revisions = nil
	return fn()
}

// List returns every page's path and revision sorted by path, skipping symlinks and hidden entries
func (s *Store) List() ([]api.PageInfo, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	pages := []api.PageInfo{}
	seen := map[string]revision{}
	err := fs.WalkDir(s.root.FS(), ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && name != "." && strings.HasPrefix(d.Name(), ".") {
			return fs.SkipDir
		}
		if !d.Type().IsRegular() || !validPath(name) {
			return nil
		}
		info, err := d.Info()
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		if r, ok := s.revisions[name]; ok && r.size == info.Size() && r.modified.Equal(info.ModTime()) {
			seen[name] = r
			if r.hash != "" {
				pages = append(pages, api.PageInfo{Path: name, Revision: r.hash})
			}
			return nil
		}
		// a change between Info and read leaves an old mtime here, so the next list reads again
		r := revision{size: info.Size(), modified: info.ModTime()}
		p, err := s.read(name)
		// one unusable file must not stop sync for the whole notebook; an empty hash remembers to skip it
		if errors.Is(err, ErrTooLarge) || errors.Is(err, ErrEncoding) {
			slog.Warn("skipping page", "path", name, "error", err)
			seen[name] = r
			return nil
		}
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		r.hash = p.Revision
		seen[name] = r
		pages = append(pages, api.PageInfo{Path: p.Path, Revision: p.Revision})
		return nil
	})
	if err == nil {
		s.revisions = seen
	}
	slices.SortFunc(pages, func(a, b api.PageInfo) int { return strings.Compare(a.Path, b.Path) })
	return pages, err
}

// Write atomically saves a page if its revision still matches the disk
func (s *Store) Write(p api.Page) (api.Page, error) {
	if !validPath(p.Path) {
		return api.Page{}, ErrPath
	}
	if len(p.Content) > MaxSize {
		return api.Page{}, ErrTooLarge
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	old, err := s.read(p.Path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return api.Page{}, err
	}
	if old.Revision != p.Revision {
		return api.Page{}, ErrConflict
	}
	// a coarse mtime could otherwise match the old file
	delete(s.revisions, p.Path)

	dir := path.Dir(p.Path)
	if err := s.root.MkdirAll(dir, 0o700); err != nil {
		return api.Page{}, err
	}
	tmp := path.Join(dir, ".notitia-"+rand.Text())
	f, err := s.root.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return api.Page{}, err
	}
	defer s.root.Remove(tmp)
	defer f.Close()
	if _, err := io.WriteString(f, p.Content); err != nil {
		return api.Page{}, err
	}
	if err := f.Sync(); err != nil {
		return api.Page{}, err
	}
	if err := f.Close(); err != nil {
		return api.Page{}, err
	}
	if err := s.root.Rename(tmp, p.Path); err != nil {
		return api.Page{}, err
	}
	return s.read(p.Path)
}

// Delete removes a page if its revision still matches the disk
func (s *Store) Delete(name, revision string) error {
	if !validPath(name) {
		return ErrPath
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	p, err := s.read(name)
	if err != nil {
		return err
	}
	if p.Revision != revision {
		return ErrConflict
	}
	if err := s.root.Remove(name); err != nil {
		return err
	}
	delete(s.revisions, name)
	// drop folders the page leaves empty; Remove refuses any that still hold files
	for dir := path.Dir(name); dir != "."; dir = path.Dir(dir) {
		if s.root.Remove(dir) != nil {
			break
		}
	}
	return nil
}

// Read returns one page
func (s *Store) Read(name string) (api.Page, error) {
	if !validPath(name) {
		return api.Page{}, ErrPath
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.read(name)
}

func (s *Store) read(name string) (api.Page, error) {
	f, err := s.root.Open(name)
	if err != nil {
		return api.Page{}, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return api.Page{}, err
	}
	if !info.Mode().IsRegular() {
		return api.Page{}, ErrPath
	}
	data, err := io.ReadAll(io.LimitReader(f, MaxSize+1))
	if err != nil {
		return api.Page{}, err
	}
	if len(data) > MaxSize {
		return api.Page{}, ErrTooLarge
	}
	if !utf8.Valid(data) {
		return api.Page{}, ErrEncoding
	}
	sum := sha256.Sum256(data)
	return api.Page{Path: name, Content: string(data), Revision: hex.EncodeToString(sum[:])}, nil
}

func validPath(name string) bool {
	if len(name) > 512 || !strings.HasSuffix(name, ".md") || !fs.ValidPath(name) || strings.ContainsAny(name, "\\\x00\r\n") {
		return false
	}
	for part := range strings.SplitSeq(name, "/") {
		// hidden names stay private to other tools, like the .notitia- temp files
		if strings.TrimSpace(part) != part || strings.HasPrefix(part, ".") {
			return false
		}
	}
	return true
}
