#include "cdecldoc.h"

#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

static int is_executable_file(const char *path)
{
    struct stat st;

    if (stat(path, &st) != 0 || !S_ISREG(st.st_mode)) {
        return 0;
    }
    if (access(path, X_OK) != 0) {
        return 0;
    }
    return 1;
}

static int set_nonblock(int fd)
{
    int flags = fcntl(fd, F_GETFL, 0);
    if (flags < 0) {
        return -1;
    }
    return fcntl(fd, F_SETFL, flags | O_NONBLOCK);
}

int find_executable_in_path(const char *name, const char *const *extra_paths,
                            Buf *resolved_out)
{
    const char *path_env;
    size_t i;
    Buf cand;

    buf_clear(resolved_out);
    if (name == NULL || name[0] == '\0') {
        return -1;
    }
    if (strchr(name, '/') != NULL) {
        if (is_executable_file(name)) {
            return buf_append_str(resolved_out, name);
        }
        return -1;
    }

    buf_init(&cand);
    path_env = getenv("PATH");
    if (path_env != NULL) {
        const char *p = path_env;
        for (;;) {
            const char *colon = strchr(p, ':');
            size_t dir_len;
            if (colon != NULL) {
                dir_len = (size_t)(colon - p);
            } else {
                dir_len = strlen(p);
            }
            buf_clear(&cand);
            if (dir_len == 0u) {
                if (buf_push_char(&cand, '.') != 0) {
                    buf_free(&cand);
                    return -1;
                }
            } else {
                if (buf_append(&cand, p, dir_len) != 0) {
                    buf_free(&cand);
                    return -1;
                }
            }
            if (cand.len > 0u && cand.data[cand.len - 1u] != '/') {
                if (buf_push_char(&cand, '/') != 0) {
                    buf_free(&cand);
                    return -1;
                }
            }
            if (buf_append_str(&cand, name) != 0) {
                buf_free(&cand);
                return -1;
            }
            if (is_executable_file(cand.data)) {
                int rc = buf_append(resolved_out, cand.data, cand.len);
                buf_free(&cand);
                return rc;
            }
            if (colon == NULL) {
                break;
            }
            p = colon + 1;
        }
    }

    if (extra_paths != NULL) {
        for (i = 0u; extra_paths[i] != NULL; i++) {
            if (is_executable_file(extra_paths[i])) {
                int rc = buf_append_str(resolved_out, extra_paths[i]);
                buf_free(&cand);
                return rc;
            }
        }
    }

    buf_free(&cand);
    return -1;
}

