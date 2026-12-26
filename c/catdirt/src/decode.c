#include "decode.h"

#include "common.h"

#include <ctype.h>
#include <errno.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    size_t orig_line;
    char  *text;
    size_t len;
} Dec_Line;

typedef struct {
    Dec_Line *items;
    size_t    count;
    size_t    capacity;
} Dec_Line_List;

typedef struct {
    size_t        id;
    char          tag;        /* 'T', 'D', '~', 'B', 'S' */
    size_t        dup_of;
    size_t        delta_of;
    size_t        idx_lines;
    size_t        idx_size;
    char         *path;
    bool          parsed;
    bool          has_gaps;
    bool          is_outline;
    Dec_Line_List lines;
    Dec_Line_List delta_lines;
} Dec_File;

typedef struct {
    Dec_File *items;
    size_t    count;
    size_t    capacity;
} Dec_File_List;

typedef struct {
    size_t        id;
    size_t        declared_lines;
    Dec_Line_List lines;
} Dec_Block;

typedef struct {
    Dec_Block *items;
    size_t     count;
    size_t     capacity;
} Dec_Block_List;

typedef struct {
    size_t id;
    char  *text;
    size_t len;
} Dec_Dict;

typedef struct {
    Dec_Dict *items;
    size_t    count;
    size_t    capacity;
    char     *sigil;
} Dec_Dict_List;

typedef struct {
    Ln_Mode        ln_mode;
    char          *open_prefix;
    char          *close_prefix;
    char          *tail;
    Dec_File_List  files;
    Dec_Block_List blocks;
    Dec_Dict_List  dict;
} Dec_Ctx;

static void dec_line_push(Dec_Line_List *list, size_t orig_line, char *text, size_t len)
{
    if (list->count == list->capacity) {
        size_t new_cap = 16;
        if (list->capacity > 0) {
            new_cap = list->capacity * 2;
        }
        list->items = xrealloc(list->items, new_cap * sizeof(Dec_Line));
        list->capacity = new_cap;
    }
    list->items[list->count].orig_line = orig_line;
    list->items[list->count].text = text;
    list->items[list->count].len = len;
    list->count += 1;
}

static void dec_line_list_free(Dec_Line_List *list)
{
    for (size_t i = 0; i < list->count; i += 1) {
        free(list->items[i].text);
    }
    free(list->items);
    list->items = NULL;
    list->count = 0;
    list->capacity = 0;
}

static void dec_ctx_free(Dec_Ctx *ctx)
{
    free(ctx->open_prefix);
    free(ctx->close_prefix);
    free(ctx->tail);

    for (size_t i = 0; i < ctx->files.count; i += 1) {
        free(ctx->files.items[i].path);
        dec_line_list_free(&ctx->files.items[i].lines);
        dec_line_list_free(&ctx->files.items[i].delta_lines);
    }
    free(ctx->files.items);

    for (size_t i = 0; i < ctx->blocks.count; i += 1) {
        dec_line_list_free(&ctx->blocks.items[i].lines);
    }
    free(ctx->blocks.items);

    for (size_t i = 0; i < ctx->dict.count; i += 1) {
        free(ctx->dict.items[i].text);
    }
    free(ctx->dict.items);
    free(ctx->dict.sigil);
}

static char *read_all_stream(FILE *in, size_t *out_len)
{
    size_t cap = 8192;
    char *buf = xmalloc(cap);
    size_t len = 0;

    for (;;) {
        if (len + 4096 + 1 > cap) {
            cap *= 2;
            buf = xrealloc(buf, cap);
        }
        size_t nr = fread(buf + len, 1, cap - len - 1, in);
        len += nr;
        if (nr == 0) {
            break;
        }
    }
    buf[len] = '\0';
    *out_len = len;
    return buf;
}

typedef struct {
    const char *ptr;
    size_t      len;
} Raw_Line;

typedef struct {
    Raw_Line *items;
    size_t    count;
    size_t    capacity;
} Raw_Line_List;

static void split_raw_lines(const char *buf, size_t len, Raw_Line_List *out)
{
    size_t start = 0;
    for (size_t i = 0; i < len; i += 1) {
        if (buf[i] == '\n') {
            if (out->count == out->capacity) {
                size_t new_cap = 128;
                if (out->capacity > 0) {
                    new_cap = out->capacity * 2;
                }
                out->items = xrealloc(out->items, new_cap * sizeof(Raw_Line));
                out->capacity = new_cap;
            }
            out->items[out->count].ptr = buf + start;
            out->items[out->count].len = i - start;
            out->count += 1;
            start = i + 1;
        }
    }
    if (start < len) {
        if (out->count == out->capacity) {
            size_t new_cap = 128;
            if (out->capacity > 0) {
                new_cap = out->capacity * 2;
            }
            out->items = xrealloc(out->items, new_cap * sizeof(Raw_Line));
            out->capacity = new_cap;
        }
        out->items[out->count].ptr = buf + start;
        out->items[out->count].len = len - start;
        out->count += 1;
    }
}

