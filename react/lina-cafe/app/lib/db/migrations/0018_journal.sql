-- ============================================================================
-- 0018_journal — Journal entry system (wiki/finance.md section 3)
-- ============================================================================
-- Chart of accounts: postable accounts for journal entries.
-- Journals: posted entries with debits/credits balancing.
-- Journal lines: individual debit/credit lines per account.
-- ============================================================================

-- Chart of accounts: all postable accounts
CREATE TABLE IF NOT EXISTS chart_of_accounts (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    parent_id TEXT REFERENCES chart_of_accounts(id) ON DELETE SET NULL,
    account_code TEXT NOT NULL UNIQUE,
    account_name TEXT NOT NULL,
    account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE')),
    normal_balance TEXT NOT NULL CHECK (normal_balance IN ('DEBIT', 'CREDIT')),
    is_postable INTEGER NOT NULL DEFAULT 1 CHECK (is_postable IN (0, 1)),
    is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT DEFAULT NULL
);

-- Fiscal periods: tracking open/closed periods for journal posting
CREATE TABLE IF NOT EXISTS fiscal_periods (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    period_code TEXT NOT NULL UNIQUE, -- e.g. "202401", "202402"
    start_date TEXT NOT NULL,         -- YYYY-MM-DD
    end_date TEXT NOT NULL,           -- YYYY-MM-DD
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT DEFAULT NULL
);

-- Journal entries: posted entries
CREATE TABLE IF NOT EXISTS journals (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    org_unit_id TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
    fiscal_period_id TEXT NOT NULL REFERENCES fiscal_periods(id) ON DELETE RESTRICT,
    reference_type TEXT NOT NULL, -- e.g. 'SALE', 'ADJUSTMENT', 'RETURN', 'TRANSFER'
    reference_id TEXT,              -- linked ID (order, invoice, etc.)
    description TEXT NOT NULL,
    posted_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    post_date TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'DRAFT')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT DEFAULT NULL
);

-- Journal lines: individual debit/credit entries per journal
CREATE TABLE IF NOT EXISTS journal_lines (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    journal_id TEXT NOT NULL REFERENCES journals(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,
    is_debit INTEGER NOT NULL CHECK (is_debit IN (0, 1)),
    base_amount_khr INTEGER NOT NULL CHECK (base_amount_khr >= 0),
    memo TEXT DEFAULT NULL, -- JSON: optional extra info
    sort_order INTEGER NOT NULL DEFAULT 0
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_journal_lines_journal ON journal_lines(journal_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines(account_id, is_debit);
CREATE INDEX IF NOT EXISTS idx_journals_period ON journals(fiscal_period_id);
CREATE INDEX IF NOT EXISTS idx_journals_posted_by ON journals(posted_by);
CREATE INDEX IF NOT EXISTS idx_fiscal_periods_status ON fiscal_periods(status, start_date, end_date);