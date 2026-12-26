#include "proc.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <signal.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <sys/stat.h>
#include <unistd.h>

#define PROC_MAX_CAPTURE (128U * 1024U * 1024U)

static int write_all_fd(int fd, const char *data, size_t len)
{
    size_t pos = 0;
    while (pos < len) {
        ssize_t nw = write(fd, data + pos, len - pos);
        if (nw < 0) {
            if (errno == EINTR) {
                continue;
            }
            return -1;
        }
        pos += (size_t)nw;
    }
    return 0;
}

static int wait_child_ok(pid_t pid)
{
    int status = 0;
    while (waitpid(pid, &status, 0) < 0) {
        if (errno != EINTR) {
            return -1;
        }
    }
    if (WIFEXITED(status) && WEXITSTATUS(status) == 0) {
        return 0;
    }
    return -1;
}

int proc_pipe_stdin(const char *const *argv, const char *data, size_t len)
{
    int fds[2];
    if (pipe(fds) != 0) {
        return -1;
    }

    pid_t pid = fork();
    if (pid < 0) {
        close(fds[0]);
        close(fds[1]);
        return -1;
    }

    if (pid == 0) {
        close(fds[1]);
        if (dup2(fds[0], STDIN_FILENO) < 0) {
            _exit(127);
        }
        close(fds[0]);
        execvp(argv[0], (char *const *)argv);
        _exit(127);
    }

    close(fds[0]);

    struct sigaction sa_ign;
    struct sigaction sa_old;
    memset(&sa_ign, 0, sizeof(sa_ign));
    sa_ign.sa_handler = SIG_IGN;
    sigaction(SIGPIPE, &sa_ign, &sa_old);

    int wrc = write_all_fd(fds[1], data, len);
    close(fds[1]);

    sigaction(SIGPIPE, &sa_old, NULL);

    int crc = wait_child_ok(pid);
    if (wrc != 0 || crc != 0) {
        return -1;
    }
    return 0;
}

static int write_manifest(const char *archive_path, const File_List *files,
                          size_t count, size_t n_text, size_t n_bin, size_t total_bytes)
{
    size_t plen = strlen(archive_path);
    static const char suffix[] = ".MANIFEST.txt";
    char *mpath = xmalloc(plen + sizeof(suffix));
    memcpy(mpath, archive_path, plen);
    memcpy(mpath + plen, suffix, sizeof(suffix));

    FILE *fp = fopen(mpath, "w");
    if (fp == NULL) {
        fprintf(stderr, "catdirt: cannot write manifest '%s': %s\n", mpath, strerror(errno));
        free(mpath);
        return -1;
    }

    fprintf(fp, "@MANIFEST v1 archive=%s files=%zu text=%zu bin=%zu raw_bytes=%zu\n",
            archive_path, count, n_text, n_bin, total_bytes);
    fprintf(fp, "# Extract: zstd -dc -- %s | tar -xf -\n", archive_path);

    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *e = &files->items[i];
        if (e->kind == FK_SKIP_ERR || e->kind == FK_SKIP_LARGE) {
            continue;
        }
        char tag = 'T';
        size_t lines = e->raw_lines;
        if (e->kind == FK_BINARY) {
            tag = 'B';
            lines = 0;
        }
        fprintf(fp, "F%zu %c %zu %zu %s\n", e->id, tag, lines, e->raw_size, e->path);
    }

    int rc = 0;
    if (fflush(fp) != 0 || ferror(fp)) {
        rc = -1;
    }
    if (fclose(fp) != 0) {
        rc = -1;
    }
    if (rc == 0) {
        fprintf(stderr, "manifest: %s\n", mpath);
    }
    free(mpath);
    return rc;
}