static bool parse_kv_value(const char *line, size_t len, const char *key, char **out)
{
    size_t klen = strlen(key);
    size_t pos = 0;
    while (pos < len) {
        while (pos < len && line[pos] == ' ') {
            pos += 1;
        }
        size_t tok_start = pos;
        while (pos < len && line[pos] != ' ') {
            pos += 1;
        }
        size_t tok_len = pos - tok_start;
        if (tok_len > klen + 1 &&
            memcmp(line + tok_start, key, klen) == 0 &&
            line[tok_start + klen] == '=') {
            *out = xstrndup(line + tok_start + klen + 1, tok_len - klen - 1);
            return true;
        }
    }
    return false;
}

static void derive_delims(Dec_Ctx *ctx, const char *open_prefix)
{
    ctx->open_prefix = xstrdup(open_prefix);
    size_t n = 0;
    while (open_prefix[n] == '<') {
        n += 1;
    }
    if (n < 2) {
        n = 2;
    }

    ctx->close_prefix = xmalloc(n + 3);
    memset(ctx->close_prefix, '<', n);
    memcpy(ctx->close_prefix + n, "/F", 3);

    ctx->tail = xmalloc(n + 1);
    memset(ctx->tail, '>', n);
    ctx->tail[n] = '\0';
}

static Dec_File *find_file_by_id(Dec_File_List *list, size_t id)
{
    for (size_t i = 0; i < list->count; i += 1) {
        if (list->items[i].id == id) {
            return &list->items[i];
        }
    }
    return NULL;
}

static const Dec_Block *find_block_by_id(const Dec_Block_List *list, size_t id)
{
    for (size_t i = 0; i < list->count; i += 1) {
        if (list->items[i].id == id) {
            return &list->items[i];
        }
    }
    return NULL;
}

static const Dec_Dict *find_dict_by_id(const Dec_Dict_List *list, size_t id)
{
    for (size_t i = 0; i < list->count; i += 1) {
        if (list->items[i].id == id) {
            return &list->items[i];
        }
    }
    return NULL;
}

static bool parse_uint_prefix(const char *s, size_t len, size_t *out, size_t *consumed)
{
    if (len == 0 || !isdigit((unsigned char)s[0])) {
        return false;
    }
    size_t val = 0;
    size_t i = 0;
    while (i < len && isdigit((unsigned char)s[i])) {
        size_t d = (size_t)(s[i] - '0');
        if (val > (SIZE_MAX - d) / 10) {
            return false;
        }
        val = val * 10 + d;
        i += 1;
    }
    *out = val;
    *consumed = i;
    return true;
}

static char *expand_dict_line(const Dec_Dict_List *dict, const char *s, size_t len,
                              size_t *out_len, bool *ok)
{
    *ok = true;
    if (dict->count == 0 || dict->sigil == NULL) {
        *out_len = len;
        return xstrndup(s, len);
    }

    size_t slen = strlen(dict->sigil);
    size_t cap = len + 64;
    char *out = xmalloc(cap);
    size_t olen = 0;
    size_t i = 0;

    while (i < len) {
        if (i + slen < len && memcmp(s + i, dict->sigil, slen) == 0 &&
            isdigit((unsigned char)s[i + slen])) {
            size_t id = 0;
            size_t dlen = 0;
            if (!parse_uint_prefix(s + i + slen, len - (i + slen), &id, &dlen)) {
                free(out);
                *ok = false;
                return NULL;
            }
            const Dec_Dict *de = find_dict_by_id(dict, id);
            if (de == NULL) {
                fprintf(stderr, "catdirt: decode error: unknown dict ref %s%zu\n",
                        dict->sigil, id);
                free(out);
                *ok = false;
                return NULL;
            }
            while (olen + de->len + 1 > cap) {
                cap *= 2;
                out = xrealloc(out, cap);
            }
            memcpy(out + olen, de->text, de->len);
            olen += de->len;
            i += slen + dlen;
            continue;
        }

        if (olen + 2 > cap) {
            cap *= 2;
            out = xrealloc(out, cap);
        }
        out[olen] = s[i];
        olen += 1;
        i += 1;
    }

    out[olen] = '\0';
    *out_len = olen;
    return out;
}

