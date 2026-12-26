#include "dedup.h"

#include "sha256.h"
#include "tokens.h"

#include <stdlib.h>
#include <string.h>

#define BLOCK_MIN_LINES 3U
#define BLOCK_MIN_BYTES 100U
#define DICT_MIN_LEN    24U
#define DICT_MAX_LEN    512U
#define DICT_MIN_FREQ   3U
#define DICT_MAX_ITEMS  64U
#define DICT_MAX_CANDS  16384U

/* ---------------- Exact File Dedup (SHA-256) ---------------- */

typedef struct {
    size_t   file_idx;
    uint64_t hash;
    bool     occupied;
} Hash_Slot;

typedef struct {
    Hash_Slot *slots;
    size_t     count;
    size_t     capacity;
} Digest_Table;

static uint64_t digest_hash64(const uint8_t sha[32], size_t len)
{
    uint64_t h = 0;
    memcpy(&h, sha, sizeof(h));
    h ^= (uint64_t)len * 0x9e3779b97f4a7c15ULL;
    return h;
}

static void table_init(Digest_Table *tbl, size_t hint)
{
    size_t cap = 64;
    while (cap < hint * 2) {
        if (cap > SIZE_MAX / 2) {
            break;
        }
        cap *= 2;
    }
    tbl->slots = xcalloc(cap, sizeof(Hash_Slot));
    tbl->count = 0;
    tbl->capacity = cap;
}

static void table_free(Digest_Table *tbl)
{
    free(tbl->slots);
    tbl->slots = NULL;
    tbl->count = 0;
    tbl->capacity = 0;
}

static void table_grow(Digest_Table *tbl)
{
    size_t new_cap = tbl->capacity * 2;
    Hash_Slot *new_slots = xcalloc(new_cap, sizeof(Hash_Slot));
    size_t mask = new_cap - 1;

    for (size_t i = 0; i < tbl->capacity; i += 1) {
        if (!tbl->slots[i].occupied) {
            continue;
        }
        size_t idx = (size_t)(tbl->slots[i].hash & mask);
        while (new_slots[idx].occupied) {
            idx = (idx + 1) & mask;
        }
        new_slots[idx] = tbl->slots[i];
    }

    free(tbl->slots);
    tbl->slots = new_slots;
    tbl->capacity = new_cap;
}

size_t dedup_exact_files(File_List *files)
{
    Digest_Table tbl;
    table_init(&tbl, files->count);
    size_t dup_count = 0;

    for (size_t i = 0; i < files->count; i += 1) {
        File_Entry *e = &files->items[i];
        if (e->kind != FK_TEXT) {
            continue;
        }

        Sha256 ctx;
        sha256_init(&ctx);
        if (e->norm_len > 0) {
            sha256_update(&ctx, e->norm_buf, e->norm_len);
        }
        sha256_final(&ctx, e->sha256);

        uint64_t h = digest_hash64(e->sha256, e->norm_len);
        if ((tbl.count + 1) * 2 > tbl.capacity) {
            table_grow(&tbl);
        }

        size_t mask = tbl.capacity - 1;
        size_t idx = (size_t)(h & mask);
        bool matched = false;

        while (tbl.slots[idx].occupied) {
            if (tbl.slots[idx].hash == h) {
                const File_Entry *canon = &files->items[tbl.slots[idx].file_idx];
                if (canon->norm_len == e->norm_len &&
                    memcmp(canon->sha256, e->sha256, 32) == 0) {
                    e->kind = FK_DUP;
                    e->dup_of = canon->id;
                    free(e->norm_buf);
                    free(e->lines);
                    e->norm_buf = NULL;
                    e->norm_len = 0;
                    e->lines = NULL;
                    e->line_count = 0;
                    dup_count += 1;
                    matched = true;
                    break;
                }
            }
            idx = (idx + 1) & mask;
        }

        if (!matched) {
            tbl.slots[idx].file_idx = i;
            tbl.slots[idx].hash = h;
            tbl.slots[idx].occupied = true;
            tbl.count += 1;
        }
    }

    table_free(&tbl);
    return dup_count;
}

