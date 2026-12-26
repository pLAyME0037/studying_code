#include "strip.h"

#include <stdlib.h>
#include <string.h>

typedef struct {
    char  *data;
    size_t len;
    size_t cap;
} Buf;

static void buf_reserve(Buf *b, size_t extra)
{
    size_t need = b->len + extra + 1;
    if (need <= b->cap) {
        return;
    }
    size_t new_cap = 1024;
    if (b->cap > 0) {
        new_cap = b->cap;
    }
    while (new_cap < need) {
        new_cap *= 2;
    }
    b->data = xrealloc(b->data, new_cap);
    b->cap = new_cap;
}

static void buf_putc(Buf *b, char c)
{
    buf_reserve(b, 1);
    b->data[b->len] = c;
    b->len += 1;
    b->data[b->len] = '\0';
}

static void buf_append(Buf *b, const char *s, size_t n)
{
    if (n == 0) {
        return;
    }
    buf_reserve(b, n);
    memcpy(b->data + b->len, s, n);
    b->len += n;
    b->data[b->len] = '\0';
}

static bool is_blank_slice(const char *s, size_t len)
{
    for (size_t i = 0; i < len; i += 1) {
        if (s[i] != ' ' && s[i] != '\t' && s[i] != '\r') {
            return false;
        }
    }
    return true;
}

static size_t trim_right_len(const char *s, size_t len)
{
    while (len > 0) {
        char c = s[len - 1];
        if (c == ' ' || c == '\t' || c == '\r') {
            len -= 1;
        } else {
            break;
        }
    }
    return len;
}

static bool only_ws_before(const char *buf, size_t len)
{
    return is_blank_slice(buf, len);
}

static bool is_py_docstring_ctx(const char *out, size_t out_len)
{
    return only_ws_before(out, out_len);
}

static bool is_rust_char_lit(const char *s, size_t i, size_t len)
{
    if (i + 2 < len && s[i + 1] != '\\' && s[i + 2] == '\'') {
        return true;
    }
    if (i + 3 < len && s[i + 1] == '\\' && s[i + 3] == '\'') {
        return true;
    }
    return false;
}

typedef struct {
    bool in_block;
    bool in_str;
    char str_quote;
    bool in_triple;
    char triple_quote;
} Lex_State;

