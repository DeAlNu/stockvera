package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"strings"
	"time"
)

type printRequest struct {
	RawBase64  string `json:"raw_base64"`
	TargetAddr string `json:"target_addr"`
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func newMux(logger *slog.Logger) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{
			"service": "stockvera-print-bridge",
			"status":  "ok",
		})
	})

	mux.HandleFunc("POST /print", func(w http.ResponseWriter, r *http.Request) {
		var req printRequest
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json payload"})
			return
		}
		rawBytes, err := base64.StdEncoding.DecodeString(strings.TrimSpace(req.RawBase64))
		if err != nil || len(rawBytes) == 0 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid or empty raw_base64"})
			return
		}

		target := strings.TrimSpace(req.TargetAddr)
		if target == "" || target == "spooler-preview" {
			logger.Info("captured escpos receipt preview", "bytes", len(rawBytes))
			writeJSON(w, http.StatusOK, map[string]any{
				"status": "queued",
				"mode":   "spooler-preview",
				"bytes":  len(rawBytes),
			})
			return
		}

		conn, err := net.DialTimeout("tcp", target, 3*time.Second)
		if err != nil {
			logger.Error("printer tcp dial failed", "target", target, "error", err)
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "failed to connect to printer"})
			return
		}
		defer conn.Close()

		_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
		written, err := conn.Write(rawBytes)
		if err != nil {
			logger.Error("printer tcp write failed", "target", target, "error", err)
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "failed writing escpos stream"})
			return
		}

		logger.Info("printed escpos payload via tcp", "target", target, "bytes", written)
		writeJSON(w, http.StatusOK, map[string]any{
			"status": "printed",
			"mode":   "tcp-9100",
			"target": target,
			"bytes":  written,
		})
	})

	return withCORS(mux)
}

// Stockvera Local Print Bridge forwards raw ESC/POS byte buffers from the browser POS PWA
// to LAN thermal printers (TCP port 9100) or OS spooler previews.
func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	addr := "127.0.0.1:9191"
	srv := &http.Server{
		Addr:              addr,
		Handler:           newMux(logger),
		ReadHeaderTimeout: 5 * time.Second,
	}

	logger.Info("starting stockvera local print bridge", "addr", addr)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		logger.Error("print bridge stopped unexpectedly", "error", err)
		os.Exit(1)
	}
}
