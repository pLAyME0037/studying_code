# catdirt (cat directory tree)

Pack source trees into compact, lossless, **LLM-readable** context for AI chat boxes—or real `tar` + `zstd -T0 -9` archives for tool/upload workflows.

Do not paste raw `tar | zstd` (or base64) into an LLM prompt. Transformers cannot run LZ77/FSE decompression in context. `catdirt` compresses structurally instead: exact file dedup, repeated-block extraction, collision-free string dictionary, static dependency graph, outlines, and exact 1-based line numbers.

**Stream contract:** `stdout` carries payload only; `stderr` carries warnings, skips, `--stats`, archive metadata, and `--decode` status. Piping `catdirt -i src/ | wl-copy` never pollutes the clipboard.

## Build & Install

Requires a C11 compiler (`cc`) and POSIX/Linux environment. Optional runtime tools: `git` (for `--gitignore`, `--changed`, `--diff`), `wl-copy` (for `--copy`), and `tar` + `zstd` (for `--tar-zst`).

```sh
chmod +x build.sh test/run.sh
./build.sh          # release build (-O2, -Wall -Wextra -Wswitch-enum -Wshadow)
./build.sh debug    # ASan + UBSan build (-O1 -g)
./build.sh clean    # remove build/ and catdirt
```

Optional install:

```sh
install -m 755 catdirt ~/.local/bin/catdirt
```

## Quick Start

```sh
# Default AI-readable output (level 1, exact file dedup, @GRAPH, N|code)
catdirt -i src/ -x build/

# Lossless structural compression (block dedup + dictionary)
catdirt -i src/ --level 2 --stats

# Maximum AI compression (keeps original 1-based line numbers)
catdirt -i src/ --level 3 --ln block --stats

# Architecture overview (signatures only) + full body for focused files
catdirt -i src/ --focus src/emit.c src/decode.c --stats

# Auto-escalate compression to stay under a token budget
catdirt -i src/ --max-tokens 20000 --stats

# Git changed files or unified diff hunks
catdirt --changed --stats
catdirt --diff HEAD~1 --stats

# Copy directly to Wayland clipboard (via fork/execvp, no shell)
catdirt -i src/ --level 2 --copy --stats

# Create tar + zstd archive + companion <file>.MANIFEST.txt
catdirt -i src/ --tar-zst bundle.tar.zst

# Verify lossless round-trip reconstruction
diff -u <(catdirt -i src/ --fmt classic) \
        <(catdirt -i src/ --level 2 | catdirt --decode)

# Legacy shell-function banner format
catdirt -i src/ --fmt classic
```

## CLI Reference

```text
catdirt [-i <paths...>] [-x <globs...>] [options]
```

Bare positional arguments before `-i`, `-x`, or `--focus` are treated as includes (default: `.`).

### Selection
| Flag | Description |
| --- | --- |
| `-i <path...>` | Include files/directories (default: `.`) |
| `-x <glob...>` | Exclude paths/globs (`dir/`, `**/name`, `*.ext`, bare names at any depth); overrides `-i` |
| `--gitignore` | Respect `.gitignore` via `git ls-files -z` (default on inside a git repo) |
| `--no-gitignore` | Disable `.gitignore` filtering |
| `--changed` | Include only git-modified (staged/unstaged) and untracked non-ignored files |
| `--diff [ref]` | Emit unified git diff hunks (`--diff=<ref>` also accepted; default ref: `HEAD`) |
| `--max-size <bytes>` | Skip files larger than limit (default: `512K`; supports `K`/`M`/`G` suffixes) |
| `--follow-symlinks` | Follow symlinks (off by default; directory cycles guarded by `(dev, ino)`) |
| `--skip-ext <a,b,c>` | Skip comma-separated extensions (e.g. `lock,min.js,map`; leading dot optional) |

