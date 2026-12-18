package finance

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor decouples finance handlers from middleware cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

type Handler struct {
	svc              *Service
	extractPrincipal PrincipalExtractor
}

func NewHandler(svc *Service, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{svc: svc, extractPrincipal: extractPrincipal}
}

func parseDateRange(r *http.Request) (time.Time, time.Time) {
	now := time.Now().UTC()
	from := now.AddDate(0, 0, -30)
	from = time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, time.UTC)
	to := time.Date(now.Year(), now.Month(), now.Day(), 23, 59, 59, int(time.Second-time.Nanosecond), time.UTC)

	if rawFrom := r.URL.Query().Get("from"); rawFrom != "" {
		if parsed, err := time.Parse("2006-01-02", rawFrom); err == nil {
			from = time.Date(parsed.Year(), parsed.Month(), parsed.Day(), 0, 0, 0, 0, time.UTC)
		}
	}
	if rawTo := r.URL.Query().Get("to"); rawTo != "" {
		if parsed, err := time.Parse("2006-01-02", rawTo); err == nil {
			to = time.Date(parsed.Year(), parsed.Month(), parsed.Day(), 23, 59, 59, int(time.Second-time.Nanosecond), time.UTC)
		}
	}
	return from, to
}

func (h *Handler) GetMarginAndABC(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	from, to := parseDateRange(r)
	rep, err := h.svc.GetMarginAndABCReport(r.Context(), tenantID, from, to)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "REPORT_QUERY_FAILED", "Failed to build margin report", "Gagal menyusun laporan margin", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, rep)
}

func (h *Handler) GetCoretaxPPN(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	from, to := parseDateRange(r)
	rep, err := h.svc.GetCoretaxPPNRecap(r.Context(), tenantID, from, to)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "CORETAX_QUERY_FAILED", "Failed to build Coretax recap", "Gagal menyusun rekap PPN Coretax", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, rep)
}

func (h *Handler) DownloadCoretaxCSV(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	from, to := parseDateRange(r)
	rep, err := h.svc.GetCoretaxPPNRecap(r.Context(), tenantID, from, to)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "CORETAX_EXPORT_FAILED", "Failed to export Coretax CSV", "Gagal mengekspor CSV Coretax", err.Error(), err.Error())
		return
	}
	csvBytes, err := RenderCoretaxCSV(rep)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "CSV_ENCODE_FAILED", "Failed to encode CSV", "Gagal menyusun file CSV", err.Error(), err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="stockvera-coretax-ppn.csv"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(csvBytes)
}

func (h *Handler) GetDashboardSummary(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	days := 30
	if d, err := strconv.Atoi(r.URL.Query().Get("days")); err == nil && d > 0 {
		days = d
	}
	sum, err := h.svc.GetDashboardSummary(r.Context(), tenantID, days)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "DASHBOARD_SUMMARY_FAILED", "Failed to load dashboard analytics", "Gagal memuat ringkasan analitik dashboard", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, sum)
}
