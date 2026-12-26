#include "tokens.h"

#include <stdbool.h>

static bool is_ascii_ws(unsigned char b)
{
    return b == ' ' || b == '\t' || b == '\r';
}

static bool is_ascii_alpha_or_us(unsigned char b)
{
    return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || b == '_';
}

static bool is_ascii_digit(unsigned char b)
{
    return b >= '0' && b <= '9';
}

static size_t utf8_step(const unsigned char *buf, size_t pos, size_t len)
{
    unsigned char b0 = buf[pos];
    size_t want = 1;
    if ((b0 & 0xE0U) == 0xC0U) {
        want = 2;
    } else if ((b0 & 0xF0U) == 0xE0U) {
        want = 3;
    } else if ((b0 & 0xF8U) == 0xF0U) {
        want = 4;
    }

    if (pos + want > len) {
        return 1;
    }
    for (size_t i = 1; i < want; i += 1) {
        if ((buf[pos + i] & 0xC0U) != 0x80U) {
            return 1;
        }
    }
    return want;
}

size_t estimate_tokens(const char *buf, size_t len)
{
    if (buf == NULL || len == 0) {
        return 0;
    }

    const unsigned char *p = (const unsigned char *)buf;
    size_t tokens = 0;
    size_t i = 0;

    while (i < len) {
        unsigned char b = p[i];

        if (b == '\n') {
            tokens += 1;
            i += 1;
            continue;
        }

        if (is_ascii_ws(b)) {
            size_t start = i;
            while (i < len && is_ascii_ws(p[i])) {
                i += 1;
            }
            size_t run = i - start;
            /* Single space merges into neighbor token in BPE; count longer runs. */
            if (run >= 2) {
                tokens += (run + 1) / 4;
                if (run < 3) {
                    tokens += 1;
                }
            }
            continue;
        }

        if (is_ascii_alpha_or_us(b)) {
            size_t start = i;
            while (i < len && is_ascii_alpha_or_us(p[i])) {
                i += 1;
            }
            tokens += (i - start + 3) / 4;
            continue;
        }

        if (is_ascii_digit(b)) {
            size_t start = i;
            while (i < len && is_ascii_digit(p[i])) {
                i += 1;
            }
            tokens += (i - start + 2) / 3;
            continue;
        }

        if (b >= 0x80U) {
            size_t step = utf8_step(p, i, len);
            tokens += 1;
            i += step;
            continue;
        }

        /* ASCII punctuation: merge identical runs (e.g. "===="), else 1 per char. */
        size_t start = i;
        while (i < len && p[i] == b) {
            i += 1;
        }
        tokens += (i - start + 3) / 4;
    }

    return tokens;
}
