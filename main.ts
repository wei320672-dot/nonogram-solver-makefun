// Nonogram solver: belief propagation (weighted line DP) -> verified batch decimation
// -> progressive-release DFS with exact line-DP propagation. Global 60 s budget managed.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const T0 = Date.now();
const SOFT_END = T0 + 53000;
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function parse(text) {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0].split(' ').map(Number);
  const clue = (s) => (s.trim() === '0' ? [] : s.trim().split(' ').map(Number));
  return { w, h, rows: lines.slice(1, 1 + h).map(clue), cols: lines.slice(1 + h, 1 + h + w).map(clue) };
}

// ---------- exact line DP (boolean): forced cells of one line ----------
// states: 0 unknown, 1 filled, 2 empty
const MAXN = 72, MAXK = 37;
const prefE = new Int32Array(MAXN + 1), prefF = new Int32Array(MAXN + 1);
const G = new Uint8Array(MAXK * (MAXN + 1)), H = new Uint8Array(MAXK * (MAXN + 1));
const cover = new Int32Array(MAXN + 2);
const lineCells = new Int8Array(MAXN);

// Writes newly forced values into cells; changed[] gets their indices. -1 = contradiction.
function solveLine(cells, n, b, changed) {
  const k = b.length, W = n + 1;
  for (let i = 0; i < n; i++) {
    prefE[i + 1] = prefE[i] + (cells[i] === 2 ? 1 : 0);
    prefF[i + 1] = prefF[i] + (cells[i] === 1 ? 1 : 0);
  }
  for (let i = 0; i <= n; i++) G[i] = prefF[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const bj = b[j - 1], base = j * W, prev = (j - 1) * W;
    G[base] = 0;
    for (let i = 1; i <= n; i++) {
      let ok = G[base + i - 1] === 1 && cells[i - 1] !== 1;
      if (!ok) {
        const s = i - bj;
        if (s >= 0 && prefE[i] - prefE[s] === 0) {
          if (s === 0) ok = j === 1;
          else ok = cells[s - 1] !== 1 && G[prev + s - 1] === 1;
        }
      }
      G[base + i] = ok ? 1 : 0;
    }
  }
  if (G[k * W + n] !== 1) return -1;
  {
    const base = k * W;
    for (let i = 0; i <= n; i++) H[base + i] = prefF[n] - prefF[i] === 0 ? 1 : 0;
  }
  for (let j = k - 1; j >= 0; j--) {
    const bj = b[j], base = j * W, next = (j + 1) * W;
    H[base + n] = 0;
    for (let i = n - 1; i >= 0; i--) {
      let ok = H[base + i + 1] === 1 && cells[i] !== 1;
      if (!ok) {
        const e = i + bj;
        if (e <= n && prefE[e] - prefE[i] === 0) {
          if (e === n) ok = j === k - 1;
          else ok = cells[e] !== 1 && H[next + e + 1] === 1;
        }
      }
      H[base + i] = ok ? 1 : 0;
    }
  }
  cover.fill(0, 0, n + 1);
  for (let j = 0; j < k; j++) {
    const bj = b[j], next = (j + 1) * W;
    for (let s = 0; s + bj <= n; s++) {
      const e = s + bj;
      if (prefE[e] - prefE[s] !== 0) continue;
      const left = s === 0 ? j === 0 : cells[s - 1] !== 1 && G[j * W + s - 1] === 1;
      if (!left) continue;
      const right = e === n ? j === k - 1 : cells[e] !== 1 && H[next + e + 1] === 1;
      if (!right) continue;
      cover[s]++; cover[e]--;
    }
  }
  let run = 0, nc = 0;
  for (let c = 0; c < n; c++) {
    run += cover[c];
    const canFill = run > 0;
    let canEmpty = false;
    for (let j = 0; j <= k; j++) if (G[j * W + c] === 1 && H[j * W + c + 1] === 1) { canEmpty = true; break; }
    const cur = cells[c];
    if (!canFill && !canEmpty) return -1;
    if (!canFill && cur !== 2) { if (cur === 1) return -1; cells[c] = 2; changed[nc++] = c; }
    else if (!canEmpty && cur !== 1) { if (cur === 2) return -1; cells[c] = 1; changed[nc++] = c; }
  }
  return nc;
}

