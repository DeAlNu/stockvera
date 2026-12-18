package integration

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

var validChannelCodes = map[string]bool{
	"SHOPEE":      true,
	"TOKOPEDIA":   true,
	"TIKTOK_SHOP": true,
	"WOOCOMMERCE": true,
}

type ChannelMappingView struct {
	ID             uuid.UUID       `json:"id"`
	ProductID      uuid.UUID       `json:"product_id"`
	SKU            string          `json:"sku"`
	ProductName    string          `json:"product_name"`
	ExternalItemID string          `json:"external_item_id"`
	ExternalSKU    string          `json:"external_sku"`
	LastPushedQty  decimal.Decimal `json:"last_pushed_qty"`
	LastSyncedAt   *time.Time      `json:"last_synced_at,omitempty"`
}

type ChannelConnectionView struct {
	ID             uuid.UUID            `json:"id"`
	ChannelCode    string               `json:"channel_code"`
	ShopName       string               `json:"shop_name"`
	ShopExternalID string               `json:"shop_external_id"`
	SyncLocationID uuid.UUID            `json:"sync_location_id"`
	LocationCode   string               `json:"location_code"`
	AutoSyncStock  bool                 `json:"auto_sync_stock"`
	BufferQty      decimal.Decimal      `json:"buffer_qty"`
	Status         string               `json:"status"`
	LastSyncedAt   *time.Time           `json:"last_synced_at,omitempty"`
	Mappings       []ChannelMappingView `json:"mappings"`
}

type ChannelSyncLogView struct {
	ID           uuid.UUID `json:"id"`
	ConnectionID uuid.UUID `json:"connection_id"`
	ChannelCode  string    `json:"channel_code"`
	ShopName     string    `json:"shop_name"`
	Direction    string    `json:"direction"`
	ItemsSynced  int       `json:"items_synced"`
	Status       string    `json:"status"`
	Summary      string    `json:"summary"`
	SyncedAt     time.Time `json:"synced_at"`
}

func (s *Service) ListChannels(ctx context.Context, tenantID uuid.UUID) ([]ChannelConnectionView, []ChannelSyncLogView, error) {
	var connections []ChannelConnectionView
	var logs []ChannelSyncLogView

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT cc.id, cc.channel_code, cc.shop_name, cc.shop_external_id, cc.sync_location_id, l.code,
			       cc.auto_sync_stock, cc.buffer_qty, cc.status, cc.last_synced_at
			FROM channel_connections cc
			JOIN locations l ON l.id = cc.sync_location_id
			WHERE cc.tenant_id = $1
			ORDER BY cc.created_at DESC
		`, tenantID)
		if err != nil {
			return err
		}
		for rows.Next() {
			var c ChannelConnectionView
			if err := rows.Scan(
				&c.ID, &c.ChannelCode, &c.ShopName, &c.ShopExternalID, &c.SyncLocationID, &c.LocationCode,
				&c.AutoSyncStock, &c.BufferQty, &c.Status, &c.LastSyncedAt,
			); err != nil {
				rows.Close()
				return err
			}
			connections = append(connections, c)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}

		for idx := range connections {
			mRows, mErr := tx.Query(ctx, `
				SELECT m.id, m.product_id, p.sku, p.name, m.external_item_id, m.external_sku, m.last_pushed_qty, m.last_synced_at
				FROM channel_sku_mappings m
				JOIN products p ON p.id = m.product_id
				WHERE m.tenant_id = $1 AND m.connection_id = $2
				ORDER BY p.sku ASC
			`, tenantID, connections[idx].ID)
			if mErr != nil {
				return mErr
			}
			for mRows.Next() {
				var m ChannelMappingView
				if sErr := mRows.Scan(&m.ID, &m.ProductID, &m.SKU, &m.ProductName, &m.ExternalItemID, &m.ExternalSKU, &m.LastPushedQty, &m.LastSyncedAt); sErr != nil {
					mRows.Close()
					return sErr
				}
				connections[idx].Mappings = append(connections[idx].Mappings, m)
			}
			mRows.Close()
		}

		lRows, lErr := tx.Query(ctx, `
			SELECT sl.id, sl.connection_id, cc.channel_code, cc.shop_name, sl.direction, sl.items_synced, sl.status, sl.summary, sl.synced_at
			FROM channel_sync_logs sl
			JOIN channel_connections cc ON cc.id = sl.connection_id
			WHERE sl.tenant_id = $1
			ORDER BY sl.synced_at DESC
			LIMIT 25
		`, tenantID)
		if lErr != nil {
			return lErr
		}
		defer lRows.Close()
		for lRows.Next() {
			var lg ChannelSyncLogView
			if sErr := lRows.Scan(&lg.ID, &lg.ConnectionID, &lg.ChannelCode, &lg.ShopName, &lg.Direction, &lg.ItemsSynced, &lg.Status, &lg.Summary, &lg.SyncedAt); sErr != nil {
				return sErr
			}
			logs = append(logs, lg)
		}
		return lRows.Err()
	})
	return connections, logs, err
}

func (s *Service) ConnectChannel(ctx context.Context, tenantID, syncLocationID uuid.UUID, channelCode, shopName, shopExternalID string, bufferQty decimal.Decimal) (uuid.UUID, error) {
	code := strings.ToUpper(strings.TrimSpace(channelCode))
	if !validChannelCodes[code] {
		return uuid.Nil, fmt.Errorf("unsupported channel %q", channelCode)
	}
	name := strings.TrimSpace(shopName)
	extID := strings.TrimSpace(shopExternalID)
	if name == "" || extID == "" || bufferQty.IsNegative() {
		return uuid.Nil, errors.New("shop_name, shop_external_id, and non-negative buffer_qty are required")
	}
	id := uuid.Must(uuid.NewV7())
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO channel_connections (id, tenant_id, channel_code, shop_name, shop_external_id, sync_location_id, buffer_qty)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT (tenant_id, channel_code, shop_external_id) DO UPDATE
			SET shop_name = EXCLUDED.shop_name,
			    sync_location_id = EXCLUDED.sync_location_id,
			    buffer_qty = EXCLUDED.buffer_qty,
			    status = 'CONNECTED'
			RETURNING id
		`, id, tenantID, code, name, extID, syncLocationID, bufferQty.Round(4)).Scan(&id)
	})
	return id, err
}

