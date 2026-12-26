#include "common.h"
#include "decode.h"
#include "dedup.h"
#include "delta.h"
#include "emit.h"
#include "graph.h"
#include "outline.h"
#include "proc.h"
#include "sniff.h"
#include "strip.h"
#include "tokens.h"
#include "walk.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

typedef enum {
    ARG_MODE_INC = 0,
    ARG_MODE_EXC,
    ARG_MODE_FOCUS,
} Arg_Mode;

typedef struct {
    File_Kind kind;
    char     *norm_buf;
    size_t    norm_len;
    Line_Rec *lines;
    size_t    line_count;
} File_Snapshot;

static void print_usage(FILE *out)
{
    fputs(
        "usage: catdirt [-i <paths...>] [-x <globs...>] [options]\n"
        "\n"
        "Selection:\n"
        "  -i <path...>          Include files/dirs (default: .)\n"
        "  -x <glob...>          Exclude paths/globs (dir/, **/name, ext globs)\n"
        "  --gitignore           Respect .gitignore (default on inside git repo)\n"
        "  --no-gitignore        Disable .gitignore filtering\n"
        "  --changed             Include only git-modified/untracked files\n"
        "  --diff [ref]          Emit git unified diff hunks (--diff=<ref> also ok)\n"
        "  --max-size <bytes>    Skip files larger than limit (default: 512K; K/M/G ok)\n"
        "  --follow-symlinks     Follow symlinks (cycle-guarded by dev, ino)\n"
        "  --skip-ext <a,b,c>    Skip extensions (e.g. lock,min.js,map)\n"
        "\n"
        "Formatting:\n"
        "  --ln <mode>           every (default in ai), block (@L120), none\n"
        "  --fmt <mode>          ai (default compact), classic (old ==== banners)\n"
        "  --graph               Emit @GRAPH dependency edges (default on in ai)\n"
        "  --no-graph            Disable @GRAPH emission\n"
        "  --outline             Emit signatures only (C/JS/Py/Go/Rust/SQL/Sh)\n"
        "  --focus <path...>     Full body for listed files; --outline for others\n"
        "\n"
        "Compression:\n"
        "  --level <0-3>         0=raw, 1=headers+dedup-files (default),\n"
        "                        2=+dedup-blocks+dict (lossless), 3=+trim+squeeze+tab+strip\n"
        "  --dedup-files         Collapse identical files to =DUP F<id> (default on in ai)\n"
        "  --no-dedup-files      Disable exact file deduplication\n"
        "  --dedup-blocks        Extract repeated >=3-line blocks (>=100B) into @DEFS\n"
        "  --dict                Replace frequent literals (>=24 chars, >=3 hits)\n"
        "  --delta               Emit unified diff against >=70%% similar file\n"
        "  --trim-right          Strip trailing spaces and CR (\\r\\n -> \\n)\n"
        "  --squeeze-blank       Collapse blank line runs (orig line numbers kept)\n"
        "  --collapse-ws         Collapse internal alignment spaces outside strings\n"
        "  --indent <keep|tab>   Convert leading indent unit to tab\n"
        "  --strip-comments      Language-aware comment removal (orig line numbers kept)\n"
        "  --max-tokens <N>      Auto-escalate compression until est_tokens <= N\n"
        "  --no-legend           Omit @FMT legend line\n"
        "  --stats               Print counts, bytes, est. tokens, savings %% to stderr\n"
        "\n"
        "Output & Tools:\n"
        "  --copy                Pipe output to wl-copy via fork/execvp\n"
        "  --tar-zst <file>      Write tar + zstd -T0 -9 archive + .MANIFEST.txt\n"
        "  --decode              Reconstruct & verify ai-mode stream from stdin\n"
        "  -h, --help            Show this help\n",
        out
    );
}

