#include "cdecldoc.h"

#include <stdlib.h>
#include <string.h>

static int is_ws(char c)
{
    return (g_char_cls[(unsigned char)c] & CHAR_WS) != 0u;
}

static int is_ident_start(char c)
{
    return (g_char_cls[(unsigned char)c] & CHAR_IDENT_START) != 0u;
}

static int is_ident(char c)
{
    return (g_char_cls[(unsigned char)c] & CHAR_IDENT) != 0u;
}

static const char *skip_quoted(const char *p, const char *end)
{
    char quote = *p;
    p += 1;
    while (p < end) {
        if (*p == '\\' && p + 1 < end) {
            p += 2;
            continue;
        }
        if (*p == quote) {
            p += 1;
            break;
        }
        p += 1;
    }
    return p;
}

static const char *skip_line_comment(const char *p, const char *end, size_t *line)
{
    p += 2;
    while (p < end) {
        if (*p == '\n') {
            if (line != NULL) {
                *line += 1u;
            }
            p += 1;
            break;
        }
        p += 1;
    }
    return p;
}

static const char *skip_block_comment_nl(const char *p, const char *end,
                                         size_t *line, int *saw_nl)
{
    p += 2;
    while (p < end) {
        if (*p == '\n') {
            if (line != NULL) {
                *line += 1u;
            }
            if (saw_nl != NULL) {
                *saw_nl = 1;
            }
        }
        if (*p == '*' && p + 1 < end && p[1] == '/') {
            p += 2;
            break;
        }
        p += 1;
    }
    return p;
}

static const char *skip_block_comment(const char *p, const char *end, size_t *line)
{
    return skip_block_comment_nl(p, end, line, NULL);
}

static const char *skip_pp_directive(const char *p, const char *end, size_t *line)
{
    while (p < end) {
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            p = skip_block_comment(p, end, line);
            continue;
        }
        if (*p == '\\' && p + 1 < end) {
            if (p[1] == '\n') {
                if (line != NULL) {
                    *line += 1u;
                }
                p += 2;
                continue;
            }
            if (p[1] == '\r' && p + 2 < end && p[2] == '\n') {
                if (line != NULL) {
                    *line += 1u;
                }
                p += 3;
                continue;
            }
        }
        if (*p == '\n') {
            if (line != NULL) {
                *line += 1u;
            }
            p += 1;
            break;
        }
        p += 1;
    }
    return p;
}

static const char *skip_balanced(const char *p, const char *end, char open_ch, char close_ch)
{
    int depth = 0;

    while (p < end) {
        if (*p == '"' || *p == '\'') {
            p = skip_quoted(p, end);
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '/') {
            p = skip_line_comment(p, end, NULL);
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            p = skip_block_comment(p, end, NULL);
            continue;
        }
        if (*p == open_ch) {
            depth += 1;
        } else if (*p == close_ch) {
            depth -= 1;
            if (depth <= 0) {
                p += 1;
                break;
            }
        }
        p += 1;
    }
    return p;
}

static const char *skip_ws_and_comments(const char *p, const char *end)
{
    while (p < end) {
        if (is_ws(*p)) {
            p += 1;
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '/') {
            p = skip_line_comment(p, end, NULL);
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            p = skip_block_comment(p, end, NULL);
            continue;
        }
        break;
    }
    return p;
}

static int tok_eq(const char *tok, size_t len, const char *kw)
{
    size_t kwlen = strlen(kw);
    if (len != kwlen) {
        return 0;
    }
    return memcmp(tok, kw, len) == 0;
}

static int is_extern_c_header(const char *start, const char *brace_pos)
{
    const char *p = skip_ws_and_comments(start, brace_pos);
    const char *tok;
    size_t tlen;

    if (p >= brace_pos || !is_ident_start(*p)) {
        return 0;
    }
    tok = p;
    while (p < brace_pos && is_ident(*p)) {
        p += 1;
    }
    tlen = (size_t)(p - tok);
    if (!tok_eq(tok, tlen, "extern")) {
        return 0;
    }
    p = skip_ws_and_comments(p, brace_pos);
    if (p >= brace_pos || *p != '"') {
        return 0;
    }
    p = skip_quoted(p, brace_pos);
    p = skip_ws_and_comments(p, brace_pos);
    if (p == brace_pos) {
        return 1;
    }
    return 0;
}

static int is_attr_keyword(const char *tok, size_t len)
{
    if (tok_eq(tok, len, "__attribute__") ||
        tok_eq(tok, len, "__attribute") ||
        tok_eq(tok, len, "__declspec") ||
        tok_eq(tok, len, "__asm__") ||
        tok_eq(tok, len, "__asm") ||
        tok_eq(tok, len, "asm") ||
        tok_eq(tok, len, "_Alignas") ||
        tok_eq(tok, len, "alignas") ||
        tok_eq(tok, len, "__nonnull__")) {
        return 1;
    }
    return 0;
}

static int is_always_strip_keyword(const char *tok, size_t len)
{
    if (tok_eq(tok, len, "inline") ||
        tok_eq(tok, len, "__inline") ||
        tok_eq(tok, len, "__inline__") ||
        tok_eq(tok, len, "__forceinline") ||
        tok_eq(tok, len, "__extension__") ||
        tok_eq(tok, len, "__THROW") ||
        tok_eq(tok, len, "__wur") ||
        tok_eq(tok, len, "__unused") ||
        tok_eq(tok, len, "__noreturn") ||
        tok_eq(tok, len, "__must_check") ||
        tok_eq(tok, len, "__init") ||
        tok_eq(tok, len, "__exit") ||
        tok_eq(tok, len, "__user") ||
        tok_eq(tok, len, "__kernel") ||
        tok_eq(tok, len, "__iomem") ||
        tok_eq(tok, len, "__cdecl") ||
        tok_eq(tok, len, "__stdcall") ||
        tok_eq(tok, len, "__fastcall") ||
        tok_eq(tok, len, "__thiscall") ||
        tok_eq(tok, len, "__vectorcall") ||
        tok_eq(tok, len, "__attribute_malloc__") ||
        tok_eq(tok, len, "WINAPI") ||
        tok_eq(tok, len, "APIENTRY") ||
        tok_eq(tok, len, "CALLBACK")) {
        return 1;
    }
    return 0;
}

static int is_c_type_or_qual_keyword(const char *tok, size_t len)
{
    if (tok_eq(tok, len, "void") || tok_eq(tok, len, "char") ||
        tok_eq(tok, len, "short") || tok_eq(tok, len, "int") ||
        tok_eq(tok, len, "long") || tok_eq(tok, len, "float") ||
        tok_eq(tok, len, "double") || tok_eq(tok, len, "signed") ||
        tok_eq(tok, len, "unsigned") || tok_eq(tok, len, "_Bool") ||
        tok_eq(tok, len, "bool") || tok_eq(tok, len, "_Complex") ||
        tok_eq(tok, len, "const") || tok_eq(tok, len, "volatile") ||
        tok_eq(tok, len, "restrict") || tok_eq(tok, len, "struct") ||
        tok_eq(tok, len, "union") || tok_eq(tok, len, "enum") ||
        tok_eq(tok, len, "static") || tok_eq(tok, len, "extern") ||
        tok_eq(tok, len, "register") || tok_eq(tok, len, "auto") ||
        tok_eq(tok, len, "typedef") || tok_eq(tok, len, "_Atomic") ||
        tok_eq(tok, len, "_Noreturn") || tok_eq(tok, len, "_Thread_local")) {
        return 1;
    }
    return 0;
}

static int is_uppercase_macro_token(const char *tok, size_t len);