static int cdecl_run_raw(const char *bin, int use_cli_flags,
                         const char *stdin_data, size_t stdin_len,
                         Buf *out, Buf *err, int *exit_code)
{
    int in_p[2] = { -1, -1 };
    int out_p[2] = { -1, -1 };
    int err_p[2] = { -1, -1 };
    struct sigaction sa_ign;
    struct sigaction sa_old;
    int restore_sigpipe = 0;
    pid_t pid;
    size_t in_off = 0u;
    int out_eof = 0;
    int err_eof = 0;
    int status = 0;

    buf_clear(out);
    buf_clear(err);
    *exit_code = -1;

    if (buf_reserve(out, 1u) != 0 || buf_reserve(err, 1u) != 0) {
        return -1;
    }
    out->data[0] = '\0';
    err->data[0] = '\0';

    if (pipe(in_p) != 0 || pipe(out_p) != 0 || pipe(err_p) != 0) {
        goto fail_pipes;
    }

    pid = fork();
    if (pid < 0) {
        goto fail_pipes;
    }

    if (pid == 0) {
        const char *argv_exec[4];
        if (dup2(in_p[0], STDIN_FILENO) < 0 ||
            dup2(out_p[1], STDOUT_FILENO) < 0 ||
            dup2(err_p[1], STDERR_FILENO) < 0) {
            _exit(126);
        }
        close(in_p[0]);
        close(in_p[1]);
        close(out_p[0]);
        close(out_p[1]);
        close(err_p[0]);
        close(err_p[1]);
        argv_exec[0] = bin;
        if (use_cli_flags) {
            argv_exec[1] = "--no-config";
            argv_exec[2] = "--color=never";
            argv_exec[3] = NULL;
        } else {
            argv_exec[1] = NULL;
        }
        execvp(bin, (char *const *)argv_exec);
        _exit(127);
    }

    close(in_p[0]);
    in_p[0] = -1;
    close(out_p[1]);
    out_p[1] = -1;
    close(err_p[1]);
    err_p[1] = -1;

    if (sigaction(SIGPIPE, NULL, &sa_old) == 0 && sa_old.sa_handler == SIG_DFL) {
        memset(&sa_ign, 0, sizeof(sa_ign));
        sa_ign.sa_handler = SIG_IGN;
        sigemptyset(&sa_ign.sa_mask);
        if (sigaction(SIGPIPE, &sa_ign, NULL) == 0) {
            restore_sigpipe = 1;
        }
    }

    if (set_nonblock(in_p[1]) != 0 ||
        set_nonblock(out_p[0]) != 0 ||
        set_nonblock(err_p[0]) != 0) {
        goto fail_parent;
    }

    if (stdin_len == 0u) {
        close(in_p[1]);
        in_p[1] = -1;
    }

    while (!out_eof || !err_eof || in_p[1] >= 0) {
        struct pollfd pfds[3];
        nfds_t nfds = 0u;
        int idx_in = -1;
        int idx_out = -1;
        int idx_err = -1;
        int pr;

        if (in_p[1] >= 0) {
            idx_in = (int)nfds;
            pfds[nfds].fd = in_p[1];
            pfds[nfds].events = POLLOUT;
            pfds[nfds].revents = 0;
            nfds += 1u;
        }
        if (!out_eof) {
            idx_out = (int)nfds;
            pfds[nfds].fd = out_p[0];
            pfds[nfds].events = POLLIN;
            pfds[nfds].revents = 0;
            nfds += 1u;
        }
        if (!err_eof) {
            idx_err = (int)nfds;
            pfds[nfds].fd = err_p[0];
            pfds[nfds].events = POLLIN;
            pfds[nfds].revents = 0;
            nfds += 1u;
        }

        if (nfds == 0u) {
            break;
        }
        pr = poll(pfds, nfds, 10000);
        if (pr < 0) {
            if (errno == EINTR) {
                continue;
            }
            goto fail_parent;
        }
        if (pr == 0) {
            goto fail_parent;
        }

        if (idx_in >= 0 && (pfds[idx_in].revents & (POLLOUT | POLLERR | POLLHUP)) != 0) {
            if ((pfds[idx_in].revents & (POLLERR | POLLHUP)) != 0 &&
                (pfds[idx_in].revents & POLLOUT) == 0) {
                close(in_p[1]);
                in_p[1] = -1;
            } else {
                ssize_t w = write(in_p[1], stdin_data + in_off, stdin_len - in_off);
                if (w > 0) {
                    in_off += (size_t)w;
                    if (in_off >= stdin_len) {
                        close(in_p[1]);
                        in_p[1] = -1;
                    }
                } else if (w < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
                    close(in_p[1]);
                    in_p[1] = -1;
                }
            }
        }

        if (idx_out >= 0 && (pfds[idx_out].revents & (POLLIN | POLLHUP | POLLERR)) != 0) {
            char tmp[4096];
            ssize_t r = read(out_p[0], tmp, sizeof(tmp));
            if (r > 0) {
                if (out->len + (size_t)r <= CDECLDOC_MAX_PROC_BYTES) {
                    if (buf_append(out, tmp, (size_t)r) != 0) {
                        goto fail_parent;
                    }
                }
            } else if (r == 0) {
                out_eof = 1;
            } else if (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
                out_eof = 1;
            }
        }

        if (idx_err >= 0 && (pfds[idx_err].revents & (POLLIN | POLLHUP | POLLERR)) != 0) {
            char tmp[4096];
            ssize_t r = read(err_p[0], tmp, sizeof(tmp));
            if (r > 0) {
                if (err->len + (size_t)r <= CDECLDOC_MAX_PROC_BYTES) {
                    if (buf_append(err, tmp, (size_t)r) != 0) {
                        goto fail_parent;
                    }
                }
            } else if (r == 0) {
                err_eof = 1;
            } else if (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
                err_eof = 1;
            }
        }
    }

    close(out_p[0]);
    close(err_p[0]);
    if (restore_sigpipe) {
        sigaction(SIGPIPE, &sa_old, NULL);
    }
    while (waitpid(pid, &status, 0) < 0) {
        if (errno != EINTR) {
            return -1;
        }
    }
    if (WIFEXITED(status)) {
        *exit_code = WEXITSTATUS(status);
    }
    return 0;

fail_parent:
    if (restore_sigpipe) {
        sigaction(SIGPIPE, &sa_old, NULL);
    }
    if (in_p[1] >= 0) {
        close(in_p[1]);
    }
    if (out_p[0] >= 0) {
        close(out_p[0]);
    }
    if (err_p[0] >= 0) {
        close(err_p[0]);
    }
    kill(pid, SIGKILL);
    while (waitpid(pid, &status, 0) < 0) {
        if (errno != EINTR) {
            break;
        }
    }
    return -1;

fail_pipes:
    if (in_p[0] >= 0) close(in_p[0]);
    if (in_p[1] >= 0) close(in_p[1]);
    if (out_p[0] >= 0) close(out_p[0]);
    if (out_p[1] >= 0) close(out_p[1]);
    if (err_p[0] >= 0) close(err_p[0]);
    if (err_p[1] >= 0) close(err_p[1]);
    return -1;
}

