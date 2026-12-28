#!/usr/bin/env node
/* 逻辑审查器 · Agent 插件入口（零依赖 CLI + 标准 stdio MCP Server）
 * 直接复用 engine.js / scanner.js / explainer.js / observe.js，不重复数学计算。
 * 用法：
 *   node agent-cli.js scan <目录> [--domain code|logic|workflow] [--scope entry|all|dirs] [--dirs a,b] [--mode linear|floor|adversarial] [--corr] [--lang plain|acad] [--max-nodes 80] [--json|--report]
 *   node agent-cli.js dsl  <文件或-> [--domain logic|code|workflow] [--mode linear|floor|adversarial] [--corr] [--lang plain|acad] [--json|--report]
 *   node agent-cli.js diff <改前目录或DSL> <改后目录或DSL> [--domain code|logic|workflow] [--corr] [--json]
 *   node agent-cli.js observe <目录或DSL文件或-> [--pin 节点ID]... [--ok 节点ID]... [--down 节点ID]... [--budget 1000000] [--json|--report]
 *   node agent-cli.js --mcp
 */
'use strict';

var fs = require('fs');
var path = require('path');
var E = require('./engine.js');
var SC = require('./scanner.js');
var X = require('./explainer.js');

var MAX_SCAN_FILES = 800;
var MAX_FILE_BYTES = 512 * 1024;
var SKIP_DIR = {
  node_modules: 1, '.git': 1, dist: 1, build: 1, target: 1, out: 1,
  '.next': 1, '.venv': 1, venv: 1, __pycache__: 1, vendor: 1, coverage: 1, '.idea': 1, '.vscode': 1
};
var MCP_VERSION = '2024-11-05';
var PKG_VERSION = '1.11.1';

function posInt(v, fallback) {
  var n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

function collectFiles(rootDir, maxFiles) {
  var cap = posInt(maxFiles, MAX_SCAN_FILES);
  var out = [];
  var skippedLarge = 0;
  var truncatedFiles = false;
  var absRoot = path.resolve(rootDir);
  if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) {
    throw new Error('目录不存在或不是文件夹：' + rootDir);
  }
  function walk(dir, relBase) {
    if (out.length >= cap) { truncatedFiles = true; return; }
    var entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    entries.sort(function (a, b) { return a.name.localeCompare(b.name); });
    for (var i = 0; i < entries.length; i++) {
      if (out.length >= cap) { truncatedFiles = true; return; }
      var ent = entries[i];
      var rel = relBase ? relBase + '/' + ent.name : ent.name;
      var full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (SKIP_DIR[ent.name] || ent.name.charAt(0) === '.') continue;
        walk(full, rel);
      } else if (ent.isFile()) {
        if (!SC.wanted(rel) && !(SC.isManifest && SC.isManifest(rel))) continue;
        try {
          var st = fs.statSync(full);
          if (st.size > MAX_FILE_BYTES) { skippedLarge++; continue; }
          var text = fs.readFileSync(full, 'utf8');
          out.push({ path: rel, text: text });
        } catch (e) { /* 跳过不可读文件 */ }
      }
    }
  }
  walk(absRoot, '');
  return { files: out, absRoot: absRoot, skippedLarge: skippedLarge, truncatedFiles: truncatedFiles };
}

function summarizeSurgery(c, ev, p, opts) {
  var ex = X.explainSurgery(c, ev, p, { domain: opts.domain, lang: opts.lang, sourceFormat: opts.sourceFormat });
  var item = {
    kind: p.kind,
    title: ex.title,
    verdict: ex.verdict,
    strictLossless: !!p.strictLossless,
    certStatus: p.certStatus || '',
    certGap: p.certGap || '',
    proof: p.proof || '',
    reliabilityLossless: !!p.reliabilityLossless,
    costNoWorse: !!p.costNoWorse,
    dNodes: p.dNodes || 0,
    dEdges: p.dEdges || 0,
    dCycles: p.dCycles || 0,
    problem: ex.problem,
    steps: ex.steps,
    impact: ex.impact,
    costNote: ex.costNote
  };
  if (p.node) item.node = p.node;
  if (p.or) { item.or = p.or; item.dominator = p.dominator; }
  if (p.cuts) item.cuts = p.cuts.map(function (ct) { return { from: ct.from, to: ct.to }; });
  if (p.kind === 'cycle' && p.altCuts && p.altCuts.length) {
    item.altCuts = p.altCuts.map(function (q) {
      return {
        cuts: (q.cuts || []).map(function (ct) { return { from: ct.from, to: ct.to }; }),
        strictLossless: !!q.strictLossless,
        cycNodesAfter: q.cycNodesAfter
      };
    });
  }
  if (p.created && p.created.length) item.created = p.created.slice();
  if (p.kind === 'extract') {
    item.symbols = (p.symbols || []).slice();
    item.callers = (p.callers || []).slice();
    item.assumedIndependent = !!p.assumedIndependent;
    item.decoupledTargets = (p.decoupledTargets || []).slice();
    if (p.hostBlastBefore != null) item.hostBlastBefore = p.hostBlastBefore;
    if (p.hostBlastAfter != null) item.hostBlastAfter = p.hostBlastAfter;
    if (p.cycNodesAfter < p.cycNodesBefore) item.cycleSummary = X.extractCycleSummary(p, opts.lang === 'acad');
    if (p.hostSccBefore) { item.hostSccBefore = p.hostSccBefore; item.hostSccAfter = p.hostSccAfter || 0; }
  }
  if (p.weightedSplit) item.weightedSplit = p.weightedSplit;
  if (p.eyExact) item.eyExact = p.eyExact;
  return item;
}

