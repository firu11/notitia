package backup

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"notitia/internal/api"
	"notitia/internal/store"
)

// TestMain lets git run this test binary as the encryption filter that Init configures
func TestMain(m *testing.M) {
	if len(os.Args) > 1 && os.Args[1] == "git-filter" {
		if err := Filter(os.Args[2:], os.Stdin, os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func run(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v: %s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

func TestSync(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	remote, data, other := t.TempDir(), t.TempDir(), t.TempDir()
	run(t, remote, "init", "--bare", "-b", "main")
	run(t, data, "init", "-b", "main")
	run(t, data, "config", "user.name", "notitia")
	run(t, data, "config", "user.email", "notitia@localhost")
	run(t, data, "remote", "add", "origin", remote)
	if !Enabled(data) {
		t.Fatal("backup not enabled for a git repository")
	}

	notes, err := store.Open(data)
	if err != nil {
		t.Fatal(err)
	}
	defer notes.Close()
	if err := Sync(t.Context(), data, notes); err == nil {
		t.Fatal("sync without encryption succeeded")
	}
	if err := Init(data); err != nil {
		t.Fatal(err)
	}

	page, err := notes.Write(api.Page{Path: "a.md", Content: "local\n"})
	if err != nil {
		t.Fatal(err)
	}
	// a leftover temp file must stay out of the backup
	if err := os.WriteFile(filepath.Join(data, ".notitia-tmp"), nil, 0o600); err != nil {
		t.Fatal(err)
	}

	if err := Sync(t.Context(), data, notes); err != nil {
		t.Fatal(err)
	}
	if files := run(t, remote, "ls-tree", "--name-only", "main"); files != ".gitattributes\na.md" {
		t.Fatalf("pushed files: %q", files)
	}
	if blob := run(t, remote, "show", "main:a.md"); !strings.HasPrefix(blob, header) || strings.Contains(blob, "local") {
		t.Fatalf("pushed page is not encrypted: %q", blob)
	}
	if err := Sync(t.Context(), data, notes); err != nil {
		t.Fatalf("sync without changes: %v", err)
	}
	if count := run(t, remote, "rev-list", "--count", "main"); count != "1" {
		t.Fatalf("commits: %s", count)
	}

	// a change pushed from another clone with the same key fast-forwards into the notes
	run(t, other, "init", "-q", "-b", "main")
	if err := os.WriteFile(filepath.Join(other, KeyFile), must(os.ReadFile(filepath.Join(data, KeyFile))), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := Init(other); err != nil {
		t.Fatal(err)
	}
	// the restore steps from the README; -f replaces the .gitattributes Init wrote
	run(t, other, "remote", "add", "origin", remote)
	run(t, other, "fetch", "-q", "origin")
	run(t, other, "checkout", "-q", "-f", "-B", "main", "origin/main")
	if content := must(os.ReadFile(filepath.Join(other, "a.md"))); string(content) != "local\n" {
		t.Fatalf("decrypted clone: %q", content)
	}
	if err := os.WriteFile(filepath.Join(other, "a.md"), []byte("remote\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	run(t, other, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "-am", "edit")
	run(t, other, "push", "-q")
	if err := Sync(t.Context(), data, notes); err != nil {
		t.Fatal(err)
	}
	page, err = notes.Read("a.md")
	if err != nil || page.Content != "remote\n" {
		t.Fatalf("fast-forwarded page: %q %v", page.Content, err)
	}

	// diverged history fails and leaves both sides alone
	if err := os.WriteFile(filepath.Join(other, "a.md"), []byte("remote again\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	run(t, other, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "-am", "edit again")
	run(t, other, "push", "-q")
	if _, err := notes.Write(api.Page{Path: "a.md", Content: "local again\n", Revision: page.Revision}); err != nil {
		t.Fatal(err)
	}
	if err := Sync(t.Context(), data, notes); err == nil {
		t.Fatal("diverged sync succeeded")
	}
	page, err = notes.Read("a.md")
	if err != nil || page.Content != "local again\n" {
		t.Fatalf("diverged page: %q %v", page.Content, err)
	}
	run(t, other, "pull", "-q")
	if content := must(os.ReadFile(filepath.Join(other, "a.md"))); string(content) != "remote again\n" {
		t.Fatalf("remote page: %q", content)
	}
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}
