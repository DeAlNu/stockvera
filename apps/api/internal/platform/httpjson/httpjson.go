package httpjson

import (
	"encoding/json"
	"net/http"
	"strings"
)

// Problem represents an RFC 7807 Problem Details response with machine error_code.
type Problem struct {
	Type      string `json:"type"`
	Title     string `json:"title"`
	Status    int    `json:"status"`
	Detail    string `json:"detail"`
	ErrorCode string `json:"error_code"`
}

// WriteJSON encodes payload as JSON with status code.
func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// WriteProblem writes an RFC 7807 application/problem+json response localized by request locale.
func WriteProblem(w http.ResponseWriter, r *http.Request, status int, errorCode, titleEN, titleID, detailEN, detailID string) {
	title := titleEN
	detail := detailEN
	if isIndonesian(w, r) {
		title = titleID
		detail = detailID
	}

	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(Problem{
		Type:      "https://stockvera.app/errors/" + errorCode,
		Title:     title,
		Status:    status,
		Detail:    detail,
		ErrorCode: errorCode,
	})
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