function runAudit(graph, opts) {
  opts = opts || {};
  var domain = opts.domain === 'code' || opts.domain === 'workflow' || opts.domain === 'logic'
    ? opts.domain
    : (graph.domain === 'code' || graph.domain === 'workflow' ? graph.domain : 'logic');
  var mode = opts.mode === 'floor' || opts.mode === 'adversarial' ? opts.mode : 'linear';
  var lang = opts.lang === 'acad' ? 'acad' : 'plain';
  var corr = !!opts.correlated;
  var strict = opts.strict !== false;
  var name = opts.name || '未命名图谱';

  var g = E.normalize(graph);
  g.domain = domain;
  var c = E.compile(g);
  var ev = E.evaluate(c, { correlated: corr });
  var sg = E.surgeries(c, ev, mode, 1, { domain: domain, correlated: corr, strict: strict });
  var dg = E.diagnose(ev, sg);
  var w1 = ev.curve.points[1] || { surv: c.T, w: c.T ? 1 : 0, exact: true, set: [] };
  var w2 = ev.curve.points[2] || null;

  var foldedCyc = [];
  if (domain !== 'code') (sg.list || []).forEach(function (q) { if (q.kind === 'cycle' && q.altCuts && q.altCuts.length) foldedCyc = foldedCyc.concat(q.altCuts); });
  var view = (sg.list || []).concat(sg.offList || []).filter(function (p) {
    return !(domain !== 'code' && p.kind === 'cycle' && foldedCyc.indexOf(p) >= 0);
  });
  var items = view.map(function (p) { return summarizeSurgery(c, ev, p, { domain: domain, lang: lang, sourceFormat: opts.sourceFormat }); });
  var lossless = items.filter(function (x) { return x.strictLossless; });
  var weighted = items.filter(function (x) { return !x.strictLossless && x.weightedSplit; });
  var others = items.filter(function (x) { return !x.strictLossless && !x.weightedSplit; });
  var cycleExtracts = (sg.cycleExtracts || []).map(function (p) { return summarizeSurgery(c, ev, p, { domain: domain, lang: lang, sourceFormat: opts.sourceFormat }); });
  var targetIds = c.targets.map(function (i) { return c.g.nodes[i].id; }).sort();

  var sv = dg.strictView || dg;
  return {
    version: PKG_VERSION,
    name: name,
    domain: domain,
    mode: mode,
    correlated: corr,
    contract: strict ? 'strict' : 'v1.3',
    summary: X.summarizeGraph(c, ev, dg, { domain: domain, lang: lang }),
    metrics: {
      nodes: ev.metrics.nodes,
      edges: ev.metrics.edges,
      targets: c.T,
      targetIds: targetIds,
      sccCount: ev.metrics.sccCount,
      cycNodes: ev.metrics.cycNodes,
      maxBlast: ev.maxBlast,
      w1: { surv: w1.surv, targets: c.T, ratio: w1.w, exact: !!w1.exact, worstSet: (w1.set || []).slice() },
      w2: w2 ? { surv: w2.surv, targets: c.T, ratio: w2.w, exact: !!w2.exact } : null,
      expectedSampled: ev.expected,
      expectedSamples: X.EY_SAMPLES
    },
    diagnosis: {
      dominated: !!sv.dominated,
      bounded: !!sv.bounded,
      unresolved: sv.unresolved || 0,
      inadmissible: sv.inadmissible || 0,
      inadmissibleOpen: sv.inadmissibleOpen || 0,
      candidates: (sv.bounds && sv.bounds.candidates) || sg.evaluated.length,
      conclusion: X.conclusionLines(dg, { shown: view.filter(function (p) { return (sg.list || []).indexOf(p) >= 0; }), surg: sg, domain: domain, lang: lang })
    },
    topRisks: (ev.blast || []).filter(function (b) { return b.attackable && b.targets > 0; }).slice(0, 5).map(function (b) {
      return { id: b.id, label: c.g.nodes[b.i].label, affectedTargets: b.targets, totalTargets: c.T, ratio: c.T ? b.targets / c.T : 0 };
    }),
    falseRedundancy: (sg.falseRedundancy || []).map(function (f) {
      return { or: f.or, dominator: f.dominator, allDominators: (f.allDominators || []).slice() };
    }),
    losslessSurgeries: lossless,
    weightedSplitSurgeries: weighted,
    otherSurgeries: others,
    cycleExtracts: cycleExtracts,
    cycleExtractsCombined: sg.cycleExtractsCombined || null,
    plainReport: X.buildPlainReport(c, ev, sg, dg, { name: name, domain: domain, mode: mode, sourceFormat: opts.sourceFormat, scanNote: opts.scanNote || '', lang: lang })
  };
}