/* ---------------- Block Dedup (@DEFS / @U B<id>) ---------------- */

static uint64_t fnv1a_bytes(const char *s, size_t len)
{
    uint64_t h = 14695981039346656037ULL;
    for (size_t i = 0; i < len; i += 1) {
        h ^= (uint64_t)(unsigned char)s[i];
        h *= 1099511628211ULL;
    }
    return h;
}

typedef struct {
    size_t file_idx;
    size_t line_idx;
} Win_Occ;

typedef struct {
    Win_Occ *items;
    size_t   count;
    size_t   capacity;
} Occ_List;

typedef struct {
    uint64_t hash;
    Occ_List occs;
    bool     occupied;
} Win_Slot;

typedef struct {
    Win_Slot *slots;
    size_t    count;
    size_t    capacity;
} Win_Table;

static void occ_push(Occ_List *list, size_t file_idx, size_t line_idx)
{
    if (list->count == list->capacity) {
        size_t new_cap = 4;
        if (list->capacity > 0) {
            new_cap = list->capacity * 2;
        }
        list->items = xrealloc(list->items, new_cap * sizeof(Win_Occ));
        list->capacity = new_cap;
    }
    list->items[list->count].file_idx = file_idx;
    list->items[list->count].line_idx = line_idx;
    list->count += 1;
}

static void win_table_init(Win_Table *wt, size_t hint)
{
    size_t cap = 256;
    while (cap < hint * 2) {
        if (cap > SIZE_MAX / 2) {
            break;
        }
        cap *= 2;
    }
    wt->slots = xcalloc(cap, sizeof(Win_Slot));
    wt->count = 0;
    wt->capacity = cap;
}

static void win_table_free(Win_Table *wt)
{
    for (size_t i = 0; i < wt->capacity; i += 1) {
        if (wt->slots[i].occupied) {
            free(wt->slots[i].occs.items);
        }
    }
    free(wt->slots);
    wt->slots = NULL;
    wt->count = 0;
    wt->capacity = 0;
}

static void win_table_grow(Win_Table *wt)
{
    size_t new_cap = wt->capacity * 2;
    Win_Slot *new_slots = xcalloc(new_cap, sizeof(Win_Slot));
    size_t mask = new_cap - 1;

    for (size_t i = 0; i < wt->capacity; i += 1) {
        if (!wt->slots[i].occupied) {
            continue;
        }
        size_t idx = (size_t)(wt->slots[i].hash & mask);
        while (new_slots[idx].occupied) {
            idx = (idx + 1) & mask;
        }
        new_slots[idx] = wt->slots[i];
    }
    free(wt->slots);
    wt->slots = new_slots;
    wt->capacity = new_cap;
}

static void win_table_add(Win_Table *wt, uint64_t h, size_t file_idx, size_t line_idx)
{
    if ((wt->count + 1) * 2 > wt->capacity) {
        win_table_grow(wt);
    }
    size_t mask = wt->capacity - 1;
    size_t idx = (size_t)(h & mask);
    while (wt->slots[idx].occupied) {
        if (wt->slots[idx].hash == h) {
            occ_push(&wt->slots[idx].occs, file_idx, line_idx);
            return;
        }
        idx = (idx + 1) & mask;
    }
    wt->slots[idx].hash = h;
    wt->slots[idx].occupied = true;
    occ_push(&wt->slots[idx].occs, file_idx, line_idx);
    wt->count += 1;
}

static const Occ_List *win_table_find(const Win_Table *wt, uint64_t h)
{
    size_t mask = wt->capacity - 1;
    size_t idx = (size_t)(h & mask);
    while (wt->slots[idx].occupied) {
        if (wt->slots[idx].hash == h) {
            return &wt->slots[idx].occs;
        }
        idx = (idx + 1) & mask;
    }
    return NULL;
}

static bool line_eq(const File_Entry *fa, size_t la, const File_Entry *fb, size_t lb)
{
    const Line_Rec *ra = &fa->lines[la];
    const Line_Rec *rb = &fb->lines[lb];
    if (ra->hash != rb->hash || ra->len != rb->len) {
        return false;
    }
    if (ra->len == 0) {
        return true;
    }
    return memcmp(fa->norm_buf + ra->offset, fb->norm_buf + rb->offset, ra->len) == 0;
}