static const char *strip_cdecl_prompt(const char *line, size_t *len_io)
{
    const char *p = line;
    size_t len = *len_io;

    while (len > 0u && (p[len - 1u] == '\r' || p[len - 1u] == '\n' ||
                        p[len - 1u] == ' ' || p[len - 1u] == '\t')) {
        len -= 1u;
    }
    while (len > 0u && (*p == ' ' || *p == '\t')) {
        p += 1;
        len -= 1u;
    }
    while (len >= 6u && (memcmp(p, "cdecl>", 6u) == 0 || memcmp(p, "c++decl>", 8u) == 0)) {
        if (memcmp(p, "cdecl>", 6u) == 0) {
            p += 6;
            len -= 6u;
        } else {
            p += 8;
            len -= 8u;
        }
        while (len > 0u && (*p == ' ' || *p == '\t')) {
            p += 1;
            len -= 1u;
        }
    }
    *len_io = len;
    return p;
}

static int parse_sync_marker(const char *line, size_t len, size_t *idx_out)
{
    static const char tag[] = "__cdoc_sync_m_";
    const char *p = line;
    const char *end = line + len;
    const char *found = NULL;
    size_t val = 0u;

    while (p + sizeof(tag) - 1u <= end) {
        if (memcmp(p, tag, sizeof(tag) - 1u) == 0) {
            found = p + sizeof(tag) - 1u;
            break;
        }
        p += 1;
    }
    if (found == NULL) {
        return 0;
    }
    if (found >= end || *found < '0' || *found > '9') {
        return 0;
    }
    while (found < end && *found >= '0' && *found <= '9') {
        val = val * 10u + (size_t)(*found - '0');
        found += 1;
    }
    if (found + 2 <= end && found[0] == '_' && found[1] == '_') {
        *idx_out = val;
        return 1;
    }
    return 0;
}

static int has_sub(const char *hay, size_t hlen, const char *ndl, size_t nlen)
{
    size_t i;

    if (nlen == 0u) {
        return 1;
    }
    if (hlen < nlen) {
        return 0;
    }
    for (i = 0u; i <= hlen - nlen; i++) {
        if (hay[i] == ndl[0] && memcmp(hay + i, ndl, nlen) == 0) {
            return 1;
        }
    }
    return 0;
}

static int is_cdecl_diag_line(const char *s, size_t len)
{
    if (len == 0u) {
        return 1;
    }
    if (len == 1u && s[0] == '^') {
        return 1;
    }
    if (has_sub(s, len, "syntax error", 12u) ||
        has_sub(s, len, "unsupported", 11u) ||
        has_sub(s, len, "not supported", 13u) ||
        has_sub(s, len, "error:", 6u) ||
        has_sub(s, len, "warning:", 8u) ||
        has_sub(s, len, "Warning", 7u)) {
        return 1;
    }
    return 0;
}