// Both commands use the same graph and target selection. Observation does
// not run the surgery search, and a regular audit never runs observation.
function loadCodebase(dirPath, opts) {
  var scan = collectFiles(dirPath, opts.maxFiles);
  if (!scan.files.length) {
    throw new Error('目录中没有可解析的 JS/TS、Python、Java 或 Rust 源文件：' + scan.absRoot);
  }
  var maxNodes = posInt(opts.maxNodes, 80);
  var built = SC.buildCodeGraph(scan.files, { maxNodes: maxNodes, excludeTests: !opts.includeTests });
  if (opts.scope && opts.scope !== 'entry') {
    SC.applyTargetScope(built.graph, opts.scope, opts.dirs || []);
  }
  return {
    graph: built.graph,
    collected: scan.files.length,
    stats: Object.assign({}, built.stats, {
      root: scan.absRoot,
      skippedLarge: scan.skippedLarge,
      truncatedFiles: scan.truncatedFiles,
      dirs: SC.listDirs(built.graph).slice(0, 12)
    })
  };
}

function auditCodebase(dirPath, opts) {
  opts = opts || {};
  var built = loadCodebase(dirPath, opts);
  var notes = [], isEn = opts.lang === 'acad';
  if (built.stats.truncated) {
    var omitted = built.stats.linked - built.stats.kept;
    var recMax = Math.max(1000, built.stats.linked);
    notes.push(isEn
      ? 'Repository has ' + built.stats.linked + ' linked files; only the top ' + built.stats.kept + ' core files by reference count were analysed (' + omitted + ' omitted, so cycle and target counts reflect this core subgraph only). Pass --max-nodes ' + recMax + ' to analyse all files.'
      : '仓库共有 ' + built.stats.linked + ' 个有内部依赖的文件，本次默认只分析了按引用频次最核心的 ' + built.stats.kept + ' 个（另有 ' + omitted + ' 个低频文件未计入，以上环数与目标数只反映核心子图）；加 --max-nodes ' + recMax + ' 可分析全部文件。');
  }
  if (built.stats.truncatedFiles) {
    notes.push(isEn
      ? 'Source file collection hit the ' + built.collected + '-file limit; some files in the directory were not scanned.'
      : '源码文件采集已达 ' + built.collected + ' 个上限，目录内另有文件未参与扫描。');
  }
  var res = runAudit(built.graph, {
    name: opts.name || path.basename(built.stats.root),
    domain: opts.domain || 'code',
    mode: opts.mode,
    correlated: opts.correlated,
    lang: opts.lang,
    strict: opts.strict,
    scanNote: notes.join(' ')
  });
  res.scanStats = built.stats;
  return res;
}

function auditDSL(dslText, opts) {
  opts = opts || {};
  var raw = String(dslText || '');
  var yamlParsed = SC.looksLikeConfigYAML && SC.looksLikeConfigYAML(raw, opts.name) ? SC.parseConfigYAML(raw, opts.name) : null;
  if (yamlParsed && yamlParsed.graph.nodes.length) {
    var yWarns = opts.lang === 'acad' ? (yamlParsed.stats.warningsEn || []) : (yamlParsed.stats.warnings || []);
    var yOpts = Object.assign({ domain: 'workflow', name: yamlParsed.title, sourceFormat: yamlParsed.kind }, opts);
    if (yWarns.length) yOpts.scanNote = (yOpts.scanNote ? yOpts.scanNote + ' ' : '') + yWarns.join(' ');
    var yRes = runAudit(yamlParsed.graph, yOpts);
    yRes.sourceFormat = yamlParsed.kind;
    if (yWarns.length) yRes.warnings = yWarns.slice();
    yRes.parseErrors = [];
    return yRes;
  }
  var parsed = SC.parseDSL(raw);
  if (!parsed.graph.nodes.length) {
    throw new Error('DSL 中没有解析出有效节点' + (parsed.errors.length ? '：' + parsed.errors.join('；') : ''));
  }
  var res = runAudit(parsed.graph, opts);
  res.parseErrors = parsed.errors || [];
  return res;
}

function auditTarget(targetPath, opts) {
  var abs = path.resolve(targetPath);
  if (!fs.existsSync(abs)) throw new Error('路径不存在：' + targetPath);
  if (fs.statSync(abs).isDirectory()) return auditCodebase(abs, opts);
  var text = fs.readFileSync(abs, 'utf8');
  return auditDSL(text, Object.assign({ name: path.basename(abs) }, opts));
}