// ---------- propagator over a whole grid ----------
function makePropagator(p) {
  const { w, h, rows, cols } = p;
  const grid = new Int8Array(w * h);
  const nLines = h + w;
  const inQ = new Uint8Array(nLines), queue = new Int32Array(nLines), changed = new Int32Array(Math.max(w, h));
  let qh = 0, qn = 0;
  const push = (l) => { if (!inQ[l]) { inQ[l] = 1; queue[(qh + qn) % nLines] = l; qn++; } };
  function seedAll() { qh = 0; qn = 0; inQ.fill(0); for (let l = 0; l < nLines; l++) push(l); }
  function seed(l1, l2) { qh = 0; qn = 0; inQ.fill(0); push(l1); push(l2); }
  function propagate() {
    while (qn > 0) {
      const l = queue[qh]; qh = (qh + 1) % nLines; qn--; inQ[l] = 0;
      const isRow = l < h, n = isRow ? w : h, b = isRow ? rows[l] : cols[l - h];
      if (isRow) { const off = l * w; for (let i = 0; i < n; i++) lineCells[i] = grid[off + i]; }
      else { const x = l - h; for (let i = 0; i < n; i++) lineCells[i] = grid[i * w + x]; }
      const nc = solveLine(lineCells, n, b, changed);
      if (nc < 0) return false;
      for (let t = 0; t < nc; t++) {
        const i = changed[t];
        if (isRow) { grid[l * w + i] = lineCells[i]; push(h + i); }
        else { grid[i * w + (l - h)] = lineCells[i]; push(i); }
      }
    }
    return true;
  }
  return { grid, seedAll, seed, propagate };
}

// ---------- weighted line DP for belief propagation ----------
const WA = new Float64Array(MAXK * (MAXN + 1)), WB = new Float64Array(MAXK * (MAXN + 1));
const preA = new Float64Array(MAXN + 1);
const _a = new Float64Array(MAXN), _c = new Float64Array(MAXN);
// out[i] = exact P(cell i filled) under the line clue given per-cell prior log-odds; null if weight 0.
function lineMarginals(n, b, priorLLR, out) {
  const k = b.length, W = n + 1;
  for (let i = 0; i < n; i++) {
    let pr = 1 / (1 + Math.exp(-priorLLR[i]));
    pr = pr < 1e-4 ? 1e-4 : pr > 1 - 1e-4 ? 1 - 1e-4 : pr;
    _a[i] = pr; _c[i] = 1 - pr;
  }
  preA[0] = 1;
  for (let i = 0; i < n; i++) preA[i + 1] = preA[i] * _a[i];
  const blockW = (s, e) => (preA[s] > 0 ? preA[e] / preA[s] : 0);
  for (let i = 0; i <= n; i++) WA[i] = i === 0 ? 1 : WA[i - 1] * _c[i - 1];
  for (let j = 1; j <= k; j++) {
    const bj = b[j - 1], base = j * W, prev = (j - 1) * W;
    WA[base] = 0;
    for (let i = 1; i <= n; i++) {
      let v = WA[base + i - 1] * _c[i - 1];
      const s = i - bj;
      if (s >= 0) {
        const bw = blockW(s, i);
        if (bw > 0) {
          if (s === 0) { if (j === 1) v += bw; }
          else v += WA[prev + s - 1] * _c[s - 1] * bw;
        }
      }
      WA[base + i] = v;
    }
  }
  if (!(WA[k * W + n] > 0)) return null;
  {
    const base = k * W;
    WB[base + n] = 1;
    for (let i = n - 1; i >= 0; i--) WB[base + i] = WB[base + i + 1] * _c[i];
  }
  for (let j = k - 1; j >= 0; j--) {
    const bj = b[j], base = j * W, next = (j + 1) * W;
    WB[base + n] = 0;
    for (let i = n - 1; i >= 0; i--) {
      let v = WB[base + i + 1] * _c[i];
      const e = i + bj;
      if (e <= n) {
        const bw = blockW(i, e);
        if (bw > 0) {
          if (e === n) { if (j === k - 1) v += bw; }
          else v += bw * _c[e] * WB[next + e + 1];
        }
      }
      WB[base + i] = v;
    }
  }
  const fillW = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let ew = 0;
    for (let j = 0; j <= k; j++) ew += WA[j * W + i] * WB[j * W + i + 1];
    out[i] = ew * _c[i];
  }
  for (let j = 0; j < k; j++) {
    const bj = b[j], next = (j + 1) * W;
    for (let s = 0; s + bj <= n; s++) {
      const e = s + bj, bw = blockW(s, e);
      if (bw === 0) continue;
      const left = s === 0 ? (j === 0 ? 1 : 0) : WA[j * W + s - 1] * _c[s - 1];
      if (left === 0) continue;
      const right = e === n ? (j === k - 1 ? 1 : 0) : _c[e] * WB[next + e + 1];
      if (right === 0) continue;
      const wgt = left * bw * right;
      for (let i = s; i < e; i++) fillW[i] += wgt;
    }
  }
  for (let i = 0; i < n; i++) {
    const tot = fillW[i] + out[i];
    out[i] = tot > 0 ? fillW[i] / tot : 0.5;
  }
  return out;
}

