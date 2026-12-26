#include "walk.h"

#include <dirent.h>
#include <errno.h>
#include <fnmatch.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>

typedef struct {
    dev_t dev;
    ino_t ino;
    bool  occupied;
} Dev_Ino_Slot;

typedef struct {
    Dev_Ino_Slot *slots;
    size_t        count;
    size_t        capacity;
} Dev_Ino_Set;

typedef struct {
    char *raw;
    char *norm;
    bool  has_trailing_slash;
    bool  has_glob;
    bool  has_slash;
    bool  starts_globstar;
} Exc_Rule;

typedef struct {
    Exc_Rule *items;
    size_t    count;
    size_t    capacity;
} Exc_List;

typedef struct {
    const Options *opts;
    Exc_List       exc_rules;
    Dev_Ino_Set    visited_dirs;
    File_List     *out;
} Walk_Ctx;

static uint64_t splitmix64(uint64_t x)
{
    x += 0x9e3779b97f4a7c15ULL;
    x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
    x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
    return x ^ (x >> 31);
}

static uint64_t hash_dev_ino(dev_t dev, ino_t ino)
{
    uint64_t h1 = splitmix64((uint64_t)dev);
    uint64_t h2 = splitmix64((uint64_t)ino + 0x517cc1b727220a95ULL);
    return h1 ^ (h2 + 0x9e3779b97f4a7c15ULL + (h1 << 6) + (h1 >> 2));
}

static void dev_ino_set_init(Dev_Ino_Set *set)
{
    set->capacity = 64;
    set->count = 0;
    set->slots = xcalloc(set->capacity, sizeof(Dev_Ino_Slot));
}

static void dev_ino_set_free(Dev_Ino_Set *set)
{
    free(set->slots);
    set->slots = NULL;
    set->count = 0;
    set->capacity = 0;
}

static void dev_ino_set_grow(Dev_Ino_Set *set)
{
    size_t new_cap = set->capacity * 2;
    Dev_Ino_Slot *new_slots = xcalloc(new_cap, sizeof(Dev_Ino_Slot));
    size_t mask = new_cap - 1;

    for (size_t i = 0; i < set->capacity; i += 1) {
        if (!set->slots[i].occupied) {
            continue;
        }
        size_t idx = (size_t)(hash_dev_ino(set->slots[i].dev, set->slots[i].ino) & mask);
        while (new_slots[idx].occupied) {
            idx = (idx + 1) & mask;
        }
        new_slots[idx] = set->slots[i];
    }

    free(set->slots);
    set->slots = new_slots;
    set->capacity = new_cap;
}

/* Returns true if inserted (not seen before), false if already visited. */
static bool dev_ino_set_insert(Dev_Ino_Set *set, dev_t dev, ino_t ino)
{
    if ((set->count + 1) * 2 > set->capacity) {
        dev_ino_set_grow(set);
    }

    size_t mask = set->capacity - 1;
    size_t idx = (size_t)(hash_dev_ino(dev, ino) & mask);
    while (set->slots[idx].occupied) {
        if (set->slots[idx].dev == dev && set->slots[idx].ino == ino) {
            return false;
        }
        idx = (idx + 1) & mask;
    }

    set->slots[idx].dev = dev;
    set->slots[idx].ino = ino;
    set->slots[idx].occupied = true;
    set->count += 1;
    return true;
}

char *normalize_path(const char *raw)
{
    size_t len = strlen(raw);
    char *buf = xmalloc(len + 2);
    size_t i = 0;
    size_t o = 0;

    bool is_abs = (len > 0 && raw[0] == '/');
    if (is_abs) {
        buf[o] = '/';
        o += 1;
        while (i < len && raw[i] == '/') {
            i += 1;
        }
    } else {
        while (i + 1 < len && raw[i] == '.' && raw[i + 1] == '/') {
            i += 2;
            while (i < len && raw[i] == '/') {
                i += 1;
            }
        }
    }

    while (i < len) {
        if (raw[i] == '/') {
            while (i < len && raw[i] == '/') {
                i += 1;
            }
            if (i < len) {
                /* Skip internal "./" segments. */
                while (i + 1 < len && raw[i] == '.' && raw[i + 1] == '/') {
                    i += 2;
                    while (i < len && raw[i] == '/') {
                        i += 1;
                    }
                }
                if (i < len) {
                    if (o > 0 && buf[o - 1] != '/') {
                        buf[o] = '/';
                        o += 1;
                    }
                }
            }
            continue;
        }
        buf[o] = raw[i];
        o += 1;
        i += 1;
    }

    /* Strip trailing "/." */
    while (o >= 2 && buf[o - 2] == '/' && buf[o - 1] == '.') {
        o -= 2;
    }
    /* Strip trailing '/' except root "/" */
    while (o > 1 && buf[o - 1] == '/') {
        o -= 1;
    }

    if (o == 0) {
        buf[0] = '.';
        o = 1;
    }
    buf[o] = '\0';
    return buf;
}