function compareAudits(beforePath, afterPath, opts) {
  opts = opts || {};
  var a = auditTarget(beforePath, opts);
  var b = auditTarget(afterPath, opts);
  var dCycles = b.metrics.sccCount - a.metrics.sccCount;
  var dCycNodes = b.metrics.cycNodes - a.metrics.cycNodes;
  var dTargets = b.metrics.targets - a.metrics.targets;
  var targetsChanged = dTargets !== 0 || JSON.stringify(a.metrics.targetIds) !== JSON.stringify(b.metrics.targetIds);
  var dW1 = b.metrics.w1.ratio - a.metrics.w1.ratio;
  var dBlast = b.metrics.maxBlast - a.metrics.maxBlast;
  var dLossless = b.losslessSurgeries.length - a.losslessSurgeries.length;
  var caveats = [];
  if (targetsChanged) caveats.push('target_set_changed: W(1) and maxBlast denominators differ, so ratio deltas are excluded from strict regression/improvement gating');
  if (!a.metrics.w1.exact || !b.metrics.w1.exact) caveats.push('w1_approximate: heuristic upper bounds cannot prove a strict W(1) change unless the corresponding side is exact');
  // 严格诚实判定：目标集不同时不直接按等权比例判优劣；W(1) 仅当术前精确且术后更低才证实退步、仅当术后精确且高于术前才证实提升
  var w1Regressed = !targetsChanged && a.metrics.w1.exact && dW1 < -1e-9;
  var w1Improved = !targetsChanged && b.metrics.w1.exact && dW1 > 1e-9;
  var blastRegressed = !targetsChanged && dBlast > 1e-9;
  var blastImproved = !targetsChanged && dBlast < -1e-9;
  var regressed = dCycles > 0 || dCycNodes > 0 || w1Regressed || blastRegressed || dLossless > 0;
  var improved = !regressed && (dCycles < 0 || dCycNodes < 0 || w1Improved || blastImproved || dLossless < 0);
  var status = regressed ? 'regressed' : improved ? 'improved' : (caveats.length && (Math.abs(dW1) > 1e-9 || Math.abs(dBlast) > 1e-9)) ? 'inconclusive' : 'unchanged';
  return {
    status: status,
    targetsChanged: targetsChanged,
    caveats: caveats,
    before: { name: a.name, summary: a.summary, metrics: a.metrics, losslessCount: a.losslessSurgeries.length },
    after: { name: b.name, summary: b.summary, metrics: b.metrics, losslessCount: b.losslessSurgeries.length },
    delta: {
      sccCount: dCycles,
      cycNodes: dCycNodes,
      targets: dTargets,
      w1Ratio: dW1,
      maxBlast: dBlast,
      losslessCount: dLossless,
      nodes: b.metrics.nodes - a.metrics.nodes,
      edges: b.metrics.edges - a.metrics.edges
    }
  };
}

/* ================= 单点故障观测（显式调用） ================= */
function observationReport(r, lang) {
  var en = lang === 'acad';
  function L(zh, english) { return en ? english : zh; }
  var lines = [L('单点故障定位', 'Single-fault localization') + ' · ' + r.name + (r.sourceFormat ? ' [' + r.sourceFormat + ']' : '')];
  var s = r.scanStats;
  if (s && (s.truncated || s.truncatedFiles || s.skippedLarge)) {
    lines.push(L('仅分析已保留的子图。已保留/关联文件 ', 'Results cover the retained subgraph only. Retained/linked files: ') +
      s.kept + '/' + s.linked + L('，跳过大文件 ', ', large files skipped: ') + s.skippedLarge +
      (s.truncatedFiles ? L('，已达到文件采集上限', ', file collection capped') : ''));
  }
  if (r.warnings && r.warnings.length) {
    r.warnings.forEach(function (w) { lines.push('⚠ ' + w); });
  }
  if (r.status === 'unsupported') {
    lines.push(L('无法给出定位方案。请检查图规模、活动目标及覆盖关系。', 'No plan. Check graph size, active targets and overrides.') + ' (' + r.reason + ')');
    return lines.join('\n');
  }
  function show(id) { return id === null ? L('正常', 'healthy') : JSON.stringify(id); }
  function list(ids) {
    return ids.slice(0, 10).map(show).join(', ') +
      (ids.length > 10 ? L(' …（完整列表见 --json）', ' … (full list in --json)') : '');
  }
  lines.push(L('分别模拟正常和每个活动实体节点失效（含目标），只查看可用性。', 'Compare healthy and each single active real-node failure, including targets, by availability alone.'));
  if (r.stepwise) {
    lines.push(L('出故障时逐步排查：最多 ', 'Stepwise diagnosis: at most ') + r.stepwise.max +
      L(' 次（平均 ', ' checks (avg ') + r.stepwise.avg.toFixed(1) + L(' 次）', ')'));
  }
  if (r.pinned.length) lines.push(L('已有观测点：', 'Pinned: ') + list(r.pinned));
  lines.push(L('当前看不出异常的故障数：', 'Currently hidden failures: ') + r.current.hidden.length +
    (r.current.hidden.length ? ' · ' + list(r.current.hidden) : ''));
  if (r.budgetPlan && r.budgetPlan.status !== 'unsupported') {
    var bp = r.budgetPlan;
    lines.push(L('预算方案（只装 ' + bp.k + ' 个，' + (bp.status === 'exact' ? '精确最优' : '启发式') + '）：',
      'Budget plan (add ' + bp.k + ', ' + bp.status + '): ') +
      (bp.probes.length ? list(bp.probes) : L('无', 'none')) +
      L(' · 最大混淆组 ', ' · largest group ') + bp.before.largest + ' → ' + bp.after.largest +
      L(' · 逐步排查最多 ', ' · stepwise max ') + bp.stepwiseBefore.max + ' → ' + bp.stepwiseAfter.max);
  }
  lines.push((r.status === 'exact'
    ? L('平时一次装齐固定监控，最少增设观测点：', 'Minimum additions: ') + r.upper + L('', ' (upfront static placement)')
    : L('预算内仅证得增设数量范围：', 'Budget reached. Additional point count is bounded by ') + r.lower + '–' + r.upper) +
    (r.recommended.length ? ' · ' + list(r.recommended) : ''));
  lines.push(L('可唯一定位的故障数，当前 → 增设后：', 'Uniquely identifiable failures, current → planned: ') +
    r.current.unique + ' → ' + r.after.unique + ' / ' + r.faults.length);
  if (r.after.groups.length) {
    lines.push(L('用尽可选观测点仍无法区分的组数：', 'Groups indistinguishable even with all available points: ') +
      r.after.groups.length + L('，例如 ', ', e.g. ') + list(r.after.groups[0]));
  }
  if (r.paradox.length) lines.push(L('覆盖冲突：', 'Override conflicts: ') + list(r.paradox));
  if (r.match) {
    if (r.match.suspect && r.match.suspect.length) {
      lines.push(L('疑似（慢/异常）节点（不做硬排除）：', 'Suspect (slow/degraded, soft-focus): ') + list(r.match.suspect));
      if (r.match.prioritized && r.match.prioritized.length) {
        lines.push(L('优先排查（能解释疑似点）：', 'Priority suspects: ') +
          r.match.prioritized.slice(0, 10).map(function (x) {
            return show(x.id) + (x.total > 1 ? '(' + x.explained + '/' + x.total + ')' : '');
          }).join(', '));
      } else if (r.match.matches.length) {
        lines.push(L('提示：当前硬约束下没有单一故障会波及所标疑似节点。若入口/下游只是变慢而非完全正常，请把入口也改用 --suspect（标成 --ok 会直接排除其上游）。',
          'Note: no single compatible fault impacts the marked suspect node(s) under current hard readings. If an entry/downstream node is merely slow, mark it with --suspect instead of --ok (hard --ok rules out its upstream).'));
      }
    }
    lines.push(r.match.matches.length
      ? L('符合当前读数的情形：', 'Consistent scenarios: ') + list(r.match.matches)
      : L('读数与正常及全部单点故障情形都不符。请复核读数、模型和多点失效。', 'No healthy or single-fault case matches. Recheck readings, graph and concurrent failures.'));
    var next = r.match.next;
    if (next) lines.push((next.pinned
      ? L('建议下一问（现有测点）：', 'Next check (existing): ')
      : L('建议下一问（额外测点）：', 'Next check (additional): ')) + show(next.id) +
      (next.focus
        ? L(' · 最高嫌疑层中可用/不可用各剩 ', ' · top-tier up/down: ') + next.focusYes + '/' + next.focusNo +
          L('（全部 ', ' (all ') + next.yes + '/' + next.no + L('）', ')')
        : L(' · 可用/不可用各保留 ', ' · remaining if up/down: ') + next.yes + '/' + next.no));
  }
  return lines.join('\n');
}

