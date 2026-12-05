# cdecldoc

`cdecldoc` walks a C source directory tree (`.c` and `.h` files), explains top-level declarations and full function definitions via an external `cdecl` binary, and writes mirrored two-column `45 col \t 45 col` `<pre>` Markdown documentation under `docs/`. With `--calibre`, it also combines all files into a single book via Calibre `ebook-convert`.

## Features

- **Tree traversal (`walk_dir_c_tree`)**: Deterministic alphabetical scan of `.c` and `.h` files with cycle detection and automatic output-directory exclusion.
- **Full declaration and function-body extraction**: Handles `extern "C" { ... }` blocks, multi-line bodies, comments, preprocessor directives, `typedef`s, and `struct`/`union`/`enum` definitions.
- **Compiler qualifier stripping**: Removes GCC/MSVC extensions (`__attribute__((...))`, `__declspec(...)`, `inline`, `__restrict`, C23 `[[...]]`, initializers) before feeding declarations to `cdecl`, with automatic fallback if `cdecl` is missing or rejects macro-heavy syntax.
- **Automatic `cdecl` probing**: Detects modern `paul-j-lucas/cdecl` (`--no-config --color=never`, `set noprompt`, `typedef`, parameter names) vs. classic `cdecl` 2.5 (stripping parameter identifiers and mapping `<stdint.h>` types), and topologically sorts header `typedef`s while preventing `typedef` name self-shadowing.
- **Aligned 45-column layout**: Word-wraps both columns, expands tabs, pads left lines to 45 display columns followed by `\t`, and escapes HTML entities inside `<pre>`.
- **Calibre integration (`--calibre`)**: Emits a combined fixed-layout HTML book using `Times New Roman` on the left `<pre>` and monospace on the right `<pre>`, then converts to `.pdf`, `.docx`, `.epub`, etc. (Note: Calibre `ebook-convert` does not support legacy binary `.doc`.)

## build and test
```sh
make
make test
```

## clean build and test
```sh
make clean && make && make test
./cdecldoc -o docs --html docs/_calibre_book.html --title "project api" ./src
```

# Generate docs/<tree>/*.md
```sh
./cdecldoc ./src
```

# Generate docs/ plus a combined PDF via Calibre
```sh
./cdecldoc -o docs --calibre docs/reference.pdf --title "Project API" ./src
```

# Generate styled HTML tables inside .md files (Times New Roman | Mono)
```sh
./cdecldoc --styled-md -o docs ./src
```