int cdecl_probe(const char *bin, CdeclCaps *caps)
{
    static const char probe_script[] =
        "set noprompt\n"
        "explain int __p0;\n"
        "explain int __cdoc_sync_m_0__;\n"
        "typedef int __pt;\n"
        "explain __pt __p1;\n"
        "explain int __cdoc_sync_m_1__;\n"
        "explain int __p2(int a);\n"
        "explain int __cdoc_sync_m_2__;\n"
        "explain int * restrict __p3;\n"
        "explain int __cdoc_sync_m_3__;\n"
        "explain _Atomic int __p4;\n"
        "explain int __cdoc_sync_m_4__;\n"
        "explain size_t __p5;\n"
        "explain int __cdoc_sync_m_5__;\n";
    Buf out;
    Buf err;
    Buf cur;
    int exit_code = -1;
    int cli_flag = 1;
    const char *p;
    const char *end;
    int slot = 0;

    memset(caps, 0, sizeof(*caps));
    if (bin == NULL || bin[0] == '\0') {
        return -1;
    }

    buf_init(&out);
    buf_init(&err);
    buf_init(&cur);

    if (cdecl_run_raw(bin, 1, probe_script, sizeof(probe_script) - 1u,
                      &out, &err, &exit_code) != 0 ||
        !has_sub(out.data, out.len, "__cdoc_sync_m_0__", 17u)) {
        cli_flag = 0;
        if (cdecl_run_raw(bin, 0, probe_script, sizeof(probe_script) - 1u,
                          &out, &err, &exit_code) != 0) {
            buf_free(&out);
            buf_free(&err);
            buf_free(&cur);
            return -1;
        }
    }

    if (out.data == NULL || out.len == 0u ||
        !has_sub(out.data, out.len, "__cdoc_sync_m_0__", 17u)) {
        buf_free(&out);
        buf_free(&err);
        buf_free(&cur);
        return -1;
    }

    caps->available = 1;
    caps->has_cli_flags = cli_flag;
    if ((err.data == NULL || !has_sub(err.data, err.len, "noprompt", 8u)) &&
        !has_sub(out.data, out.len, "cdecl>", 6u) &&
        !has_sub(out.data, out.len, "c++decl>", 8u)) {
        caps->has_noprompt = 1;
    }

    p = out.data;
    end = out.data + out.len;
    while (p < end) {
        const char *nl = (const char *)memchr(p, '\n', (size_t)(end - p));
        size_t llen;
        const char *trimmed;
        size_t sync_idx = 0u;

        if (nl != NULL) {
            llen = (size_t)(nl - p);
        } else {
            llen = (size_t)(end - p);
        }
        trimmed = strip_cdecl_prompt(p, &llen);

        if (parse_sync_marker(trimmed, llen, &sync_idx)) {
            if (sync_idx == 1u && cur.len > 0u && strstr(cur.data, "__p1") != NULL) {
                caps->has_typedef = 1;
            } else if (sync_idx == 2u && cur.len > 0u && strstr(cur.data, "__p2") != NULL) {
                caps->has_param_names = 1;
            } else if (sync_idx == 3u && cur.len > 0u && strstr(cur.data, "__p3") != NULL) {
                caps->has_restrict = 1;
            } else if (sync_idx == 4u && cur.len > 0u && strstr(cur.data, "__p4") != NULL) {
                caps->has_atomic = 1;
            } else if (sync_idx == 5u && cur.len > 0u && strstr(cur.data, "__p5") != NULL) {
                caps->has_stdint = 1;
            }
            buf_clear(&cur);
            slot = (int)sync_idx + 1;
        } else if (llen > 0u && slot <= 5) {
            if (!is_cdecl_diag_line(trimmed, llen)) {
                if (cur.len > 0u) {
                    buf_push_char(&cur, ' ');
                }
                buf_append(&cur, trimmed, llen);
            }
        }

        if (nl != NULL) {
            p = nl + 1;
        } else {
            break;
        }
    }

    buf_free(&out);
    buf_free(&err);
    buf_free(&cur);
    return 0;
}

