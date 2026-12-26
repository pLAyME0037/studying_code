#ifndef CATDIRT_STRIP_H_
#define CATDIRT_STRIP_H_

#include "common.h"

/* Apply configured line-level transforms (--strip-comments, --trim-right,
 * --squeeze-blank, --indent=tab) while preserving original 1-based line numbers. */
void strip_apply_all(File_List *files, const Options *opts);

#endif