int proc_tar_zst(const char *out_path, const File_List *files, size_t *out_archive_bytes)
{
    *out_archive_bytes = 0;

    size_t list_cap = 1024;
    char *list_buf = xmalloc(list_cap);
    size_t list_len = 0;
    size_t included = 0;
    size_t n_text = 0;
    size_t n_bin = 0;
    size_t total_bytes = 0;

    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *e = &files->items[i];
        if (e->kind == FK_SKIP_ERR || e->kind == FK_SKIP_LARGE) {
            continue;
        }
        size_t plen = strlen(e->path) + 1;
        while (list_len + plen > list_cap) {
            list_cap *= 2;
            list_buf = xrealloc(list_buf, list_cap);
        }
        memcpy(list_buf + list_len, e->path, plen);
        list_len += plen;
        included += 1;
        total_bytes += e->raw_size;
        if (e->kind == FK_BINARY) {
            n_bin += 1;
        } else {
            n_text += 1;
        }
    }

    if (included == 0) {
        free(list_buf);
        fprintf(stderr, "catdirt: --tar-zst: no files to archive\n");
        return -1;
    }

    int out_fd = open(out_path, O_WRONLY | O_CREAT | O_TRUNC, 0644);
    if (out_fd < 0) {
        fprintf(stderr, "catdirt: cannot create '%s': %s\n", out_path, strerror(errno));
        free(list_buf);
        return -1;
    }

    int p_list[2];
    int p_data[2];
    if (pipe(p_list) != 0) {
        close(out_fd);
        free(list_buf);
        return -1;
    }
    if (pipe(p_data) != 0) {
        close(p_list[0]);
        close(p_list[1]);
        close(out_fd);
        free(list_buf);
        return -1;
    }

    pid_t tar_pid = fork();
    if (tar_pid < 0) {
        close(p_list[0]);
        close(p_list[1]);
        close(p_data[0]);
        close(p_data[1]);
        close(out_fd);
        free(list_buf);
        return -1;
    }
    if (tar_pid == 0) {
        close(p_list[1]);
        close(p_data[0]);
        close(out_fd);
        if (dup2(p_list[0], STDIN_FILENO) < 0 || dup2(p_data[1], STDOUT_FILENO) < 0) {
            _exit(127);
        }
        close(p_list[0]);
        close(p_data[1]);
        static const char *const tar_argv[] = {
            "tar", "-cf", "-", "--null", "--verbatim-files-from", "--no-recursion", "-T", "-", NULL
        };
        execvp(tar_argv[0], (char *const *)tar_argv);
        _exit(127);
    }

    pid_t zstd_pid = fork();
    if (zstd_pid < 0) {
        close(p_list[0]);
        close(p_list[1]);
        close(p_data[0]);
        close(p_data[1]);
        close(out_fd);
        free(list_buf);
        wait_child_ok(tar_pid);
        return -1;
    }
    if (zstd_pid == 0) {
        close(p_list[0]);
        close(p_list[1]);
        close(p_data[1]);
        if (dup2(p_data[0], STDIN_FILENO) < 0 || dup2(out_fd, STDOUT_FILENO) < 0) {
            _exit(127);
        }
        close(p_data[0]);
        close(out_fd);
        static const char *const zstd_argv[] = {
            "zstd", "-T0", "-9", "-q", "-c", NULL
        };
        execvp(zstd_argv[0], (char *const *)zstd_argv);
        _exit(127);
    }

    close(p_list[0]);
    close(p_data[0]);
    close(p_data[1]);
    close(out_fd);

    struct sigaction sa_ign;
    struct sigaction sa_old;
    memset(&sa_ign, 0, sizeof(sa_ign));
    sa_ign.sa_handler = SIG_IGN;
    sigaction(SIGPIPE, &sa_ign, &sa_old);

    int wrc = write_all_fd(p_list[1], list_buf, list_len);
    close(p_list[1]);

    sigaction(SIGPIPE, &sa_old, NULL);
    free(list_buf);

    int tar_rc = wait_child_ok(tar_pid);
    int zstd_rc = wait_child_ok(zstd_pid);

    if (wrc != 0 || tar_rc != 0 || zstd_rc != 0) {
        unlink(out_path);
        fprintf(stderr, "catdirt: tar/zstd archive failed (check tar and zstd in PATH)\n");
        return -1;
    }

    struct stat st;
    if (stat(out_path, &st) == 0 && st.st_size >= 0) {
        *out_archive_bytes = (size_t)st.st_size;
    }

    fprintf(stderr, "archive: %s files=%zu raw_bytes=%zu zst_bytes=%zu\n",
            out_path, included, total_bytes, *out_archive_bytes);

    return write_manifest(out_path, files, included, n_text, n_bin, total_bytes);
}
int proc_capture(const char *const *argv, bool suppress_stderr, Proc_Out *out)
{
    memset(out, 0, sizeof(*out));
    out->exit_code = -1;

    int fds[2];
    if (pipe(fds) != 0) {
        return -1;
    }

    pid_t pid = fork();
    if (pid < 0) {
        close(fds[0]);
        close(fds[1]);
        return -1;
    }

    if (pid == 0) {
        close(fds[0]);
        if (dup2(fds[1], STDOUT_FILENO) < 0) {
            _exit(127);
        }
        close(fds[1]);

        if (suppress_stderr) {
            int devnull = open("/dev/null", O_WRONLY);
            if (devnull >= 0) {
                if (dup2(devnull, STDERR_FILENO) < 0) {
                    close(devnull);
                    _exit(127);
                }
                close(devnull);
            }
        }

        execvp(argv[0], (char *const *)argv);
        _exit(127);
    }

    close(fds[1]);

    size_t cap = 4096;
    char *buf = xmalloc(cap);
    size_t len = 0;
    bool overflow = false;

    for (;;) {
        if (len + 1 >= cap) {
            if (cap >= PROC_MAX_CAPTURE) {
                overflow = true;
                break;
            }
            size_t new_cap = cap * 2;
            if (new_cap > PROC_MAX_CAPTURE) {
                new_cap = PROC_MAX_CAPTURE;
            }
            buf = xrealloc(buf, new_cap);
            cap = new_cap;
        }
        ssize_t nread = read(fds[0], buf + len, cap - len - 1);
        if (nread < 0) {
            if (errno == EINTR) {
                continue;
            }
            free(buf);
            close(fds[0]);
            int st = 0;
            while (waitpid(pid, &st, 0) < 0 && errno == EINTR) {
            }
            return -1;
        }
        if (nread == 0) {
            break;
        }
        len += (size_t)nread;
    }

    close(fds[0]);

    int status = 0;
    while (waitpid(pid, &status, 0) < 0) {
        if (errno != EINTR) {
            free(buf);
            return -1;
        }
    }

    if (overflow) {
        free(buf);
        fprintf(stderr, "catdirt: command output exceeded %u bytes\n",
                (unsigned)PROC_MAX_CAPTURE);
        return -1;
    }

    buf[len] = '\0';
    out->data = buf;
    out->len = len;
    if (WIFEXITED(status)) {
        out->exit_code = WEXITSTATUS(status);
    } else {
        out->exit_code = -1;
    }
    return 0;
}