static int is_func_signature_before_brace(const char *start, const char *brace_pos)
{
    const char *p = start;
    int saw_func_parens = 0;
    int prev_was_tag_kw = 0;

    while (p < brace_pos) {
        if (is_ws(*p)) {
            p += 1;
            continue;
        }
        if (*p == '"' || *p == '\'') {
            p = skip_quoted(p, brace_pos);
            saw_func_parens = 0;
            prev_was_tag_kw = 0;
            continue;
        }
        if (*p == '/' && p + 1 < brace_pos && p[1] == '/') {
            p = skip_line_comment(p, brace_pos, NULL);
            continue;
        }
        if (*p == '/' && p + 1 < brace_pos && p[1] == '*') {
            p = skip_block_comment(p, brace_pos, NULL);
            continue;
        }
        if (*p == '[' && p + 1 < brace_pos && p[1] == '[') {
            p = skip_balanced(p, brace_pos, '[', ']');
            continue;
        }
        if (is_ident_start(*p)) {
            const char *tok = p;
            size_t tlen;
            while (p < brace_pos && is_ident(*p)) {
                p += 1;
            }
            tlen = (size_t)(p - tok);
            if (is_attr_keyword(tok, tlen)) {
                const char *after = skip_ws_and_comments(p, brace_pos);
                if (after < brace_pos && *after == '(') {
                    p = skip_balanced(after, brace_pos, '(', ')');
                }
                continue;
            }
            if (is_always_strip_keyword(tok, tlen) ||
                (tlen >= 2u && tok[0] == '_' && tok[1] == '_')) {
                continue;
            }
            if (tok_eq(tok, tlen, "struct") || tok_eq(tok, tlen, "union") ||
                tok_eq(tok, tlen, "enum")) {
                saw_func_parens = 0;
                prev_was_tag_kw = 1;
                continue;
            }
            if (prev_was_tag_kw && is_uppercase_macro_token(tok, tlen)) {
                const char *after = skip_ws_and_comments(p, brace_pos);
                if (after < brace_pos && *after == '(') {
                    p = skip_balanced(after, brace_pos, '(', ')');
                    continue;
                }
            }
            if (saw_func_parens && is_uppercase_macro_token(tok, tlen)) {
                const char *after = skip_ws_and_comments(p, brace_pos);
                if (after == brace_pos) {
                    prev_was_tag_kw = 0;
                    continue;
                }
                if (after < brace_pos && *after == '(') {
                    const char *q = skip_balanced(after, brace_pos, '(', ')');
                    if (skip_ws_and_comments(q, brace_pos) == brace_pos) {
                        p = q;
                        prev_was_tag_kw = 0;
                        continue;
                    }
                }
            }
            saw_func_parens = 0;
            prev_was_tag_kw = 0;
            continue;
        }
        if (*p == '(') {
            p = skip_balanced(p, brace_pos, '(', ')');
            saw_func_parens = 1;
            prev_was_tag_kw = 0;
            continue;
        }
        saw_func_parens = 0;
        prev_was_tag_kw = 0;
        p += 1;
    }
    return saw_func_parens;
}

static int is_uppercase_macro_token(const char *tok, size_t len)
{
    size_t i;
    int has_upper = 0;

    if (len == 0u) {
        return 0;
    }
    for (i = 0u; i < len; i++) {
        uint8_t cls = g_char_cls[(unsigned char)tok[i]];
        if ((cls & CHAR_ALPHA_LOWER) != 0u) {
            return 0;
        }
        if ((cls & CHAR_ALPHA_UPPER) != 0u) {
            has_upper = 1;
        }
    }
    if (tok_eq(tok, len, "FILE") || tok_eq(tok, len, "DIR")) {
        return 0;
    }
    return has_upper;
}

static const char *map_classic_stdint(const char *tok, size_t len)
{
    if (tok_eq(tok, len, "size_t") || tok_eq(tok, len, "uint64_t") ||
        tok_eq(tok, len, "uintptr_t") || tok_eq(tok, len, "uintmax_t")) {
        return "unsigned long";
    }
    if (tok_eq(tok, len, "ssize_t") || tok_eq(tok, len, "int64_t") ||
        tok_eq(tok, len, "intptr_t") || tok_eq(tok, len, "ptrdiff_t") ||
        tok_eq(tok, len, "intmax_t")) {
        return "long";
    }
    if (tok_eq(tok, len, "uint32_t") || tok_eq(tok, len, "uint_fast32_t") ||
        tok_eq(tok, len, "uint_least32_t")) {
        return "unsigned int";
    }
    if (tok_eq(tok, len, "int32_t") || tok_eq(tok, len, "int_fast32_t") ||
        tok_eq(tok, len, "int_least32_t") || tok_eq(tok, len, "bool") ||
        tok_eq(tok, len, "_Bool")) {
        return "int";
    }
    if (tok_eq(tok, len, "uint16_t") || tok_eq(tok, len, "uint_least16_t")) {
        return "unsigned short";
    }
    if (tok_eq(tok, len, "int16_t") || tok_eq(tok, len, "int_least16_t")) {
        return "short";
    }
    if (tok_eq(tok, len, "uint8_t") || tok_eq(tok, len, "uint_least8_t")) {
        return "unsigned char";
    }
    if (tok_eq(tok, len, "int8_t") || tok_eq(tok, len, "int_least8_t")) {
        return "signed char";
    }
    return NULL;
}

static int append_tok_spaced(Buf *out, const char *tok, size_t len)
{
    if (len == 0u) {
        return 0;
    }
    if (out->len > 0u) {
        char last = out->data[out->len - 1u];
        int last_ident = is_ident(last);
        int cur_ident = is_ident(tok[0]);
        if ((last_ident && cur_ident) ||
            (last == '*' && cur_ident) ||
            (last == ',' && cur_ident) ||
            (last == ',' && tok[0] == '*')) {
            if (buf_push_char(out, ' ') != 0) {
                return -1;
            }
        }
    }
    return buf_append(out, tok, len);
}

