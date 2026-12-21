package audit

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

type Handler struct {
	svc              *Service
	extractPrincipal PrincipalExtractor
	isProd           bool
}

func NewHandler(svc *Service, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{svc: svc, extractPrincipal: extractPrincipal}
}

func (h *Handler) SetProductionMode(isProd bool) {
	h.isProd = isProd
}

func (h *Handler) ListLogs(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	q := r.URL.Query()
	var filter LogFilter
	if rawActor := strings.TrimSpace(q.Get("actor_id")); rawActor != "" {
		uid, err := uuid.Parse(rawActor)
		if err != nil {
			httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ACTOR", "Invalid actor_id", "ID staf tidak valid", err.Error(), err.Error())
			return
		}
		filter.ActorID = &uid
	}
	filter.Action = strings.TrimSpace(q.Get("action"))
	filter.Query = strings.TrimSpace(q.Get("q"))
	filter.SortBy = strings.TrimSpace(q.Get("sort_by"))
	filter.SortDir = strings.TrimSpace(q.Get("sort_dir"))

	if rawFrom := strings.TrimSpace(q.Get("from")); rawFrom != "" {
		if t, err := parseFlexibleTime(rawFrom, false); err == nil {
			filter.From = &t
		}
	}
	if rawTo := strings.TrimSpace(q.Get("to")); rawTo != "" {
		if t, err := parseFlexibleTime(rawTo, true); err == nil {
			filter.To = &t
		}
	}
	if p, err := strconv.Atoi(q.Get("page")); err == nil && p > 0 {
		filter.Page = p
	}
	if ps, err := strconv.Atoi(q.Get("page_size")); err == nil && ps > 0 {
		filter.PageSize = ps
	}

	res, err := h.svc.ListLogs(r.Context(), tenantID, filter)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "AUDIT_LIST_FAILED", "Failed to load activity logs", "Gagal memuat log aktivitas staf", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) ListArchives(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListArchives(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "AUDIT_ARCHIVE_LIST_FAILED", "Failed to load audit archives", "Gagal memuat arsip log aktivitas", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) GetArchive(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	archiveID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid archive ID", "ID arsip tidak valid", err.Error(), err.Error())
		return
	}
	detail, err := h.svc.GetArchive(r.Context(), tenantID, archiveID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "ARCHIVE_NOT_FOUND", "Audit archive not found", "Arsip log tidak ditemukan", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, detail)
}

func (h *Handler) ArchiveNow(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	if h.isProd && h.svc.IsDemoTenant(r.Context(), tenantID) {
		httpjson.WriteProblem(w, r, http.StatusForbidden, "DEMO_ARCHIVE_SCHEDULED_ONLY",
			"Scheduled archival only on demo", "Pengarsipan demo hanya terjadwal",
			"Manual audit archival is disabled on the public demo workspace.",
			"Pengarsipan log manual dinonaktifkan pada workspace demo publik.")
		return
	}
	var req struct {
		OlderThanDays int  `json:"older_than_days"`
		Confirm       bool `json:"confirm"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON",
			"Invalid JSON", "JSON tidak valid",
			"Send a valid JSON object containing confirm: true.",
			"Kirim payload JSON valid dengan confirm: true.")
		return
	}
	if !req.Confirm {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "CONFIRMATION_REQUIRED",
			"Explicit confirmation required", "Konfirmasi diperlukan",
			"Set confirm to true to archive active audit logs.",
			"Atur confirm ke true untuk mengarsipkan log aktivitas aktif.")
		return
	}
	if req.OlderThanDays < 0 {
		req.OlderThanDays = 0
	}

	arch, err := h.svc.ArchiveOlderThan(r.Context(), tenantID, &userID, req.OlderThanDays)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "ARCHIVE_FAILED", "Failed to archive activity logs", "Gagal mengarsipkan log aktivitas", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, arch)
}

func parseFlexibleTime(raw string, endOfDay bool) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t, nil
	}
	t, err := time.Parse("2006-01-02", raw)
	if err != nil {
		return time.Time{}, err
	}
	if endOfDay {
		return t.Add(23*time.Hour + 59*time.Minute + 59*time.Second), nil
	}
	return t, nil
}
