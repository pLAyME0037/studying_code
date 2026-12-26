#include "graph.h"

#include <ctype.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    const char *path;
    size_t      path_len;
    size_t      file_id;
    uint64_t    hash;
    bool        occupied;
} Path_Slot;

typedef struct {
    Path_Slot *slots;
    size_t     count;
    size_t     capacity;
} Path_Map;

typedef struct {
    const char *ptr;
    size_t      len;
} Seg_Slice;

typedef struct {
    Seg_Slice *items;
    size_t     count;
    size_t     capacity;
} Seg_List;

typedef struct {
    const File_List *files;
    Path_Map         map;
} Graph_Ctx;

static uint64_t fnv1a_str(const char *s, size_t len)
{
    uint64_t h = 14695981039346656037ULL;
    for (size_t i = 0; i < len; i += 1) {
        h ^= (uint64_t)(unsigned char)s[i];
        h *= 1099511628211ULL;
    }
    return h;
}

static void path_map_init(Path_Map *m, size_t hint)
{
    size_t cap = 64;
    while (cap < hint * 2) {
        if (cap > SIZE_MAX / 2) {
            break;
        }
        cap *= 2;
    }
    m->slots = xcalloc(cap, sizeof(Path_Slot));
    m->count = 0;
    m->capacity = cap;
}

static void path_map_free(Path_Map *m)
{
    free(m->slots);
    m->slots = NULL;
    m->count = 0;
    m->capacity = 0;
}

static void path_map_insert(Path_Map *m, const char *path, size_t file_id)
{
    size_t len = strlen(path);
    uint64_t h = fnv1a_str(path, len);

    if ((m->count + 1) * 2 > m->capacity) {
        size_t new_cap = m->capacity * 2;
        Path_Slot *new_slots = xcalloc(new_cap, sizeof(Path_Slot));
        size_t new_mask = new_cap - 1;
        for (size_t i = 0; i < m->capacity; i += 1) {
            if (!m->slots[i].occupied) {
                continue;
            }
            size_t idx = (size_t)(m->slots[i].hash & new_mask);
            while (new_slots[idx].occupied) {
                idx = (idx + 1) & new_mask;
            }
            new_slots[idx] = m->slots[i];
        }
        free(m->slots);
        m->slots = new_slots;
        m->capacity = new_cap;
    }

    size_t mask = m->capacity - 1;
    size_t idx = (size_t)(h & mask);
    while (m->slots[idx].occupied) {
        if (m->slots[idx].hash == h &&
            m->slots[idx].path_len == len &&
            memcmp(m->slots[idx].path, path, len) == 0) {
            return;
        }
        idx = (idx + 1) & mask;
    }

    m->slots[idx].path = path;
    m->slots[idx].path_len = len;
    m->slots[idx].file_id = file_id;
    m->slots[idx].hash = h;
    m->slots[idx].occupied = true;
    m->count += 1;
}

/* Returns 1-based file_id, or 0 if not found. */
static size_t path_map_find(const Path_Map *m, const char *path)
{
    size_t len = strlen(path);
    uint64_t h = fnv1a_str(path, len);
    size_t mask = m->capacity - 1;
    size_t idx = (size_t)(h & mask);

    while (m->slots[idx].occupied) {
        if (m->slots[idx].hash == h &&
            m->slots[idx].path_len == len &&
            memcmp(m->slots[idx].path, path, len) == 0) {
            return m->slots[idx].file_id;
        }
        idx = (idx + 1) & mask;
    }
    return 0;
}

static void seg_push(Seg_List *list, const char *ptr, size_t len)
{
    if (list->count == list->capacity) {
        size_t new_cap = 16;
        if (list->capacity > 0) {
            new_cap = list->capacity * 2;
        }
        list->items = xrealloc(list->items, new_cap * sizeof(Seg_Slice));
        list->capacity = new_cap;
    }
    list->items[list->count].ptr = ptr;
    list->items[list->count].len = len;
    list->count += 1;
}

static char *dirname_alloc(const char *path)
{
    const char *slash = strrchr(path, '/');
    if (slash == NULL) {
        return xstrdup("");
    }
    return xstrndup(path, (size_t)(slash - path));
}