static char *finalize_explanation(const CItem *item, const char *raw, size_t len)
{
    static const char td_ph[] = "__cdoc_td_sym__";
    size_t ph_len = sizeof(td_ph) - 1u;
    Buf b;
    const char *body = raw;
    size_t body_len = len;
    const char *pos = NULL;
    size_t i;
    buf_init(&b);

    if (item->kind == ITEM_TYPEDEF) {
        if (body_len >= 8u && memcmp(body, "declare ", 8u) == 0) {
            if (buf_append_str(&b, "typedef ") != 0) {
                buf_free(&b);
                return NULL;
            }
            body += 8;
            body_len -= 8u;
        }
        for (i = 0u; i + ph_len <= body_len; i++) {
            if (body[i] == td_ph[0] && memcmp(body + i, td_ph, ph_len) == 0) {
                pos = body + i;
                break;
            }
        }
        if (pos != NULL) {
            size_t prefix_len = (size_t)(pos - body);
            size_t suffix_len = body_len - prefix_len - ph_len;
            if (buf_append(&b, body, prefix_len) != 0 ||
                buf_append_str(&b, item->name) != 0 ||
                buf_append(&b, pos + ph_len, suffix_len) != 0) {
                buf_free(&b);
                return NULL;
            }
            return b.data;
        }
        if (b.len > 0u) {
            if (buf_append(&b, body, body_len) != 0) {
                buf_free(&b);
                return NULL;
            }
            return b.data;
        }
        buf_free(&b);
        return xstrndup(raw, len);
    }

    if (item->kind == ITEM_FUNC_DEF && len >= 8u &&
        memcmp(raw, "declare ", 8u) == 0) {
        if (buf_append_str(&b, "define ") != 0 ||
            buf_append(&b, raw + 8u, len - 8u) != 0) {
            buf_free(&b);
            return NULL;
        }
        return b.data;
    }

    buf_free(&b);
    return xstrndup(raw, len);
}

static int run_cdecl_batch(const char *bin, const CdeclCaps *caps,
                           const StrVec *global_typedefs, ItemVec *items,
                           const size_t *indices, size_t idx_count,
                           int use_retry)
{
    Buf script;
    Buf out;
    Buf err;
    Buf acc;
    size_t k;
    size_t cursor = 0u;
    size_t next_reg_idx = 0u;
    int exit_code = -1;
    const char *p;
    const char *end;

    if (idx_count == 0u) {
        return 0;
    }

    buf_init(&script);
    buf_init(&out);
    buf_init(&err);
    buf_init(&acc);

    if (caps->has_noprompt) {
        if (buf_append_str(&script, "set noprompt\n") != 0) {
            goto fail;
        }
    }
    if (caps->has_typedef && global_typedefs != NULL) {
        for (k = 0u; k < global_typedefs->count; k++) {
            if (buf_append_str(&script, global_typedefs->items[k]) != 0 ||
                buf_push_char(&script, '\n') != 0) {
                goto fail;
            }
        }
    }

    for (k = 0u; k < idx_count; k++) {
        size_t item_idx = indices[k];
        const CItem *it = &items->items[item_idx];
        const char *q;
        size_t m;

        if (caps->has_typedef) {
            for (m = next_reg_idx; m < item_idx; m++) {
                const char *reg = items->items[m].typedef_reg;
                if (reg != NULL &&
                    (global_typedefs == NULL || !strvec_contains(global_typedefs, reg))) {
                    if (buf_append_str(&script, reg) != 0 ||
                        buf_push_char(&script, '\n') != 0) {
                        goto fail;
                    }
                }
            }
            next_reg_idx = item_idx + 1u;
        }
        if (use_retry) {
            q = it->cdecl_retry;
        } else {
            q = it->cdecl_query;
        }
        if (q != NULL && q[0] != '\0') {
            if (buf_append_str(&script, "explain ") != 0 ||
                buf_append_str(&script, q) != 0 ||
                buf_push_char(&script, '\n') != 0 ||
                buf_append_str(&script, "explain int __cdoc_sync_m_") != 0 ||
                buf_append_size_t(&script, k) != 0 ||
                buf_append_str(&script, "__;\n") != 0) {
                goto fail;
            }
        }

        if (caps->has_typedef && it->typedef_reg != NULL &&
            (global_typedefs == NULL || !strvec_contains(global_typedefs, it->typedef_reg))) {
            if (buf_append_str(&script, it->typedef_reg) != 0 ||
                buf_push_char(&script, '\n') != 0) {
                goto fail;
            }
        }
    }

    if (cdecl_run_raw(bin, caps->has_cli_flags, script.data, script.len,
                      &out, &err, &exit_code) != 0) {
        goto fail;
    }

    p = out.data;
    end = out.data + out.len;
    while (p < end && cursor < idx_count) {
        const char *nl = (const char *)memchr(p, '\n', (size_t)(end - p));
        size_t llen;
        const char *trimmed;
        size_t sync_k = 0u;

        if (nl != NULL) {
            llen = (size_t)(nl - p);
        } else {
            llen = (size_t)(end - p);
        }
        trimmed = strip_cdecl_prompt(p, &llen);

        if (parse_sync_marker(trimmed, llen, &sync_k) &&
            sync_k >= cursor && sync_k < idx_count) {
            size_t item_idx = indices[sync_k];
            if (acc.len > 0u && items->items[item_idx].explanation == NULL) {
                items->items[item_idx].explanation =
                    finalize_explanation(&items->items[item_idx], acc.data, acc.len);
                if (items->items[item_idx].explanation == NULL) {
                    goto fail;
                }
            }
            buf_clear(&acc);
            cursor = sync_k + 1u;
        } else if (llen > 0u) {
            if (!is_cdecl_diag_line(trimmed, llen)) {
                if (acc.len > 0u) {
                    if (buf_push_char(&acc, ' ') != 0) {
                        goto fail;
                    }
                }
                if (buf_append(&acc, trimmed, llen) != 0) {
                    goto fail;
                }
            }
        }

        if (nl != NULL) {
            p = nl + 1;
        } else {
            break;
        }
    }

    buf_free(&script);
    buf_free(&out);
    buf_free(&err);
    buf_free(&acc);
    return 0;

fail:
    buf_free(&script);
    buf_free(&out);
    buf_free(&err);
    buf_free(&acc);
    return -1;
}