static void strip_c_like_line(Buf *out, Lex_State *st, Lang_Kind lang,
                              const char *s, size_t len, bool *stripped_comment)
{
    bool allow_backtick = (lang == LANG_JS || lang == LANG_GO);
    size_t i = 0;
    *stripped_comment = false;

    while (i < len) {
        if (st->in_block) {
            *stripped_comment = true;
            if (i + 1 < len && s[i] == '*' && s[i + 1] == '/') {
                st->in_block = false;
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }

        if (st->in_str) {
            buf_putc(out, s[i]);
            if (s[i] == '\\' && i + 1 < len) {
                buf_putc(out, s[i + 1]);
                i += 2;
                continue;
            }
            if (s[i] == st->str_quote) {
                st->in_str = false;
            }
            i += 1;
            continue;
        }

        if (i + 1 < len && s[i] == '/' && s[i + 1] == '/') {
            *stripped_comment = true;
            break;
        }
        if (i + 1 < len && s[i] == '/' && s[i + 1] == '*') {
            *stripped_comment = true;
            st->in_block = true;
            i += 2;
            continue;
        }

        if (s[i] == '"' || (allow_backtick && s[i] == '`')) {
            st->in_str = true;
            st->str_quote = s[i];
            buf_putc(out, s[i]);
            i += 1;
            continue;
        }
        if (s[i] == '\'') {
            if (lang != LANG_RUST || is_rust_char_lit(s, i, len)) {
                st->in_str = true;
                st->str_quote = '\'';
            }
            buf_putc(out, s[i]);
            i += 1;
            continue;
        }

        buf_putc(out, s[i]);
        i += 1;
    }
}

static void strip_py_line(Buf *out, Lex_State *st, size_t orig_line,
                          const char *s, size_t len, bool *stripped_comment)
{
    size_t i = 0;
    *stripped_comment = false;

    if (orig_line == 1 && len >= 2 && s[0] == '#' && s[1] == '!') {
        buf_append(out, s, len);
        return;
    }

    while (i < len) {
        if (st->in_triple) {
            if (i + 2 < len &&
                s[i] == st->triple_quote &&
                s[i + 1] == st->triple_quote &&
                s[i + 2] == st->triple_quote) {
                if (st->in_block) {
                    *stripped_comment = true;
                    st->in_block = false;
                } else {
                    buf_append(out, s + i, 3);
                }
                st->in_triple = false;
                i += 3;
                continue;
            }
            if (st->in_block) {
                *stripped_comment = true;
            } else {
                buf_putc(out, s[i]);
                if (s[i] == '\\' && i + 1 < len) {
                    buf_putc(out, s[i + 1]);
                    i += 2;
                    continue;
                }
            }
            i += 1;
            continue;
        }

        if (st->in_str) {
            buf_putc(out, s[i]);
            if (s[i] == '\\' && i + 1 < len) {
                buf_putc(out, s[i + 1]);
                i += 2;
                continue;
            }
            if (s[i] == st->str_quote) {
                st->in_str = false;
            }
            i += 1;
            continue;
        }

        if (i + 2 < len && (s[i] == '"' || s[i] == '\'') &&
            s[i + 1] == s[i] && s[i + 2] == s[i]) {
            char q = s[i];
            st->in_triple = true;
            st->triple_quote = q;
            if (is_py_docstring_ctx(out->data, out->len)) {
                st->in_block = true;
                *stripped_comment = true;
            } else {
                st->in_block = false;
                buf_append(out, s + i, 3);
            }
            i += 3;
            continue;
        }

        if (s[i] == '#') {
            *stripped_comment = true;
            break;
        }

        if (s[i] == '"' || s[i] == '\'') {
            st->in_str = true;
            st->str_quote = s[i];
            buf_putc(out, s[i]);
            i += 1;
            continue;
        }

        buf_putc(out, s[i]);
        i += 1;
    }
}

static void strip_sh_line(Buf *out, Lex_State *st, size_t orig_line,
                          const char *s, size_t len, bool *stripped_comment)
{
    size_t i = 0;
    *stripped_comment = false;

    if (orig_line == 1 && len >= 2 && s[0] == '#' && s[1] == '!') {
        buf_append(out, s, len);
        return;
    }

    while (i < len) {
        if (st->in_str) {
            buf_putc(out, s[i]);
            if (st->str_quote == '"' && s[i] == '\\' && i + 1 < len) {
                buf_putc(out, s[i + 1]);
                i += 2;
                continue;
            }
            if (s[i] == st->str_quote) {
                st->in_str = false;
            }
            i += 1;
            continue;
        }

        if (s[i] == '\\' && i + 1 < len) {
            buf_putc(out, s[i]);
            buf_putc(out, s[i + 1]);
            i += 2;
            continue;
        }

        if (s[i] == '#' && (i == 0 || s[i - 1] == ' ' || s[i - 1] == '\t')) {
            *stripped_comment = true;
            break;
        }

        if (s[i] == '"' || s[i] == '\'') {
            st->in_str = true;
            st->str_quote = s[i];
            buf_putc(out, s[i]);
            i += 1;
            continue;
        }

        buf_putc(out, s[i]);
        i += 1;
    }
}

static void strip_sql_line(Buf *out, Lex_State *st,
                           const char *s, size_t len, bool *stripped_comment)
{
    size_t i = 0;
    *stripped_comment = false;

    while (i < len) {
        if (st->in_block) {
            *stripped_comment = true;
            if (i + 1 < len && s[i] == '*' && s[i + 1] == '/') {
                st->in_block = false;
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }

        if (st->in_str) {
            buf_putc(out, s[i]);
            if (s[i] == '\'') {
                if (i + 1 < len && s[i + 1] == '\'') {
                    buf_putc(out, s[i + 1]);
                    i += 2;
                    continue;
                }
                st->in_str = false;
            }
            i += 1;
            continue;
        }

        if (i + 1 < len && s[i] == '-' && s[i + 1] == '-') {
            *stripped_comment = true;
            break;
        }
        if (i + 1 < len && s[i] == '/' && s[i + 1] == '*') {
            *stripped_comment = true;
            st->in_block = true;
            i += 2;
            continue;
        }
        if (s[i] == '\'') {
            st->in_str = true;
            buf_putc(out, s[i]);
            i += 1;
            continue;
        }

        buf_putc(out, s[i]);
        i += 1;
    }
}

static void strip_html_line(Buf *out, Lex_State *st,
                            const char *s, size_t len, bool *stripped_comment)
{
    size_t i = 0;
    *stripped_comment = false;

    while (i < len) {
        if (st->in_block) {
            *stripped_comment = true;
            if (i + 2 < len && s[i] == '-' && s[i + 1] == '-' && s[i + 2] == '>') {
                st->in_block = false;
                i += 3;
                continue;
            }
            i += 1;
            continue;
        }

        if (i + 3 < len && memcmp(s + i, "<!--", 4) == 0) {
            *stripped_comment = true;
            st->in_block = true;
            i += 4;
            continue;
        }

        buf_putc(out, s[i]);
        i += 1;
    }
}

static size_t detect_indent_unit(const File_Entry *e)
{
    size_t two_only = 0;
    size_t four_mult = 0;

    for (size_t i = 0; i < e->line_count; i += 1) {
        const Line_Rec *rec = &e->lines[i];
        if (rec->omitted || rec->len == 0) {
            continue;
        }
        const char *s = e->norm_buf + rec->offset;
        if (s[0] != ' ') {
            continue;
        }
        size_t sp = 0;
        while (sp < rec->len && s[sp] == ' ') {
            sp += 1;
        }
        if (sp >= 2 && sp < rec->len) {
            if ((sp % 4) == 0) {
                four_mult += 1;
            } else if ((sp % 2) == 0) {
                two_only += 1;
            }
        }
    }

    if (two_only > 0 && two_only >= four_mult / 2) {
        return 2;
    }
    return 4;
}

static void apply_indent_tab_line(Buf *out, const char *s, size_t len, size_t unit)
{
    size_t sp = 0;
    while (sp < len && s[sp] == ' ') {
        sp += 1;
    }
    size_t tabs = sp / unit;
    size_t rem = sp % unit;
    for (size_t t = 0; t < tabs; t += 1) {
        buf_putc(out, '\t');
    }
    for (size_t r = 0; r < rem; r += 1) {
        buf_putc(out, ' ');
    }
    if (sp < len) {
        buf_append(out, s + sp, len - sp);
    }
}

static void collapse_internal_ws_line(Buf *out, Lex_State *st, Lang_Kind lang,
                                      const char *s, size_t len)
{
    bool allow_backtick = (lang == LANG_JS || lang == LANG_GO);
    bool allow_triple = (lang == LANG_PY);
    bool allow_c_comment = (lang == LANG_C || lang == LANG_JS ||
                            lang == LANG_GO || lang == LANG_RUST);
    size_t i = 0;

    /* Preserve leading indentation when not inside a multi-line string. */
    if (!st->in_str && !st->in_triple && !st->in_block) {
        while (i < len && (s[i] == ' ' || s[i] == '\t')) {
            buf_putc(out, s[i]);
            i += 1;
        }
    }

    while (i < len) {
        if (st->in_block) {
            if (lang == LANG_HTML) {
                if (i + 2 < len && s[i] == '-' && s[i + 1] == '-' && s[i + 2] == '>') {
                    buf_append(out, s + i, 3);
                    st->in_block = false;
                    i += 3;
                    continue;
                }
            } else if (i + 1 < len && s[i] == '*' && s[i + 1] == '/') {
                buf_append(out, s + i, 2);
                st->in_block = false;
                i += 2;
                continue;
            }
            buf_putc(out, s[i]);
            i += 1;
            continue;
        }

        if (st->in_triple) {
            if (i + 2 < len &&
                s[i] == st->triple_quote &&
                s[i + 1] == st->triple_quote &&
                s[i + 2] == st->triple_quote) {
                buf_append(out, s + i, 3);
                st->in_triple = false;
                i += 3;
                continue;
            }
            buf_putc(out, s[i]);
            if (s[i] == '\\' && i + 1 < len) {
                buf_putc(out, s[i + 1]);
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }

        if (st->in_str) {
            buf_putc(out, s[i]);
            if (lang == LANG_SQL && st->str_quote == '\'' && s[i] == '\'') {
                if (i + 1 < len && s[i + 1] == '\'') {
                    buf_putc(out, s[i + 1]);
                    i += 2;
                    continue;
                }
                st->in_str = false;
                i += 1;
                continue;
            }
            if (s[i] == '\\' && i + 1 < len &&
                (lang != LANG_SH || st->str_quote == '"') &&
                lang != LANG_SQL) {
                buf_putc(out, s[i + 1]);
                i += 2;
                continue;
            }
            if (s[i] == st->str_quote) {
                st->in_str = false;
            }
            i += 1;
            continue;
        }
        if (allow_c_comment && i + 1 < len && s[i] == '/' && s[i + 1] == '/') {
            buf_append(out, s + i, len - i);
            return;
        }
        if ((allow_c_comment || lang == LANG_SQL) &&
            i + 1 < len && s[i] == '/' && s[i + 1] == '*') {
            buf_append(out, s + i, 2);
            st->in_block = true;
            i += 2;
            continue;
        }
        if (lang == LANG_SQL && i + 1 < len && s[i] == '-' && s[i + 1] == '-') {
            buf_append(out, s + i, len - i);
            return;
        }
        if (lang == LANG_PY && s[i] == '#') {
            buf_append(out, s + i, len - i);
            return;
        }
        if (lang == LANG_SH && s[i] == '#' &&
            (i == 0 || s[i - 1] == ' ' || s[i - 1] == '\t')) {
            buf_append(out, s + i, len - i);
            return;
        }
        if (lang == LANG_HTML && i + 3 < len && memcmp(s + i, "<!--", 4) == 0) {
            buf_append(out, s + i, 4);
            st->in_block = true;
            i += 4;
            continue;
        }

        if (allow_triple && i + 2 < len && (s[i] == '"' || s[i] == '\'') &&
            s[i + 1] == s[i] && s[i + 2] == s[i]) {
            st->in_triple = true;
            st->triple_quote = s[i];
            buf_append(out, s + i, 3);
            i += 3;
            continue;
        }
        if (s[i] == '"' || (allow_backtick && s[i] == '`')) {
            st->in_str = true;
            st->str_quote = s[i];
            buf_putc(out, s[i]);
            i += 1;
            continue;
        }
        if (s[i] == '\'') {
            if (lang != LANG_RUST || is_rust_char_lit(s, i, len)) {
                st->in_str = true;
                st->str_quote = '\'';
            }
            buf_putc(out, s[i]);
            i += 1;
            continue;
        }

        if (s[i] == ' ') {
            buf_putc(out, ' ');
            while (i < len && s[i] == ' ') {
                i += 1;
            }
            continue;
        }

        buf_putc(out, s[i]);
        i += 1;
    }
}

static void strip_file(File_Entry *e, const Options *opts)
{
    if (e->kind != FK_TEXT || e->line_count == 0) {
        return;
    }

    size_t indent_unit = 4;
    if (opts->indent_mode == INDENT_TAB) {
        indent_unit = detect_indent_unit(e);
    }

    Buf new_buf = {0};
    Buf line_tmp = {0};
    Buf ws_tmp = {0};
    Lex_State st = {0};
    Lex_State ws_st = {0};
    bool prev_blank = false;

    for (size_t i = 0; i < e->line_count; i += 1) {
        Line_Rec *rec = &e->lines[i];
        const char *orig_s = e->norm_buf + rec->offset;
        size_t orig_len = rec->len;
        bool orig_blank = is_blank_slice(orig_s, orig_len);

        line_tmp.len = 0;
        if (line_tmp.data != NULL) {
            line_tmp.data[0] = '\0';
        }

        bool stripped_comment = false;
        if (opts->strip_comments) {
            switch (e->lang) {
            case LANG_C:
            case LANG_JS:
            case LANG_GO:
            case LANG_RUST:
                strip_c_like_line(&line_tmp, &st, e->lang, orig_s, orig_len, &stripped_comment);
                break;
            case LANG_PY:
                strip_py_line(&line_tmp, &st, rec->orig_line, orig_s, orig_len, &stripped_comment);
                break;
            case LANG_SH:
                strip_sh_line(&line_tmp, &st, rec->orig_line, orig_s, orig_len, &stripped_comment);
                break;
            case LANG_SQL:
                strip_sql_line(&line_tmp, &st, orig_s, orig_len, &stripped_comment);
                break;
            case LANG_HTML:
                strip_html_line(&line_tmp, &st, orig_s, orig_len, &stripped_comment);
                break;
            case LANG_UNKNOWN:
                buf_append(&line_tmp, orig_s, orig_len);
                break;
            }
        } else {
            buf_append(&line_tmp, orig_s, orig_len);
        }

        const char *cur_s = "";
        size_t cur_len = line_tmp.len;
        if (line_tmp.data != NULL) {
            cur_s = line_tmp.data;
        }

        if (opts->collapse_ws && cur_len > 0) {
            ws_tmp.len = 0;
            if (ws_tmp.data != NULL) {
                ws_tmp.data[0] = '\0';
            }
            collapse_internal_ws_line(&ws_tmp, &ws_st, e->lang, cur_s, cur_len);
            cur_s = ws_tmp.data;
            cur_len = ws_tmp.len;
        }

        if (opts->trim_right || stripped_comment) {
            cur_len = trim_right_len(cur_s, cur_len);
        }

        if (opts->strip_comments && stripped_comment && !orig_blank &&
            is_blank_slice(cur_s, cur_len)) {
            rec->omitted = true;
            rec->offset = new_buf.len;
            rec->len = 0;
            continue;
        }

        bool cur_blank = is_blank_slice(cur_s, cur_len);
        if (opts->squeeze_blank && cur_blank) {
            if (prev_blank) {
                rec->omitted = true;
                rec->offset = new_buf.len;
                rec->len = 0;
                continue;
            }
            prev_blank = true;
        } else {
            prev_blank = false;
        }

        size_t out_off = new_buf.len;
        if (opts->indent_mode == INDENT_TAB && cur_len > 0) {
            apply_indent_tab_line(&new_buf, cur_s, cur_len, indent_unit);
        } else if (cur_len > 0) {
            buf_append(&new_buf, cur_s, cur_len);
        }
        rec->offset = out_off;
        rec->len = new_buf.len - out_off;
        buf_putc(&new_buf, '\n');
    }

    free(ws_tmp.data);
    free(line_tmp.data);
    free(e->norm_buf);
    if (new_buf.data == NULL) {
        new_buf.data = xcalloc(1, 1);
    }
    e->norm_buf = new_buf.data;
    e->norm_len = new_buf.len;
}

void strip_apply_all(File_List *files, const Options *opts)
{
    bool any = opts->trim_right     ||
               opts->squeeze_blank  ||
               opts->collapse_ws    || 
               opts->strip_comments ||
               (opts->indent_mode == INDENT_TAB);
    if (!any) {
        return;
    }

    for (size_t i = 0; i < files->count; i += 1) {
        strip_file(&files->items[i], opts);
    }
}
