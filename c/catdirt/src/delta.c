#include "delta.h"

#include "tokens.h"

#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define DELTA_MIN_LINES   4U
#define DELTA_SIM_PCT     70U
#define DELTA_CTX_LINES   3U
#define DELTA_MAX_D       1024

typedef struct {
    uint64_t *sorted_hashes;
    size_t    count;
} File_Sig;

typedef enum {
    ED_EQ = 0,
    ED_DEL,
    ED_INS,
} Edit_Kind;

typedef struct {
    Edit_Kind kind;
    size_t    a_idx;
    size_t    b_idx;
} Edit_Op;

typedef struct {
    Edit_Op *items;
    size_t   count;
    size_t   capacity;
} Edit_List;

typedef struct {
    char  *data;
    size_t len;
    size_t cap;
} Delta_Buf;

static uint64_t fnv1a_line(const char *s, size_t len)
{
    uint64_t h = 14695981039346656037ULL;
    for (size_t i = 0; i < len; i += 1) {
        h ^= (uint64_t)(unsigned char)s[i];
        h *= 1099511628211ULL;
    }
    return h;
}

static int cmp_u64(const void *a, const void *b)
{
    uint64_t ua = *(const uint64_t *)a;
    uint64_t ub = *(const uint64_t *)b;
    if (ua < ub) {
        return -1;
    }
    if (ua > ub) {
        return 1;
    }
    return 0;
}

static void db_reserve(Delta_Buf *db, size_t extra)
{
    size_t need = db->len + extra + 1;
    if (need <= db->cap) {
        return;
    }
    size_t new_cap = 1024;
    if (db->cap > 0) {
        new_cap = db->cap;
    }
    while (new_cap < need) {
        new_cap *= 2;
    }
    db->data = xrealloc(db->data, new_cap);
    db->cap = new_cap;
}

static void db_putc(Delta_Buf *db, char c)
{
    db_reserve(db, 1);
    db->data[db->len] = c;
    db->len += 1;
    db->data[db->len] = '\0';
}

static void db_append(Delta_Buf *db, const char *s, size_t n)
{
    if (n == 0) {
        return;
    }
    db_reserve(db, n);
    memcpy(db->data + db->len, s, n);
    db->len += n;
    db->data[db->len] = '\0';
}

static void edit_push(Edit_List *list, Edit_Kind kind, size_t a_idx, size_t b_idx)
{
    if (list->count == list->capacity) {
        size_t new_cap = 64;
        if (list->capacity > 0) {
            new_cap = list->capacity * 2;
        }
        list->items = xrealloc(list->items, new_cap * sizeof(Edit_Op));
        list->capacity = new_cap;
    }
    list->items[list->count].kind = kind;
    list->items[list->count].a_idx = a_idx;
    list->items[list->count].b_idx = b_idx;
    list->count += 1;
}

static bool line_eq(const File_Entry *a, size_t ai, const File_Entry *b, size_t bi)
{
    const Line_Rec *ra = &a->lines[ai];
    const Line_Rec *rb = &b->lines[bi];
    if (ra->len != rb->len) {
        return false;
    }
    if (ra->len == 0) {
        return true;
    }
    return memcmp(a->norm_buf + ra->offset, b->norm_buf + rb->offset, ra->len) == 0;
}

static size_t dice_similarity_pct(const File_Sig *a, const File_Sig *b)
{
    if (a->count == 0 || b->count == 0) {
        return 0;
    }
    size_t ia = 0;
    size_t ib = 0;
    size_t common = 0;

    while (ia < a->count && ib < b->count) {
        if (a->sorted_hashes[ia] == b->sorted_hashes[ib]) {
            common += 1;
            ia += 1;
            ib += 1;
        } else if (a->sorted_hashes[ia] < b->sorted_hashes[ib]) {
            ia += 1;
        } else {
            ib += 1;
        }
    }

    return (2 * common * 100) / (a->count + b->count);
}

