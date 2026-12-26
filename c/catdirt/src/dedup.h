#ifndef CATDIRT_DEDUP_H_
#define CATDIRT_DEDUP_H_

#include "common.h"

/* Hash FK_TEXT files with SHA-256 and mark byte-identical copies as FK_DUP.
 * Returns number of duplicate files collapsed. */
size_t dedup_exact_files(File_List *files);

/* Extract repeated >=6-line contiguous blocks (>=200 bytes) into blocks.
 * Skips files marked skip_outline[i] when skip_outline is non-NULL. */
size_t dedup_blocks(File_List *files, const bool *skip_outline,
                    Ln_Mode ln_mode, Block_List *blocks);

/* Build collision-free @DIC (<=64 entries, len >=24, freq >=3, net-gain gated).
 * Scans non-block FK_TEXT lines and @DEFS blocks once. */
size_t dict_build(const File_List *files, const bool *skip_outline,
                  const Block_List *blocks, Dict_List *dict);

void block_list_free(Block_List *blocks);
void dict_list_free(Dict_List *dict);

#endif
