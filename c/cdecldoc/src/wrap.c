#include "cdecldoc.h"

#include <string.h>

size_t utf8_display_cols(const char *s, size_t len)
{
    size_t i;
    size_t cols = 0u;

    for (i = 0u; i < len; i++) {
        unsigned char c = (unsigned char)s[i];
        if ((c & 0xC0u) != 0x80u) {
            cols += 1u;
        }
    }
    return cols;
}

int wrap_expand_tabs(const char *s, size_t len, size_t tabstop, Buf *out)
{
    size_t i;
    size_t col = 0u;

    buf_clear(out);
    if (buf_reserve(out, 1u) != 0) {
        return -1;
    }
    out->data[0] = '\0';
    if (tabstop == 0u) {
        tabstop = 4u;
    }

    for (i = 0u; i < len; i++) {
        char ch = s[i];
        if (ch == '\r') {
            if (i + 1u < len && s[i + 1u] == '\n') {
                i += 1u;
            }
            if (buf_push_char(out, '\n') != 0) {
                return -1;
            }
            col = 0u;
        } else if (ch == '\n') {
            if (buf_push_char(out, '\n') != 0) {
                return -1;
            }
            col = 0u;
        } else if (ch == '\t') {
            size_t spaces = tabstop - (col % tabstop);
            if (buf_append_spaces(out, spaces) != 0) {
                return -1;
            }
            col += spaces;
        } else {
            unsigned char uc = (unsigned char)ch;
            if (buf_push_char(out, ch) != 0) {
                return -1;
            }
            if ((uc & 0xC0u) != 0x80u) {
                col += 1u;
            }
        }
    }
    return 0;
}

static int is_wrap_break_char(char c)
{
    if (c == ' ' || c == ',' || c == ';' || c == '(' || c == ')' ||
        c == '{' || c == '}' || c == '+' || c == '-' || c == '*' ||
        c == '/' || c == '=') {
        return 1;
    }
    return 0;
}

static size_t advance_cols(const char *s, const char *end, size_t max_cols)
{
    const char *p = s;
    size_t cols = 0u;

    while (p < end) {
        unsigned char c = (unsigned char)*p;
        if ((c & 0xC0u) != 0x80u) {
            if (cols >= max_cols) {
                break;
            }
            cols += 1u;
        }
        p += 1;
    }
    while (p < end && ((unsigned char)*p & 0xC0u) == 0x80u) {
        p += 1;
    }
    return (size_t)(p - s);
}

