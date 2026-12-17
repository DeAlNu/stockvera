package config

import (
	"os"
	"strings"
	"time"
)

// Config holds runtime configuration for the Stockvera API server and worker.
type Config struct {
	AppEnv             string
	AppPort            string
	DefaultLocale      string
	DBAppURL           string
	RedisURL           string
	JWTSecret          string
	AccessTokenTTL     time.Duration
	RefreshTokenTTL    time.Duration
	CORSAllowedOrigins []string
}

// Load reads configuration from environment variables with safe development defaults.
func Load() Config {
	originsRaw := getEnv("CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001")
	var origins []string
	for _, o := range strings.Split(originsRaw, ",") {
		if trimmed := strings.TrimSpace(o); trimmed != "" {
			origins = append(origins, trimmed)
		}
	}

	return Config{
		AppEnv:             getEnv("APP_ENV", "development"),
		AppPort:            getEnv("APP_PORT", "8080"),
		DefaultLocale:      getEnv("DEFAULT_LOCALE", "en"),
		DBAppURL:           getEnv("DB_APP_URL", "postgres://stockvera_app:stockvera_app_dev_pw@localhost:5433/stockvera_dev?sslmode=disable"),
		RedisURL:           getEnv("REDIS_URL", "redis://localhost:6379/0"),
		JWTSecret:          getEnv("JWT_SECRET", "stockvera-dev-jwt-secret-change-in-production"),
		AccessTokenTTL:     15 * time.Minute,
		RefreshTokenTTL:    14 * 24 * time.Hour,
		CORSAllowedOrigins: origins,
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
