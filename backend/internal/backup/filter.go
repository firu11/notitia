package backup

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// KeyFile holds the backup key inside the repository's .git directory, so it is never committed
const KeyFile = ".git/notitia-backup.key"

// header marks an encrypted file; blobs without it pass through smudge unchanged
const header = "notitia-encrypted-v1"

// legacyHeader marks files encrypted before the rename to Notitia
const legacyHeader = "notes-encrypted-v1"

const attributes = "* filter=notitia\n.gitattributes !filter\n"

var errDecrypt = errors.New("cannot decrypt backup; wrong key or damaged file")

// Filter runs the git-filter command: init, clean <path>, or smudge <path>
func Filter(args []string, in io.Reader, out io.Writer) error {
	if len(args) == 1 && args[0] == "init" {
		return Init(".")
	}
	if len(args) != 2 || (args[0] != "clean" && args[0] != "smudge") {
		return errors.New("usage: notitia git-filter init | clean <path> | smudge <path>")
	}
	key, err := readKey(".")
	if err != nil {
		return err
	}
	data, err := io.ReadAll(in)
	if err != nil {
		return err
	}
	if args[0] == "clean" {
		_, err = out.Write(encrypt(key, args[1], data))
		return err
	}
	data, err = decrypt(key, args[1], data)
	if err != nil {
		return fmt.Errorf("%s: %w", args[1], err)
	}
	_, err = out.Write(data)
	return err
}

// Init sets up encryption in the repository at dir, keeping an existing key and .gitattributes
func Init(dir string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}

	key := make([]byte, 64)
	rand.Read(key)
	if err := create(filepath.Join(dir, KeyFile), hex.EncodeToString(key)+"\n"); err != nil {
		return err
	}
	if err := create(filepath.Join(dir, ".gitattributes"), attributes); err != nil {
		return err
	}

	// required makes git fail rather than store a note unencrypted
	for name, value := range map[string]string{
		"filter.notitia.clean":    fmt.Sprintf("'%s' git-filter clean %%f", exe),
		"filter.notitia.smudge":   fmt.Sprintf("'%s' git-filter smudge %%f", exe),
		"filter.notitia.required": "true",
	} {
		if _, err := git(context.Background(), dir, "config", name, value); err != nil {
			return err
		}
	}
	return nil
}

// create writes a new file, leaving an existing one alone
func create(name, content string) error {
	f, err := os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if errors.Is(err, os.ErrExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer f.Close()

	if _, err := f.WriteString(content); err != nil {
		return err
	}
	return f.Close()
}

func readKey(dir string) ([]byte, error) {
	text, err := os.ReadFile(filepath.Join(dir, KeyFile))
	if err != nil {
		return nil, err
	}
	key, err := hex.DecodeString(string(bytes.TrimSpace(text)))
	if err != nil || len(key) != 64 {
		return nil, fmt.Errorf("%s must hold 64 hex-encoded bytes", KeyFile)
	}
	return key, nil
}

// encrypt seals each line on its own so git stores small deltas; a line's path and
// predecessor go into its synthetic IV, so a repeated line like --- looks different each time
func encrypt(key []byte, path string, data []byte) []byte {
	out := []byte(header + "\n")
	var prev []byte
	for i, line := range bytes.Split(data, []byte("\n")) {
		iv := lineIV(key, path, i == 0, prev, line)
		sealed := append(iv[:16:16], pad(line)...)
		xor(key, iv, sealed[len(iv):])
		out = base64.StdEncoding.AppendEncode(out, sealed)
		out = append(out, '\n')
		prev = line
	}
	return out
}

func decrypt(key []byte, path string, data []byte) ([]byte, error) {
	rest, ok := bytes.CutPrefix(data, []byte(header+"\n"))
	if !ok {
		rest, ok = bytes.CutPrefix(data, []byte(legacyHeader+"\n"))
	}
	if !ok {
		// blobs committed before encryption stay readable
		return data, nil
	}
	var out, prev []byte
	for i, encoded := range bytes.Split(bytes.TrimSuffix(rest, []byte("\n")), []byte("\n")) {
		sealed, err := base64.StdEncoding.Strict().AppendDecode(nil, encoded)
		if err != nil || len(sealed) < 32 || len(sealed)%16 != 0 {
			return nil, errDecrypt
		}
		iv, line := sealed[:16], sealed[16:]
		xor(key, iv, line)
		line, ok = unpad(line)
		if !ok || !hmac.Equal(iv, lineIV(key, path, i == 0, prev, line)) {
			return nil, errDecrypt
		}
		if i > 0 {
			out = append(out, '\n')
		}
		out = append(out, line...)
		prev = line
	}
	return out, nil
}

// lineIV authenticates the line with its context; the first half of the key is the MAC key
func lineIV(key []byte, path string, first bool, prev, line []byte) []byte {
	mac := hmac.New(sha256.New, key[:32])
	mac.Write(binary.AppendUvarint(nil, uint64(len(path))))
	mac.Write([]byte(path))
	if first {
		mac.Write([]byte{0})
	} else {
		mac.Write([]byte{1})
		mac.Write(binary.AppendUvarint(nil, uint64(len(prev))))
		mac.Write(prev)
	}
	mac.Write(line)
	return mac.Sum(nil)[:16]
}

// xor applies AES-256-CTR with the second half of the key
func xor(key, iv, data []byte) {
	block, _ := aes.NewCipher(key[32:])
	cipher.NewCTR(block, iv).XORKeyStream(data, data)
}

// pad hides exact line lengths, rounding up to 16 bytes with 0x80 and zeros
func pad(line []byte) []byte {
	padded := append(append([]byte{}, line...), 0x80)
	for len(padded)%16 != 0 {
		padded = append(padded, 0)
	}
	return padded
}

func unpad(padded []byte) ([]byte, bool) {
	i := bytes.LastIndexByte(padded, 0x80)
	if i < 0 || len(padded)-i > 16 || bytes.Count(padded[i+1:], []byte{0}) != len(padded)-i-1 {
		return nil, false
	}
	return padded[:i], true
}
