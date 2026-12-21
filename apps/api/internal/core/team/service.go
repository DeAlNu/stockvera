package team

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/auth"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

var (
	ErrStaffQuotaReached      = errors.New("workspace staff limit reached for current plan")
	ErrSelfModifyBlocked      = errors.New("cannot disable or demote your own active account")
	ErrRoleHierarchyViolation = errors.New("insufficient role rank to assign or modify this account")
	ErrLastOwnerBlocked       = errors.New("workspace must keep at least one active OWNER account")
)

var roleRank = map[string]int{
	"OWNER":      4,
	"MANAGER":    3,
	"ACCOUNTANT": 2,
	"WAREHOUSE":  2,
	"CASHIER":    1,
}

var validRoles = map[string]bool{
	"OWNER":      true,
	"MANAGER":    true,
	"WAREHOUSE":  true,
	"CASHIER":    true,
	"ACCOUNTANT": true,
}

func canAssignRole(actorRole, targetCurrentRole, targetNewRole string) bool {
	if actorRole == "OWNER" {
		return true
	}
	if targetCurrentRole == "OWNER" || targetNewRole == "OWNER" {
		return false
	}
	actorRank := roleRank[actorRole]
	if actorRank == 0 {
		return false
	}
	if targetCurrentRole != "" && roleRank[targetCurrentRole] >= actorRank {
		return false
	}
	return roleRank[targetNewRole] < actorRank
}

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

type Member struct {
	ID               uuid.UUID `json:"id"`
	Email            string    `json:"email"`
	FullName         string    `json:"full_name"`
	RoleCode         string    `json:"role_code"`
	PreferredLocale  string    `json:"preferred_locale"`
	HasSupervisorPIN bool      `json:"has_supervisor_pin"`
	IsActive         bool      `json:"is_active"`
	CreatedAt        time.Time `json:"created_at"`
}

type CreateMemberInput struct {
	ActorRole       string `json:"-"`
	Email           string `json:"email"`
	FullName        string `json:"full_name"`
	RoleCode        string `json:"role_code"`
	Password        string `json:"password"`
	SupervisorPIN   string `json:"supervisor_pin"`
	PreferredLocale string `json:"preferred_locale"`
}

func MaxStaffForPlan(planCode string) int {
	switch strings.ToUpper(strings.TrimSpace(planCode)) {
	case "STARTER_FREE":
		return 2
	case "POS_PRO":
		return 5
	case "WMS_PRO":
		return 10
	default:
		return 100000
	}
}

