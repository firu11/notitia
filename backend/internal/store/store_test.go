package store

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"notes/internal/api"
)

func TestMarkdownLifecycle(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	p, err := s.Write(api.Page{Path: "Projects/hello.md", Content: "# Hello\n"})
	if err != nil {
		t.Fatal(err)
	}
	if p.Revision == "" {
		t.Fatal("missing revision")
	}
	if _, err := s.Write(api.Page{Path: p.Path, Content: "overwrite"}); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale write: %v", err)
	}
	pages, err := s.List()
	if err != nil || len(pages) != 2 || pages[0] != p || pages[1].Path != Index {
		t.Fatalf("list: %v %v", pages, err)
	}
	if err := s.Delete(p.Path, "stale"); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale deletion: %v", err)
	}
	if err := s.Delete(p.Path, p.Revision); err != nil {
		t.Fatal(err)
	}
	pages, err = s.List()
	if err != nil || len(pages) != 1 {
		t.Fatalf("list after delete: %v %v", pages, err)
	}
}

func TestPathConfinement(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, name := range []string{"../bad.md", "/tmp/bad.md", ".hidden.md", "a/../b.md", "a//b.md", "a\\b.md", "no.txt", "a/.hidden/b.md", "a.b.md", "a.b/c.md"} {
		if _, err := s.Write(api.Page{Path: name}); !errors.Is(err, ErrPath) {
			t.Errorf("%q: %v", name, err)
		}
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(dir, "escape")); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Write(api.Page{Path: "escape/no.md", Content: "bad"}); err == nil {
		t.Fatal("symlink escaped root")
	}
	if _, err := os.Stat(filepath.Join(outside, "no.md")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("wrote outside root")
	}
}

func TestConcurrentWrites(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var wg sync.WaitGroup
	success := make(chan bool, 2)
	for range 2 {
		wg.Go(func() {
			_, err := s.Write(api.Page{Path: "race.md", Content: "new"})
			success <- err == nil
		})
	}
	wg.Wait()
	if <-success == <-success {
		t.Fatal("exactly one concurrent creation must succeed")
	}
}

func TestExternalChanges(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	p, err := s.Write(api.Page{Path: "hello.md", Content: "original"})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, p.Path), []byte("external edit"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Write(api.Page{Path: p.Path, Content: "browser edit", Revision: p.Revision}); !errors.Is(err, ErrConflict) {
		t.Fatalf("external change was not detected: %v", err)
	}
}

func TestIndexOnlyInNewNotebook(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "mine.md"), []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if _, err := os.Stat(filepath.Join(dir, Index)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("index created in existing notebook: %v", err)
	}
}