static bool parse_idx_line(Dec_Ctx *ctx, const char *s, size_t len)
{
    if (len < 6 || s[0] != 'F') {
        return false;
    }
    size_t id = 0;
    size_t c = 0;
    if (!parse_uint_prefix(s + 1, len - 1, &id, &c)) {
        return false;
    }
    size_t pos = 1 + c;
    if (pos >= len || s[pos] != ' ') {
        return false;
    }
    pos += 1;

    char tag        = '\0';
    size_t dup_of   = 0;
    size_t delta_of = 0;
    if (s[pos] == 'T' || s[pos] == 'B' || s[pos] == 'S') {
        tag = s[pos];
        pos += 1;
    } else if (pos + 3 < len && memcmp(s + pos, "D=F", 3) == 0) {
        tag = 'D';
        pos += 3;
        if (!parse_uint_prefix(s + pos, len - pos, &dup_of, &c)) {
            return false;
        }
        pos += c;
    } else if (pos + 3 < len && memcmp(s + pos, "~=F", 3) == 0) {
        tag = '~';
        pos += 3;
        if (!parse_uint_prefix(s + pos, len - pos, &delta_of, &c)) {
            return false;
        }
        pos += c;
    } else {
        return false;
    }

    if (pos >= len || s[pos] != ' ') {
        return false;
    }
    pos += 1;
    size_t lines = 0;
    if (!parse_uint_prefix(s + pos, len - pos, &lines, &c)) {
        return false;
    }
    pos += c;
    if (pos >= len || s[pos] != ' ') {
        return false;
    }
    pos += 1;
    size_t bytes = 0;
    if (!parse_uint_prefix(s + pos, len - pos, &bytes, &c)) {
        return false;
    }
    pos += c;
    if (pos >= len || s[pos] != ' ') {
        return false;
    }
    pos += 1;

    if (ctx->files.count == ctx->files.capacity) {
        size_t new_cap = 32;
        if (ctx->files.capacity > 0) {
            new_cap = ctx->files.capacity * 2;
        }
        ctx->files.items = xrealloc(ctx->files.items, new_cap * sizeof(Dec_File));
        ctx->files.capacity = new_cap;
    }

    Dec_File *f = &ctx->files.items[ctx->files.count];
    memset(f, 0, sizeof(*f));
    f->id        = id;
    f->tag       = tag;
    f->dup_of    = dup_of;
    f->delta_of  = delta_of;
    f->idx_lines = lines;
    f->idx_size  = bytes;
    f->path      = xstrndup(s + pos, len - pos);
    ctx->files.count += 1;
    return true;
}

static bool parse_dict_line(Dec_Ctx *ctx, const char *s, size_t len)
{
    if (ctx->dict.sigil == NULL) {
        return false;
    }
    size_t slen = strlen(ctx->dict.sigil);
    if (len <= slen + 3 || memcmp(s, ctx->dict.sigil, slen) != 0) {
        return false;
    }
    size_t id = 0;
    size_t c = 0;
    if (!parse_uint_prefix(s + slen, len - slen, &id, &c)) {
        return false;
    }
    size_t pos = slen + c;
    if (pos + 2 > len || s[pos] != '=' || s[pos + 1] != '"') {
        return false;
    }
    pos += 2;
    if (len < pos + 1 || s[len - 1] != '"') {
        return false;
    }
    size_t end = len - 1;

    char *val = xmalloc(end - pos + 1);
    size_t vlen = 0;
    for (size_t i = pos; i < end; i += 1) {
        if (s[i] == '\\') {
            if (i + 1 >= end) {
                free(val);
                return false;
            }
            i += 1;
            if (s[i] == '\\') {
                val[vlen] = '\\';
            } else if (s[i] == '"') {
                val[vlen] = '"';
            } else if (s[i] == 't') {
                val[vlen] = '\t';
            } else {
                val[vlen] = s[i];
            }
            vlen += 1;
            continue;
        }
        val[vlen] = s[i];
        vlen += 1;
    }
    val[vlen] = '\0';

    if (ctx->dict.count == ctx->dict.capacity) {
        size_t new_cap = 32;
        if (ctx->dict.capacity > 0) {
            new_cap = ctx->dict.capacity * 2;
        }
        ctx->dict.items = xrealloc(ctx->dict.items, new_cap * sizeof(Dec_Dict));
        ctx->dict.capacity = new_cap;
    }
    Dec_Dict *de = &ctx->dict.items[ctx->dict.count];
    de->id = id;
    de->text = val;
    de->len = vlen;
    ctx->dict.count += 1;
    return true;
}

static bool parse_block_use_line(const char *s, size_t len,
                                 size_t *out_bid, size_t *out_start, size_t *out_end)
{
    if (len < 8 || memcmp(s, "@U B", 4) != 0) {
        return false;
    }
    size_t bid = 0;
    size_t c = 0;
    if (!parse_uint_prefix(s + 4, len - 4, &bid, &c)) {
        return false;
    }
    size_t pos = 4 + c;
    if (pos + 2 >= len || s[pos] != ' ' || s[pos + 1] != '(') {
        return false;
    }
    pos += 2;
    size_t st = 0;
    if (!parse_uint_prefix(s + pos, len - pos, &st, &c)) {
        return false;
    }
    pos += c;
    if (pos >= len || s[pos] != '-') {
        return false;
    }
    pos += 1;
    size_t en = 0;
    if (!parse_uint_prefix(s + pos, len - pos, &en, &c)) {
        return false;
    }
    pos += c;
    if (pos + 1 != len || s[pos] != ')' || en < st) {
        return false;
    }
    *out_bid = bid;
    *out_start = st;
    *out_end = en;
    return true;
}