/* Join base_dir + ref and collapse '.' and '..' segments cleanly. */
static char *resolve_norm_join(const char *base_dir, const char *ref)
{
    size_t rlen = strlen(ref);
    /* Strip URL query/fragment if present. */
    size_t clean_len = rlen;
    for (size_t i = 0; i < rlen; i += 1) {
        if (ref[i] == '?' || ref[i] == '#') {
            clean_len = i;
            break;
        }
    }
    if (clean_len == 0) {
        return NULL;
    }

    char *joined = NULL;
    if (ref[0] == '/') {
        joined = xstrndup(ref + 1, clean_len - 1);
    } else if (base_dir[0] == '\0') {
        joined = xstrndup(ref, clean_len);
    } else {
        size_t blen = strlen(base_dir);
        joined = xmalloc(blen + 1 + clean_len + 1);
        memcpy(joined, base_dir, blen);
        joined[blen] = '/';
        memcpy(joined + blen + 1, ref, clean_len);
        joined[blen + 1 + clean_len] = '\0';
    }

    Seg_List segs = {0};
    const char *p = joined;
    while (*p != '\0') {
        while (*p == '/') {
            p += 1;
        }
        if (*p == '\0') {
            break;
        }
        const char *start = p;
        while (*p != '\0' && *p != '/') {
            p += 1;
        }
        size_t len = (size_t)(p - start);
        if (len == 1 && start[0] == '.') {
            continue;
        }
        if (len == 2 && start[0] == '.' && start[1] == '.') {
            if (segs.count > 0 &&
                !(segs.items[segs.count - 1].len == 2 &&
                  segs.items[segs.count - 1].ptr[0] == '.' &&
                  segs.items[segs.count - 1].ptr[1] == '.')) {
                segs.count -= 1;
            } else {
                seg_push(&segs, start, len);
            }
            continue;
        }
        seg_push(&segs, start, len);
    }

    size_t out_len = 0;
    for (size_t i = 0; i < segs.count; i += 1) {
        if (i > 0) {
            out_len += 1;
        }
        out_len += segs.items[i].len;
    }

    char *out = NULL;
    if (out_len > 0) {
        out = xmalloc(out_len + 1);
        size_t pos = 0;
        for (size_t i = 0; i < segs.count; i += 1) {
            if (i > 0) {
                out[pos] = '/';
                pos += 1;
            }
            memcpy(out + pos, segs.items[i].ptr, segs.items[i].len);
            pos += segs.items[i].len;
        }
        out[pos] = '\0';
    }

    free(segs.items);
    free(joined);
    return out;
}

static size_t find_unique_suffix(const File_List *files, const char *suffix)
{
    size_t slen = strlen(suffix);
    if (slen == 0) {
        return 0;
    }

    size_t hit_id = 0;
    size_t hits = 0;
    for (size_t i = 0; i < files->count; i += 1) {
        const char *p = files->items[i].path;
        size_t plen = strlen(p);
        if (plen == slen && memcmp(p, suffix, slen) == 0) {
            return files->items[i].id;
        }
        if (plen > slen + 1 &&
            p[plen - slen - 1] == '/' &&
            memcmp(p + plen - slen, suffix, slen) == 0) {
            hit_id = files->items[i].id;
            hits += 1;
            if (hits > 1) {
                return 0;
            }
        }
    }
    return hit_id;
}

static bool has_url_scheme(const char *ref)
{
    if (strncmp(ref, "//", 2) == 0) {
        return true;
    }
    if (ref[0] == '#') {
        return true;
    }
    for (size_t i = 0; ref[i] != '\0'; i += 1) {
        unsigned char c = (unsigned char)ref[i];
        if (c == ':') {
            return i > 0;
        }
        if (c == '/' || c == '?' || c == '#') {
            return false;
        }
        if (!isalnum(c) && c != '+' && c != '-' && c != '.') {
            return false;
        }
    }
    return false;
}

static void deps_add_unique(Size_List *deps, size_t self_id, size_t target_id)
{
    if (target_id == 0 || target_id == self_id) {
        return;
    }
    for (size_t i = 0; i < deps->count; i += 1) {
        if (deps->items[i] == target_id) {
            return;
        }
    }
    if (deps->count == deps->capacity) {
        size_t new_cap = 8;
        if (deps->capacity > 0) {
            new_cap = deps->capacity * 2;
        }
        deps->items = xrealloc(deps->items, new_cap * sizeof(size_t));
        deps->capacity = new_cap;
    }
    deps->items[deps->count] = target_id;
    deps->count += 1;
}