static int output_rendered_buf(const Options *opts, const Emit_Buf *out_buf)
{
    if (opts->copy) {
        static const char *const wl_argv[] = { "wl-copy", NULL };
        if (proc_pipe_stdin(wl_argv, out_buf->data, out_buf->len) != 0) {
            fprintf(stderr, "catdirt: wl-copy failed\n");
            return 1;
        }
        fprintf(stderr, "copied: %zu bytes to wl-copy\n", out_buf->len);
        return 0;
    }
    return emit_write_buf(stdout, out_buf);
}

static void apply_level_defaults(Options *opts, int level)
{
    opts->level = level;
    if (level == 0) {
        if (!opts->ln_explicit) {
            opts->ln_mode = LN_NONE;
        }
        if (!opts->graph_explicit) {
            opts->graph = false;
        }
        if (!opts->dedup_files_explicit) {
            opts->dedup_files = false;
        }
    } else if (level >= 1) {
        if (!opts->dedup_files_explicit) {
            opts->dedup_files = true;
        }
        if (level >= 2) {
            opts->dedup_blocks = true;
            opts->dict = true;
        }
        if (level >= 3) {
            opts->trim_right = true;
            opts->squeeze_blank = true;
            opts->collapse_ws = true;
            opts->indent_mode = INDENT_TAB;
            opts->strip_comments = true;
        }
    }
}

static bool match_flag_val(int argc, char **argv, int *idx, const char *flag, const char **out_val)
{
    const char *arg = argv[*idx];
    size_t flen = strlen(flag);

    if (strcmp(arg, flag) == 0) {
        if (*idx + 1 >= argc) {
            fprintf(stderr, "catdirt: missing value for %s\n", flag);
            *out_val = NULL;
            return true;
        }
        *idx += 1;
        *out_val = argv[*idx];
        return true;
    }

    if (strncmp(arg, flag, flen) == 0 && arg[flen] == '=') {
        *out_val = arg + flen + 1;
        return true;
    }

    return false;
}

static bool parse_size(const char *s, size_t *out)
{
    if (s == NULL || s[0] == '\0' || s[0] == '-' || s[0] == '+') {
        return false;
    }

    errno = 0;
    char *end = NULL;
    unsigned long long val = strtoull(s, &end, 10);
    if (errno != 0 || end == s) {
        return false;
    }

    unsigned long long mult = 1;
    if (end[0] != '\0') {
        if (end[1] != '\0') {
            return false;
        }
        if (end[0] == 'K' || end[0] == 'k') {
            mult = 1024ULL;
        } else if (end[0] == 'M' || end[0] == 'm') {
            mult = 1024ULL * 1024ULL;
        } else if (end[0] == 'G' || end[0] == 'g') {
            mult = 1024ULL * 1024ULL * 1024ULL;
        } else {
            return false;
        }
    }

    if (val > (unsigned long long)SIZE_MAX / mult) {
        return false;
    }
    *out = (size_t)(val * mult);
    return true;
}

static void add_skip_exts(Str_List *list, const char *csv)
{
    const char *p = csv;
    for (;;) {
        const char *comma = strchr(p, ',');
        size_t len = 0;
        if (comma != NULL) {
            len = (size_t)(comma - p);
        } else {
            len = strlen(p);
        }

        const char *start = p;
        if (len > 0 && start[0] == '.') {
            start += 1;
            len -= 1;
        }
        if (len > 0) {
            str_list_push(list, xstrndup(start, len));
        }

        if (comma == NULL) {
            break;
        }
        p = comma + 1;
    }
}

static bool parse_ln_mode(const char *val, Ln_Mode *out)
{
    if (strcmp(val, "every") == 0) {
        *out = LN_EVERY;
        return true;
    }
    if (strcmp(val, "block") == 0) {
        *out = LN_BLOCK;
        return true;
    }
    if (strcmp(val, "none") == 0) {
        *out = LN_NONE;
        return true;
    }
    return false;
}

static bool parse_fmt_mode(const char *val, Fmt_Mode *out)
{
    if (strcmp(val, "ai") == 0) {
        *out = FMT_AI;
        return true;
    }
    if (strcmp(val, "classic") == 0) {
        *out = FMT_CLASSIC;
        return true;
    }
    return false;
}

