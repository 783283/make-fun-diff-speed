// solve.js — fast exact drop-in for makefun-diff 1.0.0.
//
// Implemented from the written spec (RULES.txt / competition.yaml), not from
// the kit's reference code: lines split after every '\n' only (\r is part of
// a line); a final line without '\n' is a line too; lines equal only when
// identical code units including newline presence. Edit script: common
// prefix lines kept, then common suffix of the remainder; between them
// Myers's greedy search from the first lines, keeping on each diagonal the
// path reaching furthest into the old text, deletion wins ties over
// insertion, never past either text's end, no edge-diagonal pruning, every
// run of equal lines followed as far as it goes; first path to reach both
// ends is the script. Patch: header line, then hunks with up to 3 kept
// lines before/after each change run, runs at most 6 kept lines apart
// sharing a hunk, deletions before insertions in a run, a line ending its
// text with no newline written with one added and followed by a '%' line.
// Identical texts give the header line alone.
//
// Speed: lines are interned to integer ids (one Map for both texts, so
// equality is an integer compare); the Myers search runs on padded
// Int32Arrays whose end sentinels (-1 / -2) make the snake loop need no
// bounds checks, with a single flat history buffer (triangular offsets,
// no per-step allocation); the patch is built by joining string chunks.

const KEEP = 0;
const DEL = 1;
const INS = 2;

// Intern the lines of a text to integer ids shared with the other text.
// strs[id] is the line's content without its trailing '\n'; strNl[id] is
// 1 when the line ends with '\n'. A final line without '\n' is keyed with
// a '\n' prefix, which no ordinary line's key can equal (ordinary keys
// contain no '\n'), so "x" (no newline) and "x\n" get different ids.
function intern(text, map, strs, strNl) {
  if (text === '') return new Int32Array(0);
  const parts = text.split('\n');
  const hasNL = text.endsWith('\n');
  if (hasNL) parts.pop();
  const ids = new Int32Array(parts.length);
  const last = parts.length - 1;
  for (let i = 0; i < parts.length; i++) {
    const noNL = i === last && !hasNL;
    const key = noNL ? '\n' + parts[i] : parts[i];
    let id = map.get(key);
    if (id === undefined) {
      id = strs.length;
      map.set(key, id);
      strs.push(parts[i]);
      strNl.push(noNL ? 0 : 1);
    }
    ids[i] = id;
  }
  return ids;
}

