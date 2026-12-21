package integration

import (
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"syscall"
	"time"
)

var (
	// ErrWebhookBlocked indicates a webhook destination was rejected by SSRF guardrails.
	ErrWebhookBlocked = errors.New("webhook destination is not allowed")

	blockedCIDRs = []netip.Prefix{
		netip.MustParsePrefix("0.0.0.0/8"),
		netip.MustParsePrefix("10.0.0.0/8"),
		netip.MustParsePrefix("100.64.0.0/10"),
		netip.MustParsePrefix("127.0.0.0/8"),
		netip.MustParsePrefix("169.254.0.0/16"),
		netip.MustParsePrefix("172.16.0.0/12"),
		netip.MustParsePrefix("192.0.0.0/24"),
		netip.MustParsePrefix("192.0.2.0/24"),
		netip.MustParsePrefix("192.168.0.0/16"),
		netip.MustParsePrefix("198.18.0.0/15"),
		netip.MustParsePrefix("224.0.0.0/4"),
		netip.MustParsePrefix("240.0.0.0/4"),
		netip.MustParsePrefix("::/128"),
		netip.MustParsePrefix("::1/128"),
		netip.MustParsePrefix("fc00::/7"),
		netip.MustParsePrefix("fe80::/10"),
		netip.MustParsePrefix("ff00::/8"),
	}

	blockedHostnames = map[string]bool{
		"localhost":                 true,
		"metadata.tencentyun.com":   true,
		"metadata.google.internal":  true,
		"metadata":                  true,
		"api":                       true,
		"worker":                    true,
		"postgres":                  true,
		"redis":                     true,
		"gateway":                   true,
		"backoffice":                true,
		"pos":                       true,
		"caddy":                     true,
		"mysql":                     true,
	}
)

func isBlockedAddr(addr netip.Addr) bool {
	u := addr.Unmap()
	if !u.IsValid() || !u.IsGlobalUnicast() || u.IsPrivate() || u.IsLoopback() || u.IsLinkLocalUnicast() || u.IsLinkLocalMulticast() || u.IsMulticast() {
		return true
	}
	for _, p := range blockedCIDRs {
		if p.Contains(u) {
			return true
		}
	}
	return false
}

// ValidateWebhookURL checks scheme, credentials, hostname, and IP literal safety before storing a webhook URL.
func ValidateWebhookURL(rawURL string, requireHTTPS, allowPrivate bool) error {
	trimmed := strings.TrimSpace(rawURL)
	u, err := url.Parse(trimmed)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return errors.New("webhook url must be a valid URL")
	}
	scheme := strings.ToLower(u.Scheme)
	if requireHTTPS {
		if scheme != "https" {
			return errors.New("webhook url must use https://")
		}
	} else if scheme != "http" && scheme != "https" {
		return errors.New("webhook url must start with http:// or https://")
	}
	if u.User != nil {
		return ErrWebhookBlocked
	}

	host := strings.ToLower(strings.TrimSpace(u.Hostname()))
	if host == "" {
		return ErrWebhookBlocked
	}
	if allowPrivate {
		return nil
	}

	if blockedHostnames[host] || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") || strings.HasSuffix(host, ".localhost") {
		return ErrWebhookBlocked
	}
	// Reject bare single-label Docker/internal service names without dots.
	if !strings.Contains(host, ".") && !strings.Contains(host, ":") {
		return ErrWebhookBlocked
	}
	if addr, pErr := netip.ParseAddr(host); pErr == nil {
		if isBlockedAddr(addr) {
			return ErrWebhookBlocked
		}
	}
	return nil
}

// NewSafeWebhookHTTPClient creates an HTTP client that blocks private/loopback/metadata IPs at socket connect time
// (mitigating DNS rebinding), ignores HTTP proxies, and refuses redirects.
func NewSafeWebhookHTTPClient(allowPrivate bool) *http.Client {
	dialer := &net.Dialer{
		Timeout:   5 * time.Second,
		KeepAlive: 15 * time.Second,
	}
	if !allowPrivate {
		dialer.Control = func(_, address string, _ syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return ErrWebhookBlocked
			}
			addr, err := netip.ParseAddr(host)
			if err != nil || isBlockedAddr(addr) {
				return ErrWebhookBlocked
			}
			return nil
		}
	}

	return &http.Client{
		Timeout: 10 * time.Second,
		Transport: &http.Transport{
			Proxy:                 nil,
			DialContext:           dialer.DialContext,
			MaxIdleConns:          32,
			IdleConnTimeout:       30 * time.Second,
			TLSHandshakeTimeout:   5 * time.Second,
			ResponseHeaderTimeout: 8 * time.Second,
		},
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

func sanitizeDeliveryError(err error) string {
	if err == nil {
		return ""
	}
	if errors.Is(err, ErrWebhookBlocked) || strings.Contains(err.Error(), ErrWebhookBlocked.Error()) {
		return "destination_not_allowed"
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return "timeout"
	}
	low := strings.ToLower(err.Error())
	if strings.Contains(low, "timeout") || strings.Contains(low, "deadline exceeded") {
		return "timeout"
	}
	if strings.Contains(low, "unsupported protocol") || strings.Contains(low, "invalid url") {
		return "invalid_request"
	}
	return "connection_failed"
}