static int cmp_size_t(const void *a, const void *b)
{
    size_t sa = *(const size_t *)a;
    size_t sb = *(const size_t *)b;
    if (sa < sb) {
        return -1;
    }
    if (sa > sb) {
        return 1;
    }
    return 0;
}

static size_t resolve_with_exts(const Graph_Ctx *ctx, const char *base, const char *const *exts, size_t ext_count)
{
    size_t id = path_map_find(&ctx->map, base);
    if (id != 0) {
        return id;
    }
    size_t blen = strlen(base);
    for (size_t i = 0; i < ext_count; i += 1) {
        size_t elen = strlen(exts[i]);
        char *cand = xmalloc(blen + elen + 1);
        memcpy(cand, base, blen);
        memcpy(cand + blen, exts[i], elen);
        cand[blen + elen] = '\0';
        id = path_map_find(&ctx->map, cand);
        free(cand);
        if (id != 0) {
            return id;
        }
    }
    return 0;
}

static size_t resolve_ref(const Graph_Ctx *ctx,
                          const char *base_dir,
                          const char *ref,
                          bool allow_suffix,
                          const char *const *exts,
                          size_t ext_count)
{
    if (ref == NULL || ref[0] == '\0' || has_url_scheme(ref)) {
        return 0;
    }

    char *rel = resolve_norm_join(base_dir, ref);
    size_t id = 0;
    if (rel != NULL) {
        id = resolve_with_exts(ctx, rel, exts, ext_count);
        free(rel);
        if (id != 0) {
            return id;
        }
    }

    char *from_root = resolve_norm_join("", ref);
    if (from_root != NULL) {
        id = resolve_with_exts(ctx, from_root, exts, ext_count);
        if (id == 0 && allow_suffix) {
            id = find_unique_suffix(ctx->files, from_root);
        }
        free(from_root);
    }
    return id;
}

static const char *skip_ws(const char *s, const char *end)
{
    while (s < end && (*s == ' ' || *s == '\t' || *s == '\r')) {
        s += 1;
    }
    return s;
}

static bool starts_with_kw(const char *s, const char *end, const char *kw)
{
    size_t klen = strlen(kw);
    if ((size_t)(end - s) < klen) {
        return false;
    }
    if (memcmp(s, kw, klen) != 0) {
        return false;
    }
    if ((size_t)(end - s) == klen) {
        return true;
    }
    unsigned char next = (unsigned char)s[klen];
    return !isalnum(next) && next != '_';
}

static bool extract_quoted(const char *s, const char *end, char **out, const char **after)
{
    if (s >= end || (*s != '"' && *s != '\'')) {
        return false;
    }
    char q = *s;
    s += 1;
    const char *start = s;
    while (s < end && *s != q) {
        if (*s == '\\' && s + 1 < end) {
            s += 2;
            continue;
        }
        s += 1;
    }
    if (s >= end) {
        return false;
    }
    *out = xstrndup(start, (size_t)(s - start));
    if (after != NULL) {
        *after = s + 1;
    }
    return true;
}

static void scan_c_include(const Graph_Ctx *ctx, File_Entry *e, const char *base_dir,
                           const char *line, const char *end)
{
    const char *p = skip_ws(line, end);
    if (p >= end || *p != '#') {
        return;
    }
    p = skip_ws(p + 1, end);
    if (!starts_with_kw(p, end, "include")) {
        return;
    }
    p = skip_ws(p + 7, end);
    if (p >= end) {
        return;
    }

    char close_ch = '\0';
    bool local = false;
    if (*p == '"') {
        close_ch = '"';
        local = true;
    } else if (*p == '<') {
        close_ch = '>';
        local = false;
    } else {
        return;
    }

    p += 1;
    const char *start = p;
    while (p < end && *p != close_ch) {
        p += 1;
    }
    if (p >= end || p == start) {
        return;
    }

    char *ref = xstrndup(start, (size_t)(p - start));
    size_t target = resolve_ref(ctx, base_dir, ref, local, NULL, 0);
    deps_add_unique(&e->deps, e->id, target);
    free(ref);
}

