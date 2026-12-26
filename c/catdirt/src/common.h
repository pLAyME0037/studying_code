#ifndef CATDIRT_COMMON_H_
#define CATDIRT_COMMON_H_

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define CATDIRT_DEFAULT_MAX_SIZE (512U * 1024U)

typedef enum {
    FK_TEXT = 0,
    FK_DUP,
    FK_DELTA,
    FK_BINARY,
    FK_SKIP_LARGE,
    FK_SKIP_ERR,
} File_Kind;

typedef enum {
    LANG_UNKNOWN = 0,
    LANG_C,
    LANG_JS,
    LANG_PY,
    LANG_GO,
    LANG_RUST,
    LANG_SH,
    LANG_SQL,
    LANG_HTML,
} Lang_Kind;

typedef enum {
    LN_EVERY = 0,
    LN_BLOCK,
    LN_NONE,
} Ln_Mode;

typedef enum {
    FMT_AI = 0,
    FMT_CLASSIC,
} Fmt_Mode;

typedef enum {
    INDENT_KEEP = 0,
    INDENT_TAB,
} Indent_Mode;

typedef struct {
    size_t   orig_line;   /* 1-based line number in source file */
    uint64_t hash;        /* hash of normalized text */
    size_t   offset;      /* offset into File_Entry.norm_buf */
    size_t   len;
    bool     omitted;     /* dropped by squeeze-blank / strip-comments */
    size_t   block_id;    /* 0 = none; 1-based B<id> in @DEFS */
    size_t   block_span;  /* >0 on first line of block occurrence, 0 on rest */
} Line_Rec;

typedef struct {
    size_t *items;
    size_t  count;
    size_t  capacity;
} Size_List;

typedef struct {
    size_t start_line;    /* 1-based signature start line */
    size_t sig_end_line;  /* 1-based last line of signature header */
    size_t end_line;      /* 1-based closing line of body block */
    bool   keep_body;     /* true for compact declarations emitted in full */
} Outline_Span;

typedef struct {
    Outline_Span *items;
    size_t        count;
    size_t        capacity;
} Outline_List;

typedef struct {
    char  **items;
    size_t  count;
    size_t  capacity;
} Str_List;

typedef struct {
    size_t    id;         /* 1-based F<id> */
    char     *path;       /* normalized relative or given path */
    size_t    raw_size;
    size_t    raw_lines;
    size_t    raw_tokens; /* est. tokens of original text content */
    File_Kind kind;
    Lang_Kind lang;
    uint8_t   sha256[32];
    size_t    delta_of;   /* valid when kind == FK_DELTA (1-based F<id>) */
    char     *delta_text; /* unified diff hunks when kind == FK_DELTA */
    size_t    delta_len;
    size_t    dup_of;     /* valid when kind == FK_DUP */
    Size_List deps;       /* resolved F<id> targets */
    Outline_List outline; /* extracted signatures for --outline / --focus */
    bool      focused;    /* true when matched by --focus */
    char     *norm_buf;   /* text backing Line_Rec slices */
    size_t    norm_len;
    Line_Rec *lines;
    size_t    line_count;
} File_Entry;

typedef struct {
    File_Entry *items;
    size_t      count;
    size_t      capacity;
} File_List;

typedef struct {
    Str_List    includes;
    Str_List    excludes;
    Str_List    skip_exts;
    Str_List    focus;
    size_t      max_size;
    bool        follow_symlinks;
    Ln_Mode     ln_mode;
    bool        ln_explicit;
    Fmt_Mode    fmt_mode;
    int         level;
    bool        level_explicit;
    bool        dedup_files;
    bool        dedup_files_explicit;
    bool        dedup_blocks;
    bool        dict;
    bool        delta;
    bool        trim_right;
    bool        squeeze_blank;
    bool        collapse_ws;
    Indent_Mode indent_mode;
    bool        strip_comments;
    bool        graph;
    bool        graph_explicit;
    bool        outline;
    bool        gitignore;
    bool        gitignore_explicit;
    bool        changed;
    bool        diff_mode;
    char       *diff_ref;
    size_t      max_tokens;
    bool        copy;
    char       *tar_zst_path;
    bool        decode_mode;
    bool        stats;
    bool        no_legend;
} Options;

typedef struct {
    size_t id;           /* 1-based B<id> */
    char  *text;
    size_t len;
    size_t line_count;
    size_t first_file;
    size_t first_line;
    size_t refs;
} Block_Def;

typedef struct {
    Block_Def *items;
    size_t     count;
    size_t     capacity;
} Block_List;

typedef struct {
    size_t id;           /* 0-based sigil index */
    char  *text;
    size_t len;
    size_t freq;
    size_t net_saved;
} Dict_Entry;

typedef struct {
    Dict_Entry *items;
    size_t      count;
    size_t      capacity;
    char       *sigil;   /* collision-free sigil, e.g. "\xC2\xA7" */
} Dict_List;

void *xmalloc(size_t size);
void *xcalloc(size_t nmemb, size_t size);
void *xrealloc(void *ptr, size_t size);
char *xstrdup(const char *s);
char *xstrndup(const char *s, size_t n);

void str_list_push(Str_List *list, char *owned);
void str_list_free(Str_List *list);

void file_list_push(File_List *list, File_Entry entry);
void file_list_free(File_List *list);

void options_init(Options *opts);
void options_free(Options *opts);

#endif
