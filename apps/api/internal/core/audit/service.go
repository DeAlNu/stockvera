package audit

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

func (s *Service) IsDemoTenant(ctx context.Context, tenantID uuid.UUID) bool {
	var isDemo bool
	_ = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT COALESCE(is_demo, FALSE) FROM tenants WHERE id = $1`, tenantID).Scan(&isDemo)
	})
	return isDemo
}

type LogEntry struct {
	ID           uuid.UUID       `json:"id"`
	ActorUserID  *uuid.UUID      `json:"actor_user_id,omitempty"`
	ActorName    string          `json:"actor_name"`
	ActorEmail   string          `json:"actor_email"`
	ActorRole    string          `json:"actor_role"`
	Action       string          `json:"action"`
	ResourceType string          `json:"resource_type"`
	ResourceID   string          `json:"resource_id"`
	Summary      string          `json:"summary"`
	Metadata     json.RawMessage `json:"metadata"`
	IPAddress    string          `json:"ip_address"`
	OccurredAt   time.Time       `json:"occurred_at"`
}

type EntryInput struct {
	ActorUserID  *uuid.UUID
	ActorName    string
	ActorEmail   string
	ActorRole    string
	Action       string
	ResourceType string
	ResourceID   string
	Summary      string
	Metadata     map[string]any
	IPAddress    string
}

type LogFilter struct {
	ActorID  *uuid.UUID
	Action   string
	Query    string
	From     *time.Time
	To       *time.Time
	SortBy   string
	SortDir  string
	Page     int
	PageSize int
}

type LogPage struct {
	Items      []LogEntry `json:"items"`
	Total      int        `json:"total"`
	Page       int        `json:"page"`
	PageSize   int        `json:"page_size"`
	TotalPages int        `json:"total_pages"`
}

type ArchiveSummary struct {
	ID               uuid.UUID      `json:"id"`
	PeriodStart      time.Time      `json:"period_start"`
	PeriodEnd        time.Time      `json:"period_end"`
	RecordCount      int            `json:"record_count"`
	SummaryByAction  map[string]int `json:"summary_by_action"`
	SummaryByActor   map[string]int `json:"summary_by_actor"`
	ArchivedByUserID *uuid.UUID     `json:"archived_by_user_id,omitempty"`
	ArchivedAt       time.Time      `json:"archived_at"`
}

type ArchiveDetail struct {
	ArchiveSummary
	ArchivedEntries []LogEntry `json:"archived_entries"`
}

func (s *Service) Log(ctx context.Context, tenantID uuid.UUID, in EntryInput) error {
	metaBytes := []byte("{}")
	if in.Metadata != nil {
		if b, err := json.Marshal(in.Metadata); err == nil {
			metaBytes = b
		}
	}

	return db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		id := uuid.Must(uuid.NewV7())
		_, err := tx.Exec(ctx, `
			INSERT INTO staff_activity_logs (
				id, tenant_id, actor_user_id, actor_name, actor_email, actor_role,
				action, resource_type, resource_id, summary, metadata, ip_address, occurred_at
			) VALUES (
				$1, $2, $3,
				COALESCE(NULLIF($4, ''), (SELECT full_name FROM users WHERE id = $3), $5),
				$5, $6, $7, $8, $9, $10, $11::jsonb, $12, NOW()
			)
		`, id, tenantID, in.ActorUserID, strings.TrimSpace(in.ActorName), strings.TrimSpace(in.ActorEmail),
			strings.TrimSpace(in.ActorRole), strings.TrimSpace(in.Action), strings.TrimSpace(in.ResourceType),
			strings.TrimSpace(in.ResourceID), strings.TrimSpace(in.Summary), string(metaBytes), strings.TrimSpace(in.IPAddress))
		return err
	})
}

func sanitizeSort(sortBy, sortDir string) (string, string) {
	col := "occurred_at"
	switch strings.ToLower(strings.TrimSpace(sortBy)) {
	case "action":
		col = "action"
	case "actor_name":
		col = "actor_name"
	case "resource_type":
		col = "resource_type"
	case "occurred_at":
		col = "occurred_at"
	}
	dir := "DESC"
	if strings.EqualFold(strings.TrimSpace(sortDir), "asc") {
		dir = "ASC"
	}
	return col, dir
}

func (s *Service) ListLogs(ctx context.Context, tenantID uuid.UUID, f LogFilter) (LogPage, error) {
	page := f.Page
	if page < 1 {
		page = 1
	}
	pageSize := f.PageSize
	if pageSize <= 0 {
		pageSize = 25
	}
	if pageSize > 100 {
		pageSize = 100
	}

	col, dir := sanitizeSort(f.SortBy, f.SortDir)
	offset := (page - 1) * pageSize

	var res LogPage
	res.Items = []LogEntry{}
	res.Page = page
	res.PageSize = pageSize

	var actorStr string
	if f.ActorID != nil {
		actorStr = f.ActorID.String()
	}

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		sqlQuery := fmt.Sprintf(`
			SELECT id, actor_user_id, actor_name, actor_email, actor_role,
			       action, resource_type, resource_id, summary, metadata, ip_address, occurred_at,
			       COUNT(*) OVER() AS total_count
			FROM staff_activity_logs
			WHERE ($1 = '' OR actor_user_id::text = $1)
			  AND ($2 = '' OR action = $2)
			  AND ($3 = '' OR actor_name ILIKE '%%' || $3 || '%%' OR actor_email ILIKE '%%' || $3 || '%%' OR action ILIKE '%%' || $3 || '%%' OR summary ILIKE '%%' || $3 || '%%' OR resource_id ILIKE '%%' || $3 || '%%')
			  AND ($4::timestamptz IS NULL OR occurred_at >= $4)
			  AND ($5::timestamptz IS NULL OR occurred_at <= $5)
			ORDER BY %s %s, id DESC
			LIMIT $6 OFFSET $7
		`, col, dir)

		rows, qErr := tx.Query(ctx, sqlQuery,
			actorStr,
			strings.ToUpper(strings.TrimSpace(f.Action)),
			strings.TrimSpace(f.Query),
			f.From,
			f.To,
			pageSize,
			offset,
		)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()

		for rows.Next() {
			var it LogEntry
			var totalCount int
			if sErr := rows.Scan(
				&it.ID, &it.ActorUserID, &it.ActorName, &it.ActorEmail, &it.ActorRole,
				&it.Action, &it.ResourceType, &it.ResourceID, &it.Summary, &it.Metadata,
				&it.IPAddress, &it.OccurredAt, &totalCount,
			); sErr != nil {
				return sErr
			}
			res.Total = totalCount
			res.Items = append(res.Items, it)
		}
		return rows.Err()
	})
	if err != nil {
		return res, err
	}

	if res.Total > 0 {
		res.TotalPages = (res.Total + pageSize - 1) / pageSize
	} else {
		res.TotalPages = 1
	}
	return res, nil
}

func (s *Service) ListArchives(ctx context.Context, tenantID uuid.UUID) ([]ArchiveSummary, error) {
	items := []ArchiveSummary{}
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, qErr := tx.Query(ctx, `
			SELECT id, period_start, period_end, record_count, summary_by_action, summary_by_actor, archived_by_user_id, archived_at
			FROM staff_activity_archives
			ORDER BY period_end DESC, archived_at DESC
			LIMIT 100
		`)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()

		for rows.Next() {
			var a ArchiveSummary
			var actRaw, actrRaw []byte
			if sErr := rows.Scan(
				&a.ID, &a.PeriodStart, &a.PeriodEnd, &a.RecordCount,
				&actRaw, &actrRaw, &a.ArchivedByUserID, &a.ArchivedAt,
			); sErr != nil {
				return sErr
			}
			a.SummaryByAction = map[string]int{}
			a.SummaryByActor = map[string]int{}
			_ = json.Unmarshal(actRaw, &a.SummaryByAction)
			_ = json.Unmarshal(actrRaw, &a.SummaryByActor)
			items = append(items, a)
		}
		return rows.Err()
	})
	return items, err
}

func (s *Service) GetArchive(ctx context.Context, tenantID, archiveID uuid.UUID) (ArchiveDetail, error) {
	var detail ArchiveDetail
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var actRaw, actrRaw, entriesRaw []byte
		qErr := tx.QueryRow(ctx, `
			SELECT id, period_start, period_end, record_count, summary_by_action, summary_by_actor, archived_entries, archived_by_user_id, archived_at
			FROM staff_activity_archives
			WHERE id = $1
		`, archiveID).Scan(
			&detail.ID, &detail.PeriodStart, &detail.PeriodEnd, &detail.RecordCount,
			&actRaw, &actrRaw, &entriesRaw, &detail.ArchivedByUserID, &detail.ArchivedAt,
		)
		if qErr != nil {
			return qErr
		}
		detail.SummaryByAction = map[string]int{}
		detail.SummaryByActor = map[string]int{}
		detail.ArchivedEntries = []LogEntry{}
		_ = json.Unmarshal(actRaw, &detail.SummaryByAction)
		_ = json.Unmarshal(actrRaw, &detail.SummaryByActor)
		_ = json.Unmarshal(entriesRaw, &detail.ArchivedEntries)
		return nil
	})
	return detail, err
}

func (s *Service) ArchiveOlderThan(ctx context.Context, tenantID uuid.UUID, actorUserID *uuid.UUID, olderThanDays int) (ArchiveSummary, error) {
	var summary ArchiveSummary
	summary.SummaryByAction = map[string]int{}
	summary.SummaryByActor = map[string]int{}

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var query string
		var args []any
		if olderThanDays <= 0 {
			query = `
				SELECT id, actor_user_id, actor_name, actor_email, actor_role,
				       action, resource_type, resource_id, summary, metadata, ip_address, occurred_at
				FROM staff_activity_logs
				ORDER BY occurred_at ASC, id ASC
				FOR UPDATE
			`
		} else {
			query = `
				SELECT id, actor_user_id, actor_name, actor_email, actor_role,
				       action, resource_type, resource_id, summary, metadata, ip_address, occurred_at
				FROM staff_activity_logs
				WHERE occurred_at <= NOW() - make_interval(days => $1)
				ORDER BY occurred_at ASC, id ASC
				FOR UPDATE
			`
			args = append(args, olderThanDays)
		}

		rows, qErr := tx.Query(ctx, query, args...)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()

		var entries []LogEntry
		var ids []uuid.UUID
		for rows.Next() {
			var it LogEntry
			if sErr := rows.Scan(
				&it.ID, &it.ActorUserID, &it.ActorName, &it.ActorEmail, &it.ActorRole,
				&it.Action, &it.ResourceType, &it.ResourceID, &it.Summary, &it.Metadata,
				&it.IPAddress, &it.OccurredAt,
			); sErr != nil {
				return sErr
			}
			entries = append(entries, it)
			ids = append(ids, it.ID)
			summary.SummaryByAction[it.Action]++
			actorKey := it.ActorEmail
			if actorKey == "" {
				actorKey = it.ActorName
			}
			if actorKey == "" {
				actorKey = "system"
			}
			summary.SummaryByActor[actorKey]++
		}
		if rows.Err() != nil {
			return rows.Err()
		}

		if len(entries) == 0 {
			summary.RecordCount = 0
			return nil
		}

		summary.ID = uuid.Must(uuid.NewV7())
		summary.PeriodStart = entries[0].OccurredAt
		summary.PeriodEnd = entries[len(entries)-1].OccurredAt
		summary.RecordCount = len(entries)
		summary.ArchivedByUserID = actorUserID
		summary.ArchivedAt = time.Now().UTC()

		actBytes, _ := json.Marshal(summary.SummaryByAction)
		actrBytes, _ := json.Marshal(summary.SummaryByActor)
		entriesBytes, _ := json.Marshal(entries)

		if _, err := tx.Exec(ctx, `
			INSERT INTO staff_activity_archives (
				id, tenant_id, period_start, period_end, record_count,
				summary_by_action, summary_by_actor, archived_entries, archived_by_user_id, archived_at
			) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, $10)
		`, summary.ID, tenantID, summary.PeriodStart, summary.PeriodEnd, summary.RecordCount,
			string(actBytes), string(actrBytes), string(entriesBytes), actorUserID, summary.ArchivedAt); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `DELETE FROM staff_activity_logs WHERE id = ANY($1)`, ids); err != nil {
			return err
		}
		return nil
	})

	if errors.Is(err, pgx.ErrNoRows) {
		return summary, nil
	}
	return summary, err
}

func (s *Service) RunScheduledArchives(ctx context.Context) (int, error) {
	rows, err := s.pool.Query(ctx, `SELECT tenant_id, interval_days FROM audit_list_auto_archive_tenants()`)
	if err != nil {
		return 0, err
	}
	defer rows.Close()

	type target struct {
		tenantID     uuid.UUID
		intervalDays int
	}
	var targets []target
	for rows.Next() {
		var t target
		if err := rows.Scan(&t.tenantID, &t.intervalDays); err != nil {
			return 0, err
		}
		targets = append(targets, t)
	}
	if err := rows.Err(); err != nil {
		return 0, err
	}

	totalArchived := 0
	for _, t := range targets {
		arch, archErr := s.ArchiveOlderThan(ctx, t.tenantID, nil, t.intervalDays)
		if archErr != nil {
			continue
		}
		totalArchived += arch.RecordCount
	}
	return totalArchived, nil
}
