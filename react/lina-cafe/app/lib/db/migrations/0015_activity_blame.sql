-- ============================================================================
-- 0015_activity_blame -- make the activity/audit tables usable as trackers.
--
-- audit_logs keeps the old who/what/before/after columns and gains the
-- "blame protocol" context: the actor's role at the time, request path,
-- source IP, user agent, a free-text reason and a severity badge. Existing
-- rows keep sane defaults, writers fill them from the request.
--
-- customer_interactions gains visitor_id (anonymous device cookie) and
-- source (STORE/POS) so the storefront can log VIEW/CART/PURCHASE activity
-- for guests without inventing a customers row per click.
-- ============================================================================

ALTER TABLE audit_logs ADD COLUMN actor_role TEXT;
ALTER TABLE audit_logs ADD COLUMN ip TEXT;
ALTER TABLE audit_logs ADD COLUMN user_agent TEXT;
ALTER TABLE audit_logs ADD COLUMN request_path TEXT;
ALTER TABLE audit_logs ADD COLUMN reason TEXT;
ALTER TABLE audit_logs ADD COLUMN severity TEXT NOT NULL DEFAULT 'INFO';
ALTER TABLE audit_logs ADD COLUMN source TEXT NOT NULL DEFAULT 'POS';

CREATE INDEX IF NOT EXISTS idx_audit_logs_created
    ON audit_logs(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user
    ON audit_logs(user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_table
    ON audit_logs(table_name, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_severity
    ON audit_logs(severity, created_at DESC, id DESC);

ALTER TABLE customer_interactions ADD COLUMN visitor_id TEXT;
ALTER TABLE customer_interactions ADD COLUMN source TEXT NOT NULL DEFAULT 'POS';

-- The FK <select> engine scopes every option list to deleted_at IS NULL,
-- interaction_kind_dicts (0014) is a fixed enum and never needed one.
ALTER TABLE interaction_kind_dicts ADD COLUMN deleted_at TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_customer_interactions_visitor
    ON customer_interactions(visitor_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_customer_interactions_source
    ON customer_interactions(source, kind, created_at DESC, id DESC);
