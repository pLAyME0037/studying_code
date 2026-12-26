#include "outline.h"

#include <ctype.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    int  depth;
    bool in_block_comment;
    bool in_str;
    char str_quote;
} Brace_State;

static void outline_push(Outline_List *list, size_t start_line, size_t sig_end_line,
                         size_t end_line, bool keep_body)
{
    if (start_line == 0) {
        return;
    }
    if (sig_end_line < start_line) {
        sig_end_line = start_line;
    }
    if (end_line < sig_end_line) {
        end_line = sig_end_line;
    }
    if (list->count == list->capacity) {
        size_t new_cap = 16;
        if (list->capacity > 0) {
            new_cap = list->capacity * 2;
        }
        list->items = xrealloc(list->items, new_cap * sizeof(Outline_Span));
        list->capacity = new_cap;
    }
    Outline_Span *sp = &list->items[list->count];
    sp->start_line = start_line;
    sp->sig_end_line = sig_end_line;
    sp->end_line = end_line;
    sp->keep_body = keep_body;
    list->count += 1;
}

static const char *skip_ws(const char *s, const char *end)
{
    while (s < end && (*s == ' ' || *s == '\t' || *s == '\r')) {
        s += 1;
    }
    return s;
}

static size_t line_indent(const char *s, const char *end)
{
    size_t col = 0;
    while (s < end) {
        if (*s == ' ') {
            col += 1;
        } else if (*s == '\t') {
            col += 4;
        } else {
            break;
        }
        s += 1;
    }
    return col;
}

static bool has_kw(const char *s, const char *end, const char *kw)
{
    size_t klen = strlen(kw);
    if ((size_t)(end - s) < klen) {
        return false;
    }
    if (memcmp(s, kw, klen) != 0) {
        return false;
    }
    if ((size_t)(end - s) == klen) {
        return true;
    }
    unsigned char next = (unsigned char)s[klen];
    return !isalnum(next) && next != '_';
}

static bool has_ci_kw(const char *s, const char *end, const char *kw)
{
    size_t klen = strlen(kw);
    if ((size_t)(end - s) < klen) {
        return false;
    }
    for (size_t i = 0; i < klen; i += 1) {
        if (tolower((unsigned char)s[i]) != tolower((unsigned char)kw[i])) {
            return false;
        }
    }
    if ((size_t)(end - s) == klen) {
        return true;
    }
    unsigned char next = (unsigned char)s[klen];
    return !isalnum(next) && next != '_';
}

static bool buf_has_char(const char *s, const char *end, char ch)
{
    for (const char *p = s; p < end; p += 1) {
        if (*p == ch) {
            return true;
        }
    }
    return false;
}

static bool buf_has_str(const char *s, const char *end, const char *sub)
{
    size_t slen = strlen(sub);
    if ((size_t)(end - s) < slen) {
        return false;
    }
    const char *limit = end - slen + 1;
    for (const char *p = s; p < limit; p += 1) {
        if (*p == sub[0] && memcmp(p, sub, slen) == 0) {
            return true;
        }
    }
    return false;
}

/* Scan line updating brace depth, skipping strings and C-style comments.
 * Returns number of '{' encountered and sets *saw_open / *saw_semi. */
