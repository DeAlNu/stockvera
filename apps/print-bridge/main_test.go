package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPrintBridgeCORSAndTCPForwarding(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	handler := newMux(logger)

	// 1. Preflight CORS check.
	optReq := httptest.NewRequest(http.MethodOptions, "/print", nil)
	optRec := httptest.NewRecorder()
	handler.ServeHTTP(optRec, optReq)
	if optRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 preflight, got %d", optRec.Code)
	}
	if optRec.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("expected wildcard CORS header")
	}

	// 2. Spooler preview fallback when target_addr is omitted.
	sampleEscPos := []byte{0x1b, 0x40, 'O', 'K', '\n', 0x1d, 0x56, 0x41, 0x03}
	bodyBytes, _ := json.Marshal(printRequest{
		RawBase64: base64.StdEncoding.EncodeToString(sampleEscPos),
	})
	previewReq := httptest.NewRequest(http.MethodPost, "/print", bytes.NewReader(bodyBytes))
	previewRec := httptest.NewRecorder()
	handler.ServeHTTP(previewRec, previewReq)
	if previewRec.Code != http.StatusOK {
		t.Fatalf("expected 200 preview response, got %d (%s)", previewRec.Code, previewRec.Body.String())
	}

	// 3. Raw TCP 9100 forwarding verification against local listener.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen tcp: %v", err)
	}
	defer ln.Close()

	receivedCh := make(chan []byte, 1)
	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			return
		}
		defer conn.Close()
		data, _ := io.ReadAll(conn)
		receivedCh <- data
	}()

	tcpBody, _ := json.Marshal(printRequest{
		RawBase64:  base64.StdEncoding.EncodeToString(sampleEscPos),
		TargetAddr: ln.Addr().String(),
	})
	tcpReq := httptest.NewRequest(http.MethodPost, "/print", bytes.NewReader(tcpBody))
	tcpRec := httptest.NewRecorder()
	handler.ServeHTTP(tcpRec, tcpReq)
	if tcpRec.Code != http.StatusOK {
		t.Fatalf("expected 200 tcp response, got %d (%s)", tcpRec.Code, tcpRec.Body.String())
	}

	got := <-receivedCh
	if !bytes.Equal(got, sampleEscPos) {
		t.Fatalf("tcp listener received mismatch: got %v, want %v", got, sampleEscPos)
	}
}