int wrap_text_lines(const char *expanded, size_t len, size_t width,
                    int preserve_indent, StrVec *lines_out)
{
    const char *p = expanded;
    const char *end = expanded + len;
    Buf chunk;

    if (expanded == NULL || len == 0u) {
        return 0;
    }
    if (width == 0u) {
        width = CDECLDOC_DEFAULT_WIDTH;
    }
    buf_init(&chunk);

    while (p <= end) {
        const char *nl = NULL;
        const char *line_end;
        const char *cur;
        size_t indent = 0u;
        size_t cont_indent = 0u;
        size_t chunk_idx = 0u;

        if (p == end) {
            break;
        }
        nl = (const char *)memchr(p, '\n', (size_t)(end - p));
        if (nl != NULL) {
            line_end = nl;
        } else {
            line_end = end;
        }

        while (line_end > p && line_end[-1] == ' ') {
            line_end -= 1;
        }

        if (p == line_end) {
            if (strvec_push_copy(lines_out, "", 0u) != 0) {
                buf_free(&chunk);
                return -1;
            }
            if (nl != NULL) {
                p = nl + 1;
                continue;
            }
            break;
        }

        cur = p;
        if (preserve_indent) {
            const char *s = cur;
            while (s < line_end && *s == ' ') {
                s += 1;
                indent += 1u;
            }
            if (indent >= width) {
                indent = width / 3u;
                cur += (size_t)(s - cur) - indent;
            }
            cont_indent = indent + 2u;
            if (cont_indent > width / 2u) {
                cont_indent = width / 2u;
            }
        }

        while (cur < line_end) {
            size_t avail = width;
            size_t prefix_sp = 0u;
            size_t rem_cols;
            size_t take_bytes;
            const char *limit;
            const char *brk = NULL;
            const char *scan;

            if (chunk_idx > 0u && preserve_indent) {
                prefix_sp = cont_indent;
                avail = width - prefix_sp;
            }

            rem_cols = utf8_display_cols(cur, (size_t)(line_end - cur));
            if (rem_cols <= avail) {
                buf_clear(&chunk);
                if (buf_append_spaces(&chunk, prefix_sp) != 0 ||
                    buf_append(&chunk, cur, (size_t)(line_end - cur)) != 0 ||
                    strvec_push_copy(lines_out, chunk.data, chunk.len) != 0) {
                    buf_free(&chunk);
                    return -1;
                }
                break;
            }

            take_bytes = advance_cols(cur, line_end, avail);
            if (take_bytes == 0u) {
                take_bytes = 1u;
            }
            limit = cur + take_bytes;

            scan = limit;
            while (scan > cur) {
                scan -= 1;
                if (is_wrap_break_char(*scan)) {
                    brk = scan;
                    break;
                }
            }

            if (brk != NULL && brk > cur) {
                size_t slice_end_off;
                const char *next_cur;
                if (*brk == ' ') {
                    slice_end_off = (size_t)(brk - cur);
                    next_cur = brk + 1;
                    while (next_cur < line_end && *next_cur == ' ') {
                        next_cur += 1;
                    }
                } else {
                    slice_end_off = (size_t)(brk - cur) + 1u;
                    next_cur = brk + 1;
                    while (next_cur < line_end && *next_cur == ' ') {
                        next_cur += 1;
                    }
                }

                if (chunk_idx == 0u && preserve_indent && slice_end_off <= indent) {
                    slice_end_off = take_bytes;
                    next_cur = limit;
                }

                buf_clear(&chunk);
                if (buf_append_spaces(&chunk, prefix_sp) != 0 ||
                    buf_append(&chunk, cur, slice_end_off) != 0 ||
                    strvec_push_copy(lines_out, chunk.data, chunk.len) != 0) {
                    buf_free(&chunk);
                    return -1;
                }
                cur = next_cur;
            } else {
                buf_clear(&chunk);
                if (buf_append_spaces(&chunk, prefix_sp) != 0 ||
                    buf_append(&chunk, cur, take_bytes) != 0 ||
                    strvec_push_copy(lines_out, chunk.data, chunk.len) != 0) {
                    buf_free(&chunk);
                    return -1;
                }
                cur = limit;
            }

            chunk_idx += 1u;
        }

        if (nl != NULL) {
            p = nl + 1;
        } else {
            break;
        }
    }

    buf_free(&chunk);
    return 0;
}

static int prepare_pair_lines(const CItem *item, size_t width, size_t tabstop,
                              StrVec *left_lines, StrVec *right_lines)
{
    Buf exp_l;
    Buf exp_r;

    buf_init(&exp_l);
    buf_init(&exp_r);

    if (wrap_expand_tabs(item->raw_code, strlen(item->raw_code),
                         tabstop, &exp_l) != 0 ||
        wrap_expand_tabs(item->explanation, strlen(item->explanation),
                         tabstop, &exp_r) != 0 ||
        wrap_text_lines(exp_l.data, exp_l.len, width, 1, left_lines) != 0 ||
        wrap_text_lines(exp_r.data, exp_r.len, width, 0, right_lines) != 0) {
        buf_free(&exp_l);
        buf_free(&exp_r);
        return -1;
    }

    buf_free(&exp_l);
    buf_free(&exp_r);
    return 0;
}

