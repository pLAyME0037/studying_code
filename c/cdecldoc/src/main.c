#include "cdecldoc.h"

#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static void print_usage(FILE *fp, const char *prog)
{
    fprintf(fp,
            "Usage: %s [options] <c_src_dir>\n"
            "Options:\n"
            "  -o, --out-dir <dir>       Output directory (default: docs)\n"
            "  -c, --calibre <file>      Combined Calibre output (.pdf, .docx, .epub, ...)\n"
            "      --html <file>         Write combined HTML book to path\n"
            "      --keep-html           Keep generated _calibre_book.html\n"
            "      --cdecl <bin>         Path to cdecl binary\n"
            "      --ebook-convert <bin> Path to Calibre ebook-convert binary\n"
            "  -w, --width <cols>        Column width (10..200, default: 45)\n"
            "      --tabstop <n>         Tab expansion width (1..16, default: 4)\n"
            "      --title <text>        Combined document title\n"
            "      --styled-md           Emit Times New Roman / Mono table in .md\n"
            "      --follow-symlinks     Follow directory/file symlinks\n"
            "  -v, --verbose             Verbose diagnostics\n"
            "  -h, --help                Show help\n",
            prog);
}

static int parse_size_arg(const char *s, size_t min_v, size_t max_v, size_t *out)
{
    char *endp = NULL;
    unsigned long val;

    if (s == NULL || s[0] == '\0') {
        return -1;
    }
    errno = 0;
    val = strtoul(s, &endp, 10);
    if (errno != 0 || endp == s || *endp != '\0') {
        return -1;
    }
    if (val < min_v || val > max_v) {
        return -1;
    }
    *out = (size_t)val;
    return 0;
}

static int is_header_path(const char *rel)
{
    size_t len = strlen(rel);
    return (len >= 2u && rel[len - 2u] == '.' && rel[len - 1u] == 'h');
}

