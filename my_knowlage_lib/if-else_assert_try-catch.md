`if/else` routes normal control flow, `assert` enforces internal invariants, and
`try/catch` unwinds stack frames on rare failure.

### 1. Memory movement

* `if/else`: CPU fetches next instruction in `.text` code segment. Branch
  predictor caches jump history. No heap allocation, no stack metadata.
* `assert`: Compiled out in release builds (`-DNDEBUG` in C/C++, `debug_assert!`
  in Rust) for zero memory footprint. Active build adds conditional branch in
  `.text` plus file, line, and message string in `.rodata`. Managed runtimes
  (Java, Python) allocate an exception object on failure.
* `try/catch`: Modern native ABIs (x86-64 DWARF, Windows SEH) add zero stack
  writes on happy path. Compiler stores unwind metadata tables (`.eh_frame`,
  `.gcc_except_table`, `.pdata`) in read-only segments outside hot instruction
  cache. On throw, runtime allocates exception object, walks stack frames,
  decodes tables, runs destructors, and jumps to catch block. Legacy SJLJ pushes
  register state to stack on every `try` entry.

### 2. CPU instructions

* `if/else`: 1 compare (`cmp` or `test`) plus 1 conditional jump (`je`, `jne`)
  on x86. ARM64 can fuse into 1 instruction (`cbz`). Branchless code uses 1
  conditional move (`cmov`, `csel`). Mispredicted branch costs ~10–20 cycles.
* `assert`: 0 instructions when stripped in release. When active, 1–2
  instructions (`cmp` plus jump to cold trap/abort block). Out-of-line cold
  block keeps hot instruction cache clean.
* `try/catch`: 0 extra CPU instructions on happy path under table-based
  unwinding (SJLJ costs dozens of register stores per `try` entry). Throw path
  costs thousands of instructions for stack walk, RTTI matching, table decoding,
  and destructor cleanup.

### 3. Bugs and cases gated

* `assert`: Programmer mistakes and broken internal invariants. Use for
  possible states, internal pre/post-conditions, and private API contracts.
* `if/else`: Expected logic branches, untrusted user input, bounds checks, null
  checks, and fast recoverable error codes.
* `try/catch`: Rare runtime failures crossing deep call stacks. Use for network
  timeouts, disk I/O errors, corrupt files, or parsing failures where immediate
  caller lacks context to recover.

### 4. What each cannot do

* `assert`: Cannot recover gracefully; it aborts or throws fatal error. Cannot
  guard production input if stripped by build flags. Cannot replace runtime
  validation.
* `if/else`: Cannot automatically unwind multiple stack frames or trigger caller
  cleanup without explicit returns at every layer. Cannot intercept thrown
  exceptions from deep callees.
* `try/catch`: Cannot handle tight-loop control flow without destroying
  performance on throw. Cannot avoid binary bloat from unwind tables. Cannot run
  in kernels, embedded targets, or `-fno-exceptions` builds. Standard C++
  `try/catch` cannot catch undefined behavior or OS signals like `SIGSEGV`.

### 5. Why use each

* Use `assert` to fail loud during development on assumptions that must never
  break, at zero release cost.
* Use `if/else` when failure is common, local, and cheap to handle. Both paths
  stay fast and predictable.
* Use `try/catch` to keep hot path clean and decouple error detection from error
  handling across deep call stacks, when failures are rare.