int render_item_pre_md(const CItem *item, size_t width, size_t tabstop, Buf *out)
{
    StrVec left_lines;
    StrVec right_lines;
    size_t rows;
    size_t r;

    strvec_init(&left_lines);
    strvec_init(&right_lines);

    if (prepare_pair_lines(item, width, tabstop, &left_lines, &right_lines) != 0) {
        strvec_free(&left_lines);
        strvec_free(&right_lines);
        return -1;
    }

    if (left_lines.count > right_lines.count) {
        rows = left_lines.count;
    } else {
        rows = right_lines.count;
    }

    if (buf_append_str(out, "<pre>\n") != 0) {
        goto fail;
    }

    for (r = 0u; r < rows; r++) {
        const char *l_str = "";
        const char *r_str = "";
        size_t l_len = 0u;
        size_t r_len = 0u;
        size_t l_cols = 0u;

        if (r < left_lines.count) {
            l_str = left_lines.items[r];
            l_len = strlen(l_str);
            l_cols = utf8_display_cols(l_str, l_len);
        }
        if (r < right_lines.count) {
            r_str = right_lines.items[r];
            r_len = strlen(r_str);
        }

        if (buf_append_html_escaped(out, l_str, l_len) != 0) {
            goto fail;
        }
        if (l_cols < width) {
            if (buf_append_spaces(out, width - l_cols) != 0) {
                goto fail;
            }
        }
        if (buf_push_char(out, '\t') != 0 ||
            buf_append_html_escaped(out, r_str, r_len) != 0 ||
            buf_push_char(out, '\n') != 0) {
            goto fail;
        }
    }

    if (buf_append_str(out, "</pre>\n\n") != 0) {
        goto fail;
    }

    strvec_free(&left_lines);
    strvec_free(&right_lines);
    return 0;

fail:
    strvec_free(&left_lines);
    strvec_free(&right_lines);
    return -1;
}

int render_item_styled_table(const CItem *item, size_t width, size_t tabstop,
                             Buf *out)
{
    StrVec left_lines;
    StrVec right_lines;
    size_t i;

    strvec_init(&left_lines);
    strvec_init(&right_lines);

    if (prepare_pair_lines(item, width, tabstop, &left_lines, &right_lines) != 0) {
        strvec_free(&left_lines);
        strvec_free(&right_lines);
        return -1;
    }

    if (buf_append_str(out,
            "<table class=\"cdecl-pair\">\n<tr>\n"
            "<td class=\"cdecl-left\"><pre class=\"font-serif\">") != 0) {
        goto fail;
    }
    for (i = 0u; i < left_lines.count; i++) {
        const char *l = left_lines.items[i];
        size_t llen = strlen(l);
        size_t lcols = utf8_display_cols(l, llen);
        if (buf_append_html_escaped(out, l, llen) != 0) {
            goto fail;
        }
        if (lcols < width) {
            if (buf_append_spaces(out, width - lcols) != 0) {
                goto fail;
            }
        }
        if (i + 1u < left_lines.count) {
            if (buf_push_char(out, '\n') != 0) {
                goto fail;
            }
        }
    }
    if (buf_append_str(out,
            "</pre></td>\n"
            "<td class=\"cdecl-sep\"><pre>&#9;</pre></td>\n"
            "<td class=\"cdecl-right\"><pre class=\"font-mono\">") != 0) {
        goto fail;
    }
    for (i = 0u; i < right_lines.count; i++) {
        const char *r = right_lines.items[i];
        size_t rlen = strlen(r);
        if (buf_append_html_escaped(out, r, rlen) != 0) {
            goto fail;
        }
        if (i + 1u < right_lines.count) {
            if (buf_push_char(out, '\n') != 0) {
                goto fail;
            }
        }
    }
    if (buf_append_str(out, "</pre></td>\n</tr>\n</table>\n\n") != 0) {
        goto fail;
    }

    strvec_free(&left_lines);
    strvec_free(&right_lines);
    return 0;

fail:
    strvec_free(&left_lines);
    strvec_free(&right_lines);
    return -1;
}

int render_file_markdown(const char *rel_path, const ItemVec *items,
                         const DocConfig *cfg, Buf *out)
{
    size_t i;

    buf_clear(out);
    if (buf_append_str(out, "# ") != 0 ||
        buf_append_str(out, rel_path) != 0 ||
        buf_append_str(out, "\n\n") != 0) {
        return -1;
    }

    if (items->count == 0u) {
        return buf_append_str(out, "_No top-level C declarations found._\n");
    }

    for (i = 0u; i < items->count; i++) {
        const CItem *it = &items->items[i];
        if (buf_append_str(out, "## `") != 0 ||
            buf_append_str(out, it->name) != 0 ||
            buf_append_str(out, "` (line ") != 0 ||
            buf_append_size_t(out, it->start_line) != 0 ||
            buf_append_str(out, ")\n\n") != 0) {
            return -1;
        }
        if (cfg->styled_md) {
            if (render_item_styled_table(it, cfg->col_width, cfg->tabstop, out) != 0) {
                return -1;
            }
        } else {
            if (render_item_pre_md(it, cfg->col_width, cfg->tabstop, out) != 0) {
                return -1;
            }
        }
    }

    return 0;
}

