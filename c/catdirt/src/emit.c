#include "emit.h"

#include "tokens.h"

#include <stdarg.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    char *open_prefix;
    char *close_prefix;
    char *tail;
} Emit_Delims;

static void sb_reserve(Emit_Buf *sb, size_t extra)
{
    if (extra > SIZE_MAX - sb->len - 1) {
        fputs("catdirt: output buffer overflow\n", stderr);
        exit(1);
    }
    size_t need = sb->len + extra + 1;
    if (need <= sb->cap) {
        return;
    }
    size_t new_cap = 4096;
    if (sb->cap > 0) {
        new_cap = sb->cap;
    }
    while (new_cap < need) {
        if (new_cap > SIZE_MAX / 2) {
            new_cap = need;
            break;
        }
        new_cap *= 2;
    }
    sb->data = xrealloc(sb->data, new_cap);
    sb->cap = new_cap;
}

static void sb_append(Emit_Buf *sb, const char *src, size_t n)
{
    if (n == 0) {
        return;
    }
    sb_reserve(sb, n);
    memcpy(sb->data + sb->len, src, n);
    sb->len += n;
    sb->data[sb->len] = '\0';
}

static void sb_append_cstr(Emit_Buf *sb, const char *s)
{
    sb_append(sb, s, strlen(s));
}

static void sb_putc(Emit_Buf *sb, char c)
{
    sb_reserve(sb, 1);
    sb->data[sb->len] = c;
    sb->len += 1;
    sb->data[sb->len] = '\0';
}

static void sb_printf(Emit_Buf *sb, const char *fmt, ...)
{
    va_list ap1;
    va_list ap2;
    va_start(ap1, fmt);
    va_copy(ap2, ap1);

    int needed = vsnprintf(NULL, 0, fmt, ap1);
    va_end(ap1);
    if (needed < 0) {
        va_end(ap2);
        fputs("catdirt: format error\n", stderr);
        exit(1);
    }

    sb_reserve(sb, (size_t)needed);
    vsnprintf(sb->data + sb->len, (size_t)needed + 1, fmt, ap2);
    va_end(ap2);
    sb->len += (size_t)needed;
}

void emit_buf_free(Emit_Buf *sb)
{
    free(sb->data);
    sb->data = NULL;
    sb->len = 0;
    sb->cap = 0;
}

static bool buf_contains(const char *hay, size_t hlen, const char *needle, size_t nlen)
{
    if (nlen == 0) {
        return true;
    }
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

static char *repeat_char_suffix(char ch, size_t count, const char *suffix)
{
    size_t slen = strlen(suffix);
    char *out = xmalloc(count + slen + 1);
    memset(out, (unsigned char)ch, count);
    if (slen > 0) {
        memcpy(out + count, suffix, slen);
    }
    out[count + slen] = '\0';
    return out;
}

static void delims_pick(Emit_Delims *d, const File_List *files)
{
    for (size_t n = 2; ; n += 1) {
        char *open_p = repeat_char_suffix('<', n, "F");
        char *close_p = repeat_char_suffix('<', n, "/F");
        size_t olen = strlen(open_p);
        size_t clen = strlen(close_p);
        bool collided = false;

        for (size_t i = 0; i < files->count; i += 1) {
            const File_Entry *e = &files->items[i];
            if (e->kind != FK_TEXT || e->norm_len == 0) {
                continue;
            }
            if (buf_contains(e->norm_buf, e->norm_len, open_p, olen) ||
                buf_contains(e->norm_buf, e->norm_len, close_p, clen)) {
                collided = true;
                break;
            }
        }

        if (!collided) {
            d->open_prefix = open_p;
            d->close_prefix = close_p;
            d->tail = repeat_char_suffix('>', n, "");
            return;
        }
        free(open_p);
        free(close_p);
    }
}

static void delims_free(Emit_Delims *d)
{
    free(d->open_prefix);
    free(d->close_prefix);
    free(d->tail);
    d->open_prefix = NULL;
    d->close_prefix = NULL;
    d->tail = NULL;
}

static const char *ln_mode_name(Ln_Mode mode)
{
    switch (mode) {
    case LN_EVERY:
        return "every";
    case LN_BLOCK:
        return "block";
    case LN_NONE:
        return "none";
    }
    return "every";
}

static Emit_Stats count_entries(const File_List *files)
{
    Emit_Stats s = {0};
    s.total_files = files->count;

    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *e = &files->items[i];
        switch (e->kind) {
        case FK_TEXT:
            s.n_text += 1;
            s.raw_bytes += e->raw_size;
            s.raw_tokens += e->raw_tokens;
            break;
        case FK_DUP:
            s.n_dup += 1;
            s.raw_bytes += e->raw_size;
            s.raw_tokens += e->raw_tokens;
            break;
        case FK_DELTA:
            s.n_delta += 1;
            s.raw_bytes += e->raw_size;
            s.raw_tokens += e->raw_tokens;
            break;
        case FK_BINARY:
            s.n_bin += 1;
            break;
        case FK_SKIP_LARGE:
        case FK_SKIP_ERR:
            s.n_skip += 1;
            break;
        }
    }
    return s;
}