int cdecl_explain_items(const char *bin, const CdeclCaps *caps,
                        const StrVec *global_typedefs, ItemVec *items,
                        int verbose)
{
    size_t *primary_idx = NULL;
    size_t *retry_idx = NULL;
    size_t primary_n = 0u;
    size_t retry_n = 0u;
    size_t i;

    if (items->count == 0u) {
        return 0;
    }

    primary_idx = (size_t *)malloc(items->count * sizeof(size_t));
    retry_idx = (size_t *)malloc(items->count * sizeof(size_t));
    if (primary_idx == NULL || retry_idx == NULL) {
        free(primary_idx);
        free(retry_idx);
        return -1;
    }

    for (i = 0u; i < items->count; i++) {
        if (items->items[i].kind != ITEM_TAG_DEF && caps->available) {
            primary_idx[primary_n] = i;
            primary_n += 1u;
        }
    }

    if (caps->available && primary_n > 0u) {
        if (run_cdecl_batch(bin, caps, global_typedefs, items,
                            primary_idx, primary_n, 0) != 0) {
            if (verbose) {
                fprintf(stderr, "cdecldoc: cdecl primary batch failed, using fallback\n");
            }
        }

        for (i = 0u; i < items->count; i++) {
            if (items->items[i].kind != ITEM_TAG_DEF &&
                items->items[i].explanation == NULL &&
                items->items[i].cdecl_retry != NULL) {
                retry_idx[retry_n] = i;
                retry_n += 1u;
            }
        }

        if (retry_n > 0u) {
            (void)run_cdecl_batch(bin, caps, global_typedefs, items,
                                  retry_idx, retry_n, 1);
        }
    }

    for (i = 0u; i < items->count; i++) {
        if (items->items[i].explanation == NULL) {
            items->items[i].explanation =
                xstrndup(items->items[i].fallback_exp,
                         strlen(items->items[i].fallback_exp));
            if (items->items[i].explanation == NULL) {
                free(primary_idx);
                free(retry_idx);
                return -1;
            }
        }
    }

    free(primary_idx);
    free(retry_idx);
    return 0;
}