### Formatting & Structure
| Flag | Description |
| --- | --- |
| `--ln <mode>` | `every` (`N\|code`, default in `ai`), `block` (`@L<n>` anchors), `none` (default in `classic`) |
| `--fmt <mode>` | `ai` (default compact format), `classic` (legacy `====` banners) |
| `--graph` / `--no-graph` | Emit or suppress `@GRAPH` dependency edges (default on in `ai`, off in `classic`) |
| `--outline` | Emit signatures only (C/H, JS/TS, Python, Go, Rust, SQL, Shell) |
| `--focus <path...>` | Full body for listed paths; `--outline` for everything else (`--focus=<path>` also accepted) |

### Compression
| Flag | Description |
| --- | --- |
| `--level <0-3>` | `0`: raw (`ln=none`, no graph/dedup); `1` (default): headers + `@GRAPH` + file dedup; `2`: `+ --dedup-blocks --dict` (lossless); `3`: `+ --trim-right --squeeze-blank --collapse-ws --indent=tab --strip-comments` |
| `--dedup-files` / `--no-dedup-files` | Collapse byte-identical text files (SHA-256) to `=DUP F<id>` (default on in `ai`) |
| `--dedup-blocks` | Extract repeated contiguous `>=3`-line (`>=100`-byte) blocks into `@DEFS` |
| `--dict` | Replace frequent literals (`>=24` chars, `>=3` hits, cap 64 entries) via `@DIC` |
| `--delta` | Emit unified diff hunks against the nearest canonical file (`>=70%` line similarity) |
| `--trim-right` | Strip trailing spaces, tabs, and `\r` |
| `--squeeze-blank` | Collapse consecutive blank lines (original line numbers preserved) |
| `--collapse-ws` | Collapse internal alignment space runs outside strings (preserves leading indentation and comments) |
| `--indent <keep\|tab>` | Convert leading indent unit (2 or 4 spaces) to single `\t` |
| `--strip-comments` | Language-aware comment removal preserving strings, char literals, Rust lifetimes, shebangs, `${#...}`, and original line numbers |
| `--max-tokens <N>` | Auto-escalate `level 1 -> level 2 -> strip -> tab -> outline -> stderr warning` (never truncates mid-file) |
| `--no-legend` | Omit `# Legend:` hint lines under `@FMT` |
| `--stats` | Print counts, bytes, estimated tokens, and savings % to `stderr` |

### Output & Tools
| Flag | Description |
| --- | --- |
| `--copy` | Pipe rendered output to `wl-copy` via `fork`/`execvp` |
| `--tar-zst <file>` | Write `tar` + `zstd -T0 -9` archive via `fork`/`execvp` and `<file>.MANIFEST.txt` |
| `--decode` | Reconstruct and verify an `ai`-mode stream from `stdin` (writes classic format to `stdout`) |
| `-h`, `--help` | Print usage |

## Output Format (`--fmt ai`)

```text
@FMT v1 ln=every dedup=files,blocks dict=on sigil=§ delta=on graph=on outline=off delim=<<F
# Legend: F<id>=file, L<n>=1-based original line, =DUP F<id>=byte-identical copy,
# F<a>>F<b>=dependency edge in @GRAPH, OUTLINE=signatures only.
# @U B<id>=expand block from @DEFS, sigil<n>=expand literal from @DIC.
# =DELTA F<id>=reconstruct from F<id> via unified diff hunks.
@META root=src files=4 text=3 dup=1 bin=0 skipped=0 level=2 est_tokens=1840 saved=31%

@IDX
F1 T 120 4210 src/a.c
F2 T 48 1580 src/a.h
F3 D=F1 120 4210 src/copy_a.c
F4 ~=F1 122 4280 src/a_v2.c

@GRAPH
F1>F2

@DEFS
B1 L=8
...
/DEFS

@DIC
§0="..."
/DIC

@FILES
<<F1 src/a.c L1-120>>
1|#include "a.h"
@U B1 (24-31)
32|next_line();
<</F1>>

<<F3 src/copy_a.c =DUP F1>>

<<F4 src/a_v2.c =DELTA F1 L1-122>>
@@ -10,3 +10,5 @@
...
<</F4>>
```