static int64_t calc_saved_pct(size_t raw_tokens, size_t out_tokens)
{
    if (raw_tokens == 0) {
        return 0;
    }
    int64_t diff = (int64_t)raw_tokens - (int64_t)out_tokens;
    return (diff * 100) / (int64_t)raw_tokens;
}

static void sb_append_with_dict(Emit_Buf *sb, const char *src, size_t len, const Dict_List *dict)
{
    if (len == 0) {
        return;
    }
    if (dict == NULL || dict->count == 0 || dict->sigil == NULL) {
        sb_append(sb, src, len);
        return;
    }

    size_t i = 0;
    while (i < len) {
        size_t best_idx = SIZE_MAX;
        size_t best_len = 0;
        for (size_t k = 0; k < dict->count; k += 1) {
            const Dict_Entry *de = &dict->items[k];
            if (de->len <= best_len || i + de->len > len) {
                continue;
            }
            if (src[i] == de->text[0] && memcmp(src + i, de->text, de->len) == 0) {
                best_idx = k;
                best_len = de->len;
            }
        }
        if (best_idx != SIZE_MAX) {
            sb_printf(sb, "%s%zu", dict->sigil, dict->items[best_idx].id);
            i += best_len;
            continue;
        }
        sb_putc(sb, src[i]);
        i += 1;
    }
}

static void sb_append_dict_escaped(Emit_Buf *sb, const char *src, size_t len)
{
    for (size_t i = 0; i < len; i += 1) {
        char c = src[i];
        if (c == '\\') {
            sb_append_cstr(sb, "\\\\");
        } else if (c == '"') {
            sb_append_cstr(sb, "\\\"");
        } else if (c == '\t') {
            sb_append_cstr(sb, "\\t");
        } else {
            sb_putc(sb, c);
        }
    }
}

static void sb_emit_lines(Emit_Buf *sb, const File_Entry *entry, Ln_Mode ln_mode,
                          const Dict_List *dict)
{
    bool in_run = false;

    for (size_t i = 0; i < entry->line_count; i += 1) {
        const Line_Rec *rec = &entry->lines[i];
        if (rec->omitted) {
            in_run = false;
            continue;
        }
        if (rec->block_id != 0) {
            if (rec->block_span > 0) {
                size_t end_ln = rec->orig_line + rec->block_span - 1;
                sb_printf(sb, "@U B%zu (%zu-%zu)\n", rec->block_id, rec->orig_line, end_ln);
                in_run = false;
            }
            continue;
        }

        if (ln_mode == LN_EVERY) {
            sb_printf(sb, "%zu|", rec->orig_line);
        } else if (ln_mode == LN_BLOCK) {
            if (!in_run) {
                sb_printf(sb, "@L%zu\n", rec->orig_line);
                in_run = true;
            }
        }

        if (rec->len > 0) {
            sb_append_with_dict(sb, entry->norm_buf + rec->offset, rec->len, dict);
        }
        sb_putc(sb, '\n');
    }
}

