package logging

import (
	"log/slog"
	"net"
	"net/http"
	"os"
	"time"

	"github.com/lmittmann/tint"
)

// New creates a JSON logger in production and a debug console logger otherwise.
func New(production bool) *slog.Logger {
	if production {
		return slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
			Level: slog.LevelInfo,
		}))
	}

	return slog.New(tint.NewTextHandler(os.Stdout, &tint.Options{
		Level: slog.LevelDebug, AddSource: true, TimeFormat: time.DateTime,
	}))
}

// AccessLog logs every request once it completes.
func AccessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &recorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)

		remoteIP, _, _ := net.SplitHostPort(r.RemoteAddr)
		attrs := []slog.Attr{
			slog.String("method", r.Method),
			slog.String("uri", r.RequestURI),
			slog.Int("status", rec.status),
			slog.Duration("latency", time.Since(start)),
			slog.Int64("response_size", rec.size),
			slog.String("remote_ip", remoteIP),
		}

		level := slog.LevelInfo
		message := "request completed"
		switch {
		case rec.status >= http.StatusInternalServerError:
			level = slog.LevelError
			message = "request failed"
		case rec.status >= http.StatusBadRequest:
			level = slog.LevelWarn
			message = "request failed"
		}

		slog.LogAttrs(r.Context(), level, message, attrs...)
	})
}

// recorder captures the status and size of a response.
type recorder struct {
	http.ResponseWriter
	status int
	size   int64
}

func (r *recorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

func (r *recorder) Write(b []byte) (int, error) {
	n, err := r.ResponseWriter.Write(b)
	r.size += int64(n)
	return n, err
}

// Unwrap lets http.ResponseController reach the underlying writer.
func (r *recorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }
