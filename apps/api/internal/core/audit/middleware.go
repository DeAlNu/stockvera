package audit

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	chimw "github.com/go-chi/chi/v5/middleware"

	"github.com/DeAlNu/stockvera/apps/api/internal/middleware"
)

// Middleware captures mutating authenticated API actions into the tenant's RLS-enforced audit_logs table.
func Middleware(svc *Service, logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ww := chimw.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)

			if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
				return
			}
			if ww.Status() >= 400 {
				return
			}

			path := r.URL.Path
			if !strings.HasPrefix(path, "/v1/") {
				return
			}
			if path == "/v1/auth/refresh" || path == "/v1/audit/archive-now" {
				return
			}

			p, ok := middleware.PrincipalFromContext(r.Context())
			if !ok {
				return
			}

			action, resourceType := classifyRoute(r.Method, path)
			summary := action + " via " + r.Method + " " + path
			resourceID := extractTrailingResourceID(path)

			baseCtx := context.WithoutCancel(r.Context())
			go func() {
				ctx, cancel := context.WithTimeout(baseCtx, 3*time.Second)
				defer cancel()

				uid := p.UserID
				err := svc.Log(ctx, p.TenantID, EntryInput{
					ActorUserID:  &uid,
					ActorEmail:   p.Email,
					ActorRole:    p.Role,
					Action:       action,
					ResourceType: resourceType,
					ResourceID:   resourceID,
					Summary:      summary,
					Metadata: map[string]any{
						"method": r.Method,
						"path":   path,
						"status": ww.Status(),
					},
					IPAddress: middleware.ClientIP(r),
				})
				if err != nil && logger != nil {
					logger.Warn("failed to persist staff audit log", "error", err, "action", action)
				}
			}()
		})
	}
}

func classifyRoute(method, path string) (string, string) {
	switch {
	case strings.HasPrefix(path, "/v1/products/import-csv"):
		return "PRODUCT_BULK_IMPORT", "product"
	case strings.HasPrefix(path, "/v1/products"):
		return "PRODUCT_" + methodAction(method), "product"
	case strings.HasPrefix(path, "/v1/locations"):
		return "LOCATION_" + methodAction(method), "location"
	case strings.HasPrefix(path, "/v1/inventory/movements"):
		return "INVENTORY_MOVEMENT", "stock_ledger"
	case strings.HasPrefix(path, "/v1/wms/purchase-orders") && strings.HasSuffix(path, "/grn"):
		return "WMS_GRN_POST", "goods_receipt"
	case strings.HasPrefix(path, "/v1/wms/purchase-orders"):
		return "WMS_PO_" + methodAction(method), "purchase_order"
	case strings.HasPrefix(path, "/v1/wms/transfers") && strings.HasSuffix(path, "/receive"):
		return "WMS_TRANSFER_RECEIVE", "stock_transfer"
	case strings.HasPrefix(path, "/v1/wms/transfers"):
		return "WMS_TRANSFER_DISPATCH", "stock_transfer"
	case strings.HasPrefix(path, "/v1/wms/opnames") && strings.HasSuffix(path, "/approve"):
		return "WMS_OPNAME_APPROVE", "stock_opname"
	case strings.HasPrefix(path, "/v1/wms/opnames") && strings.HasSuffix(path, "/counts"):
		return "WMS_OPNAME_COUNT", "stock_opname"
	case strings.HasPrefix(path, "/v1/wms/opnames"):
		return "WMS_OPNAME_START", "stock_opname"
	case strings.HasPrefix(path, "/v1/wms/batches/consume"):
		return "WMS_BATCH_CONSUME_FEFO", "inventory_batch"
	case strings.HasPrefix(path, "/v1/wms/batches"):
		return "WMS_BATCH_RECEIVE", "inventory_batch"
	case strings.HasPrefix(path, "/v1/wms/suppliers"):
		return "WMS_SUPPLIER_" + methodAction(method), "supplier"
	case strings.HasPrefix(path, "/v1/wms/reorder-point"):
		return "WMS_REORDER_UPDATE", "stock_balance"
	case strings.HasPrefix(path, "/v1/pos/shifts/open"):
		return "POS_SHIFT_OPEN", "pos_shift"
	case strings.HasPrefix(path, "/v1/pos/shifts") && strings.HasSuffix(path, "/close"):
		return "POS_SHIFT_CLOSE", "pos_shift"
	case strings.HasPrefix(path, "/v1/pos/sync/push"):
		return "POS_ORDER_SYNC", "sales_order"
	case strings.HasPrefix(path, "/v1/pos/orders") && strings.HasSuffix(path, "/return"):
		return "POS_ORDER_RETURN", "sales_order"
	case strings.HasPrefix(path, "/v1/team/users"):
		return "TEAM_USER_" + methodAction(method), "user"
	case strings.HasPrefix(path, "/v1/settings/workspace"):
		return "WORKSPACE_SETTINGS_UPDATE", "tenant_settings"
	case strings.HasPrefix(path, "/v1/preferences"):
		return "PREFERENCES_UPDATE", "user_preferences"
	case strings.HasPrefix(path, "/v1/integrations/channels") && strings.HasSuffix(path, "/sync"):
		return "CHANNEL_SYNC_STOCK", "channel_connection"
	case strings.HasPrefix(path, "/v1/integrations/channels"):
		return "CHANNEL_" + methodAction(method), "channel_connection"
	case strings.HasPrefix(path, "/v1/integrations"):
		return "INTEGRATION_" + methodAction(method), "integration"
	case strings.HasPrefix(path, "/v1/demo/seed"):
		return "DEMO_WORKSPACE_SEED", "tenant"
	default:
		return strings.ToUpper(method) + "_ACTION", "api"
	}
}

func methodAction(method string) string {
	switch method {
	case http.MethodPost:
		return "CREATE"
	case http.MethodPut, http.MethodPatch:
		return "UPDATE"
	case http.MethodDelete:
		return "DELETE"
	default:
		return "ACTION"
	}
}

func extractTrailingResourceID(path string) string {
	parts := strings.Split(strings.TrimRight(path, "/"), "/")
	if len(parts) == 0 {
		return ""
	}
	last := parts[len(parts)-1]
	if last == "grn" || last == "receive" || last == "approve" || last == "counts" || last == "close" || last == "return" || last == "sync" {
		if len(parts) >= 2 {
			return parts[len(parts)-2]
		}
	}
	if len(last) == 36 && strings.Count(last, "-") == 4 {
		return last
	}
	return ""
}