static bool is_existing_dir(const char *path)
{
    struct stat st;
    if (stat(path, &st) != 0) {
        return false;
    }
    return S_ISDIR(st.st_mode);
}

static int parse_args(int argc, char **argv, Options *opts, bool *show_help)
{
    Arg_Mode mode = ARG_MODE_INC;
    bool end_of_flags = false;
    *show_help = false;

    for (int i = 1; i < argc; i += 1) {
        const char *arg = argv[i];

        if (!end_of_flags && strcmp(arg, "--") == 0) {
            end_of_flags = true;
            continue;
        }

        if (!end_of_flags) {
            if (strcmp(arg, "-h") == 0 || strcmp(arg, "--help") == 0) {
                *show_help = true;
                return 0;
            }
            if (strcmp(arg, "-i") == 0) {
                mode = ARG_MODE_INC;
                continue;
            }
            if (strcmp(arg, "-x") == 0) {
                mode = ARG_MODE_EXC;
                continue;
            }
            if (strcmp(arg, "--focus") == 0) {
                mode = ARG_MODE_FOCUS;
                continue;
            }
            if (strcmp(arg, "--gitignore") == 0) {
                opts->gitignore = true;
                opts->gitignore_explicit = true;
                continue;
            }
            if (strcmp(arg, "--no-gitignore") == 0) {
                opts->gitignore = false;
                opts->gitignore_explicit = true;
                continue;
            }
            if (strcmp(arg, "--changed") == 0) {
                opts->changed = true;
                continue;
            }
            if (strcmp(arg, "--diff") == 0) {
                opts->diff_mode = true;
                if (i + 1 < argc) {
                    const char *next = argv[i + 1];
                    size_t nlen = strlen(next);
                    bool looks_like_path = (nlen > 0 && next[nlen - 1] == '/') ||
                                           is_existing_dir(next);
                    if (next[0] != '-' && !looks_like_path) {
                        free(opts->diff_ref);
                        opts->diff_ref = xstrdup(next);
                        i += 1;
                    }
                }
                continue;
            }
            if (strncmp(arg, "--diff=", 7) == 0) {
                opts->diff_mode = true;
                free(opts->diff_ref);
                opts->diff_ref = xstrdup(arg + 7);
                continue;
            }
            if (strcmp(arg, "--graph") == 0) {
                opts->graph = true;
                opts->graph_explicit = true;
                continue;
            }
            if (strcmp(arg, "--no-graph") == 0) {
                opts->graph = false;
                opts->graph_explicit = true;
                continue;
            }
            if (strcmp(arg, "--outline") == 0) {
                opts->outline = true;
                continue;
            }
            if (strcmp(arg, "--follow-symlinks") == 0) {
                opts->follow_symlinks = true;
                continue;
            }
            if (strcmp(arg, "--dedup-files") == 0) {
                opts->dedup_files = true;
                opts->dedup_files_explicit = true;
                continue;
            }
            if (strcmp(arg, "--no-dedup-files") == 0) {
                opts->dedup_files = false;
                opts->dedup_files_explicit = true;
                continue;
            }
            if (strcmp(arg, "--stats") == 0) {
                opts->stats = true;
                continue;
            }
            if (strcmp(arg, "--no-legend") == 0) {
                opts->no_legend = true;
                continue;
            }
            if (strcmp(arg, "--copy") == 0) {
                opts->copy = true;
                continue;
            }
            if (strcmp(arg, "--decode") == 0) {
                opts->decode_mode = true;
                continue;
            }
            if (strcmp(arg, "--dedup-blocks") == 0) {
                opts->dedup_blocks = true;
                continue;
            }
            if (strcmp(arg, "--dict") == 0) {
                opts->dict = true;
                continue;
            }
            if (strcmp(arg, "--delta") == 0) {
                opts->delta = true;
                continue;
            }
            if (strcmp(arg, "--trim-right") == 0) {
                opts->trim_right = true;
                continue;
            }
            if (strcmp(arg, "--squeeze-blank") == 0) {
                opts->squeeze_blank = true;
                continue;
            }
            if (strcmp(arg, "--collapse-ws") == 0) {
                opts->collapse_ws = true;
                continue;
            }
            if (strcmp(arg, "--strip-comments") == 0) {
                opts->strip_comments = true;
                continue;
            }
            if (strncmp(arg, "--focus=", 8) == 0) {
                const char *fv = arg + 8;
                if (fv[0] == '\0') {
                    fprintf(stderr, "catdirt: empty --focus value\n");
                    return 2;
                }
                str_list_push(&opts->focus, xstrdup(fv));
                continue;
            }

            const char *val = NULL;
            if (match_flag_val(argc, argv, &i, "--max-size", &val)) {
                if (val == NULL || !parse_size(val, &opts->max_size)) {
                    fprintf(stderr, "catdirt: invalid --max-size value\n");
                    return 2;
                }
                continue;
            }
            if (match_flag_val(argc, argv, &i, "--max-tokens", &val)) {
                if (val == NULL || !parse_size(val, &opts->max_tokens) || opts->max_tokens == 0) {
                    fprintf(stderr, "catdirt: invalid --max-tokens value\n");
                    return 2;
                }
                continue;
            }
            if (match_flag_val(argc, argv, &i, "--skip-ext", &val)) {
                if (val == NULL) {
                    return 2;
                }
                add_skip_exts(&opts->skip_exts, val);
                continue;
            }
            if (match_flag_val(argc, argv, &i, "--ln", &val)) {
                if (val == NULL || !parse_ln_mode(val, &opts->ln_mode)) {
                    fprintf(stderr, "catdirt: invalid --ln value (use every|block|none)\n");
                    return 2;
                }
                opts->ln_explicit = true;
                continue;
            }
            if (match_flag_val(argc, argv, &i, "--level", &val)) {
                if (val == NULL || val[0] < '0' || val[0] > '3' || val[1] != '\0') {
                    fprintf(stderr, "catdirt: invalid --level value (use 0|1|2|3)\n");
                    return 2;
                }
                opts->level = val[0] - '0';
                opts->level_explicit = true;
                continue;
            }
            if (match_flag_val(argc, argv, &i, "--indent", &val)) {
                if (val == NULL) {
                    return 2;
                }
                if (strcmp(val, "keep") == 0) {
                    opts->indent_mode = INDENT_KEEP;
                } else if (strcmp(val, "tab") == 0) {
                    opts->indent_mode = INDENT_TAB;
                } else {
                    fprintf(stderr, "catdirt: invalid --indent value (use keep|tab)\n");
                    return 2;
                }
                continue;
            }
            if (match_flag_val(argc, argv, &i, "--tar-zst", &val)) {
                if (val == NULL || val[0] == '\0') {
                    fprintf(stderr, "catdirt: invalid --tar-zst path\n");
                    return 2;
                }
                free(opts->tar_zst_path);
                opts->tar_zst_path = xstrdup(val);
                continue;
            }
            if (match_flag_val(argc, argv, &i, "--fmt", &val)) {
                if (val == NULL || !parse_fmt_mode(val, &opts->fmt_mode)) {
                    fprintf(stderr, "catdirt: invalid --fmt value (use ai|classic)\n");
                    return 2;
                }
                continue;
            }

            if (arg[0] == '-' && arg[1] != '\0') {
                fprintf(stderr, "catdirt: unknown option: %s\n", arg);
                return 2;
            }
        }

        if (mode == ARG_MODE_EXC) {
            str_list_push(&opts->excludes, xstrdup(arg));
        } else if (mode == ARG_MODE_FOCUS) {
            str_list_push(&opts->focus, xstrdup(arg));
        } else {
            str_list_push(&opts->includes, xstrdup(arg));
        }
    }

    if (opts->includes.count == 0) {
        str_list_push(&opts->includes, xstrdup("."));
    }
    if (!opts->ln_explicit && opts->fmt_mode == FMT_CLASSIC) {
        opts->ln_mode = LN_NONE;
    }
    if (!opts->dedup_files_explicit && opts->fmt_mode == FMT_CLASSIC) {
        opts->dedup_files = false;
    }
    if (!opts->graph_explicit && opts->fmt_mode == FMT_CLASSIC) {
        opts->graph = false;
    }
    if (opts->fmt_mode == FMT_AI && opts->level_explicit) {
        apply_level_defaults(opts, opts->level);
    }

    return 0;
}