static int strip_qualifiers_pass(const char *src, size_t len,
                                 const CdeclCaps *caps,
                                 int strip_leading_macros,
                                 int strip_typedef_kw,
                                 size_t *anon_counter,
                                 Buf *out)
{
    const char *p = src;
    const char *end = src + len;
    int saw_non_macro_token = 0;
    int prev_was_extern = 0;
    int prev_was_tag_kw = 0;
    int paren_depth = 0;
    int atomic_unwrap_depth = 0;

    buf_clear(out);

    if (buf_reserve(out, 1u) != 0) {
        return -1;
    }
    out->data[0] = '\0';

    while (p < end) {
        if (is_ws(*p)) {
            p += 1;
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '/') {
            p = skip_line_comment(p, end, NULL);
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            p = skip_block_comment(p, end, NULL);
            continue;
        }
        if (*p == '#') {
            p = skip_pp_directive(p, end, NULL);
            continue;
        }
        if (*p == '[' && p + 1 < end && p[1] == '[') {
            p = skip_balanced(p, end, '[', ']');
            continue;
        }
        if (*p == '=') {
            /* Strip initializer up to ';' or end */
            while (p < end) {
                if (*p == '/' && p + 1 < end && p[1] == '/') {
                    p = skip_line_comment(p, end, NULL);
                    continue;
                }
                if (*p == '/' && p + 1 < end && p[1] == '*') {
                    p = skip_block_comment(p, end, NULL);
                    continue;
                }
                if (*p == '"' || *p == '\'') {
                    p = skip_quoted(p, end);
                    continue;
                }
                if (*p == '(') {
                    p = skip_balanced(p, end, '(', ')');
                    continue;
                }
                if (*p == '{') {
                    p = skip_balanced(p, end, '{', '}');
                    continue;
                }
                if (*p == '[') {
                    p = skip_balanced(p, end, '[', ']');
                    continue;
                }
                if (*p == ';' || *p == ',') {
                    break;
                }
                p += 1;
            }
            continue;
        }
        if (*p == '{') {
            /* Collapse struct/union/enum field bodies for cdecl */
            const char *after = skip_balanced(p, end, '{', '}');
            if (prev_was_tag_kw && anon_counter != NULL) {
                Buf anon;
                buf_init(&anon);
                if (buf_append_str(&anon, "_anon_") != 0 ||
                    buf_append_size_t(&anon, *anon_counter) != 0) {
                    buf_free(&anon);
                    return -1;
                }
                *anon_counter += 1u;
                if (append_tok_spaced(out, anon.data, anon.len) != 0) {
                    buf_free(&anon);
                    return -1;
                }
                buf_free(&anon);
            }
            prev_was_tag_kw = 0;
            p = after;
            continue;
        }
        if (prev_was_extern && *p == '"') {
            p = skip_quoted(p, end);
            prev_was_extern = 0;
            continue;
        }
        prev_was_extern = 0;

        if (*p == '"' || *p == '\'') {
            const char *q = skip_quoted(p, end);
            if (buf_append(out, p, (size_t)(q - p)) != 0) {
                return -1;
            }
            p = q;
            prev_was_tag_kw = 0;
            saw_non_macro_token = 1;
            continue;
        }

        if (is_ident_start(*p)) {
            const char *tok = p;
            size_t tlen;
            const char *mapped = NULL;

            while (p < end && is_ident(*p)) {
                p += 1;
            }
            tlen = (size_t)(p - tok);

            if (is_attr_keyword(tok, tlen)) {
                const char *after = skip_ws_and_comments(p, end);
                if (after < end && *after == '(') {
                    p = skip_balanced(after, end, '(', ')');
                }
                continue;
            }
            if (is_always_strip_keyword(tok, tlen)) {
                continue;
            }
            if (strip_typedef_kw && tok_eq(tok, tlen, "typedef")) {
                continue;
            }
            if (tok_eq(tok, tlen, "__const") || tok_eq(tok, tlen, "__const__")) {
                tok = "const";
                tlen = 5u;
            } else if (tok_eq(tok, tlen, "__volatile") || tok_eq(tok, tlen, "__volatile__")) {
                tok = "volatile";
                tlen = 8u;
            } else if (tok_eq(tok, tlen, "__signed") || tok_eq(tok, tlen, "__signed__")) {
                tok = "signed";
                tlen = 6u;
            } else if (tok_eq(tok, tlen, "__restrict") || tok_eq(tok, tlen, "__restrict__")) {
                tok = "restrict";
                tlen = 8u;
            }

            if (tok_eq(tok, tlen, "restrict") && !caps->has_restrict) {
                continue;
            }
            if (tok_eq(tok, tlen, "_Atomic") && !caps->has_atomic) {
                const char *after = skip_ws_and_comments(p, end);
                if (after < end && *after == '(' && atomic_unwrap_depth == 0) {
                    paren_depth += 1;
                    atomic_unwrap_depth = paren_depth;
                    p = after + 1;
                }
                continue;
            }
            if ((tok_eq(tok, tlen, "_Noreturn") || tok_eq(tok, tlen, "_Thread_local")) &&
                !caps->has_atomic) {
                continue;
            }
            if ((tok_eq(tok, tlen, "noreturn") || tok_eq(tok, tlen, "thread_local") ||
                 tok_eq(tok, tlen, "constexpr")) && !caps->has_atomic) {
                const char *after = skip_ws_and_comments(p, end);
                if (after < end && *after != ';' && *after != ',' && *after != ')' &&
                    *after != '[' && *after != '=' && *after != '(') {
                    continue;
                }
            }

            if (strip_leading_macros && !saw_non_macro_token) {
                if (!is_c_type_or_qual_keyword(tok, tlen)) {
                    if (is_uppercase_macro_token(tok, tlen) ||
                        (tlen >= 2u && tok[0] == '_' && tok[1] == '_')) {
                        const char *after = skip_ws_and_comments(p, end);
                        const char *next_tok = after;
                        if (after < end && *after == '(') {
                            next_tok = skip_ws_and_comments(
                                skip_balanced(after, end, '(', ')'), end);
                        }
                        if (next_tok < end && *next_tok != '*' && *next_tok != ';' &&
                            *next_tok != ',' && *next_tok != '[' && *next_tok != ')' &&
                            *next_tok != '=' && *next_tok != '(') {
                            p = next_tok;
                            continue;
                        }
                    }
                }
            }

            if (!caps->has_stdint) {
                mapped = map_classic_stdint(tok, tlen);
                if (mapped != NULL) {
                    tok = mapped;
                    tlen = strlen(mapped);
                }
            }

            if (tok_eq(tok, tlen, "extern")) {
                prev_was_extern = 1;
            }
            if (tok_eq(tok, tlen, "struct") || tok_eq(tok, tlen, "union") ||
                tok_eq(tok, tlen, "enum")) {
                prev_was_tag_kw = 1;
            } else {
                prev_was_tag_kw = 0;
            }
            saw_non_macro_token = 1;

            if (append_tok_spaced(out, tok, tlen) != 0) {
                return -1;
            }
            continue;
        }

        prev_was_tag_kw = 0;
        saw_non_macro_token = 1;

        if (*p == '(') {
            paren_depth += 1;
        } else if (*p == ')') {
            if (atomic_unwrap_depth > 0 && paren_depth == atomic_unwrap_depth) {
                atomic_unwrap_depth = 0;
                paren_depth -= 1;
                p += 1;
                continue;
            }
            if (paren_depth > 0) {
                paren_depth -= 1;
            }
        }

        if (*p == '*' && out->len > 0u &&
            is_ident(out->data[out->len - 1u])) {
            if (buf_push_char(out, ' ') != 0) {
                return -1;
            }
        }
        if (buf_push_char(out, *p) != 0) {
            return -1;
        }
        p += 1;
    }

    if (out->len > 0u && out->data[out->len - 1u] != ';') {
        if (buf_push_char(out, ';') != 0) {
            return -1;
        }
    }
    return 0;
}

static int is_c_qual_or_storage(const char *tok, size_t len)
{
    if (tok_eq(tok, len, "const") || tok_eq(tok, len, "volatile") ||
        tok_eq(tok, len, "restrict") || tok_eq(tok, len, "_Atomic") ||
        tok_eq(tok, len, "register") || tok_eq(tok, len, "auto")) {
        return 1;
    }
    return 0;
}
static int strip_param_names_in_list(const char *in, size_t len, Buf *out);

static int strip_single_param(const char *s, size_t len, Buf *out)
{
    typedef struct {
        const char *ptr;
        size_t len;
        int is_ident;
    } Tok;
    Tok toks[64];
    size_t ntoks = 0u;
    const char *p = s;
    const char *end = s + len;
    int drop_idx = -1;
    size_t i;

    while (p < end) {
        if (is_ws(*p)) {
            p += 1;
            continue;
        }
        if (ntoks >= 64u) {
            return buf_append(out, s, len);
        }
        if (is_ident_start(*p)) {
            const char *t = p;
            while (p < end && is_ident(*p)) {
                p += 1;
            }
            toks[ntoks].ptr = t;
            toks[ntoks].len = (size_t)(p - t);
            toks[ntoks].is_ident = 1;
            ntoks += 1u;
            continue;
        }
        if (*p == '(') {
            const char *q = skip_balanced(p, end, '(', ')');
            toks[ntoks].ptr = p;
            toks[ntoks].len = (size_t)(q - p);
            toks[ntoks].is_ident = 0;
            ntoks += 1u;
            p = q;
            continue;
        }
        if (*p == '[') {
            const char *q = skip_balanced(p, end, '[', ']');
            toks[ntoks].ptr = p;
            toks[ntoks].len = (size_t)(q - p);
            toks[ntoks].is_ident = 0;
            ntoks += 1u;
            p = q;
            continue;
        }
        if (p + 2 < end && p[0] == '.' && p[1] == '.' && p[2] == '.') {
            return buf_append_str(out, "...");
        }
        toks[ntoks].ptr = p;
        toks[ntoks].len = 1u;
        toks[ntoks].is_ident = 0;
        ntoks += 1u;
        p += 1;
    }

    if (ntoks == 0u) {
        return 0;
    }

    /* Check for function pointer parameter (*name)(...) */
    for (i = 0u; i + 1u < ntoks; i++) {
        if (toks[i].ptr[0] == '(' && toks[i + 1u].ptr[0] == '(') {
            Buf inner;
            size_t j;
            buf_init(&inner);
            for (j = 0u; j < ntoks; j++) {
                if (j == i) {
                    const char *ip = toks[j].ptr + 1;
                    const char *iend = toks[j].ptr + toks[j].len - 1;
                    if (buf_push_char(&inner, '(') != 0) {
                        buf_free(&inner);
                        return -1;
                    }
                    while (ip < iend) {
                        if (*ip == '*') {
                            if (buf_push_char(&inner, '*') != 0) {
                                buf_free(&inner);
                                return -1;
                            }
                            ip += 1;
                        } else if (is_ident_start(*ip)) {
                            while (ip < iend && is_ident(*ip)) {
                                ip += 1;
                            }
                        } else {
                            if (buf_push_char(&inner, *ip) != 0) {
                                buf_free(&inner);
                                return -1;
                            }
                            ip += 1;
                        }
                    }
                    if (buf_push_char(&inner, ')') != 0) {
                        buf_free(&inner);
                        return -1;
                    }
                } else if (j == i + 1u && toks[j].len >= 2u) {
                    Buf sub;
                    buf_init(&sub);
                    if (strip_param_names_in_list(toks[j].ptr, toks[j].len, &sub) != 0 ||
                        buf_append(&inner, sub.data, sub.len) != 0) {
                        buf_free(&sub);
                        buf_free(&inner);
                        return -1;
                    }
                    buf_free(&sub);
                } else {
                    if (append_tok_spaced(&inner, toks[j].ptr, toks[j].len) != 0) {
                        buf_free(&inner);
                        return -1;
                    }
                }
            }
            if (buf_append(out, inner.data, inner.len) != 0) {
                buf_free(&inner);
                return -1;
            }
            buf_free(&inner);
            return 0;
        }
    }

    /* Standard parameter: drop trailing identifier before optional [..] if type precedes it */
    i = ntoks;
    while (i > 0u && toks[i - 1u].ptr[0] == '[') {
        i -= 1u;
    }
    if (i > 1u && toks[i - 1u].is_ident) {
        const char *cand  = toks[i - 1u].ptr;
        size_t clen       = toks[i - 1u].len;
        const char *prev  = toks[i - 2u].ptr;
        size_t plen       = toks[i - 2u].len;
        int has_base_type = 0;
        size_t j;

        for (j = 0u; j < i - 1u; j++) {
            if (toks[j].ptr[0] == '*') {
                has_base_type = 1;
                break;
            }
            if (toks[j].is_ident && !is_c_qual_or_storage(toks[j].ptr, toks[j].len)) {
                has_base_type = 1;
                break;
            }
        }

        if (has_base_type &&
            !is_c_type_or_qual_keyword(cand, clen) &&
            !tok_eq(prev, plen, "struct") &&
            !tok_eq(prev, plen, "union") &&
            !tok_eq(prev, plen, "enum")) {
            drop_idx = (int)(i - 1u);
        }
    }

    for (i = 0u; i < ntoks; i++) {
        if ((int)i == drop_idx) {
            continue;
        }
        if (append_tok_spaced(out, toks[i].ptr, toks[i].len) != 0) {
            return -1;
        }
    }
    return 0;
}