// Myers greedy search on the middle segments (oldIds[a0..a0+n),
// newIds[b0..b0+m)), given as padded arrays A (length n+1, A[n] = -1) and
// B (length m+1, B[m] = -2). Appends ops (KEEP/DEL/INS + line id) to
// opT/opId.
function myers(A, B, n, m, opT, opId) {
  // Flat history: hist[off(d) + j] = furthest x on diagonal k = 2j - d
  // after d steps, where off(d) = d*(d+1)/2. -1 = unreachable (a move
  // that would step past either text's end is never taken).
  let hist = new Int32Array(1 << 20);
  let histLen = hist.length;
  let used = 0;
  let D = -1;

  for (let d = 0; d <= n + m; d++) {
    const base = (d * (d + 1)) >> 1;
    const prevBase = d === 0 ? 0 : ((d - 1) * d) >> 1;
    const need = base + d + 1;
    if (need > histLen) {
      let nl = histLen;
      while (nl < need) nl <<= 1;
      const nh = new Int32Array(nl);
      nh.set(hist.subarray(0, used));
      hist = nh;
      histLen = nl;
    }
    if (d === 0) {
      let x = 0;
      let y = 0;
      while (A[x] === B[y]) {
        x++;
        y++;
      }
      hist[0] = x;
      used = 1;
      if (x === n && y === m) {
        D = 0;
        break;
      }
      continue;
    }
    // Diagonal j = 0 (k = -d): insertion only.
    {
      const px = hist[prevBase];
      if (px >= 0 && px - (1 - d) < m) {
        let x = px;
        let y = x + d;
        while (A[x] === B[y]) {
          x++;
          y++;
        }
        hist[base] = x;
        if (x === n && y === m) {
          D = d;
          used = base + d + 1;
          break;
        }
      } else {
        hist[base] = -1;
      }
    }
    // Diagonal j = d (k = d): deletion only.
    {
      const px = hist[prevBase + d - 1];
      if (px >= 0 && px < n) {
        let x = px + 1;
        let y = x - d;
        while (A[x] === B[y]) {
          x++;
          y++;
        }
        hist[base + d] = x;
        if (x === n && y === m) {
          D = d;
          used = base + d + 1;
          break;
        }
      } else {
        hist[base + d] = -1;
      }
    }
    // Interior diagonals j = 1 .. d-1.
    let done = false;
    for (let j = 1; j < d; j++) {
      const k = 2 * j - d;
      const delPx = hist[prevBase + j - 1];
      const insPx = hist[prevBase + j];
      const delOk = delPx >= 0 && delPx < n;
      const insOk = insPx >= 0 && insPx - (k + 1) < m;
      if (!delOk && !insOk) {
        hist[base + j] = -1;
        continue;
      }
      // Deletion wins ties (delPx + 1 >= insPx).
      let x;
      if (delOk && (!insOk || delPx + 1 >= insPx)) x = delPx + 1;
      else x = insPx;
      let y = x - k;
      while (A[x] === B[y]) {
        x++;
        y++;
      }
      hist[base + j] = x;
      if (x === n && y === m) {
        D = d;
        done = true;
        break;
      }
    }
    used = base + d + 1;
    if (done) break;
  }
  if (D < 0) throw new Error('myers: no path found');

  // Backtrack from (n, m), rebuilding the ops in reverse.
  const rT = [];
  const rId = [];
  let x = n;
  let y = m;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const j = (k + d) >> 1;
    const prevBase = ((d - 1) * d) >> 1;
    let moveDel;
    if (j === 0) moveDel = false;
    else if (j === d) moveDel = true;
    else {
      const delPx = hist[prevBase + j - 1];
      const insPx = hist[prevBase + j];
      const delX = delPx >= 0 && delPx < n ? delPx + 1 : -1;
      const insX = insPx >= 0 && insPx - (k + 1) < m ? insPx : -1;
      moveDel = delX >= insX; // deletion wins ties, as in the forward pass
    }
    let px;
    let py;
    let xs;
    let ys;
    if (moveDel) {
      px = hist[prevBase + j - 1];
      py = px - (k - 1);
      xs = px + 1;
      ys = py;
    } else {
      px = hist[prevBase + j];
      py = px - (k + 1);
      xs = px;
      ys = py + 1;
    }
    if (px < 0) throw new Error('myers: unreachable predecessor in backtrack');
    while (x > xs) {
      rT.push(KEEP);
      rId.push(A[x - 1]);
      x--;
      y--;
    }
    if (moveDel) {
      rT.push(DEL);
      rId.push(A[xs - 1]);
    } else {
      rT.push(INS);
      rId.push(B[ys - 1]);
    }
    x = px;
    y = py;
  }
  while (x > 0) {
    rT.push(KEEP);
    rId.push(A[x - 1]);
    x--;
    y--;
  }
  for (let i = rT.length - 1; i >= 0; i--) {
    opT.push(rT[i]);
    opId.push(rId[i]);
  }
}

