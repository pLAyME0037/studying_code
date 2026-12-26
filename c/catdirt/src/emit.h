#ifndef CATDIRT_EMIT_H_
#define CATDIRT_EMIT_H_

#include <stdio.h>

#include "common.h"

typedef struct {
    char  *data;
    size_t len;
    size_t cap;
} Emit_Buf;

typedef struct {
    size_t total_files;
    size_t n_text;
    size_t n_dup;
    size_t n_delta;
    size_t n_bin;
    size_t n_skip;
    size_t raw_bytes;
    size_t raw_tokens;
    size_t out_bytes;
    size_t out_tokens;
} Emit_Stats;

void emit_buf_free(Emit_Buf *buf);

/* Render ai-mode output into buf and fill stats (no stdout/stderr I/O). */
void emit_render_ai(const File_List *files, const Block_List *blocks,
                    const Dict_List *dict, const Options *opts,
                    const char *escalated_label,
                    Emit_Buf *out_buf, Emit_Stats *out_stats);

/* Print --stats summary line to stderr. */
void emit_print_stats(const Emit_Stats *stats);

/* Write rendered buffer to out. Returns 0 on ok. */
int emit_write_buf(FILE *out, const Emit_Buf *buf);

/* Emit formatted payload (ai or classic) directly to out. */
int emit_output(FILE *out, const File_List *files, const Block_List *blocks,
                const Dict_List *dict, const Options *opts);

/* Emit --diff payload to out (classic = raw diff, ai = framed @FMT/@META/@DIFF). */
int emit_diff_output(FILE *out, const char *ref, const char *diff_data,
                     size_t diff_len, const Options *opts);

#endif
