/* 逻辑审查器 · 自动翻译官（v1.5）
 * 把引擎算出来的结论翻译成平实、可照做的中文：三步行动清单、一句话总览、可复制的分析报告、偏好快速校准。
 * 全部是纯函数：不碰 DOM、不改入参、不做任何新的数学判定——数字全部取自引擎已经算好的结果（baseEv / p.after / surg / diag）。
 * 浏览器挂 window.LAExplainer，Node（selftest.js）走 module.exports。
 */
(function (root) {
  'use strict';
  var ENGINE = null;
  function engine() {
    if (ENGINE) return ENGINE;
    ENGINE = root.LAEngine || (typeof require === 'function' ? require('./engine.js') : null);
    return ENGINE;
  }

  /* ---------- 小工具 ---------- */
  var CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  function numbered(steps) { return (steps || []).map(function (s, i) { return (i < CIRCLED.length ? CIRCLED.charAt(i) : '(' + (i + 1) + ')') + ' ' + s; }); }
  function isAcad(opts) { return !!opts && opts.lang === 'acad'; }
  function pctText(x) { if (!isFinite(x)) x = 0; return (x * 100).toFixed(1).replace(/\.0$/, '') + '%'; }
  function frac(n, T) { return n + '/' + T + '（' + pctText(T ? n / T : 0) + '）'; }
  function fracE(n, T) { return n + '/' + T + ' (' + pctText(T ? n / T : 0) + ')'; }
  // 取真实展示名：先查术后图（新建节点只在那里），再查术前图，都没有就原样返回 id
  function labelIn(c, id) { if (!c || !c.idx) return null; var i = c.idx[id]; return i == null ? null : c.g.nodes[i].label; }
  function namer(c, after) { return function (id) { var l = labelIn(after, id); if (l == null) l = labelIn(c, id); return l == null ? String(id) : l; }; }
  function q(s) { return '「' + s + '」'; }
  function qe(s) { return '"' + s + '"'; }
  // 列名单：最多列 max 个，超出写「等 N 个」
  function listNames(names, max, acad) {
    max = max || 4;
    var head = names.slice(0, max).map(acad ? qe : q).join(acad ? ', ' : '、');
    if (names.length > max) head += acad ? ' and ' + (names.length - max) + ' more' : ' 等 ' + names.length + ' 个';
    return head;
  }
  function targetNames(c) { return c.targets.map(function (i) { return c.g.nodes[i].label; }); }
  // 某个节点单独失效时受影响的目标（真实展示名）。直接用引擎的传播结果，不另写一套传播规则。
  function lostBy(c, ids) {
    var E = engine();
    if (!E || !c || !c.N) return [];
    var sim = E.simulate(c, [].concat(ids));
    return sim.lostTargets.map(function (id) { var l = labelIn(c, id); return l == null ? id : l; });
  }
  function w1Of(ev) { var T = ev.curve.T, p1 = ev.curve.points[1]; return { surv: p1 ? p1.surv : T, T: T, set: p1 ? p1.set : [] }; }
  function blastCount(ev) { return Math.round((ev.maxBlast || 0) * ev.curve.T); }
  function topRisk(ev) { // 单独失效时影响目标最多的节点（引擎的排行已按影响从大到小排好）
    var b = ev.blast || [];
    for (var i = 0; i < b.length; i++) if (b[i].attackable && b[i].targets > 0) return b[i];
    return null;
  }
  function domainOf(c, opts) { var d = opts && opts.domain ? opts.domain : (c && c.g && c.g.domain) || 'logic'; return d === 'code' || d === 'workflow' ? d : 'logic'; }

  var MODE_TEXT = {
    linear: { title: '重整体效率', acad: 'Expected Survival E[Y]', explain: '你更看重多数情况下的整体表现，可以接受偶尔出现的个别损失。', sort: '按“平均能保住多少目标”排序' },
    floor: { title: '重保底稳定', acad: 'Concave Min-Margin V_T(W)', explain: '你更看重无论出现几处问题，结果都不低于一条稳定的底线。', sort: '按“各种失效数量下最吃紧的一档”排序' },
    adversarial: { title: '重防最坏情况', acad: 'Adversarial Worst-Case W(k)', explain: '你更看重先防住最关键的薄弱环节，即使出问题的正是它也能承受。', sort: '按“至多 k 个最关键的节点失效时，最少还能保住多少”排序' }
  };
  var EY_SAMPLES = 1500; // 引擎 expectedSurvival 的默认抽样轮数（固定种子）
  var DOMAIN_TEXT = { code: '代码工程', logic: '证明 · 法律 · 设定', workflow: '协作 · 工作流' };
  var DOMAIN_TEXT_EN = { code: 'Code / software modules', logic: 'Proofs · law · world-building', workflow: 'Collaboration · workflow' };

  /* ---------- 方案标题（界面手术单与报告共用） ---------- */
  function surgeryTitle(p, opts) {
    var acad = isAcad(opts), wf = opts && opts.domain === 'workflow', isLogic = opts && opts.domain === 'logic';
    function t(a, b) { return acad ? b : a; }
    if (wf && p.kind === 'cycle') return t('解除返工循环：改为前置约定或自动校验', 'Break the Rework Loop (Minimum Feedback Edge Cut)');
    if (isLogic && p.kind === 'cycle') return t('打破循环论证：给其中一条理由另找独立证据', 'Break Circular Reasoning: Find Independent Evidence for One Side');
    if (wf && p.kind === 'backup') return t('为关键单点准备 Plan B 备用方案', 'Backup / Automated Stand-In for a Single Point (OR Junction)');
    if (p.kind === 'unhub') return t('取消中间转发：让上下游直接对接', 'Remove the Relay Hub: Direct / Self-Serve Hand-Offs');
    if (p.kind === 'cycle') return t('解除循环依赖（切断最少的依赖）', 'Minimum Feedback Edge Cut');
    if (p.kind === 'split') return t('按分组拆分入口', 'Entry Decoupling by Group');
    if (p.kind === 'backup') return t('为关键节点增加 Plan B 备用路径', 'Independent Bypass (OR Junction)');
    if (p.kind === 'unbarrel') return t('拆分过度集中节点', 'Unbarrel: Bypass the Barrel / Aggregation Hub');
    if (p.kind === 'lazy_split') return t('入口改为按需加载', 'Lazy Split: On-Demand Entry Channels');
    if (p.kind === 'extract') {
      var hostNm = p.nodeLabel || p.node || '', symsTxt = (p.symbols || []).join(acad ? ', ' : ' / ');
      return t('把 ' + hostNm + ' 的 ' + symsTxt + ' 单独拆出', 'Extract ' + symsTxt + ' from ' + hostNm);
    }
    return t('修复伪冗余（共用同一前提）', 'Shared-Dominator Pseudo-Redundancy Fix');
  }
  // v1.6：保权入口拆分（研究笔记第 XXV 册）三种获证状态的定性文案
  var WS_VERDICT = {
    certified: ['保权可靠性获证（需新增结构）', 'Weight-preserving reliability certified (adds structure)'],
    curve_only_ey_refuted: ['权衡方案（保权底线不降，但均值下降）', 'Trade-off (W_wt(k) no worse, E_wt[Y] drops)'],
    curve_only_ey_open: ['权衡方案（保权底线获证，均值待核验）', 'Trade-off (W_wt(k) certified, E_wt[Y] open)']
  };
  var WS_GAP = {
    override: ['图中含有“新规则取代旧规则”的覆盖关系（~>）', 'the graph contains non-monotone overrides (~>)'],
    group: ['开启同组冲击后，拆分改变了同组冲击的波及范围（有节点换了故障分组，或形成了拆分前没有的冲击组）', 'under correlated group shocks the split changes which nodes a common-cause shock can hit (a node changed its fault group, or a shock group that did not exist before the split was formed)'],
    risk: ['有节点的失效风险高于拆分之前', 'some node carries a higher failure risk than before the split'],
    topology: ['拆分后的依赖结构超出了定理的适用范围', 'the rewiring falls outside the premises of the theorem']
  };
  // 分组缺口的具体成因（引擎 ws.curveGapDetail）：分组重派与新增冲击组是两回事，必须分开陈述。
  // 'new-shock' 时所有入口的分组标签都没变——真正的原因是原先不足两个成员、不构成冲击组的分组，拆分后有了多个成员。缺少该字段时退回上面覆盖两者的说法。
  var WS_GAP_GROUP = {
    'sub-regroup': ['开启同组冲击后，子入口的故障分组与原入口不一致', 'under correlated group shocks a sub-entry no longer shares the original entry’s fault group'],
    'node-regroup': ['开启同组冲击后，有保留节点的故障分组与拆分前不一致', 'under correlated group shocks a retained node’s fault group differs from before the split'],
    'new-shock': ['开启同组冲击后，拆分形成了拆分前不存在的同组冲击（该分组原先可被冲击的成员不足两个、不构成冲击组，拆分后同组的多个子入口会被同一次冲击同时击倒）', 'under correlated group shocks the split creates a common-cause shock group that did not exist before (the group had fewer than two attackable members, hence no shock; the sub-entries now sharing it can be knocked out by a single shock)']
  };
  // 保权对照结论（一句话，数字全部取自引擎的 p.weightedSplit）：单点最坏保权保留率 + 最坏底线是否获证 + 保权均值的分层结论。
  // 均值如实区分四种情况：终端入口由线性性获证 / 逐情形精确计算获证 / 精确计算证实下降 / 尚未核验。
  function weightedNote(ws, acad) {
    if (!ws || !ws.w1Before || !ws.w1After) return '';
    var m = ws.m, b = pctText(ws.w1Before.value), a = pctText(ws.w1After.value), same = ws.w1After.num * ws.w1Before.den === ws.w1Before.num * ws.w1After.den;
    var ex = ws.eyExact && isFinite(ws.eyExact.before) && isFinite(ws.eyExact.after), eb = ex ? pctText(ws.eyExact.before) : '', ea = ex ? pctText(ws.eyExact.after) : '';
    var tiny = ex && eb === ea && ws.eyExact.cmp !== 0, gap = (ws.curveGap === 'group' && WS_GAP_GROUP[ws.curveGapDetail]) || WS_GAP[ws.curveGap] || WS_GAP.topology, t;
    // 均值下降的归因只认引擎核出的真实结构：折叠定理成立（下降只可能来自下游合取）且术后确有节点必须同时等待 ≥ 2 个子入口（ws.downstreamJoin）。
    // 折叠定理不适用（覆盖关系 / 分组重派 / 风险升高 / 结构越界）时，下降可能另有原因——只陈述精确核验到的下降与上面已写明的前提缺口，不做归因。
    var join = ws.curveProven && ws.downstreamJoin === true;
    if (acad) {
      t = 'Weight-preserving view (each of the ' + m + ' sub-entries carries weight 1/' + m + ', total weight unchanged, no denominator drift): W_wt(1) ' + (same ? 'stays at ' + b : 'goes from ' + b + ' to ' + a);
      t += ws.curveProven ? '; by the folding theorem (Research Notes XXV) W_wt(k) cannot decrease for any budget k' : '; the folding theorem does not apply (' + gap[1] + '), so the W_wt(k) floor is not certified';
      if (ws.eyStatus === 'proven' && ws.eyProof === 'terminal-linearity') t += '; the entry has no downstream consumer, so E_wt[Y] is non-decreasing by linearity of expectation' + (ex ? ' (exact: ' + eb + ' → ' + ea + ')' : '');
      else if (ws.eyStatus === 'proven') t += '; E_wt[Y] by exact rational enumeration: ' + eb + ' → ' + ea + (ws.eyExact.cmp > 0 ? (tiny ? ' (strictly higher by a margin below display precision)' : ' (higher)') : ' (exactly equal)');
      else if (ws.eyStatus === 'refuted') t += (join ? '; but downstream nodes now wait on several sub-entries at once, and ' : ws.curveProven ? '; but ' : '; ') + 'E_wt[Y] by exact rational enumeration drops: ' + eb + ' → ' + ea + (tiny ? ' (a real loss below display precision)' : '');
      else t += '; E_wt[Y] is not yet verified' + (ws.terminal ? '' : ' (the entry has downstream consumers, so linearity does not apply, and the graph exceeds the exact enumeration budget)');
      return t;
    }
    t = '按保权口径（把原入口的权重均分给 ' + m + ' 个子入口，总权重不变，避免目标数变动造成的分母差异）：单点失效时的最坏保权保留率' + (same ? '保持 ' + b + ' 不变' : '由 ' + b + ' 变为 ' + a);
    t += ws.curveProven ? '，经折叠定理（研究笔记第 XXV 册）证明，任意数量的节点失效时最坏底线都不会下降' : '；因' + gap[0] + '，折叠定理不适用，最坏底线未获证明';
    if (ws.eyStatus === 'proven' && ws.eyProof === 'terminal-linearity') t += '；原入口没有下游，由期望的线性性可证保权平均保留率不会下降' + (ex ? '（精确值 ' + eb + ' → ' + ea + '）' : '');
    else if (ws.eyStatus === 'proven') t += '；保权平均保留率经逐情形精确计算由 ' + eb + ' 变为 ' + ea + (ws.eyExact.cmp > 0 ? (tiny ? '（确有上升，幅度小于显示精度）' : '，有所上升') : '，恰好相等');
    else if (ws.eyStatus === 'refuted') t += (join ? '；但下游节点现在要同时等待多个子入口，' : ws.curveProven ? '；但' : '；') + '保权平均保留率经逐情形精确计算由 ' + eb + ' 降至 ' + ea + (tiny ? '（降幅小于显示精度，但确实存在）' : '');
    else t += '；保权平均保留率尚待核验' + (ws.terminal ? '' : '（原入口有下游，不能直接套用线性性；图较大，暂时无法逐情形精确计算）');
    return t;
  }

  // 方案定性：只读取引擎已核发的标记，不做新判断。
  // 严格区分：无损优化 / 尚未获证（certStatus = 'open'，既未证明无损也未证实退步）/
  // 不适用（缺少仅转发依据）/ 可靠性获证但需新增结构 / 仅改善平均表现 / 权衡方案。
  function verdictOf(p, opts) {
    var acad = isAcad(opts);
    if (p.strictLossless) {
      if (p.kind === 'cycle' && (!opts || opts.domain !== 'code')) {
        return acad ? 'Structurally lossless — confirm this dependency can be removed' : '结构上无损，请先确认这条依赖能去掉';
      }
      return acad ? 'Lossless improvement' : '无损优化';
    }
    // v1.6（研究笔记 XXV）：拆分类方案有保权结论时按保权状态定性；'unproven'（折叠定理不适用）沿用下面的旧规则
    var ws = p.weightedSplit && WS_VERDICT[p.weightedSplit.status];
    if (ws) return acad ? ws[1] : ws[0];
    if (p.kind === 'extract') return acad ? 'Trade-off (adds 1 file)' : '权衡方案（需新增文件）';
    if (p.certStatus === 'open') return acad ? 'Unresolved (not yet proven)' : '尚未获证（待核验）';
    if (p.certStatus === 'inadmissible') return acad ? 'Inadmissible (no relay evidence)' : '不适用（缺少仅转发依据）';
    if (p.reliabilityLossless && !p.costNoWorse) return acad ? 'Trade-off (adds structure)' : '权衡方案（需新增结构）';
    if (p.meanOnly && !p.rootFix) return acad ? 'Improves the average only' : '仅改善平均表现';
    return acad ? 'Trade-off' : '权衡方案';
  }

  // backup 手术术后图上 Plan A / Plan B 两个节点的真实故障分组（只读引擎产物，不改引擎）。
  // same = 两者落在同一个非空分组：打开相关冲击时，引擎会让它们被同一次分组冲击同时击倒。
  function backupGroups(p) {
    var made = (p && p.created) || [], ac = p && p.after && p.after.c, nodes = ac ? ac.g.nodes : (p && p.graph ? p.graph.nodes : []), ga = '', gb = '';
    nodes.forEach(function (n) { if (n.id === made[0]) ga = n.group || ''; if (n.id === made[1]) gb = n.group || ''; });
    return { a: ga, b: gb, same: !!ga && ga === gb };
  }
  // v1.3 兼容口径的诊断理由（diag.reasons）逐条对照严格口径：兼容命中 ≠ 严格获证。
  // 每条理由给出 state：proven（有候选已获严格证明）/ legacy（仅旧口径命中、尚未获证）/ refuted（旧口径命中的候选全部被严格核验否定）/
  // tradeoff（循环依赖没有无损切口）/ note（伪冗余，从不属于无损优化）。界面只有 proven 才能宣称「已获证明的无损优化」。
  function legacyView(diag, surg) {
    var cands = surg ? (surg.evaluated || (surg.list || []).concat(surg.offList || [])) : [], COUP = { split: 1, lazy_split: 1, unbarrel: 1 };
    var stateOf = function (p) { return p.strictLossless ? 'proven' : ((p.eyExact && p.eyExact.cmp < 0) || p.certStatus === 'refuted') ? 'refuted' : 'legacy'; };
    var items = ((diag && diag.reasons) || []).map(function (r) {
      var it = { type: r.type, n: r.n, proven: 0, refuted: 0, unproven: 0, exactRefuted: 0, state: 'note' };
      if (r.type === 'redundancy') return it;
      var pool = cands.filter(function (p) { return r.type === 'cycle' ? p.kind === 'cycle' && (p.lossless || p.strictLossless) : p.lossless && COUP[p.kind]; });
      pool.forEach(function (p) { var s = stateOf(p); if (s === 'proven') it.proven++; else if (s === 'refuted') { it.refuted++; if (p.eyExact && p.eyExact.cmp < 0) it.exactRefuted++; } else it.unproven++; });
      if (r.type === 'cycle' && !r.lossless && !it.proven) it.state = 'tradeoff';
      else it.state = it.proven ? 'proven' : (pool.length && !it.unproven) ? 'refuted' : 'legacy';
      return it;
    });
    var proven = items.some(function (x) { return x.state === 'proven'; });
    return { items: items, proven: proven, legacyOnly: !!(diag && diag.dominated) && !proven };
  }

  /* ---------- 1. 三步行动清单 ---------- */
  // 改动效果：数字全部取自引擎的重算结果。三条披露规则：
  //   · 目标数变了（拆分类方案）→ 前后两个分数都写出来，并说明两边的分母不是同一批目标，绝不把旧分数写成「保持不变」；
  //   · 最坏情况的档位若只是近似上界（!exact）→ 注明「近似值」；
  //   · 平均保留率：引擎给了逐情形精确值（p.eyExact）就用精确值并注明，否则注明是固定种子抽样的估算值。
  // v1.9.1：代码符号搬家的缩环描述——说清是「消掉一个 N 文件的循环」还是「把 N 文件的循环缩到 M 个」，比单纯「37 → 34」直观
  function extractCycleSummary(p, acad) {
    if (!p || p.kind !== 'extract' || !(p.cycNodesAfter < p.cycNodesBefore)) return '';
    var sb = p.hostSccBefore || 0, sa = p.hostSccAfter || 0, sc = p.hostSccCountAfter || 0;
    if (sb > 0 && sa === 0) return acad ? 'eliminates a ' + sb + '-file cycle' : '消掉一个 ' + sb + ' 个文件的循环';
    if (sb > 0 && sa > 0 && sa < sb) {
      if (sc <= 1) return acad ? 'shrinks a ' + sb + '-file cycle to ' + sa : '把 ' + sb + ' 个文件的循环缩到 ' + sa + ' 个';
      return acad ? 'splits and shrinks a ' + sb + '-file cycle to ' + sa + ' cyclic files' : '把 ' + sb + ' 个文件的循环拆缩为 ' + sa + ' 个环内文件';
    }
    return acad ? 'cyclic files ' + p.cycNodesBefore + ' → ' + p.cycNodesAfter : '循环中的文件 ' + p.cycNodesBefore + ' → ' + p.cycNodesAfter;
  }
  function impactOf(c, baseEv, p, acad, dom) {
    var a = p.after, b1 = w1Of(baseEv), a1 = w1Of(a), bb = blastCount(baseEv), ab = blastCount(a), parts = [];
    var bw = b1.T ? b1.surv / b1.T : 0, aw = a1.T ? a1.surv / a1.T : 0, bx = baseEv.maxBlast || 0, ax = a.maxBlast || 0, tChanged = a1.T !== b1.T;
    var F = acad ? fracE : frac, EPS = 1e-9;
    var bp1 = baseEv.curve.points[1], ap1 = a.curve.points[1], approx1 = (bp1 && !bp1.exact) || (ap1 && !ap1.exact);
    if (tChanged) {
      // 目标集变了：两个分数都写，方向按比例说
      parts.push(acad
        ? 'W(1) goes from ' + F(b1.surv, b1.T) + ' to ' + F(a1.surv, a1.T) + (aw > bw + EPS ? ' (ratio up)' : aw < bw - EPS ? ' (ratio down)' : ' (same ratio)')
        : '单点失效时最低保留目标由 ' + F(b1.surv, b1.T) + '变为 ' + F(a1.surv, a1.T) + (aw > bw + EPS ? '，比例上升' : aw < bw - EPS ? '，比例下降' : '，比例相同'));
      parts.push(acad
        ? 'max 1-fault blast radius goes from ' + bb + '/' + b1.T + ' to ' + ab + '/' + a1.T + (ax < bx - EPS ? ' (ratio down)' : ax > bx + EPS ? ' (ratio up)' : ' (same ratio)')
        : '最大单点影响由 ' + bb + '/' + b1.T + ' 变为 ' + ab + '/' + a1.T + (ax < bx - EPS ? '（比例下降）' : ax > bx + EPS ? '（比例上升）' : '（比例相同）'));
      parts.push(acad
        ? 'the target set changes: |T| ' + b1.T + ' → ' + a1.T + ' (the original target is split into independent sub-targets, so the two denominators are not the same set)'
        : '注意目标集发生了变化：目标数由 ' + b1.T + ' 个变为 ' + a1.T + ' 个（原目标被拆成独立子目标），前后两个分数的分母不是同一批目标');
      // v1.6：紧接着给出保权对照结论（权重均分给子入口，分母不变）
      if (p.weightedSplit) parts.push(weightedNote(p.weightedSplit, acad));
    } else if (acad) {
      parts.push(aw > bw + EPS ? 'W(1) rises from ' + F(b1.surv, b1.T) + ' to ' + F(a1.surv, a1.T) : aw < bw - EPS ? 'W(1) falls from ' + F(b1.surv, b1.T) + ' to ' + F(a1.surv, a1.T) : 'W(1) stays at ' + F(b1.surv, b1.T));
      parts.push(ax < bx - EPS ? 'max 1-fault blast radius drops from ' + bb + '/' + b1.T + ' to ' + ab + '/' + a1.T : ax > bx + EPS ? 'max 1-fault blast radius grows from ' + bb + '/' + b1.T + ' to ' + ab + '/' + a1.T : 'max 1-fault blast radius stays at ' + bb + '/' + b1.T);
    } else {
      parts.push(aw > bw + EPS ? '单点失效时最低保留目标由 ' + F(b1.surv, b1.T) + '提升至 ' + F(a1.surv, a1.T) : aw < bw - EPS ? '单点失效时最低保留目标由 ' + F(b1.surv, b1.T) + '下降至 ' + F(a1.surv, a1.T) : '单点失效时最低保留目标保持 ' + F(b1.surv, b1.T) + '不变');
      parts.push(ax < bx - EPS ? '最大单点影响由 ' + bb + '/' + b1.T + ' 降至 ' + ab + '/' + a1.T : ax > bx + EPS ? '最大单点影响由 ' + bb + '/' + b1.T + ' 升至 ' + ab + '/' + a1.T : '最大单点影响保持 ' + bb + '/' + b1.T + ' 不变');
    }
    if (approx1) parts.push(acad ? 'the W(1) figures are heuristic upper bounds, not exact values' : '以上最低保留数为近似值（图较大，未能逐一枚举，真实值不会更高）');
    var cb = baseEv.metrics.sccCount, ca = a.metrics.sccCount, nb = baseEv.metrics.cycNodes, na = a.metrics.cycNodes;
    if (cb !== ca || nb !== na) {
      var ceSum = p.kind === 'extract' ? extractCycleSummary(p, acad) : '';
      parts.push(acad
        ? (ceSum ? ceSum + '; ' : '') + 'feedback cycles ' + cb + ' → ' + ca + ' (cyclic nodes ' + nb + ' → ' + na + ')'
        : (ceSum ? ceSum + '，' : '') + '循环依赖由 ' + cb + ' 处变为 ' + ca + ' 处（处于循环中的节点由 ' + nb + ' 个变为 ' + na + ' 个）');
    }
    if (p.kind === 'extract' && p.hostBlastAfter != null && p.hostBlastBefore != null && p.hostBlastAfter < p.hostBlastBefore) {
      var decT = (p.decoupledTargets || []).map(function (id) { return labelIn(c, id) || id; });
      var hostLbl = labelIn(c, p.node) || p.node;
      parts.push(acad
        ? 'host ' + qe(hostLbl) + ' blast radius drops from ' + p.hostBlastBefore + '/' + b1.T + ' to ' + p.hostBlastAfter + '/' + b1.T + (decT.length ? ' (' + listNames(decT, 4, true) + ' no longer depend on ' + qe(hostLbl) + ')' : '')
        : '宿主' + q(hostLbl) + '的单点影响范围由 ' + p.hostBlastBefore + '/' + b1.T + ' 降至 ' + p.hostBlastAfter + '/' + b1.T + (decT.length ? '（' + listNames(decT, 4, false) + '不再依赖' + q(hostLbl) + '）' : ''));
    }
    if (p.kind === 'extract' && p.assumedIndependent) {
      parts.push(acad ? 'assumes the extracted symbol(s) do not depend back on the rest of the host file' : '以上效果以被拆出的符号自身不依赖宿主其余模块为前提');
    }
    // 最坏情况没有变化（或目标集变了、或只改善平均）时，把平均表现也如实写出来，并注明它是精确值还是抽样估算
    if (tChanged || Math.abs(aw - bw) <= EPS || (p.meanOnly && !p.rootFix)) {
      var ex = p.eyExact && isFinite(p.eyExact.before) && isFinite(p.eyExact.after);
      // v1.6：有保权结论时，注明这一句是等权口径（每个目标各算一份、分母随目标数变动），免得与上面的保权均值混淆
      var eqA = p.weightedSplit ? 'equal-weight ' : '', eqP = p.weightedSplit ? '等权口径（每个目标各算一份）下，' : '';
      if (ex) parts.push(acad ? eqA + 'E[Y] (exact enumeration) ' + pctText(p.eyExact.before) + ' → ' + pctText(p.eyExact.after) : eqP + '随机故障下的平均保留率（逐情形精确计算）由 ' + pctText(p.eyExact.before) + ' 变为 ' + pctText(p.eyExact.after));
      else parts.push(acad ? eqA + 'E[Y] (sampled estimate, ' + EY_SAMPLES + ' seeded runs) ≈ ' + pctText(baseEv.expected) + ' → ≈ ' + pctText(a.expected) : eqP + '随机故障下的平均保留率（' + EY_SAMPLES + ' 轮固定种子抽样的估算值）由约 ' + pctText(baseEv.expected) + ' 变为约 ' + pctText(a.expected));
    }
    var dn = p.dNodes || 0, de = p.dEdges || 0, less = [];
    if (dn < 0) less.push(acad ? -dn + ' node(s)' : -dn + ' 个节点');
    if (de < 0) less.push(acad ? -de + ' edge(s)' : -de + ' 条依赖');
    if (less.length) parts.push(acad ? 'removes ' + less.join(' and ') : '同时减少 ' + less.join('、'));
    // 严格区分：已证实退步（术前精确档位严格高于术后上界，或精确有理数 E[Y] 下降）/ 仅近似上界偏低 / 尚未获证（open）
    var bp = baseEv.curve.points, ap = a.curve.points, km = Math.min(bp.length, ap.length) - 1;
    var exactCurveWorse = p.certStatus === 'refuted' && p.certGap === 'curve';
    for (var ki = 1; ki <= km && !exactCurveWorse; ki++) {
      if (bp[ki] && ap[ki] && bp[ki].exact && ap[ki].w < bp[ki].w - EPS) exactCurveWorse = true;
    }
    var exactEyWorse = !!(p.eyExact && p.eyExact.cmp < 0) || (p.certStatus === 'refuted' && p.certGap === 'expected');
    var approxCurveWorse = !exactCurveWorse && !!(p.cmp && p.cmp.worse);
    var wsS = p.weightedSplit ? p.weightedSplit.status : '', wsN = p.weightedSplit ? p.weightedSplit.addedNodes : 0;
    if (p.strictLossless) {
      if (p.kind === 'cycle' && dom && dom !== 'code') {
        parts.push(acad ? 'structurally lossless (independent of personal preference), provided you first confirm this dependency can actually be removed' : '结构上属于无损优化（不依赖个人偏好），但请先确认这条依赖在现实中确实能去掉或改写');
      } else {
        parts.push(acad ? 'a lossless improvement, independent of personal preference' : '属于无损优化，不依赖个人偏好');
      }
    }
    // v1.6：保权结论已获证的拆分方案按保权状态收尾（等权口径下的升降含分母变动，不能直接当作退步或改善的依据）
    else if (wsS === 'certified') parts.push(acad ? 'weight-preserving reliability is certified no worse, but it adds ' + wsN + ' entry node(s), so it is not a lossless improvement' : '保权口径下可靠性已获证明不会下降，但需要新增 ' + wsN + ' 个入口节点，因此不属于无损优化');
    else if (wsS === 'curve_only_ey_refuted') parts.push(acad ? 'a trade-off: the weight-preserving floor is certified, the weight-preserving average verifiably drops, so adoption depends on your preference' : '属于权衡方案：保权最坏底线不降，但保权平均保留率确有下降，是否采纳取决于你的偏好');
    else if (wsS === 'curve_only_ey_open') parts.push(acad ? 'a trade-off: the weight-preserving floor is certified, the weight-preserving average is not yet verified' : '属于权衡方案：保权最坏底线已获证明，保权平均保留率尚待核验');
    else if (p.certStatus === 'inadmissible') parts.push(acad ? 'excluded as inadmissible (no evidence the node is a pure relay)' : '因缺少“该节点仅负责转发”的依据，不纳入自动优化比较');
    else if (exactEyWorse || exactCurveWorse) parts.push(acad ? 'a trade-off: verified metrics degrade on at least one dimension, so adoption depends on your preference' : '属于权衡方案：经精确核验有指标变差，是否采纳取决于你的偏好');
    else if (p.certStatus === 'open') {
      var gap = p.certGap === 'curve'
        ? (acad ? 'some W(k) points are heuristic upper bounds' : '部分档位为近似上界')
        : p.certGap === 'expected'
          ? (acad ? 'exact E[Y] exceeds the enumeration budget' : '图较大，无法逐情形精确计算平均保留率')
          : (acad ? 'strict gain not certified' : '尚未满足严格获证条件');
      if (approxCurveWorse) parts.push(acad ? 'heuristic upper bounds are lower at some k (approximate, not a strict proof of degradation); unresolved (' + gap + '), neither proven lossless nor refuted' : '近似上界显示部分档位偏低（受图规模估算限制，不构成严格退步证明）；尚未获得严格证明（' + gap + '），目前既未证明无损也未证实退步');
      else parts.push(acad ? 'not yet strictly proven (' + gap + '), neither proven lossless nor refuted' : '尚未获得严格证明（' + gap + '），目前既未证明无损也未证实退步');
    } else if (p.reliabilityLossless) parts.push(acad ? 'reliability is certified no worse, but structure is added: a trade-off' : '可靠性指标不退步，但需要增加结构，属于权衡方案');
    else if (approxCurveWorse) {
      if (dn > 0 || de > 0) parts.push(acad ? 'a trade-off: costs extra structure (heuristic upper bounds are also lower at some k, approximate rather than a strict proof of degradation)' : '属于权衡方案：需要增加结构来换取稳定（此外近似上界显示部分档位偏低，受估算限制不构成严格退步证明）');
      else parts.push(acad ? 'heuristic upper bounds are lower at some k (approximate; not a strict proof of degradation)' : '近似上界显示部分档位偏低（受图规模估算限制，不构成严格退步证明）');
    } else if (p.meanOnly && !p.rootFix) parts.push(acad ? 'only the average improves; the worst case is unchanged' : '最坏情况没有变化，改善的只是平均表现');
    else if (dn > 0 || de > 0) parts.push(acad ? 'a trade-off: it costs extra structure' : '属于权衡方案：需要增加结构来换取稳定');
    return parts.join(acad ? '; ' : '，') + (acad ? '.' : '。');
  }
  function costOf(p, acad) {
    var dn = Math.max(0, p.dNodes || 0), de = Math.max(0, p.dEdges || 0);
    if (!dn && !de) return '';
    if (p.kind === 'extract') {
      if (acad) return 'Cost: +1 new file (+' + dn + ' node(s)' + (de ? ', +' + de + ' edge(s)' : '') + '); confirm before extracting that the moved symbol(s) do not depend on the rest of the host file.';
      return '需要新增 1 个独立文件承载被拆出的符号（图上新增 ' + dn + ' 个节点' + (de ? '、' + de + ' 条依赖' : '') + '），搬出前需先确认这些符号自身不依赖原文件的其余模块。';
    }
    if (acad) return 'Cost: +' + dn + ' node(s), +' + de + ' edge(s) to prepare and maintain.';
    if (p.kind === 'backup') return '需要额外准备 1 个备用方案（图上新增 ' + dn + ' 个节点：Plan A 与 Plan B' + (de ? '，以及 ' + de + ' 条依赖' : '') + '），备用方案需要有人长期维护。';
    if (p.kind === 'redundancy') return '需要额外准备 ' + dn + ' 个独立来源' + (de ? '，新增 ' + de + ' 条依赖' : '') + '。';
    if (!dn) return '不需要新增节点，但会多出 ' + de + ' 条依赖需要维护。';
    return '需要额外准备 ' + dn + ' 个拆分节点' + (de ? '，新增 ' + de + ' 条依赖' : '') + '。';
  }

  function explainSurgery(c, baseEv, p, opts) {
    opts = opts || {};
    var acad = isAcad(opts), dom = domainOf(c, opts), wf = dom === 'workflow', after = p.after && p.after.c, nm = namer(c, after), T = c.T;
    var Q = acad ? qe : q, SEP = acad ? ', ' : '、';
    function t(a, b) { return acad ? b : a; }
    function names(ids) { return ids.map(function (id) { return Q(nm(id)); }).join(SEP); }
    function hit(ids) { var l = lostBy(c, ids); return { n: l.length, text: l.length ? listNames(l, 4, acad) : '' }; }
    function affects(h) { return acad ? h.n + '/' + T + ' target(s)' + (h.n ? ' (' + h.text + ')' : '') : h.n + '/' + T + ' 个目标' + (h.n ? '（' + h.text + '）' : ''); }
    var problem = '', steps = [], h, i;

    if (p.kind === 'unhub' || p.kind === 'unbarrel') {
      // 下游分两类，全程分开说：
      //   强依赖下游（p.consumers）——只能经它取得上游内容，是这次要改接的对象；
      //   备用通道下游（p.kept，OR）——把它当作几条可选来源之一，保持不变；只要有这类下游，中转节点就必须保留。
      var relay = p.kind === 'unhub', kept = p.kept || [], role = relay ? t('中间转发节点', 'relay node') : t('中间汇总节点', 'aggregation hub');
      var nHard = p.consumers.length, hubI = c.idx[p.node], hubAnd = hubI != null && !c.isOr[hubI], hubName = Q(nm(p.node));
      h = hit([p.node]);
      problem = t(hubName + '是一个' + role + '：' + p.subs.length + ' 项上游内容先汇总到它，再由它转给下游。其中 ' + nHard + ' 个下游只能经它取得（强依赖）' + (kept.length ? '，另有 ' + kept.length + ' 个下游（' + names(kept) + '）只把它当作备用通道之一（满足其一即可）' : '') + '。它一旦失效，将影响 ' + affects(h) + (hubAnd ? '；上游任何一项失效也会让它失效，并传给这 ' + nHard + ' 个强依赖下游' + (kept.length ? '（有其他备用通道的下游不一定受影响）' : '') : '') + '。',
        hubName + ' is a ' + role + ': ' + p.subs.length + ' upstream input(s) are funnelled through it. ' + nHard + ' consumer(s) can only get them through it (hard dependency)' + (kept.length ? '; ' + kept.length + ' more (' + names(kept) + ') use it as just one of several alternatives (OR)' : '') + '. If it fails, ' + affects(h) + ' are affected' + (hubAnd ? '; any upstream input failing also takes it down and reaches the ' + nHard + ' hard-dependency consumer(s)' + (kept.length ? ' (consumers with another alternative are not necessarily affected)' : '') : '') + '.');
      if (kept.length) steps.push(t('只调整强依赖下游，' + role + hubName + '本身保留、不要撤掉：下面 ' + nHard + ' 个强依赖下游不再经过它，各自改为对接真正需要的上游' + (wf ? '（例如共享文档、自动通知、自助查询）' : '') + '；' + names(kept) + '仍把它当作备用通道，继续使用。',
        'Rewire the hard-dependency consumers only; keep the ' + role + ' ' + hubName + ' in place: the ' + nHard + ' consumer(s) below stop routing through it, while ' + names(kept) + ' keep(s) using it as an alternative.'));
      else steps.push(t('去掉' + role + hubName + '的中转：下游不再经过它，改为直接对接自己真正需要的上游' + (wf ? '（例如共享文档、自动通知、自助查询）' : '') + '。',
        'Stop routing through the ' + role + ' ' + hubName + ': each consumer connects directly to the upstream it actually needs.'));
      var shown = p.consumers.slice(0, 6);
      shown.forEach(function (x) {
        steps.push(t(Q(nm(x.id)) + '直接对接' + names(x.need) + (x.known ? '' : '（没有登记它具体需要哪几项，按“全部需要”保守处理）') + '。',
          Q(nm(x.id)) + ' connects directly to ' + names(x.need) + (x.known ? '' : ' (needs not registered: conservatively assumed to need all of them)') + '.'));
      });
      if (p.consumers.length > shown.length) steps.push(t('…等共 ' + p.consumers.length + ' 条改接，其余 ' + (p.consumers.length - shown.length) + ' 条做法相同。', '…' + p.consumers.length + ' rewires in total; the remaining ' + (p.consumers.length - shown.length) + ' follow the same pattern.'));
      if (kept.length) steps.push(t(names(kept) + '把' + hubName + '当作备用通道之一（满足其一即可），保持不变；' + hubName + '及它的上游来源继续保留，不要拆除。', names(kept) + ' use ' + hubName + ' as one of several alternatives (OR): left unchanged. Keep ' + hubName + ' and its upstream inputs in place.'));
      else steps.push(p.hubRemoved ? t('全部改接完成并确认无人再依赖后，撤掉' + hubName + '这个节点。', 'Once nothing depends on it any more, remove ' + hubName + '.') : t(hubName + '本身仍保留（它还被其他节点使用，或本身就是目标），只是不再承担中转。', hubName + ' itself stays (still used elsewhere or a target); it just no longer relays.'));
    } else if (p.kind === 'split' || p.kind === 'lazy_split') {
      // 拆分方案必须能照做：子目标一个不漏，每个子目标的依赖也一个不漏（这里不做任何截断）
      var lazy = p.kind === 'lazy_split', made = p.created || [];
      h = hit([p.node]);
      problem = t(Q(nm(p.node)) + '把 ' + made.length + ' 组互不相关的内容（' + p.groups.join('、') + '）绑在了一起：其中任何一组出问题，' + Q(nm(p.node)) + '就整体失效，影响 ' + affects(h) + '。',
        Q(nm(p.node)) + ' couples ' + made.length + ' unrelated group(s) (' + p.groups.join(', ') + '): a fault in any one of them takes the whole node down, affecting ' + affects(h) + '.');
      steps.push(t('把' + Q(nm(p.node)) + '拆成 ' + made.length + ' 个互不影响的独立子目标' + (lazy ? '（按需加载：用到哪一部分才加载哪一部分）' : '（每个分组一个专用入口）') + '，下面逐个列出。',
        'Split ' + Q(nm(p.node)) + ' into ' + made.length + ' independent sub-targets' + (lazy ? ' (loaded on demand)' : ' (one entry per group)') + ', listed one by one below.'));
      // 引擎给同名分组生成的子目标可能展示名相同（内部 id 不同）：同名时按出现顺序加序号，保证清单里每个子目标都能区分
      var seenName = {}, dupName = {};
      made.forEach(function (id) { var l = nm(id); dupName[l] = (dupName[l] || 0) + 1; });
      made.forEach(function (id) {
        var base = nm(id), ord = (seenName[base] = (seenName[base] || 0) + 1), shownName = dupName[base] > 1 ? base + t('（第 ' + ord + ' 个）', ' (#' + ord + ')') : base;
        var k = after ? after.idx[id] : null, deps = k == null ? [] : after.deps[k].map(function (d) { return after.g.nodes[d].label; });
        steps.push(t(Q(shownName) + '只依赖：' + (deps.length ? deps.map(q).join('、') : '（无上游）') + '。', Q(shownName) + ' depends only on: ' + (deps.length ? deps.map(qe).join(', ') : '(nothing)') + '.'));
      });
      steps.push(t('原来依赖' + Q(nm(p.node)) + '的下游，改为只对接与自己相关的子目标；确认后撤掉原来的' + Q(nm(p.node)) + '。', 'Consumers of ' + Q(nm(p.node)) + ' switch to the sub-target(s) relevant to them; then remove the original node.'));
      if (lazy && p.through && p.through.length) steps.push(t('顺带绕开过度集中节点' + names(p.through) + '，直接对接它背后的具体内容。', 'This also bypasses the aggregation hub(s) ' + names(p.through) + '.'));
    } else if (p.kind === 'backup') {
      var made2 = p.created || [], planA = made2[0], planB = made2[1], src = c.g.nodes[c.idx[p.node]];
      var infra = opts.sourceFormat === 'docker-compose' || opts.sourceFormat === 'github-actions';
      h = hit([p.node]);
      problem = t(Q(nm(p.node)) + '是一个没有备用方案的单点：它一旦失效' + (infra ? '（宕机、磁盘满、网络中断或配置故障）' : wf ? '（请假、离职、设备或工具故障）' : '') + '，将影响 ' + affects(h) + '。',
        Q(nm(p.node)) + ' is a single point of failure with no fallback: if it fails, ' + affects(h) + ' are affected.');
      steps.push(t('把' + Q(nm(p.node)) + '拆分为二选一的两套方案：Plan A（原方案）' + Q(nm(planA)) + '保持现有做法，Plan B（备用方案）' + Q(nm(planB)) + '是新增的。',
        'Turn ' + Q(nm(p.node)) + ' into a choice of two: Plan A (current) ' + Q(nm(planA)) + ' keeps today\'s setup, Plan B (backup) ' + Q(nm(planB)) + ' is new.'));
      steps.push(t('为 Plan B 准备一个独立来源：' + (infra ? '例如冗余实例、故障转移节点、独立 Runner 或降级兜底方案。' : wf ? '例如另一位可以接手的人、一份写清步骤的操作手册，或一套自动化流程。' : '例如另一条不依赖 Plan A 上游的路径、另一份独立的依据或实现。'),
        'Give Plan B an independent source: ' + (infra ? 'a standby replica, failover instance, independent runner, or graceful fallback.' : wf ? 'a deputy, a written runbook, or automation.' : 'a path that shares no upstream with Plan A.')));
      // 传播保证只到「X」这一层：X 变成「满足其一即可」的汇聚点，任一方案可用即满足对 X 的依赖；
      // 下游目标若还有别的必要依赖（例如「交付 <- X, Y」里的 Y），Y 失效时目标照样失败——不得写成无条件保住下游。
      steps.push(t('Plan A 与 Plan B 任一可用，即可满足对' + Q(nm(p.node)) + '的依赖' + (h.n ? '；下游目标（' + h.text + '）能否保住，还要看它们的其他必要依赖是否正常——备用方案只消除' + Q(nm(p.node)) + '这一个单点，不替代其他依赖' : '') + '。',
        'Either plan being available satisfies the dependency on ' + Q(nm(p.node)) + (h.n ? '; whether the downstream target(s) (' + h.text + ') survive still depends on their other required dependencies — the backup removes this one single point only' : '') + '.'));
      // 故障分组以【术后图上两个节点的真实分组】为准（引擎在 logic / code 场景让 Plan B 继承原分组）：同组就明说，并说明它对重算数字的影响。
      var bg = backupGroups(p), grp = bg.a || (src ? src.group : '') || '';
      if (bg.same) {
        steps.push(t('注意：在当前模拟图里，Plan B 与 Plan A 仍在同一故障分组「' + bg.a + '」（新增的备用节点沿用了原分组）。因此本方案的改动效果是按“两者同组”计算的：打开“相关冲击”后，一次同组故障会让两套方案同时失效，' + Q(nm(p.node)) + '照样中断，Plan B 在这种故障下不起保护作用。',
          'Caution: in the current model Plan B is still in the same shock group as Plan A ("' + bg.a + '"; the new node inherits it). The reported effect is computed with both in one group: with correlated shocks on, one common-cause fault takes both plans and ' + Q(nm(p.node)) + ' still fails.'));
        steps.push(t('落地时 Plan B 不要与 Plan A 落在同一故障分组（例如同一时区、同一工具或同一供应方）：请为它另找分组之外的独立来源，并在编辑器里把 Plan B 的分组改成实际所属的分组（或去掉分组）后重新分析，数字才会体现独立备用的效果。',
          'In practice keep Plan B outside Plan A\'s shock group; then change Plan B\'s group in the editor and re-run so the numbers reflect an independent backup.'));
      } else {
        steps.push(t('注意：Plan B 不要与 Plan A 落在同一故障分组' + (grp ? '（Plan A 所在分组：' + grp + '）' : '') + '，例如同一时区、同一工具或同一供应方；否则同组故障会让两套方案同时失效。当前模拟图里 Plan B ' + (bg.b ? '属于另一个分组「' + bg.b + '」' : '没有归入任何故障分组') + '，改动效果是按“Plan B 独立于 Plan A 所在分组”计算的。',
          'Caution: keep Plan B outside Plan A\'s shock group' + (grp ? ' (' + grp + ')' : '') + ', otherwise a common-cause fault takes both. In the current model Plan B is ' + (bg.b ? 'in a different group ("' + bg.b + '")' : 'in no shock group') + ', so the reported effect assumes it is independent of Plan A\'s group.'));
      }
    } else if (p.kind === 'extract') {
      var hostN = Q(nm(p.node)), newN = Q(nm(p.created[0])), syms = (p.symbols || []).map(Q).join(SEP), callers = p.callers || [];
      h = hit([p.node]);
      var decIds = p.decoupledTargets || [];
      problem = t(names(callers) + ' 只从 ' + hostN + ' 借用了 ' + syms + '，却因此连带依赖了整个 ' + hostN + '。' + hostN + ' 单独失效将影响 ' + affects(h) + (p.cycNodesAfter < p.cycNodesBefore ? '，并参与当前循环依赖' : '') + '。',
        names(callers) + ' only import(s) ' + syms + ' from ' + hostN + ', yet end up coupled to the entire ' + hostN + ' module. ' + hostN + ' failing alone affects ' + affects(h) + (p.cycNodesAfter < p.cycNodesBefore ? ' and participates in a feedback cycle' : '') + '.');
      steps.push(t('新建独立文件 ' + newN + '，把 ' + syms + ' 从 ' + hostN + ' 中搬出（搬出前先确认 ' + syms + ' 自身不依赖 ' + hostN + ' 的其余逻辑或导入）。',
        'Create a standalone file ' + newN + ' and move ' + syms + ' out of ' + hostN + ' (first verify ' + syms + ' do not depend on the rest of ' + hostN + ').'));
      steps.push(t('把 ' + names(callers) + ' 改为从 ' + newN + ' 导入 ' + syms + '，断开对 ' + hostN + ' 的直接依赖；' + hostN + ' 自身改为引用或转出 ' + newN + '。',
        'Update ' + names(callers) + ' to import ' + syms + ' from ' + newN + ' instead of ' + hostN + '; have ' + hostN + ' import or re-export from ' + newN + '.'));
      steps.push(t('重跑测试与结构审查，确认' + (decIds.length ? names(decIds) + ' 已不再受 ' + hostN + ' 牵连' : '') + (decIds.length && p.cycNodesAfter < p.cycNodesBefore ? '，且' : '') + (p.cycNodesAfter < p.cycNodesBefore ? '处于循环中的节点由 ' + p.cycNodesBefore + ' 个减至 ' + p.cycNodesAfter + ' 个' : (!decIds.length ? '依赖图按预期收敛' : '')) + '。',
        'Re-run tests and the audit to verify ' + (decIds.length ? names(decIds) + ' no longer depend(s) on ' + hostN : '') + (decIds.length && p.cycNodesAfter < p.cycNodesBefore ? ' and ' : '') + (p.cycNodesAfter < p.cycNodesBefore ? 'cyclic nodes drop from ' + p.cycNodesBefore + ' to ' + p.cycNodesAfter : (!decIds.length ? 'the dependency graph improves as expected' : '')) + '.'));
    } else if (p.kind === 'cycle') {
      var loop = [];
      for (i = 0; i < c.N; i++) if (c.inCycle[i]) loop.push(c.g.nodes[i].label);
      h = hit([p.cuts[0].to]);
      var allCuts = (p.altCuts && p.altCuts.length ? [p].concat(p.altCuts) : [p]).slice().sort(function (a, b) { return (a.cutIdx || 0) - (b.cutIdx || 0); });
      var cutTag = function (opt) {
        if (opt.strictLossless) return t('【结构上无损】', ' [Structurally lossless]');
        if (opt.certStatus === 'open') return t('【尚未获证】', ' [Unresolved]');
        return t('【权衡方案】', ' [Trade-off]');
      };
      if (dom === 'logic') {
        problem = t('图中有 ' + p.cyclesBefore + ' 处循环论证，共 ' + p.cycNodesBefore + ' 个节点互相依赖（' + listNames(loop, 5, false) + '）：失效可能沿着循环传给环上的其他节点；但有“满足其一即可”备用来源的节点不一定受影响，所以不能认为环上一处失效就等于整个循环失效，具体以模拟结果为准。按模拟结果，' + Q(nm(p.cuts[0].to)) + '单独失效将影响 ' + affects(h) + '。',
          p.cyclesBefore + ' circular reasoning loop(s) with ' + p.cycNodesBefore + ' mutually dependent node(s) (' + listNames(loop, 5, true) + '): a fault may propagate around the cycle, but nodes with an OR alternative need not fail, so an SCC is not a common-failure set. By simulation, ' + Q(nm(p.cuts[0].to)) + ' failing alone affects ' + affects(h) + '.');
        if (allCuts.length > 1) {
          steps.push(t('这个循环论证有 ' + allCuts.length + ' 种打破方式，下面并列列出，不默认推荐其中某一种；优先做法是给对应理由另找独立证据（不要直接删掉理由），请按实际情况选择：',
            'This circular reasoning has ' + allCuts.length + ' ways to break, listed side by side below without recommending one by default; prefer finding independent evidence for a reason rather than deleting it:'));
          allCuts.forEach(function (opt, oi) {
            var txt = opt.cuts.map(function (ct) {
              return t('给' + Q(nm(ct.to)) + '这条理由另找不依赖本循环内论点的独立证据（如一手数据、外部事实或独立文献），使其不再反向依赖' + Q(nm(ct.from)),
                'keep ' + Q(nm(ct.to)) + ' and find independent evidence outside the cycle so it no longer relies on ' + Q(nm(ct.from)));
            }).join(t('；', '; '));
            steps.push(t('方式 ' + (oi + 1) + cutTag(opt) + '：' + txt + '。', 'Option ' + (oi + 1) + cutTag(opt) + ': ' + txt + '.'));
          });
        } else {
          p.cuts.forEach(function (ct) {
            steps.push(t('不要直接删掉理由' + Q(nm(ct.to)) + '；优先给' + Q(nm(ct.to)) + '这条理由另找不依赖本循环内论点的独立证据（例如一手数据、外部事实或独立文献），让它独立成立，不再反向依赖' + Q(nm(ct.from)) + '。',
              'Do not delete ' + Q(nm(ct.to)) + '; prefer finding independent evidence outside the cycle to support ' + Q(nm(ct.to)) + ' so it no longer relies on ' + Q(nm(ct.from)) + '.'));
          });
        }
      } else if (wf) {
        problem = t('图中有 ' + p.cyclesBefore + ' 处循环依赖，共 ' + p.cycNodesBefore + ' 个节点互相等待（' + listNames(loop, 5, false) + '）：失效可能沿着循环传给环上的其他节点；但有“满足其一即可”备用来源的节点不一定受影响，所以不能认为环上一处失效就等于整个循环失效，具体以模拟结果为准。按模拟结果，' + Q(nm(p.cuts[0].to)) + '单独失效将影响 ' + affects(h) + '。',
          p.cyclesBefore + ' feedback cycle(s) with ' + p.cycNodesBefore + ' mutually waiting node(s) (' + listNames(loop, 5, true) + '): a fault may propagate around the cycle, but nodes with an OR alternative need not fail, so an SCC is not a common-failure set. By simulation, ' + Q(nm(p.cuts[0].to)) + ' failing alone affects ' + affects(h) + '.');
        var howWf = t('（改为前置约定——把需要对方确认的内容提前写成模板或检查清单，或交给自动校验）', ' (front-load via a template/checklist or automate the check)');
        if (allCuts.length > 1) {
          steps.push(t('这个返工循环有 ' + allCuts.length + ' 种剪法，下面并列列出，不默认推荐其中某一种；请先确认现实流程中哪一条等待依赖能够去掉或改写：',
            'This rework loop has ' + allCuts.length + ' ways to cut, listed side by side below without recommending one by default; first confirm which wait dependency can actually be removed or reworked:'));
          allCuts.forEach(function (opt, oi) {
            var txtW = opt.cuts.map(function (ct) { return t(Q(nm(ct.to)) + '不再等待' + Q(nm(ct.from)), Q(nm(ct.to)) + ' no longer waits on ' + Q(nm(ct.from))); }).join(t('；', '; '));
            steps.push(t('剪法 ' + (oi + 1) + cutTag(opt) + '：' + txtW + howWf + '。', 'Cut ' + (oi + 1) + cutTag(opt) + ': ' + txtW + howWf + '.'));
          });
        } else {
          p.cuts.forEach(function (ct) {
            steps.push(t('先确认这条等待依赖能够去掉或改写：让' + Q(nm(ct.to)) + '不再等待' + Q(nm(ct.from)) + howWf + '。',
              'First confirm this wait dependency can be removed or reworked: ' + Q(nm(ct.to)) + ' no longer waits on ' + Q(nm(ct.from)) + howWf + '.'));
          });
        }
      } else {
        problem = t('图中有 ' + p.cyclesBefore + ' 处循环依赖，共 ' + p.cycNodesBefore + ' 个节点互相等待（' + listNames(loop, 5, false) + '）：失效可能沿着循环传给环上的其他节点；但有“满足其一即可”备用来源的节点不一定受影响，所以不能认为环上一处失效就等于整个循环失效，具体以模拟结果为准。按模拟结果，' + Q(nm(p.cuts[0].to)) + '单独失效将影响 ' + affects(h) + '。',
          p.cyclesBefore + ' feedback cycle(s) with ' + p.cycNodesBefore + ' mutually waiting node(s) (' + listNames(loop, 5, true) + '): a fault may propagate around the cycle, but nodes with an OR alternative need not fail, so an SCC is not a common-failure set. By simulation, ' + Q(nm(p.cuts[0].to)) + ' failing alone affects ' + affects(h) + '.');
        var howCode = t('落地方式：接口解耦——把双方共用的部分抽成独立模块，或改为延迟加载 / 依赖注入。', 'How: decouple via an interface — extract the shared piece, or use lazy loading / dependency injection.');
        p.cuts.forEach(function (ct) {
          steps.push(t('切断循环等待：' + Q(nm(ct.to)) + '不再依赖' + Q(nm(ct.from)) + '。' + howCode, 'Cut the cyclic wait: ' + Q(nm(ct.to)) + ' no longer depends on ' + Q(nm(ct.from)) + '. ' + howCode));
        });
      }
      steps.push(p.cycNodesAfter === 0 ? t('完成后图中不再有循环依赖，各节点可以按先后顺序依次推进。', 'Afterwards no feedback cycle remains.') : t('这一步之后仍有 ' + p.cycNodesAfter + ' 个节点处于循环中（改动前为 ' + p.cycNodesBefore + ' 个），采纳后可以继续处理下一处。', p.cycNodesAfter + ' node(s) remain cyclic (was ' + p.cycNodesBefore + '); adopt and repeat.'));
    } else {
      var oi = c.idx[p.or], branches = oi == null ? [] : c.deps[oi].map(function (d) { return c.g.nodes[d].id; });
      h = hit([p.dominator]);
      problem = t(Q(nm(p.or)) + '看起来有 ' + branches.length + ' 条可以互相替代的分支，但它们都依赖同一前提' + Q(nm(p.dominator)) + '：' + Q(nm(p.dominator)) + '一旦失效，' + branches.length + ' 条分支同时中断，影响 ' + affects(h) + '。',
        Q(nm(p.or)) + ' looks redundant with ' + branches.length + ' branch(es), but all of them rely on the same premise ' + Q(nm(p.dominator)) + ': if it fails every branch breaks, affecting ' + affects(h) + '.');
      steps.push(t('确认共用前提：' + Q(nm(p.or)) + '的分支' + names(branches) + '目前都共用同一前提' + Q(nm(p.dominator)) + '。', 'Confirm the shared premise: branch(es) ' + names(branches) + ' of ' + Q(nm(p.or)) + ' all rely on ' + Q(nm(p.dominator)) + '.'));
      if (p.mode === 'rewire') steps.push(t('把分支' + Q(nm(p.branch)) + '改接到独立来源：' + names(p.rewired) + '不再依赖' + Q(nm(p.dominator)) + '，改为依赖新的' + Q(nm(p.created[0])) + '。', 'Rewire branch ' + Q(nm(p.branch)) + ' to an independent source: ' + names(p.rewired) + ' depend(s) on the new ' + Q(nm(p.created[0])) + ' instead of ' + Q(nm(p.dominator)) + '.'));
      else steps.push(t('为' + Q(nm(p.or)) + '新增一条完全不经过' + Q(nm(p.dominator)) + '的独立分支' + Q(nm(p.created[0])) + '（现有分支无法单独改接）。', 'Add a new branch ' + Q(nm(p.created[0])) + ' to ' + Q(nm(p.or)) + ' that avoids ' + Q(nm(p.dominator)) + ' entirely.'));
      steps.push(t('确认新来源与' + Q(nm(p.dominator)) + '没有共同的上游：这样' + Q(nm(p.dominator)) + '失效时，' + Q(nm(p.or)) + '仍有一条分支可用。', 'Make sure the new source shares no upstream with ' + Q(nm(p.dominator)) + ', so one branch survives its failure.'));
    }
    return { kind: p.kind, title: surgeryTitle(p, { lang: opts.lang, domain: dom }), verdict: verdictOf(p, { lang: opts.lang, domain: dom }), problem: problem, steps: steps, impact: impactOf(c, baseEv, p, acad, dom), costNote: costOf(p, acad) };
  }

  /* ---------- 2. 一句话总览 ---------- */
  // opts.pulled：已模拟失效的节点 id；opts.sim：对应的 E.simulate 结果（不传就现场算）
  function summarizeGraph(c, ev, diag, opts) {
    opts = opts || {};
    var acad = isAcad(opts), T = c ? c.T : 0;
    if (!c || !c.N) return acad ? 'Empty graph' : '图是空的';
    var pulled = (opts.pulled || []).filter(function (id) { return c.idx[id] != null; });
    if (!T) return acad ? 'No targets yet' : '图中还没有要保住的目标';
    if (pulled.length) {
      var sim = opts.sim || engine().simulate(c, pulled), lost = sim.lostTargets.map(function (id) { return labelIn(c, id) || id; }), keptN = sim.keptTargets.length;
      if (acad) return pulled.length + ' fault(s) injected → ' + keptN + '/' + T + ' target(s) still reachable' + (lost.length ? ' (affected: ' + listNames(lost, 4, true) + ')' : ' (no target affected)');
      return '已模拟失效 ' + pulled.length + ' 项 → 当前仍可达成 ' + keptN + '/' + T + ' 个目标' + (lost.length ? '（受影响：' + lost.slice(0, 4).join('、') + (lost.length > 4 ? ' 等 ' + lost.length + ' 个' : '') + '）' : '（暂无目标受影响）');
    }
    var top = topRisk(ev), w = w1Of(ev), cyc = ev.metrics ? ev.metrics.sccCount : 0, isCode = opts.domain === 'code', parts;
    if (isCode) {
      if (acad) {
        parts = [cyc ? cyc + ' feedback cycle(s)' : '0 feedback cycles', top ? 'Top risk: ' + qe(labelIn(c, top.id) || top.id) + ' (blast ' + top.targets + '/' + T + ')' : 'No single point of failure', '|T| = ' + T, 'W(1) = ' + fracE(w.surv, T)];
        return parts.join(' | ');
      }
      parts = [cyc ? '含 ' + cyc + ' 处循环依赖' : '0 循环依赖', top ? '最高风险节点：' + q(labelIn(c, top.id) || top.id) + '（失效将影响 ' + top.targets + '/' + T + ' 个目标）' : '无单点致命风险', '共 ' + T + ' 个目标', '单点底线 ' + frac(w.surv, T)];
      return parts.join(' ｜ ');
    }
    if (acad) {
      parts = ['|T| = ' + T, top ? 'Top risk: ' + qe(labelIn(c, top.id) || top.id) + ' (blast ' + top.targets + '/' + T + ')' : 'No single point of failure', 'W(1) = ' + fracE(w.surv, T)];
      if (cyc) parts.push(cyc + ' feedback cycle(s)');
      return parts.join(' | ');
    }
    parts = ['共 ' + T + ' 个目标', top ? '最高风险节点：' + q(labelIn(c, top.id) || top.id) + '（失效将影响 ' + top.targets + '/' + T + ' 个目标）' : '无单点致命风险', '单点失效最低保留 ' + frac(w.surv, T)];
    if (cyc) parts.push('含 ' + cyc + ' 处循环依赖');
    return parts.join(' ｜ ');
  }

  /* ---------- 报告结论：只转述严格诊断（diagnoseStrict）已经给出的状态，不替引擎下任何新的数学结论 ----------
   * 状态取自 diag.strictView（v1.3 兼容口径下引擎并列给出的严格视图）或 diag 本身（严格口径）。
   *   dominated            → 有已获证明的无损优化；并逐一说明报告列出的方案里哪些获证（只有标注【无损优化】的）、获证方案是否在前三名之外；
   *   !dominated && bounded → 没有“已获证明”的无损优化，但结论不完整（逐条列出原因）。此时既不能说“不存在无损优化”，
   *                           也不能说“提高稳定性必须增加成本”；
   *   !dominated && 全部结案 → 只对已评估的有限候选成立。没有无损方案 ≠ 必须增加结构成本：
   *                           有的方案不增加结构，而是让另一项可靠性指标退步来换取稳定。
   *   缺少这些状态字段（非严格诊断）→ 明说未取得严格诊断，不下结论。
   */
  // ctx（可选，报告调用时传入）= { shown: 报告里实际列出的方案（surg.list 前三）, surg, domain }。
  // 报告列出的是按偏好排序的推荐方案，不等于已获证明的方案：只有 strictLossless（标注【无损优化】）的才获严格证明，
  // 获证方案也可能只在榜外（surg.offList）。这里逐一点名，绝不把整份名单称作“已经证明的部分”，
  // 且与界面「榜外获证方案」条数保持一致；被 offListOf 折叠的同环备选切口单独说明，不混入榜外独立方案计数。
  function provenNote(ctx) {
    var STD_MARK = '【无损优化】', CYC_MARK = '【结构上无损，请先确认这条依赖能去掉】';
    var nonCode = !!(ctx && ctx.domain && ctx.domain !== 'code');
    if (!ctx || !ctx.shown) return '注意：只有标注' + STD_MARK + '的方案获得了严格证明；按偏好排序的推荐方案里可能包含未获证明的权衡方案，已获证明的方案也可能排在前三名之外。';
    var shown = ctx.shown, surg = ctx.surg || {}, N = shown.length, idx = [];
    shown.forEach(function (p, i) { if (p && p.strictLossless) idx.push(i + 1); });
    var hasOff = Array.isArray(surg.offList);
    var outside = hasOff
      ? surg.offList.filter(function (p) { return p && p.strictLossless && shown.indexOf(p) < 0 && !p.twinOf; })
      : (surg.evaluated || (surg.list || []).concat(surg.offList || [])).filter(function (p) { return p && p.strictLossless && shown.indexOf(p) < 0 && !p.twinOf; });
    var altCyc = hasOff && Array.isArray(surg.evaluated)
      ? surg.evaluated.filter(function (p) { return p && p.strictLossless && p.kind === 'cycle' && shown.indexOf(p) < 0 && outside.indexOf(p) < 0 && !p.twinOf; }).length
      : 0;
    var provenAll = shown.concat(outside).filter(function (p) { return p && p.strictLossless; });
    var hasCycP = nonCode && (provenAll.some(function (p) { return p.kind === 'cycle'; }) || altCyc > 0);
    var hasStdP = provenAll.some(function (p) { return !nonCode || p.kind !== 'cycle'; });
    var MARK = hasCycP && hasStdP ? STD_MARK + '或' + CYC_MARK : hasCycP ? CYC_MARK : STD_MARK;
    var names = outside.slice(0, 3).map(function (p) { return surgeryTitle(p, { domain: ctx.domain }); }).join('；');
    var outText = outside.length ? '共 ' + outside.length + ' 个（' + names + (outside.length > 3 ? '；…' : '') + '），请在工具的优化方案列表中查看带' + MARK + '标注的方案' : '';
    var shownCycL = shown.filter(function (p) { return p && p.strictLossless && p.kind === 'cycle'; }).length;
    var altText = altCyc ? (nonCode ? '该循环共有 ' + (shownCycL + altCyc) + ' 种结构上无损的剪法，已并列在解环方案中供选择，未重复单列。' : '另有 ' + altCyc + ' 个备选无损解环切口（与榜上解环方案同属解环切法，未重复单列）。') : '';
    if (!N) return '注意：本报告没有列出推荐方案；' + (outside.length ? '已获证明的无损优化' + outText + '。' : '已获证明的无损优化请在工具的优化方案列表中查看带' + MARK + '标注的方案。') + altText;
    var head = '注意：上面列出的 ' + N + ' 个方案是按当前排序偏好选出的推荐方案，不等于已获证明的方案。';
    if (idx.length === N) return head + '本次这 ' + N + ' 个方案都标注了' + MARK + '、均已获严格证明。' + (outside.length ? '另有已获证明的无损优化排在前 ' + N + ' 名之外，' + outText + '。' : '') + altText;
    if (idx.length) return head + '其中只有标注' + MARK + '的 ' + idx.length + ' 个（方案 ' + idx.join('、') + '）获得了严格证明；其余 ' + (N - idx.length) + ' 个未获严格证明，是否采纳取决于你的偏好。' + (outside.length ? '另有已获证明的无损优化排在前 ' + N + ' 名之外，' + outText + '。' : '') + altText;
    return head + '它们都没有标注' + MARK + '，均未获严格证明；' + (outside.length ? '已获证明的无损优化排在前 ' + N + ' 名之外，' + outText + '。' : '已获证明的无损优化不在上面列出的方案中，请在工具的优化方案列表中查看带' + MARK + '标注的方案。') + altText;
  }
  // 学术 / 英文版（v1.6）：与中文版逐条对应，状态同样只取自严格诊断，不下任何新结论。
  function provenNoteEn(ctx) {
    var STD_MARK = '[Lossless improvement]', CYC_MARK = '[Structurally lossless — confirm this dependency can be removed]';
    var nonCode = !!(ctx && ctx.domain && ctx.domain !== 'code');
    if (!ctx || !ctx.shown) return 'Note: only options marked ' + STD_MARK + ' are strictly proven; the preference-ranked recommendations may include unproven trade-offs, and proven options may rank outside the top three.';
    var shown = ctx.shown, surg = ctx.surg || {}, N = shown.length, idx = [];
    shown.forEach(function (p, i) { if (p && p.strictLossless) idx.push(i + 1); });
    var hasOff = Array.isArray(surg.offList);
    var outside = hasOff
      ? surg.offList.filter(function (p) { return p && p.strictLossless && shown.indexOf(p) < 0 && !p.twinOf; })
      : (surg.evaluated || (surg.list || []).concat(surg.offList || [])).filter(function (p) { return p && p.strictLossless && shown.indexOf(p) < 0 && !p.twinOf; });
    var altCyc = hasOff && Array.isArray(surg.evaluated)
      ? surg.evaluated.filter(function (p) { return p && p.strictLossless && p.kind === 'cycle' && shown.indexOf(p) < 0 && outside.indexOf(p) < 0 && !p.twinOf; }).length
      : 0;
    var provenAll = shown.concat(outside).filter(function (p) { return p && p.strictLossless; });
    var hasCycP = nonCode && (provenAll.some(function (p) { return p.kind === 'cycle'; }) || altCyc > 0);
    var hasStdP = provenAll.some(function (p) { return !nonCode || p.kind !== 'cycle'; });
    var MARK = hasCycP && hasStdP ? STD_MARK + ' or ' + CYC_MARK : hasCycP ? CYC_MARK : STD_MARK;
    var names = outside.slice(0, 3).map(function (p) { return surgeryTitle(p, { domain: ctx.domain, lang: 'acad' }); }).join('; ');
    var outText = outside.length ? outside.length + ' in total (' + names + (outside.length > 3 ? '; …' : '') + '); look for options marked ' + MARK + ' in the tool\'s restructuring list' : '';
    var shownCycLEn = shown.filter(function (p) { return p && p.strictLossless && p.kind === 'cycle'; }).length;
    var altText = altCyc ? (nonCode ? ' All ' + (shownCycLEn + altCyc) + ' structurally lossless cut(s) for this cycle are listed side by side in the cycle option rather than duplicated.' : ' ' + altCyc + ' alternate lossless cycle cut(s) are folded into the on-list cycle option rather than listed separately.') : '';
    if (!N) return 'Note: this report lists no recommended option; ' + (outside.length ? 'proven lossless improvements: ' + outText + '.' : 'for proven lossless improvements, look for options marked ' + MARK + ' in the tool\'s restructuring list.') + altText;
    var head = 'Note: the ' + N + ' option(s) listed above are recommendations ranked by the current preference, not a list of proven options. ';
    var more = outside.length ? ' Further proven lossless improvements rank outside the top ' + N + ': ' + outText + '.' : '';
    if (idx.length === N) return head + 'This time all ' + N + ' are marked ' + MARK + ' and strictly proven.' + more + altText;
    if (idx.length) return head + 'Only the ' + idx.length + ' marked ' + MARK + ' (option ' + idx.join(', ') + ') are strictly proven; the other ' + (N - idx.length) + ' are not, and adopting them depends on your preference.' + more + altText;
    return head + 'None of them is marked ' + MARK + ', so none is strictly proven; ' + (outside.length ? 'the proven lossless improvements rank outside the top ' + N + ': ' + outText + '.' : 'the proven lossless improvements are not among the options listed above; look for options marked ' + MARK + ' in the tool\'s restructuring list.') + altText;
  }
  function conclusionLinesEn(diag, ctx) {
    var sv = (diag && diag.strictView) || diag, out = [];
    if (!sv || typeof sv.dominated !== 'boolean' || typeof sv.bounded !== 'boolean' || !sv.bounds) {
      out.push('Conclusion: no strict-contract diagnosis was obtained, so whether a lossless improvement exists is undetermined; judge each option above by its "Effect" and "Cost".');
      return out;
    }
    var b = sv.bounds, n = b.candidates || 0, why = [];
    if (sv.unresolved) why.push(sv.unresolved + ' candidate(s) are neither proven lossless nor refuted (proof incomplete)');
    if (sv.inadmissibleOpen) why.push(sv.inadmissibleOpen + ' relay-removal candidate(s) were excluded for lack of evidence that the node is a pure relay; by the numbers alone they are not refuted');
    if (sv.searchBounded || sv.capped) why.push('the number of candidates exceeds the evaluation cap' + (b.capDropped ? ', so ' + b.capDropped + ' candidate(s) were not generated or not re-evaluated' : ', so some candidates were not generated or not re-evaluated'));
    if (sv.partial) why.push('the graph is large, so some points of the worst-case curve W(k) are heuristic upper bounds and cannot serve as proof');
    if (sv.dominated) {
      var nonCodeEn = !!(ctx && ctx.domain && ctx.domain !== 'code');
      var hasCycEn = (sv.reasons || []).some(function (r) { return r && r.type === 'cycle' && r.lossless; }) || (ctx && ctx.shown && ctx.shown.some(function (p) { return p && p.strictLossless && p.kind === 'cycle'; }));
      out.push(nonCodeEn && hasCycEn
        ? 'Conclusion: a proven lossless improvement exists (W(k) no worse at every budget, E[Y] no worse, no added node or edge); cycle cuts are structurally lossless only, so first confirm the corresponding dependency can actually be removed or reworked before adopting.'
        : 'Conclusion: a proven lossless improvement exists (W(k) no worse at every budget, E[Y] no worse, no added node or edge); review against actual constraints before adopting.');
      out.push(provenNoteEn(ctx));
      if (why.length) out.push('Additional note: ' + why.join('; ') + '. The proven lossless improvements found so far are therefore not necessarily the only ones.');
      return out;
    }
    if (sv.bounded || why.length) {
      out.push('Conclusion: among the ' + n + ' candidate(s) actually evaluated, no proven lossless improvement was found; but this conclusion is incomplete: ' + (why.length ? why.join('; ') : 'the search or proof scope is limited') + '.');
      out.push('So neither "no lossless improvement exists" nor "further robustness must cost extra structure" can be asserted yet; both remain open.');
      return out;
    }
    out.push('Conclusion: all ' + n + ' candidate(s) actually evaluated are settled, and none of them is a lossless improvement.');
    out.push('This only covers the few built-in kinds of restructuring; it does not rule out other lossless changes, nor does it mean robustness must cost extra structure — some options add no structure and instead trade away another metric. Adoption depends on your preference.');
    return out;
  }
  function conclusionLines(diag, ctx) {
    if (ctx && ctx.lang === 'acad') return conclusionLinesEn(diag, ctx);
    var sv = (diag && diag.strictView) || diag, out = [];
    if (!sv || typeof sv.dominated !== 'boolean' || typeof sv.bounded !== 'boolean' || !sv.bounds) {
      out.push('结论：本次没有取得严格口径的诊断结果，是否存在无损优化尚不确定；以上方案是否值得做，请结合各自的“改动效果”和“额外成本”判断。');
      return out;
    }
    var b = sv.bounds, n = b.candidates || 0, why = [];
    if (sv.unresolved) why.push('有 ' + sv.unresolved + ' 个候选方案既没有被证明无损，也没有被证明有损（证明尚未完成）');
    if (sv.inadmissibleOpen) why.push('有 ' + sv.inadmissibleOpen + ' 个“取消中转”方案因为缺少“它只是转发”的依据而没有纳入比较，单看数字它们并未被证明有损');
    if (sv.searchBounded || sv.capped) why.push('候选方案数量超出了评估上限' + (b.capDropped ? '，有 ' + b.capDropped + ' 个候选没有生成或没有重算' : '，部分候选没有生成或没有重算'));
    if (sv.partial) why.push('图较大，最坏情况保留曲线的部分档位只是近似值，不能用作证明');
    if (sv.dominated) {
      var nonCodeCn = !!(ctx && ctx.domain && ctx.domain !== 'code');
      var hasCycCn = (sv.reasons || []).some(function (r) { return r && r.type === 'cycle' && r.lossless; }) || (ctx && ctx.shown && ctx.shown.some(function (p) { return p && p.strictLossless && p.kind === 'cycle'; }));
      out.push(nonCodeCn && hasCycCn
        ? '结论：存在已获证明的无损优化（最坏情况保留曲线逐档不降、平均保留率不降、不新增节点或依赖）；其中解除循环的方案仅保证结构上无损，请先确认对应依赖在现实中确实能去掉或改写后再采纳。'
        : '结论：存在已获证明的无损优化（最坏情况保留曲线逐档不降、平均保留率不降、不新增节点或依赖），请结合实际情况核对后再采纳。');
      out.push(provenNote(ctx));
      if (why.length) out.push('补充说明：' + why.join('；') + '。因此已获证明的无损优化不一定只有目前发现的这些。');
      return out;
    }
    if (sv.bounded || why.length) {
      out.push('结论：在本次实际评估的 ' + n + ' 个候选方案中，没有找到已获证明的无损优化；但这个结论并不完整：' + (why.length ? why.join('；') : '搜索或证明范围有限') + '。');
      out.push('因此目前既不能断定“不存在无损优化”，也不能断定“继续提高稳定性一定要付出额外成本”，这两点都还没有定论。');
      return out;
    }
    out.push('结论：本次实际评估的 ' + n + ' 个候选方案都已有定论，其中没有无损优化。');
    out.push('这只说明工具内置的有限几类改法里没有无损方案，不代表不存在其他无损的改法；也不代表提高稳定性一定要增加结构成本——有的方案不增加结构，而是以另一项指标的退步来换取稳定。是否采纳取决于你的偏好。');
    return out;
  }

  /* ---------- 展示用词统一（presets.js 不在本次改动范围内，其中的旧说法在显示时统一替换为平实说法） ----------
   * LEGACY-TERMS-BEGIN（以下映射表左列是旧说法，仅用于替换，不会出现在界面上） */
  var LEGACY_TERMS = [
    ['最倒霉掉 1 块还剩', '单点失效后最低保留率'], ['最倒霉掉 2 块还剩', '至多 2 点失效后最低保留率'], ['最惨一块连累多少', '最大单点影响范围'],
    ['结构透露的心思', '偏好分析'], ['一起出事', '一起失效'], ['各自出事', '各自失效'], ['连坐半径', '影响范围'], ['跟着全挂', '随之停摆'], ['互相拖下水', '互相影响'],
    ['戳穿', '检验'], ['最狠的', '影响最大的'], ['再补一刀试试', '再移除一项试试'], ['同一刀', '同样的失效'], ['还能砍倒多少', '还会影响多少'], ['两条命门', '两条关键设定'], ['命门', '关键点'],
    ['它是一个真双保险', '它有真正的备用冗余（满足其一即可）'], ['真双保险', '备用冗余'], ['假双保险', '伪冗余'],
    ['打破返工死结', '解除返工循环'], ['死结', '循环依赖'], ['入口大锅饭', '捆绑式入口'], ['大锅饭', '捆绑式入口'],
    ['取消传话筒中转', '取消中间转发'], ['传话筒取消了', '中间转发取消了'], ['传话筒', '中间转发'],
    ['给关键单点加兜底', '为关键单点准备 Plan B 备用方案'], ['故意埋了', '特意包含'], ['三种病', '三类问题'],
    ['连坐链条', '影响链条'], ['连坐', '波及'], ['抽掉', '移除'], ['抽积木', '模拟失效'],
    ['塌方', '失效'], ['震碎', '影响'], ['一改全书散架', '一改影响全书'], ['整部小说就散架', '整部小说的情节都会受影响'], ['散架', '失效'],
    ['平时平均保住', '平均保住'], ['大白话', '通俗']
  ];
  /* LEGACY-TERMS-END */
  function plainify(text) {
    var s = String(text == null ? '' : text);
    LEGACY_TERMS.forEach(function (pair) { s = s.split(pair[0]).join(pair[1]); });
    return s;
  }

  /* ---------- 3. 可复制的分析报告（纯文本） ---------- */
  // 学术 / 英文版纯文本报告（v1.6，opts.lang === 'acad'）：小节、数字来源与披露规则同中文版一一对应。
  function buildPlainReportEn(c, ev, surg, diag, opts) {
    var dom = domainOf(c, opts), mode = MODE_TEXT[opts.mode] ? opts.mode : 'linear', name = opts.name || 'Untitled graph', T = c.T, L = [], m = ev.metrics, A = { lang: 'acad' };
    var line = function (s) { L.push(s == null ? '' : s); };
    line('Logic Structure Analysis Report: ' + qe(name));
    line('');
    line('1. Overview');
    line('- Domain: ' + DOMAIN_TEXT_EN[dom]);
    line('- Size: ' + m.nodes + ' node(s), ' + m.edges + ' edge(s), ' + T + ' target(s) to preserve' + (T ? ' (' + listNames(targetNames(c), 6, true) + ')' : '') + '.');
    if (opts.scanNote) line('- Scope / truncation note: ' + opts.scanNote);
    line('- Feedback cycles: ' + (m.sccCount ? m.sccCount + ', with ' + m.cycNodes + ' mutually waiting node(s).' : 'none.'));
    line('- Summary: ' + summarizeGraph(c, ev, diag, { lang: 'acad', domain: dom }));
    line('');
    line('2. Top 3 high-risk nodes (largest single-fault blast radius)');
    var risky = (ev.blast || []).filter(function (b) { return b.attackable && b.targets > 0; }).slice(0, 3);
    if (!risky.length) line('- No single node failure affects any target.');
    risky.forEach(function (b, i) {
      var lost = lostBy(c, [b.id]);
      line((i + 1) + '. ' + qe(labelIn(c, b.id) || b.id) + ': its failure affects ' + b.targets + '/' + T + ' target(s)' + (lost.length ? ' (' + listNames(lost, 4, true) + ')' : '') + '.');
    });
    line('');
    line('3. Single-fault floor');
    var w = w1Of(ev), top = topRisk(ev), p1 = ev.curve.points[1], p2 = ev.curve.points[2];
    line('- W(1), worst-case retention after one fault: ' + fracE(w.surv, T) + (p1 && !p1.exact ? ' (heuristic upper bound; the true value is no higher)' : '') + (w.set && w.set.length && w.surv < T ? ', attained when ' + qe(labelIn(c, w.set[0]) || w.set[0]) + ' fails.' : '.'));
    line('- Max single-fault blast radius: ' + (top ? fracE(top.targets, T) + ' (' + qe(labelIn(c, top.id) || top.id) + ').' : '0/' + T + ', no single point of failure.'));
    if (dom === 'code' && T >= 2 && w.surv === 0 && top && top.targets === T) {
      line('- Note on W(1) = 0%: all ' + T + ' entries share the foundation file ' + qe(labelIn(c, top.id) || top.id) + ', which is common for shared config or core utilities and does not by itself mean the architecture is poor; decide whether to split it based on whether it bundles unrelated responsibilities.');
    }
    if (p2) line('- W(2), worst-case retention with at most two faults: ' + fracE(p2.surv, T) + (p2.exact ? ' (exact, fully enumerated)' : ' (large graph: heuristic upper bound; the true value is no higher)') + '. "At most two" means the worst combination of no more than 2 failed nodes, not exactly 2' + (ev.curve.nonMonotone ? '; this graph contains non-monotone overrides (~>), where one more failure can activate a fallback, so the two readings may differ.' : '.'));
    line('- E[Y], average retention under random faults: ≈ ' + pctText(ev.expected) + ' (sampled estimate over ' + EY_SAMPLES + ' seeded runs, not an exact value' + (ev.correlated ? '; common-cause group shocks included' : '') + ').');
    line('');
    line('4. Top 3 recommended restructurings (ranking preference: ' + MODE_TEXT[mode].acad + ')');
    var list = reportList(surg, dom);
    if (!list) line('- Restructurings are still being computed; copy the report again shortly.');
    else if (!list.length) line('- No worthwhile restructuring was found among the evaluated candidates.');
    else list.forEach(function (p, i) {
      var ex = explainSurgery(c, ev, p, { domain: dom, lang: 'acad', sourceFormat: opts.sourceFormat });
      line('Option ' + (i + 1) + ': ' + ex.title + ' [' + ex.verdict + ']');
      line('  Problem: ' + ex.problem);
      line('  Steps:');
      numbered(ex.steps).forEach(function (s) { line('    ' + s); });
      line('  Effect: ' + ex.impact);
      if (ex.costNote) line('  ' + ex.costNote);
      if (i < list.length - 1) line('');
    });
    if (dom === 'code' && surg && surg.cycleExtracts && surg.cycleExtracts.length) {
      var extraCeEn = surg.cycleExtracts.filter(function (p) { return (list || []).indexOf(p) < 0; });
      if (extraCeEn.length) {
        line('');
        line('More symbol extractions that shrink cycles (' + extraCeEn.length + ', outside Top 3):');
        extraCeEn.forEach(function (p, j) {
          line('  ' + (j + 1) + '. ' + surgeryTitle(p, { domain: dom, lang: 'acad' }) + ': ' + extractCycleSummary(p, true) + ' (total cyclic files ' + p.cycNodesBefore + ' → ' + p.cycNodesAfter + '; adds 1 file)');
        });
      }
      var combEn = surg.cycleExtractsCombined;
      if (combEn && combEn.count >= 2) {
        if (!extraCeEn.length) line('');
        line((extraCeEn.length ? '  ' : '') + 'Combined (recomputed on one merged graph copy for all ' + combEn.count + ' cycle-shrinking extractions): cyclic files ' + combEn.cycNodesBefore + ' → ' + combEn.cycNodesAfter + (combEn.cyclesAfter !== combEn.cyclesBefore ? ' (cycles ' + combEn.cyclesBefore + ' → ' + combEn.cyclesAfter + ')' : '') + '.');
      }
    }
    if (diag) {
      line('');
      conclusionLines(diag, { shown: list || [], surg: surg, domain: dom, lang: 'acad' }).forEach(function (s) { line('- ' + s); });
    }
    line('');
    line('5. Scope and limits');
    line('- This report analyses only structural fault propagation and robustness of the given dependency graph; it does not judge whether propositions are true, laws are just, code is functionally correct, or prose is good.');
    line('- Restructurings come only from the few kinds built into this tool; "none found" does not mean no better option exists.');
    line('- Numbers: every figure is recomputed on a copy of the graph. Worst-case retention is enumerated exactly when the size allows and flagged as a heuristic bound otherwise; average retention defaults to a sampled estimate over ' + EY_SAMPLES + ' seeded runs. Split-type options change the number of targets, so the before / after fractions have different denominators; each option says so explicitly.');
    line('');
    line('— Grounded in reliability theory & fault-tree analysis (Research Notes XVI–XXV) · Logic Auditor');
    return L.join('\n');
  }
  // v1.9：流程与论证场景下，同一循环的多种剪法已并列在首条解环方案里，报告中不再拆成两条互相竞争的「方案 1 / 方案 2」。
  function reportList(surg, dom) {
    if (!surg || !surg.list) return null;
    var raw = surg.list.slice(0, 3);
    if (dom === 'code') return raw;
    var folded = [];
    raw.forEach(function (p) { if (p && p.kind === 'cycle' && p.altCuts && p.altCuts.length) folded = folded.concat(p.altCuts); });
    return folded.length ? raw.filter(function (p) { return !(p && p.kind === 'cycle' && folded.indexOf(p) >= 0); }) : raw;
  }
  function buildPlainReport(c, ev, surg, diag, opts) {
    opts = opts || {};
    if (isAcad(opts)) return buildPlainReportEn(c, ev, surg, diag, opts);
    var dom = domainOf(c, opts), mode = MODE_TEXT[opts.mode] ? opts.mode : 'linear', name = opts.name || '未命名图谱', T = c.T, L = [], m = ev.metrics;
    var line = function (s) { L.push(s == null ? '' : s); };
    line('《' + name + '》逻辑结构分析报告');
    line('');
    line('一、图谱概况');
    line('· 场景：' + DOMAIN_TEXT[dom]);
    line('· 规模：' + m.nodes + ' 个节点、' + m.edges + ' 条依赖、' + T + ' 个要保住的目标' + (T ? '（' + listNames(targetNames(c), 6, false) + '）' : '') + '。');
    if (opts.scanNote) line('· 扫描范围说明：' + opts.scanNote);
    line('· 循环依赖：' + (m.sccCount ? m.sccCount + ' 处，共 ' + m.cycNodes + ' 个节点互相等待。' : '没有。'));
    line('· 一句话总览：' + summarizeGraph(c, ev, diag, { domain: dom }));
    line('');
    line('二、高风险节点 Top 3（单独失效时影响目标最多的节点）');
    var risky = (ev.blast || []).filter(function (b) { return b.attackable && b.targets > 0; }).slice(0, 3);
    if (!risky.length) line('· 没有任何一个节点单独失效会影响到目标。');
    risky.forEach(function (b, i) {
      var lost = lostBy(c, [b.id]);
      line((i + 1) + '. ' + q(labelIn(c, b.id) || b.id) + '：失效将影响 ' + b.targets + '/' + T + ' 个目标' + (lost.length ? '（' + listNames(lost, 4, false) + '）' : '') + '。');
    });
    line('');
    line('三、单点底线');
    var w = w1Of(ev), top = topRisk(ev);
    var p1 = ev.curve.points[1];
    line('· 单点失效后最低保留率：' + frac(w.surv, T) + (p1 && !p1.exact ? '（近似值，真实值不会更高）' : '') + (w.set && w.set.length && w.surv < T ? '，最坏情况出现在' + q(labelIn(c, w.set[0]) || w.set[0]) + '失效时。' : '。'));
    line('· 最大单点影响范围：' + (top ? frac(top.targets, T) + '（' + q(labelIn(c, top.id) || top.id) + '）。' : '0/' + T + '，无单点致命风险。'));
    if (dom === 'code' && T >= 2 && w.surv === 0 && top && top.targets === T) {
      line('· 口径说明：全部 ' + T + ' 个入口都共用底层文件' + q(labelIn(c, top.id) || top.id) + '，此时单点底线为 0% 属常见结构（例如公共配置或核心工具），并不自动代表架构很差；是否需要拆解应结合该文件本身是否承载过多无关职责来判断。');
    }
    var p2 = ev.curve.points[2];
    if (p2) line('· 至多两点失效后最低保留率：' + frac(p2.surv, T) + (p2.exact ? '（精确值，已逐一枚举）' : '（图较大，此项为近似值，真实值不会更高）') + '。这里的“至多两点”指失效节点不超过 2 个时最坏的一种组合，不是“恰好 2 个”' + (ev.curve.nonMonotone ? '；本图含“新条文取代旧条文”的覆盖关系，多失效一个节点有时反而会让备用节点生效，所以两种口径的结果可能不同。' : '。'));
    line('· 随机故障下的平均保留率：约 ' + pctText(ev.expected) + '（' + EY_SAMPLES + ' 轮固定种子抽样的估算值，不是精确值' + (ev.correlated ? '；已计入同组一起失效的情况' : '') + '）。');
    line('');
    line('四、推荐的优化方案 Top 3（当前排序偏好：' + MODE_TEXT[mode].title + '）');
    var list = reportList(surg, dom);
    if (!list) line('· 优化方案尚未计算完成，请稍后重新复制报告。');
    else if (!list.length) line('· 在已评估的候选方案中，没有发现值得做的结构优化。');
    else list.forEach(function (p, i) {
      var ex = explainSurgery(c, ev, p, { domain: dom, sourceFormat: opts.sourceFormat });
      line('方案 ' + (i + 1) + '：' + ex.title + '【' + ex.verdict + '】');
      line('  当前问题：' + ex.problem);
      line('  具体改法：');
      numbered(ex.steps).forEach(function (s) { line('    ' + s); });
      line('  改动效果：' + ex.impact);
      if (ex.costNote) line('  额外成本：' + ex.costNote);
      if (i < list.length - 1) line('');
    });
    if (dom === 'code' && surg && surg.cycleExtracts && surg.cycleExtracts.length) {
      var extraCe = surg.cycleExtracts.filter(function (p) { return (list || []).indexOf(p) < 0; });
      if (extraCe.length) {
        line('');
        line('还有这些搬家能让循环变小（不占前 3 名额，共 ' + extraCe.length + ' 条）：');
        extraCe.forEach(function (p, j) {
          line('  ' + (j + 1) + '. ' + surgeryTitle(p, { domain: dom }) + '：' + extractCycleSummary(p, false) + '（全部循环中的文件 ' + p.cycNodesBefore + ' → ' + p.cycNodesAfter + '；需新增 1 个文件）');
        });
      }
      var comb = surg.cycleExtractsCombined;
      if (comb && comb.count >= 2) {
        if (!extraCe.length) line('');
        line((extraCe.length ? '  ' : '') + '全部 ' + comb.count + ' 条能缩环的搬家一起做（按图副本合并重算）：循环中的文件 ' + comb.cycNodesBefore + ' → ' + comb.cycNodesAfter + (comb.cyclesAfter !== comb.cyclesBefore ? '（循环依赖 ' + comb.cyclesBefore + ' → ' + comb.cyclesAfter + ' 处）' : '') + '。');
      }
    }
    if (diag) {
      line('');
      conclusionLines(diag, { shown: list || [], surg: surg, domain: dom }).forEach(function (s) { line('· ' + s); });
    }
    line('');
    line('五、适用边界');
    line('· 本报告只分析给定依赖图的结构传播与容错韧性，不判定命题真伪、法律是否正当、代码业务是否正确，也不评价文字优劣。');
    line('· 优化方案只来自本工具内置的有限几类改法，“没有发现”不代表不存在更好的方案。');
    line('· 数字口径：各项数字都是在图的副本上实际重算得到的。最坏情况的保留数在规模允许时逐一枚举（精确值），图较大时为近似值并已标注；平均保留率默认是 ' + EY_SAMPLES + ' 轮固定种子抽样的估算值。拆分类方案会改变目标总数，前后分数的分母不同，方案里已逐条注明。');
    line('');
    line('—— 以可靠性理论与故障树分析为基础（配套研究笔记第 XVI–XXV 册）· Logic Auditor（逻辑审查器）');
    return L.join('\n');
  }

  /* ---------- 4. 偏好快速校准（研究笔记 XXII《有误差的回答》，容错 r = 1） ----------
   * 三个假设：linear / floor / adversarial。每道二选一题把三个假设分成「1 个 vs 另外 2 个」两边，
   * 回答落在哪一边，另一边的假设各记 1 次「不符」。容错识别：一个假设要累计 2 次不符（> r）才被排除——
   * 所以单独 1 次误选不会把真实偏好排除掉。
   *   · 前 3 题各问一种偏好。回答前后一致时，恰好只剩 1 个假设不符 ≤ 1 次（且为 0 次）→ 3 题锁定。
   *   · 出现矛盾 / 说不准时，剩下的假设不止一个（或一个不剩）→ 动态追加边界区分题（针对仍未排除的假设），最多问到第 5 题。
   *   · 到第 5 题仍未唯一时，取不符次数最少的假设（并列时按最后一次明确回答所支持的一方）。
   */
  var MODES = ['linear', 'floor', 'adversarial'];
  var QUIZ_R = 1, QUIZ_MIN = 3, QUIZ_MAX = 5;
  var QUESTIONS = [
    { id: 'L1', type: 'linear', text: '安排一件事情时，你更看重哪一点？',
      a: { text: '多数时候整体效果好，偶尔出一点问题可以接受', modes: ['linear'] },
      b: { text: '效果普通一些也可以，但出问题时损失必须可控', modes: ['floor', 'adversarial'] } },
    { id: 'F1', type: 'floor', text: '如果只能坚持一条原则，你会选哪一条？',
      a: { text: '不必面面俱到，把精力集中在最要紧的一件事上', modes: ['linear', 'adversarial'] },
      b: { text: '无论出现几处问题，每一种情况都要有稳定的保底', modes: ['floor'] } },
    { id: 'A1', type: 'adversarial', text: '评估风险时，你更习惯怎么考虑？',
      a: { text: '先找出最关键的薄弱环节，假设出问题的正是它，重点防住它', modes: ['adversarial'] },
      b: { text: '把各种情况都考虑进来，综合衡量整体表现', modes: ['linear', 'floor'] } },
    { id: 'L2', type: 'linear', text: '有两个方案，你更倾向哪一个？',
      a: { text: '方案一：平均能完成九成目标，但极少数情况下会大面积落空', modes: ['linear'] },
      b: { text: '方案二：平均完成八成目标，但很少出现大面积落空', modes: ['floor', 'adversarial'] } },
    { id: 'F2', type: 'floor', text: '准备应对措施时，你更倾向哪种做法？',
      a: { text: '每个环节都留一点余量，保证不会一下子全部落空', modes: ['floor'] },
      b: { text: '不平均用力：要么整体从简，要么只重点加固一处', modes: ['linear', 'adversarial'] } },
    { id: 'A2', type: 'adversarial', text: '时间只够做一项改进，你会选哪一项？',
      a: { text: '做一项让各种情况都略有改善的调整', modes: ['linear', 'floor'] },
      b: { text: '加固那个一旦出问题影响最大的环节', modes: ['adversarial'] } }
  ];
  function preferenceQuiz() {
    var byId = {};
    QUESTIONS.forEach(function (x) { byId[x.id] = x; });
    function start() { return { answers: [] }; }
    // 每个假设累计的「不符」次数；说不准（unsure）不记不符，只是这一题没提供信息
    function errorsOf(state) {
      var e = { linear: 0, floor: 0, adversarial: 0 };
      state.answers.forEach(function (a) {
        var qn = byId[a.id];
        if (!qn || (a.choice !== 'a' && a.choice !== 'b')) return;
        var ok = qn[a.choice].modes;
        MODES.forEach(function (mo) { if (ok.indexOf(mo) < 0) e[mo]++; });
      });
      return e;
    }
    function alive(e) { return MODES.filter(function (mo) { return e[mo] <= QUIZ_R; }); }
    function decided(state) {
      var n = state.answers.length;
      if (n < QUIZ_MIN) return false;
      if (n >= QUIZ_MAX) return true;
      return alive(errorsOf(state)).length === 1;
    }
    function next(state) {
      if (decided(state)) return null;
      var n = state.answers.length, used = {};
      state.answers.forEach(function (a) { used[a.id] = 1; });
      if (n < QUIZ_MIN) return QUESTIONS[n]; // 前 3 题：三种偏好各问一次
      // 追问：针对仍未排除的假设（不符次数少的优先），取一道还没问过的边界区分题
      var e = errorsOf(state), cand = alive(e);
      if (!cand.length) { var mn = Math.min(e.linear, e.floor, e.adversarial); cand = MODES.filter(function (mo) { return e[mo] === mn; }); }
      cand = cand.slice().sort(function (x, y) { return e[x] - e[y] || MODES.indexOf(x) - MODES.indexOf(y); });
      var order = cand.concat(MODES.filter(function (mo) { return cand.indexOf(mo) < 0; }));
      for (var i = 0; i < order.length; i++) for (var j = 0; j < QUESTIONS.length; j++) if (QUESTIONS[j].type === order[i] && !used[QUESTIONS[j].id]) return QUESTIONS[j];
      return null;
    }
    function answer(state, choice) {
      var qn = next(state);
      if (!qn) return state;
      var ch = choice === 'a' || choice === 'b' ? choice : 'unsure';
      return { answers: state.answers.concat([{ id: qn.id, choice: ch }]) };
    }
    function result(state) {
      if (!decided(state) && next(state)) return null;
      var e = errorsOf(state), live = alive(e), mode;
      if (live.length === 1) mode = live[0];
      else {
        var mn = Math.min(e.linear, e.floor, e.adversarial), tie = MODES.filter(function (mo) { return e[mo] === mn; });
        mode = tie[0];
        // 并列：按最后一次明确回答所支持的一方
        for (var i = state.answers.length - 1; i >= 0 && tie.length > 1; i--) {
          var a = state.answers[i], qn = byId[a.id];
          if (!qn || (a.choice !== 'a' && a.choice !== 'b')) continue;
          var sup = tie.filter(function (mo) { return qn[a.choice].modes.indexOf(mo) >= 0; });
          if (sup.length && sup.length < tie.length) { mode = sup[0]; break; }
        }
      }
      var asked = state.answers.length, inconsistent = asked > QUIZ_MIN;
      var unsure = state.answers.filter(function (a) { return a.choice === 'unsure'; }).length;
      return {
        mode: mode, title: MODE_TEXT[mode].title, explain: MODE_TEXT[mode].explain, sort: MODE_TEXT[mode].sort,
        asked: asked, inconsistent: inconsistent, unsure: unsure, errors: e, settled: live.length === 1,
        note: !inconsistent ? '' : live.length === 1
          ? '检测到 1 处选择存在权衡波动，已通过追问确认最终倾向（依据研究笔记 XXII 容错识别原理）。'
          : '多处选择存在权衡波动，追问后仍较接近；这里给出的是与你的回答最相符的一种，可以直接手动切换对比（依据研究笔记 XXII 容错识别原理）。'
      };
    }
    // 便捷执行：传入答案数组，或一个「看题作答」的函数 fn(question, index) → 'a' | 'b' | 'unsure'
    function run(answers) {
      var st = start(), i = 0, qn;
      while ((qn = next(st))) {
        var ch = typeof answers === 'function' ? answers(qn, i) : answers[i];
        if (ch == null) break;
        st = answer(st, ch); i++;
      }
      return result(st);
    }
    // 某种偏好的人如实作答时会选哪一项（自测与界面说明共用）
    function truthful(question, mode) { return question.a.modes.indexOf(mode) >= 0 ? 'a' : 'b'; }
    return { modes: MODES.slice(), questions: QUESTIONS, r: QUIZ_R, minQuestions: QUIZ_MIN, maxQuestions: QUIZ_MAX, start: start, next: next, answer: answer, result: result, errorsOf: errorsOf, run: run, truthful: truthful };
  }

  var API = { explainSurgery: explainSurgery, summarizeGraph: summarizeGraph, buildPlainReport: buildPlainReport, preferenceQuiz: preferenceQuiz, conclusionLines: conclusionLines, legacyView: legacyView, backupGroups: backupGroups, plainify: plainify, EY_SAMPLES: EY_SAMPLES, surgeryTitle: surgeryTitle, verdictOf: verdictOf, weightedNote: weightedNote, extractCycleSummary: extractCycleSummary, impactOf: impactOf, numbered: numbered, MODE_TEXT: MODE_TEXT };
  root.LAExplainer = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