static void mark_focused_files(File_List *files, const Str_List *focus_list)
{
    if (focus_list->count == 0) {
        return;
    }

    for (size_t f = 0; f < focus_list->count; f += 1) {
        char *norm = normalize_path(focus_list->items[f]);
        size_t nlen = strlen(norm);
        bool has_slash = (strchr(norm, '/') != NULL);

        for (size_t i = 0; i < files->count; i += 1) {
            File_Entry *e = &files->items[i];
            size_t plen = strlen(e->path);
            if (strcmp(e->path, norm) == 0) {
                e->focused = true;
            } else if (plen > nlen &&
                       memcmp(e->path, norm, nlen) == 0 &&
                       e->path[nlen] == '/') {
                e->focused = true;
            } else if (!has_slash && plen > nlen + 1 &&
                       e->path[plen - nlen - 1] == '/' &&
                       strcmp(e->path + plen - nlen, norm) == 0) {
                e->focused = true;
            }
        }
        free(norm);
    }
}

static File_Snapshot *snapshots_take(const File_List *files)
{
    if (files->count == 0) {
        return NULL;
    }
    File_Snapshot *snaps = xcalloc(files->count, sizeof(File_Snapshot));
    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *e = &files->items[i];
        snaps[i].kind = e->kind;
        if (e->kind != FK_TEXT) {
            continue;
        }
        if (e->norm_buf != NULL) {
            snaps[i].norm_buf = xmalloc(e->norm_len + 1);
            if (e->norm_len > 0) {
                memcpy(snaps[i].norm_buf, e->norm_buf, e->norm_len);
            }
            snaps[i].norm_buf[e->norm_len] = '\0';
            snaps[i].norm_len = e->norm_len;
        }
        if (e->line_count > 0) {
            snaps[i].lines = xmalloc(e->line_count * sizeof(Line_Rec));
            memcpy(snaps[i].lines, e->lines, e->line_count * sizeof(Line_Rec));
            snaps[i].line_count = e->line_count;
        }
    }
    return snaps;
}

