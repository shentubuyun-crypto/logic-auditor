#!/usr/bin/env node
/* 逻辑审查器 · Agent 插件入口（零依赖 CLI + 标准 stdio MCP Server）
 * 直接复用 engine.js / scanner.js / explainer.js，不重复任何数学计算逻辑。
 * 用法：
 *   node agent-cli.js scan <目录> [--domain code|logic|workflow] [--scope entry|all|dirs] [--dirs a,b] [--mode linear|floor|adversarial] [--corr] [--lang plain|acad] [--max-nodes 80] [--json|--report]
 *   node agent-cli.js dsl  <文件或-> [--domain logic|code|workflow] [--mode linear|floor|adversarial] [--corr] [--lang plain|acad] [--json|--report]
 *   node agent-cli.js diff <改前目录或DSL> <改后目录或DSL> [--domain code|logic|workflow] [--corr] [--json]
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
var PKG_VERSION = '1.9.1';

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
  var ex = X.explainSurgery(c, ev, p, { domain: opts.domain, lang: opts.lang });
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
  var items = view.map(function (p) { return summarizeSurgery(c, ev, p, { domain: domain, lang: lang }); });
  var lossless = items.filter(function (x) { return x.strictLossless; });
  var weighted = items.filter(function (x) { return !x.strictLossless && x.weightedSplit; });
  var others = items.filter(function (x) { return !x.strictLossless && !x.weightedSplit; });
  var cycleExtracts = (sg.cycleExtracts || []).map(function (p) { return summarizeSurgery(c, ev, p, { domain: domain, lang: lang }); });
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
    plainReport: X.buildPlainReport(c, ev, sg, dg, { name: name, domain: domain, mode: mode, scanNote: opts.scanNote || '', lang: lang })
  };
}

function auditCodebase(dirPath, opts) {
  opts = opts || {};
  var scan = collectFiles(dirPath, opts.maxFiles);
  if (!scan.files.length) {
    throw new Error('目录中没有可解析的 JS/TS、Python、Java 或 Rust 源文件：' + scan.absRoot);
  }
  var maxNodes = posInt(opts.maxNodes, 80);
  var built = SC.buildCodeGraph(scan.files, { maxNodes: maxNodes, excludeTests: !opts.includeTests });
  if (opts.scope && opts.scope !== 'entry') {
    SC.applyTargetScope(built.graph, opts.scope, opts.dirs || []);
  }
  var notes = [], isEn = opts.lang === 'acad';
  if (built.stats.truncated) {
    var omitted = built.stats.linked - built.stats.kept;
    var recMax = Math.max(1000, built.stats.linked);
    notes.push(isEn
      ? 'Repository has ' + built.stats.linked + ' linked files; only the top ' + built.stats.kept + ' core files by reference count were analysed (' + omitted + ' omitted, so cycle and target counts reflect this core subgraph only). Pass --max-nodes ' + recMax + ' to analyse all files.'
      : '仓库共有 ' + built.stats.linked + ' 个有内部依赖的文件，本次默认只分析了按引用频次最核心的 ' + built.stats.kept + ' 个（另有 ' + omitted + ' 个低频文件未计入，以上环数与目标数只反映核心子图）；加 --max-nodes ' + recMax + ' 可分析全部文件。');
  }
  if (scan.truncatedFiles) {
    notes.push(isEn
      ? 'Source file collection hit the ' + scan.files.length + '-file limit; some files in the directory were not scanned.'
      : '源码文件采集已达 ' + scan.files.length + ' 个上限，目录内另有文件未参与扫描。');
  }
  var res = runAudit(built.graph, {
    name: opts.name || path.basename(scan.absRoot),
    domain: opts.domain || 'code',
    mode: opts.mode,
    correlated: opts.correlated,
    lang: opts.lang,
    strict: opts.strict,
    scanNote: notes.join(' ')
  });
  res.scanStats = Object.assign({}, built.stats, {
    root: scan.absRoot,
    skippedLarge: scan.skippedLarge,
    truncatedFiles: scan.truncatedFiles,
    dirs: SC.listDirs(built.graph).slice(0, 12)
  });
  return res;
}

function auditDSL(dslText, opts) {
  opts = opts || {};
  var parsed = SC.parseDSL(String(dslText || ''));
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

/* ================= 标准 MCP JSON-RPC 2.0 处理器 ================= */
var MCP_TOOLS = [
  {
    name: 'audit_codebase',
    description: 'Scan a local code directory (JS/TS, Python, Java, Rust) with Logic Auditor v1.9.1 (strict proof contract + Vol. XXV weight-preserving split analysis). Returns deterministic JSON with cycles, top single points of failure, strictly proven lossless surgeries, weight-preserving split certificates, cycle-shrinking symbol extractions, and a plain-text report.',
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
    description: 'Audit a dependency graph in Logic Auditor DSL format (workflows, architecture specs, legal rules, narratives) under the v1.9.1 strict proof contract. Returns deterministic mathematical findings, proven lossless surgeries, pseudo-redundancy, and plain report.',
    inputSchema: {
      type: 'object',
      properties: {
        dsl: { type: 'string', description: 'Logic Auditor DSL text.' },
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
    '  node agent-cli.js --mcp    Start stdio MCP Server (tools: audit_codebase, audit_dsl, compare_audits)'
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
  handleRpc: handleRpc,
  MCP_TOOLS: MCP_TOOLS,
  PKG_VERSION: PKG_VERSION
};
