CC      ?= cc
CFLAGS  ?= -std=c11 -O2 -Wall -Wextra -Wpedantic -Werror -D_POSIX_C_SOURCE=200809L
LDFLAGS ?=

PREFIX  ?= /usr/local
BINDIR  ?= $(PREFIX)/bin

LIB_SRCS = src/buf.c src/c_scan.c src/cdecl_proc.c src/wrap.c src/walk.c src/calibre.c
LIB_OBJS = $(patsubst src/%.c,bin/src/%.o,$(LIB_SRCS))
APP_OBJS = $(LIB_OBJS) bin/src/main.o

.PHONY: all test clean install

all: cdecldoc

cdecldoc: $(APP_OBJS)
	$(CC) $(CFLAGS) -o $@ $(APP_OBJS) $(LDFLAGS)

bin/src/%.o: src/%.c src/cdecldoc.h
	@mkdir -p $(@D)
	$(CC) $(CFLAGS) -c -o $@ $<

bin/tests/test_cdecldoc.o: tests/test_cdecldoc.c src/cdecldoc.h
	@mkdir -p $(@D)
	$(CC) $(CFLAGS) -Isrc -c -o $@ $<

test_cdecldoc: $(LIB_OBJS) bin/tests/test_cdecldoc.o
	$(CC) $(CFLAGS) -o $@ $(LIB_OBJS) bin/tests/test_cdecldoc.o $(LDFLAGS)

test: test_cdecldoc
	./test_cdecldoc

install: cdecldoc
	install -d "$(DESTDIR)$(BINDIR)"
	install -m 0755 cdecldoc "$(DESTDIR)$(BINDIR)/cdecldoc"

clean:
	rm -rf bin src/*.o tests/*.o cdecldoc test_cdecldoc
