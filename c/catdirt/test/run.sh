#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BIN="${ROOT_DIR}/catdirt"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0

ok() {
    PASS=$((PASS + 1))
    printf "PASS: %s\n" "$1"
}

fail() {
    FAIL=$((FAIL + 1))
    printf "FAIL: %s\n" "$1" >&2
    if [[ -n "${2:-}" ]]; then
        printf "      %s\n" "$2" >&2
    fi
}

assert_eq() {
    local name="$1" expected="$2" actual="$3"
    if [[ "$expected" == "$actual" ]]; then
        ok "$name"
    else
        fail "$name" "expected='$expected' actual='$actual'"
    fi
}

assert_contains() {
    local name="$1" needle="$2" haystack="$3"
    printf "%s" "$haystack" >"${TMP}/haystack"
    if grep -Fq -- "$needle" "${TMP}/haystack"; then
        ok "$name"
    else
        fail "$name" "missing '$needle'"
    fi
}

assert_not_contains() {
    local name="$1" needle="$2" haystack="$3"
    printf "%s" "$haystack" >"${TMP}/haystack"
    if grep -Fq -- "$needle" "${TMP}/haystack"; then
        fail "$name" "unexpected '$needle'"
    else
        ok "$name"
    fi
}

# 1. Clean ASan/UBSan build
printf "== Build (debug ASan/UBSan) ==\n"
(cd "$ROOT_DIR" && ./build.sh clean && ./build.sh debug)
ok "build.sh debug clean compile"

# 2. Self-hosting lossless round-trip (level 1 & 2, all --ln modes)
printf "\n== Round-trip self-host ==\n"
for lvl in 1 2; do
    for ln in every block none; do
        if diff -u <("$BIN" -i "${ROOT_DIR}/src" --no-gitignore --fmt classic) \
                   <("$BIN" -i "${ROOT_DIR}/src" --no-gitignore --level "$lvl" --ln "$ln" | "$BIN" --decode 2>/dev/null) >"${TMP}/rt.diff"; then
            ok "self-host round-trip level=${lvl} ln=${ln}"
        else
            fail "self-host round-trip level=${lvl} ln=${ln}" "$(head -n 10 "${TMP}/rt.diff")"
        fi
    done
done

# 3. Fixture round-trip: dup files, repeated blocks, dict, delim/sigil collisions, empty file
printf "\n== Fixture round-trip + collisions ==\n"
FX="${TMP}/fx"
mkdir -p "$FX/a" "$FX/b"

cat >"$FX/a/one.c" <<'EOF'
#include "common.h"

int helper_alpha(int x, int y) {
    int accumulator_value = x * 17 + y * 31;
    accumulator_value += (x ^ y) * 13;
    accumulator_value = (accumulator_value << 3) | (accumulator_value >> 5);
    const char *msg = "px-2 py-1.5 text-sm border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700";
    if (msg[0] == 'p') {
        accumulator_value += 1;
    }
    return accumulator_value;
}

const char *css_a = "px-2 py-1.5 text-sm border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700";
const char *marker_test = "literal <<F1 and <</F1 and §0 inside source";
EOF

cat >"$FX/b/two.c" <<'EOF'
#include "common.h"

int helper_beta(int x, int y) {
    int accumulator_value = x * 17 + y * 31;
    accumulator_value += (x ^ y) * 13;
    accumulator_value = (accumulator_value << 3) | (accumulator_value >> 5);
    const char *msg = "px-2 py-1.5 text-sm border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700";
    if (msg[0] == 'p') {
        accumulator_value += 1;
    }
    return accumulator_value;
}

const char *css_b = "px-2 py-1.5 text-sm border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700";
EOF

cp "$FX/a/one.c" "$FX/b/dup_one.c"
: >"$FX/a/empty.txt"
printf "#pragma once\nint foo(void);\n" >"$FX/a/common.h"

out_fx="$("$BIN" -i "$FX" --no-gitignore --level 2 --stats 2>"${TMP}/fx.err")"
assert_contains "fixture detects =DUP" "=DUP F" "$out_fx"
assert_contains "fixture emits @DEFS" "@DEFS" "$out_fx"
assert_contains "fixture emits @DIC" "@DIC" "$out_fx"
assert_contains "fixture bumps delim past <<F" "delim=<<<F" "$out_fx"
assert_not_contains "fixture avoids colliding § sigil" "sigil=§" "$out_fx"

