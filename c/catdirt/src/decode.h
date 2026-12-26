#ifndef CATDIRT_DECODE_H_
#define CATDIRT_DECODE_H_

#include <stdio.h>
#include <stdbool.h>

/* Reconstruct files and verify structural integrity from ai-mode stream on in.
 * Writes classic-formatted output to out and summary to stderr.
 * Returns 0 on verified decode, non-zero on error/mismatch. */
int decode_stream(FILE *in, FILE *out, bool stats);

#endif