static bool is_valid_block_line(const File_Entry *e, size_t idx)
{
    return idx < e->line_count && !e->lines[idx].omitted && e->lines[idx].block_id == 0;
}

static bool is_contiguous_unclaimed(const File_Entry *e, size_t start, size_t count)
{
    if (start + count > e->line_count) {
        return false;
    }
    for (size_t k = 0; k < count; k += 1) {
        if (!is_valid_block_line(e, start + k)) {
            return false;
        }
        if (k > 0 && e->lines[start + k].orig_line != e->lines[start + k - 1].orig_line + 1) {
            return false;
        }
    }
    return true;
}

static uint64_t window_hash(const File_Entry *e, size_t start)
{
    uint64_t h = 14695981039346656037ULL;
    for (size_t k = 0; k < BLOCK_MIN_LINES; k += 1) {
        h ^= e->lines[start + k].hash;
        h *= 1099511628211ULL;
    }
    return h;
}

static bool occ_overlaps_any(const Win_Occ *cand, size_t len, const Occ_List *chosen)
{
    for (size_t i = 0; i < chosen->count; i += 1) {
        const Win_Occ *c = &chosen->items[i];
        if (c->file_idx != cand->file_idx) {
            continue;
        }
        if (cand->line_idx < c->line_idx + len && c->line_idx < cand->line_idx + len) {
            return true;
        }
    }
    return false;
}

static void block_list_push(Block_List *list, Block_Def def)
{
    if (list->count == list->capacity) {
        size_t new_cap = 16;
        if (list->capacity > 0) {
            new_cap = list->capacity * 2;
        }
        list->items = xrealloc(list->items, new_cap * sizeof(Block_Def));
        list->capacity = new_cap;
    }
    list->items[list->count] = def;
    list->count += 1;
}

void block_list_free(Block_List *blocks)
{
    for (size_t i = 0; i < blocks->count; i += 1) {
        free(blocks->items[i].text);
    }
    free(blocks->items);
    blocks->items = NULL;
    blocks->count = 0;
    blocks->capacity = 0;
}

static char *copy_block_text(const File_Entry *e, size_t start, size_t count, size_t *out_len)
{
    size_t total = 0;
    for (size_t k = 0; k < count; k += 1) {
        total += e->lines[start + k].len + 1;
    }
    char *text = xmalloc(total + 1);
    size_t pos = 0;
    for (size_t k = 0; k < count; k += 1) {
        const Line_Rec *r = &e->lines[start + k];
        if (r->len > 0) {
            memcpy(text + pos, e->norm_buf + r->offset, r->len);
            pos += r->len;
        }
        text[pos] = '\n';
        pos += 1;
    }
    text[pos] = '\0';
    *out_len = pos;
    return text;
}