static char *join_path(const char *dir, const char *name)
{
    size_t dlen = strlen(dir);
    size_t nlen = strlen(name);

    if (dlen == 1 && dir[0] == '.') {
        return xstrndup(name, nlen);
    }

    bool need_slash = (dlen > 0 && dir[dlen - 1] != '/');
    size_t total = dlen + nlen + 1;
    if (need_slash) {
        total += 1;
    }

    char *out = xmalloc(total);
    memcpy(out, dir, dlen);
    size_t pos = dlen;
    if (need_slash) {
        out[pos] = '/';
        pos += 1;
    }
    memcpy(out + pos, name, nlen);
    out[pos + nlen] = '\0';
    return out;
}

static bool has_glob_meta(const char *s)
{
    for (size_t i = 0; s[i] != '\0'; i += 1) {
        if (s[i] == '*' || s[i] == '?' || s[i] == '[') {
            return true;
        }
    }
    return false;
}

static bool match_segment(const char *ps, size_t plen, const char *ss, size_t slen)
{
    char pstack[256];
    char sstack[256];
    char *pbuf = pstack;
    char *sbuf = sstack;
    bool pheap = false;
    bool sheap = false;

    if (plen + 1 > sizeof(pstack)) {
        pbuf = xmalloc(plen + 1);
        pheap = true;
    }
    if (slen + 1 > sizeof(sstack)) {
        sbuf = xmalloc(slen + 1);
        sheap = true;
    }

    memcpy(pbuf, ps, plen);
    pbuf[plen] = '\0';
    memcpy(sbuf, ss, slen);
    sbuf[slen] = '\0';

    int rc = fnmatch(pbuf, sbuf, 0);

    if (pheap) {
        free(pbuf);
    }
    if (sheap) {
        free(sbuf);
    }
    return rc == 0;
}

static const char *next_seg(const char *p, const char **seg_start, size_t *seg_len)
{
    *seg_start = p;
    size_t len = 0;
    while (p[len] != '\0' && p[len] != '/') {
        len += 1;
    }
    *seg_len = len;
    if (p[len] == '/') {
        return p + len + 1;
    }
    return p + len;
}

/* Segment-level glob matcher supporting '**', '*', '?', and '[...]'. */
static bool glob_match(const char *pat, const char *path)
{
    const char *p = pat;
    const char *s = path;
    const char *star_p = NULL;
    const char *star_s = NULL;

    while (*s != '\0') {
        if (*p != '\0') {
            const char *ps = NULL;
            size_t plen = 0;
            const char *p_next = next_seg(p, &ps, &plen);

            if (plen == 2 && ps[0] == '*' && ps[1] == '*') {
                star_p = p_next;
                star_s = s;
                p = p_next;
                continue;
            }

            const char *ss = NULL;
            size_t slen = 0;
            const char *s_next = next_seg(s, &ss, &slen);

            if (match_segment(ps, plen, ss, slen)) {
                p = p_next;
                s = s_next;
                continue;
            }
        }

        if (star_p != NULL) {
            const char *ss = NULL;
            size_t slen = 0;
            const char *star_s_next = next_seg(star_s, &ss, &slen);
            star_s = star_s_next;
            s = star_s_next;
            p = star_p;
            continue;
        }
        return false;
    }

    while (*p != '\0') {
        const char *ps = NULL;
        size_t plen = 0;
        const char *p_next = next_seg(p, &ps, &plen);
        if (plen == 2 && ps[0] == '*' && ps[1] == '*') {
            p = p_next;
            continue;
        }
        return false;
    }

    return true;
}

static char *concat_str3(const char *a, const char *b, const char *c)
{
    size_t al = strlen(a);
    size_t bl = strlen(b);
    size_t cl = strlen(c);
    char *out = xmalloc(al + bl + cl + 1);
    memcpy(out, a, al);
    memcpy(out + al, b, bl);
    memcpy(out + al + bl, c, cl);
    out[al + bl + cl] = '\0';
    return out;
}

static void exc_list_init(Exc_List *list, const Str_List *raw_excludes)
{
    list->items = NULL;
    list->count = 0;
    list->capacity = raw_excludes->count;
    if (list->capacity == 0) {
        return;
    }
    list->items = xcalloc(list->capacity, sizeof(Exc_Rule));

    for (size_t i = 0; i < raw_excludes->count; i += 1) {
        const char *raw = raw_excludes->items[i];
        size_t rlen = strlen(raw);
        if (rlen == 0) {
            continue;
        }
        Exc_Rule *rule = &list->items[list->count];
        rule->raw = xstrdup(raw);
        rule->has_trailing_slash = (raw[rlen - 1] == '/');
        rule->norm = normalize_path(raw);
        rule->has_glob = has_glob_meta(rule->norm);
        rule->has_slash = (strchr(rule->norm, '/') != NULL);
        rule->starts_globstar = (strncmp(rule->norm, "**/", 3) == 0);
        list->count += 1;
    }
}