static void sb_emit_outline_lines(Emit_Buf *sb, const File_Entry *entry, Ln_Mode ln_mode)
{
    if (entry->outline.count == 0) {
        sb_append_cstr(sb, "(no outline symbols; use --focus <path> for full body)\n");
        return;
    }

    for (size_t s = 0; s < entry->outline.count; s += 1) {
        const Outline_Span *sp = &entry->outline.items[s];
        size_t emit_end = sp->sig_end_line;
        if (sp->keep_body) {
            emit_end = sp->end_line;
        }
        if (emit_end > entry->line_count) {
            emit_end = entry->line_count;
        }

        bool in_run = false;
        for (size_t ln = sp->start_line; ln <= emit_end; ln += 1) {
            const Line_Rec *rec = &entry->lines[ln - 1];
            if (rec->omitted) {
                in_run = false;
                continue;
            }
            if (ln_mode == LN_EVERY) {
                sb_printf(sb, "%zu|", rec->orig_line);
            } else if (ln_mode == LN_BLOCK && !in_run) {
                sb_printf(sb, "@L%zu\n", rec->orig_line);
                in_run = true;
            }
            if (rec->len > 0) {
                sb_append(sb, entry->norm_buf + rec->offset, rec->len);
            }
            sb_putc(sb, '\n');
        }
        if (sp->end_line > emit_end) {
            sb_printf(sb, "... (L%zu-%zu)\n", sp->start_line, sp->end_line);
        }
    }
}

static bool use_outline_for(const File_Entry *entry, const Options *opts)
{
    if (opts->focus.count > 0) {
        return !entry->focused;
    }
    return opts->outline;
}

static bool has_any_deps(const File_List *files)
{
    for (size_t i = 0; i < files->count; i += 1) {
        if (files->items[i].deps.count > 0) {
            return true;
        }
    }
    return false;
}

void emit_print_stats(const Emit_Stats *s)
{
    int64_t pct = calc_saved_pct(s->raw_tokens, s->out_tokens);
    if (s->n_delta > 0) {
        fprintf(stderr,
                "stats: files=%zu text=%zu dup=%zu delta=%zu bin=%zu skipped=%zu "
                "raw_bytes=%zu out_bytes=%zu raw_tokens=%zu est_tokens=%zu saved=%lld%%\n",
                s->total_files, s->n_text, s->n_dup, s->n_delta, s->n_bin, s->n_skip,
                s->raw_bytes, s->out_bytes, s->raw_tokens, s->out_tokens, (long long)pct);
    } else {
        fprintf(stderr,
                "stats: files=%zu text=%zu dup=%zu bin=%zu skipped=%zu "
                "raw_bytes=%zu out_bytes=%zu raw_tokens=%zu est_tokens=%zu saved=%lld%%\n",
                s->total_files, s->n_text, s->n_dup, s->n_bin, s->n_skip,
                s->raw_bytes, s->out_bytes, s->raw_tokens, s->out_tokens, (long long)pct);
    }
}

static const char *meta_root(const Options *opts)
{
    if (opts->includes.count == 1) {
        return opts->includes.items[0];
    }
    return ".";
}

int emit_write_buf(FILE *out, const Emit_Buf *buf)
{
    if (buf->len > 0 && fwrite(buf->data, 1, buf->len, out) != buf->len) {
        return 1;
    }
    if (fflush(out) != 0 || ferror(out)) {
        return 1;
    }
    return 0;
}

