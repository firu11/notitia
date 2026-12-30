// Package backup commits the notes directory to its own git repository and syncs it with origin.
package backup

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"time"

	"notitia/internal/store"
)

// Interval is the time between backups
const Interval = 5 * time.Minute

// Enabled reports whether dir is a git repository and git is installed
func Enabled(dir string) bool {
	if _, err := os.Stat(filepath.Join(dir, ".git")); err != nil {
		return false
	}
	if _, err := exec.LookPath("git"); err != nil {
		slog.Warn("backup disabled: git is not installed")
		return false
	}
	return true
}

// Run backs up dir now, every Interval, and once more when ctx ends
func Run(ctx context.Context, dir string, notes *store.Store) {
	ticker := time.NewTicker(Interval)
	defer ticker.Stop()
	for {
		// a killed git can leave .git/index.lock behind, so git gets its own deadline instead of ctx
		sync, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
		if err := Sync(sync, dir, notes); err != nil {
			slog.Warn("backup failed", "error", err)
		}
		cancel()
		if ctx.Err() != nil {
			return
		}
		select {
		case <-ctx.Done():
		case <-ticker.C:
		}
	}
}

// Sync commits every change, fast-forwards to origin, and pushes; diverged history is left for a person to resolve
func Sync(ctx context.Context, dir string, notes *store.Store) error {
	// notes must never reach the remote unencrypted
	attr, err := git(ctx, dir, "check-attr", "filter", "--", "note.md")
	if _, keyErr := os.Stat(filepath.Join(dir, KeyFile)); err != nil || keyErr != nil || attr != "note.md: filter: notitia" {
		return errors.New("encryption is not set up; run `notitia git-filter init` in the notes directory")
	}

	branch, err := git(ctx, dir, "symbolic-ref", "--short", "HEAD")
	if err != nil {
		return err
	}

	err = notes.Exclusive(func() error {
		// leftovers of interrupted atomic writes are not notes
		if _, err := git(ctx, dir, "add", "-A", "--", ".", ":(exclude,glob)**/.notitia-*"); err != nil {
			return err
		}
		if _, err := git(ctx, dir, "diff", "--cached", "--quiet"); err == nil {
			return nil
		}
		_, err := git(ctx, dir, "commit", "-m", "Back up notes")
		return err
	})
	if err != nil {
		return err
	}

	// the network stays outside the store lock so saving never waits for the remote
	if _, err := git(ctx, dir, "fetch", "origin"); err != nil {
		return err
	}

	upstream := "origin/" + branch
	err = notes.Exclusive(func() error {
		// an empty remote has no branch yet
		if _, err := git(ctx, dir, "rev-parse", "--verify", "--quiet", upstream); err != nil {
			return nil
		}
		// --ff-only never merges, so remote changes cannot leave conflict markers in notes
		_, err := git(ctx, dir, "merge", "--ff-only", upstream)
		return err
	})
	if err != nil {
		return err
	}

	_, err = git(ctx, dir, "push", "origin", branch)
	return err
}

// credentials matches the user and token in a remote URL
var credentials = regexp.MustCompile(`://[^/@\s]+@`)

func git(ctx context.Context, dir string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	// a missing credential fails instead of waiting for a prompt
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0")
	out, err := cmd.CombinedOutput()
	out = bytes.TrimSpace(out)
	if _, ok := errors.AsType[*exec.ExitError](err); ok {
		return "", fmt.Errorf("git %s: %s", args[0], credentials.ReplaceAll(out, []byte("://***@")))
	}
	if err != nil {
		return "", fmt.Errorf("git %s: %w", args[0], err)
	}
	return string(out), nil
}