size_t dedup_blocks(File_List *files, const bool *skip_outline,
                    Ln_Mode ln_mode, Block_List *blocks)
{
    size_t total_lines = 0;
    for (size_t fi = 0; fi < files->count; fi += 1) {
        File_Entry *e = &files->items[fi];
        if (e->kind != FK_TEXT || (skip_outline != NULL && skip_outline[fi])) {
            continue;
        }
        for (size_t li = 0; li < e->line_count; li += 1) {
            Line_Rec *r = &e->lines[li];
            r->hash = fnv1a_bytes(e->norm_buf + r->offset, r->len);
            r->block_id = 0;
            r->block_span = 0;
        }
        total_lines += e->line_count;
    }

    if (total_lines < BLOCK_MIN_LINES * 2) {
        return 0;
    }

    Win_Table wt;
    win_table_init(&wt, total_lines);

    for (size_t fi = 0; fi < files->count; fi += 1) {
        const File_Entry *e = &files->items[fi];
        if (e->kind != FK_TEXT || (skip_outline != NULL && skip_outline[fi])) {
            continue;
        }
        if (e->line_count < BLOCK_MIN_LINES) {
            continue;
        }
        for (size_t li = 0; li + BLOCK_MIN_LINES <= e->line_count; li += 1) {
            if (!is_contiguous_unclaimed(e, li, BLOCK_MIN_LINES)) {
                continue;
            }
            win_table_add(&wt, window_hash(e, li), fi, li);
        }
    }

    for (size_t fi = 0; fi < files->count; fi += 1) {
        File_Entry *e = &files->items[fi];
        if (e->kind != FK_TEXT || (skip_outline != NULL && skip_outline[fi])) {
            continue;
        }
        if (e->line_count < BLOCK_MIN_LINES) {
            continue;
        }

        for (size_t li = 0; li + BLOCK_MIN_LINES <= e->line_count; li += 1) {
            if (!is_contiguous_unclaimed(e, li, BLOCK_MIN_LINES)) {
                continue;
            }
            uint64_t wh = window_hash(e, li);
            const Occ_List *all_occs = win_table_find(&wt, wh);
            if (all_occs == NULL || all_occs->count < 2) {
                continue;
            }

            Occ_List chosen = {0};
            Win_Occ first_occ = { fi, li };
            occ_push(&chosen, fi, li);

            for (size_t oi = 0; oi < all_occs->count; oi += 1) {
                const Win_Occ *cand = &all_occs->items[oi];
                if (cand->file_idx == first_occ.file_idx && cand->line_idx == first_occ.line_idx) {
                    continue;
                }
                const File_Entry *fe = &files->items[cand->file_idx];
                if (!is_contiguous_unclaimed(fe, cand->line_idx, BLOCK_MIN_LINES)) {
                    continue;
                }
                if (occ_overlaps_any(cand, BLOCK_MIN_LINES, &chosen)) {
                    continue;
                }
                bool exact = true;
                for (size_t k = 0; k < BLOCK_MIN_LINES; k += 1) {
                    if (!line_eq(e, li + k, fe, cand->line_idx + k)) {
                        exact = false;
                        break;
                    }
                }
                if (exact) {
                    occ_push(&chosen, cand->file_idx, cand->line_idx);
                }
            }

            if (chosen.count < 2) {
                free(chosen.items);
                continue;
            }

            /* Greedily extend block length while every chosen occurrence stays equal. */
            size_t blen = BLOCK_MIN_LINES;
            for (;;) {
                size_t next_idx = li + blen;
                if (!is_valid_block_line(e, next_idx)) {
                    break;
                }
                if (e->lines[next_idx].orig_line != e->lines[next_idx - 1].orig_line + 1) {
                    break;
                }
                bool all_match = true;
                for (size_t ci = 1; ci < chosen.count; ci += 1) {
                    const Win_Occ *oc = &chosen.items[ci];
                    const File_Entry *fe = &files->items[oc->file_idx];
                    size_t o_next = oc->line_idx + blen;
                    if (!is_valid_block_line(fe, o_next)) {
                        all_match = false;
                        break;
                    }
                    if (fe->lines[o_next].orig_line != fe->lines[o_next - 1].orig_line + 1) {
                        all_match = false;
                        break;
                    }
                    if (occ_overlaps_any(oc, blen + 1, &(Occ_List){ chosen.items, ci, ci })) {
                        all_match = false;
                        break;
                    }
                    if (!line_eq(e, next_idx, fe, o_next)) {
                        all_match = false;
                        break;
                    }
                }
                if (!all_match) {
                    break;
                }
                blen += 1;
            }

            size_t byte_len = 0;
            char *text = copy_block_text(e, li, blen, &byte_len);
            if (byte_len < BLOCK_MIN_BYTES) {
                free(text);
                free(chosen.items);
                continue;
            }

            size_t btok = estimate_tokens(text, byte_len);
            size_t line_prefix_tok = 0;
            size_t per_ref_tok = 8;
            if (ln_mode == LN_EVERY) {
                line_prefix_tok = 2;
            } else if (ln_mode == LN_BLOCK) {
                per_ref_tok = 11;
            }
            size_t saved_tok = (chosen.count - 1) * (btok + blen * line_prefix_tok);
            size_t overhead_tok = 6 + chosen.count * per_ref_tok;
            if (saved_tok <= overhead_tok) {
                free(text);
                free(chosen.items);
                continue;
            }

            size_t bid = blocks->count + 1;
            Block_Def def;
            def.id = bid;
            def.text = text;
            def.len = byte_len;
            def.line_count = blen;
            def.first_file = e->id;
            def.first_line = e->lines[li].orig_line;
            def.refs = chosen.count;
            block_list_push(blocks, def);

            for (size_t ci = 0; ci < chosen.count; ci += 1) {
                File_Entry *fe = &files->items[chosen.items[ci].file_idx];
                size_t start = chosen.items[ci].line_idx;
                for (size_t k = 0; k < blen; k += 1) {
                    fe->lines[start + k].block_id = bid;
                    fe->lines[start + k].block_span = 0;
                }
                fe->lines[start].block_span = blen;
            }

            free(chosen.items);
            li += blen - 1;
        }
    }

    win_table_free(&wt);
    return blocks->count;
}

