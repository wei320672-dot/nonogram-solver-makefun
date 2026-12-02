# Nonogram Solver

A fast nonogram (paint-by-numbers) solver in a single dependency-free
TypeScript file (`main.ts`), run directly with Node 22 (`node main.ts`).

## How it works

1. **Exact line DP propagation** — an automaton DP over each row/column clue
   computes forced cells; propagation runs to a fixpoint.
2. **Weighted line-DP belief propagation** — line posteriors are exchanged
   between rows and columns (with a reinforcement stage on large puzzles) to
   obtain a per-cell fill probability.
3. **BP/extraction feedback loop** — high-confidence cells are fixed in
   batches, each batch verified by exact propagation, then BP re-runs on the
   clamped puzzle.
4. **Connected-component solving** — the remaining unknown cells are split
   into row/column-coupled components, each solved by DFS with exact line-DP
   propagation; on conflict, the lowest-confidence fixed cells on the
   component boundary are released and the search escalates.

The program budgets one 60-second wall across all 10 instances of a set,
solving smaller instances first and writing a well-formed fallback grid for
every instance up front.

## Usage

```sh
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

Input: `<input>/<id>/puzzle.txt` for ids `i001`..`i010` (first line
`<width> <height>`, then height row-clue lines, then width column-clue
lines). Output: `<output>/<id>/solution.txt`, rows of `#` and `.`.
