#include "common.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void die_oom(void) {
    fputs("catdirt: out of memory\n", stderr);
    exit(1);
}

void *xmalloc(size_t size) {
    size_t alloc_size = size;
    if (alloc_size == 0) {
        alloc_size = 1;
    }
    void *p = malloc(alloc_size);
    if (p == NULL) {
        die_oom();
    }
    return p;
}

void *xcalloc(size_t nmemb, size_t size) {
    size_t alloc_n = nmemb;
    size_t alloc_s = size;
    if (alloc_n == 0 || alloc_s == 0) {
        alloc_n = 1;
        alloc_s = 1;
    }
    void *p = calloc(alloc_n, alloc_s);
    if (p == NULL) {
        die_oom();
    }
    return p;
}

void *xrealloc(void *ptr, size_t size) {
    size_t alloc_size = size;
    if (alloc_size == 0) {
        alloc_size = 1;
    }
    void *p = realloc(ptr, alloc_size);
    if (p == NULL) {
        die_oom();
    }
    return p;
}

char *xstrdup(const char *s) {
    size_t n = strlen(s);
    char *copy = xmalloc(n + 1);
    memcpy(copy, s, n + 1);
    return copy;
}

char *xstrndup(const char *s, size_t n) {
    char *copy = xmalloc(n + 1);
    if (n > 0) {
        memcpy(copy, s, n);
    }
    copy[n] = '\0';
    return copy;
}

void str_list_push(Str_List *list, char *owned) {
    if (list->count == list->capacity) {
        size_t new_cap = 16;
        if (list->capacity > 0) {
            if (list->capacity > SIZE_MAX / 2) {
                die_oom();
            }
            new_cap = list->capacity * 2;
        }
        if (new_cap > SIZE_MAX / sizeof(char *)) {
            die_oom();
        }
        list->items = xrealloc(list->items, new_cap * sizeof(char *));
        list->capacity = new_cap;
    }
    list->items[list->count] = owned;
    list->count += 1;
}

void str_list_free(Str_List *list) {
    for (size_t i = 0; i < list->count; i += 1) {
        free(list->items[i]);
    }
    free(list->items);
    list->items = NULL;
    list->count = 0;
    list->capacity = 0;
}

void file_list_push(File_List *list, File_Entry entry) {
    if (list->count == list->capacity) {
        size_t new_cap = 32;
        if (list->capacity > 0) {
            if (list->capacity > SIZE_MAX / 2) {
                die_oom();
            }
            new_cap = list->capacity * 2;
        }
        if (new_cap > SIZE_MAX / sizeof(File_Entry)) {
            die_oom();
        }
        list->items = xrealloc(list->items, new_cap * sizeof(File_Entry));
        list->capacity = new_cap;
    }
    list->items[list->count] = entry;
    list->count += 1;
}

void file_list_free(File_List *list) {
    for (size_t i = 0; i < list->count; i += 1) {
        File_Entry *e = &list->items[i];
        free(e->path);
        free(e->delta_text);
        free(e->deps.items);
        free(e->outline.items);
        free(e->norm_buf);
        free(e->lines);
    }
    free(list->items);
    list->items = NULL;
    list->count = 0;
    list->capacity = 0;
}

void options_init(Options *opts) {
    memset(opts, 0, sizeof(*opts));
    opts->max_size             = CATDIRT_DEFAULT_MAX_SIZE;
    opts->follow_symlinks      = false;
    opts->ln_mode              = LN_EVERY;
    opts->ln_explicit          = false;
    opts->fmt_mode             = FMT_AI;
    opts->level                = 1;
    opts->level_explicit       = false;
    opts->dedup_files          = true;
    opts->dedup_files_explicit = false;
    opts->dedup_blocks         = false;
    opts->dict                 = false;
    opts->delta                = false;
    opts->trim_right           = false;
    opts->squeeze_blank        = false;
    opts->collapse_ws          = false;
    opts->indent_mode          = INDENT_KEEP;
    opts->strip_comments       = false;
    opts->graph                = true;
    opts->graph_explicit       = false;
    opts->outline              = false;
    opts->gitignore            = true;
    opts->gitignore_explicit   = false;
    opts->changed              = false;
    opts->diff_mode            = false;
    opts->diff_ref             = NULL;
    opts->max_tokens           = 0;
    opts->copy                 = false;
    opts->tar_zst_path         = NULL;
    opts->decode_mode          = false;
    opts->stats                = false;
    opts->no_legend            = false;
}

void options_free(Options *opts) {
    str_list_free(&opts->includes);
    str_list_free(&opts->excludes);
    str_list_free(&opts->skip_exts);
    str_list_free(&opts->focus);
    free(opts->diff_ref);
    opts->diff_ref = NULL;
    free(opts->tar_zst_path);
    opts->tar_zst_path = NULL;
}