- **Collision-free delimiters & sigils:** Scans the corpus before emission. Bumps `<<F` -> `<<<F` -> ... and falls back from `§` -> `¤` -> `¶` -> `¬` -> `<@` -> ... whenever present in input.
- **Net-gain gating:** Only emits `@DEFS` blocks and `@DIC` entries when estimated token savings exceed framing overhead.
- **UTF-8-safe binary detection:** Inspects the first 8 KiB with full RFC 3629 UTF-8 validation. Valid multibyte text (Khmer, CJK, emoji) is always treated as text; NUL bytes or `>20%` invalid/control bytes are marked binary (`B`).

### Archive Mode (`--tar-zst`)

Uses `tar -cf - --null --verbatim-files-from --no-recursion -T -` piped directly to `zstd -T0 -9 -q -c` via `fork`/`execvp`, writing a companion `<file>.MANIFEST.txt`:

```sh
zstd -dc -- bundle.tar.zst | tar -xf -
```

## Project Layout

```text
catdirt/
├── build.sh        # incremental build (release, debug ASan/UBSan, clean)
├── src/
│   ├── common.{h,c}   # shared structs, checked allocators, options
│   ├── walk.{h,c}     # directory walk, (dev,ino) cycle guard, globs, normalization
│   ├── sniff.{h,c}    # single-read loader, UTF-8 binary check, line split, lang detect
│   ├── sha256.{h,c}   # FIPS 180-4 SHA-256 for exact file dedup
│   ├── tokens.{h,c}   # heuristic token estimator (code, punct, UTF-8)
│   ├── proc.{h,c}     # safe fork/execvp helpers (git, wl-copy, tar+zstd)
│   ├── strip.{h,c}    # comment/whitespace/indent transforms preserving orig_line
│   ├── dedup.{h,c}    # exact file dedup, @DEFS block dedup, @DIC dictionary
│   ├── delta.{h,c}    # cross-file similarity + Myers unified diff (--delta)
│   ├── graph.{h,c}    # static dependency resolver -> @GRAPH
│   ├── outline.{h,c}  # signature extractor for --outline / --focus
│   ├── emit.{h,c}     # @FMT/@META/@IDX/@GRAPH/@DEFS/@DIC/@FILES, classic, diff
│   ├── decode.{h,c}   # lossless round-trip decoder and verifier (--decode)
│   └── main.c         # CLI parsing, pipeline dispatch, --max-tokens escalation
└── test/
    └── run.sh         # automated test suite (69 checks)
```

## Testing

```sh
./test/run.sh
```

Covers:
- Clean ASan + UBSan build (`-Wall -Wextra -Wswitch-enum -Wshadow`)
- Self-hosting lossless round-trip (`--level 1|2`, `--ln every|block|none`)
- Duplicate files, `@DEFS` blocks, `@DIC` literals, delimiter and sigil collision fallbacks
- Line-number accuracy against `nl -ba` under `--strip-comments`, `--squeeze-blank`, and `--dedup-blocks`
- Khmer/CJK/emoji UTF-8 vs PNG/ELF/control-byte binary detection, `--max-size`, `--skip-ext`
- `-x` globs (`dir/`, `**/name`, `*.ext`), symlink loops, `.gitignore`, `--changed`, `--diff`
- `@GRAPH`, `--outline`, `--focus`, and `--max-tokens` escalation
- `--collapse-ws` (alignment collapse, string preservation, apostrophe-in-comment guard) and `--delta` byte-for-byte round-trip
- Shell-metacharacter filename safety (`space`, `'`, `"`, `$()`, `;`, newline) and `--tar-zst`

## Security & Notes

- External tools (`git`, `wl-copy`, `tar`, `zstd`) are invoked strictly via `fork`/`execvp` with NUL-separated path lists—never through a shell.
- `--level 1`, `--level 2`, and `--delta` (without lossy transforms) are lossless and verified by `--decode`; `--level 3` is lossy on whitespace/comments while keeping exact original 1-based line numbers.
- Under `--delta`, files that had lines omitted by `--strip-comments` or `--squeeze-blank` are emitted directly rather than as deltas so original line numbers stay unambiguous.
- `--decode` supports `ai` file mode (not `--diff` or `--outline` full reconstruction).
