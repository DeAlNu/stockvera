package middleware

import (
	"context"
	"net/http"
	"strings"
)

type contextKey string

const localeContextKey contextKey = "stockvera_locale"

// Supported locales with English as global default and Indonesian built-in.
const (
	LocaleEN = "en"
	LocaleID = "id"
)

// Locale negotiates the request locale from Accept-Language ('en' default, 'id' supported).
func Locale(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		locale := negotiateLocale(r.Header.Get("Accept-Language"))
		w.Header().Set("Content-Language", locale)
		ctx := context.WithValue(r.Context(), localeContextKey, locale)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// LocaleFromContext retrieves the active locale from request context.
func LocaleFromContext(ctx context.Context) string {
	if v, ok := ctx.Value(localeContextKey).(string); ok && v != "" {
		return v
	}
	return LocaleEN
}

func negotiateLocale(header string) string {
	if header == "" {
		return LocaleEN
	}
	for _, part := range strings.Split(header, ",") {
		tag := strings.ToLower(strings.TrimSpace(strings.Split(part, ";")[0]))
		if tag == LocaleID || strings.HasPrefix(tag, "id-") {
			return LocaleID
		}
		if tag == LocaleEN || strings.HasPrefix(tag, "en-") {
			return LocaleEN
		}
	}
	return LocaleEN
}
