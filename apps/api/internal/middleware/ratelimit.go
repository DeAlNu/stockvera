package middleware

import (
	"context"
	"math"
	"net"
	"net/http"
	"net/netip"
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

var trustedProxyPrefixes = []netip.Prefix{
	netip.MustParsePrefix("127.0.0.0/8"),
	netip.MustParsePrefix("10.0.0.0/8"),
	netip.MustParsePrefix("172.16.0.0/12"),
	netip.MustParsePrefix("192.168.0.0/16"),
	netip.MustParsePrefix("::1/128"),
	netip.MustParsePrefix("fc00::/7"),
}

func isTrustedProxyIP(raw string) bool {
	addr, err := netip.ParseAddr(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	for _, p := range trustedProxyPrefixes {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}

// RateLimiter provides Redis-backed sliding/fixed-window IP rate limiting,
// per-account brute-force lockout protection, and logged-out JWT JTI denylisting,
// with an in-memory fallback when Redis is nil or temporarily unavailable.
type RateLimiter struct {
	rdb *redis.Client

	mu       sync.Mutex
	buckets  map[string]memBucket
	lockouts map[string]memLockout
	denied   map[string]time.Time
}

// NewRateLimiter constructs a RateLimiter. Pass nil rdb for in-memory-only tests.
func NewRateLimiter(rdb *redis.Client) *RateLimiter {
	return &RateLimiter{
		rdb:      rdb,
		buckets:  make(map[string]memBucket),
		lockouts: make(map[string]memLockout),
		denied:   make(map[string]time.Time),
	}
}

// ClientIP extracts the real caller IP safely. Forwarded headers (X-Real-IP, X-Forwarded-For)
// are honored ONLY when the direct TCP peer belongs to a trusted private/loopback proxy subnet.
func ClientIP(r *http.Request) string {
	remoteHost := strings.TrimSpace(r.RemoteAddr)
	if h, _, err := net.SplitHostPort(remoteHost); err == nil && h != "" {
		remoteHost = h
	}
	if !isTrustedProxyIP(remoteHost) {
		return remoteHost
	}

	if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
		if addr, err := netip.ParseAddr(xri); err == nil {
			return addr.Unmap().String()
		}
	}
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		// Walk right-to-left to pick the closest untrusted client IP appended by our proxy.
		for i := len(parts) - 1; i >= 0; i-- {
			cand := strings.TrimSpace(parts[i])
			if addr, err := netip.ParseAddr(cand); err == nil {
				u := addr.Unmap().String()
				if !isTrustedProxyIP(u) {
					return u
				}
			}
		}
		if len(parts) > 0 {
			first := strings.TrimSpace(parts[0])
			if addr, err := netip.ParseAddr(first); err == nil {
				return addr.Unmap().String()
			}
		}
	}
	return remoteHost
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

// DenyJTI adds a revoked JWT ID to the denylist for ttl so logged-out access tokens stop working immediately.
func (rl *RateLimiter) DenyJTI(ctx context.Context, jti string, ttl time.Duration) {
	if rl == nil || jti == "" || ttl <= 0 {
		return
	}
	if rl.rdb != nil {
		_ = rl.rdb.Set(ctx, "sv:deny:jti:"+jti, "1", ttl).Err()
	}
	rl.mu.Lock()
	if len(rl.denied) > 10000 {
		now := time.Now()
		for k, exp := range rl.denied {
			if now.After(exp) {
				delete(rl.denied, k)
			}
		}
	}
	rl.denied[jti] = time.Now().Add(ttl)
	rl.mu.Unlock()
}

// IsJTIDenied reports whether a JWT ID has been explicitly revoked on logout.
func (rl *RateLimiter) IsJTIDenied(ctx context.Context, jti string) bool {
	if rl == nil || jti == "" {
		return false
	}
	if rl.rdb != nil {
		exists, err := rl.rdb.Exists(ctx, "sv:deny:jti:"+jti).Result()
		if err == nil {
			return exists > 0
		}
	}
	now := time.Now()
	rl.mu.Lock()
	defer rl.mu.Unlock()
	exp, ok := rl.denied[jti]
	if !ok {
		return false
	}
	if now.After(exp) {
		delete(rl.denied, jti)
		return false
	}
	return true
}