static int strip_param_names_in_list(const char *in, size_t len, Buf *out)
{
    const char *p;
    const char *end;
    const char *seg_start;
    int depth = 0;
    int first = 1;

    if (len < 2u || in[0] != '(') {
        return buf_append(out, in, len);
    }
    if (buf_push_char(out, '(') != 0) {
        return -1;
    }
    p = in + 1;
    end = in + len - 1;
    seg_start = p;

    while (p <= end) {
        if (p == end || (*p == ',' && depth == 0)) {
            const char *trim_s = skip_ws_and_comments(seg_start, p);
            if (!first) {
                if (buf_append_str(out, ", ") != 0) {
                    return -1;
                }
            }
            first = 0;
            if (trim_s < p) {
                if (strip_single_param(trim_s, (size_t)(p - trim_s), out) != 0) {
                    return -1;
                }
            }
            seg_start = p + 1;
            p += 1;
            continue;
        }
        if (*p == '(') {
            depth += 1;
        } else if (*p == ')' && depth > 0) {
            depth -= 1;
        }
        p += 1;
    }
    return buf_push_char(out, ')');
}

static int strip_all_param_names(const char *decl, size_t len, Buf *out)
{
    const char *p = decl;
    const char *end = decl + len;

    buf_clear(out);
    while (p < end) {
        if (*p == '(') {
            const char *q = skip_balanced(p, end, '(', ')');
            /* Skip declarator inner paren like (*name) when followed by ( */
            const char *after = skip_ws_and_comments(q, end);
            if (after < end && *after == '(') {
                Buf inner;
                buf_init(&inner);
                if (strip_all_param_names(p + 1, (size_t)((q - 1) - (p + 1)), &inner) != 0 ||
                    buf_push_char(out, '(') != 0 ||
                    buf_append(out, inner.data, inner.len) != 0 ||
                    buf_push_char(out, ')') != 0) {
                    buf_free(&inner);
                    return -1;
                }
                buf_free(&inner);
                p = q;
                continue;
            }
            if (strip_param_names_in_list(p, (size_t)(q - p), out) != 0) {
                return -1;
            }
            p = q;
            continue;
        }
        if (buf_push_char(out, *p) != 0) {
            return -1;
        }
        p += 1;
    }
    return 0;
}

static int find_decl_name_span_rec(const char *sig, size_t len, int depth,
                                   int inside_ptr_paren,
                                   const char **out_ptr, size_t *out_len)
{
    const char *p = sig;
    const char *end = sig + len;
    const char *last_ident = NULL;
    size_t last_len = 0u;
    int saw_decl_spec = inside_ptr_paren;
    int prev_was_tag_kw = 0;
    int last_was_tag_attr = 0;

    if (depth > 32) {
        return 0;
    }

    while (p < end) {
        if (is_ws(*p)) {
            p += 1;
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '/') {
            p = skip_line_comment(p, end, NULL);
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            p = skip_block_comment(p, end, NULL);
            continue;
        }
        if (*p == '"' || *p == '\'') {
            p = skip_quoted(p, end);
            prev_was_tag_kw = 0;
            continue;
        }
        if (*p == '=') {
            break;
        }
        if (*p == '{') {
            p = skip_balanced(p, end, '{', '}');
            saw_decl_spec = 1;
            prev_was_tag_kw = 0;
            continue;
        }
        if (*p == '[') {
            p = skip_balanced(p, end, '[', ']');
            prev_was_tag_kw = 0;
            continue;
        }
        if (*p == '(') {
            const char *q = skip_balanced(p, end, '(', ')');
            const char *inner = skip_ws_and_comments(p + 1, q - 1);
            const char *after = skip_ws_and_comments(q, end);
            int after_is_type_or_ptr = 0;

            if (after < end && *after == '*') {
                after_is_type_or_ptr = 1;
            } else if (after < end && is_ident_start(*after)) {
                const char *ae = after;
                while (ae < end && is_ident(*ae)) {
                    ae += 1;
                }
                if (is_c_type_or_qual_keyword(after, (size_t)(ae - after))) {
                    after_is_type_or_ptr = 1;
                }
            }

            if (inner < q - 1) {
                int inner_is_ptr = 0;
                const char *ip = inner;
                while (ip < q - 1) {
                    ip = skip_ws_and_comments(ip, q - 1);
                    if (ip >= q - 1) {
                        break;
                    }
                    if (*ip == '*' || *ip == '(') {
                        inner_is_ptr = 1;
                        break;
                    }
                    if (is_ident_start(*ip)) {
                        const char *itok = ip;
                        size_t ilen;
                        while (ip < q - 1 && is_ident(*ip)) {
                            ip += 1;
                        }
                        ilen = (size_t)(ip - itok);
                        if (is_always_strip_keyword(itok, ilen) ||
                            is_attr_keyword(itok, ilen)) {
                            const char *ia = skip_ws_and_comments(ip, q - 1);
                            if (is_attr_keyword(itok, ilen) &&
                                ia < q - 1 && *ia == '(') {
                                ip = skip_balanced(ia, q - 1, '(', ')');
                            }
                            continue;
                        }
                        break;
                    }
                    break;
                }
                if (inner_is_ptr) {
                    if (find_decl_name_span_rec(p + 1, (size_t)((q - 1) - (p + 1)),
                                                depth + 1, 1, out_ptr, out_len)) {
                        return 1;
                    }
                }
            }

            if (last_ident != NULL && after < end && *after != '(' &&
                ((last_was_tag_attr && is_uppercase_macro_token(last_ident, last_len)) ||
                 (!saw_decl_spec && (is_ident_start(*after) || *after == '*')) ||
                 (after_is_type_or_ptr && is_uppercase_macro_token(last_ident, last_len)))) {
                last_ident = NULL;
                last_len = 0u;
                last_was_tag_attr = 0;
                prev_was_tag_kw = 0;
                p = q;
                continue;
            }

            if (after < end && *after == '(' && (saw_decl_spec || last_ident == NULL)) {
                if (find_decl_name_span_rec(p + 1, (size_t)((q - 1) - (p + 1)),
                                            depth + 1, 1, out_ptr, out_len)) {
                    return 1;
                }
            }

            if (last_ident != NULL) {
                *out_ptr = last_ident;
                *out_len = last_len;
                return 1;
            }
            prev_was_tag_kw = 0;
            p = q;
            continue;
        }
        if (is_ident_start(*p)) {
            const char *t = p;
            size_t tlen;
            while (p < end && is_ident(*p)) {
                p += 1;
            }
            tlen = (size_t)(p - t);
            if (is_attr_keyword(t, tlen)) {
                const char *after = skip_ws_and_comments(p, end);
                if (after < end && *after == '(') {
                    p = skip_balanced(after, end, '(', ')');
                }
                continue;
            }
            if (is_always_strip_keyword(t, tlen)) {
                continue;
            }
            if (is_c_type_or_qual_keyword(t, tlen)) {
                saw_decl_spec = 1;
                if (tok_eq(t, tlen, "struct") || tok_eq(t, tlen, "union") ||
                    tok_eq(t, tlen, "enum")) {
                    prev_was_tag_kw = 1;
                } else {
                    prev_was_tag_kw = 0;
                }
                continue;
            }
            if (last_ident != NULL) {
                saw_decl_spec = 1;
            }
            last_ident = t;
            last_len = tlen;
            last_was_tag_attr = prev_was_tag_kw;
            prev_was_tag_kw = 0;
            continue;
        }
        if (*p == '*') {
            saw_decl_spec = 1;
        }
        prev_was_tag_kw = 0;
        p += 1;
    }

    if (last_ident != NULL) {
        *out_ptr = last_ident;
        *out_len = last_len;
        return 1;
    }
    return 0;
}

