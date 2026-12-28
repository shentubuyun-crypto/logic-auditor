---
name: logic-auditor
description: Audit a local codebase or workflow DSL with Logic Auditor CLI / MCP for structural resilience, pseudo-redundancy, provable improvements, and minimum observation points to locate a single failure.
---

# Logic Auditor Agent Skill

Use this skill when auditing a codebase or workflow architecture for cyclic dependencies, high-risk single points of failure, barrel hubs, entry coupling, pseudo-redundancy, or single-fault observability / minimum health-check probes, or when verifying that a refactor improved structural resilience without regressions.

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

4. **Plan observation points & diagnose a single fault** (v1.10.1, read-only, opt-in; best suited for workflows, services, CI pipelines, and circuits):
   ```bash
   node agent-cli.js observe graph.dsl --top-k 2 --json
   printf 'out <- A, B [or] [target]\n' | node agent-cli.js observe - --pin A --ok out --report --lang acad
   ```
   - Accepts a directory, a DSL file, or `-` for DSL on stdin. Repeat `--pin ID` to include existing non-target probes, and pass `--top-k K` (MCP `topK`) to get the most cost-effective subset of `K` permanent probes. Use `--budget 0` to stop at initial bounds. Use MCP tool `observe_dependencies` with exactly one of `path` or `dsl`, plus optional `pinned` (array of IDs), `topK`, and `budget` (0 to 5000000).
   - Lead with `stepwise` (`max` and `avg` adaptive checks following `match.next`), `current.hidden`, and `budgetPlan` (when `topK` is set), alongside full static placement (`recommended`, `after.groups`). Call a static count minimal only for `exact`; for `bounded`, report `lower`–`upper` and the feasible plan; for `unsupported`, report `reason`. Disclose any scan truncation. No probes are installed.
   - Use `--ok ID` or `--down ID` once per measured node, or pass MCP `readings` such as `[{"id":"out","ok":true}]`. `match.matches` lists compatible scenarios (empty means conflicting readings or assumptions); `match.next` recommends a single next check prioritizing existing probes.

## Interpretation & Honesty Rules

- **Act first on `losslessSurgeries` (`strictLossless: true`)**: These are mathematically certified improvements (no added nodes/edges, non-decreasing worst-case curve `W(k)` and `E[Y]`). Apply the minimal edge cuts / unbarrel / relay removals, then re-run `scan` to confirm cycles and lossless issues drop to 0.
- **Treat `weightedSplitSurgeries` as reliability-certified trade-offs**: Under Vol. XXV weight-preserving scoring, `status === "certified"` certifies reliability non-degradation while adding `dNodes` entry nodes; `curve_only_ey_refuted` means `W_wt(k)` is certified no worse while downstream AND joins lower `E_wt[Y]`; `curve_only_ey_open` means `W_wt(k)` is certified while `E_wt[Y]` exceeds the enumeration budget. Never call them zero-cost lossless improvements.
- **Respect `certStatus === "open"` and `diagnosis.bounded`**: Never fabricate proof claims or turn approximate heuristic upper bounds into strict degradation claims. Always translate the deterministic JSON findings into calm, plain language for the user.