void proc_out_free(Proc_Out *out)
{
    free(out->data);
    out->data = NULL;
    out->len = 0;
    out->exit_code = -1;
}

static void append_nul_paths(const char *buf, size_t len, Str_List *out_paths)
{
    size_t start = 0;
    for (size_t i = 0; i < len; i += 1) {
        if (buf[i] == '\0') {
            if (i > start) {
                str_list_push(out_paths, xstrndup(buf + start, i - start));
            }
            start = i + 1;
        }
    }
    if (start < len) {
        str_list_push(out_paths, xstrndup(buf + start, len - start));
    }
}

static const char **build_git_argv(const char *const *prefix, size_t prefix_count,
                                   const Str_List *includes)
{
    size_t total = prefix_count + 1 + includes->count + 1;
    const char **argv = xcalloc(total, sizeof(const char *));
    size_t pos = 0;
    for (size_t i = 0; i < prefix_count; i += 1) {
        argv[pos] = prefix[i];
        pos += 1;
    }
    argv[pos] = "--";
    pos += 1;
    for (size_t i = 0; i < includes->count; i += 1) {
        argv[pos] = includes->items[i];
        pos += 1;
    }
    argv[pos] = NULL;
    return argv;
}

bool git_in_repo(void)
{
    static const char *const argv[] = {
        "git", "rev-parse", "--is-inside-work-tree", NULL
    };
    Proc_Out out;
    if (proc_capture(argv, true, &out) != 0) {
        return false;
    }
    bool ok = (out.exit_code == 0 && out.data != NULL && strncmp(out.data, "true", 4) == 0);
    proc_out_free(&out);
    return ok;
}