static int find_decl_name_span(const char *sig, size_t len,
                               const char **out_ptr, size_t *out_len)
{
    return find_decl_name_span_rec(sig, len, 0, 0, out_ptr, out_len);
}

static char *extract_symbol_name(const char *sig, size_t len)
{
    const char *ptr = NULL;
    size_t nlen = 0u;

    if (find_decl_name_span(sig, len, &ptr, &nlen) && nlen > 0u) {
        return xstrndup(ptr, nlen);
    }
    return xstrndup("<anonymous>", 11u);
}

static int starts_with_word(const char *s, size_t len, const char *word)
{
    const char *p = skip_ws_and_comments(s, s + len);
    const char *end = s + len;
    const char *tok;
    size_t tlen;

    if (p >= end || !is_ident_start(*p)) {
        return 0;
    }
    tok = p;
    while (p < end && is_ident(*p)) {
        p += 1;
    }
    tlen = (size_t)(p - tok);
    return tok_eq(tok, tlen, word);
}

static size_t count_brace_members(const char *s, size_t len)
{
    const char *p = s;
    const char *end = s + len;
    size_t count = 0u;
    int depth = 0;
    int saw_token = 0;

    while (p < end && *p != '{') {
        p += 1;
    }
    if (p >= end) {
        return 0u;
    }
    p += 1;
    depth = 1;
    while (p < end && depth > 0) {
        if (*p == '"' || *p == '\'') {
            p = skip_quoted(p, end);
            saw_token = 1;
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '/') {
            p = skip_line_comment(p, end, NULL);
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            p = skip_block_comment(p, end, NULL);
            continue;
        }
        if (*p == '{') {
            depth += 1;
        } else if (*p == '}') {
            depth -= 1;
            if (depth == 0 && saw_token) {
                count += 1u;
                break;
            }
        } else if (depth == 1 && (*p == ';' || *p == ',')) {
            if (saw_token) {
                count += 1u;
                saw_token = 0;
            }
        } else if (!is_ws(*p)) {
            saw_token = 1;
        }
        p += 1;
    }
    return count;
}

static int is_standalone_tag_def(const char *s, size_t len)
{
    const char *p = skip_ws_and_comments(s, s + len);
    const char *end = s + len;
    const char *tok;
    size_t tlen;

    if (p >= end || !is_ident_start(*p)) {
        return 0;
    }
    tok = p;
    while (p < end && is_ident(*p)) {
        p += 1;
    }
    tlen = (size_t)(p - tok);
    if (!tok_eq(tok, tlen, "struct") && !tok_eq(tok, tlen, "union") &&
        !tok_eq(tok, tlen, "enum")) {
        return 0;
    }
    while (p < end) {
        p = skip_ws_and_comments(p, end);
        if (p >= end) {
            return 0;
        }
        if (*p == '{') {
            p = skip_balanced(p, end, '{', '}');
            while (p < end) {
                p = skip_ws_and_comments(p, end);
                if (p >= end) {
                    return 0;
                }
                if (*p == ';') {
                    return 1;
                }
                if (*p == '[' && p + 1 < end && p[1] == '[') {
                    p = skip_balanced(p, end, '[', ']');
                    continue;
                }
                if (is_ident_start(*p)) {
                    const char *t = p;
                    size_t tl;
                    while (p < end && is_ident(*p)) {
                        p += 1;
                    }
                    tl = (size_t)(p - t);
                    if (is_attr_keyword(t, tl)) {
                        const char *after = skip_ws_and_comments(p, end);
                        if (after < end && *after == '(') {
                            p = skip_balanced(after, end, '(', ')');
                        }
                        continue;
                    }
                    if (is_always_strip_keyword(t, tl) ||
                        (tl >= 2u && t[0] == '_' && t[1] == '_')) {
                        continue;
                    }
                    if (is_uppercase_macro_token(t, tl)) {
                        const char *after = skip_ws_and_comments(p, end);
                        if (after < end && *after == '(') {
                            p = skip_balanced(after, end, '(', ')');
                            continue;
                        }
                    }
                }
                return 0;
            }
            return 0;
        }
        if (*p == '[' && p + 1 < end && p[1] == '[') {
            p = skip_balanced(p, end, '[', ']');
            continue;
        }
        if (is_ident_start(*p)) {
            const char *t = p;
            size_t tl;
            while (p < end && is_ident(*p)) {
                p += 1;
            }
            tl = (size_t)(p - t);
            if (is_attr_keyword(t, tl)) {
                const char *after = skip_ws_and_comments(p, end);
                if (after < end && *after == '(') {
                    p = skip_balanced(after, end, '(', ')');
                }
                continue;
            }
            if (is_always_strip_keyword(t, tl)) {
                continue;
            }
            if (is_uppercase_macro_token(t, tl) ||
                (tl >= 2u && t[0] == '_' && t[1] == '_')) {
                const char *after = skip_ws_and_comments(p, end);
                if (after < end && *after == '(') {
                    p = skip_balanced(after, end, '(', ')');
                }
                continue;
            }
            continue;
        }
        if (*p == '(' || *p == ';') {
            return 0;
        }
        p += 1;
    }
    return 0;
}

static char *build_fallback_explanation(const char *name, const char *cleaned,
                                        const char *raw, size_t raw_len,
                                        CItemKind kind)
{
    Buf b;
    buf_init(&b);

    if (kind == ITEM_TAG_DEF) {
        size_t n = count_brace_members(raw, raw_len);
        const char *tag_type = "structure";
        if (starts_with_word(raw, raw_len, "union")) {
            tag_type = "union";
        } else if (starts_with_word(raw, raw_len, "enum")) {
            tag_type = "enumeration";
        }
        if (buf_append_str(&b, "define ") != 0 ||
            buf_append_str(&b, tag_type) != 0 ||
            buf_push_char(&b, ' ') != 0 ||
            buf_append_str(&b, name) != 0 ||
            buf_append_str(&b, " (") != 0 ||
            buf_append_size_t(&b, n) != 0 ||
            buf_append_str(&b, " members)") != 0) {
            buf_free(&b);
            return NULL;
        }
        return b.data;
    }

    if (kind == ITEM_TYPEDEF) {
        if (buf_append_str(&b, "typedef ") != 0 ||
            buf_append_str(&b, name) != 0 ||
            buf_append_str(&b, " from: ") != 0 ||
            buf_append_str(&b, cleaned) != 0) {
            buf_free(&b);
            return NULL;
        }
        return b.data;
    }

    if (kind == ITEM_FUNC_DEF) {
        if (buf_append_str(&b, "define function ") != 0 ||
            buf_append_str(&b, name) != 0 ||
            buf_append_str(&b, " as: ") != 0 ||
            buf_append_str(&b, cleaned) != 0) {
            buf_free(&b);
            return NULL;
        }
        return b.data;
    }

    if (buf_append_str(&b, "declare ") != 0 ||
        buf_append_str(&b, name) != 0 ||
        buf_append_str(&b, " as: ") != 0 ||
        buf_append_str(&b, cleaned) != 0) {
        buf_free(&b);
        return NULL;
    }
    return b.data;
}

