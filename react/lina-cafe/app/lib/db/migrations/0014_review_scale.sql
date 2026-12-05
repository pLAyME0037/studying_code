-- ============================================================================
-- 0014_review_scale -- make product_reviews + customer_interactions hold
-- under large data without changing the app's soft-delete contract.
--
-- product_reviews:
--   * thread metadata (root_id/depth), feature flags, and denormalized
--     like_count/reply_count so a page read never COUNTs the whole tree;
--   * keyset-friendly indexes (product feed, parent feed, user feed, rating
--     filter) and one live root review per user/product;
--   * products gets review_count / rating_count / rating_sum / comment_count
--     plus product_review_stars(product_id, rating, count) so the product
--     page is O(1) instead of COUNT(*)/AVG() over every review.
--   * SQLite triggers keep the counters exact through the existing
--     product/user soft-delete cascades. MySQL/Postgres have no triggers
--     (repo convention), so the C/TS writers update the same counters.
--
-- customer_interactions:
--   * interaction_type TEXT -> kind INTEGER backed by
--     interaction_kind_dicts (typed enum, still a FK select in POS);
--   * flags INTEGER for independent booleans (edited/pinned/system/private);
--   * customer_interaction_kinds(interaction_id, kind) edge rows, so one
--     interaction can carry several kinds later without overloading bits.
--   * raw_payload stays JSON (event log, not a typed review row).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. The 0012 soft-delete triggers reference product_reviews (and the user
--    triggers also customer_interactions). SQLite validates trigger bodies
--    when a referenced table is DROPped, so remove them for the rebuild and
--    re-create the exact 0012 bodies at the end.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_soft_del_products;
DROP TRIGGER IF EXISTS trg_restore_products;
DROP TRIGGER IF EXISTS trg_soft_del_users;
DROP TRIGGER IF EXISTS trg_restore_users;
DROP TRIGGER IF EXISTS trg_soft_del_customers;
DROP TRIGGER IF EXISTS trg_restore_customers;

-- ---------------------------------------------------------------------------
-- 1. product_reviews: new physical shape, then copy every old row.
-- ---------------------------------------------------------------------------
CREATE TABLE product_reviews_new (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    parent_id TEXT REFERENCES product_reviews(id) ON DELETE SET NULL,
    root_id TEXT REFERENCES product_reviews(id) ON DELETE SET NULL,
    depth INTEGER NOT NULL DEFAULT 0 CHECK (depth >= 0 AND depth <= 5),
    rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
    body TEXT NOT NULL,
    flags INTEGER NOT NULL DEFAULT 0,
    like_count INTEGER NOT NULL DEFAULT 0,
    reply_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT DEFAULT NULL,
    CHECK (
        (parent_id IS NULL AND root_id IS NULL AND depth = 0)
        OR (parent_id IS NOT NULL AND root_id IS NOT NULL
            AND depth >= 1 AND depth <= 5)
    )
);

-- Resolve the thread root once (old handlers flatten replies, but this also
-- copes with deeper legacy rows).
WITH RECURSIVE thread(id, root_id, depth) AS (
    SELECT id, id, 0 FROM product_reviews WHERE parent_id IS NULL
    UNION ALL
    SELECT child.id, thread.root_id, thread.depth + 1
    FROM product_reviews child JOIN thread ON child.parent_id = thread.id
    WHERE thread.depth < 5
)
INSERT INTO product_reviews_new (
    id, product_id, user_id, parent_id, root_id, depth, rating, body,
    flags, like_count, reply_count, created_at, updated_at, deleted_at
)
SELECT r.id, r.product_id, r.user_id, r.parent_id,
       CASE WHEN r.parent_id IS NULL THEN NULL
            ELSE COALESCE(thread.root_id, r.parent_id) END,
       CASE WHEN r.parent_id IS NULL THEN 0
            ELSE COALESCE(thread.depth, 1) END,
       r.rating, r.body, 0,
       (SELECT COUNT(*) FROM review_likes l WHERE l.review_id = r.id),
       (SELECT COUNT(*) FROM product_reviews c
         WHERE c.parent_id = r.id AND c.deleted_at IS NULL),
       r.created_at, r.updated_at, r.deleted_at
FROM product_reviews r LEFT JOIN thread ON thread.id = r.id;