static void scan_braces_line(Brace_State *st, const char *line, const char *end,
                             bool allow_backtick, int *open_col_depth,
                             bool *saw_open, bool *saw_semi, bool *saw_eq)
{
    *saw_open = false;
    *saw_semi = false;
    *saw_eq = false;
    *open_col_depth = st->depth;

    const char *p = line;
    while (p < end) {
        if (st->in_block_comment) {
            if (p + 1 < end && p[0] == '*' && p[1] == '/') {
                st->in_block_comment = false;
                p += 2;
                continue;
            }
            p += 1;
            continue;
        }

        if (st->in_str) {
            if (*p == '\\' && p + 1 < end) {
                p += 2;
                continue;
            }
            if (*p == st->str_quote) {
                st->in_str = false;
            }
            p += 1;
            continue;
        }

        if (p + 1 < end && p[0] == '/' && p[1] == '/') {
            break;
        }
        if (p + 1 < end && p[0] == '/' && p[1] == '*') {
            st->in_block_comment = true;
            p += 2;
            continue;
        }
        if (*p == '"' || *p == '\'' || (allow_backtick && *p == '`')) {
            st->in_str = true;
            st->str_quote = *p;
            p += 1;
            continue;
        }

        if (*p == '{') {
            if (!*saw_open) {
                *open_col_depth = st->depth;
            }
            *saw_open = true;
            st->depth += 1;
        } else if (*p == '}') {
            if (st->depth > 0) {
                st->depth -= 1;
            }
        } else if (*p == ';' && st->depth == 0) {
            *saw_semi = true;
        } else if (*p == '=' && st->depth == 0) {
            *saw_eq = true;
        }
        p += 1;
    }
}

/* Find closing '}' line (1-based) matching the first '{' on or after start_idx. */
static size_t find_matching_brace_line(const File_Entry *e, size_t start_idx, bool allow_backtick)
{
    Brace_State st = {0};
    bool opened = false;

    for (size_t i = start_idx; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        const char *p = e->norm_buf + rec->offset;
        const char *end = p + rec->len;

        while (p < end) {
            if (st.in_block_comment) {
                if (p + 1 < end && p[0] == '*' && p[1] == '/') {
                    st.in_block_comment = false;
                    p += 2;
                    continue;
                }
                p += 1;
                continue;
            }
            if (st.in_str) {
                if (*p == '\\' && p + 1 < end) {
                    p += 2;
                    continue;
                }
                if (*p == st.str_quote) {
                    st.in_str = false;
                }
                p += 1;
                continue;
            }
            if (p + 1 < end && p[0] == '/' && p[1] == '/') {
                break;
            }
            if (p + 1 < end && p[0] == '/' && p[1] == '*') {
                st.in_block_comment = true;
                p += 2;
                continue;
            }
            if (*p == '"' || *p == '\'' || (allow_backtick && *p == '`')) {
                st.in_str = true;
                st.str_quote = *p;
                p += 1;
                continue;
            }
            if (*p == '{') {
                opened = true;
                st.depth += 1;
            } else if (*p == '}') {
                if (st.depth > 0) {
                    st.depth -= 1;
                }
                if (opened && st.depth == 0) {
                    return rec->orig_line;
                }
            }
            p += 1;
        }
    }

    return e->lines[start_idx].orig_line;
}

static bool is_c_type_decl(const char *p, const char *end)
{
    return has_kw(p, end, "typedef") ||
           has_kw(p, end, "struct") ||
           has_kw(p, end, "enum") ||
           has_kw(p, end, "union");
}

static bool is_c_comment_or_preproc(const char *p, const char *end)
{
    if (p >= end) {
        return true;
    }
    if (*p == '#') {
        return true;
    }
    if (p + 1 < end && p[0] == '/' && (p[1] == '/' || p[1] == '*')) {
        return true;
    }
    return false;
}