if diff -u <("$BIN" -i "$FX" --no-gitignore --fmt classic) \
           <("$BIN" -i "$FX" --no-gitignore --level 2 | "$BIN" --decode 2>/dev/null) >"${TMP}/fx.diff"; then
    ok "fixture round-trip level 2 byte-for-byte"
else
    fail "fixture round-trip level 2 byte-for-byte" "$(head -n 10 "${TMP}/fx.diff")"
fi

# 4. Line-number fidelity vs nl -ba under strip-comments, squeeze-blank, dedup-blocks
printf "\n== Line numbers vs nl -ba ==\n"
LN_DIR="${TMP}/ln"
mkdir -p "$LN_DIR"
cat >"$LN_DIR/sample.c" <<'EOF'
// top comment line 1
#include <stdio.h>

/* multi-line
   comment
   block */


int main(void) {
    const char *url = "http://example.com /* not a comment */"; // inline
    puts(url);
    int accumulator_value = 10 * 17 + 20 * 31;
    accumulator_value += (10 ^ 20) * 13;
    accumulator_value = (accumulator_value << 3) | (accumulator_value >> 5);
    const char *msg = "keep this repeated long block line above 200 bytes for dedup";
    if (msg[0] == 'k') {
        accumulator_value += 1;
    }
    return accumulator_value;
}
EOF

cat >"$LN_DIR/sample2.c" <<'EOF'
int other(void) {
    int accumulator_value = 10 * 17 + 20 * 31;
    accumulator_value += (10 ^ 20) * 13;
    accumulator_value = (accumulator_value << 3) | (accumulator_value >> 5);
    const char *msg = "keep this repeated long block line above 200 bytes for dedup";
    if (msg[0] == 'k') {
        accumulator_value += 1;
    }
    return accumulator_value;
}
EOF

"$BIN" -i "$LN_DIR/sample.c" "$LN_DIR/sample2.c" --no-gitignore \
    --strip-comments --squeeze-blank --dedup-blocks --ln every >"${TMP}/ln.out"

nl -ba "$LN_DIR/sample.c" >"${TMP}/sample.nl"
ln_check_ok=1
while IFS= read -r line; do
    if [[ "$line" =~ ^([0-9]+)\|(.*)$ ]]; then
        lno="${BASH_REMATCH[1]}"
        code="${BASH_REMATCH[2]}"
        orig="$(sed -n "${lno}p" "$LN_DIR/sample.c")"
        # Inline comment lines are trimmed prefixes of orig; pure code lines match exactly.
        if [[ "$orig" != "$code"* ]]; then
            fail "line number ${lno} mismatch" "code='$code' orig='$orig'"
            ln_check_ok=0
            break
        fi
    fi
done < <(awk '/^<<F[0-9]+ .*sample\.c /{flag=1; next} /^<<\/F[0-9]+>>/{flag=0} flag{print}' "${TMP}/ln.out")

if [[ "$ln_check_ok" -eq 1 ]]; then
    ok "sample.c emitted N|code lines match original line numbers"
fi
assert_contains "string URL preserved under strip-comments" "http://example.com /* not a comment */" "$(cat "${TMP}/ln.out")"
assert_contains "block dedup @U emitted alongside strip+squeeze" "@U B1" "$(cat "${TMP}/ln.out")"

# Rust lifetime must not eat rest of line under --strip-comments
cat >"$LN_DIR/life.rs" <<'EOF'
fn first<'a>(x: &'a str) -> &'a str { // trailing comment
    x
}
EOF
rs_out="$("$BIN" -i "$LN_DIR/life.rs" --no-gitignore --strip-comments)"
assert_contains "rust lifetime preserved under strip-comments" "fn first<'a>(x: &'a str) -> &'a str {" "$rs_out"
assert_not_contains "rust trailing comment stripped" "trailing comment" "$rs_out"

# Python shebang & docstring vs assigned triple-quoted literal
cat >"$LN_DIR/app.py" <<'EOF'
#!/usr/bin/env python3
"""module docstring"""
x = """keep me""" # note
print(x)
EOF
py_out="$("$BIN" -i "$LN_DIR/app.py" --no-gitignore --strip-comments)"
assert_contains "python shebang preserved" "#!/usr/bin/env python3" "$py_out"
assert_not_contains "python docstring stripped" "module docstring" "$py_out"
assert_contains "python assigned triple-quote kept" 'x = """keep me"""' "$py_out"