function observeDependencies(args) {
  var O = require('./observe.js');
  var fromPath = args.path !== undefined;
  if (fromPath === (args.dsl !== undefined) || (fromPath && (typeof args.path !== 'string' || !args.path.trim()))) {
    throw new Error('observe 需要且仅接受一个 path 或 dsl');
  }
  if (args.budget !== undefined && (!Number.isInteger(args.budget) || args.budget < 0 || args.budget > O.MAX_BUDGET)) {
    throw new Error('budget 必须是 0 到 ' + O.MAX_BUDGET + ' 的整数');
  }
  if (args.topK !== undefined && (!Number.isInteger(args.topK) || args.topK < 0 || args.topK > O.MAX_N)) {
    throw new Error('topK / --top-k 必须是 0 到 ' + O.MAX_N + ' 的整数');
  }
  if (args.maxNodes !== undefined && (!Number.isInteger(args.maxNodes) || args.maxNodes < 1 || args.maxNodes > O.MAX_N)) {
    throw new Error('maxNodes 必须是 1 到 ' + O.MAX_N + ' 的整数');
  }
  if (args.pinned !== undefined && (!Array.isArray(args.pinned) ||
      args.pinned.some(function (id) { return typeof id !== 'string' || !id; }))) {
    throw new Error('pinned 应为节点 ID 数组');
  }
  if (args.suspect !== undefined && (!Array.isArray(args.suspect) ||
      args.suspect.some(function (id) { return typeof id !== 'string' || !id; }))) {
    throw new Error('suspect / --suspect 应为节点 ID 数组');
  }
  var dsl = args.dsl, built, sourceFormat = '', sourceTitle = '', sourceWarnings = [];
  if (fromPath) {
    var stat = fs.statSync(args.path);
    if (stat.isDirectory()) {
      if (args.scope && !['entry', 'all', 'dirs'].includes(args.scope)) throw new Error('scope 应为 entry / all / dirs');
      if (args.scope === 'dirs' && (!Array.isArray(args.dirs) || !args.dirs.length ||
          args.dirs.some(function (d) { return typeof d !== 'string'; }))) throw new Error('scope=dirs 需要目录列表');
      built = loadCodebase(args.path, {maxNodes:args.maxNodes, scope:args.scope, dirs:args.dirs, includeTests:args.includeTests});
      if (args.scope === 'dirs' && !built.graph.nodes.some(function (n) { return n.target; })) {
        throw new Error('指定目录范围没有匹配任何保留节点');
      }
    } else {
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new Error('请输入不超过 512 KiB 的 DSL 或 YAML 文件');
      dsl = fs.readFileSync(args.path, 'utf8');
    }
  }
  if (!built) {
    if (typeof dsl !== 'string' || Buffer.byteLength(dsl) > MAX_FILE_BYTES || dsl.includes('\0')) {
      throw new Error('需要不超过 512 KiB 的 DSL 或 YAML 文本');
    }
    var fname = fromPath ? args.path : '';
    var yp = SC.looksLikeConfigYAML && SC.looksLikeConfigYAML(dsl, fname) ? SC.parseConfigYAML(dsl, fname) : null;
    if (yp && yp.graph.nodes.length) {
      built = { graph: yp.graph };
      sourceFormat = yp.kind;
      sourceTitle = yp.title;
      sourceWarnings = args.lang === 'acad' ? (yp.stats.warningsEn || []) : (yp.stats.warnings || []);
    } else {
      built = SC.parseDSL(dsl);
      if (built.errors.length) throw new Error('DSL L' + built.errors[0].line + ': ' + built.errors[0].msg);
    }
  }
  if (!built.graph.nodes.length) throw new Error('没有可分析的节点');
  var c = built.graph.nodes.length <= O.MAX_N ? E.compile(built.graph) : null;
  var plan = c ? O.analyze(c, { pinned: args.pinned, budget: args.budget }) : { status: 'unsupported', reason: 'size' };
  if (plan.reason === 'pinned') throw new Error('pinned / --pin 请指定图中可观测的非目标节点 ID');
  var out = Object.assign({version: PKG_VERSION, name: sourceTitle || (fromPath ? path.basename(path.resolve(args.path)) : 'DSL')}, plan);
  if (sourceFormat) out.sourceFormat = sourceFormat;
  if (sourceWarnings.length) out.warnings = sourceWarnings.slice();
  if (built.stats) out.scanStats = built.stats;
  if (plan.status !== 'unsupported' && args.topK !== undefined) {
    out.budgetPlan = O.budgetPlan(c, plan, args.topK);
  }
  if (plan.status !== 'unsupported' && (args.readings !== undefined || (args.suspect && args.suspect.length))) {
    var hardReadings = args.readings !== undefined ? args.readings : [];
    var mOpts = args.suspect && args.suspect.length ? { suspect: args.suspect } : undefined;
    out.match = O.match(c, plan, hardReadings, mOpts);
    if (out.match.status !== 'exact') throw new Error('readings / suspect 只能包含可观测节点，每个 id 只出现一次且不可同时既硬判定又疑似，ok 须为布尔值');
  }
  out.plainReport = observationReport(out, args.lang);
  return out;
}