export function run(input) {
  const oldText = input.old;
  const newText = input.new;

  const map = new Map();
  const strs = [];
  const strNl = [];
  const oldIds = intern(oldText, map, strs, strNl);
  const newIds = intern(newText, map, strs, strNl);
  const N = oldIds.length;
  const M = newIds.length;

  // Common prefix, then common suffix of the remainder.
  let pre = 0;
  const minLen = N < M ? N : M;
  while (pre < minLen && oldIds[pre] === newIds[pre]) pre++;
  let suf = 0;
  while (
    suf < N - pre &&
    suf < M - pre &&
    oldIds[N - 1 - suf] === newIds[M - 1 - suf]
  ) {
    suf++;
  }

  // Full op stream: prefix keeps, middle ops, suffix keeps.
  const opT = [];
  const opId = [];
  for (let i = 0; i < pre; i++) {
    opT.push(KEEP);
    opId.push(oldIds[i]);
  }
  const a0 = pre;
  const b0 = pre;
  const n = N - suf - pre;
  const m = M - suf - pre;
  if (n > 0 && m > 0) {
    // Padded middle arrays: end sentinels stop the snake at either end.
    const A = new Int32Array(n + 1);
    A.set(oldIds.subarray(a0, a0 + n));
    A[n] = -1;
    const B = new Int32Array(m + 1);
    B.set(newIds.subarray(b0, b0 + m));
    B[m] = -2;
    myers(A, B, n, m, opT, opId);
  } else if (n > 0) {
    for (let i = 0; i < n; i++) {
      opT.push(DEL);
      opId.push(oldIds[a0 + i]);
    }
  } else if (m > 0) {
    for (let j = 0; j < m; j++) {
      opT.push(INS);
      opId.push(newIds[b0 + j]);
    }
  }
  for (let i = 0; i < suf; i++) {
    opT.push(KEEP);
    opId.push(oldIds[N - suf + i]);
  }

  const totalOps = opT.length;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < totalOps; i++) {
    if (opT[i] === DEL) deleted++;
    else if (opT[i] === INS) inserted++;
  }

  // Change runs (maximal runs of DEL/INS) grouped into hunks: runs at most
  // 6 kept lines apart share a hunk; each hunk shows up to 3 kept lines
  // before the first run and after the last run.
  const hunks = []; // {startOp, endOp, oldStart, newStart, oldLen, newLen}
  let i = 0;
  while (i < totalOps) {
    if (opT[i] === KEEP) {
      i++;
      continue;
    }
    let groupStart = i;
    let groupEnd = i;
    for (;;) {
      // Consume the run.
      while (groupEnd < totalOps && opT[groupEnd] !== KEEP) groupEnd++;
      // Count kept lines to the next run.
      let next = groupEnd;
      while (next < totalOps && opT[next] === KEEP) next++;
      if (next >= totalOps) break;
      if (next - groupEnd > 6) break; // more than 6 kept lines: new hunk
      groupEnd = next; // continue the group with the next run
    }
    let startOp = groupStart - 3;
    if (startOp < 0) startOp = 0;
    if (hunks.length > 0) {
      const prevEnd = hunks[hunks.length - 1].endOp;
      if (startOp < prevEnd) startOp = prevEnd;
    }
    let endOp = groupEnd + 3;
    if (endOp > totalOps) endOp = totalOps;
    hunks.push({ startOp, endOp });
    i = groupEnd;
  }

  // Old/new line positions at each hunk boundary, in one walk.
  let oldPos = 0;
  let newPos = 0;
  let h = 0;
  for (let p = 0; p <= totalOps; p++) {
    while (h < hunks.length && hunks[h].startOp === p) {
      hunks[h].oldStart = oldPos;
      hunks[h].newStart = newPos;
      h++;
    }
    if (p === totalOps) break;
    if (opT[p] !== INS) oldPos++;
    if (opT[p] !== DEL) newPos++;
  }
  for (const hk of hunks) {
    let ol = 0;
    let nl = 0;
    for (let p = hk.startOp; p < hk.endOp; p++) {
      if (opT[p] !== INS) ol++;
      if (opT[p] !== DEL) nl++;
    }
    hk.oldLen = ol;
    hk.newLen = nl;
  }

  // Emit the patch.
  const out = [];
  out.push(
    `makefun-diff/1 old=${N} new=${M} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`,
  );
  for (const hk of hunks) {
    out.push(
      `@ ${hk.oldStart + 1} ${hk.oldLen} ${hk.newStart + 1} ${hk.newLen}\n`,
    );
    let p = hk.startOp;
    while (p < hk.endOp) {
      const t = opT[p];
      if (t === KEEP) {
        emitLine(out, '=', opId[p], strs, strNl);
        p++;
        continue;
      }
      // A change run: all deletions first, then all insertions.
      let q = p;
      while (q < hk.endOp && opT[q] !== KEEP) q++;
      for (let r = p; r < q; r++) {
        if (opT[r] === DEL) emitLine(out, '-', opId[r], strs, strNl);
      }
      for (let r = p; r < q; r++) {
        if (opT[r] === INS) emitLine(out, '+', opId[r], strs, strNl);
      }
      p = q;
    }
  }
  return out.join('');
}

function emitLine(out, prefix, id, strs, strNl) {
  if (strNl[id]) {
    out.push(prefix + strs[id] + '\n');
  } else {
    // Line ending its text with no newline: written with one added,
    // followed by a '%' line.
    out.push(prefix + strs[id] + '\n%\n');
  }
}
