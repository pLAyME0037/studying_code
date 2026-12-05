
#include "cdecldoc.h"

#include <errno.h>
#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

uint8_t g_char_cls[256];

void char_cls_init(void)
{
    unsigned int i;

    for (i = 0; i < 256u; i++) {
        uint8_t m = 0u;
        if (i == ' ' || i == '\t' || i == '\n' || i == '\r' || i == '\v' || i == '\f') {
            m = (uint8_t)(m | CHAR_WS);
        }
        if (i >= 'a' && i <= 'z') {
            m = (uint8_t)(m | CHAR_ALPHA_LOWER | CHAR_IDENT_START | CHAR_IDENT);
            if (i <= 'f') {
                m = (uint8_t)(m | CHAR_HEX);
            }
        }
        if (i >= 'A' && i <= 'Z') {
            m = (uint8_t)(m | CHAR_ALPHA_UPPER | CHAR_IDENT_START | CHAR_IDENT);
            if (i <= 'F') {
                m = (uint8_t)(m | CHAR_HEX);
            }
        }
        if (i >= '0' && i <= '9') {
            m = (uint8_t)(m | CHAR_DIGIT | CHAR_IDENT | CHAR_HEX);
        }
        if (i == '_') {
            m = (uint8_t)(m | CHAR_IDENT_START | CHAR_IDENT);
        }
        g_char_cls[i] = m;
    }
}

char *xstrndup(const char *s, size_t n)
{
    char *out = (char *)malloc(n + 1u);
    if (out == NULL) {
        return NULL;
    }
    if (n > 0u) {
        memcpy(out, s, n);
    }
    out[n] = '\0';
    return out;
}

void buf_init(Buf *b)
{
    b->data = NULL;
    b->len = 0u;
    b->cap = 0u;
}

void buf_free(Buf *b)
{
    free(b->data);
    b->data = NULL;
    b->len = 0u;
    b->cap = 0u;
}

void buf_clear(Buf *b)
{
    b->len = 0u;
    if (b->data != NULL && b->cap > 0u) {
        b->data[0] = '\0';
    }
}

int buf_reserve(Buf *b, size_t extra)
{
    size_t need;
    size_t new_cap;
    char *p;

    if (extra > SIZE_MAX - b->len - 1u) {
        return -1;
    }
    need = b->len + extra + 1u;
    if (need <= b->cap) {
        return 0;
    }

    if (b->cap == 0u) {
        new_cap = 256u;
    } else {
        new_cap = b->cap;
    }
    while (new_cap < need) {
        if (new_cap > SIZE_MAX / 2u) {
            new_cap = need;
            break;
        }
        new_cap *= 2u;
    }

    p = (char *)realloc(b->data, new_cap);
    if (p == NULL) {
        return -1;
    }
    b->data = p;
    b->cap = new_cap;
    return 0;
}

int buf_push_char(Buf *b, char c)
{
    if (buf_reserve(b, 1u) != 0) {
        return -1;
    }
    b->data[b->len] = c;
    b->len += 1u;
    b->data[b->len] = '\0';
    return 0;
}

int buf_append(Buf *b, const char *s, size_t len)
{
    if (len == 0u) {
        return 0;
    }
    if (buf_reserve(b, len) != 0) {
        return -1;
    }
    memcpy(b->data + b->len, s, len);
    b->len += len;
    b->data[b->len] = '\0';
    return 0;
}

int buf_append_str(Buf *b, const char *s)
{
    if (s == NULL) {
        return 0;
    }
    return buf_append(b, s, strlen(s));
}

int buf_append_spaces(Buf *b, size_t count)
{
    if (count == 0u) {
        return 0;
    }
    if (buf_reserve(b, count) != 0) {
        return -1;
    }
    memset(b->data + b->len, ' ', count);
    b->len += count;
    b->data[b->len] = '\0';
    return 0;
}

int buf_append_html_escaped(Buf *b, const char *s, size_t len)
{
    size_t i;
    size_t chunk_start = 0u;

    for (i = 0u; i < len; i++) {
        const char *ent = NULL;
        size_t ent_len = 0u;
        char c = s[i];

        if (c == '&') {
            ent = "&amp;";
            ent_len = 5u;
        } else if (c == '<') {
            ent = "&lt;";
            ent_len = 4u;
        } else if (c == '>') {
            ent = "&gt;";
            ent_len = 4u;
        } else if (c == '"') {
            ent = "&quot;";
            ent_len = 6u;
        }

        if (ent != NULL) {
            if (i > chunk_start) {
                if (buf_append(b, s + chunk_start, i - chunk_start) != 0) {
                    return -1;
                }
            }
            if (buf_append(b, ent, ent_len) != 0) {
                return -1;
            }
            chunk_start = i + 1u;
        }
    }

    if (len > chunk_start) {
        if (buf_append(b, s + chunk_start, len - chunk_start) != 0) {
            return -1;
        }
    }
    return 0;
}