/* ================= 标准 MCP JSON-RPC 2.0 处理器 ================= */
var MCP_TOOLS = [
  {
    name: 'audit_codebase',
    description: 'Scan a local code directory (JS/TS, Python, Java, Rust) with Logic Auditor v' + PKG_VERSION + ' (strict proof contract + Vol. XXV weight-preserving split analysis). Returns deterministic JSON with cycles, top single points of failure, strictly proven lossless surgeries, weight-preserving split certificates, cycle-shrinking symbol extractions, and a plain-text report.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Local directory path to scan.' },
        domain: { type: 'string', enum: ['code', 'logic', 'workflow'], description: 'Surgery catalog domain (default: code).' },
        scope: { type: 'string', enum: ['entry', 'all', 'dirs'], description: 'Target selection scope (default: entry).' },
        dirs: { type: 'array', items: { type: 'string' }, description: 'Directory buckets to protect when scope is dirs.' },
        mode: { type: 'string', enum: ['linear', 'floor', 'adversarial'], description: 'Ranking preference (default: linear).' },
        correlated: { type: 'boolean', description: 'Enable correlated shock-group faults (default: false).' },
        lang: { type: 'string', enum: ['plain', 'acad'], description: 'Output language style (default: plain).' },
        maxNodes: { type: 'integer', description: 'Max core nodes to keep (default: 80).' },
        includeTests: { type: 'boolean', description: 'Include test files (*test*, *spec*, selftest*) in code scan (default: false).' }
      },
      required: ['path']
    }
  },
  {
    name: 'audit_dsl',
    description: 'Audit a dependency graph in Logic Auditor DSL, Docker Compose YAML, or GitHub Actions workflow YAML under the v' + PKG_VERSION + ' strict proof contract. Returns deterministic mathematical findings, proven lossless surgeries, pseudo-redundancy, and plain report.',
    inputSchema: {
      type: 'object',
      properties: {
        dsl: { type: 'string', description: 'Logic Auditor DSL, docker-compose.yml, or GitHub Actions workflow YAML text.' },
        name: { type: 'string', description: 'Optional display title.' },
        domain: { type: 'string', enum: ['logic', 'code', 'workflow'], description: 'Domain (default: inferred from DSL or logic).' },
        mode: { type: 'string', enum: ['linear', 'floor', 'adversarial'], description: 'Ranking preference (default: linear).' },
        correlated: { type: 'boolean', description: 'Enable correlated shock-group faults (default: false).' },
        lang: { type: 'string', enum: ['plain', 'acad'], description: 'Output language style (default: plain).' }
      },
      required: ['dsl']
    }
  },
  {
    name: 'compare_audits',
    description: 'Compare two codebase directories or DSL files (before vs after refactor) to verify whether cycles, W(1) resilience, max blast radius, and lossless surgery count improved without regressions.',
    inputSchema: {
      type: 'object',
      properties: {
        beforePath: { type: 'string', description: 'Path to before directory or DSL file.' },
        afterPath: { type: 'string', description: 'Path to after directory or DSL file.' },
        domain: { type: 'string', enum: ['code', 'logic', 'workflow'], description: 'Domain override.' },
        correlated: { type: 'boolean', description: 'Enable correlated shock-group faults.' },
        includeTests: { type: 'boolean', description: 'Include test files when comparing directories (default: false).' }
      },
      required: ['beforePath', 'afterPath']
    }
  },
  {
    name: 'observe_dependencies',
    description: 'Plan additional availability probes for single-fault localization. Supply either path or dsl. Returns exact or bounded costs and groups indistinguishable even after adding probes. Reads the local graph only.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Local code directory, DSL file, or Docker Compose / GitHub Actions YAML file.' },
        dsl: { type: 'string', description: 'Logic Auditor DSL text, or Docker Compose / GitHub Actions YAML text.' },
        pinned: { type: 'array', items: { type: 'string' }, description: 'IDs of existing non-target observation points.' },
        readings: {
          type: 'array', description: 'Optional confirmed available/unavailable node readings. Each ID can occur once.',
          items: {type:'object', properties:{id:{type:'string'}, ok:{type:'boolean'}}, required:['id','ok']}
        },
        suspect: { type: 'array', items: { type: 'string' }, description: 'Optional slow/degraded/uncertain node IDs (soft-focus only; never hard-eliminates scenarios).' },
        budget: { type: 'integer', minimum: 0, maximum: 5000000, description: 'Search work limit. Zero uses only initial bounds.' },
        topK: { type: 'integer', minimum: 0, maximum: 250, description: 'Optional probe budget K to compute the most cost-effective K permanent probes.' },
        lang: { type: 'string', enum: ['plain', 'acad'] },
        maxNodes: { type: 'integer', minimum: 1, maximum: 250, description: 'Directory core size, default 80.' },
        includeTests: { type: 'boolean' },
        scope: { type: 'string', enum: ['entry', 'all', 'dirs'] },
        dirs: { type: 'array', items: { type: 'string' } }
      },
      oneOf: [{required: ['path']}, {required: ['dsl']}]
    }
  }
];