static bool match_ci_prefix(const char *s, const char *end, const char *kw)
{
    size_t klen = strlen(kw);
    if ((size_t)(end - s) < klen) {
        return false;
    }
    for (size_t i = 0; i < klen; i += 1) {
        if (tolower((unsigned char)s[i]) != tolower((unsigned char)kw[i])) {
            return false;
        }
    }
    return true;
}

static void scan_js_line(const Graph_Ctx *ctx, File_Entry *e, const char *base_dir,
                         const char *line, const char *end)
{
    static const char *const js_exts[] = {
        ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
        "/index.ts", "/index.tsx", "/index.js", "/index.jsx",
    };
    const size_t js_ext_count = sizeof(js_exts) / sizeof(js_exts[0]);

    const char *p = skip_ws(line, end);
    if (p + 1 < end && p[0] == '/' && p[1] == '/') {
        return;
    }
    if (p < end && p[0] == '*') {
        return;
    }

    while (p < end) {
        if (p + 1 < end && p[0] == '/' && p[1] == '/') {
            break;
        }
        bool is_word_start = (p == line) || (!isalnum((unsigned char)p[-1]) && p[-1] != '_');
        if (!is_word_start) {
            p += 1;
            continue;
        }

        const char *q = NULL;
        if (starts_with_kw(p, end, "from")) {
            q = skip_ws(p + 4, end);
        } else if (starts_with_kw(p, end, "require")) {
            const char *t = skip_ws(p + 7, end);
            if (t < end && *t == '(') {
                q = skip_ws(t + 1, end);
            }
        } else if (starts_with_kw(p, end, "import")) {
            const char *t = skip_ws(p + 6, end);
            if (t < end && *t == '(') {
                q = skip_ws(t + 1, end);
            } else if (t < end && (*t == '"' || *t == '\'')) {
                q = t;
            }
        }

        if (q != NULL) {
            char *ref = NULL;
            const char *after = NULL;
            if (extract_quoted(q, end, &ref, &after)) {
                size_t target = 0;
                if (ref[0] == '.' || ref[0] == '/') {
                    target = resolve_ref(ctx, base_dir, ref, false, js_exts, js_ext_count);
                } else {
                    target = resolve_ref(ctx, base_dir, ref, false, NULL, 0);
                }
                deps_add_unique(&e->deps, e->id, target);
                free(ref);
                p = after;
                continue;
            }
        }
        p += 1;
    }
}

static char *py_module_to_path(const char *mod, size_t len)
{
    char *out = xmalloc(len + 1);
    for (size_t i = 0; i < len; i += 1) {
        if (mod[i] == '.') {
            out[i] = '/';
        } else {
            out[i] = mod[i];
        }
    }
    out[len] = '\0';
    return out;
}

static void resolve_py_mod(const Graph_Ctx *ctx, File_Entry *e, const char *base_dir,
                           size_t dots, const char *mod, size_t mod_len)
{
    static const char *const py_exts[] = { ".py", "/__init__.py" };
    const size_t py_ext_count = sizeof(py_exts) / sizeof(py_exts[0]);

    char *rel_base = xstrdup(base_dir);
    if (dots > 1) {
        for (size_t d = 1; d < dots; d += 1) {
            char *parent = dirname_alloc(rel_base);
            free(rel_base);
            rel_base = parent;
        }
    }

    char *mod_path = py_module_to_path(mod, mod_len);
    size_t target = 0;
    if (dots > 0) {
        if (mod_len == 0) {
            target = resolve_with_exts(ctx, rel_base, py_exts, py_ext_count);
        } else {
            target = resolve_ref(ctx, rel_base, mod_path, false, py_exts, py_ext_count);
        }
    } else {
        target = resolve_ref(ctx, "", mod_path, true, py_exts, py_ext_count);
    }
    deps_add_unique(&e->deps, e->id, target);
    free(mod_path);
    free(rel_base);
}