static bool myers_diff_edits(const File_Entry *a, const File_Entry *b, Edit_List *out)
{
    size_t n_full = a->line_count;
    size_t m_full = b->line_count;

    size_t pref = 0;
    while (pref < n_full && pref < m_full && line_eq(a, pref, b, pref)) {
        pref += 1;
    }
    size_t suff = 0;
    while (suff < (n_full - pref) && suff < (m_full - pref) &&
           line_eq(a, n_full - 1 - suff, b, m_full - 1 - suff)) {
        suff += 1;
    }

    size_t n = n_full - pref - suff;
    size_t m = m_full - pref - suff;

    if (n == 0 || m == 0) {
        for (size_t i = 0; i < pref; i += 1) {
            edit_push(out, ED_EQ, i, i);
        }
        for (size_t i = 0; i < n; i += 1) {
            edit_push(out, ED_DEL, pref + i, pref);
        }
        for (size_t j = 0; j < m; j += 1) {
            edit_push(out, ED_INS, pref, pref + j);
        }
        for (size_t i = 0; i < suff; i += 1) {
            edit_push(out, ED_EQ, n_full - suff + i, m_full - suff + i);
        }
        return true;
    }

    int max_d = (int)(((n + m) * 4) / 10 + 16);
    if (max_d > DELTA_MAX_D) {
        max_d = DELTA_MAX_D;
    }
    if ((size_t)max_d > n + m) {
        max_d = (int)(n + m);
    }

    int off = max_d + 1;
    int *v = xcalloc((size_t)(2 * max_d + 3), sizeof(int));
    int **trace = xcalloc((size_t)(max_d + 1), sizeof(int *));
    int found_d = -1;

    for (int d = 0; d <= max_d; d += 1) {
        for (int k = -d; k <= d; k += 2) {
            int x = 0;
            if (k == -d || (k != d && v[k - 1 + off] < v[k + 1 + off])) {
                x = v[k + 1 + off];
            } else {
                x = v[k - 1 + off] + 1;
            }
            int y = x - k;
            while (x < (int)n && y < (int)m &&
                   line_eq(a, pref + (size_t)x, b, pref + (size_t)y)) {
                x += 1;
                y += 1;
            }
            v[k + off] = x;
            if (x >= (int)n && y >= (int)m) {
                found_d = d;
                break;
            }
        }

        size_t span = (size_t)(2 * d + 1);
        trace[d] = xmalloc(span * sizeof(int));
        memcpy(trace[d], v + (off - d), span * sizeof(int));

        if (found_d >= 0) {
            break;
        }
    }

    free(v);

    if (found_d < 0) {
        for (int i = 0; i <= max_d; i += 1) {
            free(trace[i]);
        }
        free(trace);
        return false;
    }

    Edit_List rev = {0};
    int x = (int)n;
    int y = (int)m;

    for (int d = found_d; d >= 0; d -= 1) {
        int k = x - y;
        if (d == 0) {
            while (x > 0 && y > 0) {
                edit_push(&rev, ED_EQ, pref + (size_t)(x - 1), pref + (size_t)(y - 1));
                x -= 1;
                y -= 1;
            }
            break;
        }

        int *v_prev = trace[d - 1];
        int p_off = d - 1;
        int prev_k = 0;
        if (k == -d || (k != d && v_prev[k - 1 + p_off] < v_prev[k + 1 + p_off])) {
            prev_k = k + 1;
        } else {
            prev_k = k - 1;
        }
        int prev_x = v_prev[prev_k + p_off];
        int prev_y = prev_x - prev_k;

        while (x > prev_x && y > prev_y) {
            edit_push(&rev, ED_EQ, pref + (size_t)(x - 1), pref + (size_t)(y - 1));
            x -= 1;
            y -= 1;
        }
        if (x == prev_x) {
            edit_push(&rev, ED_INS, pref + (size_t)x, pref + (size_t)(y - 1));
        } else {
            edit_push(&rev, ED_DEL, pref + (size_t)(x - 1), pref + (size_t)y);
        }
        x = prev_x;
        y = prev_y;
    }

    for (int i = 0; i <= found_d; i += 1) {
        free(trace[i]);
    }
    free(trace);

    for (size_t i = 0; i < pref; i += 1) {
        edit_push(out, ED_EQ, i, i);
    }
    for (size_t i = rev.count; i > 0; i -= 1) {
        edit_push(out, rev.items[i - 1].kind, rev.items[i - 1].a_idx, rev.items[i - 1].b_idx);
    }
    for (size_t i = 0; i < suff; i += 1) {
        edit_push(out, ED_EQ, n_full - suff + i, m_full - suff + i);
    }

    free(rev.items);
    return true;
}

