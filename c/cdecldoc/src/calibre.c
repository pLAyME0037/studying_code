#include "cdecldoc.h"

#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

static int ci_eq(const char *a, const char *b)
{
    while (*a != '\0' && *b != '\0') {
        char ca = *a;
        char cb = *b;
        if (ca >= 'A' && ca <= 'Z') {
            ca = (char)(ca + ('a' - 'A'));
        }
        if (cb >= 'A' && cb <= 'Z') {
            cb = (char)(cb + ('a' - 'A'));
        }
        if (ca != cb) {
            return 0;
        }
        a += 1;
        b += 1;
    }
    return (*a == '\0' && *b == '\0');
}

static const char *get_file_ext(const char *path)
{
    const char *slash = strrchr(path, '/');
    const char *base = path;
    const char *dot;

    if (slash != NULL) {
        base = slash + 1;
    }
    dot = strrchr(base, '.');
    return dot;
}

int calibre_validate_output_path(const char *out_path)
{
    const char *ext;

    if (out_path == NULL || out_path[0] == '\0') {
        return -1;
    }
    ext = get_file_ext(out_path);
    if (ext == NULL || ext[1] == '\0') {
        fprintf(stderr, "cdecldoc: calibre output needs extension (.pdf, .docx, .epub, ...)\n");
        return -1;
    }
    if (ci_eq(ext, ".doc")) {
        fprintf(stderr,
                "cdecldoc: Calibre ebook-convert does not support legacy binary .doc; use .docx or .pdf\n");
        return -1;
    }
    return 0;
}

int calibre_find_binary(const char *override_bin, Buf *resolved_out)
{
    static const char *const extra[] = {
        "/usr/bin/ebook-convert",
        "/usr/local/bin/ebook-convert",
        "/opt/calibre/ebook-convert",
        "/Applications/calibre.app/Contents/MacOS/ebook-convert",
        NULL
    };
    const char *target = "ebook-convert";
    const char *const *extras = extra;

    if (override_bin != NULL && override_bin[0] != '\0') {
        target = override_bin;
        extras = NULL;
    }
    return find_executable_in_path(target, extras, resolved_out);
}

int calibre_convert(const char *bin, const char *html_in, const char *out_path,
                    const char *title, int verbose)
{
    const char *argv_exec[16];
    const char *ext;
    size_t argc_n = 0u;
    pid_t pid;
    int status = 0;

    if (calibre_validate_output_path(out_path) != 0) {
        return -1;
    }
    ext = get_file_ext(out_path);

    argv_exec[argc_n++] = bin;
    argv_exec[argc_n++] = html_in;
    argv_exec[argc_n++] = out_path;
    argv_exec[argc_n++] = "--title";
    argv_exec[argc_n++] = title;

    if (ci_eq(ext, ".pdf")) {
        argv_exec[argc_n++] = "--paper-size";
        argv_exec[argc_n++] = "a4";
        argv_exec[argc_n++] = "--pdf-serif-family";
        argv_exec[argc_n++] = "Times New Roman";
        argv_exec[argc_n++] = "--pdf-mono-family";
        argv_exec[argc_n++] = "DejaVu Sans Mono";
        argv_exec[argc_n++] = "--pdf-add-toc";
    } else if (ci_eq(ext, ".docx")) {
        argv_exec[argc_n++] = "--docx-page-size";
        argv_exec[argc_n++] = "a4";
    } else if (ci_eq(ext, ".epub")) {
        argv_exec[argc_n++] = "--epub-inline-toc";
    } else if (ci_eq(ext, ".pdb")) {
        argv_exec[argc_n++] = "--inline-toc";
    }
    argv_exec[argc_n] = NULL;

    if (verbose) {
        size_t i;
        fprintf(stderr, "cdecldoc: running");
        for (i = 0u; i < argc_n; i++) {
            fprintf(stderr, " %s", argv_exec[i]);
        }
        fprintf(stderr, "\n");
    }

    pid = fork();
    if (pid < 0) {
        return -1;
    }
    if (pid == 0) {
        execvp(bin, (char *const *)argv_exec);
        _exit(127);
    }

    while (waitpid(pid, &status, 0) < 0) {
        if (errno != EINTR) {
            return -1;
        }
    }
    if (WIFEXITED(status)) {
        if (WEXITSTATUS(status) != 0) {
            fprintf(stderr, "cdecldoc: ebook-convert failed (status=%d)\n",
                    WEXITSTATUS(status));
            return -1;
        }
    } else if (WIFSIGNALED(status)) {
        fprintf(stderr, "cdecldoc: ebook-convert killed by signal %d\n",
                WTERMSIG(status));
        return -1;
    } else {
        fprintf(stderr, "cdecldoc: ebook-convert ended abnormally\n");
        return -1;
    }
    return 0;
}