static void outline_c(File_Entry *e)
{
    Brace_State st = {0};
    size_t pending_idx = SIZE_MAX;
    bool pending_is_type = false;
    bool pending_has_paren = false;
    bool pending_has_eq = false;

    for (size_t i = 0; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        const char *line = e->norm_buf + rec->offset;
        const char *end = line + rec->len;
        const char *p = skip_ws(line, end);

        bool was_in_comment = st.in_block_comment;
        int depth_before = st.depth;
        int open_depth = 0;
        bool saw_open = false;
        bool saw_semi = false;
        bool saw_eq = false;

        if (!was_in_comment && depth_before == 0 && p < end && *p == '#') {
            const char *dir = skip_ws(p + 1, end);
            if (has_kw(dir, end, "define")) {
                const char *name = skip_ws(dir + 6, end);
                while (name < end && (isalnum((unsigned char)*name) || *name == '_')) {
                    name += 1;
                }
                if (name < end && *name == '(') {
                    outline_push(&e->outline, rec->orig_line, rec->orig_line, rec->orig_line, false);
                }
            }
            pending_idx = SIZE_MAX;
            continue;
        }

        scan_braces_line(&st, line, end, false, &open_depth, &saw_open, &saw_semi, &saw_eq);

        if (was_in_comment || depth_before != 0) {
            continue;
        }

        if (p >= end || is_c_comment_or_preproc(p, end)) {
            if (p >= end) {
                pending_idx = SIZE_MAX;
            }
            continue;
        }

        if (pending_idx == SIZE_MAX) {
            pending_idx = i;
            pending_is_type = is_c_type_decl(p, end);
            pending_has_paren = buf_has_char(p, end, '(');
            pending_has_eq = saw_eq;
        } else {
            if (buf_has_char(p, end, '(')) {
                pending_has_paren = true;
            }
            if (saw_eq) {
                pending_has_eq = true;
            }
        }

        if (saw_open && open_depth == 0) {
            if (pending_is_type) {
                size_t close_line = find_matching_brace_line(e, pending_idx, false);
                bool keep_body = (close_line - e->lines[pending_idx].orig_line) <= 20;
                outline_push(&e->outline,
                             e->lines[pending_idx].orig_line,
                             rec->orig_line,
                             close_line,
                             keep_body);
            } else if (pending_has_paren && !pending_has_eq) {
                size_t close_line = find_matching_brace_line(e, pending_idx, false);
                outline_push(&e->outline,
                             e->lines[pending_idx].orig_line,
                             rec->orig_line,
                             close_line,
                             false);
            }
            pending_idx = SIZE_MAX;
            continue;
        }

        if (saw_semi) {
            if (pending_is_type || (pending_has_paren && !pending_has_eq)) {
                outline_push(&e->outline,
                             e->lines[pending_idx].orig_line,
                             rec->orig_line,
                             rec->orig_line,
                             true);
            }
            pending_idx = SIZE_MAX;
        }
    }
}

static bool is_js_decl(const char *p, const char *end, int depth, bool *is_container)
{
    *is_container = false;
    if (has_kw(p, end, "export")) {
        p = skip_ws(p + 6, end);
        if (has_kw(p, end, "default")) {
            p = skip_ws(p + 7, end);
        }
    }
    if (has_kw(p, end, "async")) {
        p = skip_ws(p + 5, end);
    }

    if (depth == 0) {
        if (has_kw(p, end, "class")) {
            *is_container = true;
            return true;
        }
        if (has_kw(p, end, "function") ||
            has_kw(p, end, "interface") ||
            has_kw(p, end, "type") ||
            has_kw(p, end, "enum")) {
            return true;
        }
        if (has_kw(p, end, "const") || has_kw(p, end, "let") || has_kw(p, end, "var")) {
            if (buf_has_str(p, end, "=>") || buf_has_str(p, end, "function")) {
                return true;
            }
        }
        return false;
    }

    if (depth == 1) {
        if (has_kw(p, end, "static") || has_kw(p, end, "public") ||
            has_kw(p, end, "private") || has_kw(p, end, "protected") ||
            has_kw(p, end, "get") || has_kw(p, end, "set")) {
            const char *next = p;
            while (next < end && (isalnum((unsigned char)*next) || *next == '_')) {
                next += 1;
            }
            p = skip_ws(next, end);
            if (has_kw(p, end, "async")) {
                p = skip_ws(p + 5, end);
            }
        }
        if (has_kw(p, end, "if") || has_kw(p, end, "for") || has_kw(p, end, "while") ||
            has_kw(p, end, "switch") || has_kw(p, end, "catch") || has_kw(p, end, "return")) {
            return false;
        }
        if (p < end && (isalpha((unsigned char)*p) || *p == '_' || *p == '$')) {
            const char *name = p;
            while (name < end && (isalnum((unsigned char)*name) || *name == '_' || *name == '$')) {
                name += 1;
            }
            name = skip_ws(name, end);
            if (name < end && *name == '(' && buf_has_char(name, end, '{')) {
                return true;
            }
        }
    }
    return false;
}

