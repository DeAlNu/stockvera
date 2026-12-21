package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	chimw "github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"

	"github.com/DeAlNu/stockvera/apps/api/internal/billing"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/audit"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/auth"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/catalog"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/preferences"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/team"
	"github.com/DeAlNu/stockvera/apps/api/internal/demo"
	"github.com/DeAlNu/stockvera/apps/api/internal/finance"
	"github.com/DeAlNu/stockvera/apps/api/internal/integration"
	"github.com/DeAlNu/stockvera/apps/api/internal/middleware"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/config"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
	"github.com/DeAlNu/stockvera/apps/api/internal/pos"
	"github.com/DeAlNu/stockvera/apps/api/internal/wms"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	cfg := config.Load()
	if cfg.AppEnv == "production" {
		if len(cfg.JWTSecret) < 32 || strings.Contains(cfg.JWTSecret, "change-me") || strings.Contains(cfg.JWTSecret, "dev-only") {
			logger.Error("refusing to start in production with weak or placeholder JWT_SECRET")
			os.Exit(1)
		}
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pgPool, err := db.NewPool(ctx, cfg.DBAppURL)
	if err != nil {
		logger.Error("failed to initialize postgresql pool", "error", err)
		os.Exit(1)
	}
	defer pgPool.Close()

	redisOpts, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		logger.Error("failed to parse redis url", "error", err)
		os.Exit(1)
	}
	rdb := redis.NewClient(redisOpts)
	defer func() { _ = rdb.Close() }()

	extractPrincipal := func(reqCtx context.Context) (uuid.UUID, uuid.UUID, bool) {
		p, ok := middleware.PrincipalFromContext(reqCtx)
		if !ok {
			return uuid.Nil, uuid.Nil, false
		}
		return p.UserID, p.TenantID, true
	}

	extractRole := func(reqCtx context.Context) string {
		if p, ok := middleware.PrincipalFromContext(reqCtx); ok {
			return p.Role
		}
		return ""
	}
	isProd := cfg.AppEnv == "production"

	rateLimiter := middleware.NewRateLimiter(rdb)
	tokenSvc := auth.NewTokenService(cfg.JWTSecret, cfg.AccessTokenTTL, cfg.RefreshTokenTTL)
	authHandler := auth.NewHandler(pgPool, tokenSvc, extractPrincipal)
	authHandler.SetRateLimiter(rateLimiter)
	authHandler.SetJTIDenylister(rateLimiter)
	authHandler.SetClientIPFunc(middleware.ClientIP)
	prefHandler := preferences.NewHandler(pgPool, extractPrincipal)
	catalogHandler := catalog.NewHandler(pgPool, extractPrincipal)
	ledgerSvc := inventory.NewLedgerService(pgPool)
	invHandler := inventory.NewHandler(pgPool, ledgerSvc, extractPrincipal)
	invHandler.SetRoleExtractor(extractRole)
	wmsSvc := wms.NewService(pgPool, ledgerSvc)
	wmsHandler := wms.NewHandler(wmsSvc, extractPrincipal)
	posSvc := pos.NewService(pgPool, ledgerSvc)
	posHandler := pos.NewHandler(posSvc, extractPrincipal)
	posHandler.SetRoleExtractor(extractRole)
	posHandler.SetProductionMode(isProd)
	finSvc := finance.NewService(pgPool)
	finHandler := finance.NewHandler(finSvc, extractPrincipal)
	finHandler.SetRoleExtractor(extractRole)
	billSvc := billing.NewService(pgPool)
	billHandler := billing.NewHandler(billSvc, extractPrincipal)
	intSvc := integration.NewService(pgPool)
	intDispatcher := integration.NewDispatcher(pgPool, logger)
	intHandler := integration.NewHandler(intSvc, intDispatcher, extractPrincipal)
	teamSvc := team.NewService(pgPool)
	teamHandler := team.NewHandler(teamSvc, extractPrincipal)
	teamHandler.SetRoleExtractor(extractRole)
	demoSeeder := demo.NewSeeder(pgPool, ledgerSvc, teamSvc, wmsSvc, posSvc, billSvc, intSvc)
	demoHandler := demo.NewHandler(demoSeeder, extractPrincipal)
	demoHandler.SetProductionMode(isProd)
	auditSvc := audit.NewService(pgPool)
	auditHandler := audit.NewHandler(auditSvc, extractPrincipal)
	auditHandler.SetProductionMode(isProd)

	r := chi.NewRouter()
	r.Use(chimw.RequestID)
	r.Use(chimw.Recoverer)
	r.Use(chimw.Compress(5))
	r.Use(middleware.SecurityHeaders)
	r.Use(middleware.CORS(cfg.CORSAllowedOrigins))
	r.Use(middleware.Locale)
	r.Use(rateLimiter.LimitByIP("global", 180, time.Minute))

	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "NOT_FOUND",
			"Endpoint not found", "Endpoint tidak ditemukan",
			"The requested API route does not exist.", "Rute API yang diminta tidak ditemukan.")
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		httpjson.WriteProblem(w, r, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED",
			"Method not allowed", "Metode tidak diizinkan",
			"This HTTP method is not supported on this route.", "Metode HTTP ini tidak didukung pada rute tersebut.")
	})

	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		httpjson.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "stockvera-api"})
	})

	r.Get("/readyz", func(w http.ResponseWriter, r *http.Request) {
		checkCtx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		if err := pgPool.Ping(checkCtx); err != nil {
			httpjson.WriteJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "not_ready", "dependency": "postgres"})
			return
		}
		if err := rdb.Ping(checkCtx).Err(); err != nil {
			httpjson.WriteJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "not_ready", "dependency": "redis"})
			return
		}
		httpjson.WriteJSON(w, http.StatusOK, map[string]string{"status": "ready"})
	})

	r.Get("/v1/meta", func(w http.ResponseWriter, r *http.Request) {
		loc := middleware.LocaleFromContext(r.Context())
		msg := "Stockvera API is operational."
		if loc == middleware.LocaleID {
			msg = "API Stockvera berjalan normal."
		}
		httpjson.WriteJSON(w, http.StatusOK, map[string]any{
			"brand":             "Stockvera",
			"default_locale":    cfg.DefaultLocale,
			"active_locale":     loc,
			"supported_locales": []string{middleware.LocaleEN, middleware.LocaleID},
			"message":           msg,
		})
	})

	r.With(rateLimiter.LimitByIP("register", 5, 15*time.Minute)).Post("/v1/auth/register", authHandler.Register)
	r.With(rateLimiter.LimitByIP("login", 12, time.Minute)).Post("/v1/auth/login", authHandler.Login)
	r.With(rateLimiter.LimitByIP("demo-session", 30, time.Minute)).Post("/v1/demo/session", authHandler.DemoSession)
	r.With(rateLimiter.LimitByIP("refresh", 30, time.Minute)).Post("/v1/auth/refresh", authHandler.Refresh)
	r.Post("/v1/auth/logout", authHandler.Logout)

	r.Route("/v1/public", func(pub chi.Router) {
		pub.Get("/products", intHandler.PublicListProducts)
		pub.Get("/balances", intHandler.PublicListBalances)
	})

	r.Group(func(pr chi.Router) {
		pr.Use(middleware.AuthenticateWithDenylist(tokenSvc, rateLimiter))
		pr.Use(audit.Middleware(auditSvc, logger))

		pr.Get("/v1/auth/me", authHandler.Me)
		pr.Get("/v1/preferences/appearance", prefHandler.GetAppearance)
		pr.Put("/v1/preferences/appearance", prefHandler.UpdateAppearance)
		pr.Get("/v1/preferences/ux", prefHandler.GetUXPreferences)
		pr.Put("/v1/preferences/ux", prefHandler.UpdateUXPreferences)
		pr.Get("/v1/settings/workspace", prefHandler.GetWorkspaceSettings)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER")).Put("/v1/settings/workspace", prefHandler.UpdateWorkspaceSettings)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER", "ACCOUNTANT", "WAREHOUSE")).Get("/v1/reports/dashboard-summary", finHandler.GetDashboardSummary)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER", "ACCOUNTANT", "WAREHOUSE")).Get("/v1/analytics/pulse", finHandler.GetAnalyticsPulse)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER", "ACCOUNTANT", "WAREHOUSE")).Get("/v1/analytics/deep", finHandler.GetDeepAnalytics)

		// Phase 1 Core Catalog, Tax, Pricing & Inventory Ledger Routes
		pr.Get("/v1/locations", catalogHandler.ListLocations)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER")).Post("/v1/locations", catalogHandler.CreateLocation)
		pr.Get("/v1/tax-profiles", catalogHandler.ListTaxProfiles)
		pr.Get("/v1/products", catalogHandler.ListProducts)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER", "WAREHOUSE")).Post("/v1/products", catalogHandler.CreateProduct)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER", "WAREHOUSE")).Patch("/v1/products/{id}", catalogHandler.UpdateProduct)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER", "WAREHOUSE")).Post("/v1/products/{id}/archive", catalogHandler.ArchiveProduct)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER", "WAREHOUSE")).Post("/v1/products/import-csv", catalogHandler.ImportCSV)
		pr.Post("/v1/pricing/quote", catalogHandler.QuotePrice)

		pr.Get("/v1/inventory/balances", invHandler.ListBalances)
		pr.Get("/v1/inventory/ledger", invHandler.ListLedger)
		pr.With(middleware.RequireRoles("OWNER", "MANAGER", "WAREHOUSE")).Post("/v1/inventory/movements", invHandler.RecordMovement)

		pr.With(middleware.RequireModule(pgPool, "wms"), middleware.RequireRoles("OWNER", "MANAGER", "WAREHOUSE")).Route("/v1/wms", func(wr chi.Router) {
			wr.Get("/status", func(w http.ResponseWriter, r *http.Request) {
				httpjson.WriteJSON(w, http.StatusOK, map[string]string{"module": "wms", "status": "ready"})
			})
			wr.Get("/suppliers", wmsHandler.ListSuppliers)
			wr.Post("/suppliers", wmsHandler.CreateSupplier)
			wr.Get("/purchase-orders", wmsHandler.ListPOs)
			wr.Post("/purchase-orders", wmsHandler.CreatePO)
			wr.Post("/purchase-orders/{id}/grn", wmsHandler.PostGRN)
			wr.Get("/transfers", wmsHandler.ListTransfers)
			wr.Post("/transfers", wmsHandler.DispatchTransfer)
			wr.Post("/transfers/{id}/receive", wmsHandler.ReceiveTransfer)
			wr.Get("/opnames", wmsHandler.ListOpnames)
			wr.Post("/opnames", wmsHandler.StartOpname)
			wr.Post("/opnames/{id}/counts", wmsHandler.SubmitOpnameCounts)
			wr.Post("/opnames/{id}/approve", wmsHandler.ApproveOpname)
			wr.Get("/alerts/reorder", wmsHandler.ListReorderAlerts)
			wr.Put("/reorder-point", wmsHandler.SetReorderPoint)
			wr.Get("/batches", wmsHandler.ListBatches)
			wr.Post("/batches", wmsHandler.ReceiveBatch)
			wr.Post("/batches/consume", wmsHandler.ConsumeBatchFEFO)
		})

		pr.Route("/v1/pos", func(posr chi.Router) {
			posr.Use(middleware.RequireModule(pgPool, "pos"), middleware.RequireRoles("OWNER", "MANAGER", "CASHIER"))
			posr.Get("/status", func(w http.ResponseWriter, r *http.Request) {
				httpjson.WriteJSON(w, http.StatusOK, map[string]string{"module": "pos", "status": "ready"})
			})
			posr.Get("/registers", posHandler.ListRegisters)
			posr.Post("/registers", posHandler.CreateRegister)
			posr.Get("/shifts/active", posHandler.GetActiveShift)
			posr.Post("/shifts/open", posHandler.OpenShift)
			posr.Post("/shifts/{id}/cash-movement", posHandler.RecordCashMovement)
			posr.Post("/shifts/{id}/close", posHandler.CloseShift)
			posr.Get("/sync/pull", posHandler.SyncPull)
			posr.Post("/sync/push", posHandler.SyncPush)
			posr.Get("/orders", posHandler.ListOrders)
			posr.With(middleware.RequireRoles("OWNER", "MANAGER")).Put("/supervisor-pin", posHandler.SetSupervisorPIN)
			posr.With(rateLimiter.LimitByIP("pos-return", 10, time.Minute)).Post("/orders/{id}/return", posHandler.ReturnOrder)
			posr.Post("/qris/create", posHandler.CreateQRISIntent)
			posr.Post("/qris/{id}/simulate-paid", posHandler.SimulateQRISPaid)
			posr.Get("/qris/{id}/events", posHandler.QRISStream)
		})

		pr.Route("/v1/reports", func(rr chi.Router) {
			rr.Use(middleware.RequireRoles("OWNER", "MANAGER", "ACCOUNTANT"))
			rr.Get("/margin-abc", finHandler.GetMarginAndABC)
			rr.Get("/coretax-ppn", finHandler.GetCoretaxPPN)
			rr.Get("/coretax-ppn.csv", finHandler.DownloadCoretaxCSV)
		})

		pr.Route("/v1/billing", func(br chi.Router) {
			br.Use(middleware.RequireRoles("OWNER", "MANAGER", "ACCOUNTANT"))
			br.Get("/overview", billHandler.GetOverview)
			br.With(middleware.RequireRoles("OWNER")).Post("/change-plan", billHandler.ChangePlan)
		})

		pr.Route("/v1/integrations", func(ir chi.Router) {
			ir.Use(middleware.RequireRoles("OWNER", "MANAGER"))
			ir.Get("/api-keys", intHandler.ListAPIKeys)
			ir.Post("/api-keys", intHandler.CreateAPIKey)
			ir.Delete("/api-keys/{id}", intHandler.RevokeAPIKey)
			ir.Get("/webhooks", intHandler.ListWebhooks)
			ir.Post("/webhooks", intHandler.CreateWebhook)
			ir.Delete("/webhooks/{id}", intHandler.DeleteWebhook)
			ir.Get("/deliveries", intHandler.ListDeliveries)
			ir.Post("/webhooks/test", intHandler.SendTestWebhook)
			ir.Get("/channels", intHandler.ListChannels)
			ir.Post("/channels", intHandler.ConnectChannel)
			ir.Post("/channels/{id}/mappings", intHandler.AddChannelMapping)
			ir.Post("/channels/{id}/sync", intHandler.SyncChannelStock)
		})

		pr.Route("/v1/team", func(tr chi.Router) {
			tr.Use(middleware.RequireRoles("OWNER", "MANAGER"))
			tr.Get("/users", teamHandler.ListUsers)
			tr.Post("/users", teamHandler.CreateUser)
			tr.Patch("/users/{id}", teamHandler.UpdateUser)
		})

		pr.Route("/v1/audit", func(ar chi.Router) {
			ar.Use(middleware.RequireRoles("OWNER"))
			ar.Get("/logs", auditHandler.ListLogs)
			ar.Get("/archives", auditHandler.ListArchives)
			ar.Get("/archives/{id}", auditHandler.GetArchive)
			ar.Post("/archive-now", auditHandler.ArchiveNow)
		})

		pr.With(middleware.RequireRoles("OWNER")).Post("/v1/demo/seed", demoHandler.SeedSimulation)
	})

	srv := &http.Server{
		Addr:              ":" + cfg.AppPort,
		Handler:           r,
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		logger.Info("starting stockvera api server", "port", cfg.AppPort, "env", cfg.AppEnv)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("http server stopped unexpectedly", "error", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	logger.Info("shutting down stockvera api server")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
