package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"notitia/internal/backup"
	"notitia/internal/config"
	"notitia/internal/logging"
	"notitia/internal/server"
	"notitia/internal/store"
)

func main() {
	// git runs the binary as the backup's encryption filter
	if len(os.Args) > 1 && os.Args[1] == "git-filter" {
		if err := backup.Filter(os.Args[2:], os.Stdin, os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, "notitia git-filter:", err)
			os.Exit(1)
		}
		return
	}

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
		Handler:           logging.AccessLog(server.New(cfg, notes, os.DirFS(cfg.WebDir))),
		ReadHeaderTimeout: 5 * time.Second,                                   // limits slow-header attacks
		IdleTimeout:       time.Minute,                                       // closes unused keep-alive connections
		BaseContext:       func(net.Listener) context.Context { return ctx }, // ends open streams on shutdown
	}
	go func() {
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			panic(err)
		}
	}()
	slog.Info("notitia started", "addr", cfg.Addr, "data", cfg.DataDir)

	var backups sync.WaitGroup
	if backup.Enabled(cfg.DataDir) {
		backups.Go(func() { backup.Run(ctx, cfg.DataDir, notes) })
		slog.Info("git backup enabled", "every", backup.Interval.String())
	}

	<-ctx.Done()

	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil {
		panic(err)
	}
	backups.Wait()
	slog.Info("notitia stopped")
}
