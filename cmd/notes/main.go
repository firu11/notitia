package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"notes/internal/config"
	"notes/internal/server"
	"notes/internal/store"
	"notes/web"
)

func run() error {
	c, err := config.Load()
	if err != nil {
		return err
	}
	s, err := store.Open(c.DataDir)
	if err != nil {
		return err
	}
	defer s.Close()

	srv := &http.Server{
		Addr:              c.Addr,
		Handler:           server.New(c, s, web.Assets()),
		ReadHeaderTimeout: 5 * time.Second, // the default is unlimited
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	slog.Info("listening", "addr", c.Addr, "data", c.DataDir)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdown)
}

func main() {
	if err := run(); err != nil {
		slog.Error("notes", "error", err)
		os.Exit(1)
	}
}