static void scan_py_line(const Graph_Ctx *ctx, File_Entry *e, const char *base_dir,
                         const char *line, const char *end)
{
    const char *p = skip_ws(line, end);
    if (p >= end || *p == '#') {
        return;
    }

    if (starts_with_kw(p, end, "from")) {
        p = skip_ws(p + 4, end);
        size_t dots = 0;
        while (p < end && *p == '.') {
            dots += 1;
            p += 1;
        }
        const char *mstart = p;
        while (p < end && (isalnum((unsigned char)*p) || *p == '_' || *p == '.')) {
            p += 1;
        }
        size_t mlen = (size_t)(p - mstart);
        if (dots > 0 || mlen > 0) {
            resolve_py_mod(ctx, e, base_dir, dots, mstart, mlen);
        }
        return;
    }

    if (starts_with_kw(p, end, "import")) {
        p = skip_ws(p + 6, end);
        while (p < end && *p != '#') {
            const char *mstart = p;
            while (p < end && (isalnum((unsigned char)*p) || *p == '_' || *p == '.')) {
                p += 1;
            }
            size_t mlen = (size_t)(p - mstart);
            if (mlen > 0) {
                resolve_py_mod(ctx, e, base_dir, 0, mstart, mlen);
            }
            while (p < end && *p != ',' && *p != '#') {
                p += 1;
            }
            if (p < end && *p == ',') {
                p = skip_ws(p + 1, end);
            }
        }
    }
}

static void scan_rust_line(const Graph_Ctx *ctx, File_Entry *e, const char *base_dir,
                           const char *line, const char *end)
{
    const char *p = skip_ws(line, end);
    if (starts_with_kw(p, end, "pub")) {
        p = skip_ws(p + 3, end);
        if (p < end && *p == '(') {
            while (p < end && *p != ')') {
                p += 1;
            }
            if (p < end) {
                p = skip_ws(p + 1, end);
            }
        }
    }
    if (!starts_with_kw(p, end, "mod")) {
        return;
    }
    p = skip_ws(p + 3, end);
    const char *nstart = p;
    while (p < end && (isalnum((unsigned char)*p) || *p == '_')) {
        p += 1;
    }
    size_t nlen = (size_t)(p - nstart);
    p = skip_ws(p, end);
    if (nlen == 0 || p >= end || *p != ';') {
        return;
    }

    static const char *const rs_exts[] = { ".rs", "/mod.rs" };
    char *name = xstrndup(nstart, nlen);
    size_t target = resolve_ref(ctx, base_dir, name, false, rs_exts, 2);
    deps_add_unique(&e->deps, e->id, target);
    free(name);
}

static void scan_sh_line(const Graph_Ctx *ctx, File_Entry *e, const char *base_dir,
                         const char *line, const char *end)
{
    const char *p = skip_ws(line, end);
    if (p >= end || *p == '#') {
        return;
    }
    if (starts_with_kw(p, end, "source")) {
        p = skip_ws(p + 6, end);
    } else if (*p == '.' && p + 1 < end && (p[1] == ' ' || p[1] == '\t')) {
        p = skip_ws(p + 1, end);
    } else {
        return;
    }
    if (p >= end) {
        return;
    }

    char *ref = NULL;
    if (*p == '"' || *p == '\'') {
        if (!extract_quoted(p, end, &ref, NULL)) {
            return;
        }
    } else {
        const char *start = p;
        while (p < end && *p != ' ' && *p != '\t' && *p != ';' && *p != '#') {
            p += 1;
        }
        ref = xstrndup(start, (size_t)(p - start));
    }

    size_t target = resolve_ref(ctx, base_dir, ref, false, NULL, 0);
    deps_add_unique(&e->deps, e->id, target);
    free(ref);
}

static void scan_sql_line(const Graph_Ctx *ctx, File_Entry *e, const char *base_dir,
                          const char *line, const char *end)
{
    const char *p = skip_ws(line, end);
    if (p + 2 < end && p[0] == '\\' && p[1] == 'i') {
        if (p[2] == 'r') {
            p = skip_ws(p + 3, end);
        } else if (p[2] == ' ' || p[2] == '\t') {
            p = skip_ws(p + 2, end);
        } else {
            return;
        }
    } else if (p + 2 < end && p[0] == '-' && p[1] == '-') {
        p = skip_ws(p + 2, end);
        if (!match_ci_prefix(p, end, "@include")) {
            return;
        }
        p = skip_ws(p + 8, end);
    } else {
        return;
    }

    if (p >= end) {
        return;
    }
    char *ref = NULL;
    if (*p == '"' || *p == '\'') {
        if (!extract_quoted(p, end, &ref, NULL)) {
            return;
        }
    } else {
        const char *start = p;
        while (p < end && *p != ' ' && *p != '\t' && *p != ';') {
            p += 1;
        }
        ref = xstrndup(start, (size_t)(p - start));
    }
    size_t target = resolve_ref(ctx, base_dir, ref, true, NULL, 0);
    deps_add_unique(&e->deps, e->id, target);
    free(ref);
}