static bool line_is_close_marker(const Dec_Ctx *ctx, size_t fid, const char *s, size_t len)
{
    size_t cplen = strlen(ctx->close_prefix);
    size_t tlen = strlen(ctx->tail);
    if (len < cplen + 1 + tlen) {
        return false;
    }
    if (memcmp(s, ctx->close_prefix, cplen) != 0) {
        return false;
    }
    size_t id = 0;
    size_t c = 0;
    if (!parse_uint_prefix(s + cplen, len - cplen, &id, &c)) {
        return false;
    }
    if (id != fid) {
        return false;
    }
    return (cplen + c + tlen == len) && (memcmp(s + cplen + c, ctx->tail, tlen) == 0);
}

static bool slice_ends_dup(const char *s, size_t body_len)
{
    static const char tag[] = " =DUP F";
    const size_t tlen = sizeof(tag) - 1;
    size_t i = 0;

    while (i + tlen < body_len) {
        if (s[i] == ' ' && memcmp(s + i, tag, tlen) == 0) {
            size_t j = i + tlen;
            if (j < body_len && isdigit((unsigned char)s[j])) {
                while (j < body_len && isdigit((unsigned char)s[j])) {
                    j += 1;
                }
                if (j == body_len) {
                    return true;
                }
            }
        }
        i += 1;
    }
    return false;
}

static bool slice_has_delta(const char *s, size_t body_len, size_t *out_base)
{
    static const char tag[] = " =DELTA F";
    const size_t tlen = sizeof(tag) - 1;
    for (size_t i = 0; i + tlen < body_len; i += 1) {
        if (s[i] == ' ' && memcmp(s + i, tag, tlen) == 0) {
            size_t pos = i + tlen;
            size_t base = 0;
            size_t c = 0;
            if (!parse_uint_prefix(s + pos, body_len - pos, &base, &c)) {
                continue;
            }
            pos += c;
            if (pos + 2 >= body_len || s[pos] != ' ' || s[pos + 1] != 'L') {
                continue;
            }
            pos += 2;
            size_t range_s = 0;
            if (!parse_uint_prefix(s + pos, body_len - pos, &range_s, &c)) {
                continue;
            }
            pos += c;
            if (pos >= body_len || s[pos] != '-') {
                continue;
            }
            pos += 1;
            size_t range_e = 0;
            if (!parse_uint_prefix(s + pos, body_len - pos, &range_e, &c)) {
                continue;
            }
            pos += c;
            if (pos == body_len) {
                *out_base = base;
                return true;
            }
        }
    }
    return false;
}

static bool parse_hunk_header(const char *s, size_t len,
                              size_t *old_start, size_t *old_count,
                              size_t *new_start, size_t *new_count)
{
    if (len < 12 || memcmp(s, "@@ -", 4) != 0) {
        return false;
    }
    size_t pos = 4;
    size_t c = 0;
    if (!parse_uint_prefix(s + pos, len - pos, old_start, &c)) {
        return false;
    }
    pos += c;
    if (pos >= len || s[pos] != ',') {
        return false;
    }
    pos += 1;
    if (!parse_uint_prefix(s + pos, len - pos, old_count, &c)) {
        return false;
    }
    pos += c;
    if (pos + 2 >= len || memcmp(s + pos, " +", 2) != 0) {
        return false;
    }
    pos += 2;
    if (!parse_uint_prefix(s + pos, len - pos, new_start, &c)) {
        return false;
    }
    pos += c;
    if (pos >= len || s[pos] != ',') {
        return false;
    }
    pos += 1;
    if (!parse_uint_prefix(s + pos, len - pos, new_count, &c)) {
        return false;
    }
    pos += c;
    return (pos + 3 == len && memcmp(s + pos, " @@", 3) == 0);
}