func (s *Service) AddChannelMapping(ctx context.Context, tenantID, connectionID, productID uuid.UUID, externalItemID, externalSKU string) (uuid.UUID, error) {
	extItem := strings.TrimSpace(externalItemID)
	extSku := strings.TrimSpace(externalSKU)
	if extItem == "" || extSku == "" {
		return uuid.Nil, errors.New("external_item_id and external_sku are required")
	}
	id := uuid.Must(uuid.NewV7())
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO channel_sku_mappings (id, tenant_id, connection_id, product_id, external_item_id, external_sku)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (tenant_id, connection_id, product_id) DO UPDATE
			SET external_item_id = EXCLUDED.external_item_id,
			    external_sku = EXCLUDED.external_sku
			RETURNING id
		`, id, tenantID, connectionID, productID, extItem, extSku).Scan(&id)
	})
	return id, err
}

// SyncChannelStock pushes buffer-protected stock quantities for mapped SKUs and emits an outbox event.
func (s *Service) SyncChannelStock(ctx context.Context, tenantID, connectionID uuid.UUID) (ChannelSyncLogView, error) {
	var out ChannelSyncLogView
	now := time.Now().UTC()

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var syncLocID uuid.UUID
		var channelCode, shopName string
		var bufferQty decimal.Decimal
		if err := tx.QueryRow(ctx, `
			SELECT sync_location_id, channel_code, shop_name, buffer_qty
			FROM channel_connections
			WHERE tenant_id = $1 AND id = $2
		`, tenantID, connectionID).Scan(&syncLocID, &channelCode, &shopName, &bufferQty); err != nil {
			return fmt.Errorf("channel connection not found: %w", err)
		}

		rows, err := tx.Query(ctx, `
			SELECT m.id, m.product_id, m.external_sku, COALESCE(sb.qty_on_hand, 0)
			FROM channel_sku_mappings m
			LEFT JOIN stock_balances sb ON sb.tenant_id = m.tenant_id AND sb.location_id = $3 AND sb.product_id = m.product_id
			WHERE m.tenant_id = $1 AND m.connection_id = $2
		`, tenantID, connectionID, syncLocID)
		if err != nil {
			return err
		}

		type pushItem struct {
			mappingID uuid.UUID
			extSKU    string
			pushQty   decimal.Decimal
		}
		var updates []pushItem
		for rows.Next() {
			var mid, pid uuid.UUID
			var extSku string
			var onHand decimal.Decimal
			if sErr := rows.Scan(&mid, &pid, &extSku, &onHand); sErr != nil {
				rows.Close()
				return sErr
			}
			avail := onHand.Sub(bufferQty).Round(4)
			if avail.IsNegative() {
				avail = decimal.Zero
			}
			updates = append(updates, pushItem{mappingID: mid, extSKU: extSku, pushQty: avail})
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}

		for _, u := range updates {
			if _, uErr := tx.Exec(ctx, `
				UPDATE channel_sku_mappings
				SET last_pushed_qty = $2, last_synced_at = $3
				WHERE id = $1
			`, u.mappingID, u.pushQty, now); uErr != nil {
				return uErr
			}
		}

		if _, err := tx.Exec(ctx, `
			UPDATE channel_connections SET last_synced_at = $2 WHERE id = $1
		`, connectionID, now); err != nil {
			return err
		}

		summary := fmt.Sprintf("Pushed stock with %s buffer across %d mapped SKU(s) to %s", bufferQty.StringFixed(0), len(updates), shopName)
		logID := uuid.Must(uuid.NewV7())
		if err := tx.QueryRow(ctx, `
			INSERT INTO channel_sync_logs (id, tenant_id, connection_id, direction, items_synced, status, summary, synced_at)
			VALUES ($1, $2, $3, 'PUSH_STOCK', $4, 'SUCCESS', $5, $6)
			RETURNING id, connection_id, direction, items_synced, status, summary, synced_at
		`, logID, tenantID, connectionID, len(updates), summary, now).Scan(
			&out.ID, &out.ConnectionID, &out.Direction, &out.ItemsSynced, &out.Status, &out.Summary, &out.SyncedAt,
		); err != nil {
			return err
		}
		out.ChannelCode = channelCode
		out.ShopName = shopName

		payloadBytes, _ := json.Marshal(map[string]any{
			"connection_id": connectionID.String(),
			"channel_code":  channelCode,
			"items_synced":  len(updates),
			"synced_at":     now.Format(time.RFC3339),
		})
		_, err = tx.Exec(ctx, `
			INSERT INTO outbox_events (id, tenant_id, event_type, payload)
			VALUES ($1, $2, 'channel.stock_pushed', $3)
		`, uuid.Must(uuid.NewV7()), tenantID, payloadBytes)
		return err
	})
	return out, err
}