int git_list_files(const Str_List *includes, Str_List *out_paths)
{
    static const char *const prefix[] = {
        "git", "-c", "core.quotepath=false",
        "ls-files", "-z", "--cached", "--others", "--exclude-standard"
    };
    const size_t pcount = sizeof(prefix) / sizeof(prefix[0]);
    const char **argv = build_git_argv(prefix, pcount, includes);

    Proc_Out out;
    int rc = proc_capture(argv, false, &out);
    free(argv);
    if (rc != 0 || out.exit_code != 0) {
        proc_out_free(&out);
        return -1;
    }
    append_nul_paths(out.data, out.len, out_paths);
    proc_out_free(&out);
    return 0;
}

int git_list_changed(const Str_List *includes, Str_List *out_paths)
{
    /* Staged + unstaged relative to HEAD (fallback to --cached for unborn repo). */
    static const char *const diff_head_prefix[] = {
        "git", "-c", "core.quotepath=false",
        "diff", "-z", "--name-only", "--diff-filter=ACMRT", "HEAD"
    };
    const size_t dh_count = sizeof(diff_head_prefix) / sizeof(diff_head_prefix[0]);
    const char **argv = build_git_argv(diff_head_prefix, dh_count, includes);

    Proc_Out out;
    int rc = proc_capture(argv, true, &out);
    free(argv);

    if (rc == 0 && out.exit_code == 0) {
        append_nul_paths(out.data, out.len, out_paths);
        proc_out_free(&out);
    } else {
        proc_out_free(&out);
        static const char *const diff_cached_prefix[] = {
            "git", "-c", "core.quotepath=false",
            "diff", "-z", "--name-only", "--diff-filter=ACMRT", "--cached"
        };
        const size_t dc_count = sizeof(diff_cached_prefix) / sizeof(diff_cached_prefix[0]);
        argv = build_git_argv(diff_cached_prefix, dc_count, includes);
        rc = proc_capture(argv, false, &out);
        free(argv);
        if (rc != 0 || out.exit_code != 0) {
            proc_out_free(&out);
            return -1;
        }
        append_nul_paths(out.data, out.len, out_paths);
        proc_out_free(&out);
    }

    /* Untracked non-ignored files. */
    static const char *const untracked_prefix[] = {
        "git", "-c", "core.quotepath=false",
        "ls-files", "-z", "--others", "--exclude-standard"
    };
    const size_t u_count = sizeof(untracked_prefix) / sizeof(untracked_prefix[0]);
    argv = build_git_argv(untracked_prefix, u_count, includes);
    rc = proc_capture(argv, false, &out);
    free(argv);
    if (rc != 0 || out.exit_code != 0) {
        proc_out_free(&out);
        return -1;
    }
    append_nul_paths(out.data, out.len, out_paths);
    proc_out_free(&out);
    return 0;
}

int git_diff_text(const char *ref, const Str_List *includes, Proc_Out *out)
{
    if (ref != NULL && ref[0] != '\0') {
        const char *prefix[] = {
            "git", "-c", "core.quotepath=false",
            "diff", "--no-color", "-U3", ref
        };
        const size_t pcount = sizeof(prefix) / sizeof(prefix[0]);
        const char **argv = build_git_argv(prefix, pcount, includes);
        int rc = proc_capture(argv, false, out);
        free(argv);
        if (rc != 0 || out->exit_code != 0) {
            return -1;
        }
        return 0;
    }

    static const char *const head_prefix[] = {
        "git", "-c", "core.quotepath=false",
        "diff", "--no-color", "-U3", "HEAD"
    };
    const size_t hcount = sizeof(head_prefix) / sizeof(head_prefix[0]);
    const char **argv = build_git_argv(head_prefix, hcount, includes);
    int rc = proc_capture(argv, true, out);
    free(argv);
    if (rc == 0 && out->exit_code == 0) {
        return 0;
    }
    proc_out_free(out);

    /* Fallback for unborn repo without HEAD: diff working tree against index. */
    static const char *const plain_prefix[] = {
        "git", "-c", "core.quotepath=false",
        "diff", "--no-color", "-U3"
    };
    const size_t pcount = sizeof(plain_prefix) / sizeof(plain_prefix[0]);
    argv = build_git_argv(plain_prefix, pcount, includes);
    rc = proc_capture(argv, false, out);
    free(argv);
    if (rc != 0 || out->exit_code != 0) {
        return -1;
    }
    return 0;
}