int buf_append_size_t(Buf *b, size_t val)
{
    char tmp[32];
    size_t pos = sizeof(tmp);

    if (val == 0u) {
        return buf_push_char(b, '0');
    }
    while (val > 0u) {
        pos -= 1u;
        tmp[pos] = (char)('0' + (val % 10u));
        val /= 10u;
    }
    return buf_append(b, tmp + pos, sizeof(tmp) - pos);
}

void strvec_init(StrVec *v)
{
    v->items = NULL;
    v->count = 0u;
    v->cap = 0u;
}

void strvec_free(StrVec *v)
{
    size_t i;

    for (i = 0u; i < v->count; i++) {
        free(v->items[i]);
    }
    free(v->items);
    v->items = NULL;
    v->count = 0u;
    v->cap = 0u;
}

static int strvec_grow(StrVec *v)
{
    size_t new_cap;
    char **p;

    if (v->count < v->cap) {
        return 0;
    }
    if (v->cap == 0u) {
        new_cap = 16u;
    } else {
        if (v->cap > SIZE_MAX / 2u / sizeof(char *)) {
            return -1;
        }
        new_cap = v->cap * 2u;
    }
    p = (char **)realloc(v->items, new_cap * sizeof(char *));
    if (p == NULL) {
        return -1;
    }
    v->items = p;
    v->cap = new_cap;
    return 0;
}

int strvec_push_copy(StrVec *v, const char *s, size_t len)
{
    char *copy;

    if (strvec_grow(v) != 0) {
        return -1;
    }
    copy = xstrndup(s, len);
    if (copy == NULL) {
        return -1;
    }
    v->items[v->count] = copy;
    v->count += 1u;
    return 0;
}

int strvec_push_take(StrVec *v, char *owned)
{
    if (owned == NULL) {
        return -1;
    }
    if (strvec_grow(v) != 0) {
        return -1;
    }
    v->items[v->count] = owned;
    v->count += 1u;
    return 0;
}

int strvec_contains(const StrVec *v, const char *s)
{
    size_t i;

    for (i = 0u; i < v->count; i++) {
        if (strcmp(v->items[i], s) == 0) {
            return 1;
        }
    }
    return 0;
}

void itemvec_init(ItemVec *v)
{
    v->items = NULL;
    v->count = 0u;
    v->cap = 0u;
}

void itemvec_free(ItemVec *v)
{
    size_t i;

    for (i = 0u; i < v->count; i++) {
        free(v->items[i].name);
        free(v->items[i].raw_code);
        free(v->items[i].cdecl_query);
        free(v->items[i].cdecl_retry);
        free(v->items[i].typedef_reg);
        free(v->items[i].fallback_exp);
        free(v->items[i].explanation);
    }
    free(v->items);
    v->items = NULL;
    v->count = 0u;
    v->cap = 0u;
}

int itemvec_push(ItemVec *v, const CItem *item)
{
    size_t new_cap;
    CItem *p;

    if (v->count >= v->cap) {
        if (v->cap == 0u) {
            new_cap = 16u;
        } else {
            if (v->cap > SIZE_MAX / 2u / sizeof(CItem)) {
                return -1;
            }
            new_cap = v->cap * 2u;
        }
        p = (CItem *)realloc(v->items, new_cap * sizeof(CItem));
        if (p == NULL) {
            return -1;
        }
        v->items = p;
        v->cap = new_cap;
    }
    v->items[v->count] = *item;
    v->count += 1u;
    return 0;
}

int read_file_all(const char *path, Buf *out)
{
    int fd;
    struct stat st;
    size_t total = 0u;

    buf_clear(out);
    fd = open(path, O_RDONLY);
    if (fd < 0) {
        return -1;
    }
    if (fstat(fd, &st) != 0 || !S_ISREG(st.st_mode)) {
        close(fd);
        return -1;
    }
    if ((uint64_t)st.st_size > CDECLDOC_MAX_FILE_BYTES) {
        close(fd);
        errno = EFBIG;
        return -1;
    }
    if (buf_reserve(out, (size_t)st.st_size) != 0) {
        close(fd);
        return -1;
    }
    out->data[0] = '\0';

    for (;;) {
        char tmp[8192];
        ssize_t n = read(fd, tmp, sizeof(tmp));
        if (n < 0) {
            if (errno == EINTR) {
                continue;
            }
            close(fd);
            return -1;
        }
        if (n == 0) {
            break;
        }
        total += (size_t)n;
        if (total > CDECLDOC_MAX_FILE_BYTES) {
            close(fd);
            errno = EFBIG;
            return -1;
        }
        if (buf_append(out, tmp, (size_t)n) != 0) {
            close(fd);
            return -1;
        }
    }

    close(fd);
    return 0;
}

int write_file_all(const char *path, const char *data, size_t len)
{
    int fd;
    size_t off = 0u;

    fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0644);
    if (fd < 0) {
        return -1;
    }
    while (off < len) {
        ssize_t n = write(fd, data + off, len - off);
        if (n < 0) {
            if (errno == EINTR) {
                continue;
            }
            close(fd);
            return -1;
        }
        off += (size_t)n;
    }
    if (close(fd) != 0) {
        return -1;
    }
    return 0;
}
