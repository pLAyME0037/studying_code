#ifndef CATDIRT_WALK_H_
#define CATDIRT_WALK_H_

#include "common.h"
/* Normalize relative or absolute path (caller frees returned string). */
char *normalize_path(const char *raw);

/* Discover, filter, sort, and deduplicate paths into out. Returns 0 on ok. */
int walk_collect(const Options *opts, File_List *out);
/* Filter, stat, normalize, sort, and deduplicate an explicit path list (e.g. git output). */
int walk_collect_from_paths(const Options *opts, const Str_List *raw_paths,
                            bool ignore_missing, File_List *out);

/* Return true if normalized or raw path matches any -x exclude rule. */
bool walk_path_excluded(const Options *opts, const char *path);

#endif
