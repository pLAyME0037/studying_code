-- ============================================================================
-- 0019_import_provenance — maker/checker CSV batches, export audit trail,
-- finance seed/period lock columns, and purchasing/GRN tables used by
-- /pos/receive. Mirrors webc_pos migrations 0016_finance_core + 0019.
-- ============================================================================

-- Lock audit columns on fiscal_periods (status stays OPEN/CLOSED; CLOSED is
-- the locked state for this schema).
ALTER TABLE fiscal_periods ADD COLUMN locked_by TEXT REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE fiscal_periods ADD COLUMN locked_at TEXT;

-- Maker/checker stock CSV imports. Payload columns are written once; only
-- lifecycle columns change through guarded UPDATEs.
CREATE TABLE IF NOT EXISTS import_batches (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    kind TEXT NOT NULL,
    file_name TEXT,
    file_sha256 TEXT NOT NULL,
    file_bytes INTEGER NOT NULL,
    file_text TEXT NOT NULL,
    maker_org TEXT,
    total_rows INTEGER NOT NULL DEFAULT 0,
    clean_rows INTEGER NOT NULL DEFAULT 0,
    reject_rows INTEGER NOT NULL DEFAULT 0,
    reject_report TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'applied', 'rejected')),
    maker_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    made_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    checker_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
    checked_at TEXT,
    applied_at TEXT,
    applied_rows INTEGER,
    unchanged_rows INTEGER
);