static int is_plausible_c_decl(const char *s, size_t len)
{
    const char *p = s;
    const char *end = s + len;
    size_t tok_count = 0u;

    p = skip_ws_and_comments(p, end);
    if (p >= end || *p == '*' || *p == '(' || *p == '[' ||
        *p == ';' || *p == ',' || *p == '=') {
        return 0;
    }
    while (p < end) {
        if (is_ws(*p)) {
            p += 1;
            continue;
        }
        if (*p == '(') {
            const char *q = skip_balanced(p, end, '(', ')');
            const char *inner = skip_ws_and_comments(p + 1, q - 1);
            const char *after = skip_ws_and_comments(q, end);
            if (inner < q - 1 && *inner == '*') {
                return tok_count >= 1u;
            }
            if (tok_count == 1u && after < end && *after == '(') {
                return 1;
            }
            return tok_count >= 2u;
        }
        if (*p == '[' || *p == ';') {
            return tok_count >= 2u;
        }
        if (is_ident_start(*p)) {
            while (p < end && is_ident(*p)) {
                p += 1;
            }
            tok_count += 1u;
            continue;
        }
        tok_count += 1u;
        p += 1;
    }
    return tok_count >= 2u;
}

static int replace_td_sym(const char *q, size_t len, Buf *out)
{
    const char *np = NULL;
    size_t nl = 0u;

    buf_clear(out);
    if (find_decl_name_span(q, len, &np, &nl) && nl > 0u) {
        size_t prefix_len = (size_t)(np - q);
        size_t suffix_off = prefix_len + nl;
        if (buf_append(out, q, prefix_len) != 0 ||
            buf_append_str(out, "__cdoc_td_sym__") != 0 ||
            buf_append(out, q + suffix_off, len - suffix_off) != 0) {
            return -1;
        }
        return 0;
    }
    return buf_append(out, q, len);
}

static int push_extracted_item(const char *raw_start, const char *raw_end,
                               const char *sig_end, CItemKind kind,
                               size_t start_line, size_t *anon_counter,
                               ItemVec *out, StrVec *global_typedefs,
                               const CdeclCaps *caps)
{
    Buf q1;
    Buf q2;
    Buf tmp;
    Buf treg;
    CItem item;
    size_t raw_len;
    size_t sig_len;
    size_t ac1;
    size_t ac2;
    size_t ac3;
    int is_typedef = 0;

    while (raw_end > raw_start && is_ws(raw_end[-1])) {
        raw_end -= 1;
    }
    raw_len = (size_t)(raw_end - raw_start);
    sig_len = (size_t)(sig_end - raw_start);
    if (raw_len == 0u || sig_len == 0u) {
        return 0;
    }

    buf_init(&q1);
    buf_init(&q2);
    buf_init(&tmp);
    buf_init(&treg);

    memset(&item, 0, sizeof(item));
    item.start_line = start_line;
    item.kind = kind;

    if (kind != ITEM_FUNC_DEF && is_standalone_tag_def(raw_start, raw_len)) {
        item.kind = ITEM_TAG_DEF;
    } else if (kind != ITEM_FUNC_DEF && starts_with_word(raw_start, sig_len, "typedef")) {
        item.kind = ITEM_TYPEDEF;
        is_typedef = 1;
    }
    if (out == NULL && !is_typedef) {
        if (kind != ITEM_FUNC_DEF && memchr(raw_start, '{', sig_len) != NULL) {
            ac1 = *anon_counter;
            if (strip_qualifiers_pass(raw_start, sig_len, caps, 0, 0, &ac1, &q1) != 0) {
                goto fail;
            }
            *anon_counter = ac1;
        }
        buf_free(&q1);
        buf_free(&q2);
        buf_free(&tmp);
        buf_free(&treg);
        return 0;
    }

    ac1 = *anon_counter;
    ac2 = *anon_counter;
    ac3 = *anon_counter;

    if (is_typedef && caps->has_typedef) {
        if (strip_qualifiers_pass(raw_start, sig_len, caps, 1, 0,
                                  &ac3, &treg) != 0) {
            goto fail;
        }
        if (treg.len > 0u && !(treg.len == 1u && treg.data[0] == ';')) {
            item.typedef_reg = xstrndup(treg.data, treg.len);
            if (item.typedef_reg == NULL) {
                goto fail;
            }
            if (global_typedefs != NULL &&
                !strvec_contains(global_typedefs, item.typedef_reg)) {
                if (strvec_push_copy(global_typedefs, treg.data, treg.len) != 0) {
                    goto fail;
                }
            }
        }
    }

    if (out == NULL) {
        *anon_counter = ac3;
        free(item.typedef_reg);
        buf_free(&q1);
        buf_free(&q2);
        buf_free(&tmp);
        buf_free(&treg);
        return 0;
    }

    if (strip_qualifiers_pass(raw_start, sig_len, caps, 0, is_typedef,
                              &ac1, &q1) != 0) {
        goto fail;
    }
    if (strip_qualifiers_pass(raw_start, sig_len, caps, 1, is_typedef,
                              &ac2, &q2) != 0) {
        goto fail;
    }
    if (q1.len == 0u || (q1.len == 1u && q1.data[0] == ';')) {
        free(item.typedef_reg);
        buf_free(&q1);
        buf_free(&q2);
        buf_free(&tmp);
        buf_free(&treg);
        return 0;
    }

    if (!caps->has_param_names) {
       if (strip_all_param_names(q1.data, q1.len, &tmp) != 0) {
           goto fail;
       }
       buf_clear(&q1);
       if (buf_append(&q1, tmp.data, tmp.len) != 0) {
           goto fail;
       }
       if (strip_all_param_names(q2.data, q2.len, &tmp) != 0) {
           goto fail;
       }
       buf_clear(&q2);
       if (buf_append(&q2, tmp.data, tmp.len) != 0) {
           goto fail;
       }
    }

    *anon_counter = ac1;

    item.name = extract_symbol_name(raw_start, sig_len);
    item.raw_code = xstrndup(raw_start, raw_len);
    item.fallback_exp = build_fallback_explanation(item.name, q1.data,
                                                   raw_start, raw_len, item.kind);
    if (is_typedef) {
        if (replace_td_sym(q1.data, q1.len, &tmp) != 0) {
            goto fail;
        }
        item.cdecl_query = xstrndup(tmp.data, tmp.len);
        if (strcmp(q1.data, q2.data) != 0 && is_plausible_c_decl(q2.data, q2.len)) {
            if (replace_td_sym(q2.data, q2.len, &tmp) != 0) {
                goto fail;
            }
            item.cdecl_retry = xstrndup(tmp.data, tmp.len);
        }
    } else {
        item.cdecl_query = xstrndup(q1.data, q1.len);
        if (strcmp(q1.data, q2.data) != 0 && is_plausible_c_decl(q2.data, q2.len)) {
            item.cdecl_retry = xstrndup(q2.data, q2.len);
        }
    }
    if (item.name == NULL || item.raw_code == NULL ||
        item.cdecl_query == NULL || item.fallback_exp == NULL) {
        goto fail;
    }

    if (itemvec_push(out, &item) != 0) {
        goto fail;
    }

    buf_free(&q1);
    buf_free(&q2);
    buf_free(&tmp);
    buf_free(&treg);
    return 0;

fail:
    free(item.name);
    free(item.raw_code);
    free(item.cdecl_query);
    free(item.cdecl_retry);
    free(item.typedef_reg);
    free(item.fallback_exp);
    buf_free(&q1);
    buf_free(&q2);
    buf_free(&tmp);
    buf_free(&treg);
    return -1;
}

