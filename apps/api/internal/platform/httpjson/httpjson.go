package httpjson

import (
	"encoding/json"
	"net/http"
	"strings"

	chimw "github.com/go-chi/chi/v5/middleware"
)

// Problem represents an RFC 9457 / RFC 7807 Problem Details response with machine error_code.
type Problem struct {
	Type      string `json:"type"`
	Title     string `json:"title"`
	Status    int    `json:"status"`
	Detail    string `json:"detail"`
	ErrorCode string `json:"error_code"`
	RequestID string `json:"request_id,omitempty"`
}

// WriteJSON encodes payload as JSON with status code.
func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// WriteProblem writes an RFC 9457 application/problem+json response localized by request locale.
func WriteProblem(w http.ResponseWriter, r *http.Request, status int, errorCode, titleEN, titleID, detailEN, detailID string) {
	title := titleEN
	detail := detailEN
	if isIndonesian(w, r) {
		title = titleID
		detail = detailID
	}

	// Sanitize accidental internal database/Go error leaks from 5xx responses.
	if status >= 500 || looksInternalError(detail) {
		if isIndonesian(w, r) {
			detail = "Permintaan tidak dapat diproses saat ini. Periksa input Anda atau hubungi administrator dengan request_id."
		} else {
			detail = "The request could not be completed. Check your input or reference request_id when contacting support."
		}
	}

	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(Problem{
		Type:      "https://stockvera.dealnu.web.id/help#error-" + errorCode,
		Title:     title,
		Status:    status,
		Detail:    detail,
		ErrorCode: errorCode,
		RequestID: chimw.GetReqID(r.Context()),
	})
}

func looksInternalError(msg string) bool {
	low := strings.ToLower(msg)
	for _, needle := range []string{
		"sqlstate",
		"violates foreign key",
		"violates unique constraint",
		"no rows in result set",
		"numeric field overflow",
		"value too long for type",
		"go struct field",
		"cannot unmarshal",
		"lookup product uom",
		"pgconn",
		"127.0.0.11",
		"connection refused",
	} {
		if strings.Contains(low, needle) {
			return true
		}
	}
	return false
}

func isIndonesian(w http.ResponseWriter, r *http.Request) bool {
	if w.Header().Get("Content-Language") == "id" {
		return true
	}
	header := r.Header.Get("Accept-Language")
	for _, part := range strings.Split(header, ",") {
		tag := strings.ToLower(strings.TrimSpace(strings.Split(part, ";")[0]))
		if tag == "id" || strings.HasPrefix(tag, "id-") {
			return true
		}
		if tag == "en" || strings.HasPrefix(tag, "en-") {
			return false
		}
	}
	return false
}

// DecodeJSON decodes the request body into dst with unknown-field safety and size limit.
func DecodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	return dec.Decode(dst)
}

// DecodeJSONLimited decodes JSON with a caller-specified byte cap (e.g. 64 KB on auth routes).
func DecodeJSONLimited(w http.ResponseWriter, r *http.Request, maxBytes int64, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	return dec.Decode(dst)
}