void emit_render_ai(const File_List *files, const Block_List *blocks,
                    const Dict_List *dict, const Options *opts,
                    const char *escalated_label,
                    Emit_Buf *out_buf, Emit_Stats *out_stats)
{
    Emit_Stats counts = count_entries(files);
    Emit_Delims delims = {0};
    delims_pick(&delims, files);

    Emit_Buf body = {0};
    sb_append_cstr(&body, "\n@IDX\n");
    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *e = &files->items[i];
        switch (e->kind) {
        case FK_TEXT:
            sb_printf(&body, "F%zu T %zu %zu %s\n", e->id, e->raw_lines, e->raw_size, e->path);
            break;
        case FK_DUP:
            sb_printf(&body, "F%zu D=F%zu %zu %zu %s\n",
                      e->id, e->dup_of, e->raw_lines, e->raw_size, e->path);
            break;
        case FK_DELTA:
            sb_printf(&body, "F%zu ~=F%zu %zu %zu %s\n",
                      e->id, e->delta_of, e->raw_lines, e->raw_size, e->path);
            break;
        case FK_BINARY:
            sb_printf(&body, "F%zu B 0 %zu %s\n", e->id, e->raw_size, e->path);
            break;
        case FK_SKIP_LARGE:
        case FK_SKIP_ERR:
            sb_printf(&body, "F%zu S 0 %zu %s\n", e->id, e->raw_size, e->path);
            break;
        }
    }

    if (opts->graph && has_any_deps(files)) {
        sb_append_cstr(&body, "\n@GRAPH\n");
        for (size_t i = 0; i < files->count; i += 1) {
            const File_Entry *e = &files->items[i];
            if (e->deps.count == 0) {
                continue;
            }
            sb_printf(&body, "F%zu>", e->id);
            for (size_t d = 0; d < e->deps.count; d += 1) {
                if (d > 0) {
                    sb_putc(&body, ',');
                }
                sb_printf(&body, "F%zu", e->deps.items[d]);
            }
            sb_putc(&body, '\n');
        }
    }

    bool has_blocks = (blocks != NULL && blocks->count > 0);
    if (has_blocks) {
        sb_append_cstr(&body, "\n@DEFS\n");
        for (size_t bi = 0; bi < blocks->count; bi += 1) {
            const Block_Def *b = &blocks->items[bi];
            sb_printf(&body, "B%zu L=%zu\n", b->id, b->line_count);
            sb_append_with_dict(&body, b->text, b->len, dict);
        }
        sb_append_cstr(&body, "/DEFS\n");
    }

    bool has_dict = (dict != NULL && dict->count > 0 && dict->sigil != NULL);
    if (has_dict) {
        sb_append_cstr(&body, "\n@DIC\n");
        for (size_t di = 0; di < dict->count; di += 1) {
            const Dict_Entry *de = &dict->items[di];
            sb_printf(&body, "%s%zu=\"", dict->sigil, de->id);
            sb_append_dict_escaped(&body, de->text, de->len);
            sb_append_cstr(&body, "\"\n");
        }
        sb_append_cstr(&body, "/DIC\n");
    }

    sb_append_cstr(&body, "\n@FILES\n");
    bool first = true;
    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *e = &files->items[i];
        if (e->kind != FK_TEXT && e->kind != FK_DUP && e->kind != FK_DELTA) {
            continue;
        }
        if (!first) {
            sb_putc(&body, '\n');
        }
        first = false;

        if (e->kind == FK_DUP) {
            sb_printf(&body, "%s%zu %s =DUP F%zu%s\n",
                      delims.open_prefix, e->id, e->path, e->dup_of, delims.tail);
            continue;
        }

        if (e->kind == FK_DELTA) {
            sb_printf(&body, "%s%zu %s =DELTA F%zu L1-%zu%s\n",
                      delims.open_prefix, e->id, e->path, e->delta_of, e->raw_lines, delims.tail);
            sb_append(&body, e->delta_text, e->delta_len);
            sb_printf(&body, "%s%zu%s\n", delims.close_prefix, e->id, delims.tail);
            continue;
        }

        if (e->raw_lines == 0) {
            sb_printf(&body, "%s%zu %s L0-0%s\n%s%zu%s\n",
                      delims.open_prefix, e->id, e->path, delims.tail,
                      delims.close_prefix, e->id, delims.tail);
            continue;
        }

        if (use_outline_for(e, opts)) {
            sb_printf(&body, "%s%zu %s L1-%zu OUTLINE%s\n",
                      delims.open_prefix, e->id, e->path, e->raw_lines, delims.tail);
            sb_emit_outline_lines(&body, e, opts->ln_mode);
        } else {
            sb_printf(&body, "%s%zu %s L1-%zu%s\n",
                      delims.open_prefix, e->id, e->path, e->raw_lines, delims.tail);
            sb_emit_lines(&body, e, opts->ln_mode, dict);
        }
        sb_printf(&body, "%s%zu%s\n", delims.close_prefix, e->id, delims.tail);
    }

    const char *dedup_name = "none";
    if (opts->dedup_files && has_blocks) {
        dedup_name = "files,blocks";
    } else if (opts->dedup_files) {
        dedup_name = "files";
    } else if (has_blocks) {
        dedup_name = "blocks";
    }
    const char *dict_name = "off";
    if (has_dict) {
        dict_name = "on";
    }
    const char *graph_name = "off";
    if (opts->graph) {
        graph_name = "on";
    }
    const char *outline_name = "off";
    if (opts->outline || opts->focus.count > 0) {
        outline_name = "on";
    }

    const char *delta_name = "off";
    if (counts.n_delta > 0) {
        delta_name = "on";
    }
    Emit_Buf hdr = {0};
    if (has_dict) {
        sb_printf(&hdr, "@FMT v1 ln=%s dedup=%s dict=%s sigil=%s delta=%s graph=%s outline=%s delim=%s\n",
                  ln_mode_name(opts->ln_mode), dedup_name, dict_name, dict->sigil,
                  delta_name, graph_name, outline_name, delims.open_prefix);
    } else {
        sb_printf(&hdr, "@FMT v1 ln=%s dedup=%s dict=%s delta=%s graph=%s outline=%s delim=%s\n",
                  ln_mode_name(opts->ln_mode), dedup_name, dict_name,
                  delta_name, graph_name, outline_name, delims.open_prefix);
    }
    if (!opts->no_legend) {
        sb_append_cstr(&hdr,
                       "# Legend: F<id>=file, L<n>=1-based original line, =DUP F<id>=byte-identical copy,\n"
                       "# F<a>>F<b>=dependency edge in @GRAPH, OUTLINE=signatures only.\n");
        if (has_blocks || has_dict) {
            sb_append_cstr(&hdr,
                           "# @U B<id>=expand block from @DEFS, sigil<n>=expand literal from @DIC.\n");
        }
        if (counts.n_delta > 0) {
            sb_append_cstr(&hdr,
                           "# =DELTA F<id>=reconstruct from F<id> via unified diff hunks.\n");
        }
    }

    size_t body_tokens = estimate_tokens(body.data, body.len);
    size_t pre_hdr_tokens = estimate_tokens(hdr.data, hdr.len);
    size_t meta_guess = pre_hdr_tokens + body_tokens + 18;
    int64_t saved_pct = calc_saved_pct(counts.raw_tokens, meta_guess);

    if (escalated_label != NULL) {
        sb_printf(&hdr,
                  "@META root=%s files=%zu text=%zu dup=%zu bin=%zu skipped=%zu "
                  "level=%d est_tokens=%zu saved=%lld%% escalated=%s\n",
                  meta_root(opts), counts.total_files, counts.n_text, counts.n_dup,
                  counts.n_bin, counts.n_skip, opts->level, meta_guess,
                  (long long)saved_pct, escalated_label);
    } else {
        sb_printf(&hdr,
                  "@META root=%s files=%zu text=%zu dup=%zu bin=%zu skipped=%zu "
                  "level=%d est_tokens=%zu saved=%lld%%\n",
                  meta_root(opts), counts.total_files, counts.n_text, counts.n_dup,
                  counts.n_bin, counts.n_skip, opts->level, meta_guess,
                  (long long)saved_pct);
    }

    counts.out_bytes = hdr.len + body.len;
    counts.out_tokens = estimate_tokens(hdr.data, hdr.len) + body_tokens;

    out_buf->len = 0;
    sb_append(out_buf, hdr.data, hdr.len);
    sb_append(out_buf, body.data, body.len);
    *out_stats = counts;

    emit_buf_free(&hdr);
    emit_buf_free(&body);
    delims_free(&delims);
}

