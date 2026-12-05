#include "cdecldoc.h"

#include <dirent.h>
#include <errno.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

typedef struct {
    dev_t dev;
    ino_t ino;
} DirId;

typedef struct {
    DirId *items;
    size_t count;
    size_t cap;
} DirIdVec;

static void diridvec_free(DirIdVec *v)
{
    free(v->items);
    v->items = NULL;
    v->count = 0u;
    v->cap = 0u;
}

static int diridvec_contains(const DirIdVec *v, dev_t dev, ino_t ino)
{
    size_t i;

    for (i = 0u; i < v->count; i++) {
        if (v->items[i].dev == dev && v->items[i].ino == ino) {
            return 1;
        }
    }
    return 0;
}

static int diridvec_push(DirIdVec *v, dev_t dev, ino_t ino)
{
    size_t new_cap;
    DirId *p;

    if (v->count >= v->cap) {
        if (v->cap == 0u) {
            new_cap = 32u;
        } else {
            new_cap = v->cap * 2u;
        }
        p = (DirId *)realloc(v->items, new_cap * sizeof(DirId));
        if (p == NULL) {
            return -1;
        }
        v->items = p;
        v->cap = new_cap;
    }
    v->items[v->count].dev = dev;
    v->items[v->count].ino = ino;
    v->count += 1u;
    return 0;
}

static int cmp_str_ptr(const void *a, const void *b)
{
    const char *sa = *(const char *const *)a;
    const char *sb = *(const char *const *)b;
    return strcmp(sa, sb);
}

static int is_c_source_ext(const char *name)
{
    size_t len = strlen(name);
    if (len < 3u) {
        return 0;
    }
    if (name[len - 2u] == '.' && (name[len - 1u] == 'c' || name[len - 1u] == 'h')) {
        return 1;
    }
    return 0;
}

static int should_skip_dirname(const char *name)
{
    if (strcmp(name, ".") == 0 || strcmp(name, "..") == 0 ||
        strcmp(name, ".git") == 0 || strcmp(name, ".svn") == 0 ||
        strcmp(name, ".hg") == 0) {
        return 1;
    }
    return 0;
}

static int walk_recurse(const char *abs_dir, const char *rel_prefix,
                        int has_skip, dev_t skip_dev, ino_t skip_ino,
                        int follow_symlinks, DirIdVec *visited,
                        StrVec *out_rel_paths)
{
    DIR *dp;
    struct dirent *de;
    StrVec names;
    Buf full_path;
    Buf rel_path;
    size_t i;

    dp = opendir(abs_dir);
    if (dp == NULL) {
        return -1;
    }

    strvec_init(&names);
    buf_init(&full_path);
    buf_init(&rel_path);

    while ((de = readdir(dp)) != NULL) {
        if (should_skip_dirname(de->d_name)) {
            continue;
        }
        if (strvec_push_copy(&names, de->d_name, strlen(de->d_name)) != 0) {
            closedir(dp);
            goto fail;
        }
    }
    closedir(dp);

    if (names.count > 1u) {
        qsort(names.items, names.count, sizeof(char *), cmp_str_ptr);
    }

    for (i = 0u; i < names.count; i++) {
        const char *entry = names.items[i];
        struct stat st;
        int rc;

        buf_clear(&full_path);
        if (buf_append_str(&full_path, abs_dir) != 0) {
            goto fail;
        }
        if (full_path.len > 0u && full_path.data[full_path.len - 1u] != '/') {
            if (buf_push_char(&full_path, '/') != 0) {
                goto fail;
            }
        }
        if (buf_append_str(&full_path, entry) != 0) {
            goto fail;
        }

        buf_clear(&rel_path);
        if (rel_prefix[0] != '\0') {
            if (buf_append_str(&rel_path, rel_prefix) != 0 ||
                buf_push_char(&rel_path, '/') != 0) {
                goto fail;
            }
        }
        if (buf_append_str(&rel_path, entry) != 0) {
            goto fail;
        }

        if (follow_symlinks) {
            rc = stat(full_path.data, &st);
        } else {
            rc = lstat(full_path.data, &st);
        }
        if (rc != 0) {
            continue;
        }
        if (!follow_symlinks && S_ISLNK(st.st_mode)) {
            continue;
        }

        if (S_ISDIR(st.st_mode)) {
            if (has_skip && st.st_dev == skip_dev && st.st_ino == skip_ino) {
                continue;
            }
            if (diridvec_contains(visited, st.st_dev, st.st_ino)) {
                continue;
            }
            if (diridvec_push(visited, st.st_dev, st.st_ino) != 0) {
                goto fail;
            }
            if (walk_recurse(full_path.data, rel_path.data, has_skip,
                             skip_dev, skip_ino, follow_symlinks,
                             visited, out_rel_paths) != 0) {
                goto fail;
            }
        } else if (S_ISREG(st.st_mode)) {
            if (is_c_source_ext(entry)) {
                if (strvec_push_copy(out_rel_paths, rel_path.data, rel_path.len) != 0) {
                    goto fail;
                }
            }
        }
    }

    strvec_free(&names);
    buf_free(&full_path);
    buf_free(&rel_path);
    return 0;

fail:
    strvec_free(&names);
    buf_free(&full_path);
    buf_free(&rel_path);
    return -1;
}