static bool apply_delta_hunks(const Dec_File *base, Dec_File *target)
{
    size_t a_pos = 0;
    size_t di = 0;
    size_t out_ln = 1;

    while (di < target->delta_lines.count) {
        const Dec_Line *hl = &target->delta_lines.items[di];
        size_t old_s = 0;
        size_t old_c = 0;
        size_t new_s = 0;
        size_t new_c = 0;
        if (!parse_hunk_header(hl->text, hl->len, &old_s, &old_c, &new_s, &new_c)) {
            fprintf(stderr, "catdirtree: decode error: bad hunk header in F%zu\n", target->id);
            return false;
        }
        di += 1;

        size_t hunk_a = old_s;
        if (old_c > 0) {
            if (old_s == 0) {
                return false;
            }
            hunk_a = old_s - 1;
        }
        if (hunk_a < a_pos || hunk_a > base->lines.count) {
            fprintf(stderr, "catdirtree: decode error: hunk offset out of range in F%zu\n", target->id);
            return false;
        }

        while (a_pos < hunk_a) {
            const Dec_Line *bl = &base->lines.items[a_pos];
            dec_line_push(&target->lines, out_ln, xstrndup(bl->text, bl->len), bl->len);
            a_pos += 1;
            out_ln += 1;
        }
        if (new_c > 0 && new_s != out_ln) {
            fprintf(stderr, "catdirt: decode error: new hunk offset mismatch in F%zu (%zu vs %zu)\n",
                    target->id, new_s, out_ln);
            return false;
        }
        if (new_c == 0 && new_s + 1 != out_ln) {
            fprintf(stderr, "catdirt: decode error: empty hunk offset mismatch in F%zu (%zu vs %zu)\n",
                    target->id, new_s, out_ln);
            return false;
        }

        size_t rem_old = old_c;
        size_t rem_new = new_c;
        while (rem_old > 0 || rem_new > 0) {
            if (di >= target->delta_lines.count) {
                fprintf(stderr, "catdirtree: decode error: truncated hunk in F%zu\n", target->id);
                return false;
            }
            const Dec_Line *op = &target->delta_lines.items[di];
            di += 1;
            if (op->len == 0) {
                return false;
            }
            char kind = op->text[0];
            const char *txt = op->text + 1;
            size_t tlen = op->len - 1;

            if (kind == ' ') {
                if (rem_old == 0 || rem_new == 0 || a_pos >= base->lines.count) {
                    return false;
                }
                const Dec_Line *bl = &base->lines.items[a_pos];
                if (bl->len != tlen || (tlen > 0 && memcmp(bl->text, txt, tlen) != 0)) {
                    fprintf(stderr, "catdirtree: decode error: context mismatch in F%zu\n", target->id);
                    return false;
                }
                dec_line_push(&target->lines, out_ln, xstrndup(txt, tlen), tlen);
                a_pos += 1;
                out_ln += 1;
                rem_old -= 1;
                rem_new -= 1;
            } else if (kind == '-') {
                if (rem_old == 0 || a_pos >= base->lines.count) {
                    return false;
                }
                const Dec_Line *bl = &base->lines.items[a_pos];
                if (bl->len != tlen || (tlen > 0 && memcmp(bl->text, txt, tlen) != 0)) {
                    fprintf(stderr, "catdirtree: decode error: delete mismatch in F%zu\n", target->id);
                    return false;
                }
                a_pos += 1;
                rem_old -= 1;
            } else if (kind == '+') {
                if (rem_new == 0) {
                    return false;
                }
                dec_line_push(&target->lines, out_ln, xstrndup(txt, tlen), tlen);
                out_ln += 1;
                rem_new -= 1;
            } else {
                fprintf(stderr, "catdirtree: decode error: bad hunk op in F%zu\n", target->id);
                return false;
            }
        }
    }

    while (a_pos < base->lines.count) {
        const Dec_Line *bl = &base->lines.items[a_pos];
        dec_line_push(&target->lines, out_ln, xstrndup(bl->text, bl->len), bl->len);
        a_pos += 1;
        out_ln += 1;
    }
    return true;
}
static bool parse_open_marker(const Dec_Ctx *ctx, const char *s, size_t len,
                              size_t *out_id, bool *out_is_dup, bool *out_is_outline)
{
    size_t oplen = strlen(ctx->open_prefix);
    size_t tlen = strlen(ctx->tail);
    if (len < oplen + 4 + tlen) {
        return false;
    }
    if (memcmp(s, ctx->open_prefix, oplen) != 0) {
        return false;
    }
    if (memcmp(s + len - tlen, ctx->tail, tlen) != 0) {
        return false;
    }
    size_t id = 0;
    size_t c = 0;
    if (!parse_uint_prefix(s + oplen, len - oplen - tlen, &id, &c)) {
        return false;
    }
    size_t body_len = len - tlen;
    *out_id = id;
    *out_is_dup = slice_ends_dup(s, body_len);
    *out_is_outline = (body_len >= oplen + c + 8 &&
                       memcmp(s + body_len - 8, " OUTLINE", 8) == 0);
    return true;
}

typedef enum {
    SEC_NONE = 0,
    SEC_IDX,
    SEC_GRAPH,
    SEC_DEFS,
    SEC_DIC,
    SEC_FILES,
} Dec_Section;