-- Append-only record of every CSV download.
CREATE TABLE IF NOT EXISTS export_logs (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    kind TEXT NOT NULL,
    file_name TEXT,
    file_sha256 TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    row_count INTEGER,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ---------------------------------------------------------------------------
-- Chart of accounts + 2026 fiscal periods (webc_pos 0016 seeds)
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO chart_of_accounts (id, account_code, account_name, account_type, normal_balance, is_postable, is_system) VALUES
    ('COA_1000', '1000', 'Assets', 'ASSET', 'DEBIT', 0, 1),
    ('COA_1010', '1010', 'POS Cash Drawer KHR', 'ASSET', 'DEBIT', 1, 1),
    ('COA_1011', '1011', 'POS Cash Drawer USD', 'ASSET', 'DEBIT', 1, 1),
    ('COA_1020', '1020', 'Petty Cash Fund', 'ASSET', 'DEBIT', 1, 1),
    ('COA_1030', '1030', 'Bank and KHQR Clearing', 'ASSET', 'DEBIT', 1, 1),
    ('COA_1100', '1100', 'Accounts Receivable', 'ASSET', 'DEBIT', 1, 1),
    ('COA_1200', '1200', 'Inventory Stock Asset', 'ASSET', 'DEBIT', 1, 1),
    ('COA_1500', '1500', 'Fixed Assets Cost', 'ASSET', 'DEBIT', 1, 1),
    ('COA_1590', '1590', 'Accumulated Depreciation', 'ASSET', 'CREDIT', 1, 1),
    ('COA_2000', '2000', 'Liabilities', 'LIABILITY', 'CREDIT', 0, 1),
    ('COA_2010', '2010', 'Accounts Payable', 'LIABILITY', 'CREDIT', 1, 1),
    ('COA_2020', '2020', 'GRN Unbilled Clearing', 'LIABILITY', 'CREDIT', 1, 1),
    ('COA_2110', '2110', 'Salaries Payable', 'LIABILITY', 'CREDIT', 1, 1),
    ('COA_2120', '2120', 'Tax on Salary Payable', 'LIABILITY', 'CREDIT', 1, 1),
    ('COA_2130', '2130', 'NSSF Payable', 'LIABILITY', 'CREDIT', 1, 1),
    ('COA_2140', '2140', 'Private Insurance Payable', 'LIABILITY', 'CREDIT', 1, 1),
    ('COA_2200', '2200', 'Loans Payable', 'LIABILITY', 'CREDIT', 1, 1),
    ('COA_2300', '2300', 'Dividends Payable', 'LIABILITY', 'CREDIT', 1, 1),
    ('COA_3000', '3000', 'Equity', 'EQUITY', 'CREDIT', 0, 1),
    ('COA_3010', '3010', 'Owner and Investor Paid-In Capital', 'EQUITY', 'CREDIT', 1, 1),
    ('COA_3200', '3200', 'Retained Earnings', 'EQUITY', 'CREDIT', 1, 1),
    ('COA_4000', '4000', 'Revenue', 'REVENUE', 'CREDIT', 0, 1),
    ('COA_4010', '4010', 'POS and E-Shop Sales Revenue', 'REVENUE', 'CREDIT', 1, 1),
    ('COA_4020', '4020', 'Delivery Fee Revenue', 'REVENUE', 'CREDIT', 1, 1),
    ('COA_4900', '4900', 'Realized FX Gain', 'REVENUE', 'CREDIT', 1, 1),
    ('COA_5000', '5000', 'Cost of Goods Sold', 'COGS', 'DEBIT', 0, 1),
    ('COA_5010', '5010', 'Cost of Goods Sold (FIFO)', 'COGS', 'DEBIT', 1, 1),
    ('COA_6000', '6000', 'Operating Expenses', 'EXPENSE', 'DEBIT', 0, 1),
    ('COA_6110', '6110', 'Salaries and Wages Expense', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6120', '6120', 'Employer NSSF Expense', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6130', '6130', 'Employer Insurance Expense', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6210', '6210', 'Staff Snacks, Beverages and Events', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6220', '6220', 'Repairs and Maintenance', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6230', '6230', 'Bank and Card MDR Fees', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6240', '6240', 'Cash Over and Short Variance', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6250', '6250', 'Depreciation Expense', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6510', '6510', 'Inventory Shrinkage and Write-Off', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6610', '6610', 'Loan Interest Expense', 'EXPENSE', 'DEBIT', 1, 1),
    ('COA_6900', '6900', 'Realized FX Loss', 'EXPENSE', 'DEBIT', 1, 1);

INSERT OR IGNORE INTO fiscal_periods (id, period_code, start_date, end_date, status) VALUES
    ('FP-2026-01', '2026-01', '2026-01-01', '2026-01-31', 'OPEN'),
    ('FP-2026-02', '2026-02', '2026-02-01', '2026-02-28', 'OPEN'),
    ('FP-2026-03', '2026-03', '2026-03-01', '2026-03-31', 'OPEN'),
    ('FP-2026-04', '2026-04', '2026-04-01', '2026-04-30', 'OPEN'),
    ('FP-2026-05', '2026-05', '2026-05-01', '2026-05-31', 'OPEN'),
    ('FP-2026-06', '2026-06', '2026-06-01', '2026-06-30', 'OPEN'),
    ('FP-2026-07', '2026-07', '2026-07-01', '2026-07-31', 'OPEN'),
    ('FP-2026-08', '2026-08', '2026-08-01', '2026-08-31', 'OPEN'),
    ('FP-2026-09', '2026-09', '2026-09-01', '2026-09-30', 'OPEN'),
    ('FP-2026-10', '2026-10', '2026-10-01', '2026-10-31', 'OPEN'),
    ('FP-2026-11', '2026-11', '2026-11-01', '2026-11-30', 'OPEN'),
    ('FP-2026-12', '2026-12', '2026-12-01', '2026-12-31', 'OPEN');

-- ---------------------------------------------------------------------------
-- Purchasing + GRN tables (/pos/receive)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vendors (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    vendor_code TEXT NOT NULL UNIQUE,
    vendor_name TEXT NOT NULL,
    contact_name TEXT,
    phone TEXT,
    email TEXT,
    village_id TEXT REFERENCES villages(id) ON DELETE RESTRICT,
    payment_terms_days INTEGER NOT NULL DEFAULT 0 CHECK (payment_terms_days >= 0),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS purchase_orders (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    org_unit_id TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
    vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    po_number TEXT NOT NULL UNIQUE,
    currency_code TEXT NOT NULL DEFAULT 'KHR',
    fx_rate_x100 INTEGER NOT NULL DEFAULT 100 CHECK (fx_rate_x100 > 0),
    total_minor INTEGER NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
    base_total_khr INTEGER NOT NULL DEFAULT 0 CHECK (base_total_khr >= 0),
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'PARTIAL_RECEIVED', 'RECEIVED', 'CANCELLED')),
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    approved_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    variant_id TEXT REFERENCES product_variants(id) ON DELETE RESTRICT,
    ordered_qty_milli INTEGER NOT NULL CHECK (ordered_qty_milli > 0),
    received_qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (received_qty_milli >= 0),
    unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
    unit_cost_khr INTEGER NOT NULL CHECK (unit_cost_khr >= 0)
);

CREATE TABLE IF NOT EXISTS goods_receipts (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    org_unit_id TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
    po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
    vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    grn_number TEXT NOT NULL UNIQUE,
    received_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    journal_entry_id TEXT REFERENCES journals(id) ON DELETE RESTRICT,
    received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS goods_receipt_items (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    grn_id TEXT NOT NULL REFERENCES goods_receipts(id) ON DELETE RESTRICT,
    po_item_id TEXT NOT NULL REFERENCES purchase_order_items(id) ON DELETE RESTRICT,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    variant_id TEXT REFERENCES product_variants(id) ON DELETE RESTRICT,
    received_qty_milli INTEGER NOT NULL CHECK (received_qty_milli > 0),
    unit_cost_khr INTEGER NOT NULL CHECK (unit_cost_khr >= 0)
);

-- Demo vendor + one APPROVED PO so /pos/receive has a working open order.
INSERT OR IGNORE INTO vendors (id, vendor_code, vendor_name, phone, email) VALUES
    ('sd-vendor-1', 'SD-V-01', 'Demo Supply Co.', '012900001', 'supply@demo.kh');

INSERT OR IGNORE INTO purchase_orders
    (id, org_unit_id, vendor_id, po_number, currency_code, fx_rate_x100, total_minor, base_total_khr, status, created_by, approved_by)
VALUES
    ('sd-po-1', 'sd-ou-phm', 'sd-vendor-1', 'PO-2026-001', 'KHR', 100, 200000, 200000, 'APPROVED', 'sd-user-1', 'sd-user-2');

INSERT OR IGNORE INTO purchase_order_items
    (id, po_id, product_id, variant_id, ordered_qty_milli, received_qty_milli, unit_cost_minor, unit_cost_khr)
VALUES
    ('sd-poi-1', 'sd-po-1', 'sd-prod-001', 'sd-var-001', 10000, 0, 20000, 20000),
    ('sd-poi-2', 'sd-po-1', 'sd-prod-002', 'sd-var-002', 5000, 0, 20000, 20000);