static void outline_js(File_Entry *e)
{
    Brace_State st = {0};
    int class_depth = -1;

    for (size_t i = 0; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        const char *line = e->norm_buf + rec->offset;
        const char *end = line + rec->len;
        const char *p = skip_ws(line, end);

        bool was_in_comment = st.in_block_comment;
        int depth_before = st.depth;
        int open_depth = 0;
        bool saw_open = false;
        bool saw_semi = false;
        bool saw_eq = false;

        if (!was_in_comment && p < end && !(p + 1 < end && p[0] == '/' && p[1] == '/')) {
            int check_depth = depth_before;
            if (class_depth >= 0 && depth_before == class_depth + 1) {
                check_depth = 1;
            } else if (depth_before != 0) {
                check_depth = -1;
            }

            bool is_container = false;
            if (check_depth >= 0 && is_js_decl(p, end, check_depth, &is_container)) {
                size_t close_line = rec->orig_line;
                if (is_container) {
                    class_depth = depth_before;
                    outline_push(&e->outline, rec->orig_line, rec->orig_line, rec->orig_line, false);
                } else {
                    if (buf_has_char(p, end, '{')) {
                        close_line = find_matching_brace_line(e, i, true);
                    }
                    outline_push(&e->outline, rec->orig_line, rec->orig_line, close_line, false);
                }
            }
        }

        scan_braces_line(&st, line, end, true, &open_depth, &saw_open, &saw_semi, &saw_eq);
        if (class_depth >= 0 && st.depth <= class_depth) {
            class_depth = -1;
        }
    }
}

static void outline_py(File_Entry *e)
{
    for (size_t i = 0; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        const char *line = e->norm_buf + rec->offset;
        const char *end = line + rec->len;
        const char *p = skip_ws(line, end);
        if (p >= end || *p == '#') {
            continue;
        }

        bool is_class = has_kw(p, end, "class");
        bool is_def = has_kw(p, end, "def");
        if (!is_def && has_kw(p, end, "async")) {
            const char *t = skip_ws(p + 5, end);
            is_def = has_kw(t, end, "def");
        }
        if (!is_class && !is_def) {
            continue;
        }

        size_t base_indent = line_indent(line, end);
        size_t sig_end_idx = i;
        while (sig_end_idx < e->line_count) {
            const Line_Rec *sr = &e->lines[sig_end_idx];
            const char *sp = e->norm_buf + sr->offset;
            const char *send = sp + sr->len;
            if (buf_has_char(sp, send, ':')) {
                break;
            }
            if (sig_end_idx - i >= 6) {
                break;
            }
            sig_end_idx += 1;
        }
        if (sig_end_idx >= e->line_count) {
            sig_end_idx = i;
        }

        if (is_class) {
            outline_push(&e->outline,
                         rec->orig_line,
                         e->lines[sig_end_idx].orig_line,
                         e->lines[sig_end_idx].orig_line,
                         false);
            continue;
        }

        size_t end_line = e->lines[sig_end_idx].orig_line;
        for (size_t j = sig_end_idx + 1; j < e->line_count; j += 1) {
            const Line_Rec *br = &e->lines[j];
            const char *bp = e->norm_buf + br->offset;
            const char *bend = bp + br->len;
            const char *bt = skip_ws(bp, bend);
            if (bt >= bend || *bt == '#') {
                continue;
            }
            size_t ind = line_indent(bp, bend);
            if (ind <= base_indent) {
                break;
            }
            end_line = br->orig_line;
        }

        outline_push(&e->outline,
                     rec->orig_line,
                     e->lines[sig_end_idx].orig_line,
                     end_line,
                     false);
    }
}

