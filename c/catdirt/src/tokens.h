#ifndef CATDIRT_TOKENS_H_
#define CATDIRT_TOKENS_H_

#include <stddef.h>

/* Fast heuristic token count for code, punctuation, and UTF-8 text. */
size_t estimate_tokens(const char *buf, size_t len);

#endif