# Shell ${#arr[@]} preserved under --strip-comments
cat >"$LN_DIR/test.sh" <<'EOF'
#!/usr/bin/env bash
# remove me
echo "${#arr[@]}" # inline
EOF
sh_out="$("$BIN" -i "$LN_DIR/test.sh" --no-gitignore --strip-comments)"
assert_contains "shell shebang preserved" "#!/usr/bin/env bash" "$sh_out"
assert_contains 'shell ${#arr[@]} preserved' '${#arr[@]}' "$sh_out"
assert_not_contains "shell comment stripped" "remove me" "$sh_out"

# 5. Encoding (Khmer/CJK/emoji UTF-8) & binary detection & --max-size & --skip-ext
printf "\n== Encoding, binary, max-size, skip-ext ==\n"
ENC="${TMP}/enc"
mkdir -p "$ENC"
printf "សួស្តីពិភពលោក ភាសាខ្មែរ អក្សរខ្មែរ\n中文测试 日本語テスト 🚀🎉\n" >"$ENC/utf8.txt"
printf "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" >"$ENC/img.png"
printf "\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00" >"$ENC/prog.bin"
python3 -c 'import sys; sys.stdout.buffer.write(bytes([0x01])*40 + b"abc")' >"$ENC/ctrl.dat"
python3 -c 'print("x"*300)' >"$ENC/big.txt"
printf "lock data\n" >"$ENC/Cargo.lock"
printf "var a=1;\n" >"$ENC/app.min.js"
printf "var b=2;\n" >"$ENC/app.js"

enc_out="$("$BIN" -i "$ENC" --no-gitignore --max-size 150 --skip-ext lock,min.js --stats 2>"${TMP}/enc.err")"
assert_contains "Khmer/UTF-8 classified as text" " T " "$(printf "%s" "$enc_out" | grep 'utf8.txt')"
assert_contains "PNG classified as binary" " B " "$(printf "%s" "$enc_out" | grep 'img.png')"
assert_contains "ELF classified as binary" " B " "$(printf "%s" "$enc_out" | grep 'prog.bin')"
assert_contains "high-ctrl classified as binary" " B " "$(printf "%s" "$enc_out" | grep 'ctrl.dat')"
assert_contains "oversized marked skipped" " S " "$(printf "%s" "$enc_out" | grep 'big.txt')"
assert_not_contains "Cargo.lock skipped" "Cargo.lock" "$enc_out"
assert_not_contains "app.min.js skipped" "app.min.js" "$enc_out"
assert_contains "app.js kept" "app.js" "$enc_out"

# stdout/stderr separation
first_line="$(printf "%s\n" "$enc_out" | head -n 1)"
if [[ "$first_line" == "@FMT v1"* ]]; then
    ok "stdout starts cleanly with @FMT v1"
else
    fail "stdout starts cleanly with @FMT v1" "got '$first_line'"
fi
assert_not_contains "stats not leaked to stdout" "stats:" "$enc_out"
assert_not_contains "warnings not leaked to stdout" "skip large" "$enc_out"
assert_contains "stats emitted to stderr" "stats:" "$(cat "${TMP}/enc.err")"
assert_contains "skip warning emitted to stderr" "skip large" "$(cat "${TMP}/enc.err")"

# 6. Exclusions, symlink loops, .gitignore, --changed, --diff
printf "\n== Exclusions, symlinks, git ==\n"
EX="${TMP}/ex"
mkdir -p "$EX/build" "$EX/sub/build" "$EX/seed" "$EX/db/seed" "$EX/db/seeder" "$EX/logs"
printf "a\n" >"$EX/keep.c"
printf "b\n" >"$EX/build/x.c"
printf "c\n" >"$EX/sub/build/y.c"
printf "d\n" >"$EX/seed/s1.sql"
printf "e\n" >"$EX/db/seed/s2.sql"
printf "f\n" >"$EX/db/seeder/s3.sql"
printf "g\n" >"$EX/logs/debug.log"
ln -s .. "$EX/sub/loop"

