package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/audit"
	"github.com/DeAlNu/stockvera/apps/api/internal/integration"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/config"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	cfg := config.Load()
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pgPool, err := db.NewPool(ctx, cfg.DBAppURL)
	if err != nil {
		logger.Error("worker failed to connect postgresql", "error", err)
		os.Exit(1)
	}
	defer pgPool.Close()

	dispatcher := integration.NewDispatcher(pgPool, logger)
	auditSvc := audit.NewService(pgPool)
	logger.Info("stockvera outbox, hmac webhook, and audit archival worker started", "poll_interval", "3s")

	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()

	archiveTicker := time.NewTicker(1 * time.Hour)
	defer archiveTicker.Stop()

	for {
		processed, procErr := dispatcher.ProcessOnce(ctx)
		if procErr != nil && ctx.Err() == nil {
			logger.Error("outbox poll failed", "error", procErr)
		} else if processed > 0 {
			logger.Info("dispatched outbox batch", "processed", processed)
		}

		select {
		case <-ctx.Done():
			logger.Info("stockvera background worker stopped gracefully")
			return
		case <-archiveTicker.C:
			if archived, archErr := auditSvc.RunScheduledArchives(ctx); archErr != nil && ctx.Err() == nil {
				logger.Error("scheduled audit archival failed", "error", archErr)
			} else if archived > 0 {
				logger.Info("scheduled audit archival completed", "archived_records", archived)
			}
		case <-ticker.C:
		}
	}
}
