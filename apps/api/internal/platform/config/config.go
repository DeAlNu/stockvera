package config

import "os"

// Config holds runtime configuration for the Stockvera API server and worker.
type Config struct {
	AppEnv        string
	AppPort       string
	DefaultLocale string
	DBAppURL      string
	RedisURL      string
}

// Load reads configuration from environment variables with safe development defaults.
func Load() Config {
	return Config{
		AppEnv:        getEnv("APP_ENV", "development"),
		AppPort:       getEnv("APP_PORT", "8080"),
		DefaultLocale: getEnv("DEFAULT_LOCALE", "en"),
		DBAppURL:      getEnv("DB_APP_URL", "postgres://stockvera_app:stockvera_app_dev_pw@localhost:5433/stockvera_dev?sslmode=disable"),
		RedisURL:      getEnv("REDIS_URL", "redis://localhost:6379/0"),
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