static void snapshots_restore(File_List *files, const File_Snapshot *snaps)
{
    for (size_t i = 0; i < files->count; i += 1) {
        File_Entry *e = &files->items[i];
        if (snaps[i].kind != FK_TEXT) {
            continue;
        }
        e->kind = FK_TEXT;
        e->delta_of = 0;
        free(e->delta_text);
        e->delta_text = NULL;
        e->delta_len = 0;
        free(e->norm_buf);
        free(e->lines);
        e->norm_buf = NULL;
        e->norm_len = 0;
        e->lines = NULL;
        e->line_count = 0;

        if (snaps[i].norm_buf != NULL) {
            e->norm_buf = xmalloc(snaps[i].norm_len + 1);
            if (snaps[i].norm_len > 0) {
                memcpy(e->norm_buf, snaps[i].norm_buf, snaps[i].norm_len);
            }
            e->norm_buf[snaps[i].norm_len] = '\0';
            e->norm_len = snaps[i].norm_len;
        }
        if (snaps[i].line_count > 0) {
            e->lines = xmalloc(snaps[i].line_count * sizeof(Line_Rec));
            memcpy(e->lines, snaps[i].lines, snaps[i].line_count * sizeof(Line_Rec));
            e->line_count = snaps[i].line_count;
        }
    }
}

