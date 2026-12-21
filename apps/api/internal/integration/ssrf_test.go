package integration_test

import (
	"testing"

	"github.com/DeAlNu/stockvera/apps/api/internal/integration"
)

func TestSSRFProtectionBlocksInternalAndMetadataTargets(t *testing.T) {
	blocked := []string{
		"http://metadata.tencentyun.com/latest/meta-data/",
		"http://169.254.169.254/latest/meta-data/",
		"http://api:8080/healthz",
		"http://redis:6379/",
		"http://postgres:5432/",
		"http://127.0.0.1:8080/",
		"http://localhost:8080/",
		"http://10.0.0.1/",
		"http://172.17.0.1/",
		"http://192.168.1.1/",
		"http://[::1]:8080/",
		"https://user:pass@example.com/hook",
		"https://internal.local/hook",
		"https://service.internal/hook",
		"file:///etc/passwd",
		"gopher://127.0.0.1:6379/",
	}
	for _, raw := range blocked {
		if err := integration.ValidateWebhookURL(raw, false, false); err == nil {
			t.Fatalf("expected SSRF guardrail to block %q", raw)
		}
	}

	if err := integration.ValidateWebhookURL("http://example.com/webhook", true, false); err == nil {
		t.Fatalf("expected requireHTTPS=true to reject http:// webhook URL")
	}
	if err := integration.ValidateWebhookURL("https://example.com/webhook", true, false); err != nil {
		t.Fatalf("expected public https webhook URL to be allowed, got %v", err)
	}
}