ex_out="$("$BIN" -i "$EX" --no-gitignore --follow-symlinks -x build/ '**/seed' '*.log')"
assert_contains "keep.c present" "keep.c" "$ex_out"
assert_contains "db/seeder/s3.sql not excluded by **/seed" "seeder/s3.sql" "$ex_out"
assert_not_contains "build/x.c excluded" "build/x.c" "$ex_out"
assert_not_contains "sub/build/y.c excluded" "sub/build/y.c" "$ex_out"
assert_not_contains "seed/s1.sql excluded" "seed/s1.sql" "$ex_out"
assert_not_contains "db/seed/s2.sql excluded" "db/seed/s2.sql" "$ex_out"
assert_not_contains "logs/debug.log excluded" "debug.log" "$ex_out"

# Git repo tests
GR="${TMP}/repo"
mkdir -p "$GR"
pushd "$GR" >/dev/null
    git init -q
    git config user.email "t@example.com"
    git config user.name "t"
    printf "ignored.tmp\n" >.gitignore
    printf "int a = 1;\n" >tracked.c
    printf "ignore me\n" >ignored.tmp
    git add .gitignore tracked.c
    git commit -q -m init

    g_out="$("$BIN" -i .)"
    g_idx="$(awk '/^@IDX$/{f=1; next} /^$/{f=0} f{print}' <<<"$g_out")"
    assert_contains ".gitignore keeps tracked.c" "tracked.c" "$g_idx"
    assert_not_contains ".gitignore skips ignored.tmp" "ignored.tmp" "$g_idx"

    g_no="$("$BIN" -i . --no-gitignore)"
    g_no_idx="$(awk '/^@IDX$/{f=1; next} /^$/{f=0} f{print}' <<<"$g_no")"
    assert_contains "--no-gitignore includes ignored.tmp" "ignored.tmp" "$g_no_idx"

    printf "int a = 2;\n" >tracked.c
    printf "new file\n" >untracked.c

    c_out="$("$BIN" --changed)"
    assert_contains "--changed includes tracked.c" "tracked.c" "$c_out"
    assert_contains "--changed includes untracked.c" "untracked.c" "$c_out"
    assert_not_contains "--changed skips ignored.tmp" "ignored.tmp" "$c_out"

    d_out="$("$BIN" --diff)"
    assert_contains "--diff emits @FMT v1 mode=diff" "@FMT v1 mode=diff" "$d_out"
    assert_contains "--diff shows changed hunk" "+int a = 2;" "$d_out"
popd >/dev/null

# 7. Graph & outline & focus
printf "\n== Graph, outline, focus ==\n"
GR2="${TMP}/gr2"
mkdir -p "$GR2/pkg"
printf "int util_fn(void) { return 42; }\n" >"$GR2/pkg/util.h"
printf '#include "pkg/util.h"\nint main(void) {\n    return util_fn();\n}\n' >"$GR2/main.c"
printf "export const x = 1;\n" >"$GR2/pkg/helper.js"
printf "import { x } from './pkg/helper';\nexport function run() { return x; }\n" >"$GR2/app.js"
printf '<script src="app.js"></script>\n' >"$GR2/index.html"

gr_out="$("$BIN" -i "$GR2" --no-gitignore --focus "$GR2/main.c")"
assert_contains "@GRAPH emitted" "@GRAPH" "$gr_out"
assert_contains "outline marks non-focused app.js" "OUTLINE" "$gr_out"
assert_contains "focused main.c keeps full body" "return util_fn();" "$gr_out"

# 8. --max-tokens auto-escalation & hard warn (never truncates)
printf "\n== max-tokens escalation ==\n"
mt_out="$("$BIN" -i "${ROOT_DIR}/src" --no-gitignore --max-tokens 10 2>"${TMP}/mt.err")"
assert_contains "max-tokens reports escalated=" "escalated=" "$mt_out"
assert_contains "max-tokens warns on stderr when over budget" "exceeds --max-tokens=10" "$(cat "${TMP}/mt.err")"
assert_contains "max-tokens keeps all files indexed" "src/walk.c" "$mt_out"

