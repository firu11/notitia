package config

import (
	"fmt"

	"github.com/kelseyhightower/envconfig"
	"golang.org/x/crypto/bcrypt"
)

type Config struct {
	Addr         string `default:":8080"`
	DataDir      string `default:"./data" split_words:"true"`
	Username     string `required:"true"`
	Password     string
	PasswordHash string `split_words:"true"`
	SecureCookie bool   `split_words:"true" default:"true"`
}

// Load reads and validates NOTES_ environment variables
func Load() (Config, error) {
	var c Config
	if err := envconfig.Process("notes", &c); err != nil {
		return c, err
	}
	if c.PasswordHash == "" {
		if len(c.Password) < 12 {
			return c, fmt.Errorf("NOTES_PASSWORD must contain at least 12 characters, or set NOTES_PASSWORD_HASH")
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
		if err != nil {
			return c, err
		}
		c.PasswordHash = string(hash)
	}
	if _, err := bcrypt.Cost([]byte(c.PasswordHash)); err != nil {
		return c, fmt.Errorf("invalid NOTES_PASSWORD_HASH: %w", err)
	}
	c.Password = ""
	return c, nil
}
