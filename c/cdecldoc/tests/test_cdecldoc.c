#include "cdecldoc.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#define ASSERT_TRUE(cond)                                                  \
    do {                                                                   \
        if (!(cond)) {                                                     \
            fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); \
            return 1;                                                      \
        }                                                                  \
    } while (0)

static int unescape_html_cols(const char *s, size_t len, size_t *cols_out)
{
    size_t i = 0u;
    size_t cols = 0u;

    while (i < len) {
        if (s[i] == '&') {
            if (i + 5u <= len && memcmp(s + i, "&amp;", 5u) == 0) {
                i += 5u;
            } else if (i + 4u <= len && memcmp(s + i, "&lt;", 4u) == 0) {
                i += 4u;
            } else if (i + 4u <= len && memcmp(s + i, "&gt;", 4u) == 0) {
                i += 4u;
            } else if (i + 6u <= len && memcmp(s + i, "&quot;", 6u) == 0) {
                i += 6u;
            } else {
                i += 1u;
            }
            cols += 1u;
        } else {
            unsigned char uc = (unsigned char)s[i];
            if ((uc & 0xC0u) != 0x80u) {
                cols += 1u;
            }
            i += 1u;
        }
    }
    *cols_out = cols;
    return 0;
}

static int verify_pre_block_alignment(const char *md, size_t width)
{
    const char *p = strstr(md, "<pre>\n");
    const char *end;

    if (p == NULL) {
        return -1;
    }
    p += 6;
    end = strstr(p, "</pre>");
    if (end == NULL) {
        return -1;
    }

    while (p < end) {
        const char *nl = (const char *)memchr(p, '\n', (size_t)(end - p));
        const char *tab;
        size_t left_cols = 0u;
        size_t right_cols = 0u;

        if (nl == NULL) {
            return -1;
        }
        tab = (const char *)memchr(p, '\t', (size_t)(nl - p));
        if (tab == NULL) {
            return -1;
        }
        unescape_html_cols(p, (size_t)(tab - p), &left_cols);
        unescape_html_cols(tab + 1, (size_t)(nl - (tab + 1)), &right_cols);
        if (left_cols != width) {
            fprintf(stderr, "left_cols=%zu expected=%zu\n", left_cols, width);
            return -1;
        }
        if (right_cols > width) {
            fprintf(stderr, "right_cols=%zu exceeds=%zu\n", right_cols, width);
            return -1;
        }
        p = nl + 1;
    }
    return 0;
}

static int test_wrap_and_pre_alignment(void)
{
    CItem item;
    Buf out;

    memset(&item, 0, sizeof(item));
    item.kind = ITEM_FUNC_DEF;
    item.start_line = 12u;
    item.name = "compare_vals";
    item.raw_code =
        "int compare_vals(int a, int b)\n"
        "{\n"
        "\tif (a < b && b > 0) {\n"
        "\t\treturn (a + b) * 42 + 1234567890123456789;\n"
        "\t}\n"
        "\treturn 0;\n"
        "}";
    item.explanation =
        "define compare_vals as function (a as int, b as int) returning int "
        "with long wrapped explanation text";

    buf_init(&out);
    ASSERT_TRUE(render_item_pre_md(&item, 45u, 4u, &out) == 0);
    ASSERT_TRUE(strstr(out.data, "&lt;") != NULL);
    ASSERT_TRUE(strstr(out.data, "&gt;") != NULL);
    ASSERT_TRUE(strstr(out.data, "&amp;&amp;") != NULL);
    ASSERT_TRUE(verify_pre_block_alignment(out.data, 45u) == 0);

    buf_free(&out);
    return 0;
}