int c_sort_typedefs(StrVec *typedefs)
{
    typedef struct {
        size_t name_off;
        size_t name_len;
        size_t scan_pos;
        uint8_t state;
        uint8_t prev_was_tag;
    } TdNode;
    typedef struct {
        size_t node_idx;
    } TdFrame;

    size_t n;
    TdNode *nodes = NULL;
    TdFrame *stack = NULL;
    char **ordered = NULL;
    size_t *ht = NULL;
    size_t ht_cap = 16u;
    size_t out_n = 0u;
    size_t i;

    if (typedefs == NULL || typedefs->count <= 1u) {
        return 0;
    }
    n = typedefs->count;
    while (ht_cap < n * 2u) {
        if (ht_cap > SIZE_MAX / 2u) {
            return -1;
        }
        ht_cap *= 2u;
    }

    nodes = (TdNode *)calloc(n, sizeof(TdNode));
    stack = (TdFrame *)malloc(n * sizeof(TdFrame));
    ordered = (char **)malloc(n * sizeof(char *));
    ht = (size_t *)calloc(ht_cap, sizeof(size_t));
    if (nodes == NULL || stack == NULL || ordered == NULL || ht == NULL) {
        free(nodes);
        free(stack);
        free(ordered);
        free(ht);
        return -1;
    }

    for (i = 0u; i < n; i++) {
        const char *s = typedefs->items[i];
        size_t slen = strlen(s);
        const char *np = NULL;
        size_t nl = 0u;
        if (find_decl_name_span(s, slen, &np, &nl) && nl > 0u) {
            uint64_t h = 14695981039346656037ULL;
            size_t k;
            size_t mask = ht_cap - 1u;
            size_t slot;

            nodes[i].name_off = (size_t)(np - s);
            nodes[i].name_len = nl;
            for (k = 0u; k < nl; k++) {
                h ^= (uint8_t)np[k];
                h *= 1099511628211ULL;
            }
            slot = (size_t)h & mask;
            while (ht[slot] != 0u) {
                size_t ex = ht[slot] - 1u;
                if (nodes[ex].name_len == nl &&
                    memcmp(typedefs->items[ex] + nodes[ex].name_off, np, nl) == 0) {
                    break;
                }
                slot = (slot + 1u) & mask;
            }
            if (ht[slot] == 0u) {
                ht[slot] = i + 1u;
            }
        }
    }

    for (i = 0u; i < n; i++) {
        size_t sp = 0u;
        if (nodes[i].state != 0u) {
            continue;
        }
        nodes[i].state = 1u;
        stack[sp].node_idx = i;
        sp += 1u;

        while (sp > 0u) {
            size_t u = stack[sp - 1u].node_idx;
            const char *s = typedefs->items[u];
            size_t slen = strlen(s);
            size_t pos = nodes[u].scan_pos;
            int pushed_dep = 0;
            size_t mask = ht_cap - 1u;

            while (pos < slen) {
                if (is_ws(s[pos])) {
                    pos += 1u;
                    continue;
                }
                if (s[pos] == '"' || s[pos] == '\'') {
                    const char *q = skip_quoted(s + pos, s + slen);
                    pos = (size_t)(q - s);
                    nodes[u].prev_was_tag = 0u;
                    continue;
                }
                if (is_ident_start(s[pos])) {
                    size_t tok_off = pos;
                    size_t tlen;
                    while (pos < slen && is_ident(s[pos])) {
                        pos += 1u;
                    }
                    tlen = pos - tok_off;
                    if (tok_off == nodes[u].name_off && tlen == nodes[u].name_len) {
                        nodes[u].prev_was_tag = 0u;
                        continue;
                    }
                    if (tok_eq(s + tok_off, tlen, "struct") ||
                        tok_eq(s + tok_off, tlen, "union") ||
                        tok_eq(s + tok_off, tlen, "enum")) {
                        nodes[u].prev_was_tag = 1u;
                        continue;
                    }
                    if (nodes[u].prev_was_tag == 0u &&
                        !is_c_type_or_qual_keyword(s + tok_off, tlen)) {
                        uint64_t h = 14695981039346656037ULL;
                        size_t k;
                        size_t slot;
                        for (k = 0u; k < tlen; k++) {
                            h ^= (uint8_t)s[tok_off + k];
                            h *= 1099511628211ULL;
                        }
                        slot = (size_t)h & mask;
                        while (ht[slot] != 0u) {
                            size_t dep = ht[slot] - 1u;
                            if (nodes[dep].name_len == tlen &&
                                memcmp(typedefs->items[dep] + nodes[dep].name_off,
                                       s + tok_off, tlen) == 0) {
                                if (dep != u && nodes[dep].state == 0u) {
                                    nodes[u].scan_pos = pos;
                                    nodes[u].prev_was_tag = 0u;
                                    nodes[dep].state = 1u;
                                    stack[sp].node_idx = dep;
                                    sp += 1u;
                                    pushed_dep = 1;
                                }
                                break;
                            }
                            slot = (slot + 1u) & mask;
                        }
                        if (pushed_dep) {
                            break;
                        }
                    }
                    nodes[u].prev_was_tag = 0u;
                    continue;
                }
                nodes[u].prev_was_tag = 0u;
                pos += 1u;
            }

            if (!pushed_dep) {
                nodes[u].scan_pos = pos;
                nodes[u].state = 2u;
                ordered[out_n] = typedefs->items[u];
                out_n += 1u;
                sp -= 1u;
            }
        }
    }

    memcpy(typedefs->items, ordered, n * sizeof(char *));
    free(nodes);
    free(stack);
    free(ordered);
    free(ht);
    return 0;
}

typedef enum {
    PP_OTHER = 0,
    PP_IF,
    PP_IF0,
    PP_ELIF,
    PP_ELIF0,
    PP_ELSE,
    PP_ENDIF
} PpDirKind;

static int pp_is_const_zero(const char *p, const char *end)
{
    const char *tok = NULL;
    size_t tlen = 0u;

    while (p < end) {
        if (is_ws(*p) || *p == '(' || *p == ')') {
            p += 1;
            continue;
        }
        if (*p == '\\' && p + 1 < end &&
            (p[1] == '\n' || (p[1] == '\r' && p + 2 < end && p[2] == '\n'))) {
            if (p[1] == '\r') {
                p += 3;
            } else {
                p += 2;
            }
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '/') {
            p = skip_line_comment(p, end, NULL);
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            p = skip_block_comment(p, end, NULL);
            continue;
        }
        if (tok != NULL) {
            return 0;
        }
        if (*p == '0') {
            tok = p;
            tlen = 1u;
            p += 1;
            continue;
        }
        return 0;
    }
    return (tok != NULL && tlen == 1u);
}

static const char *parse_pp_directive(const char *p, const char *end,
                                      size_t *line, PpDirKind *kind_out)
{
    const char *dir_end = skip_pp_directive(p, end, line);
    const char *cur = p + 1;
    const char *kw;
    size_t kwlen;

    *kind_out = PP_OTHER;
    while (cur < dir_end) {
        if (*cur == ' ' || *cur == '\t' || *cur == '\r') {
            cur += 1;
            continue;
        }
        if (*cur == '\\' && cur + 1 < dir_end &&
            (cur[1] == '\n' || (cur[1] == '\r' && cur + 2 < dir_end && cur[2] == '\n'))) {
            if (cur[1] == '\r') {
                cur += 3;
            } else {
                cur += 2;
            }
            continue;
        }
        if (*cur == '/' && cur + 1 < dir_end && cur[1] == '*') {
            cur = skip_block_comment(cur, dir_end, NULL);
            continue;
        }
        break;
    }
    if (cur >= dir_end || !is_ident_start(*cur)) {
        return dir_end;
    }
    kw = cur;
    while (cur < dir_end && is_ident(*cur)) {
        cur += 1;
    }
    kwlen = (size_t)(cur - kw);
    if (tok_eq(kw, kwlen, "if")) {
        if (pp_is_const_zero(cur, dir_end)) {
            *kind_out = PP_IF0;
        } else {
            *kind_out = PP_IF;
        }
    } else if (tok_eq(kw, kwlen, "ifdef") || tok_eq(kw, kwlen, "ifndef")) {
        *kind_out = PP_IF;
    } else if (tok_eq(kw, kwlen, "elif")) {
        if (pp_is_const_zero(cur, dir_end)) {
            *kind_out = PP_ELIF0;
        } else {
            *kind_out = PP_ELIF;
        }
    } else if (tok_eq(kw, kwlen, "elifdef") || tok_eq(kw, kwlen, "elifndef")) {
        *kind_out = PP_ELIF;
    } else if (tok_eq(kw, kwlen, "else")) {
        *kind_out = PP_ELSE;
    } else if (tok_eq(kw, kwlen, "endif")) {
        *kind_out = PP_ENDIF;
    }
    return dir_end;
}

