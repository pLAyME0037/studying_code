catdirt -i src/ --ln none --stats
stats: files=25 text=25 dup=0 bin=0 skipped=0 raw_bytes=236270 out_bytes=238456 raw_tokens=96209 est_tokens=97381 saved=-1%

catdirt -i src/ --ln block --stats
stats: files=25 text=25 dup=0 bin=0 skipped=0 raw_bytes=236270 out_bytes=238557 raw_tokens=96209 est_tokens=97482 saved=-1%

catdjirt -i src/ --level 2 --ln block --stats
old stats: files=25 text=25 dup=0 bin=0 skipped=0 raw_bytes=236270 out_bytes=232016 raw_tokens=96209 est_tokens=95065 saved=1%
new stats: files=27 text=27 dup=0 bin=0 skipped=0 raw_bytes=264193 out_bytes=259196 raw_tokens=107698 est_tokens=106307 saved=1%
det stats: files=27 text=27 dup=0 bin=0 skipped=0 raw_bytes=267932 out_bytes=251845 raw_tokens=109142 est_tokens=103962 saved=4%

catdirt -i src/ --level 3 --ln block --stats
old stats: files=25 text=25 dup=0 bin=0 skipped=0 raw_bytes=236270 out_bytes=186005 raw_tokens=96209 est_tokens=83632 saved=13%
new stats: files=27 text=27 dup=0 bin=0 skipped=0 raw_bytes=264193 out_bytes=207699 raw_tokens=107698 est_tokens=93591 saved=13%
det stats: files=27 text=27 dup=0 bin=0 skipped=0 raw_bytes=267932 out_bytes=200870 raw_tokens=109142 est_tokens=91131 saved=16%

Daily best-efficiency command (full code, compressed, exact line numbers, copied to clipboard, stats to stderr):

```sh
catdirt -i src/ --level 3 --ln block --delta --copy --stats
```

### Cheat sheet by task

| Task | Command |
| --- | --- |
| **Normal code review / refactor** (full body, smallest safe) | `catdirt -i src/ --level 3 --ln block --delta --copy --stats` |
| **Lossless / exact verification** (need comments & formatting intact) | `catdirt -i src/ --level 2 --ln block --delta --copy --stats` |
| **Editing a bug in 1–3 files** (keep full body there, outline the rest) | `catdirt -i src/ --focus src/a.c src/b.c --level 2 --ln block --copy --stats` |
| **First message on a big repo** (map architecture first, ~85% smaller) | `catdirt -i src/ --outline --copy --stats` |
| **Review your current work** (only modified + untracked) | `catdirt --changed --level 2 --ln block --copy --stats` |
| **Quick PR / diff review** (smallest possible) | `catdirt --diff --copy --stats` |
| **Hard context limit** (auto-escalate to fit budget) | `catdirt -i src/ --max-tokens 30000 --ln block --delta --copy --stats` |
| **AI tool with file upload + shell** | `catdirt -i src/ --tar-zst bundle.tar.zst` |

### Handy shell aliases (`.bashrc` / `.zshrc`)

```sh
alias cdai='catdirt --level 3 --ln block --delta --copy --stats'
alias cdloss='catdirt --level 2 --ln block --delta --copy --stats'
alias cdmap='catdirt --outline --copy --stats'
alias cddiff='catdirt --diff --copy --stats'
alias cdchg='catdirt --changed --level 2 --ln block --copy --stats'
```

Usage:
```sh
cdai -i src/ -x build/
cdloss -i src/ --focus src/main.c
```

Add `--ln every` only when you need the AI to cite exact line numbers inside huge functions with lots of edits. Otherwise `--ln block` saves ~20K+ tokens per 8K lines.
