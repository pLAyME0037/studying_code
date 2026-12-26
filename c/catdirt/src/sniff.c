#include "sniff.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#define SNIFF_WINDOW 8192U

static bool has_ext(const char *base, size_t blen, const char *ext)
{
    size_t elen = strlen(ext);
    if (blen <= elen + 1) {
        return false;
    }
    size_t dot = blen - elen - 1;
    return base[dot] == '.' && strcmp(base + dot + 1, ext) == 0;
}

Lang_Kind detect_lang(const char *path)
{
    const char *slash = strrchr(path, '/');
    const char *base = path;
    if (slash != NULL) {
        base = slash + 1;
    }
    size_t blen = strlen(base);

    if (has_ext(base, blen, "c") || has_ext(base, blen, "h") ||
        has_ext(base, blen, "cc") || has_ext(base, blen, "cpp") ||
        has_ext(base, blen, "hpp")) {
        return LANG_C;
    }
    if (has_ext(base, blen, "js") || has_ext(base, blen, "mjs") ||
        has_ext(base, blen, "cjs") || has_ext(base, blen, "ts") ||
        has_ext(base, blen, "tsx") || has_ext(base, blen, "jsx")) {
        return LANG_JS;
    }
    if (has_ext(base, blen, "py")) {
        return LANG_PY;
    }
    if (has_ext(base, blen, "go")) {
        return LANG_GO;
    }
    if (has_ext(base, blen, "rs")) {
        return LANG_RUST;
    }
    if (has_ext(base, blen, "sh") || has_ext(base, blen, "bash") ||
        has_ext(base, blen, "zsh")) {
        return LANG_SH;
    }
    if (has_ext(base, blen, "sql")) {
        return LANG_SQL;
    }
    if (has_ext(base, blen, "html") || has_ext(base, blen, "htm") ||
        has_ext(base, blen, "tt")) {
        return LANG_HTML;
    }
    return LANG_UNKNOWN;
}

static bool is_cont(unsigned char b)
{
    return (b & 0xC0U) == 0x80U;
}

/* Returns byte length of valid UTF-8 sequence at buf[pos], or 0 if invalid. */
/* Sets *truncated = true if sequence extends past len. */
static size_t valid_utf8_len(const unsigned char *buf, size_t pos, size_t len, bool *truncated)
{
    *truncated = false;
    unsigned char b0 = buf[pos];

    if (b0 < 0x80U) {
        return 1;
    }

    size_t rem = len - pos;

    if (b0 >= 0xC2U && b0 <= 0xDFU) {
        if (rem < 2) {
            *truncated = true;
            return 0;
        }
        if (is_cont(buf[pos + 1])) {
            return 2;
        }
        return 0;
    }

    if (b0 >= 0xE0U && b0 <= 0xEFU) {
        if (rem < 3) {
            *truncated = true;
            return 0;
        }
        unsigned char b1 = buf[pos + 1];
        unsigned char b2 = buf[pos + 2];
        if (!is_cont(b2)) {
            return 0;
        }
        if (b0 == 0xE0U) {
            if (b1 >= 0xA0U && b1 <= 0xBFU) {
                return 3;
            }
            return 0;
        }
        if (b0 == 0xEDU) {
            if (b1 >= 0x80U && b1 <= 0x9FU) {
                return 3;
            }
            return 0;
        }
        if (is_cont(b1)) {
            return 3;
        }
        return 0;
    }

    if (b0 >= 0xF0U && b0 <= 0xF4U) {
        if (rem < 4) {
            *truncated = true;
            return 0;
        }
        unsigned char b1 = buf[pos + 1];
        unsigned char b2 = buf[pos + 2];
        unsigned char b3 = buf[pos + 3];
        if (!is_cont(b2) || !is_cont(b3)) {
            return 0;
        }
        if (b0 == 0xF0U) {
            if (b1 >= 0x90U && b1 <= 0xBFU) {
                return 4;
            }
            return 0;
        }
        if (b0 == 0xF4U) {
            if (b1 >= 0x80U && b1 <= 0x8FU) {
                return 4;
            }
            return 0;
        }
        if (is_cont(b1)) {
            return 4;
        }
        return 0;
    }

    return 0;
}

static bool is_allowed_ctrl(unsigned char b)
{
    return b == '\t' || b == '\n' || b == '\r' || b == '\f' || b == '\b';
}

/* UTF-8-aware binary check over first SNIFF_WINDOW bytes. */
static bool looks_binary(const unsigned char *buf, size_t total_len)
{
    if (total_len == 0) {
        return false;
    }

    size_t sniff_len = total_len;
    if (sniff_len > SNIFF_WINDOW) {
        sniff_len = SNIFF_WINDOW;
    }

    if (memchr(buf, 0, sniff_len) != NULL) {
        return true;
    }

    size_t bad_ctrl = 0;
    size_t checked = 0;
    size_t pos = 0;

    while (pos < sniff_len) {
        unsigned char b = buf[pos];
        if (b < 0x80U) {
            if ((b < 0x20U || b == 0x7FU) && !is_allowed_ctrl(b)) {
                bad_ctrl += 1;
            }
            pos += 1;
            checked += 1;
            continue;
        }

        bool truncated = false;
        size_t ulen = valid_utf8_len(buf, pos, sniff_len, &truncated);
        if (ulen > 0) {
            pos += ulen;
            checked += ulen;
            continue;
        }
        if (truncated && sniff_len < total_len) {
            break;
        }
        bad_ctrl += 1;
        checked += 1;
        pos += 1;
    }

    if (checked == 0) {
        return false;
    }
    return bad_ctrl * 5 > checked;
}