static void outline_go(File_Entry *e)
{
    Brace_State st = {0};

    for (size_t i = 0; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        const char *line = e->norm_buf + rec->offset;
        const char *end = line + rec->len;
        const char *p = skip_ws(line, end);

        bool was_in_comment = st.in_block_comment;
        int depth_before = st.depth;
        int open_depth = 0;
        bool saw_open = false;
        bool saw_semi = false;
        bool saw_eq = false;

        if (!was_in_comment && depth_before == 0 && p < end) {
            if (has_kw(p, end, "package")) {
                outline_push(&e->outline, rec->orig_line, rec->orig_line, rec->orig_line, true);
            } else if (has_kw(p, end, "func")) {
                size_t close_line = rec->orig_line;
                if (buf_has_char(p, end, '{')) {
                    close_line = find_matching_brace_line(e, i, true);
                }
                outline_push(&e->outline, rec->orig_line, rec->orig_line, close_line, false);
            } else if (has_kw(p, end, "type")) {
                size_t close_line = rec->orig_line;
                if (buf_has_char(p, end, '{')) {
                    close_line = find_matching_brace_line(e, i, true);
                }
                bool keep_body = (close_line - rec->orig_line) <= 20;
                outline_push(&e->outline, rec->orig_line, rec->orig_line, close_line, keep_body);
            }
        }

        scan_braces_line(&st, line, end, true, &open_depth, &saw_open, &saw_semi, &saw_eq);
    }
}

static const char *skip_rust_mods(const char *p, const char *end)
{
    for (;;) {
        if (has_kw(p, end, "pub")) {
            p = skip_ws(p + 3, end);
            if (p < end && *p == '(') {
                while (p < end && *p != ')') {
                    p += 1;
                }
                if (p < end) {
                    p = skip_ws(p + 1, end);
                }
            }
            continue;
        }
        if (has_kw(p, end, "async")) {
            p = skip_ws(p + 5, end);
            continue;
        }
        if (has_kw(p, end, "unsafe")) {
            p = skip_ws(p + 6, end);
            continue;
        }
        if (has_kw(p, end, "const")) {
            p = skip_ws(p + 5, end);
            continue;
        }
        break;
    }
    return p;
}

static void outline_rust(File_Entry *e)
{
    Brace_State st = {0};
    int container_depth = -1;

    for (size_t i = 0; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        const char *line = e->norm_buf + rec->offset;
        const char *end = line + rec->len;
        const char *p = skip_ws(line, end);

        bool was_in_comment = st.in_block_comment;
        int depth_before = st.depth;
        int open_depth = 0;
        bool saw_open = false;
        bool saw_semi = false;
        bool saw_eq = false;

        bool eligible = (!was_in_comment &&
                         (depth_before == 0 ||
                          (container_depth >= 0 && depth_before == container_depth + 1)));
        if (eligible && p < end && *p != '/' && *p != '#') {
            const char *q = skip_rust_mods(p, end);
            if (has_kw(q, end, "impl") || has_kw(q, end, "trait")) {
                container_depth = depth_before;
                outline_push(&e->outline, rec->orig_line, rec->orig_line, rec->orig_line, false);
            } else if (has_kw(q, end, "fn")) {
                size_t close_line = rec->orig_line;
                if (buf_has_char(q, end, '{')) {
                    close_line = find_matching_brace_line(e, i, false);
                }
                outline_push(&e->outline, rec->orig_line, rec->orig_line, close_line, false);
            } else if (depth_before == 0 &&
                       (has_kw(q, end, "struct") || has_kw(q, end, "enum") ||
                        has_kw(q, end, "type") || has_kw(q, end, "mod"))) {
                size_t close_line = rec->orig_line;
                if (buf_has_char(q, end, '{')) {
                    close_line = find_matching_brace_line(e, i, false);
                }
                bool keep_body = (close_line - rec->orig_line) <= 20;
                outline_push(&e->outline, rec->orig_line, rec->orig_line, close_line, keep_body);
            }
        }

        scan_braces_line(&st, line, end, false, &open_depth, &saw_open, &saw_semi, &saw_eq);
        if (container_depth >= 0 && st.depth <= container_depth) {
            container_depth = -1;
        }
    }
}