/* ---------------- Dictionary Pass (@DIC / sigil<n>) ---------------- */

typedef struct {
    char  *text;
    size_t len;
    size_t freq;
    uint64_t hash;
    bool   occupied;
} Dict_Slot;

typedef struct {
    Dict_Slot *slots;
    size_t     count;
    size_t     capacity;
} Dict_Table;

static void dict_table_init(Dict_Table *dt, size_t cap)
{
    dt->slots = xcalloc(cap, sizeof(Dict_Slot));
    dt->count = 0;
    dt->capacity = cap;
}

static void dict_table_free(Dict_Table *dt)
{
    for (size_t i = 0; i < dt->capacity; i += 1) {
        if (dt->slots[i].occupied) {
            free(dt->slots[i].text);
        }
    }
    free(dt->slots);
    dt->slots = NULL;
    dt->count = 0;
    dt->capacity = 0;
}

static void dict_table_grow(Dict_Table *dt)
{
    size_t new_cap = dt->capacity * 2;
    Dict_Slot *new_slots = xcalloc(new_cap, sizeof(Dict_Slot));
    size_t mask = new_cap - 1;

    for (size_t i = 0; i < dt->capacity; i += 1) {
        if (!dt->slots[i].occupied) {
            continue;
        }
        size_t idx = (size_t)(dt->slots[i].hash & mask);
        while (new_slots[idx].occupied) {
            idx = (idx + 1) & mask;
        }
        new_slots[idx] = dt->slots[i];
    }
    free(dt->slots);
    dt->slots = new_slots;
    dt->capacity = new_cap;
}

static bool has_ctrl_nl(const char *s, size_t len)
{
    for (size_t i = 0; i < len; i += 1) {
        if (s[i] == '\n' || s[i] == '\r') {
            return true;
        }
    }
    return false;
}

static void dict_table_add(Dict_Table *dt, const char *s, size_t len)
{
    if (len < DICT_MIN_LEN || len > DICT_MAX_LEN || has_ctrl_nl(s, len)) {
        return;
    }
    uint64_t h = fnv1a_bytes(s, len);
    if ((dt->count + 1) * 2 > dt->capacity) {
        if (dt->count >= DICT_MAX_CANDS) {
            return;
        }
        dict_table_grow(dt);
    }

    size_t mask = dt->capacity - 1;
    size_t idx = (size_t)(h & mask);
    while (dt->slots[idx].occupied) {
        if (dt->slots[idx].hash == h &&
            dt->slots[idx].len == len &&
            memcmp(dt->slots[idx].text, s, len) == 0) {
            dt->slots[idx].freq += 1;
            return;
        }
        idx = (idx + 1) & mask;
    }

    if (dt->count >= DICT_MAX_CANDS) {
        return;
    }
    dt->slots[idx].text = xstrndup(s, len);
    dt->slots[idx].len = len;
    dt->slots[idx].freq = 1;
    dt->slots[idx].hash = h;
    dt->slots[idx].occupied = true;
    dt->count += 1;
}