static void emit_classic_lines(FILE *out, const File_Entry *entry, Ln_Mode ln_mode)
{
    bool in_run = false;

    for (size_t i = 0; i < entry->line_count; i += 1) {
        const Line_Rec *rec = &entry->lines[i];
        if (rec->omitted) {
            in_run = false;
            continue;
        }
        if (ln_mode == LN_EVERY) {
            fprintf(out, "%zu|", rec->orig_line);
        } else if (ln_mode == LN_BLOCK) {
            if (!in_run) {
                fprintf(out, "@L%zu\n", rec->orig_line);
                in_run = true;
            }
        }
        if (rec->len > 0) {
            fwrite(entry->norm_buf + rec->offset, 1, rec->len, out);
        }
        fputc('\n', out);
    }
}

static int emit_classic_mode(FILE *out, const File_List *files, const Options *opts)
{
    static const char banner[] = "=====================================================";
    Emit_Stats counts = count_entries(files);
    Emit_Buf measure = {0};

    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *entry = &files->items[i];
        if (entry->kind == FK_SKIP_LARGE || entry->kind == FK_SKIP_ERR) {
            continue;
        }

        if (opts->stats) {
            sb_printf(&measure, "\n%s\nFILE: %s\n%s\n\n", banner, entry->path, banner);
            if (entry->kind == FK_BINARY) {
                sb_printf(&measure, "[Binary file skipped: %s]\n", entry->path);
            } else if (entry->raw_lines == 0) {
                sb_putc(&measure, '\n');
            } else {
                sb_emit_lines(&measure, entry, opts->ln_mode, NULL);
                sb_putc(&measure, '\n');
            }
        }

        fprintf(out, "\n%s\nFILE: %s\n%s\n\n", banner, entry->path, banner);
        if (entry->kind == FK_BINARY) {
            fprintf(out, "[Binary file skipped: %s]\n", entry->path);
        } else if (entry->raw_lines == 0) {
            fputc('\n', out);
        } else {
            emit_classic_lines(out, entry, opts->ln_mode);
            fputc('\n', out);
        }

        if (ferror(out)) {
            emit_buf_free(&measure);
            return 1;
        }
    }

    if (fflush(out) != 0 || ferror(out)) {
        emit_buf_free(&measure);
        return 1;
    }

    if (opts->stats) {
        counts.out_bytes = measure.len;
        counts.out_tokens = estimate_tokens(measure.data, measure.len);
        emit_print_stats(&counts);
    }
    emit_buf_free(&measure);
    return 0;
}

