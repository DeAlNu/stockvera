package middleware

import (
	"context"
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

type memBucket struct {
	count     int
	expiresAt time.Time
}

type memLockout struct {
	failures    int
	lockedUntil time.Time
	expiresAt   time.Time
}

// RateLimiter provides Redis-backed sliding/fixed-window IP rate limiting and
// per-account brute-force lockout protection, with an in-memory fallback when
// Redis is nil or temporarily unavailable.
type RateLimiter struct {
	rdb *redis.Client

	mu       sync.Mutex
	buckets  map[string]memBucket
	lockouts map[string]memLockout
}

// NewRateLimiter constructs a RateLimiter. Pass nil rdb for in-memory-only tests.
func NewRateLimiter(rdb *redis.Client) *RateLimiter {
	return &RateLimiter{
		rdb:      rdb,
		buckets:  make(map[string]memBucket),
		lockouts: make(map[string]memLockout),
	}
}

// ClientIP extracts the caller IP address safely.
func ClientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		first := strings.TrimSpace(strings.Split(xff, ",")[0])
		if first != "" {
			return first
		}
	}
	if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
		return xri
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

// Allow increments the counter for key within window and reports whether the request is permitted.
func (rl *RateLimiter) Allow(ctx context.Context, key string, maxReq int, window time.Duration) (allowed bool, remaining int, retryAfterSec int) {
	if maxReq <= 0 {
		return true, 0, 0
	}

	if rl.rdb != nil {
		rKey := "sv:rl:" + key
		count, err := rl.rdb.Incr(ctx, rKey).Result()
		if err == nil {
			if count == 1 {
				_ = rl.rdb.PExpire(ctx, rKey, window).Err()
			}
			ttl, ttlErr := rl.rdb.PTTL(ctx, rKey).Result()
			if ttlErr != nil || ttl <= 0 {
				ttl = window
			}
			if int(count) > maxReq {
				sec := int(math.Ceil(ttl.Seconds()))
				if sec < 1 {
					sec = 1
				}
				return false, 0, sec
			}
			rem := maxReq - int(count)
			if rem < 0 {
				rem = 0
			}
			return true, rem, 0
		}
	}

	// In-memory fallback
	now := time.Now()
	rl.mu.Lock()
	defer rl.mu.Unlock()
	if len(rl.buckets) > 10000 {
		for k, v := range rl.buckets {
			if now.After(v.expiresAt) {
				delete(rl.buckets, k)
			}
		}
	}
	b, ok := rl.buckets[key]
	if !ok || now.After(b.expiresAt) {
		rl.buckets[key] = memBucket{count: 1, expiresAt: now.Add(window)}
		return true, maxReq - 1, 0
	}
	b.count++
	rl.buckets[key] = b
	if b.count > maxReq {
		sec := int(math.Ceil(time.Until(b.expiresAt).Seconds()))
		if sec < 1 {
			sec = 1
		}
		return false, 0, sec
	}
	return true, maxReq - b.count, 0
}

// LimitByIP enforces a per-IP request limit on an HTTP route group.
func (rl *RateLimiter) LimitByIP(bucket string, maxReq int, window time.Duration) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if rl == nil {
				next.ServeHTTP(w, r)
				return
			}
			ip := ClientIP(r)
			allowed, remaining, retrySec := rl.Allow(r.Context(), bucket+":"+ip, maxReq, window)
			w.Header().Set("X-RateLimit-Limit", strconv.Itoa(maxReq))
			w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(remaining))
			if !allowed {
				w.Header().Set("Retry-After", strconv.Itoa(retrySec))
				httpjson.WriteProblem(w, r, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED",
					"Too many requests",
					"Terlalu banyak permintaan",
					"Rate limit exceeded. Please wait before retrying.",
					"Batas permintaan terlampaui. Silakan tunggu beberapa saat sebelum mencoba lagi.")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// CheckLockout returns locked=true and remaining seconds if key is currently locked out.
func (rl *RateLimiter) CheckLockout(ctx context.Context, key string) (locked bool, retryAfterSec int) {
	if rl == nil {
		return false, 0
	}
	if rl.rdb != nil {
		lockKey := "sv:lock:" + key
		ttl, err := rl.rdb.PTTL(ctx, lockKey).Result()
		if err == nil {
			if ttl > 0 {
				sec := int(math.Ceil(ttl.Seconds()))
				if sec < 1 {
					sec = 1
				}
				return true, sec
			}
			return false, 0
		}
	}

	now := time.Now()
	rl.mu.Lock()
	defer rl.mu.Unlock()
	entry, ok := rl.lockouts[key]
	if !ok {
		return false, 0
	}
	if now.Before(entry.lockedUntil) {
		sec := int(math.Ceil(time.Until(entry.lockedUntil).Seconds()))
		if sec < 1 {
			sec = 1
		}
		return true, sec
	}
	if now.After(entry.expiresAt) {
		delete(rl.lockouts, key)
	}
	return false, 0
}

// RecordFailure increments failed attempts and engages a lockout after maxFailures.
func (rl *RateLimiter) RecordFailure(ctx context.Context, key string, maxFailures int, lockDuration time.Duration) (locked bool, retryAfterSec int) {
	if rl == nil || maxFailures <= 0 {
		return false, 0
	}
	if rl.rdb != nil {
		failKey := "sv:fail:" + key
		lockKey := "sv:lock:" + key
		count, err := rl.rdb.Incr(ctx, failKey).Result()
		if err == nil {
			if count == 1 {
				_ = rl.rdb.PExpire(ctx, failKey, lockDuration).Err()
			}
			if int(count) >= maxFailures {
				_ = rl.rdb.Set(ctx, lockKey, "1", lockDuration).Err()
				_ = rl.rdb.Del(ctx, failKey).Err()
				return true, int(math.Ceil(lockDuration.Seconds()))
			}
			return false, 0
		}
	}

	now := time.Now()
	rl.mu.Lock()
	defer rl.mu.Unlock()
	if len(rl.lockouts) > 10000 {
		for k, v := range rl.lockouts {
			if now.After(v.expiresAt) && now.After(v.lockedUntil) {
				delete(rl.lockouts, k)
			}
		}
	}
	entry, ok := rl.lockouts[key]
	if !ok || now.After(entry.expiresAt) {
		entry = memLockout{failures: 0, expiresAt: now.Add(lockDuration)}
	}
	entry.failures++
	entry.expiresAt = now.Add(lockDuration)
	if entry.failures >= maxFailures {
		entry.lockedUntil = now.Add(lockDuration)
		entry.failures = 0
		rl.lockouts[key] = entry
		return true, int(math.Ceil(lockDuration.Seconds()))
	}
	rl.lockouts[key] = entry
	return false, 0
}

// ClearFailures resets failed attempts and removes any active lockout for key.
func (rl *RateLimiter) ClearFailures(ctx context.Context, key string) {
	if rl == nil {
		return
	}
	if rl.rdb != nil {
		_ = rl.rdb.Del(ctx, "sv:fail:"+key, "sv:lock:"+key).Err()
	}
	rl.mu.Lock()
	delete(rl.lockouts, key)
	rl.mu.Unlock()
}