int walk_dir_c_tree(const char *root_dir, const char *skip_dir,
                    int follow_symlinks, StrVec *rel_paths_out)
{
    struct stat root_st;
    struct stat skip_st;
    int has_skip = 0;
    DirIdVec visited;

    visited.items = NULL;
    visited.count = 0u;
    visited.cap = 0u;
    memset(&skip_st, 0, sizeof(skip_st));

    if (stat(root_dir, &root_st) != 0 || !S_ISDIR(root_st.st_mode)) {
        return -1;
    }
    if (skip_dir != NULL && skip_dir[0] != '\0') {
        if (stat(skip_dir, &skip_st) == 0 && S_ISDIR(skip_st.st_mode)) {
            has_skip = 1;
        }
    }
    if (diridvec_push(&visited, root_st.st_dev, root_st.st_ino) != 0) {
        diridvec_free(&visited);
        return -1;
    }

    if (walk_recurse(root_dir, "", has_skip, skip_st.st_dev, skip_st.st_ino,
                     follow_symlinks, &visited, rel_paths_out) != 0) {
        diridvec_free(&visited);
        return -1;
    }

    diridvec_free(&visited);
    return 0;
}

int ensure_dir_exists(const char *dir_path)
{
    Buf tmp;
    struct stat st;
    size_t i;

    if (dir_path == NULL || dir_path[0] == '\0') {
        errno = EINVAL;
        return -1;
    }

    buf_init(&tmp);
    if (buf_append_str(&tmp, dir_path) != 0) {
        buf_free(&tmp);
        return -1;
    }

    while (tmp.len > 1u && tmp.data[tmp.len - 1u] == '/') {
        tmp.len -= 1u;
        tmp.data[tmp.len] = '\0';
    }

    for (i = 1u; i < tmp.len; i++) {
        if (tmp.data[i] == '/') {
            tmp.data[i] = '\0';
            if (mkdir(tmp.data, 0755) != 0 && errno != EEXIST) {
                buf_free(&tmp);
                return -1;
            }
            tmp.data[i] = '/';
        }
    }

    if (mkdir(tmp.data, 0755) != 0 && errno != EEXIST) {
        buf_free(&tmp);
        return -1;
    }
    if (stat(tmp.data, &st) != 0 || !S_ISDIR(st.st_mode)) {
        buf_free(&tmp);
        errno = ENOTDIR;
        return -1;
    }

    buf_free(&tmp);
    return 0;
}

int ensure_parent_dirs(const char *file_path)
{
    Buf tmp;
    size_t i;

    buf_init(&tmp);
    if (buf_append_str(&tmp, file_path) != 0) {
        buf_free(&tmp);
        return -1;
    }

    for (i = 1u; i < tmp.len; i++) {
        if (tmp.data[i] == '/') {
            tmp.data[i] = '\0';
            if (mkdir(tmp.data, 0755) != 0 && errno != EEXIST) {
                buf_free(&tmp);
                return -1;
            }
            tmp.data[i] = '/';
        }
    }

    buf_free(&tmp);
    return 0;
}
