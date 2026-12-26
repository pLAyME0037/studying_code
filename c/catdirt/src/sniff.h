#ifndef CATDIRT_SNIFF_H_
#define CATDIRT_SNIFF_H_

#include "common.h"

/* Detect language from path extension. */
Lang_Kind detect_lang(const char *path);

/* Read file once, classify binary/text/skip, and split into Line_Rec slices. */
void sniff_and_load(File_Entry *entry, const Options *opts);

#endif