int decode_stream(FILE *in, FILE *out, bool stats)
{
    size_t raw_len = 0;
    char *raw = read_all_stream(in, &raw_len);
    Raw_Line_List rlines = {0};
    split_raw_lines(raw, raw_len, &rlines);

    if (rlines.count == 0 ||
        rlines.items[0].len < 7 ||
        memcmp(rlines.items[0].ptr, "@FMT v1", 7) != 0) {
        fprintf(stderr, "catdirt: --decode: missing @FMT v1 header\n");
        free(rlines.items);
        free(raw);
        return 2;
    }

    Dec_Ctx ctx;
    memset(&ctx, 0, sizeof(ctx));
    ctx.ln_mode = LN_EVERY;

    char *mode_val = NULL;
    if (parse_kv_value(rlines.items[0].ptr, rlines.items[0].len, "mode", &mode_val)) {
        if (strcmp(mode_val, "diff") == 0) {
            fprintf(stderr, "catdirt: --decode supports ai file mode only (not diff)\n");
            free(mode_val);
            free(rlines.items);
            free(raw);
            return 2;
        }
        free(mode_val);
    }

    char *ln_val = NULL;
    if (parse_kv_value(rlines.items[0].ptr, rlines.items[0].len, "ln", &ln_val)) {
        if (strcmp(ln_val, "every") == 0) {
            ctx.ln_mode = LN_EVERY;
        } else if (strcmp(ln_val, "block") == 0) {
            ctx.ln_mode = LN_BLOCK;
        } else if (strcmp(ln_val, "none") == 0) {
            ctx.ln_mode = LN_NONE;
        }
        free(ln_val);
    }

    char *sigil_val = NULL;
    if (parse_kv_value(rlines.items[0].ptr, rlines.items[0].len, "sigil", &sigil_val)) {
        ctx.dict.sigil = sigil_val;
    }

    char *delim_val = NULL;
    if (parse_kv_value(rlines.items[0].ptr, rlines.items[0].len, "delim", &delim_val)) {
        derive_delims(&ctx, delim_val);
        free(delim_val);
    } else {
        derive_delims(&ctx, "<<F");
    }

    /* Pass 1: parse @IDX, @DIC, and locate @DEFS / @FILES ranges. */
    Dec_Section sec = SEC_NONE;
    size_t defs_start = SIZE_MAX;
    size_t defs_end = 0;
    size_t files_start = SIZE_MAX;

    for (size_t i = 1; i < rlines.count; i += 1) {
        const Raw_Line *rl = &rlines.items[i];
        if (rl->len == 4 && memcmp(rl->ptr, "@IDX", 4) == 0) {
            sec = SEC_IDX;
            continue;
        }
        if (rl->len == 6 && memcmp(rl->ptr, "@GRAPH", 6) == 0) {
            sec = SEC_GRAPH;
            continue;
        }
        if (rl->len == 5 && memcmp(rl->ptr, "@DEFS", 5) == 0) {
            sec = SEC_DEFS;
            defs_start = i + 1;
            continue;
        }
        if (rl->len == 4 && memcmp(rl->ptr, "@DIC", 4) == 0) {
            sec = SEC_DIC;
            continue;
        }
        if (rl->len == 6 && memcmp(rl->ptr, "@FILES", 6) == 0) {
            sec = SEC_FILES;
            files_start = i + 1;
            break;
        }

        if (sec == SEC_IDX && rl->len > 0) {
            if (!parse_idx_line(&ctx, rl->ptr, rl->len)) {
                fprintf(stderr, "catdirt: decode error: bad @IDX line %zu\n", i + 1);
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }
        } else if (sec == SEC_DEFS) {
            if (rl->len == 5 && memcmp(rl->ptr, "/DEFS", 5) == 0) {
                defs_end = i;
                sec = SEC_NONE;
            }
        } else if (sec == SEC_DIC && rl->len > 0) {
            if (rl->len == 4 && memcmp(rl->ptr, "/DIC", 4) == 0) {
                sec = SEC_NONE;
                continue;
            }
            if (!parse_dict_line(&ctx, rl->ptr, rl->len)) {
                fprintf(stderr, "catdirt: decode error: bad @DIC line %zu\n", i + 1);
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }
        }
    }

    /* Pass 2: parse @DEFS blocks now that @DIC is complete. */
    if (defs_start != SIZE_MAX) {
        if (defs_end < defs_start) {
            fprintf(stderr, "catdirt: decode error: unclosed @DEFS section\n");
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        size_t i = defs_start;
        while (i < defs_end) {
            const Raw_Line *rl = &rlines.items[i];
            if (rl->len == 0) {
                i += 1;
                continue;
            }
            if (rl->len < 5 || rl->ptr[0] != 'B') {
                fprintf(stderr, "catdirt: decode error: bad @DEFS header at line %zu\n", i + 1);
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }
            size_t bid = 0;
            size_t c = 0;
            if (!parse_uint_prefix(rl->ptr + 1, rl->len - 1, &bid, &c)) {
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }
            size_t pos = 1 + c;
            if (pos + 3 > rl->len || memcmp(rl->ptr + pos, " L=", 3) != 0) {
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }
            size_t bcount = 0;
            if (!parse_uint_prefix(rl->ptr + pos + 3, rl->len - (pos + 3), &bcount, &c)) {
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }
            if (i + 1 + bcount > defs_end) {
                fprintf(stderr, "catdirt: decode error: truncated block B%zu\n", bid);
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }

            if (ctx.blocks.count == ctx.blocks.capacity) {
                size_t new_cap = 16;
                if (ctx.blocks.capacity > 0) {
                    new_cap = ctx.blocks.capacity * 2;
                }
                ctx.blocks.items = xrealloc(ctx.blocks.items, new_cap * sizeof(Dec_Block));
                ctx.blocks.capacity = new_cap;
            }
            Dec_Block *blk = &ctx.blocks.items[ctx.blocks.count];
            memset(blk, 0, sizeof(*blk));
            blk->id = bid;
            blk->declared_lines = bcount;

            for (size_t k = 0; k < bcount; k += 1) {
                const Raw_Line *bl = &rlines.items[i + 1 + k];
                size_t elen = 0;
                bool ok = false;
                char *exp = expand_dict_line(&ctx.dict, bl->ptr, bl->len, &elen, &ok);
                if (!ok) {
                    dec_ctx_free(&ctx);
                    free(rlines.items);
                    free(raw);
                    return 1;
                }
                dec_line_push(&blk->lines, k + 1, exp, elen);
            }
            ctx.blocks.count += 1;
            i += 1 + bcount;
        }
    }

    /* Pass 3: parse @FILES. */
    if (files_start == SIZE_MAX) {
        fprintf(stderr, "catdirt: decode error: missing @FILES section\n");
        dec_ctx_free(&ctx);
        free(rlines.items);
        free(raw);
        return 1;
    }

    size_t i = files_start;
    while (i < rlines.count) {
        const Raw_Line *rl = &rlines.items[i];
        if (rl->len == 0) {
            i += 1;
            continue;
        }
        size_t fid = 0;
        bool is_dup = false;
        bool is_outline = false;
        if (!parse_open_marker(&ctx, rl->ptr, rl->len, &fid, &is_dup, &is_outline)) {
            fprintf(stderr, "catdirt: decode error: unexpected line %zu in @FILES\n", i + 1);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        size_t delta_base_id = 0;
        bool is_delta = false;
        if (!is_dup && !is_outline) {
            size_t tlen = strlen(ctx.tail);
            is_delta = slice_has_delta(rl->ptr, rl->len - tlen, &delta_base_id);
        }

        Dec_File *df = find_file_by_id(&ctx.files, fid);
        if (df == NULL) {
            fprintf(stderr, "catdirt: decode error: file F%zu missing from @IDX\n", fid);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        if (df->tag == '~' && (!is_delta || delta_base_id != df->delta_of)) {
            fprintf(stderr, "catdirt: decode error: delta header mismatch in F%zu\n", fid);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        if (is_delta && df->tag != '~') {
            fprintf(stderr, "catdirt: decode error: unexpected =DELTA marker in F%zu\n", fid);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }

        if (is_dup) {
            df->parsed = true;
            i += 1;
            continue;
        }

        df->is_outline = is_outline;
        i += 1;
        size_t cur_line = 1;
        size_t prev_line = 0;
        bool closed = false;

        while (i < rlines.count) {
            const Raw_Line *fl = &rlines.items[i];
            if (line_is_close_marker(&ctx, fid, fl->ptr, fl->len)) {
                closed = true;
                i += 1;
                break;
            }
            if (is_delta) {
                dec_line_push(&df->delta_lines, 0, xstrndup(fl->ptr, fl->len), fl->len);
                i += 1;
                continue;
            }
            if (is_outline) {
                dec_line_push(&df->lines, 0, xstrndup(fl->ptr, fl->len), fl->len);
                i += 1;
                continue;
            }

            size_t bid = 0;
            size_t st = 0;
            size_t en = 0;
            if (parse_block_use_line(fl->ptr, fl->len, &bid, &st, &en)) {
                const Dec_Block *blk = find_block_by_id(&ctx.blocks, bid);
                if (blk == NULL) {
                    fprintf(stderr, "catdirt: decode error: unknown block B%zu in F%zu\n", bid, fid);
                    dec_ctx_free(&ctx);
                    free(rlines.items);
                    free(raw);
                    return 1;
                }
                if (blk->lines.count != (en - st + 1)) {
                    fprintf(stderr, "catdirt: decode error: span mismatch for B%zu in F%zu\n", bid, fid);
                    dec_ctx_free(&ctx);
                    free(rlines.items);
                    free(raw);
                    return 1;
                }
                if (prev_line > 0 && st != prev_line + 1) {
                    df->has_gaps = true;
                }
                for (size_t k = 0; k < blk->lines.count; k += 1) {
                    size_t ln = st + k;
                    char *copy = xstrndup(blk->lines.items[k].text, blk->lines.items[k].len);
                    dec_line_push(&df->lines, ln, copy, blk->lines.items[k].len);
                    prev_line = ln;
                }
                cur_line = en + 1;
                i += 1;
                continue;
            }

            if (ctx.ln_mode == LN_BLOCK && fl->len >= 3 && fl->ptr[0] == '@' && fl->ptr[1] == 'L') {
                size_t anchor = 0;
                size_t c = 0;
                if (parse_uint_prefix(fl->ptr + 2, fl->len - 2, &anchor, &c) && 2 + c == fl->len) {
                    if (prev_line > 0 && anchor != prev_line + 1) {
                        df->has_gaps = true;
                    }
                    cur_line = anchor;
                    i += 1;
                    continue;
                }
            }

            size_t orig_ln = cur_line;
            const char *content = fl->ptr;
            size_t content_len = fl->len;

            if (ctx.ln_mode == LN_EVERY) {
                size_t c = 0;
                if (!parse_uint_prefix(fl->ptr, fl->len, &orig_ln, &c) ||
                    c >= fl->len || fl->ptr[c] != '|') {
                    fprintf(stderr, "catdirt: decode error: missing N| prefix at line %zu in F%zu\n",
                            i + 1, fid);
                    dec_ctx_free(&ctx);
                    free(rlines.items);
                    free(raw);
                    return 1;
                }
                content = fl->ptr + c + 1;
                content_len = fl->len - (c + 1);
            }

            if (prev_line > 0 && orig_ln != prev_line + 1) {
                df->has_gaps = true;
            }
            if (orig_ln <= prev_line) {
                fprintf(stderr, "catdirt: decode error: non-monotonic line %zu in F%zu\n",
                        orig_ln, fid);
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }

            size_t elen = 0;
            bool ok = false;
            char *exp = expand_dict_line(&ctx.dict, content, content_len, &elen, &ok);
            if (!ok) {
                dec_ctx_free(&ctx);
                free(rlines.items);
                free(raw);
                return 1;
            }
            dec_line_push(&df->lines, orig_ln, exp, elen);
            prev_line = orig_ln;
            cur_line = orig_ln + 1;
            i += 1;
        }

        if (!closed) {
            fprintf(stderr, "catdirt: decode error: unclosed file F%zu\n", fid);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        df->parsed = true;
    }

    /* Resolve =DUP copies after all canonical files are decoded. */
    size_t n_dup = 0;
    for (size_t fi = 0; fi < ctx.files.count; fi += 1) {
        Dec_File *df = &ctx.files.items[fi];
        if (df->tag != 'D') {
            continue;
        }
        const Dec_File *canon = find_file_by_id(&ctx.files, df->dup_of);
        if (canon == NULL || !canon->parsed) {
            fprintf(stderr, "catdirt: decode error: missing canonical F%zu for DUP F%zu\n",
                    df->dup_of, df->id);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        for (size_t li = 0; li < canon->lines.count; li += 1) {
            const Dec_Line *cl = &canon->lines.items[li];
            dec_line_push(&df->lines, cl->orig_line, xstrndup(cl->text, cl->len), cl->len);
        }
        df->has_gaps = canon->has_gaps;
        df->is_outline = canon->is_outline;
        df->parsed = true;
        n_dup += 1;
    }

    /* Resolve =DELTA files after all canonical files are decoded. */
    size_t n_delta = 0;
    for (size_t fi = 0; fi < ctx.files.count; fi += 1) {
        Dec_File *df = &ctx.files.items[fi];
        if (df->tag != '~') {
            continue;
        }
        const Dec_File *base = find_file_by_id(&ctx.files, df->delta_of);
        if (base == NULL || !base->parsed) {
            fprintf(stderr, "catdirt: decode error: missing base F%zu for DELTA F%zu\n",
                    df->delta_of, df->id);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        if (!apply_delta_hunks(base, df)) {
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        df->parsed = true;
        n_delta += 1;
    }

    /* Verify line counts on non-gapped, non-outline files and emit classic output. */
    static const char banner[] = "=====================================================";
    size_t n_text = 0;
    size_t n_bin = 0;

    for (size_t fi = 0; fi < ctx.files.count; fi += 1) {
        const Dec_File *df = &ctx.files.items[fi];
        if (df->tag == 'S') {
            continue;
        }
        if (df->tag == 'B') {
            n_bin += 1;
            fprintf(out, "\n%s\nFILE: %s\n%s\n\n[Binary file skipped: %s]\n",
                    banner, df->path, banner, df->path);
            continue;
        }
        if (!df->parsed) {
            fprintf(stderr, "catdirt: decode error: file F%zu (%s) missing body\n",
                    df->id, df->path);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }
        if (!df->has_gaps && !df->is_outline && df->lines.count != df->idx_lines) {
            fprintf(stderr, "catdirt: decode error: line count mismatch in F%zu (%zu vs %zu)\n",
                    df->id, df->lines.count, df->idx_lines);
            dec_ctx_free(&ctx);
            free(rlines.items);
            free(raw);
            return 1;
        }

        n_text += 1;
        fprintf(out, "\n%s\nFILE: %s\n%s\n\n", banner, df->path, banner);
        if (df->lines.count == 0) {
            fputc('\n', out);
            continue;
        }
        for (size_t li = 0; li < df->lines.count; li += 1) {
            const Dec_Line *dl = &df->lines.items[li];
            if (dl->len > 0) {
                fwrite(dl->text, 1, dl->len, out);
            }
            fputc('\n', out);
        }
        fputc('\n', out);
    }

    int rc = 0;
    if (fflush(out) != 0 || ferror(out)) {
        rc = 1;
    }

    if (stats || rc == 0) {
        if (n_delta > 0) {
            fprintf(stderr, "decode: ok text=%zu dup=%zu delta=%zu bin=%zu blocks=%zu dict=%zu\n",
                    n_text, n_dup, n_delta, n_bin, ctx.blocks.count, ctx.dict.count);
        } else {
            fprintf(stderr, "decode: ok text=%zu dup=%zu bin=%zu blocks=%zu dict=%zu\n",
                    n_text, n_dup, n_bin, ctx.blocks.count, ctx.dict.count);
        }
    }

    dec_ctx_free(&ctx);
    free(rlines.items);
    free(raw);
    return rc;
}