static void scan_html_line(const Graph_Ctx *ctx, File_Entry *e, const char *base_dir,
                           const char *line, const char *end)
{
    /* Template #include "..." support inside .html/.tt files. */
    scan_c_include(ctx, e, base_dir, line, end);

    const char *p = line;
    while (p < end) {
        bool boundary = (p == line) || isspace((unsigned char)p[-1]) || p[-1] == '[';
        if (boundary) {
            const char *q = NULL;
            if (match_ci_prefix(p, end, "src")) {
                const char *t = skip_ws(p + 3, end);
                if (t < end && *t == '=') {
                    q = skip_ws(t + 1, end);
                }
            } else if (match_ci_prefix(p, end, "href")) {
                const char *t = skip_ws(p + 4, end);
                if (t < end && *t == '=') {
                    q = skip_ws(t + 1, end);
                }
            } else if (match_ci_prefix(p, end, "INCLUDE") || match_ci_prefix(p, end, "PROCESS")) {
                size_t kwlen = 7;
                if (p + kwlen < end && isspace((unsigned char)p[kwlen])) {
                    q = skip_ws(p + kwlen, end);
                }
            }

            if (q != NULL) {
                char *ref = NULL;
                const char *after = NULL;
                if (extract_quoted(q, end, &ref, &after)) {
                    size_t target = resolve_ref(ctx, base_dir, ref, true, NULL, 0);
                    deps_add_unique(&e->deps, e->id, target);
                    free(ref);
                    p = after;
                    continue;
                }
            }
        }
        p += 1;
    }
}

size_t graph_build(File_List *files)
{
    Graph_Ctx ctx;
    ctx.files = files;
    path_map_init(&ctx.map, files->count);

    for (size_t i = 0; i < files->count; i += 1) {
        const File_Entry *e = &files->items[i];
        if (e->kind == FK_SKIP_LARGE || e->kind == FK_SKIP_ERR) {
            continue;
        }
        path_map_insert(&ctx.map, e->path, e->id);
    }

    size_t total_edges = 0;

    for (size_t i = 0; i < files->count; i += 1) {
        File_Entry *e = &files->items[i];
        if (e->kind != FK_TEXT || e->line_count == 0) {
            continue;
        }

        char *base_dir = dirname_alloc(e->path);
        for (size_t li = 0; li < e->line_count; li += 1) {
            const Line_Rec *rec = &e->lines[li];
            const char *line = e->norm_buf + rec->offset;
            const char *end = line + rec->len;

            switch (e->lang) {
            case LANG_C:
                scan_c_include(&ctx, e, base_dir, line, end);
                break;
            case LANG_JS:
                scan_js_line(&ctx, e, base_dir, line, end);
                break;
            case LANG_PY:
                scan_py_line(&ctx, e, base_dir, line, end);
                break;
            case LANG_RUST:
                scan_rust_line(&ctx, e, base_dir, line, end);
                break;
            case LANG_SH:
                scan_sh_line(&ctx, e, base_dir, line, end);
                break;
            case LANG_SQL:
                scan_sql_line(&ctx, e, base_dir, line, end);
                break;
            case LANG_HTML:
                scan_html_line(&ctx, e, base_dir, line, end);
                break;
            case LANG_GO:
            case LANG_UNKNOWN:
                break;
            }
        }
        free(base_dir);

        if (e->deps.count > 1) {
            qsort(e->deps.items, e->deps.count, sizeof(size_t), cmp_size_t);
        }
        total_edges += e->deps.count;
    }

    path_map_free(&ctx.map);
    return total_edges;
}