static void harvest_dict_line(Dict_Table *dt, const char *s, size_t len)
{
    /* Candidate 1: trimmed line body (if long enough). */
    size_t l = 0;
    size_t r = len;
    while (l < r && (s[l] == ' ' || s[l] == '\t')) {
        l += 1;
    }
    while (r > l && (s[r - 1] == ' ' || s[r - 1] == '\t' || s[r - 1] == '\r')) {
        r -= 1;
    }
    if (r - l >= DICT_MIN_LEN) {
        dict_table_add(dt, s + l, r - l);
    }

    /* Candidate 2: quoted single-line literals. */
    size_t i = 0;
    while (i < len) {
        if (s[i] == '"' || s[i] == '\'') {
            char q = s[i];
            size_t start = i + 1;
            size_t j = start;
            while (j < len && s[j] != q) {
                if (s[j] == '\\' && j + 1 < len) {
                    j += 2;
                    continue;
                }
                j += 1;
            }
            if (j < len) {
                size_t slen = j - start;
                if (slen >= DICT_MIN_LEN) {
                    dict_table_add(dt, s + start, slen);
                }
                i = j + 1;
                continue;
            }
        }
        i += 1;
    }
}

static bool buf_has_needle(const char *hay, size_t hlen, const char *needle, size_t nlen)
{
    if (hlen < nlen) {
        return false;
    }
    size_t limit = hlen - nlen + 1;
    for (size_t i = 0; i < limit; i += 1) {
        if (hay[i] == needle[0] && memcmp(hay + i, needle, nlen) == 0) {
            return true;
        }
    }
    return false;
}

static char *pick_collision_free_sigil(const File_List *files, const Block_List *blocks)
{
    /* Avoid writing raw UTF-8 sigils literally so self-hosting picks the first one. */
    static const char *const cands[] = {
        "\xC2\xA7",  /* section sign */
        "\xC2\xA4",  /* currency sign */
        "\xC2\xB6",  /* pilcrow */
        "\xC2\xAC",  /* not sign */
    };
    const size_t cand_count = sizeof(cands) / sizeof(cands[0]);

    for (size_t c = 0; c < cand_count; c += 1) {
        const char *sig = cands[c];
        size_t slen = strlen(sig);
        bool hit = false;

        for (size_t i = 0; i < files->count && !hit; i += 1) {
            const File_Entry *e = &files->items[i];
            if (e->kind == FK_TEXT && e->norm_len > 0) {
                if (buf_has_needle(e->norm_buf, e->norm_len, sig, slen)) {
                    hit = true;
                }
            }
        }
        for (size_t i = 0; i < blocks->count && !hit; i += 1) {
            if (buf_has_needle(blocks->items[i].text, blocks->items[i].len, sig, slen)) {
                hit = true;
            }
        }
        if (!hit) {
            return xstrdup(sig);
        }
    }

    for (size_t n = 1; ; n += 1) {
        char *sig = xmalloc(n + 2);
        sig[0] = '<';
        memset(sig + 1, '@', n);
        sig[n + 1] = '\0';
        size_t slen = n + 1;
        bool hit = false;

        for (size_t i = 0; i < files->count && !hit; i += 1) {
            const File_Entry *e = &files->items[i];
            if (e->kind == FK_TEXT && e->norm_len > 0) {
                if (buf_has_needle(e->norm_buf, e->norm_len, sig, slen)) {
                    hit = true;
                }
            }
        }
        for (size_t i = 0; i < blocks->count && !hit; i += 1) {
            if (buf_has_needle(blocks->items[i].text, blocks->items[i].len, sig, slen)) {
                hit = true;
            }
        }
        if (!hit) {
            return sig;
        }
        free(sig);
    }
}

static int cmp_dict_entry(const void *a, const void *b)
{
    const Dict_Entry *da = (const Dict_Entry *)a;
    const Dict_Entry *db = (const Dict_Entry *)b;
    if (da->net_saved > db->net_saved) {
        return -1;
    }
    if (da->net_saved < db->net_saved) {
        return 1;
    }
    if (da->freq > db->freq) {
        return -1;
    }
    if (da->freq < db->freq) {
        return 1;
    }
    return strcmp(da->text, db->text);
}