static void snapshots_free(File_Snapshot *snaps, size_t count)
{
    if (snaps == NULL) {
        return;
    }
    for (size_t i = 0; i < count; i += 1) {
        free(snaps[i].norm_buf);
        free(snaps[i].lines);
    }
    free(snaps);
}

static bool *build_skip_outline_mask(const File_List *files, const Options *opts)
{
    if (files->count == 0 || (!opts->outline && opts->focus.count == 0)) {
        return NULL;
    }
    bool *mask = xcalloc(files->count, sizeof(bool));
    for (size_t i = 0; i < files->count; i += 1) {
        if (opts->focus.count > 0) {
            mask[i] = !files->items[i].focused;
        } else {
            mask[i] = opts->outline;
        }
    }
    return mask;
}

static char *filter_git_diff_excludes(const char *data, size_t len, const Options *opts,
                                      size_t *out_len)
{
    if (opts->excludes.count == 0 || len == 0) {
        char *copy = xstrndup(data, len);
        *out_len = len;
        return copy;
    }

    Emit_Buf filtered = {0};
    bool keep_section = true;
    size_t pos = 0;

    while (pos < len) {
        size_t line_end = pos;
        while (line_end < len && data[line_end] != '\n') {
            line_end += 1;
        }
        size_t seg_len = line_end - pos;
        if (line_end < len) {
            seg_len += 1;
        }

        if (seg_len >= 13 && memcmp(data + pos, "diff --git a/", 13) == 0) {
            const char *hdr = data + pos + 13;
            size_t hdr_len = (line_end - pos) - 13;
            const char *sep = NULL;
            for (size_t k = 0; k + 3 <= hdr_len; k += 1) {
                if (memcmp(hdr + k, " b/", 3) == 0) {
                    sep = hdr + k;
                    break;
                }
            }
            if (sep != NULL) {
                char *p_a = xstrndup(hdr, (size_t)(sep - hdr));
                char *p_b = xstrndup(sep + 3, (size_t)((hdr + hdr_len) - (sep + 3)));
                keep_section = !(walk_path_excluded(opts, p_a) && walk_path_excluded(opts, p_b));
                free(p_a);
                free(p_b);
            } else {
                keep_section = true;
            }
        }

        if (keep_section) {
            size_t need = filtered.len + seg_len + 1;
            if (need > filtered.cap) {
                size_t new_cap = 4096;
                if (filtered.cap > 0) {
                    new_cap = filtered.cap;
                }
                while (new_cap < need) {
                    new_cap *= 2;
                }
                filtered.data = xrealloc(filtered.data, new_cap);
                filtered.cap = new_cap;
            }
            memcpy(filtered.data + filtered.len, data + pos, seg_len);
            filtered.len += seg_len;
            filtered.data[filtered.len] = '\0';
        }

        pos = line_end + 1;
    }

    if (filtered.data == NULL) {
        filtered.data = xcalloc(1, 1);
    }
    *out_len = filtered.len;
    return filtered.data;
}

static int run_diff_mode(const Options *opts)
{
    if (!git_in_repo()) {
        fprintf(stderr, "catdirt: --diff requires a git repository\n");
        return 2;
    }

    Proc_Out diff_out = {0};
    if (git_diff_text(opts->diff_ref, &opts->includes, &diff_out) != 0) {
        fprintf(stderr, "catdirt: git diff failed\n");
        proc_out_free(&diff_out);
        return 1;
    }

    size_t flen = 0;
    char *filtered = filter_git_diff_excludes(diff_out.data, diff_out.len, opts, &flen);
    proc_out_free(&diff_out);

    int rc = 0;
    if (opts->copy) {
        static const char *const wl_argv[] = { "wl-copy", NULL };
        if (proc_pipe_stdin(wl_argv, filtered, flen) != 0) {
            fprintf(stderr, "catdirt: wl-copy failed\n");
            rc = 1;
        } else {
            fprintf(stderr, "copied: %zu bytes to wl-copy\n", flen);
        }
    } else {
        rc = emit_diff_output(stdout, opts->diff_ref, filtered, flen, opts);
    }
    free(filtered);
    return rc;
}