static void outline_sql(File_Entry *e)
{
    bool in_block_comment = false;

    for (size_t i = 0; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        const char *line = e->norm_buf + rec->offset;
        const char *end = line + rec->len;
        const char *p = skip_ws(line, end);

        if (in_block_comment) {
            if (buf_has_str(p, end, "*/")) {
                in_block_comment = false;
            }
            continue;
        }
        if (p + 1 < end && p[0] == '/' && p[1] == '*') {
            if (!buf_has_str(p + 2, end, "*/")) {
                in_block_comment = true;
            }
            continue;
        }
        if (p + 1 < end && p[0] == '-' && p[1] == '-') {
            continue;
        }

        if (has_ci_kw(p, end, "CREATE") || has_ci_kw(p, end, "ALTER")) {
            size_t end_line = rec->orig_line;
            if (!buf_has_char(p, end, ';')) {
                for (size_t j = i + 1; j < e->line_count; j += 1) {
                    const Line_Rec *sr = &e->lines[j];
                    const char *sp = e->norm_buf + sr->offset;
                    const char *send = sp + sr->len;
                    if (buf_has_char(sp, send, ';')) {
                        end_line = sr->orig_line;
                        break;
                    }
                }
            }
            outline_push(&e->outline, rec->orig_line, rec->orig_line, end_line, false);
        }
    }
}

static void outline_sh(File_Entry *e)
{
    Brace_State st = {0};

    for (size_t i = 0; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        const char *line = e->norm_buf + rec->offset;
        const char *end = line + rec->len;
        const char *p = skip_ws(line, end);

        int depth_before = st.depth;
        int open_depth = 0;
        bool saw_open = false;
        bool saw_semi = false;
        bool saw_eq = false;

        if (depth_before == 0 && p < end && *p != '#') {
            bool hit = false;
            if (has_kw(p, end, "function")) {
                hit = true;
            } else {
                const char *q = p;
                while (q < end && (isalnum((unsigned char)*q) || *q == '_' || *q == '-')) {
                    q += 1;
                }
                if (q > p && q + 1 < end && q[0] == '(' && q[1] == ')') {
                    const char *t = skip_ws(q + 2, end);
                    if (t < end && *t == '{') {
                        hit = true;
                    }
                }
            }
            if (hit) {
                size_t close_line = rec->orig_line;
                if (buf_has_char(p, end, '{')) {
                    close_line = find_matching_brace_line(e, i, false);
                }
                outline_push(&e->outline, rec->orig_line, rec->orig_line, close_line, false);
            }
        }

        scan_braces_line(&st, line, end, false, &open_depth, &saw_open, &saw_semi, &saw_eq);
    }
}

void outline_build_file(File_Entry *entry)
{
    if (entry->kind != FK_TEXT || entry->line_count == 0) {
        return;
    }

    switch (entry->lang) {
    case LANG_C:
        outline_c(entry);
        break;
    case LANG_JS:
        outline_js(entry);
        break;
    case LANG_PY:
        outline_py(entry);
        break;
    case LANG_GO:
        outline_go(entry);
        break;
    case LANG_RUST:
        outline_rust(entry);
        break;
    case LANG_SQL:
        outline_sql(entry);
        break;
    case LANG_SH:
        outline_sh(entry);
        break;
    case LANG_HTML:
    case LANG_UNKNOWN:
        break;
    }
}

void outline_build_all(File_List *files)
{
    for (size_t i = 0; i < files->count; i += 1) {
        outline_build_file(&files->items[i]);
    }
}
