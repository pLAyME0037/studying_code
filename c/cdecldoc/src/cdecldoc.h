#ifndef CDECLDOC_H
#define CDECLDOC_H

#ifndef _POSIX_C_SOURCE
#define _POSIX_C_SOURCE 200809L
#endif

#include <stddef.h>
#include <stdint.h>

#define CDECLDOC_DEFAULT_WIDTH   45u
#define CDECLDOC_DEFAULT_TABSTOP 4u
#define CDECLDOC_MAX_FILE_BYTES  (64u * 1024u * 1024u)
#define CDECLDOC_MAX_PROC_BYTES  (32u * 1024u * 1024u)

enum {
    CHAR_WS          = 1u << 0,
    CHAR_ALPHA_LOWER = 1u << 1,
    CHAR_ALPHA_UPPER = 1u << 2,
    CHAR_DIGIT       = 1u << 3,
    CHAR_IDENT_START = 1u << 4,
    CHAR_IDENT       = 1u << 5,
    CHAR_HEX         = 1u << 6
};

extern uint8_t g_char_cls[256];

void char_cls_init(void);

typedef struct {
    char *data;
    size_t len;
    size_t cap;
} Buf;

typedef struct {
    char **items;
    size_t count;
    size_t cap;
} StrVec;

typedef enum {
    ITEM_DECL = 0,
    ITEM_FUNC_DEF = 1,
    ITEM_TYPEDEF = 2,
    ITEM_TAG_DEF = 3
} CItemKind;

typedef struct {
    CItemKind kind;
    size_t start_line;
    char *name;
    char *raw_code;
    char *cdecl_query;
    char *cdecl_retry;
    char *typedef_reg;
    char *fallback_exp;
    char *explanation;
} CItem;

typedef struct {
    CItem *items;
    size_t count;
    size_t cap;
} ItemVec;

typedef struct {
    int available;
    int has_cli_flags;
    int has_noprompt;
    int has_typedef;
    int has_param_names;
    int has_restrict;
    int has_atomic;
    int has_stdint;
} CdeclCaps;

typedef struct {
    const char *input_dir;
    const char *output_dir;
    const char *cdecl_bin;
    const char *calibre_out;
    const char *html_out;
    const char *title;
    size_t col_width;
    size_t tabstop;
    int styled_md;
    int keep_html;
    int follow_symlinks;
    int verbose;
} DocConfig;

char *xstrndup(const char *s, size_t n);
void buf_init(Buf *b);
void buf_free(Buf *b);
void buf_clear(Buf *b);
int buf_reserve(Buf *b, size_t extra);
int buf_push_char(Buf *b, char c);
int buf_append(Buf *b, const char *s, size_t len);
int buf_append_str(Buf *b, const char *s);
int buf_append_spaces(Buf *b, size_t count);
int buf_append_html_escaped(Buf *b, const char *s, size_t len);
int buf_append_size_t(Buf *b, size_t val);

void strvec_init(StrVec *v);
void strvec_free(StrVec *v);
int strvec_push_copy(StrVec *v, const char *s, size_t len);
int strvec_push_take(StrVec *v, char *owned);
int strvec_contains(const StrVec *v, const char *s);

void itemvec_init(ItemVec *v);
void itemvec_free(ItemVec *v);
int itemvec_push(ItemVec *v, const CItem *item);

int read_file_all(const char *path, Buf *out);
int write_file_all(const char *path, const char *data, size_t len);

int c_extract_items(const char *src, size_t len, ItemVec *out,
                    StrVec *global_typedefs, const CdeclCaps *caps);
int c_sort_typedefs(StrVec *typedefs);

int find_executable_in_path(const char *name, const char *const *extra_paths,
                            Buf *resolved_out);
int cdecl_probe(const char *bin, CdeclCaps *caps);
int cdecl_explain_items(const char *bin, const CdeclCaps *caps,
                        const StrVec *global_typedefs, ItemVec *items,
                        int verbose);

size_t utf8_display_cols(const char *s, size_t len);
int wrap_expand_tabs(const char *s, size_t len, size_t tabstop, Buf *out);
int wrap_text_lines(const char *expanded, size_t len, size_t width,
                    int preserve_indent, StrVec *lines_out);
int render_item_pre_md(const CItem *item, size_t width, size_t tabstop, Buf *out);
int render_item_styled_table(const CItem *item, size_t width, size_t tabstop,
                             Buf *out);
int render_file_markdown(const char *rel_path, const ItemVec *items,
                         const DocConfig *cfg, Buf *out);
int render_html_book_begin(const char *title, Buf *out);
int render_html_book_file(const char *rel_path, const ItemVec *items,
                          const DocConfig *cfg, Buf *out);
int render_html_book_end(Buf *out);

int walk_dir_c_tree(const char *root_dir, const char *skip_dir,
                    int follow_symlinks, StrVec *rel_paths_out);
int ensure_dir_exists(const char *dir_path);
int ensure_parent_dirs(const char *file_path);

int calibre_validate_output_path(const char *out_path);
int calibre_find_binary(const char *override_bin, Buf *resolved_out);
int calibre_convert(const char *bin, const char *html_in, const char *out_path,
                    const char *title, int verbose);

#endif