function runBP(p, sweeps, fixed, reinforce) {
  const { w, h, rows, cols } = p;
  let totFill = 0;
  for (const r of rows) for (const v of r) totFill += v;
  const dens = Math.min(0.9, Math.max(0.1, totFill / (w * h)));
  const priorLLR = Math.log(dens / (1 - dens));
  const U = new Float64Array(w * h), V = new Float64Array(w * h);
  const ext = new Float64Array(w * h);
  const lineLLR = new Float64Array(Math.max(w, h)), marg = new Float64Array(Math.max(w, h));
  const clamp = (v) => (v < -16 ? -16 : v > 16 ? 16 : v);
  const toLLR = (pr) => { const q = pr < 1e-12 ? 1e-12 : pr > 1 - 1e-12 ? 1 - 1e-12 : pr; return Math.log(q / (1 - q)); };
  let gamma = 0.12;
  for (let s = 0; s < sweeps; s++) {
    for (let y = 0; y < h; y++) {
      const off = y * w;
      for (let x = 0; x < w; x++) lineLLR[x] = fixed && fixed[off + x] ? (fixed[off + x] === 1 ? 30 : -30) : U[off + x] + priorLLR + ext[off + x];
      if (!lineMarginals(w, rows[y], lineLLR, marg)) continue;
      for (let x = 0; x < w; x++) { if (fixed && fixed[off + x]) continue; V[off + x] = 0.5 * V[off + x] + 0.5 * clamp(toLLR(marg[x]) - lineLLR[x]); }
    }
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) lineLLR[y] = fixed && fixed[y * w + x] ? (fixed[y * w + x] === 1 ? 30 : -30) : V[y * w + x] + priorLLR + ext[y * w + x];
      if (!lineMarginals(h, cols[x], lineLLR, marg)) continue;
      for (let y = 0; y < h; y++) { if (fixed && fixed[y * w + x]) continue; U[y * w + x] = 0.5 * U[y * w + x] + 0.5 * clamp(toLLR(marg[y]) - lineLLR[y]); }
    }
    if (reinforce && s >= 24 && (s - 24) % 8 === 7) {
      for (let i = 0; i < w * h; i++) {
        if (fixed && fixed[i]) continue;
        ext[i] += gamma * (U[i] + V[i] + priorLLR + ext[i]);
        if (ext[i] > 20) ext[i] = 20; else if (ext[i] < -20) ext[i] = -20;
      }
      gamma *= 1.5;
    }
  }
  const belief = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) belief[i] = fixed && fixed[i] ? (fixed[i] === 1 ? 1 : 0) : 1 / (1 + Math.exp(-(U[i] + V[i] + priorLLR + ext[i])));
  return belief;
}

// ---------- DFS from a partial grid, belief-guided ----------
const ABORT = { abort: true };
function solveFrom(p, P, grid0, belief, deadline, mask) {
  const { w, h } = p;
  const grid = P.grid;
  grid.set(grid0);
  P.seedAll();
  let nodes = 0;
  function dfs() {
    if (!P.propagate()) return false;
    let idx = -1, bestConf = -1;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] !== 0 || (mask && !mask[i])) continue;
      const conf = Math.abs(belief[i] - 0.5);
      if (conf > bestConf) { bestConf = conf; idx = i; }
    }
    if (idx === -1) return true;
    const y = (idx / w) | 0, x = idx % w;
    const saved = grid.slice();
    const first = belief[idx] >= 0.5 ? 1 : 2;
    for (const v of [first, 3 - first]) {
      grid.set(saved);
      grid[idx] = v;
      P.seed(y, h + x);
      if ((++nodes & 1023) === 0 && Date.now() > deadline) throw ABORT;
      if (dfs()) return true;
    }
    grid.set(saved);
    return false;
  }
  solveFrom.cut = false;
  try { if (dfs()) return grid.slice(); } catch (e) { if (e !== ABORT) throw e; solveFrom.cut = true; }
  return null;
}

function pipeline(p, P, deadline, reinforced) {
  const { w, h } = p;
  const n = w * h;
  const grid0 = new Int8Array(n);
  let bel = runBP(p, n > 3000 ? 72 : 40, null, reinforced && n > 3000);
  // BP <-> decimation feedback: fix verified batches, re-run BP with them clamped, repeat
  for (let round = 0; round < 4; round++) {
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(bel[b] - 0.5) - Math.abs(bel[a] - 0.5));
    let fixedBefore = 0;
    for (let i = 0; i < n; i++) if (grid0[i] !== 0) fixedBefore++;
    const batchSize = 150;
    for (let s = 0; s < n; s += batchSize) {
      const cand = order.slice(s, s + batchSize).filter((i) => grid0[i] === 0 && (bel[i] >= 0.9 || bel[i] <= 0.1));
      if (!cand.length) continue;
      const trial = new Int8Array(grid0);
      for (const i of cand) trial[i] = bel[i] >= 0.5 ? 1 : 2;
      P.grid.set(trial); P.seedAll();
      if (P.propagate()) grid0.set(trial);
      else break;
      if (Date.now() > deadline) break;
    }
    let fixedAfter = 0;
    for (let i = 0; i < n; i++) if (grid0[i] !== 0) fixedAfter++;
    if (fixedAfter === fixedBefore || fixedAfter === n || Date.now() > deadline) break;
    bel = runBP(p, 40, grid0, false);
  }
  return solveComponents(p, P, grid0, bel, deadline);
}