int emit_output(FILE *out, const File_List *files, const Block_List *blocks,
                const Dict_List *dict, const Options *opts)
{
    if (opts->fmt_mode == FMT_CLASSIC) {
        return emit_classic_mode(out, files, opts);
    }

    Emit_Buf buf = {0};
    Emit_Stats stats = {0};
    emit_render_ai(files, blocks, dict, opts, NULL, &buf, &stats);
    int rc = emit_write_buf(out, &buf);
    if (opts->stats) {
        emit_print_stats(&stats);
    }
    emit_buf_free(&buf);
    return rc;
}

int emit_diff_output(FILE *out, const char *ref, const char *diff_data,
                     size_t diff_len, const Options *opts)
{
    size_t diff_tokens = estimate_tokens(diff_data, diff_len);

    if (opts->fmt_mode == FMT_CLASSIC) {
        if (diff_len > 0 && fwrite(diff_data, 1, diff_len, out) != diff_len) {
            return 1;
        }
        if (fflush(out) != 0 || ferror(out)) {
            return 1;
        }
        if (opts->stats) {
            fprintf(stderr, "stats: mode=diff bytes=%zu est_tokens=%zu\n",
                    diff_len, diff_tokens);
        }
        return 0;
    }

    Emit_Buf buf = {0};
    const char *ref_name = "HEAD";
    if (ref != NULL && ref[0] != '\0') {
        ref_name = ref;
    }
    sb_printf(&buf, "@FMT v1 mode=diff ref=%s\n", ref_name);
    if (!opts->no_legend) {
        sb_append_cstr(&buf, "# Legend: unified git diff hunks (-removed, +added, @@ hunk header).\n");
    }
    sb_printf(&buf, "@META root=%s bytes=%zu est_tokens=%zu\n",
              meta_root(opts), diff_len, diff_tokens + 16);
    sb_append_cstr(&buf, "\n@DIFF\n");
    sb_append(&buf, diff_data, diff_len);

    int rc = emit_write_buf(out, &buf);
    if (opts->stats) {
        size_t out_tok = estimate_tokens(buf.data, buf.len);
        fprintf(stderr, "stats: mode=diff raw_bytes=%zu out_bytes=%zu est_tokens=%zu\n",
                diff_len, buf.len, out_tok);
    }
    emit_buf_free(&buf);
    return rc;
}