static void split_lines(File_Entry *entry)
{
    if (entry->norm_len == 0) {
        entry->lines = NULL;
        entry->line_count = 0;
        entry->raw_lines = 0;
        return;
    }

    const char *buf = entry->norm_buf;
    size_t len = entry->norm_len;
    size_t count = 0;

    for (size_t i = 0; i < len; i += 1) {
        if (buf[i] == '\n') {
            count += 1;
        }
    }
    if (buf[len - 1] != '\n') {
        count += 1;
    }

    Line_Rec *recs = xcalloc(count, sizeof(Line_Rec));
    size_t line_idx = 0;
    size_t start = 0;

    for (size_t i = 0; i < len; i += 1) {
        if (buf[i] == '\n') {
            recs[line_idx].orig_line = line_idx + 1;
            recs[line_idx].offset = start;
            recs[line_idx].len = i - start;
            line_idx += 1;
            start = i + 1;
        }
    }
    if (start < len) {
        recs[line_idx].orig_line = line_idx + 1;
        recs[line_idx].offset = start;
        recs[line_idx].len = len - start;
        line_idx += 1;
    }

    entry->lines = recs;
    entry->line_count = line_idx;
    entry->raw_lines = line_idx;
}

void sniff_and_load(File_Entry *entry, const Options *opts)
{
    entry->lang = detect_lang(entry->path);

    int open_flags = O_RDONLY;
    if (!opts->follow_symlinks) {
        open_flags |= O_NOFOLLOW;
    }

    int fd = open(entry->path, open_flags);
    if (fd < 0) {
        entry->kind = FK_SKIP_ERR;
        fprintf(stderr, "catdirt: cannot open '%s': %s\n", entry->path, strerror(errno));
        return;
    }

    struct stat st;
    if (fstat(fd, &st) != 0) {
        entry->kind = FK_SKIP_ERR;
        fprintf(stderr, "catdirt: cannot fstat '%s': %s\n", entry->path, strerror(errno));
        close(fd);
        return;
    }

    if (!S_ISREG(st.st_mode)) {
        entry->kind = FK_SKIP_ERR;
        fprintf(stderr, "catdirt: skip non-regular file: %s\n", entry->path);
        close(fd);
        return;
    }

    if (st.st_size < 0 || (uint64_t)st.st_size > (uint64_t)opts->max_size) {
        entry->kind = FK_SKIP_LARGE;
        if (st.st_size > 0) {
            entry->raw_size = (size_t)st.st_size;
        }
        fprintf(stderr, "catdirt: skip large (%zu > %zu): %s\n",
                entry->raw_size, opts->max_size, entry->path);
        close(fd);
        return;
    }

    size_t cap = (size_t)st.st_size;
    char *buf = xmalloc(cap + 1);
    size_t total = 0;

    for (;;) {
        if (total == cap) {
            /* Probe one extra byte to detect files growing past max_size. */
            if (total >= opts->max_size) {
                char probe = 0;
                ssize_t pr = read(fd, &probe, 1);
                if (pr > 0) {
                    free(buf);
                    close(fd);
                    entry->kind = FK_SKIP_LARGE;
                    entry->raw_size = total + 1;
                    fprintf(stderr, "catdirt: skip large (> %zu): %s\n",
                            opts->max_size, entry->path);
                    return;
                }
                if (pr < 0 && errno == EINTR) {
                    continue;
                }
                if (pr < 0) {
                    free(buf);
                    close(fd);
                    entry->kind = FK_SKIP_ERR;
                    fprintf(stderr, "catdirt: read error '%s': %s\n",
                            entry->path, strerror(errno));
                    return;
                }
                break;
            }
            size_t grow = opts->max_size - total;
            if (grow > 4096U) {
                grow = 4096U;
            }
            cap += grow;
            buf = xrealloc(buf, cap + 1);
        }

        ssize_t nread = read(fd, buf + total, cap - total);
        if (nread < 0) {
            if (errno == EINTR) {
                continue;
            }
            free(buf);
            close(fd);
            entry->kind = FK_SKIP_ERR;
            fprintf(stderr, "catdirt: read error '%s': %s\n",
                    entry->path, strerror(errno));
            return;
        }
        if (nread == 0) {
            break;
        }
        total += (size_t)nread;
    }

    close(fd);
    buf[total] = '\0';
    entry->raw_size = total;

    if (looks_binary((const unsigned char *)buf, total)) {
        free(buf);
        entry->kind = FK_BINARY;
        return;
    }

    entry->kind = FK_TEXT;
    entry->norm_buf = buf;
    entry->norm_len = total;
    split_lines(entry);
}