static void run_ai_pipeline_once(File_List *files, const Options *opts,
                                 const File_Snapshot *snaps, bool restore,
                                 bool outlines_ready, const char *escalated_label,
                                 Emit_Buf *out_buf, Emit_Stats *out_stats)
{
    if (restore && snaps != NULL) {
        snapshots_restore(files, snaps);
    }

    if ((opts->outline || opts->focus.count > 0) && !outlines_ready) {
        mark_focused_files(files, &opts->focus);
        outline_build_all(files);
    }

    bool *skip_outline = build_skip_outline_mask(files, opts);
    Block_List blocks = {0};
    Dict_List dict = {0};

    strip_apply_all(files, opts);
    if (opts->delta) {
        delta_build(files, skip_outline);
    }
    if (opts->dedup_blocks) {
        dedup_blocks(files, skip_outline, opts->ln_mode, &blocks);
    }
    if (opts->dict) {
        dict_build(files, skip_outline, &blocks, &dict);
    }

    emit_render_ai(files, &blocks, &dict, opts, escalated_label, out_buf, out_stats);

    free(skip_outline);
    dict_list_free(&dict);
    block_list_free(&blocks);
}

int main(int argc, char **argv)
{
    Options opts;
    options_init(&opts);

    bool show_help = false;
    int rc = parse_args(argc, argv, &opts, &show_help);
    if (rc != 0) {
        options_free(&opts);
        return rc;
    }
    if (show_help) {
        print_usage(stdout);
        options_free(&opts);
        return 0;
    }

    if (opts.decode_mode) {
        if (opts.tar_zst_path != NULL) {
            fprintf(stderr, "catdirt: --decode cannot be combined with --tar-zst\n");
            options_free(&opts);
            return 2;
        }
        int dec_rc = decode_stream(stdin, stdout, opts.stats);
        options_free(&opts);
        return dec_rc;
    }
    if (opts.diff_mode) {
        int diff_rc = run_diff_mode(&opts);
        options_free(&opts);
        return diff_rc;
    }

    File_List files = {0};
    bool in_git = git_in_repo();

    if (opts.changed) {
        if (!in_git) {
            fprintf(stderr, "catdirt: --changed requires a git repository\n");
            options_free(&opts);
            return 2;
        }
        Str_List git_paths = {0};
        if (git_list_changed(&opts.includes, &git_paths) != 0) {
            fprintf(stderr, "catdirt: git changed-file scan failed\n");
            str_list_free(&git_paths);
            options_free(&opts);
            return 1;
        }
        walk_collect_from_paths(&opts, &git_paths, true, &files);
        str_list_free(&git_paths);
    } else if (opts.gitignore && in_git) {
        Str_List git_paths = {0};
        if (git_list_files(&opts.includes, &git_paths) == 0) {
            walk_collect_from_paths(&opts, &git_paths, true, &files);
        } else {
            fprintf(stderr, "catdirt: warning: git ls-files failed, falling back to walk\n");
            walk_collect(&opts, &files);
        }
        str_list_free(&git_paths);
    } else {
        if (opts.gitignore_explicit && opts.gitignore && !in_git) {
            fprintf(stderr, "catdirt: warning: --gitignore ignored outside git repo\n");
        }
        walk_collect(&opts, &files);
    }

    for (size_t i = 0; i < files.count; i += 1) {
        sniff_and_load(&files.items[i], &opts);
        if (files.items[i].kind == FK_TEXT) {
            files.items[i].raw_tokens = estimate_tokens(files.items[i].norm_buf,
                                                        files.items[i].norm_len);
        }
    }

    if (opts.tar_zst_path != NULL) {
        size_t zst_bytes = 0;
        int zrc = proc_tar_zst(opts.tar_zst_path, &files, &zst_bytes);
        file_list_free(&files);
        options_free(&opts);
        if (zrc != 0) {
            return 1;
        }
        return 0;
    }

    if (opts.fmt_mode == FMT_CLASSIC) {
        int emit_rc = emit_output(stdout, &files, NULL, NULL, &opts);
        file_list_free(&files);
        options_free(&opts);
        return emit_rc;
    }

    if (opts.graph) {
        graph_build(&files);
    }

    bool outlines_ready = false;
    if (opts.outline || opts.focus.count > 0) {
        mark_focused_files(&files, &opts.focus);
        outline_build_all(&files);
        outlines_ready = true;
    }

    if (opts.dedup_files) {
        dedup_exact_files(&files);
    }

    if (opts.max_tokens == 0) {
        Emit_Buf out_buf = {0};
        Emit_Stats stats = {0};
        run_ai_pipeline_once(&files, &opts, NULL, false, outlines_ready, NULL, &out_buf, &stats);
        int emit_rc = output_rendered_buf(&opts, &out_buf);
        if (opts.stats) {
            emit_print_stats(&stats);
        }
        emit_buf_free(&out_buf);
        file_list_free(&files);
        options_free(&opts);
        return emit_rc;
    }

    /* Auto-escalation loop for --max-tokens N. */
    File_Snapshot *snaps  = snapshots_take(&files);
    Emit_Buf out_buf      = {0};
    Emit_Stats stats      = {0};
    const char *escalated = NULL;

    run_ai_pipeline_once(&files, &opts, snaps, false, outlines_ready, NULL, &out_buf, &stats);

    if (stats.out_tokens > opts.max_tokens && (!opts.dedup_blocks || !opts.dict)) {
        opts.dedup_blocks = true;
        opts.dict = true;
        if (opts.level < 2) {
            opts.level = 2;
        }
        escalated = "level2";
        run_ai_pipeline_once(&files, &opts, snaps, true, outlines_ready, escalated, &out_buf, &stats);
    }

    if (stats.out_tokens > opts.max_tokens &&
        (!opts.strip_comments || !opts.trim_right || !opts.squeeze_blank || !opts.collapse_ws)) {
        opts.strip_comments = true;
        opts.trim_right     = true;
        opts.squeeze_blank  = true;
        opts.collapse_ws    = true;
        if (opts.level < 3) {
            opts.level = 3;
        }
        escalated = "strip";
        run_ai_pipeline_once(&files, &opts, snaps, true, outlines_ready, escalated, &out_buf, &stats);
    }

    if (stats.out_tokens > opts.max_tokens && opts.indent_mode != INDENT_TAB) {
        opts.indent_mode = INDENT_TAB;
        opts.level = 3;
        escalated = "tab";
        run_ai_pipeline_once(&files, &opts, snaps, true, outlines_ready, escalated, &out_buf, &stats);
    }

    if (stats.out_tokens > opts.max_tokens && !opts.outline) {
        if (!outlines_ready) {
            snapshots_restore(&files, snaps);
            mark_focused_files(&files, &opts.focus);
            outline_build_all(&files);
            outlines_ready = true;
        }
        opts.outline = true;
        escalated = "outline";
        run_ai_pipeline_once(&files, &opts, snaps, true, outlines_ready, escalated, &out_buf, &stats);
    }

    if (stats.out_tokens > opts.max_tokens) {
        fprintf(stderr,
                "catdirt: warning: est_tokens=%zu exceeds --max-tokens=%zu after max escalation\n",
                stats.out_tokens, opts.max_tokens);
    }

    int emit_rc = output_rendered_buf(&opts, &out_buf);
    if (opts.stats) {
        emit_print_stats(&stats);
    }

    emit_buf_free(&out_buf);
    snapshots_free(snaps, files.count);
    file_list_free(&files);
    options_free(&opts);
    return emit_rc;
}
