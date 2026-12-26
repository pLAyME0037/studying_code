#!/usr/bin/env bash
set -euo pipefail

CC="${CC:-cc}"
BUILD_DIR="build"
BIN="catdirt"
MODE="${1:-release}"

if [[ "$MODE" == "clean" ]]; then
    rm -rf "$BUILD_DIR" "$BIN"
    exit 0
fi

BASE_FLAGS=(-std=c11 -D_POSIX_C_SOURCE=200809L -Wall -Wextra -Wswitch-enum -Wshadow)
if [[ "$MODE" == "debug" ]]; then
    CFLAGS=("${BASE_FLAGS[@]}" -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer)
    LDFLAGS=(-fsanitize=address,undefined)
elif [[ "$MODE" == "release" ]]; then
    CFLAGS=("${BASE_FLAGS[@]}" -O2)
    LDFLAGS=()
else
    printf "usage: %s [release|debug|clean]\n" "$0" >&2
    exit 2
fi

mkdir -p "$BUILD_DIR"

SRCS=(
    src/common.c
    src/walk.c
    src/sniff.c
    src/sha256.c
    src/tokens.c
    src/proc.c
    src/strip.c
    src/dedup.c
    src/delta.c
    src/graph.c
    src/outline.c
    src/decode.c
    src/emit.c
    src/main.c
)

HEADERS=(
    src/common.h
    src/walk.h
    src/sniff.h
    src/sha256.h
    src/tokens.h
    src/proc.h
    src/strip.h
    src/dedup.h
    src/delta.h
    src/graph.h
    src/outline.h
    src/decode.h
    src/emit.h
)

OBJS=()
relink=0

for src in "${SRCS[@]}"; do
    base="$(basename "$src" .c)"
    obj="${BUILD_DIR}/${base}.o"
    OBJS+=("$obj")

    need_compile=0
    if [[ ! -f "$obj" || "$src" -nt "$obj" ]]; then
        need_compile=1
    else
        for hdr in "${HEADERS[@]}"; do
            if [[ "$hdr" -nt "$obj" ]]; then
                need_compile=1
                break
            fi
        done
    fi

    if [[ "$need_compile" -eq 1 ]]; then
        "$CC" "${CFLAGS[@]}" -c "$src" -o "$obj"
        relink=1
    fi
done

if [[ ! -f "$BIN" || "$relink" -eq 1 ]]; then
    "$CC" "${OBJS[@]}" "${LDFLAGS[@]}" -o "$BIN"
fi
