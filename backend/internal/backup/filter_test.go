package backup

import (
	"bytes"
	"crypto/rand"
	"strings"
	"testing"
)

func TestEncrypt(t *testing.T) {
	key := make([]byte, 64)
	rand.Read(key)
	for _, text := range []string{"", "a", "a\n", "# Title\r\n\n---\n\x80\x00\n\n" + strings.Repeat("long line ", 50)} {
		sealed := encrypt(key, "a.md", []byte(text))
		opened, err := decrypt(key, "a.md", sealed)
		if err != nil || string(opened) != text {
			t.Fatalf("round trip of %q: %q %v", text, opened, err)
		}
		if _, err := decrypt(key, "b.md", sealed); err == nil {
			t.Fatalf("%q decrypted under another path", text)
		}
	}

	// a plaintext blob from before encryption passes through
	if opened, err := decrypt(key, "a.md", []byte("plain\n")); err != nil || string(opened) != "plain\n" {
		t.Fatalf("plaintext: %q %v", opened, err)
	}

	// a file encrypted before the rename stays readable
	legacy := legacyHeader + strings.TrimPrefix(string(encrypt(key, "a.md", []byte("old"))), header)
	if opened, err := decrypt(key, "a.md", []byte(legacy)); err != nil || string(opened) != "old" {
		t.Fatalf("legacy: %q %v", opened, err)
	}

	// a repeated line looks different each time
	lines := strings.Split(string(encrypt(key, "a.md", []byte("x\n---\ny\n---\n"))), "\n")
	if lines[2] == lines[4] {
		t.Fatal("repeated line has the same ciphertext")
	}

	// inserting a line changes only that line and the one after it
	before := encrypt(key, "a.md", []byte("one\ntwo\nthree\nfour\n"))
	after := encrypt(key, "a.md", []byte("one\nnew\ntwo\nthree\nfour\n"))
	changed := 0
	for line := range strings.SplitSeq(string(after), "\n") {
		if !strings.Contains(string(before), line+"\n") {
			changed++
		}
	}
	if changed != 2 {
		t.Fatalf("insertion changed %d encrypted lines", changed)
	}

	// a changed byte is detected
	damaged := bytes.Clone(after)
	i := len(header) + 10
	damaged[i] ^= 'A' ^ 'B'
	if damaged[i] == '\n' || damaged[i] == after[i] {
		t.Fatal("bad test position")
	}
	if _, err := decrypt(key, "a.md", damaged); err == nil {
		t.Fatal("damaged file decrypted")
	}
}