int main(int argc, char **argv)
{
    DocConfig cfg;
    const char *ebook_bin_override = NULL;
    Buf cdecl_bin;
    Buf calibre_bin;
    Buf html_path;
    Buf html_book;
    Buf src_path;
    Buf out_path;
    Buf file_buf;
    Buf md_buf;
    StrVec rel_files;
    StrVec global_typedefs;
    CdeclCaps caps;
    int i;
    int need_html;
    int rc = 1;
    static const char *const cdecl_extra[] = {
        "/usr/local/bin/cdecl",
        "/opt/homebrew/bin/cdecl",
        "/usr/bin/cdecl",
        NULL
    };

    char_cls_init();
    signal(SIGPIPE, SIG_IGN);

    memset(&cfg, 0, sizeof(cfg));
    cfg.output_dir = "docs";
    cfg.title = "C Declaration Reference";
    cfg.col_width = CDECLDOC_DEFAULT_WIDTH;
    cfg.tabstop = CDECLDOC_DEFAULT_TABSTOP;

    for (i = 1; i < argc; i++) {
        const char *arg = argv[i];
        if (strcmp(arg, "-h") == 0 || strcmp(arg, "--help") == 0) {
            print_usage(stdout, argv[0]);
            return 0;
        } else if ((strcmp(arg, "-o") == 0 || strcmp(arg, "--out-dir") == 0) &&
                   i + 1 < argc) {
            cfg.output_dir = argv[++i];
        } else if ((strcmp(arg, "-c") == 0 || strcmp(arg, "--calibre") == 0) &&
                   i + 1 < argc) {
            cfg.calibre_out = argv[++i];
        } else if (strcmp(arg, "--html") == 0 && i + 1 < argc) {
            cfg.html_out = argv[++i];
        } else if (strcmp(arg, "--keep-html") == 0) {
            cfg.keep_html = 1;
        } else if (strcmp(arg, "--cdecl") == 0 && i + 1 < argc) {
            cfg.cdecl_bin = argv[++i];
        } else if (strcmp(arg, "--ebook-convert") == 0 && i + 1 < argc) {
            ebook_bin_override = argv[++i];
        } else if ((strcmp(arg, "-w") == 0 || strcmp(arg, "--width") == 0) &&
                   i + 1 < argc) {
            if (parse_size_arg(argv[++i], 10u, 200u, &cfg.col_width) != 0) {
                fprintf(stderr, "cdecldoc: invalid width (expected 10..200)\n");
                return 1;
            }
        } else if (strcmp(arg, "--tabstop") == 0 && i + 1 < argc) {
            if (parse_size_arg(argv[++i], 1u, 16u, &cfg.tabstop) != 0) {
                fprintf(stderr, "cdecldoc: invalid tabstop (expected 1..16)\n");
                return 1;
            }
        } else if (strcmp(arg, "--title") == 0 && i + 1 < argc) {
            cfg.title = argv[++i];
        } else if (strcmp(arg, "--styled-md") == 0) {
            cfg.styled_md = 1;
        } else if (strcmp(arg, "--follow-symlinks") == 0) {
            cfg.follow_symlinks = 1;
        } else if (strcmp(arg, "-v") == 0 || strcmp(arg, "--verbose") == 0) {
            cfg.verbose = 1;
        } else if (arg[0] == '-') {
            fprintf(stderr, "cdecldoc: unknown or incomplete option: %s\n", arg);
            print_usage(stderr, argv[0]);
            return 1;
        } else if (cfg.input_dir == NULL) {
            cfg.input_dir = arg;
        } else {
            fprintf(stderr, "cdecldoc: unexpected extra argument: %s\n", arg);
            return 1;
        }
    }

    if (cfg.input_dir == NULL) {
        print_usage(stderr, argv[0]);
        return 1;
    }

    if (cfg.calibre_out != NULL) {
        if (calibre_validate_output_path(cfg.calibre_out) != 0) {
            return 1;
        }
    }

    buf_init(&cdecl_bin);
    buf_init(&calibre_bin);
    buf_init(&html_path);
    buf_init(&html_book);
    buf_init(&src_path);
    buf_init(&out_path);
    buf_init(&file_buf);
    buf_init(&md_buf);
    strvec_init(&rel_files);
    strvec_init(&global_typedefs);
    memset(&caps, 0, sizeof(caps));

    if (cfg.calibre_out != NULL) {
        if (calibre_find_binary(ebook_bin_override, &calibre_bin) != 0) {
            fprintf(stderr,
                    "cdecldoc: Calibre 'ebook-convert' binary not found in PATH\n");
            goto cleanup;
        }
    }

    {
        const char *target = "cdecl";
        const char *const *extras = cdecl_extra;
        if (cfg.cdecl_bin != NULL) {
            target = cfg.cdecl_bin;
            extras = NULL;
        }
        if (find_executable_in_path(target, extras, &cdecl_bin) == 0) {
            if (cdecl_probe(cdecl_bin.data, &caps) != 0 && cfg.verbose) {
                fprintf(stderr, "cdecldoc: probe failed for %s; using built-in fallback\n",
                        cdecl_bin.data);
            }
        } else if (cfg.cdecl_bin != NULL) {
            fprintf(stderr, "cdecldoc: specified cdecl binary not executable: %s\n",
                    cfg.cdecl_bin);
            goto cleanup;
        } else if (cfg.verbose) {
            fprintf(stderr, "cdecldoc: 'cdecl' not found; using built-in fallback\n");
        }
    }

    if (cfg.verbose) {
        const char *cbin = "<none>";
        if (cdecl_bin.len > 0u) {
            cbin = cdecl_bin.data;
        }
        fprintf(stderr,
                "cdecldoc: cdecl=%s available=%d noprompt=%d typedef=%d param_names=%d\n",
                cbin, caps.available, caps.has_noprompt, caps.has_typedef,
                caps.has_param_names);
    }

    if (ensure_dir_exists(cfg.output_dir) != 0) {
        fprintf(stderr, "cdecldoc: cannot create output dir '%s': %s\n",
                cfg.output_dir, strerror(errno));
        goto cleanup;
    }

    if (walk_dir_c_tree(cfg.input_dir, cfg.output_dir, cfg.follow_symlinks,
                        &rel_files) != 0) {
        fprintf(stderr, "cdecldoc: failed to walk '%s': %s\n",
                cfg.input_dir, strerror(errno));
        goto cleanup;
    }

    /* Pass 1: collect project-wide typedefs if supported */
    if (caps.available && caps.has_typedef) {
        for (i = 0; (size_t)i < rel_files.count; i++) {
            if (!is_header_path(rel_files.items[i])) {
                continue;
            }
            buf_clear(&src_path);
            if (buf_append_str(&src_path, cfg.input_dir) != 0 ||
                buf_push_char(&src_path, '/') != 0 ||
                buf_append_str(&src_path, rel_files.items[i]) != 0) {
                goto cleanup;
            }
            if (read_file_all(src_path.data, &file_buf) == 0) {
                if (c_extract_items(file_buf.data, file_buf.len, NULL,
                                    &global_typedefs, &caps) != 0) {
                    goto cleanup;
                }
            }
        }
        if (c_sort_typedefs(&global_typedefs) != 0) {
            goto cleanup;
        }
    }

    need_html = (cfg.calibre_out != NULL || cfg.html_out != NULL);
    if (need_html) {
        if (render_html_book_begin(cfg.title, &html_book) != 0) {
            goto cleanup;
        }
    }

    /* Pass 2: parse, explain, render per-file .md, accumulate combined HTML */
    for (i = 0; (size_t)i < rel_files.count; i++) {
        const char *rel = rel_files.items[i];
        ItemVec items;

        itemvec_init(&items);
        buf_clear(&src_path);
        buf_clear(&out_path);
        if (buf_append_str(&src_path, cfg.input_dir) != 0 ||
            buf_push_char(&src_path, '/') != 0 ||
            buf_append_str(&src_path, rel) != 0 ||
            buf_append_str(&out_path, cfg.output_dir) != 0 ||
            buf_push_char(&out_path, '/') != 0 ||
            buf_append_str(&out_path, rel) != 0 ||
            buf_append_str(&out_path, ".md") != 0) {
            itemvec_free(&items);
            goto cleanup;
        }

        if (read_file_all(src_path.data, &file_buf) != 0) {
            fprintf(stderr, "cdecldoc: failed reading '%s': %s\n",
                    src_path.data, strerror(errno));
            itemvec_free(&items);
            goto cleanup;
        }

        if (c_extract_items(file_buf.data, file_buf.len, &items,
                            NULL, &caps) != 0 ||
            cdecl_explain_items(cdecl_bin.data, &caps, &global_typedefs,
                                &items, cfg.verbose) != 0 ||
            render_file_markdown(rel, &items, &cfg, &md_buf) != 0 ||
            ensure_parent_dirs(out_path.data) != 0 ||
            write_file_all(out_path.data, md_buf.data, md_buf.len) != 0) {
            itemvec_free(&items);
            goto cleanup;
        }

        if (need_html) {
            if (render_html_book_file(rel, &items, &cfg, &html_book) != 0) {
                itemvec_free(&items);
                goto cleanup;
            }
        }

        if (cfg.verbose) {
            fprintf(stderr, "cdecldoc: %s -> %s (%zu items)\n",
                    rel, out_path.data, items.count);
        }
        itemvec_free(&items);
    }

    if (need_html) {
        if (render_html_book_end(&html_book) != 0) {
            goto cleanup;
        }
        if (cfg.html_out != NULL) {
            if (buf_append_str(&html_path, cfg.html_out) != 0) {
                goto cleanup;
            }
        } else {
            if (buf_append_str(&html_path, cfg.output_dir) != 0 ||
                buf_append_str(&html_path, "/_calibre_book.html") != 0) {
                goto cleanup;
            }
        }
        if (ensure_parent_dirs(html_path.data) != 0 ||
            write_file_all(html_path.data, html_book.data, html_book.len) != 0) {
            fprintf(stderr, "cdecldoc: failed writing HTML '%s'\n", html_path.data);
            goto cleanup;
        }
        if (cfg.calibre_out != NULL) {
            if (ensure_parent_dirs(cfg.calibre_out) != 0 ||
                calibre_convert(calibre_bin.data, html_path.data,
                                cfg.calibre_out, cfg.title, cfg.verbose) != 0) {
                goto cleanup;
            }
            if (cfg.html_out == NULL && !cfg.keep_html) {
                unlink(html_path.data);
            }
        }
    }

    rc = 0;

cleanup:
    buf_free(&cdecl_bin);
    buf_free(&calibre_bin);
    buf_free(&html_path);
    buf_free(&html_book);
    buf_free(&src_path);
    buf_free(&out_path);
    buf_free(&file_buf);
    buf_free(&md_buf);
    strvec_free(&rel_files);
    strvec_free(&global_typedefs);
    return rc;
}
