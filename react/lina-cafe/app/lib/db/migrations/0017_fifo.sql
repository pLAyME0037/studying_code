-- ============================================================================
-- 0017_fifo — FIFO cost-lot tracking (wiki/finance.md section 3)
-- ============================================================================
-- Stock cost lots: track received lots per org+product with remaining qty
-- and unit cost (KHR). Used by the FIFO consumption algorithm to determine
-- Cogs/KHR when selling product lines.
-- ============================================================================

CREATE TABLE IF NOT EXISTS stock_cost_lots (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    org_unit_id TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    variant_id TEXT REFERENCES product_variants(id) ON DELETE RESTRICT,
    source_type TEXT NOT NULL CHECK (source_type IN ('GRN', 'OPENING', 'RETURN', 'ADJUST_IN', 'TRANSFER_IN')),
    source_item_id TEXT,
    grn_item_id TEXT REFERENCES goods_receipt_items(id) ON DELETE RESTRICT,
    qty_received_milli INTEGER NOT NULL CHECK (qty_received_milli > 0),
    qty_remaining_milli INTEGER NOT NULL CHECK (qty_remaining_milli >= 0 AND qty_remaining_milli <= qty_received_milli),
    unit_cost_khr INTEGER NOT NULL CHECK (unit_cost_khr >= 0),
    received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_lots_fifo
    ON stock_cost_lots(org_unit_id, product_id, variant_id, qty_remaining_milli, received_at, id);