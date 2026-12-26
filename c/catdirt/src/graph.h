#ifndef CATDIRT_GRAPH_H_
#define CATDIRT_GRAPH_H_

#include "common.h"

/* Resolve local includes/imports/src/href edges into each File_Entry.deps.
 * Run before dedup_exact_files so every FK_TEXT buffer is still loaded.
 * Returns total number of resolved edges. */
size_t graph_build(File_List *files);

#endif // CATDIRT_GRAPH_H_
