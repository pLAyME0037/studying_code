#ifndef CATDIRT_PROC_H_
#define CATDIRT_PROC_H_

#include "common.h"

typedef struct {
    char  *data;
    size_t len;
    int    exit_code; /* -1 on fork/exec/signal failure */
} Proc_Out;

/* Execute argv[0] with argv (NULL-terminated) directly via fork/execvp.
 * Captures stdout into out->data. Never invokes a shell. Returns 0 on ok. */
int proc_capture(const char *const *argv, bool suppress_stderr, Proc_Out *out);

void proc_out_free(Proc_Out *out);

/* Return true if cwd is inside a git work tree. */
bool git_in_repo(void);

/* Collect tracked + untracked non-ignored paths via git ls-files -z. */
int git_list_files(const Str_List *includes, Str_List *out_paths);

/* Collect modified/added/renamed/untracked paths via git diff + ls-files -z. */
int git_list_changed(const Str_List *includes, Str_List *out_paths);

/* Run git diff --no-color -U3 (optional ref) for includes. */
int git_diff_text(const char *ref, const Str_List *includes, Proc_Out *out);
/* Pipe data[0..len) into argv[0]'s stdin via fork/execvp. Never invokes a shell.
 * Returns 0 if child exited 0. */
int proc_pipe_stdin(const char *const *argv, const char *data, size_t len);

/* Archive NUL-free file list via tar -> zstd -T0 -9 (fork/execvp, no shell).
 * Writes out_path and companion <out_path>.MANIFEST.txt. Returns 0 on ok. */
int proc_tar_zst(const char *out_path, const File_List *files, size_t *out_archive_bytes);

#endif