static void exc_list_free(Exc_List *list)
{
    for (size_t i = 0; i < list->count; i += 1) {
        free(list->items[i].raw);
        free(list->items[i].norm);
    }
    free(list->items);
    list->items = NULL;
    list->count = 0;
    list->capacity = 0;
}

static bool match_with_subtree(const char *pat, const char *path)
{
    if (glob_match(pat, path)) {
        return true;
    }
    char *sub = concat_str3(pat, "/**", "");
    bool hit = glob_match(sub, path);
    free(sub);
    return hit;
}

static bool is_excluded(const Exc_List *exc, const char *path)
{
    for (size_t i = 0; i < exc->count; i += 1) {
        const Exc_Rule *rule = &exc->items[i];
        const char *p = rule->norm;

        if (rule->has_trailing_slash || !rule->has_glob) {
            if (match_with_subtree(p, path)) {
                return true;
            }
            if (p[0] != '/' && !rule->starts_globstar) {
                char *any = concat_str3("**/", p, "");
                bool hit = match_with_subtree(any, path);
                free(any);
                if (hit) {
                    return true;
                }
            }
            continue;
        }

        if (rule->starts_globstar) {
            if (match_with_subtree(p, path)) {
                return true;
            }
            continue;
        }

        if (rule->has_slash) {
            if (glob_match(p, path)) {
                return true;
            }
            continue;
        }

        /* Bare glob (e.g. "*.o", "*.min.js"): match basename at any depth. */
        char *any = concat_str3("**/", p, "");
        bool hit = glob_match(any, path);
        free(any);
        if (hit) {
            return true;
        }
    }
    return false;
}

static bool is_skipped_ext(const Str_List *exts, const char *path)
{
    if (exts->count == 0) {
        return false;
    }
    const char *slash = strrchr(path, '/');
    const char *base = path;
    if (slash != NULL) {
        base = slash + 1;
    }
    size_t blen = strlen(base);

    for (size_t i = 0; i < exts->count; i += 1) {
        const char *ext = exts->items[i];
        size_t elen = strlen(ext);
        if (elen == 0) {
            continue;
        }
        /* Require at least one char before the dot (skip dotfiles like ".lock"). */
        if (blen <= elen + 1) {
            continue;
        }
        size_t dot_pos = blen - elen - 1;
        if (base[dot_pos] == '.' && strcmp(base + dot_pos + 1, ext) == 0) {
            return true;
        }
    }
    return false;
}

static int cmp_str_ptr(const void *a, const void *b)
{
    const char *sa = *(const char *const *)a;
    const char *sb = *(const char *const *)b;
    return strcmp(sa, sb);
}

static int cmp_file_entry(const void *a, const void *b)
{
    const File_Entry *fa = (const File_Entry *)a;
    const File_Entry *fb = (const File_Entry *)b;
    return strcmp(fa->path, fb->path);
}

static int stat_path(const char *path, bool follow_symlinks, struct stat *st)
{
    if (follow_symlinks) {
        return stat(path, st);
    }
    return lstat(path, st);
}

static void record_file(Walk_Ctx *ctx, const char *path)
{
    if (is_skipped_ext(&ctx->opts->skip_exts, path)) {
        return;
    }
    File_Entry entry;
    memset(&entry, 0, sizeof(entry));
    entry.path = xstrdup(path);
    file_list_push(ctx->out, entry);
}

static void walk_dir(Walk_Ctx *ctx, const char *dir_path, const struct stat *dir_st)
{
    if (!dev_ino_set_insert(&ctx->visited_dirs, dir_st->st_dev, dir_st->st_ino)) {
        return;
    }

    DIR *dp = opendir(dir_path);
    if (dp == NULL) {
        fprintf(stderr, "catdirt: cannot open dir '%s': %s\n", dir_path, strerror(errno));
        return;
    }

    Str_List names = {0};
    errno = 0;
    struct dirent *de = NULL;
    while ((de = readdir(dp)) != NULL) {
        if (strcmp(de->d_name, ".") == 0 || strcmp(de->d_name, "..") == 0) {
            continue;
        }
        str_list_push(&names, xstrdup(de->d_name));
    }
    if (errno != 0) {
        fprintf(stderr, "catdirt: error reading dir '%s': %s\n", dir_path, strerror(errno));
    }
    closedir(dp);

    if (names.count > 1) {
        qsort(names.items, names.count, sizeof(char *), cmp_str_ptr);
    }

    for (size_t i = 0; i < names.count; i += 1) {
        char *child = join_path(dir_path, names.items[i]);

        if (is_excluded(&ctx->exc_rules, child)) {
            free(child);
            continue;
        }

        struct stat st;
        if (stat_path(child, ctx->opts->follow_symlinks, &st) != 0) {
            fprintf(stderr, "catdirt: cannot stat '%s': %s\n", child, strerror(errno));
            free(child);
            continue;
        }

        if (S_ISDIR(st.st_mode)) {
            walk_dir(ctx, child, &st);
        } else if (S_ISREG(st.st_mode)) {
            record_file(ctx, child);
        }
        free(child);
    }

    str_list_free(&names);
}