static int test_c_scan_qualifiers_and_body(void)
{
    static const char src[] =
        "#ifndef API_H\n"
        "#define API_H\n"
        "#ifdef __cplusplus\n"
        "extern \"C\" {\n"
        "#endif\n"
        "typedef struct Node {\n"
        "    int val;\n"
        "    struct Node *next;\n"
        "} Node_t;\n"
        "__attribute__((visibility(\"default\"))) static inline\n"
        "int compute_sum(int * restrict out, int count)\n"
        "{\n"
        "    int acc = 0;\n"
        "    for (int i = 0; i < count; i++) { acc += i; }\n"
        "    *out = acc;\n"
        "    return acc;\n"
        "}\n"
        "__extension__;\n"
        "typedef struct { int x; } AnonPt;\n"
        "extern int global_flag __attribute__((unused)) = 7;\n"
        "#ifdef __cplusplus\n"
        "}\n"
        "#endif\n"
        "#endif\n";
    ItemVec items;
    StrVec typedefs;
    CdeclCaps caps;

    memset(&caps, 0, sizeof(caps));
    caps.available = 1;
    caps.has_typedef = 1;
    caps.has_param_names = 1;
    caps.has_restrict = 0;
    caps.has_stdint = 1;

    itemvec_init(&items);
    strvec_init(&typedefs);

    ASSERT_TRUE(c_extract_items(src, sizeof(src) - 1u, &items, &typedefs, &caps) == 0);
    ASSERT_TRUE(items.count == 4u);
    ASSERT_TRUE(items.items[0].kind == ITEM_TYPEDEF);
    ASSERT_TRUE(strcmp(items.items[0].name, "Node_t") == 0);
    ASSERT_TRUE(items.items[1].kind == ITEM_FUNC_DEF);
    ASSERT_TRUE(strcmp(items.items[1].name, "compute_sum") == 0);
    ASSERT_TRUE(strstr(items.items[1].raw_code, "acc += i") != NULL);
    ASSERT_TRUE(strstr(items.items[1].cdecl_query, "__attribute__") == NULL);
    ASSERT_TRUE(strstr(items.items[1].cdecl_query, "inline") == NULL);
    ASSERT_TRUE(strstr(items.items[1].cdecl_query, "restrict") == NULL);
    ASSERT_TRUE(items.items[2].kind == ITEM_TYPEDEF);
    ASSERT_TRUE(strcmp(items.items[2].name, "AnonPt") == 0);
    ASSERT_TRUE(strstr(items.items[2].cdecl_query, "_anon_0") != NULL);
    ASSERT_TRUE(strstr(items.items[2].cdecl_query, "__cdoc_td_sym__") != NULL);
    ASSERT_TRUE(strstr(items.items[2].typedef_reg, "_anon_0") != NULL);
    ASSERT_TRUE(strcmp(items.items[3].name, "global_flag") == 0);
    ASSERT_TRUE(strstr(items.items[3].cdecl_query, "= 7") == NULL);
    ASSERT_TRUE(typedefs.count == 2u);

    itemvec_free(&items);
    strvec_free(&typedefs);
    return 0;
}