int render_html_book_begin(const char *title, Buf *out)
{
    buf_clear(out);
    if (buf_append_str(out,
            "<!DOCTYPE html>\n"
            "<html lang=\"en\">\n"
            "<head>\n"
            "<meta charset=\"utf-8\" />\n"
            "<title>") != 0 ||
        buf_append_html_escaped(out, title, strlen(title)) != 0 ||
        buf_append_str(out,
            "</title>\n"
            "<style>\n"
            "body { margin: 18px; color: #111; }\n"
            "h1 { font-family: \"Times New Roman\", Times, Georgia, serif; "
            "font-size: 16pt; border-bottom: 1px solid #999; padding-bottom: 4px; "
            "page-break-before: always; }\n"
            "h1.first-chapter { page-break-before: auto; }\n"
            "h2 { font-family: \"Times New Roman\", Times, Georgia, serif; "
            "font-size: 11pt; margin: 10px 0 4px 0; color: #222; }\n"
            "table.cdecl-pair { width: 100%; table-layout: fixed; "
            "border-collapse: collapse; margin-bottom: 10px; "
            "border: 1px solid #d0d0d0; }\n"
            "tr { page-break-inside: avoid; }\n"
            "td { vertical-align: top; padding: 6px; }\n"
            "td.cdecl-left { width: 47%; border-right: 1px solid #e0e0e0; "
            "background: #fafafa; }\n"
            "td.cdecl-sep { width: 4%; text-align: center; color: #666; }\n"
            "td.cdecl-right { width: 49%; background: #ffffff; }\n"
            "pre { margin: 0; white-space: pre-wrap; word-break: normal; "
            "font-size: 8.5pt; line-height: 1.3; }\n"
            "pre.font-serif { font-family: \"Times New Roman\", Times, Georgia, serif; }\n"
            "pre.font-mono { font-family: \"DejaVu Sans Mono\", \"Liberation Mono\", "
            "\"Courier New\", monospace; }\n"
            "</style>\n"
            "</head>\n"
            "<body>\n") != 0) {
        return -1;
    }
    return 0;
}

int render_html_book_file(const char *rel_path, const ItemVec *items,
                          const DocConfig *cfg, Buf *out)
{
    const char *body = NULL;
    int is_first = 1;
    size_t i;

    if (items->count == 0u) {
        return 0;
    }

    if (out->data != NULL) {
        body = strstr(out->data, "<body>");
        if (body != NULL && strstr(body, "<h1") != NULL) {
            is_first = 0;
        }
    }
 
    if (is_first) {
        if (buf_append_str(out, "<h1 class=\"first-chapter\">") != 0) {
            return -1;
        }
    } else {
        if (buf_append_str(out, "<h1>") != 0) {
            return -1;
        }
    }

    if (buf_append_html_escaped(out, rel_path, strlen(rel_path)) != 0 ||
        buf_append_str(out, "</h1>\n") != 0) {
        return -1;
    }

    for (i = 0u; i < items->count; i++) {
        const CItem *it = &items->items[i];
        if (buf_append_str(out, "<h2>") != 0 ||
            buf_append_html_escaped(out, it->name, strlen(it->name)) != 0 ||
            buf_append_str(out, " (line ") != 0 ||
            buf_append_size_t(out, it->start_line) != 0 ||
            buf_append_str(out, ")</h2>\n") != 0) {
            return -1;
        }
        if (render_item_styled_table(it, cfg->col_width, cfg->tabstop, out) != 0) {
            return -1;
        }
    }

    return 0;
}

int render_html_book_end(Buf *out)
{
    return buf_append_str(out, "</body>\n</html>\n");
}