function handleRpc(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  // JSON-RPC 2.0 §4.1：缺少 id 字段的合法消息是通知（notification），服务端不得返回任何响应
  var hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  var method = msg.method;
  if (typeof method !== 'string') {
    return hasId ? { jsonrpc: '2.0', id: msg.id, error: { code: -32600, message: 'Invalid Request' } } : null;
  }
  if (!hasId) return null;
  var id = msg.id;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0', id: id,
      result: {
        protocolVersion: (msg.params && msg.params.protocolVersion) || MCP_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'logic-auditor', version: PKG_VERSION }
      }
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id: id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id: id, result: { tools: MCP_TOOLS } };
  if (method === 'tools/call') {
    var p = msg.params || {}, tname = p.name, args = p.arguments || {};
    try {
      var data;
      if (tname === 'audit_codebase') data = auditCodebase(args.path, args);
      else if (tname === 'audit_dsl') data = auditDSL(args.dsl, args);
      else if (tname === 'compare_audits') data = compareAudits(args.beforePath, args.afterPath, args);
      else if (tname === 'observe_dependencies') data = observeDependencies(args);
      else {
        return { jsonrpc: '2.0', id: id, result: { isError: true, content: [{ type: 'text', text: 'Unknown tool: ' + tname }] } };
      }
      return {
        jsonrpc: '2.0', id: id,
        result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
      };
    } catch (err) {
      return {
        jsonrpc: '2.0', id: id,
        result: { isError: true, content: [{ type: 'text', text: 'Error: ' + (err && err.message ? err.message : String(err)) }] }
      };
    }
  }
  return { jsonrpc: '2.0', id: id, error: { code: -32601, message: 'Method not found: ' + method } };
}

function startMcpServer() {
  var buf = Buffer.alloc(0);
  var useContentLength = null;
  function send(obj) {
    if (!obj) return;
    var body = JSON.stringify(obj);
    if (useContentLength) {
      var bytes = Buffer.byteLength(body, 'utf8');
      process.stdout.write('Content-Length: ' + bytes + '\r\n\r\n' + body);
    } else {
      process.stdout.write(body + '\n');
    }
  }
  function dispatch(raw) {
    var msg;
    try { msg = JSON.parse(raw); } catch (e) { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
    var res = handleRpc(msg);
    if (res) send(res);
  }
  process.stdin.on('data', function (chunk) {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (!buf.length) return;
      var s = buf.toString('utf8', 0, Math.min(buf.length, 96));
      if (useContentLength === true || /^(Content-Length|Content-Type):/i.test(s.trimStart())) {
        useContentLength = true;
        var sep = buf.indexOf('\r\n\r\n');
        var sepLen = 4;
        if (sep < 0) { sep = buf.indexOf('\n\n'); sepLen = 2; }
        if (sep < 0) return;
        var head = buf.slice(0, sep).toString('utf8');
        var m = /Content-Length:\s*(\d+)/i.exec(head);
        if (!m) { buf = buf.slice(sep + sepLen); continue; }
        var len = parseInt(m[1], 10);
        if (buf.length < sep + sepLen + len) return;
        var payload = buf.slice(sep + sepLen, sep + sepLen + len).toString('utf8');
        buf = buf.slice(sep + sepLen + len);
        dispatch(payload);
      } else {
        var nl = buf.indexOf('\n');
        if (nl < 0) return;
        if (useContentLength === null) useContentLength = false;
        var line = buf.slice(0, nl).toString('utf8').trim();
        buf = buf.slice(nl + 1);
        if (line) dispatch(line);
      }
    }
  });
}

