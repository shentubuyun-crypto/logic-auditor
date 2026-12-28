---
name: logic-auditor
description: Run deterministic dependency-graph resilience auditing (cycles, single points of failure, strictly proven lossless cuts, Vol. XXV weight-preserving entry splits, and pseudo-redundancy) on any local codebase or workflow DSL via Logic Auditor CLI / MCP.
---

# Logic Auditor Agent Skill

Use this skill when auditing a codebase or workflow architecture for cyclic dependencies, high-risk single points of failure, barrel hubs, entry coupling, or pseudo-redundancy, or when verifying that a refactor improved structural resilience without regressions.

## How to Run

From the repository root containing `agent-cli.js` (zero external dependencies, requires Node.js 18+):

1. **Audit a local codebase** (JS/TS, Python, Java, Rust):
   ```bash
   node agent-cli.js scan <target-dir> --json
   ```
   - Add `--report` instead of `--json` for a ready-to-share plain-text report.
   - Add `--lang acad` for English academic terminology.
   - Add `--scope dirs --dirs src/core,src/api` to protect specific directories instead of entry files.

2. **Audit a workflow / logic / system DSL file**:
   ```bash
   node agent-cli.js dsl <graph.dsl> --domain workflow --json
   ```

3. **Verify before vs. after a refactor**:
   ```bash
   node agent-cli.js diff <before-dir> <after-dir> --json
   ```

## Interpretation & Honesty Rules

- **Act first on `losslessSurgeries` (`strictLossless: true`)**: These are mathematically certified improvements (no added nodes/edges, non-decreasing worst-case curve `W(k)` and `E[Y]`). Apply the minimal edge cuts / unbarrel / relay removals, then re-run `scan` to confirm cycles and lossless issues drop to 0.
- **Treat `weightedSplitSurgeries` as reliability-certified trade-offs**: Under Vol. XXV weight-preserving scoring, `status === "certified"` certifies reliability non-degradation while adding `dNodes` entry nodes; `curve_only_ey_refuted` means `W_wt(k)` is certified no worse while downstream AND joins lower `E_wt[Y]`; `curve_only_ey_open` means `W_wt(k)` is certified while `E_wt[Y]` exceeds the enumeration budget. Never call them zero-cost lossless improvements.
- **Respect `certStatus === "open"` and `diagnosis.bounded`**: Never fabricate proof claims or turn approximate heuristic upper bounds into strict degradation claims. Always translate the deterministic JSON findings into calm, plain language for the user.
