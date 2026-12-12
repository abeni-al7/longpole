// longpole-api receives live traces for capture sessions and serves them back to
// the Longpole page. Configuration is by environment variable (see docs/DEPLOY.md
// in the project root).
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/api"
	"github.com/abeni-al7/cool-proj/projects/longpole/server/internal/store"
)

const version = "0.1.0"

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("exit", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	port := env("PORT", "8791")
	cfg := api.Config{
		AllowedOrigins:     strings.Fields(strings.ReplaceAll(env("ALLOWED_ORIGINS", "http://localhost:5173"), ",", " ")),
		PublicURL:          env("PUBLIC_URL", "http://localhost:"+port),
		TrustedProxyHops:   envInt("TRUSTED_PROXY_HOPS", 0),
		SessionTTL:         24 * time.Hour,
		MaxSpansPerSession: envInt("MAX_SPANS_PER_SESSION", 20000),
		MaxLiveSessions:    envInt("MAX_LIVE_SESSIONS", 500),
		MaxBodyBytes:       int64(envInt("MAX_BODY_MB", 4)) << 20,
		MaxInflatedBytes:   int64(envInt("MAX_INFLATED_MB", 16)) << 20,
		SessionsPerHour:    envInt("SESSIONS_PER_HOUR", 10),
		ExportsPerMinute:   envInt("EXPORTS_PER_MINUTE", 240),
		StreamsPerSession:  4,
		Version:            version,
	}

	var st store.Store
	if url := os.Getenv("DATABASE_URL"); url != "" {
		pg, err := store.NewPostgres(ctx, url)
		if err != nil {
			return fmt.Errorf("connect to Postgres: %w", err)
		}
		defer pg.Close()
		st = pg
		log.Info("store", "kind", "postgres")
	} else {
		st = store.NewMemory()
		log.Info("store", "kind", "memory")
	}

	srv := api.New(cfg, st, log)
	go srv.Sweep(ctx, 10*time.Minute)

	httpServer := &http.Server{
		Addr:              ":" + port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    32 << 10,
	}
	errs := make(chan error, 1)
	go func() {
		log.Info("listening", "port", port, "version", version)
		errs <- httpServer.ListenAndServe()
	}()
	select {
	case err := <-errs:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return httpServer.Shutdown(shutdown)
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	v, err := strconv.Atoi(os.Getenv(key))
	if err != nil {
		return fallback
	}
	return v
}