/* ================= CLI 参数解析与入口 ================= */
function parseArgs(argv) {
  var pos = [], flags = {};
  for (var i = 0; i < argv.length; i++) {
    var a = argv[i];
    if (a === '--mcp' || a === '--json' || a === '--report' || a === '--corr' || a === '--include-tests' || a === '--help' || a === '-h') {
      flags[a.replace(/^-+/, '')] = true;
    } else if (/^--(pin|ok|down|suspect)(=|$)/.test(a)) {
      var key = a.split('=')[0];
      var id = a === key ? argv[++i] : a.slice(key.length + 1);
      if (!id || (a === key && id.startsWith('--'))) throw new Error(key + ' 需要一个节点 ID');
      if (key === '--pin') (flags.pins || (flags.pins = [])).push(id);
      else if (key === '--suspect') (flags.suspect || (flags.suspect = [])).push(id);
      else (flags.readings || (flags.readings = [])).push({id:id, ok:key === '--ok'});
    } else if (a.slice(0, 2) === '--' && i + 1 < argv.length) {
      flags[a.slice(2)] = argv[++i];
    } else {
      pos.push(a);
    }
  }
  return { pos: pos, flags: flags };
}

function usage() {
  return [
    'Logic Auditor Agent CLI & MCP Server (v' + PKG_VERSION + ', zero dependencies)',
    '',
    'Usage:',
    '  node agent-cli.js scan <dir> [--domain code|logic|workflow] [--scope entry|all|dirs] [--dirs a,b] [--mode linear|floor|adversarial] [--corr] [--include-tests] [--lang plain|acad] [--max-nodes 80] [--json|--report]',
    '  node agent-cli.js dsl  <file|-> [--domain logic|code|workflow] [--mode linear|floor|adversarial] [--corr] [--lang plain|acad] [--json|--report]',
    '  node agent-cli.js diff <before> <after> [--domain code|logic|workflow] [--corr] [--include-tests] [--json]',
    '  node agent-cli.js observe <dir|file|-> [--pin ID]... [--ok ID]... [--down ID]... [--suspect ID]... [--top-k K] [--budget 1000000] [--scope entry|all|dirs] [--dirs a,b] [--include-tests] [--max-nodes 80] [--lang plain|acad] [--json|--report]',
    '  node agent-cli.js --mcp    Start stdio MCP Server (tools: ' + MCP_TOOLS.map(function (t) { return t.name; }).join(', ') + ')'
  ].join('\n');
}

function main(argv) {
  var parsed = parseArgs(argv || process.argv.slice(2));
  var f = parsed.flags, pos = parsed.pos;
  if (f.mcp) { startMcpServer(); return; }
  if (f.help || f.h || !pos.length) { console.log(usage()); return; }
  var cmd = pos[0];
  var opts = {
    domain: f.domain,
    scope: f.scope,
    dirs: f.dirs ? f.dirs.split(',').map(function (x) { return x.trim(); }).filter(Boolean) : [],
    mode: f.mode,
    correlated: !!f.corr,
    includeTests: !!f['include-tests'],
    lang: f.lang,
    maxNodes: posInt(f['max-nodes'], 80)
  };
  var out;
  if (cmd === 'scan') {
    if (!pos[1]) throw new Error('请指定要扫描的目录路径');
    out = auditCodebase(pos[1], opts);
  } else if (cmd === 'dsl') {
    if (!pos[1]) throw new Error('请指定 DSL 文件路径（或用 - 从标准输入读取）');
    var text = pos[1] === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(pos[1]), 'utf8');
    if (pos[1] !== '-') opts.name = path.basename(pos[1]);
    out = auditDSL(text, opts);
  } else if (cmd === 'observe') {
    if (pos.length !== 2 || !pos[1]) throw new Error('observe 需要一个目录、DSL / YAML 文件或 -');
    if (pos[1] === '-') opts.dsl = fs.readFileSync(0, 'utf8');
    else opts.path = pos[1];
    if (f.budget !== undefined) opts.budget = f.budget.trim() ? Number(f.budget) : NaN;
    if (f['top-k'] !== undefined) opts.topK = f['top-k'].trim() ? Number(f['top-k']) : NaN;
    if (f['max-nodes'] !== undefined) opts.maxNodes = Number(f['max-nodes']);
    opts.pinned = f.pins;
    opts.readings = f.readings;
    opts.suspect = f.suspect;
    out = observeDependencies(opts);
  } else if (cmd === 'diff') {
    if (!pos[1] || !pos[2]) throw new Error('diff 需要提供改前与改后两个路径');
    out = compareAudits(pos[1], pos[2], opts);
    console.log(JSON.stringify(out, null, 2));
    return;
  } else {
    throw new Error('未知子命令：' + cmd + '\n\n' + usage());
  }
  if (f.report && !f.json) console.log(out.plainReport);
  else console.log(JSON.stringify(out, null, 2));
}

if (require.main === module) {
  try { main(); } catch (err) { console.error('Error:', err && err.message ? err.message : String(err)); process.exit(1); }
}

module.exports = {
  auditCodebase: auditCodebase,
  auditDSL: auditDSL,
  compareAudits: compareAudits,
  observeDependencies: observeDependencies,
  handleRpc: handleRpc,
  MCP_TOOLS: MCP_TOOLS,
  PKG_VERSION: PKG_VERSION
};
