package config

import (
	"errors"

	"github.com/kelseyhightower/envconfig"
)

type Config struct {
	Production   bool
	Addr         string `default:":8080"`
	DataDir      string `default:"./data" split_words:"true"`
	WebDir       string `default:"../frontend/dist" split_words:"true"`
	Username     string `required:"true"`
	Password     string `required:"true"`
	SecureCookie bool   `default:"true" split_words:"true"`
}

// Load reads NOTES_ environment variables
func Load() (Config, error) {
	var c Config
	if err := envconfig.Process("notes", &c); err != nil {
		return c, err
	}
	if len(c.Password) < 12 {
		return c, errors.New("NOTES_PASSWORD must contain at least 12 characters")
	}
	return c, nil
}