static int test_c_scan_edge_cases(void)
{
    static const char src[] =
        "/* leading */ #define SKIP_ME 1\n"
        "#if 0\n"
        "  unclosed ' quote\n"
        "#endif\n"
        "typedef int (*cb_t)(int a, int b);\n"
        "typedef void fn_t(int x);\n"
        "int (*get_cb(int x))(double y);\n"
        "EXPORT_API(1) int exported_fn(int a);\n"
        "int init_var = 1 /* a, b; */ + 2;\n"
        "_Atomic(int) atom_x;\n"
        "int noreturn;\n"
        "void thread_local(void);\n"
        "STATUS fn_status(int x);\n"
        "CURL *fn_curl(void);\n"
        "struct __attribute__((packed)) AttrTag { int x; };\n"
        "struct TagPost { int x; } __attribute__((packed));\n"
        "struct PACKED(16) MacroTag { int x; };\n"
        "void branch_fn(void) {\n"
        "#ifdef OPT\n"
        "  if (1) {\n"
        "#else\n"
        "  if (0) {\n"
        "#endif\n"
        "  }\n"
        "}\n"
        "void unnamed_const(const MyType);\n";
    ItemVec items;
    StrVec tds;
    CdeclCaps caps;

    memset(&caps, 0, sizeof(caps));
    caps.available = 1;
    caps.has_typedef = 1;
    caps.has_param_names = 0;
    caps.has_atomic = 0;
    caps.has_stdint = 1;

    itemvec_init(&items);
    strvec_init(&tds);
    ASSERT_TRUE(c_extract_items(src, sizeof(src) - 1u, &items, &tds, &caps) == 0);
    ASSERT_TRUE(items.count == 15u);
    ASSERT_TRUE(strcmp(items.items[0].name, "cb_t") == 0);
    ASSERT_TRUE(strcmp(items.items[1].name, "fn_t") == 0);
    ASSERT_TRUE(strcmp(items.items[2].name, "get_cb") == 0);
    ASSERT_TRUE(strstr(items.items[2].cdecl_query, "(int)") != NULL);
    ASSERT_TRUE(strcmp(items.items[3].name, "exported_fn") == 0);
    ASSERT_TRUE(strcmp(items.items[4].cdecl_query, "int init_var;") == 0);
    ASSERT_TRUE(strcmp(items.items[5].cdecl_query, "int atom_x;") == 0);
    ASSERT_TRUE(strcmp(items.items[6].name, "noreturn") == 0);
    ASSERT_TRUE(strcmp(items.items[7].name, "thread_local") == 0);
    ASSERT_TRUE(items.items[8].cdecl_retry == NULL);
    ASSERT_TRUE(strstr(items.items[9].cdecl_query, "CURL") != NULL);
    ASSERT_TRUE(items.items[10].kind == ITEM_TAG_DEF);
    ASSERT_TRUE(strcmp(items.items[10].name, "AttrTag") == 0);
    ASSERT_TRUE(items.items[11].kind == ITEM_TAG_DEF);
    ASSERT_TRUE(strcmp(items.items[11].name, "TagPost") == 0);
    ASSERT_TRUE(items.items[12].kind == ITEM_TAG_DEF);
    ASSERT_TRUE(strcmp(items.items[12].name, "MacroTag") == 0);
    ASSERT_TRUE(items.items[13].kind == ITEM_FUNC_DEF);
    ASSERT_TRUE(strcmp(items.items[13].name, "branch_fn") == 0);
    ASSERT_TRUE(strstr(items.items[14].cdecl_query, "const MyType") != NULL);

    strvec_free(&tds);
    strvec_init(&tds);
    ASSERT_TRUE(strvec_push_copy(&tds, "typedef ZType AType;", 20u) == 0);
    ASSERT_TRUE(strvec_push_copy(&tds, "typedef int ZType;", 18u) == 0);
    ASSERT_TRUE(c_sort_typedefs(&tds) == 0);
    ASSERT_TRUE(strcmp(tds.items[0], "typedef int ZType;") == 0);
    ASSERT_TRUE(strcmp(tds.items[1], "typedef ZType AType;") == 0);

    itemvec_free(&items);
    strvec_free(&tds);
    return 0;
}

static int make_path(Buf *b, const char *dir, const char *sub)
{
    buf_clear(b);
    if (buf_append_str(b, dir) != 0 ||
        buf_push_char(b, '/') != 0 ||
        buf_append_str(b, sub) != 0) {
        return -1;
    }
    return 0;
}