# 9. Safety: shell metacharacters never execute
printf "\n== Safety (shell metacharacters) ==\n"
SF="${TMP}/safe"
mkdir -p "$SF"
PWN1="catdirt_pwn1_$$"
PWN2="catdirt_pwn2_$$"
pushd "$SF" >/dev/null
printf "space ok\n" >"space name.txt"
printf "quote ok\n" >"quote'd\"file.txt"
printf "cmd ok\n" >"cmd\$(touch ${PWN1}).txt"
printf "semi ok\n" >"semi;touch ${PWN2};.txt"
printf "nl ok\n" >"line"$'\n'"break.txt"

"$BIN" -i . --no-gitignore --fmt classic >/dev/null
"$BIN" -i . --no-gitignore --level 2 >/dev/null
if [[ ! -e "$PWN1" && ! -e "$PWN2" ]]; then
    ok "metacharacter filenames did not execute shell commands"
else
    fail "metacharacter filenames executed shell commands"
fi

# 10. --tar-zst (if tar and zstd installed)
printf "\n== Archive mode (--tar-zst) ==\n"
if command -v tar >/dev/null 2>&1 && command -v zstd >/dev/null 2>&1; then
    ARC="${TMP}/bundle.tar.zst"
    "$BIN" -i . --no-gitignore --tar-zst "$ARC" 2>"${TMP}/arc.err"
    if [[ -s "$ARC" && -s "${ARC}.MANIFEST.txt" ]]; then
        ok "--tar-zst created archive and manifest"
    else
        fail "--tar-zst missing archive or manifest"
    fi
    arc_list="$(zstd -dc "$ARC" | tar -tf -)"
    assert_contains "archive contains space filename" "space name.txt" "$arc_list"
    if [[ ! -e "$PWN1" && ! -e "$PWN2" ]]; then
        ok "--tar-zst did not execute shell commands"
    else
        fail "--tar-zst executed shell commands"
    fi
else
    printf "SKIP: tar or zstd not found\n"
fi
popd >/dev/null

# 11. --collapse-ws and --delta
printf "\n== collapse-ws and --delta ==\n"
DC="${TMP}/dc"
mkdir -p "$DC"
cat >"$DC/ws.c" <<'EOF'
opts->max_size          = 512;
const char *keep = "a     b     c";
// don't break next line
int   after_comment = 1;
EOF
ws_out="$("$BIN" -i "$DC/ws.c" --no-gitignore --collapse-ws)"
assert_contains "collapse-ws shrinks alignment spaces" "opts->max_size = 512;" "$ws_out"
assert_contains "collapse-ws preserves string spaces" 'a     b     c' "$ws_out"
assert_contains "collapse-ws handles apostrophe in comment" "int after_comment = 1;" "$ws_out"

python3 - "$DC/v1.sql" "$DC/v2.sql" <<'PY'
import sys
base = [f"    col_{i} TEXT NOT NULL," for i in range(1, 25)]
with open(sys.argv[1], "w") as f:
    f.write("CREATE TABLE users (\n" + "\n".join(base) + "\n);\n")
mod = list(base)
mod[5] = "    col_6 VARCHAR(255) NOT NULL,"
mod.insert(0, "-- version 2")
with open(sys.argv[2], "w") as f:
    f.write("CREATE TABLE users (\n" + "\n".join(mod) + "\n);\n")
PY

dlt_out="$("$BIN" -i "$DC/v1.sql" "$DC/v2.sql" --no-gitignore --delta --stats 2>"${TMP}/dlt.err")"
assert_contains "--delta emits ~=F in @IDX" "~=F" "$dlt_out"
assert_contains "--delta emits =DELTA F in @FILES" "=DELTA F" "$dlt_out"
assert_contains "--delta sets delta=on in @FMT" "delta=on" "$dlt_out"
if diff -u <("$BIN" -i "$DC/v1.sql" "$DC/v2.sql" --no-gitignore --fmt classic) \
           <("$BIN" -i "$DC/v1.sql" "$DC/v2.sql" --no-gitignore --delta | "$BIN" --decode 2>/dev/null) >"${TMP}/dlt.diff"; then
    ok "--delta round-trip decode matches byte-for-byte"
else
    fail "--delta round-trip decode matches byte-for-byte" "$(head -n 10 "${TMP}/dlt.diff")"
fi
printf "\n== Summary: %d passed, %d failed ==\n" "$PASS" "$FAIL"
if [[ "$FAIL" -ne 0 ]]; then
    exit 1
fi