func (s *Service) ListUsers(ctx context.Context, tenantID uuid.UUID) ([]Member, string, int, error) {
	var members []Member
	var planCode string
	var maxStaff int

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT plan_code FROM tenant_entitlements WHERE tenant_id = $1`, tenantID).Scan(&planCode); err != nil {
			return fmt.Errorf("load plan code: %w", err)
		}
		maxStaff = MaxStaffForPlan(planCode)

		rows, err := tx.Query(ctx, `
			SELECT id, email, full_name, role_code, COALESCE(preferred_locale, 'en'),
			       (supervisor_pin_hash IS NOT NULL AND supervisor_pin_hash <> ''), is_active, created_at
			FROM users
			WHERE tenant_id = $1
			ORDER BY created_at ASC
		`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var m Member
			if err := rows.Scan(&m.ID, &m.Email, &m.FullName, &m.RoleCode, &m.PreferredLocale, &m.HasSupervisorPIN, &m.IsActive, &m.CreatedAt); err != nil {
				return err
			}
			members = append(members, m)
		}
		return rows.Err()
	})
	return members, planCode, maxStaff, err
}

func (s *Service) CreateUser(ctx context.Context, tenantID uuid.UUID, in CreateMemberInput) (Member, error) {
	email := strings.ToLower(strings.TrimSpace(in.Email))
	fullName := strings.TrimSpace(in.FullName)
	roleCode := strings.ToUpper(strings.TrimSpace(in.RoleCode))
	loc := "en"
	if strings.EqualFold(strings.TrimSpace(in.PreferredLocale), "id") {
		loc = "id"
	}

	if email == "" || !strings.Contains(email, "@") || fullName == "" || len(email) > 160 || len(fullName) > 120 {
		return Member{}, errors.New("valid email and full_name are required")
	}
	if !validRoles[roleCode] {
		return Member{}, fmt.Errorf("invalid role_code %q", roleCode)
	}
	actorRole := strings.ToUpper(strings.TrimSpace(in.ActorRole))
	if actorRole != "" && !canAssignRole(actorRole, "", roleCode) {
		return Member{}, ErrRoleHierarchyViolation
	}

	pwHash, err := auth.HashPassword(in.Password)
	if err != nil {
		return Member{}, err
	}

	var pinHash *string
	if trimmedPIN := strings.TrimSpace(in.SupervisorPIN); trimmedPIN != "" {
		hashedPIN, pinErr := auth.HashPassword(trimmedPIN)
		if pinErr != nil {
			return Member{}, fmt.Errorf("supervisor_pin: %w", pinErr)
		}
		pinHash = &hashedPIN
	}

	var out Member
	userID := uuid.Must(uuid.NewV7())
	err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var planCode string
		var activeCount int
		if err := tx.QueryRow(ctx, `SELECT plan_code FROM tenant_entitlements WHERE tenant_id = $1`, tenantID).Scan(&planCode); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM users WHERE tenant_id = $1 AND is_active = TRUE`, tenantID).Scan(&activeCount); err != nil {
			return err
		}
		if activeCount >= MaxStaffForPlan(planCode) {
			return ErrStaffQuotaReached
		}

		if err := tx.QueryRow(ctx, `
			INSERT INTO users (id, tenant_id, email, full_name, preferred_locale, password_hash, supervisor_pin_hash, role_code, is_active)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)
			RETURNING id, email, full_name, role_code, COALESCE(preferred_locale, 'en'),
			          (supervisor_pin_hash IS NOT NULL), is_active, created_at
		`, userID, tenantID, email, fullName, loc, pwHash, pinHash, roleCode).Scan(
			&out.ID, &out.Email, &out.FullName, &out.RoleCode, &out.PreferredLocale,
			&out.HasSupervisorPIN, &out.IsActive, &out.CreatedAt,
		); err != nil {
			return err
		}

		_, err := tx.Exec(ctx, `
			INSERT INTO user_preferences (user_id, tenant_id) VALUES ($1, $2)
			ON CONFLICT (user_id) DO NOTHING
		`, userID, tenantID)
		return err
	})
	return out, err
}

func (s *Service) UpdateUser(ctx context.Context, tenantID, actorID, targetID uuid.UUID, roleCode string, isActive bool) (Member, error) {
	role := strings.ToUpper(strings.TrimSpace(roleCode))
	if !validRoles[role] {
		return Member{}, fmt.Errorf("invalid role_code %q", role)
	}
	if targetID == actorID && (!isActive || role != "OWNER") {
		return Member{}, ErrSelfModifyBlocked
	}

	var out Member
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var actorRole string
		if err := tx.QueryRow(ctx, `SELECT role_code FROM users WHERE tenant_id = $1 AND id = $2`, tenantID, actorID).Scan(&actorRole); err != nil {
			return err
		}
		var targetCurrentRole string
		var targetCurrentlyActive bool
		if err := tx.QueryRow(ctx, `
			SELECT role_code, is_active FROM users WHERE tenant_id = $1 AND id = $2 FOR UPDATE
		`, tenantID, targetID).Scan(&targetCurrentRole, &targetCurrentlyActive); err != nil {
			return err
		}

		if !canAssignRole(strings.ToUpper(actorRole), strings.ToUpper(targetCurrentRole), role) {
			return ErrRoleHierarchyViolation
		}

		// Prevent removing or deactivating the last active OWNER in a workspace.
		if strings.ToUpper(targetCurrentRole) == "OWNER" && targetCurrentlyActive && (role != "OWNER" || !isActive) {
			var activeOwners int
			if err := tx.QueryRow(ctx, `
				SELECT COUNT(*) FROM users WHERE tenant_id = $1 AND role_code = 'OWNER' AND is_active = TRUE
			`, tenantID).Scan(&activeOwners); err != nil {
				return err
			}
			if activeOwners <= 1 {
				return ErrLastOwnerBlocked
			}
		}

		return tx.QueryRow(ctx, `
			UPDATE users
			SET role_code = $3, is_active = $4
			WHERE tenant_id = $1 AND id = $2
			RETURNING id, email, full_name, role_code, COALESCE(preferred_locale, 'en'),
			          (supervisor_pin_hash IS NOT NULL AND supervisor_pin_hash <> ''), is_active, created_at
		`, tenantID, targetID, role, isActive).Scan(
			&out.ID, &out.Email, &out.FullName, &out.RoleCode, &out.PreferredLocale,
			&out.HasSupervisorPIN, &out.IsActive, &out.CreatedAt,
		)
	})
	return out, err
}
