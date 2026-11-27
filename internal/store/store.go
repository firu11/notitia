package store

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"

	"notes/pkg/api"
)

const MaxSize = 4 << 20

var (
	ErrConflict = errors.New("page changed on the server; keep both versions")
	ErrPath     = errors.New("use a relative .md path without hidden, empty, or parent directories")
	ErrTooLarge = errors.New("page exceeds the 4 MiB limit")
)

type Store struct {
	root *os.Root
	mu   sync.Mutex
}

// Open opens a confined filesystem rooted at dir
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	return &Store{root: root}, nil
}

// Close closes the filesystem root
func (s *Store) Close() error { return s.root.Close() }

func valid(name string) bool {
	if !fs.ValidPath(name) || !strings.HasSuffix(name, ".md") || len(name) > 512 || strings.ContainsAny(name, "\\\x00\r\n") {
		return false
	}
	for _, part := range strings.Split(name, "/") {
		if strings.HasPrefix(part, ".") || strings.TrimSpace(part) != part {
			return false
		}
	}
	return true
}

func (s *Store) read(name string) (api.Page, error) {
	p := api.Page{Path: name}
	f, err := s.root.Open(name)
	if err != nil {
		return p, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return p, err
	}
	if !info.Mode().IsRegular() {
		return p, ErrPath
	}
	data, err := io.ReadAll(io.LimitReader(f, MaxSize+1))
	if err != nil {
		return p, err
	}
	if len(data) > MaxSize {
		return p, ErrTooLarge
	}
	if !utf8.Valid(data) {
		return p, fmt.Errorf("%s is not UTF-8", name)
	}
	sum := sha256.Sum256(data)
	p.Content, p.Revision = string(data), hex.EncodeToString(sum[:])
	return p, nil
}

// List returns markdown pages, skipping symlinks and hidden directories
func (s *Store) List() ([]api.Page, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	pages := []api.Page{}
	err := fs.WalkDir(s.root.FS(), ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if name != "." && strings.HasPrefix(d.Name(), ".") {
				return fs.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() || !valid(name) {
			return nil
		}
		p, err := s.read(name)
		if err != nil {
			return err
		}
		pages = append(pages, p)
		return nil
	})
	slices.SortFunc(pages, func(a, b api.Page) int { return strings.Compare(a.Path, b.Path) })
	return pages, err
}

// Write atomically saves a page if its revision still matches
func (s *Store) Write(p api.WritePage) (api.Page, error) {
	if !valid(p.Path) {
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
	dir := path.Dir(p.Path)
	if err := s.root.MkdirAll(dir, 0700); err != nil {
		return api.Page{}, err
	}
	tmp := path.Join(dir, ".notes-"+rand.Text())
	f, err := s.root.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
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

// Delete removes a page only when its revision matches
func (s *Store) Delete(name, revision string) error {
	if !valid(name) {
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
	return s.root.Remove(name)
}