// Solve component by component: unknown cells coupled through a shared row or
// column form one component and are an independent subproblem given the fixed
// cells. When a component is unsatisfiable, some fixed cell in its rows/columns
// is wrong — release the least-confident of those and retry. Decomposition keeps
// the re-search local even when many cells end up released.
function solveComponents(p, P, grid0, bel, deadline) {
  const { w, h } = p;
  const n = w * h;
  const grid = new Int8Array(grid0);
  const parent = new Int32Array(n);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  let fails = 0;
  while (Date.now() < deadline) {
    for (let i = 0; i < n; i++) parent[i] = i;
    const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
    for (let y = 0; y < h; y++) { let prev = -1; for (let x = 0; x < w; x++) { const i = y * w + x; if (grid[i] === 0) { if (prev >= 0) uni(prev, i); prev = i; } } }
    for (let x = 0; x < w; x++) { let prev = -1; for (let y = 0; y < h; y++) { const i = y * w + x; if (grid[i] === 0) { if (prev >= 0) uni(prev, i); prev = i; } } }
    const comps = new Map();
    for (let i = 0; i < n; i++) if (grid[i] === 0) { const r = find(i); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(i); }
    if (comps.size === 0) { P.grid.set(grid); P.seedAll(); return P.propagate() ? P.grid : null; }
    const compList = [...comps.values()].sort((a, b) => a.length - b.length);
    let failed = false;
    for (const cells of compList) {
      const mask = new Uint8Array(n);
      for (const i of cells) mask[i] = 1;
      const sliceEnd = Math.min(deadline, Date.now() + Math.max(2000, (deadline - Date.now()) * 0.35));
      const g = solveFrom(p, P, grid, bel, sliceEnd, mask);
      if (g) { grid.set(g); continue; }
      if (Date.now() > deadline) return null;
      // component unsat: release least-confident fixed cells in its rows/columns
      const rowsIn = new Set(), colsIn = new Set();
      for (const i of cells) { rowsIn.add((i / w) | 0); colsIn.add(i % w); }
      const boundary = [];
      for (let i = 0; i < n; i++) if (grid[i] !== 0 && (rowsIn.has((i / w) | 0) || colsIn.has(i % w))) boundary.push(i);
      if (!boundary.length) return null;
      boundary.sort((a, b) => Math.abs(bel[a] - 0.5) - Math.abs(bel[b] - 0.5));
      const K = solveFrom.cut ? 60 : [80, 250, 800, Infinity][Math.min(fails, 3)];
      const drop = boundary.slice(0, K === Infinity ? boundary.length : K);
      for (const i of drop) grid[i] = 0;
      fails++;
      if (fails > 40) return null;
      failed = true;
      break;
    }
    if (!failed) { P.grid.set(grid); P.seedAll(); return P.propagate() ? P.grid : null; }
  }
  return null;
}

function solvePuzzle(p, deadline) {
  const { w, h } = p;
  const n = w * h;
  const P = makePropagator(p);
  if (n <= 3000) return pipeline(p, P, deadline, false);
  const t0 = Date.now();
  const mid = t0 + (deadline - t0) * 0.4;
  return pipeline(p, P, mid, false) || pipeline(p, P, deadline, true);
}

function gridText(p, grid) {
  const out = [];
  for (let y = 0; y < p.h; y++) {
    let row = '';
    for (let x = 0; x < p.w; x++) row += grid[y * p.w + x] === 1 ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ---------- main ----------
const ids = readdirSync(I).filter((d) => /^i\d+$/.test(d)).sort();
const puzzles = ids.map((id) => ({ id, p: parse(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')) }));
for (const { id, p } of puzzles) {
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(p, new Int8Array(p.w * p.h)));
}
const order = [...puzzles].sort((a, b) => a.p.w * a.p.h - b.p.w * b.p.h);
for (let i = 0; i < order.length; i++) {
  const { id, p } = order[i];
  const now = Date.now();
  if (now > SOFT_END) break;
  const remaining = order.length - i;
  const deadline = Math.min(SOFT_END, now + Math.max(4000, ((SOFT_END - now) / remaining) * 2));
  const grid = solvePuzzle(p, deadline);
  if (grid) writeFileSync(join(O, id, 'solution.txt'), gridText(p, grid));
}
