# Diff two texts faster — entry (diff-speed-01-run-20261126)

![make.fun badge](https://make.fun/badge/diff-speed-01-run-20261126.svg)
![rank badge](https://make.fun/badge/diff-speed-01-run-20261126/783283/make-fun-diff-speed/rank.svg)
![reward badge](https://make.fun/badge/diff-speed-01-run-20261126/783283/make-fun-diff-speed/reward.svg)

Bounty: [Diff two texts faster on make.fun](https://make.fun/bounty/diff-speed-01-run-20261126)

Bounty: write a faster drop-in for makefun-diff 1.0.0. $100 shared by top 10
($10 each); deadline Sun 2026-11-29 14:07 CST; 2 submissions already in.
**Not submitted — submission waits for the user to log in personally.
Nothing here was submitted to make.fun and no login was attempted.**

## What is built

Submission repo (ready to enter, 13,106 bytes total — far under the 1 MiB cap):

- `repo/solve.js` — dependency-free ES module; `run(input)` returns
  makefun-diff's patch string for `{old, new}`.
- `repo/main.ts` — the harness program: reads `/input/cases.json`, answers
  each case with `run`, writes `/output/answers.json`. Sets
  `--no-incremental-marking` first (same V8 tuning the house baseline uses).
- `repo/package.json` — `{"type":"module"}`.
- `repo/LICENSE` — MIT.

## Approach

Implemented from the written spec (RULES.txt / competition.yaml), not from the
kit's reference code — no kit code was executed at any point.

- Lines split after every `\n` only; a final line without `\n` is a line too;
  lines equal only when identical code units including newline presence.
- Common prefix kept, then common suffix of the remainder.
- Between them, Myers's greedy search: on each diagonal the path reaching
  furthest into the old text, **deletion wins ties** over insertion, no move
  past either text's end (a move that would step past an end is not taken),
  no edge-diagonal pruning, every run of equal lines followed as far as it
  goes; first path to reach both ends is the script.
- Patch: `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`, then per
  hunk `@ os ol ns nl` and one line per covered line (`=`/`-`/`+`); up to 3
  kept lines before/after each change run, runs at most 6 kept lines apart
  share a hunk, deletions before insertions in a run; a line ending its text
  with no newline is written with one added and followed by a `%` line;
  identical texts give the header line alone (with trailing newline, like
  every other line of the patch).

Speed techniques in `solve.js`:

- Lines interned to integer ids (one shared `Map` for both texts), so line
  equality is an integer compare.
- Myers runs on padded `Int32Array`s whose end sentinels (`-1`/`-2`) make
  the snake loop need no bounds checks; a single flat history buffer with
  triangular offsets (`off(d) = d*(d+1)/2`), no per-step allocation.
- Patch built by joining string chunks.

## Exactness validation

- **Practice set: 4/4 byte-for-byte identical to `practice/reference/
  expected.json`** (via `solve.js` directly and via `main.ts` end-to-end:
  `/input/cases.json` → `/output/answers.json`). Practice cases are
  21,584–31,524 lines each, ~1,000 hunks, edit distance ~3,500–4,000.
- **Fuzz vs an independent slow reference** (`ref.js`, written separately:
  string lines, no interning, plain-array Myers snapshots, differently
  constructed formatter): **3,226 cases, 0 mismatches** — two rounds of
  1,613 cases each (different seeds), covering identical/empty texts,
  no-trailing-newline in all combinations, `\r\n` content, `%`/`@`/`=`/`-`/`+`
  lines, unicode, very long lines, all-identical lines, reversed texts,
  random edits, and large cases (20k–32k lines, 800–3,200 edits).
- **Tie-break confirmed by the oracle**: the reference with insertion-wins
  ties scores 0/4 on practice; deletion-wins scores 4/4.
- Guard choice (skip vs clamp vs none for moves past the ends) never changes
  the answer on 4,000 extra adversarial fuzz cases; "skip" is used because
  it keeps every path on-grid by construction, matching the spec's "never
  moves past either text's end".
- **Determinism**: two `main.ts` runs on the practice set produce
  byte-identical `answers.json`.
- `node --check` passes on `solve.js`.

## Benchmark (this machine, Node v24.22.1; medians of 5 reps after warm-up)

| case | solve.js wall | solve.js CPU | ref.js wall | ref.js CPU |
|------|--------------|-------------|------------|-----------|
| g-0001 | 83.3 ms | 107.1 ms | 297.0 ms | 321.3 ms |
| g-0002 | 85.1 ms | 103.0 ms | 305.6 ms | 305.4 ms |
| g-0003 | 78.4 ms | 96.7 ms | 251.0 ms | 250.6 ms |
| g-0004 | 76.1 ms | 92.5 ms | 276.0 ms | 294.7 ms |
| **total** | **322.8 ms** | **399.2 ms** | **1129.6 ms** | **1172.0 ms** |

**Speedup over the baseline proxy: 3.50× wall, 2.94× CPU.**
`main.ts` full run on the practice set: 0.80 s wall (incl. Node start-up,
reading 8.5 MB input, writing 2.0 MB output) — well inside the 10 s budget.
Per-case profile (g-0001): ~7.20M Myers diagonal visits, D = 3,793,
~0.03M snake steps; split+intern ~28 ms of the ~150 ms cold time.

Caveat: the "baseline proxy" is `ref.js`, my own straightforward
reimplementation of the spec (string-based Myers with per-D snapshots).
The real house baseline (makefun-diff 1.0.0, jsdiff-derived) was **not**
executed — the task forbids running kit code — so the speedup vs the real
baseline is not measured directly. The real baseline clones edit-path
components per step, which is heavier than `ref.js`, so the true speedup is
expected to be larger than the 2.94× measured here, but that is an
inference, not a measurement.

## Kit verification (important discrepancy, resolved)

- Downloaded `kit.tar.gz` (20,039,173 bytes) twice: identical both times,
  sha256 `07cb2b0856ea501092311a5425a29dacbd00aad3f13e651e31adaac227594c1d`.
- That does **not** match the task's expected hash
  `c46cdff7782fcf757412131b8963af7ec2196dd6bf016470cc1dc85b8cd000fb` — but
  `c46cdff…` is the `bundle_sha256` field **inside** `kit.json`, not the
  served gzip's hash. The download matches the server's own
  `x-kit-tarball-sha256` response header exactly, and **every extracted
  file's sha256 matches `kit.json`** (RULES.txt, competition.yaml,
  instance.yaml, practice input + reference, SOURCE.txt). The kit content
  is authentic; the task's expected hash is the bundle hash, not the
  tarball-file hash.
- Only spec/rules/practice files were extracted for reading
  (`kit-readonly/`); no kit code (reference, harness, generator, scorer,
  baseline, vendor) was executed or read for implementation. The kit's
  `grade-local` was therefore **not** run.

## Files in this work dir

- `repo/` — the submission repo (solve.js, main.ts, package.json, LICENSE).
- `kit.tar.gz` — the downloaded kit (kept as evidence).
- `kit-readonly/` — the spec/rules/practice files extracted for reading.
- `ref.js` — independent slow reference (dev-only, not shipped).
- `test-practice.mjs`, `fuzz.mjs`, `fuzz2.mjs`, `fuzz-variants.mjs`,
  `variants.mjs`, `bench.mjs`, `profile.mjs`, `bench-split.mjs`,
  `analyze.mjs`, `analyze2.mjs` — dev/test scripts (not shipped).

## Still missing / open items

1. **Not submitted.** Needs the user to log in to make.fun personally,
   then: create a fresh repo after the competition opened (with the
   make.fun README badges + GitHub About + `.makefun/owner.json` claim
   file if needed), bundle transcripts, run `check`, and `submit`.
   Deadline Sun 2026-11-29 14:07 CST.
2. `grade-local` was not run (would execute kit code, forbidden by the
   task). Validation instead: direct byte comparison against
   `practice/reference/expected.json` (4/4) + fuzz (3,226/3,226).
3. Tested on local Node v24.22.1; the grader runs Node 22.23.4. `main.ts`
   uses only type-stripping-safe TypeScript (type annotations, top-level
   await, dynamic import) and `node:v8`/`node:fs`, but it has not been
   executed under Node 22 here.
4. Judgement call, untestable from the practice set (no identical-text
   case): identical texts return the header line **with** a trailing
   newline, consistent with every other patch line being newline-terminated.
   The scored set is drawn with random edits, so an identical-text case is
   very unlikely.
5. Speed headroom is bounded by the forward-Myers D²/2 diagonal visits
   (~7M per practice case); a fundamentally faster exact algorithm (e.g.
   bidirectional Myers) would risk changing the greedy path, so it was not
   attempted.