static int test_walk_cdecl_and_calibre_validation(void)
{
    static const char mock_cdecl[] =
        "#!/bin/sh\n"
        "if [ \"$1\" != \"--no-config\" ] || [ \"$2\" != \"--color=never\" ]; then\n"
        "  exit 1\n"
        "fi\n"
        "defs=\" \"\n"
        "while IFS= read -r line; do\n"
        "  case \"$line\" in\n"
        "  \"set noprompt\") ;;\n"
        "  typedef*)\n"
        "    nm=$(printf '%s' \"$line\" | sed -n 's/.* \\([A-Za-z0-9_]*\\);$/\\1/p')\n"
        "    defs=\"$defs$nm \"\n"
        "    ;;\n"
        "  *__cdoc_sync_m_*)\n"
        "    idx=$(printf '%s' \"$line\" | sed -n 's/.*\\(__cdoc_sync_m_[0-9]*__\\).*/\\1/p')\n"
        "    printf 'declare %s as int\\n' \"$idx\"\n"
        "    ;;\n"
        "  *__p1*)\n"
        "    printf 'declare __p1 as int\\n'\n"
        "    ;;\n"
        "  *__p2*)\n"
        "    printf 'declare __p2 as function (a as int) returning int\\n'\n"
        "    ;;\n"
        "  *__p3*)\n"
        "    printf 'declare __p3 as restrict pointer to int\\n'\n"
        "    ;;\n"
        "  *__p4*)\n"
        "    printf 'declare __p4 as atomic int\\n'\n"
        "    ;;\n"
        "  *__p5*)\n"
        "    printf 'declare __p5 as size_t\\n'\n"
        "    ;;\n"
        "  *__cdoc_td_sym__*)\n"
        "    printf 'declare __cdoc_td_sym__ as int\\n'\n"
        "    ;;\n"
        "  explain*)\n"
        "    sym=$(printf '%s' \"$line\" | sed -n 's/.* \\([A-Za-z0-9_]*\\);$/\\1/p')\n"
        "    case \"$defs\" in\n"
        "      *\" $sym \"*) printf 'syntax error: %s\\n' \"$sym\" ;;\n"
        "      *) printf 'declare %s as function (x as int) returning int\\n' \"$sym\" ;;\n"
        "    esac\n"
        "    ;;\n"
        "  esac\n"
        "done\n";

    static const char mock_ec[] =
        "#!/bin/sh\n"
        "for a in \"$@\"; do\n"
        "  if [ \"$a\" = \"--inline-toc\" ]; then exit 2; fi\n"
        "done\n";

    static const char sample_c[] =
        "typedef int MyId;\n"
        "int add_one(int x)\n"
        "{\n"
        "    return x + 1;\n"
        "}\n";
    Buf root;
    Buf p_inc;
    Buf p_src;
    Buf p_docs;
    Buf p_nested;
    Buf p_empty;
    Buf p_mock;
    Buf p_ec;
    Buf p_c;
    Buf md;
    Buf html;
    StrVec rels;
    StrVec typedefs;
    CdeclCaps caps;
    ItemVec items;
    DocConfig cfg;
    char tmpl[] = "/tmp/cdecldoc_t_XXXXXX";

    buf_init(&root);
    buf_init(&p_inc);
    buf_init(&p_src);
    buf_init(&p_docs);
    buf_init(&p_nested);
    buf_init(&p_empty);
    buf_init(&p_mock);
    buf_init(&p_ec);
    buf_init(&p_c);
    buf_init(&md);
    buf_init(&html);
    strvec_init(&rels);
    strvec_init(&typedefs);
    itemvec_init(&items);

    ASSERT_TRUE(mkdtemp(tmpl) != NULL);
    ASSERT_TRUE(buf_append_str(&root, tmpl) == 0);
    ASSERT_TRUE(make_path(&p_inc, root.data, "inc") == 0);
    ASSERT_TRUE(make_path(&p_src, root.data, "src") == 0);
    ASSERT_TRUE(make_path(&p_docs, root.data, "docs") == 0);
    ASSERT_TRUE(mkdir(p_inc.data, 0755) == 0);
    ASSERT_TRUE(mkdir(p_src.data, 0755) == 0);
    ASSERT_TRUE(mkdir(p_docs.data, 0755) == 0);

    ASSERT_TRUE(make_path(&p_empty, root.data, "empty.c") == 0);
    ASSERT_TRUE(write_file_all(p_empty.data, "", 0u) == 0);
    ASSERT_TRUE(read_file_all(p_empty.data, &md) == 0);
    ASSERT_TRUE(md.len == 0u && md.data != NULL && md.data[0] == '\0');
    unlink(p_empty.data);

    ASSERT_TRUE(make_path(&p_nested, root.data, "sub/a/b") == 0);
    ASSERT_TRUE(ensure_dir_exists(p_nested.data) == 0);
    rmdir(p_nested.data);
    make_path(&p_nested, root.data, "sub/a");
    rmdir(p_nested.data);
    make_path(&p_nested, root.data, "sub");
    rmdir(p_nested.data);

    ASSERT_TRUE(find_executable_in_path("nonexistent_cdecl_xyz", NULL, &md) != 0);
    ASSERT_TRUE(calibre_find_binary("nonexistent_ec_xyz", &md) != 0);
    ASSERT_TRUE(make_path(&p_mock, root.data, "mock_cdecl.sh") == 0);
    ASSERT_TRUE(write_file_all(p_mock.data, mock_cdecl, sizeof(mock_cdecl) - 1u) == 0);
    ASSERT_TRUE(chmod(p_mock.data, 0755) == 0);
    ASSERT_TRUE(make_path(&p_ec, root.data, "mock_ec.sh") == 0);
    ASSERT_TRUE(write_file_all(p_ec.data, mock_ec, sizeof(mock_ec) - 1u) == 0);
    ASSERT_TRUE(chmod(p_ec.data, 0755) == 0);

    ASSERT_TRUE(make_path(&p_c, p_src.data, "math.c") == 0);
    ASSERT_TRUE(write_file_all(p_c.data, sample_c, sizeof(sample_c) - 1u) == 0);

    /* Ensure docs/ skip prevents re-walking generated markdown or dummy C files */
    ASSERT_TRUE(make_path(&md, p_docs.data, "ignored.c") == 0);
    ASSERT_TRUE(write_file_all(md.data, "int skip(void);\n", 15u) == 0);

    ASSERT_TRUE(walk_dir_c_tree(root.data, p_docs.data, 0, &rels) == 0);
    ASSERT_TRUE(rels.count == 1u);
    ASSERT_TRUE(strcmp(rels.items[0], "src/math.c") == 0);

    ASSERT_TRUE(cdecl_probe(p_mock.data, &caps) == 0);
    ASSERT_TRUE(caps.available == 1);
    ASSERT_TRUE(caps.has_cli_flags == 1);
    ASSERT_TRUE(caps.has_noprompt == 1);
    ASSERT_TRUE(caps.has_typedef == 1);
    ASSERT_TRUE(caps.has_param_names == 1);
    ASSERT_TRUE(strvec_push_copy(&typedefs, "typedef int MyId;", 17u) == 0);

    ASSERT_TRUE(c_extract_items(sample_c, sizeof(sample_c) - 1u, &items,
                                NULL, &caps) == 0);
    ASSERT_TRUE(cdecl_explain_items(p_mock.data, &caps, &typedefs, &items, 0) == 0);
    ASSERT_TRUE(items.count == 2u);
    ASSERT_TRUE(strcmp(items.items[0].explanation, "typedef MyId as int") == 0);
    ASSERT_TRUE(strncmp(items.items[1].explanation, "define ", 7u) == 0);

    memset(&cfg, 0, sizeof(cfg));
    cfg.col_width = 45u;
    cfg.tabstop = 4u;
    buf_clear(&md);
    ASSERT_TRUE(render_file_markdown("src/math.c", &items, &cfg, &md) == 0);
    ASSERT_TRUE(verify_pre_block_alignment(md.data, 45u) == 0);

    ASSERT_TRUE(render_html_book_begin("Test Book", &html) == 0);
    ASSERT_TRUE(render_html_book_file("src/math.c", &items, &cfg, &html) == 0);
    ASSERT_TRUE(render_html_book_end(&html) == 0);
    ASSERT_TRUE(strstr(html.data, "Times New Roman") != NULL);
    ASSERT_TRUE(strstr(html.data, "DejaVu Sans Mono") != NULL);
    ASSERT_TRUE(strstr(html.data, "class=\"first-chapter\"") != NULL);
 
    ASSERT_TRUE(render_html_book_begin("Second Book", &html) == 0);
    ASSERT_TRUE(render_html_book_file("src/math.c", &items, &cfg, &html) == 0);
    ASSERT_TRUE(render_html_book_end(&html) == 0);
    ASSERT_TRUE(strstr(html.data, "class=\"first-chapter\"") != NULL);
    ASSERT_TRUE(calibre_validate_output_path("out.doc") != 0);
    ASSERT_TRUE(calibre_validate_output_path("out.pdf") == 0);
    ASSERT_TRUE(calibre_validate_output_path("out.docx") == 0);
    ASSERT_TRUE(calibre_convert(p_ec.data, p_c.data, "out.pdf", "T", 0) == 0);
    ASSERT_TRUE(calibre_convert(p_ec.data, p_c.data, "out.docx", "T", 0) == 0);
    ASSERT_TRUE(calibre_convert(p_ec.data, p_c.data, "out.epub", "T", 0) == 0);

    unlink(p_c.data);
    unlink(p_mock.data);
    unlink(p_ec.data);
    make_path(&md, p_docs.data, "ignored.c");
    unlink(md.data);
    rmdir(p_inc.data);
    rmdir(p_src.data);
    rmdir(p_docs.data);
    rmdir(root.data);

    buf_free(&root);
    buf_free(&p_inc);
    buf_free(&p_src);
    buf_free(&p_docs);
    buf_free(&p_nested);
    buf_free(&p_empty);
    buf_free(&p_mock);
    buf_free(&p_ec);
    buf_free(&p_c);
    buf_free(&md);
    buf_free(&html);
    strvec_free(&rels);
    strvec_free(&typedefs);
    itemvec_free(&items);
    return 0;
}

int main(void)
{
    char_cls_init();

    if (test_wrap_and_pre_alignment() != 0) {
        return 1;
    }
    if (test_c_scan_qualifiers_and_body() != 0) {
        return 1;
    }
    if (test_c_scan_edge_cases() != 0) {
        return 1;
    }
    if (test_walk_cdecl_and_calibre_validation() != 0) {
        return 1;
    }

    printf("All cdecldoc tests passed.\n");
    return 0;
}