static const char *skip_dead_pp_branch(const char *p, const char *end,
                                       size_t *line, int *stopped_at_else,
                                       int stop_on_else)
{
    int at_line_start = 1;
    int nested = 0;

    *stopped_at_else = 0;
    while (p < end) {
        if (*p == '\n') {
            *line += 1u;
            at_line_start = 1;
            p += 1;
            continue;
        }
        if (is_ws(*p)) {
            p += 1;
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '/') {
            p = skip_line_comment(p, end, line);
            at_line_start = 1;
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            int saw_nl = 0;
            p = skip_block_comment_nl(p, end, line, &saw_nl);
            if (saw_nl) {
                at_line_start = 1;
            }
            continue;
        }
        if (at_line_start && *p == '#') {
            PpDirKind k;
            p = parse_pp_directive(p, end, line, &k);
            at_line_start = 1;
            if (k == PP_IF || k == PP_IF0) {
                nested += 1;
            } else if (k == PP_ENDIF) {
                if (nested == 0) {
                    *stopped_at_else = 0;
                    return p;
                }
                nested -= 1;
            } else if (nested == 0 && stop_on_else &&
                       (k == PP_ELSE || k == PP_ELIF)) {
                *stopped_at_else = 1;
                return p;
            }
            continue;
        }
        at_line_start = 0;
        p += 1;
    }
    return p;
}

int c_extract_items(const char *src, size_t len, ItemVec *out,
                    StrVec *global_typedefs, const CdeclCaps *caps)
{
    typedef struct {
        int entry_brace_depth;
        int entry_paren_depth;
        int entry_saw_eq;
        int entry_in_func;
        int entry_had_item;
        int has_else;
        int branch0_brace_depth;
        int branch0_paren_depth;
        int branch0_in_func;
    } PpFrame;

    const char *p = src;
    const char *end = src + len;
    const char *item_start = NULL;
    const char *first_brace = NULL;
    size_t item_start_line = 1u;
    size_t line = 1u;
    size_t anon_counter = 0u;
    int at_line_start = 1;
    int brace_depth = 0;
    int paren_depth = 0;
    int saw_eq_at_zero = 0;
    int in_func_body = 0;
    PpFrame pp_stack[64];
    size_t pp_depth = 0u;

    while (p < end) {
        if (*p == '\n') {
            line += 1u;
            at_line_start = 1;
            p += 1;
            continue;
        }
        if (is_ws(*p)) {
            p += 1;
            continue;
        }

        if (*p == '/' && p + 1 < end && p[1] == '/') {
            p = skip_line_comment(p, end, &line);
            at_line_start = 1;
            continue;
        }
        if (*p == '/' && p + 1 < end && p[1] == '*') {
            int saw_nl = 0;
            p = skip_block_comment_nl(p, end, &line, &saw_nl);
            if (saw_nl) {
                at_line_start = 1;
            }
            continue;
        }
        if (at_line_start && *p == '#') {
            PpDirKind dk;
            p = parse_pp_directive(p, end, &line, &dk);
            at_line_start = 1;
            if (dk == PP_IF0) {
                int stopped_else = 0;
                p = skip_dead_pp_branch(p, end, &line, &stopped_else, 1);
                if (stopped_else && pp_depth < 64u) {
                    PpFrame *fr = &pp_stack[pp_depth];
                    memset(fr, 0, sizeof(*fr));
                    fr->entry_brace_depth = brace_depth;
                    fr->entry_paren_depth = paren_depth;
                    fr->entry_saw_eq = saw_eq_at_zero;
                    fr->entry_in_func = in_func_body;
                    fr->entry_had_item = (item_start != NULL);
                    pp_depth += 1u;
                }
            } else if (dk == PP_IF) {
                if (pp_depth < 64u) {
                    PpFrame *fr = &pp_stack[pp_depth];
                    memset(fr, 0, sizeof(*fr));
                    fr->entry_brace_depth = brace_depth;
                    fr->entry_paren_depth = paren_depth;
                    fr->entry_saw_eq = saw_eq_at_zero;
                    fr->entry_in_func = in_func_body;
                    fr->entry_had_item = (item_start != NULL);
                    pp_depth += 1u;
                }
            } else if (dk == PP_ELSE || dk == PP_ELIF || dk == PP_ELIF0) {
                if (pp_depth > 0u) {
                    PpFrame *top = &pp_stack[pp_depth - 1u];
                    if (top->entry_brace_depth == 0 && brace_depth > 0) {
                        int dummy = 0;
                        p = skip_dead_pp_branch(p, end, &line, &dummy, 0);
                        pp_depth -= 1u;
                    } else {
                        if (!top->has_else) {
                            top->has_else = 1;
                            top->branch0_brace_depth = brace_depth;
                            top->branch0_paren_depth = paren_depth;
                            top->branch0_in_func = in_func_body;
                        }
                        brace_depth = top->entry_brace_depth;
                        paren_depth = top->entry_paren_depth;
                        saw_eq_at_zero = top->entry_saw_eq;
                        in_func_body = top->entry_in_func;
                        if (!top->entry_had_item && brace_depth == 0) {
                            item_start = NULL;
                        }
                    }
                }
            } else if (dk == PP_ENDIF) {
                if (pp_depth > 0u) {
                    PpFrame *top = &pp_stack[pp_depth - 1u];
                    if (top->has_else && top->entry_brace_depth > 0) {
                        brace_depth = top->branch0_brace_depth;
                        paren_depth = top->branch0_paren_depth;
                        in_func_body = top->branch0_in_func;
                    }
                    pp_depth -= 1u;
                }
            }
            continue;
        }
        at_line_start = 0;

        if (item_start == NULL) {
            if (*p == ';' || *p == '}') {
                p += 1;
                continue;
            }
            item_start = p;
            item_start_line = line;
            first_brace = NULL;
            brace_depth = 0;
            paren_depth = 0;
            saw_eq_at_zero = 0;
            in_func_body = 0;
        }

        if (*p == '"' || *p == '\'') {
            const char *q = skip_quoted(p, end);
            const char *k;
            for (k = p; k < q; k++) {
                if (*k == '\n') {
                    line += 1u;
                }
            }
            p = q;
            continue;
        }

        if (brace_depth == 0) {
            if (*p == '(') {
                paren_depth += 1;
            } else if (*p == ')' && paren_depth > 0) {
                paren_depth -= 1;
            } else if (*p == '=' && paren_depth == 0) {
                saw_eq_at_zero = 1;
            } else if (*p == ';') {
                if (push_extracted_item(item_start, p + 1, p + 1, ITEM_DECL,
                                        item_start_line, &anon_counter, out,
                                        global_typedefs, caps) != 0) {
                    return -1;
                }
                item_start = NULL;
                p += 1;
                continue;
            } else if (*p == '{') {
                if (is_extern_c_header(item_start, p)) {
                    item_start = NULL;
                    p += 1;
                    continue;
                }
                first_brace = p;
                if (!saw_eq_at_zero && paren_depth == 0 &&
                    is_func_signature_before_brace(item_start, p)) {
                    in_func_body = 1;
                } else {
                    in_func_body = 0;
                }
                brace_depth = 1;
            }
            p += 1;
            continue;
        }

        if (*p == '{') {
            brace_depth += 1;
        } else if (*p == '}') {
            brace_depth -= 1;
            if (brace_depth == 0 && in_func_body) {
                if (push_extracted_item(item_start, p + 1, first_brace,
                                        ITEM_FUNC_DEF, item_start_line,
                                        &anon_counter, out,
                                        global_typedefs, caps) != 0) {
                    return -1;
                }
                item_start = NULL;
            }
        }
        p += 1;
    }

    if (item_start != NULL && brace_depth == 0) {
        const char *trim = skip_ws_and_comments(item_start, end);
        if (trim < end) {
            if (push_extracted_item(item_start, end, end, ITEM_DECL,
                                    item_start_line, &anon_counter, out,
                                    global_typedefs, caps) != 0) {
                return -1;
            }
        }
    }

    return 0;
}