static char *format_unified_hunks(const File_Entry *a, const File_Entry *b,
                                  const Edit_List *edits, size_t *out_len)
{
    Delta_Buf db = {0};
    size_t i = 0;

    while (i < edits->count) {
        while (i < edits->count && edits->items[i].kind == ED_EQ) {
            i += 1;
        }
        if (i >= edits->count) {
            break;
        }

        size_t hstart = 0;
        if (i > DELTA_CTX_LINES) {
            hstart = i - DELTA_CTX_LINES;
        }

        size_t last_change = i;
        size_t j = i + 1;
        while (j < edits->count) {
            if (edits->items[j].kind != ED_EQ) {
                last_change = j;
                j += 1;
                continue;
            }
            if (j - last_change > DELTA_CTX_LINES * 2) {
                break;
            }
            j += 1;
        }

        size_t hend = last_change + DELTA_CTX_LINES + 1;
        if (hend > edits->count) {
            hend = edits->count;
        }

        size_t old_count = 0;
        size_t new_count = 0;
        for (size_t p = hstart; p < hend; p += 1) {
            if (edits->items[p].kind == ED_EQ) {
                old_count += 1;
                new_count += 1;
            } else if (edits->items[p].kind == ED_DEL) {
                old_count += 1;
            } else {
                new_count += 1;
            }
        }

        size_t old_start_1 = edits->items[hstart].a_idx;
        if (old_count > 0) {
            old_start_1 += 1;
        }
        size_t new_start_1 = edits->items[hstart].b_idx;
        if (new_count > 0) {
            new_start_1 += 1;
        }

        char hdr[128];
        int hlen = snprintf(hdr, sizeof(hdr), "@@ -%zu,%zu +%zu,%zu @@\n",
                            old_start_1, old_count, new_start_1, new_count);
        if (hlen < 0 || (size_t)hlen >= sizeof(hdr)) {
            free(db.data);
            *out_len = 0;
            return NULL;
        }
        db_append(&db, hdr, (size_t)hlen);

        for (size_t p = hstart; p < hend; p += 1) {
            const Edit_Op *op = &edits->items[p];
            if (op->kind == ED_EQ) {
                const Line_Rec *r = &a->lines[op->a_idx];
                db_putc(&db, ' ');
                if (r->len > 0) {
                    db_append(&db, a->norm_buf + r->offset, r->len);
                }
                db_putc(&db, '\n');
            } else if (op->kind == ED_DEL) {
                const Line_Rec *r = &a->lines[op->a_idx];
                db_putc(&db, '-');
                if (r->len > 0) {
                    db_append(&db, a->norm_buf + r->offset, r->len);
                }
                db_putc(&db, '\n');
            } else {
                const Line_Rec *r = &b->lines[op->b_idx];
                db_putc(&db, '+');
                if (r->len > 0) {
                    db_append(&db, b->norm_buf + r->offset, r->len);
                }
                db_putc(&db, '\n');
            }
        }

        i = hend;
    }

    if (db.data == NULL) {
        db.data = xcalloc(1, 1);
    }
    *out_len = db.len;
    return db.data;
}

static bool has_omitted_lines(const File_Entry *e)
{
    for (size_t i = 0; i < e->line_count; i += 1) {
        if (e->lines[i].omitted) {
            return true;
        }
    }
    return false;
}

size_t delta_build(File_List *files, const bool *skip_outline)
{
    if (files->count < 2) {
        return 0;
    }

    File_Sig *sigs = xcalloc(files->count, sizeof(File_Sig));
    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *e = &files->items[i];
        if (e->kind != FK_TEXT ||
            e->line_count < DELTA_MIN_LINES ||
            (skip_outline != NULL && skip_outline[i]) ||
            has_omitted_lines(e)) {
            continue;
        }
        uint64_t *arr = xmalloc(e->line_count * sizeof(uint64_t));
        for (size_t li = 0; li < e->line_count; li += 1) {
            const Line_Rec *r = &e->lines[li];
            arr[li] = fnv1a_line(e->norm_buf + r->offset, r->len);
        }
        qsort(arr, e->line_count, sizeof(uint64_t), cmp_u64);
        sigs[i].sorted_hashes = arr;
        sigs[i].count = e->line_count;
    }

    size_t delta_count = 0;

    for (size_t ti = 1; ti < files->count; ti += 1) {
        File_Entry *target = &files->items[ti];
        if (target->kind != FK_TEXT || sigs[ti].count == 0) {
            continue;
        }

        size_t best_base = SIZE_MAX;
        size_t best_sim = DELTA_SIM_PCT - 1;

        for (size_t bi = 0; bi < ti; bi += 1) {
            const File_Entry *base = &files->items[bi];
            /* Only canonical FK_TEXT files can be bases (no chains/cycles). */
            if (base->kind != FK_TEXT || sigs[bi].count == 0) {
                continue;
            }
            size_t min_c = sigs[bi].count;
            size_t max_c = sigs[ti].count;
            if (min_c > max_c) {
                size_t tmp = min_c;
                min_c = max_c;
                max_c = tmp;
            }
            if (min_c * 10 < max_c * 7) {
                continue;
            }
            size_t sim = dice_similarity_pct(&sigs[bi], &sigs[ti]);
            if (sim > best_sim) {
                best_sim = sim;
                best_base = bi;
            }
        }

        if (best_base == SIZE_MAX) {
            continue;
        }

        const File_Entry *base = &files->items[best_base];
        Edit_List edits = {0};
        if (!myers_diff_edits(base, target, &edits)) {
            free(edits.items);
            continue;
        }

        size_t dlen = 0;
        char *dtext = format_unified_hunks(base, target, &edits, &dlen);
        free(edits.items);
        if (dtext == NULL) { continue; }

        size_t dtok = estimate_tokens(dtext, dlen) + 10;
        size_t ttok = estimate_tokens(target->norm_buf, target->norm_len);
        if (dlen == 0 || dtok >= (ttok * 8) / 10) {
            free(dtext);
            continue;
        }

        target->kind       = FK_DELTA;
        target->delta_of   = base->id;
        target->delta_text = dtext;
        target->delta_len  = dlen;
        free(target->norm_buf);
        free(target->lines);
        target->norm_buf   = NULL;
        target->norm_len   = 0;
        target->lines      = NULL;
        target->line_count = 0;
        delta_count += 1;
    }

    for (size_t i = 0; i < files->count; i += 1) {
        free(sigs[i].sorted_hashes);
    }
    free(sigs);
    return delta_count;
}
