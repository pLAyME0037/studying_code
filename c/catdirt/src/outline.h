#ifndef catdirt_OUTLINE_H_
#define catdirt_OUTLINE_H_

#include "common.h"

/* Extract top-level signatures with 1-based start/end lines into entry->outline.
 * Run before dedup_exact_files while FK_TEXT buffers are loaded. */
void outline_build_file(File_Entry *entry);

/* Extract outlines for all FK_TEXT files. */
void outline_build_all(File_List *files);

#endif
