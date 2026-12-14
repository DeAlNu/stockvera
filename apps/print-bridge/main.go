package main

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"time"
)

// Stockvera Local Print Bridge forwards raw ESC/POS byte buffers from the browser POS PWA
// to LAN thermal printers (TCP port 9100) or OS spoolers when WebUSB/WebSerial is unavailable.
func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"service": "stockvera-print-bridge",
			"status":  "ok",
		})
	})

	addr := "127.0.0.1:9191"
	logger.Info("starting stockvera local print bridge", "addr", addr)
	srv := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	if err := srv.ListenAndServe(); err != nil {
		logger.Error("print bridge stopped", "error", err)
		os.Exit(1)
	}
}
