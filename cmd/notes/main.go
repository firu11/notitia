package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"notes/internal/config"
	"notes/internal/logging"
	"notes/internal/server"
	"notes/internal/store"
	"notes/web"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	cfg, err := config.Load()
	if err != nil {
		panic(err)
	}
	slog.SetDefault(logging.New(cfg.Production))

	notes, err := store.Open(cfg.DataDir)
	if err != nil {
		panic(err)
	}
	defer notes.Close()

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           logging.AccessLog(server.New(cfg, notes, web.Assets())),
		ReadHeaderTimeout: 5 * time.Second, // limits slow-header attacks
		IdleTimeout:       time.Minute,     // closes unused keep-alive connections
	}
	go func() {
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			panic(err)
		}
	}()
	slog.Info("notes started", "addr", cfg.Addr, "data", cfg.DataDir)

	<-ctx.Done()

	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil {
		panic(err)
	}
	slog.Info("notes stopped")
}