static bool is_substring_of_chosen(const Dict_List *dict, const char *s, size_t len)
{
    for (size_t i = 0; i < dict->count; i += 1) {
        if (dict->items[i].len >= len &&
            buf_has_needle(dict->items[i].text, dict->items[i].len, s, len)) {
            return true;
        }
    }
    return false;
}

void dict_list_free(Dict_List *dict)
{
    for (size_t i = 0; i < dict->count; i += 1) {
        free(dict->items[i].text);
    }
    free(dict->items);
    free(dict->sigil);
    dict->items = NULL;
    dict->count = 0;
    dict->capacity = 0;
    dict->sigil = NULL;
}

size_t dict_build(const File_List *files, const bool *skip_outline,
                  const Block_List *blocks, Dict_List *dict)
{
    Dict_Table dt;
    dict_table_init(&dt, 512);

    for (size_t fi = 0; fi < files->count; fi += 1) {
        const File_Entry *e = &files->items[fi];
        if (e->kind != FK_TEXT || (skip_outline != NULL && skip_outline[fi])) {
            continue;
        }
        for (size_t li = 0; li < e->line_count; li += 1) {
            const Line_Rec *r = &e->lines[li];
            if (r->omitted || r->block_id != 0) {
                continue;
            }
            harvest_dict_line(&dt, e->norm_buf + r->offset, r->len);
        }
    }

    for (size_t bi = 0; bi < blocks->count; bi += 1) {
        const Block_Def *b = &blocks->items[bi];
        size_t start = 0;
        for (size_t i = 0; i < b->len; i += 1) {
            if (b->text[i] == '\n') {
                harvest_dict_line(&dt, b->text + start, i - start);
                start = i + 1;
            }
        }
    }

    Dict_Entry *cands = NULL;
    size_t cand_count = 0;
    size_t cand_cap = 0;

    for (size_t i = 0; i < dt.capacity; i += 1) {
        const Dict_Slot *sl = &dt.slots[i];
        if (!sl->occupied || sl->freq < DICT_MIN_FREQ) {
            continue;
        }
        size_t tok = estimate_tokens(sl->text, sl->len);
        size_t saved = (sl->freq - 1) * tok;
        size_t cost = 4 + sl->freq * 2;
        if (saved <= cost) {
            continue;
        }
        if (cand_count == cand_cap) {
            size_t new_cap = 32;
            if (cand_cap > 0) {
                new_cap = cand_cap * 2;
            }
            cands = xrealloc(cands, new_cap * sizeof(Dict_Entry));
            cand_cap = new_cap;
        }
        cands[cand_count].id = 0;
        cands[cand_count].text = sl->text;
        cands[cand_count].len = sl->len;
        cands[cand_count].freq = sl->freq;
        cands[cand_count].net_saved = saved - cost;
        cand_count += 1;
    }

    if (cand_count > 1) {
        qsort(cands, cand_count, sizeof(Dict_Entry), cmp_dict_entry);
    }

    for (size_t i = 0; i < cand_count && dict->count < DICT_MAX_ITEMS; i += 1) {
        if (is_substring_of_chosen(dict, cands[i].text, cands[i].len)) {
            continue;
        }
        if (dict->count == dict->capacity) {
            size_t new_cap = 16;
            if (dict->capacity > 0) {
                new_cap = dict->capacity * 2;
            }
            dict->items = xrealloc(dict->items, new_cap * sizeof(Dict_Entry));
            dict->capacity = new_cap;
        }
        Dict_Entry *dst = &dict->items[dict->count];
        dst->id = dict->count;
        dst->text = xstrndup(cands[i].text, cands[i].len);
        dst->len = cands[i].len;
        dst->freq = cands[i].freq;
        dst->net_saved = cands[i].net_saved;
        dict->count += 1;
    }

    free(cands);
    dict_table_free(&dt);

    if (dict->count > 0) {
        dict->sigil = pick_collision_free_sigil(files, blocks);
    }
    return dict->count;
}