DROP TABLE product_reviews;
ALTER TABLE product_reviews_new RENAME TO product_reviews;

-- Feed indexes: every live query is (product/parent/user) + time order.
CREATE INDEX IF NOT EXISTS idx_product_reviews_product_feed
    ON product_reviews(product_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_product_reviews_parent_feed
    ON product_reviews(parent_id, created_at ASC, id ASC)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_product_reviews_user_feed
    ON product_reviews(user_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_product_reviews_rating
    ON product_reviews(product_id, rating)
    WHERE deleted_at IS NULL AND rating IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_reviews_root_user
    ON product_reviews(product_id, user_id)
    WHERE parent_id IS NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_review_likes_user
    ON review_likes(user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 2. Per-product counters + star histogram (O(1) product page reads).
-- ---------------------------------------------------------------------------
ALTER TABLE products ADD COLUMN review_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN rating_sum INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN comment_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS product_review_stars (
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (product_id, rating)
);

INSERT INTO product_review_stars (product_id, rating, count)
SELECT product_id, rating, COUNT(*)
FROM product_reviews
WHERE parent_id IS NULL AND rating IS NOT NULL AND deleted_at IS NULL
GROUP BY product_id, rating;

UPDATE products SET
    review_count = (SELECT COUNT(*) FROM product_reviews r
                    WHERE r.product_id = products.id
                      AND r.parent_id IS NULL AND r.deleted_at IS NULL),
    rating_count = (SELECT COUNT(*) FROM product_reviews r
                    WHERE r.product_id = products.id
                      AND r.parent_id IS NULL AND r.rating IS NOT NULL
                      AND r.deleted_at IS NULL),
    rating_sum = COALESCE((SELECT SUM(r.rating) FROM product_reviews r
                           WHERE r.product_id = products.id
                             AND r.parent_id IS NULL
                             AND r.rating IS NOT NULL
                             AND r.deleted_at IS NULL), 0),
    comment_count = (SELECT COUNT(*) FROM product_reviews r
                     WHERE r.product_id = products.id
                       AND r.deleted_at IS NULL);

-- ---------------------------------------------------------------------------
-- 3. Trigger-maintained counters (SQLite is the canonical dialect; the C/TS
--    writers apply the same deltas explicitly on MySQL/Postgres).
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_product_reviews_insert
AFTER INSERT ON product_reviews
WHEN NEW.deleted_at IS NULL
BEGIN
    UPDATE products SET
        review_count = review_count
            + CASE WHEN NEW.parent_id IS NULL THEN 1 ELSE 0 END,
        rating_count = rating_count
            + CASE WHEN NEW.parent_id IS NULL AND NEW.rating IS NOT NULL
                   THEN 1 ELSE 0 END,
        rating_sum = rating_sum
            + CASE WHEN NEW.parent_id IS NULL AND NEW.rating IS NOT NULL
                   THEN NEW.rating ELSE 0 END,
        comment_count = comment_count + 1
    WHERE id = NEW.product_id;
    UPDATE product_reviews SET reply_count = reply_count + 1
    WHERE id = NEW.parent_id AND NEW.parent_id IS NOT NULL;
    INSERT INTO product_review_stars (product_id, rating, count)
    SELECT NEW.product_id, NEW.rating, 1
    WHERE NEW.parent_id IS NULL AND NEW.rating IS NOT NULL
    ON CONFLICT(product_id, rating) DO UPDATE SET count = count + 1;
END;

CREATE TRIGGER trg_product_reviews_soft_del
AFTER UPDATE OF deleted_at ON product_reviews
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
    UPDATE products SET
        review_count = review_count
            - CASE WHEN NEW.parent_id IS NULL THEN 1 ELSE 0 END,
        rating_count = rating_count
            - CASE WHEN NEW.parent_id IS NULL AND NEW.rating IS NOT NULL
                   THEN 1 ELSE 0 END,
        rating_sum = rating_sum
            - CASE WHEN NEW.parent_id IS NULL AND NEW.rating IS NOT NULL
                   THEN NEW.rating ELSE 0 END,
        comment_count = comment_count - 1
    WHERE id = NEW.product_id;
    UPDATE product_reviews SET reply_count = reply_count - 1
    WHERE id = NEW.parent_id AND NEW.parent_id IS NOT NULL;
    UPDATE product_review_stars SET count = count - 1
    WHERE product_id = NEW.product_id AND rating = NEW.rating
      AND NEW.parent_id IS NULL AND NEW.rating IS NOT NULL;
END;

CREATE TRIGGER trg_product_reviews_restore
AFTER UPDATE OF deleted_at ON product_reviews
WHEN OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL
BEGIN
    UPDATE products SET
        review_count = review_count
            + CASE WHEN NEW.parent_id IS NULL THEN 1 ELSE 0 END,
        rating_count = rating_count
            + CASE WHEN NEW.parent_id IS NULL AND NEW.rating IS NOT NULL
                   THEN 1 ELSE 0 END,
        rating_sum = rating_sum
            + CASE WHEN NEW.parent_id IS NULL AND NEW.rating IS NOT NULL
                   THEN NEW.rating ELSE 0 END,
        comment_count = comment_count + 1
    WHERE id = NEW.product_id;
    UPDATE product_reviews SET reply_count = reply_count + 1
    WHERE id = NEW.parent_id AND NEW.parent_id IS NOT NULL;
    INSERT INTO product_review_stars (product_id, rating, count)
    SELECT NEW.product_id, NEW.rating, 1
    WHERE NEW.parent_id IS NULL AND NEW.rating IS NOT NULL
    ON CONFLICT(product_id, rating) DO UPDATE SET count = count + 1;
END;

CREATE TRIGGER trg_review_likes_insert
AFTER INSERT ON review_likes
BEGIN
    UPDATE product_reviews SET like_count = like_count + 1
    WHERE id = NEW.review_id;
END;

CREATE TRIGGER trg_review_likes_delete
AFTER DELETE ON review_likes
BEGIN
    UPDATE product_reviews SET like_count = like_count - 1
    WHERE id = OLD.review_id;
END;

-- ---------------------------------------------------------------------------
-- 4. Typed interaction kinds + flags + multi-kind edge rows.
-- ---------------------------------------------------------------------------
CREATE TABLE interaction_kind_dicts (
    id INTEGER PRIMARY KEY,
    label TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO interaction_kind_dicts (id, label, sort_order) VALUES
    (0, 'Review',     0),
    (1, 'Like',       1),
    (2, 'Comment',    2),
    (3, 'Cart touch', 3),
    (4, 'View',       4),
    (5, 'Share',      5),
    (6, 'Purchase',   6),
    (7, 'Custom',     7);

CREATE TABLE customer_interactions_new (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),
    user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
    customer_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,
    kind INTEGER NOT NULL DEFAULT 0
        REFERENCES interaction_kind_dicts(id) ON DELETE RESTRICT
        CHECK (kind >= 0 AND kind <= 7),
    flags INTEGER NOT NULL DEFAULT 0,
    raw_payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at TEXT DEFAULT NULL
);

INSERT INTO customer_interactions_new (
    id, user_id, customer_id, kind, flags, raw_payload,
    created_at, updated_at, deleted_at
)
SELECT id, user_id, customer_id,
       CASE UPPER(COALESCE(interaction_type, ''))
           WHEN 'REVIEW'     THEN 0
           WHEN 'LIKE'       THEN 1
           WHEN 'COMMENT'    THEN 2
           WHEN 'CART_TOUCH' THEN 3
           WHEN 'VIEW'       THEN 4
           WHEN 'SHARE'      THEN 5
           WHEN 'PURCHASE'   THEN 6
           ELSE 7
       END,
       0, raw_payload, created_at, updated_at, deleted_at
FROM customer_interactions;

DROP TABLE customer_interactions;
ALTER TABLE customer_interactions_new RENAME TO customer_interactions;

CREATE INDEX IF NOT EXISTS idx_customer_interactions_customer
    ON customer_interactions(customer_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_customer_interactions_user
    ON customer_interactions(user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_customer_interactions_kind
    ON customer_interactions(kind, created_at DESC, id DESC);

CREATE TABLE customer_interaction_kinds (
    interaction_id TEXT NOT NULL
        REFERENCES customer_interactions(id) ON DELETE CASCADE,
    kind INTEGER NOT NULL
        REFERENCES interaction_kind_dicts(id) ON DELETE RESTRICT,
    PRIMARY KEY (interaction_id, kind)
);

INSERT OR IGNORE INTO customer_interaction_kinds (interaction_id, kind)
SELECT id, kind FROM customer_interactions;

-- Keep the edge row in sync with the primary kind (the POS form edits kind;
-- a future multi-kind UI can add extra edge rows).
CREATE TRIGGER trg_customer_interactions_edge_insert
AFTER INSERT ON customer_interactions
BEGIN
    INSERT OR IGNORE INTO customer_interaction_kinds (interaction_id, kind)
    VALUES (NEW.id, NEW.kind);
END;

CREATE TRIGGER trg_customer_interactions_edge_update
AFTER UPDATE OF kind ON customer_interactions
BEGIN
    DELETE FROM customer_interaction_kinds WHERE interaction_id = NEW.id;
    INSERT OR IGNORE INTO customer_interaction_kinds (interaction_id, kind)
    VALUES (NEW.id, NEW.kind);
END;

-- ---------------------------------------------------------------------------
-- 5. Re-create the 0012 soft-delete cascades verbatim (see step 0).
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_soft_del_products
AFTER UPDATE OF deleted_at ON products
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
    UPDATE product_variants SET deleted_at = NEW.deleted_at WHERE product_id = OLD.id AND deleted_at IS NULL;
    UPDATE inventory_stocks SET deleted_at = NEW.deleted_at WHERE product_id = OLD.id AND deleted_at IS NULL;
    UPDATE product_images SET deleted_at = NEW.deleted_at WHERE product_id = OLD.id AND deleted_at IS NULL;
    UPDATE product_reviews SET deleted_at = NEW.deleted_at WHERE product_id = OLD.id AND deleted_at IS NULL;
END;

CREATE TRIGGER trg_restore_products
AFTER UPDATE OF deleted_at ON products
WHEN OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL
BEGIN
    UPDATE product_variants SET deleted_at = NULL WHERE product_id = OLD.id AND deleted_at = OLD.deleted_at;
    UPDATE inventory_stocks SET deleted_at = NULL WHERE product_id = OLD.id AND deleted_at = OLD.deleted_at;
    UPDATE product_images SET deleted_at = NULL WHERE product_id = OLD.id AND deleted_at = OLD.deleted_at;
    UPDATE product_reviews SET deleted_at = NULL WHERE product_id = OLD.id AND deleted_at = OLD.deleted_at;
END;

CREATE TRIGGER trg_soft_del_users
AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
    UPDATE user_roles SET deleted_at = NEW.deleted_at WHERE user_id = OLD.id AND deleted_at IS NULL;
    UPDATE system_alerts SET deleted_at = NEW.deleted_at WHERE user_id = OLD.id AND deleted_at IS NULL;
    UPDATE customer_interactions SET deleted_at = NEW.deleted_at WHERE user_id = OLD.id AND deleted_at IS NULL;
    UPDATE product_reviews SET deleted_at = NEW.deleted_at WHERE user_id = OLD.id AND deleted_at IS NULL;
END;

CREATE TRIGGER trg_restore_users
AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL
BEGIN
    UPDATE user_roles SET deleted_at = NULL WHERE user_id = OLD.id AND deleted_at = OLD.deleted_at;
    UPDATE system_alerts SET deleted_at = NULL WHERE user_id = OLD.id AND deleted_at = OLD.deleted_at;
    UPDATE customer_interactions SET deleted_at = NULL WHERE user_id = OLD.id AND deleted_at = OLD.deleted_at;
    UPDATE product_reviews SET deleted_at = NULL WHERE user_id = OLD.id AND deleted_at = OLD.deleted_at;
END;

CREATE TRIGGER trg_soft_del_customers
AFTER UPDATE OF deleted_at ON customers
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
    UPDATE users SET deleted_at = NEW.deleted_at WHERE customer_id = OLD.id AND deleted_at IS NULL;
    UPDATE customer_interactions SET deleted_at = NEW.deleted_at WHERE customer_id = OLD.id AND deleted_at IS NULL;
END;

CREATE TRIGGER trg_restore_customers
AFTER UPDATE OF deleted_at ON customers
WHEN OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL
BEGIN
    UPDATE users SET deleted_at = NULL WHERE customer_id = OLD.id AND deleted_at = OLD.deleted_at;
    UPDATE customer_interactions SET deleted_at = NULL WHERE customer_id = OLD.id AND deleted_at = OLD.deleted_at;
END;