static void dedup_sorted_paths(File_List *list)
{
    if (list->count <= 1) {
        return;
    }
    size_t w = 1;
    for (size_t r = 1; r < list->count; r += 1) {
        if (strcmp(list->items[r].path, list->items[w - 1].path) == 0) {
            free(list->items[r].path);
            list->items[r].path = NULL;
            continue;
        }
        if (w != r) {
            list->items[w] = list->items[r];
        }
        w += 1;
    }
    list->count = w;
}

int walk_collect(const Options *opts, File_List *out)
{
    Walk_Ctx ctx;
    memset(&ctx, 0, sizeof(ctx));
    ctx.opts = opts;
    ctx.out = out;
    exc_list_init(&ctx.exc_rules, &opts->excludes);
    dev_ino_set_init(&ctx.visited_dirs);

    for (size_t i = 0; i < opts->includes.count; i += 1) {
        char *inc = normalize_path(opts->includes.items[i]);

        if (is_excluded(&ctx.exc_rules, inc)) {
            free(inc);
            continue;
        }

        struct stat st;
        if (stat_path(inc, opts->follow_symlinks, &st) != 0) {
            fprintf(stderr, "catdirt: cannot stat '%s': %s\n", inc, strerror(errno));
            free(inc);
            continue;
        }

        if (S_ISDIR(st.st_mode)) {
            walk_dir(&ctx, inc, &st);
        } else if (S_ISREG(st.st_mode)) {
            record_file(&ctx, inc);
        } else if (S_ISLNK(st.st_mode)) {
            fprintf(stderr, "catdirt: skip symlink (use --follow-symlinks): %s\n", inc);
        } else {
            fprintf(stderr, "catdirt: skip non-regular file: %s\n", inc);
        }
        free(inc);
    }

    exc_list_free(&ctx.exc_rules);
    dev_ino_set_free(&ctx.visited_dirs);

    if (out->count > 1) {
        qsort(out->items, out->count, sizeof(File_Entry), cmp_file_entry);
        dedup_sorted_paths(out);
    }

    for (size_t i = 0; i < out->count; i += 1) {
        out->items[i].id = i + 1;
    }

    return 0;
}

bool walk_path_excluded(const Options *opts, const char *path)
{
    Exc_List exc_rules = {0};
    exc_list_init(&exc_rules, &opts->excludes);
    char *norm = normalize_path(path);
    bool hit = is_excluded(&exc_rules, norm);
    free(norm);
    exc_list_free(&exc_rules);
    return hit;
}

int walk_collect_from_paths(const Options *opts, const Str_List *raw_paths,
                            bool ignore_missing, File_List *out)
{
    Exc_List exc_rules = {0};
    exc_list_init(&exc_rules, &opts->excludes);

    for (size_t i = 0; i < raw_paths->count; i += 1) {
        char *norm = normalize_path(raw_paths->items[i]);
        if (is_excluded(&exc_rules, norm)) {
            free(norm);
            continue;
        }
        if (is_skipped_ext(&opts->skip_exts, norm)) {
            free(norm);
            continue;
        }

        struct stat st;
        if (stat_path(norm, opts->follow_symlinks, &st) != 0) {
            if (!(ignore_missing && errno == ENOENT)) {
                fprintf(stderr, "catdirt: cannot stat '%s': %s\n", norm, strerror(errno));
            }
            free(norm);
            continue;
        }
        if (!S_ISREG(st.st_mode)) {
            free(norm);
            continue;
        }

        File_Entry entry;
        memset(&entry, 0, sizeof(entry));
        entry.path = norm;
        file_list_push(out, entry);
    }

    exc_list_free(&exc_rules);

    if (out->count > 1) {
        qsort(out->items, out->count, sizeof(File_Entry), cmp_file_entry);
        dedup_sorted_paths(out);
    }

    for (size_t i = 0; i < out->count; i += 1) {
        out->items[i].id = i + 1;
    }

    return 0;
}
