#ifndef CATDIRTREE_DELTA_H_
#define CATDIRTREE_DELTA_H_

#include "common.h"

/* Find nearest canonical FK_TEXT base (>=70% line similarity) for FK_TEXT files
 * and emit unified diff hunks (ctx=3) when strictly smaller.
 * Returns number of files converted to FK_DELTA. */
size_t delta_build(File_List *files, const bool *skip_outline);

#endif
