/* 逻辑审查器 · 数学引擎
 * 图模型：节点 = 命题 / 模块 / 门；边 dep -> node 表示「node 依赖 dep」。
 * 失效语义：从「全部正常」出发做单调失效传播（每个节点至多倒下一次，环路下必然终止）。
 *   AND：任一前驱失效即失效；OR：全部前驱失效才失效；无前驱的根节点只会被直接抽掉。
 * 非单调补丁：overrides（A 覆盖 B）使 B 在基线下「休眠」，A 失效时 B 复活，不参与 W(k)。
 */
(function (root) {
  'use strict';

  var EXACT_BUDGET = 60000;   // 精确组合搜索的子集数预算
  var MAX_K = 8;

  /* ---------- 图的规范化与编译 ---------- */
  // 节点名来自用户输入：一律用无原型字典，constructor / toString / __proto__ 都只是普通名字
  function dict() { return Object.create(null); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function str(x) { return x == null ? '' : String(x); }
  var RISKS = { high: 1, mid: 1, low: 1 };
  function cleanRisk(r) { return typeof r === 'string' && RISKS.hasOwnProperty(r) ? r : ''; }
  function blank(id) { return { id: id, label: id, gate: 'and', deps: [], target: false, risk: '', group: '', note: '', overrides: [], tag: '', virtual: false, via: null, imports: null, symInfo: null }; }

  function cleanSymMap(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var out = null;
    Object.keys(raw).forEach(function (k) {
      var list = [];
      arr(raw[k]).forEach(function (x) { if (x == null) return; x = String(x).trim(); if (x && list.indexOf(x) < 0) list.push(x); });
      if (list.length) { out = out || dict(); out[k] = list.sort(); }
    });
    return out;
  }
  function cleanSymInfo(si, seen) {
    if (!si || typeof si !== 'object' || Array.isArray(si)) return null;
    var pub = [];
    arr(si.pubNames).forEach(function (x) { if (x == null) return; x = String(x).trim(); if (x && pub.indexOf(x) < 0) pub.push(x); });
    var symDeps = cleanSymMap(si.symDeps);
    var rawExt = cleanSymMap(si.symExt), symExt = null;
    if (rawExt) Object.keys(rawExt).forEach(function (k) {
      var kept = seen ? rawExt[k].filter(function (id) { return !!seen[id]; }) : rawExt[k].slice();
      if (kept.length) { symExt = symExt || dict(); symExt[k] = kept; }
    });
    if (!pub.length && !si.hasStar && !symDeps && !symExt) return null;
    return { pubNames: pub.sort(), hasStar: !!si.hasStar, symDeps: symDeps, symExt: symExt };
  }

  function normalize(g) {
    g = g && typeof g === 'object' ? g : {};
    var seen = dict(), nodes = [], src = [];
    arr(g.nodes).forEach(function (n) {
      if (!n || typeof n !== 'object' || n.id == null) return;
      var id = String(n.id);
      if (seen[id]) return;
      var m = blank(id);
      m.label = str(n.label) || id; m.gate = n.gate === 'or' ? 'or' : 'and'; m.target = !!n.target;
      m.risk = cleanRisk(n.risk); m.group = str(n.group); m.note = str(n.note); m.tag = str(n.tag); m.virtual = !!n.virtual;
      m.overrides = arr(n.overrides).filter(function (o) { return o != null; }).map(String);
      seen[id] = m; nodes.push(m); src.push(n);
    });
    var rawVia = src.map(function (n) { return n.via && typeof n.via === 'object' && !Array.isArray(n.via) ? n.via : null; });
    var rawImp = src.map(function (n) { return n.imports && typeof n.imports === 'object' && !Array.isArray(n.imports) ? n.imports : null; });
    var rawSym = src.map(function (n) { return n.symInfo && typeof n.symInfo === 'object' && !Array.isArray(n.symInfo) ? n.symInfo : null; });
    src.forEach(function (n, k) {
      var m = nodes[k];
      arr(n.deps).forEach(function (d) {
        if (d == null) return;
        d = String(d);
        if (!seen[d]) { seen[d] = blank(d); nodes.push(seen[d]); }
        if (m.deps.indexOf(d) < 0) m.deps.push(d);
      });
    });
    nodes.forEach(function (n) {
      var uniq = [];
      n.overrides.forEach(function (o) { if (seen[o] && o !== n.id && uniq.indexOf(o) < 0) uniq.push(o); });
      n.overrides = uniq;
    });
    // via：「我经由转发枢纽 H 实际只用到这些子模块」（代码扫描产出，供 unbarrel 手术精确改接）
    rawVia.forEach(function (rv, k) {
      if (!rv) return;
      var m = nodes[k], out = null;
      Object.keys(rv).forEach(function (h) {
        if (m.deps.indexOf(h) < 0) return;
        var list = [];
        arr(rv[h]).forEach(function (x) { if (x == null) return; x = String(x); if (seen[x] && x !== m.id && x !== h && list.indexOf(x) < 0) list.push(x); });
        if (list.length) { out = out || dict(); out[h] = list; }
      });
      m.via = out;
    });
    // imports：「我从依赖文件 B 实际只借用了这几个具名符号」（代码扫描产出，供 extract 符号搬家手术）
    rawImp.forEach(function (ri, k) {
      if (!ri) return;
      var m = nodes[k], out = null;
      Object.keys(ri).forEach(function (h) {
        if (m.deps.indexOf(h) < 0) return;
        var list = [];
        arr(ri[h]).forEach(function (x) { if (x == null) return; x = String(x).trim(); if (x && list.indexOf(x) < 0) list.push(x); });
        if (list.length) { out = out || dict(); out[h] = list.sort(); }
      });
      m.imports = out;
    });
    // symInfo：「宿主文件的公开面与符号级同文件 / 跨文件依赖」（v1.8.1，用于过滤伪符号搬家）
    rawSym.forEach(function (rs, k) {
      if (!rs) return;
      nodes[k].symInfo = cleanSymInfo(rs, seen);
    });
    return { name: str(g.name), domain: cleanDomain(g.domain), nodes: nodes, explicitTargets: nodes.some(function (n) { return n.target; }) };
  }

  function cleanDomain(d) { return d === 'code' || d === 'logic' || d === 'workflow' ? d : ''; }
  function cloneVia(v) { if (!v) return null; var o = dict(); Object.keys(v).forEach(function (h) { o[h] = arr(v[h]).slice(); }); return o; }
  function cloneSymInfo(si) {
    if (!si) return null;
    return { pubNames: arr(si.pubNames).slice(), hasStar: !!si.hasStar, symDeps: cloneVia(si.symDeps), symExt: cloneVia(si.symExt) };
  }
  function cloneGraph(g) {
    return {
      name: g.name, domain: cleanDomain(g.domain), nodes: g.nodes.map(function (n) {
        return { id: n.id, label: n.label, gate: n.gate, deps: n.deps.slice(), target: n.target, risk: n.risk, group: n.group, note: n.note, overrides: (n.overrides || []).slice(), tag: n.tag, virtual: !!n.virtual, via: cloneVia(n.via), imports: cloneVia(n.imports), symInfo: cloneSymInfo(n.symInfo) };
      })
    };
  }

  function compile(g) {
    g = normalize(g);
    var N = g.nodes.length, idx = dict(), i, j;
    for (i = 0; i < N; i++) idx[g.nodes[i].id] = i;
    var deps = [], outs = [], isOr = new Uint8Array(N), dormant = new Uint8Array(N), overriders = [];
    for (i = 0; i < N; i++) { deps.push([]); outs.push([]); overriders.push([]); }
    var E = 0;
    for (i = 0; i < N; i++) {
      var n = g.nodes[i];
      isOr[i] = n.gate === 'or' && n.deps.length > 0 ? 1 : 0;
      for (j = 0; j < n.deps.length; j++) { var d = idx[n.deps[j]]; deps[i].push(d); outs[d].push(i); E++; }
    }
    for (i = 0; i < N; i++) g.nodes[i].overrides.forEach(function (o) { dormant[idx[o]] = 1; overriders[idx[o]].push(i); });
    // 目标：显式 [target]；否则取「没有任何下游的终端节点」
    var isTarget = new Uint8Array(N), anyT = false;
    for (i = 0; i < N; i++) if (g.nodes[i].target && !dormant[i]) { isTarget[i] = 1; anyT = true; }
    if (!anyT) for (i = 0; i < N; i++) if (!outs[i].length && !dormant[i] && (deps[i].length || N === 1)) { isTarget[i] = 1; anyT = true; }
    if (!anyT) for (i = 0; i < N; i++) if (!dormant[i]) isTarget[i] = 1;
    var targets = [];
    for (i = 0; i < N; i++) if (isTarget[i]) targets.push(i);
    // 可打击集合：除「受保护的终端输出」以外的全部活动节点
    var attackable = [];
    for (i = 0; i < N; i++) if (!dormant[i] && !g.nodes[i].virtual && !(isTarget[i] && outs[i].length === 0)) attackable.push(i);
    if (!attackable.length) for (i = 0; i < N; i++) if (!dormant[i]) attackable.push(i);
    var dormantList = [];
    for (i = 0; i < N; i++) if (dormant[i]) dormantList.push(i);
    var c = { g: g, N: N, E: E, idx: idx, dormantList: dormantList, awake: new Uint8Array(N), locked: new Uint8Array(N), paradox: [], deps: deps, outs: outs, isOr: isOr, dormant: dormant, overriders: overriders, isTarget: isTarget, targets: targets, T: targets.length, attackable: attackable, autoTargets: !g.explicitTargets };
    sccInfo(c);
    // 自相矛盾的覆盖关系（如「A ~> B」同时「A <- B」）：基线下就无法自洽，记录下来供界面提示
    if (dormantList.length) { killWave(c, []); c.paradox = dormantList.filter(function (i) { return c.locked[i]; }).map(function (i) { return g.nodes[i].id; }); }
    return c;
  }

  /* ---------- 失效传播 ---------- */
  // 单调核心：给定「哪些休眠节点已被唤醒」，从全部正常出发做一次失效波（每个节点至多倒下一次，必然终止）。
  function wave(c, removedIdx, dead, cnt, awake) {
    var N = c.N, i, q = [], h = 0, dl = c.dormantList;
    dead.fill(0); cnt.fill(0);
    for (i = 0; i < dl.length; i++) if (!awake || !awake[dl[i]]) { dead[dl[i]] = 1; q.push(dl[i]); } // 仍被覆盖的条文不生效
    for (i = 0; i < removedIdx.length; i++) { var r = removedIdx[i]; if (!dead[r]) { dead[r] = 1; q.push(r); } }
    while (h < q.length) {
      var u = q[h++], o = c.outs[u];
      for (i = 0; i < o.length; i++) {
        var v = o[i];
        if (dead[v]) continue;
        if (c.isOr[v]) { cnt[v]++; if (cnt[v] >= c.deps[v].length) { dead[v] = 1; q.push(v); } }
        else { dead[v] = 1; q.push(v); }
      }
    }
    return dead;
  }
  // removedIdx: 下标数组。返回 Uint8Array dead（1 = 失效）。
  // 含非单调覆盖时：覆盖者全部失效的休眠节点被唤醒，并且**整张图重新传播**（复活的旧法能重新撑起下游）。
  // 终止性：内层唤醒集只增不减（至多 D 轮）；若唤醒反过来救活了它的覆盖者（悖论），把该节点永久锁回休眠再重算，
  // 锁定集同样只增不减 —— 总轮数 ≤ D²，绝不振荡。结果留在 c.awake / c.locked。
  function killWave(c, removedIdx, deadBuf, cntBuf) {
    var N = c.N, dead = deadBuf || new Uint8Array(N), cnt = cntBuf || new Int32Array(N);
    var dl = c.dormantList, D = dl.length, i, j;
    if (!D) return wave(c, removedIdx, dead, cnt, null);
    var awake = c.awake, locked = c.locked, isRm = new Uint8Array(N);
    for (i = 0; i < removedIdx.length; i++) isRm[removedIdx[i]] = 1;
    locked.fill(0);
    for (;;) {
      awake.fill(0);
      for (;;) {
        wave(c, removedIdx, dead, cnt, awake);
        var grew = false;
        for (i = 0; i < D; i++) {
          var x = dl[i];
          if (awake[x] || locked[x] || isRm[x]) continue;
          var ov = c.overriders[x], down = true;
          for (j = 0; j < ov.length; j++) if (!dead[ov[j]]) { down = false; break; }
          if (down) { awake[x] = 1; grew = true; }
        }
        if (!grew) break;
      }
      var bad = false;
      for (i = 0; i < D; i++) {
        var y = dl[i];
        if (!awake[y]) continue;
        var oy = c.overriders[y];
        for (j = 0; j < oy.length; j++) if (!dead[oy[j]]) { locked[y] = 1; bad = true; break; }
      }
      if (!bad) return dead;
    }
  }

  function simulate(c, removedIds) {
    var rm = [], isRm = new Uint8Array(c.N), i;
    (removedIds || []).forEach(function (id) { var k = c.idx[id]; if (k != null && !isRm[k]) { isRm[k] = 1; rm.push(k); } });
    var dead = killWave(c, rm);
    // 复活 = 被唤醒且自身前驱也满足（killWave 已把它的下游按复活后的状态重新传播）
    var revived = [];
    for (i = 0; i < c.N; i++) if (c.dormant[i] && c.awake[i] && !dead[i]) revived.push(i);
    var status = dict(), deadNodes = 0, active = 0, lost = [], kept = [];
    for (i = 0; i < c.N; i++) {
      var id = c.g.nodes[i].id;
      if (c.dormant[i]) { status[id] = revived.indexOf(i) >= 0 ? 'revived' : 'dormant'; continue; }
      active++;
      if (isRm[i]) { status[id] = 'removed'; deadNodes++; }
      else if (dead[i]) { status[id] = 'dead'; deadNodes++; }
      else status[id] = 'ok';
    }
    c.targets.forEach(function (t) { (dead[t] ? lost : kept).push(c.g.nodes[t].id); });
    // 传播波次（用于动画）：按失效层级
    var wv = dict(), lvl = rm.slice(), seenW = new Uint8Array(c.N), w = 0;
    rm.forEach(function (r) { seenW[r] = 1; });
    while (lvl.length) {
      var nxt = [];
      lvl.forEach(function (u) { wv[c.g.nodes[u].id] = w; c.outs[u].forEach(function (v) { if (dead[v] && !seenW[v] && !c.dormant[v]) { seenW[v] = 1; nxt.push(v); } }); });
      lvl = nxt; w++;
    }
    return {
      status: status, wave: wv, deadNodes: deadNodes, activeNodes: active, removedCount: rm.length,
      lostTargets: lost, keptTargets: kept, T: c.T,
      lostFrac: c.T ? lost.length / c.T : 0, nodeFrac: active ? deadNodes / active : 0,
      revived: revived.map(function (i) { return c.g.nodes[i].id; }),
      paradox: c.paradox.slice()
    };
  }

  /* ---------- SCC（迭代版 Tarjan，深图不爆栈） ---------- */
  function sccInfo(c) {
    var N = c.N, index = new Int32Array(N).fill(-1), low = new Int32Array(N), on = new Uint8Array(N), comp = new Int32Array(N).fill(-1);
    var st = [], counter = 0, nc = 0, comps = [];
    for (var s = 0; s < N; s++) {
      if (index[s] >= 0) continue;
      var call = [[s, 0]];
      index[s] = low[s] = counter++; st.push(s); on[s] = 1;
      while (call.length) {
        var fr = call[call.length - 1], v = fr[0], d = c.deps[v];
        if (fr[1] < d.length) {
          var w = d[fr[1]++];
          if (index[w] < 0) { index[w] = low[w] = counter++; st.push(w); on[w] = 1; call.push([w, 0]); }
          else if (on[w] && index[w] < low[v]) low[v] = index[w];
        } else {
          if (low[v] === index[v]) {
            var m = [], x;
            do { x = st.pop(); on[x] = 0; comp[x] = nc; m.push(x); } while (x !== v);
            comps.push(m); nc++;
          }
          call.pop();
          if (call.length) { var p = call[call.length - 1][0]; if (low[v] < low[p]) low[p] = low[v]; }
        }
      }
    }
    var cyclic = [], inCycle = new Uint8Array(N);
    comps.forEach(function (m, ci) {
      var cyc = m.length > 1 || c.deps[m[0]].indexOf(m[0]) >= 0;
      if (cyc) { cyclic.push(ci); m.forEach(function (x) { inCycle[x] = 1; }); }
    });
    // Tarjan 的出栈顺序即「前驱在前」的拓扑序（因为沿 deps 方向搜索）
    var layer = new Int32Array(nc), tree = new Float64Array(nc);
    for (var ci = 0; ci < nc; ci++) {
      var L = 0, tsum = comps[ci].length;
      comps[ci].forEach(function (v) {
        c.deps[v].forEach(function (d) { var cd = comp[d]; if (cd !== ci) { if (layer[cd] + 1 > L) L = layer[cd] + 1; tsum += tree[cd]; } });
      });
      layer[ci] = L; tree[ci] = tsum;
    }
    var feedback = 0;
    for (var i = 0; i < N; i++) c.deps[i].forEach(function (d) { if (comp[d] === comp[i] && inCycle[i]) feedback++; });
    c.comp = comp; c.comps = comps; c.cyclic = cyclic; c.inCycle = inCycle; c.layer = layer; c.tree = tree; c.feedbackEdges = feedback;
    return c;
  }

  /* ---------- 基础体检指标 ---------- */
  function metrics(c) {
    var i, depth = 0;
    for (i = 0; i < c.layer.length; i++) if (c.layer[i] > depth) depth = c.layer[i];
    // DAG 展开树：把每个目标的依赖锥完全展开（共享子结构重复计数）与实际 DAG 规模之比
    var treeSize = 0, reach = new Uint8Array(c.N), stack = [];
    c.targets.forEach(function (t) { treeSize += c.tree[c.comp[t]]; if (!reach[t]) { reach[t] = 1; stack.push(t); } });
    var dagSize = 0;
    while (stack.length) { var u = stack.pop(); dagSize++; c.deps[u].forEach(function (d) { if (!reach[d]) { reach[d] = 1; stack.push(d); } }); }
    var cycNodes = 0; for (i = 0; i < c.N; i++) cycNodes += c.inCycle[i];
    var roots = 0, ors = 0, dorm = 0;
    for (i = 0; i < c.N; i++) { if (!c.deps[i].length) roots++; if (c.isOr[i]) ors++; if (c.dormant[i]) dorm++; }
    return {
      nodes: c.N, edges: c.E, sccCount: c.cyclic.length, cycNodes: cycNodes, depth: depth,
      treeSize: treeSize, dagSize: dagSize,
      reuse: dagSize ? treeSize / dagSize : 1,                      // 展开倍数（×）
      compression: treeSize > 0 ? 1 - dagSize / treeSize : 0,       // 压缩率
      selfRef: c.E ? c.feedbackEdges / c.E : 0,                     // 落在循环内的依赖边占比（兼容字段名）
      feedbackEdges: c.feedbackEdges, roots: roots, orGates: ors, targets: c.T, dormant: dorm
    };
  }

  /* ---------- 单点爆炸半径 ---------- */
  function blastAll(c) {
    var res = [], dead = new Uint8Array(c.N), cnt = new Int32Array(c.N), killT = [];
    for (var i = 0; i < c.N; i++) {
      if (c.dormant[i]) { killT.push(null); continue; }
      killWave(c, [i], dead, cnt);
      var nd = 0, nt = 0, set = new Uint8Array(c.N);
      for (var j = 0; j < c.N; j++) if (dead[j] && !c.dormant[j]) { nd++; set[j] = 1; if (c.isTarget[j]) nt++; }
      killT.push(set);
      res.push({ id: c.g.nodes[i].id, i: i, nodes: nd, targets: nt, frac: c.T ? nt / c.T : 0, attackable: c.attackable.indexOf(i) >= 0 });
    }
    res.sort(function (a, b) { return b.targets - a.targets || b.nodes - a.nodes || a.i - b.i; });
    c.killSet = killT;
    return res;
  }

  /* ---------- 最坏 k 点打击 W(k) ---------- */
  function binom(n, k) { if (k > n) return 0; var r = 1; for (var i = 1; i <= k; i++) { r = r * (n - k + i) / i; if (r > 1e15) return Infinity; } return Math.round(r); }

  function survivors(c, set, dead, cnt) {
    killWave(c, set, dead, cnt);
    var s = 0, t = c.targets;
    for (var i = 0; i < t.length; i++) if (!dead[t[i]]) s++;
    return s;
  }

  // 候选生成上限的如实登记（审查修复）：每个生成器因名额上限而【没有生成 / 没有重算】的候选数，按上限名累加到 c._caps。
  // surgeries() 汇总成 result.caps，diagnose 据此把「有限候选搜索」与「全部候选都算过」分开，不把前者说成全局结论。
  function capNote(c, name, n) { if (n > 0 && c && c._caps) c._caps[name] = (c._caps[name] || 0) + n; }
  function exactWorst(c, k, dead, cnt) {
    var A = c.attackable, n = A.length, best = Infinity, bestSet = null, comb = [], set = new Array(k), i;
    for (i = 0; i < k; i++) comb.push(i);
    while (true) {
      for (i = 0; i < k; i++) set[i] = A[comb[i]];
      var s = survivors(c, set, dead, cnt);
      if (s < best) { best = s; bestSet = set.slice(); if (best === 0) break; }
      i = k - 1;
      while (i >= 0 && comb[i] === n - k + i) i--;
      if (i < 0) break;
      comb[i]++;
      for (var j = i + 1; j < k; j++) comb[j] = comb[j - 1] + 1;
    }
    return { surv: best, set: bestSet };
  }

  function heuristicWorst(c, k, dead, cnt, seedSet) {
    var A = c.attackable, cur = [], used = new Uint8Array(c.N), i, j;
    // 贪心：可从上一档 k-1 的攻击集起步
    if (seedSet && seedSet.length < k) seedSet.forEach(function (x) { cur.push(x); used[x] = 1; });
    while (cur.length < k) {
      var bs = Infinity, bi = -1;
      for (i = 0; i < A.length; i++) {
        if (used[A[i]]) continue;
        cur.push(A[i]);
        var s = survivors(c, cur, dead, cnt);
        cur.pop();
        if (s < bs) { bs = s; bi = A[i]; }
      }
      if (bi < 0) break;
      cur.push(bi); used[bi] = 1;
    }
    var best = survivors(c, cur, dead, cnt), improved = true, rounds = 0;
    // 1-swap 局部交换
    while (improved && best > 0 && rounds < 6) {
      improved = false; rounds++;
      for (i = 0; i < cur.length && !improved; i++) {
        var old = cur[i];
        for (j = 0; j < A.length; j++) {
          if (used[A[j]]) continue;
          cur[i] = A[j];
          var s2 = survivors(c, cur, dead, cnt);
          if (s2 < best) { best = s2; used[old] = 0; used[A[j]] = 1; improved = true; break; }
        }
        if (!improved) cur[i] = old;
      }
    }
    return { surv: best, set: cur.slice() };
  }

  function wCurve(c, opts) {
    opts = opts || {};
    var budget = opts.budget || EXACT_BUDGET, A = c.attackable, T = c.T;
    var kmax = Math.min(opts.maxK || MAX_K, A.length);
    var dead = new Uint8Array(c.N), cnt = new Int32Array(c.N);
    var pts = [{ k: 0, surv: T, w: T ? 1 : 0, exact: true, set: [] }], prev = [];
    for (var k = 1; k <= kmax; k++) {
      var r, exact = false;
      if (pts[k - 1].surv === 0) { r = { surv: 0, set: prev.slice() }; exact = pts[k - 1].exact; }
      else {
        if (binom(A.length, k) <= budget) { r = exactWorst(c, k, dead, cnt); exact = true; }
        else r = heuristicWorst(c, k, dead, cnt, prev);
        // W(k) 定义为「至多 k 刀」的最坏情形：不会高于 W(k-1)（非单调覆盖下多抽一刀可能反而救活目标）
        if (r.surv > pts[k - 1].surv) { r = { surv: pts[k - 1].surv, set: prev.slice() }; exact = exact && pts[k - 1].exact; }
      }
      prev = r.set;
      pts.push({ k: k, surv: r.surv, w: T ? r.surv / T : 0, exact: exact, set: r.set.map(function (i) { return c.g.nodes[i].id; }) });
    }
    return { points: pts, T: T, attackable: A.length, anyApprox: pts.some(function (p) { return !p.exact; }), nonMonotone: c.dormantList.length > 0 };
  }

  /* ---------- 三种偏好下的评分 ---------- */
  function hash32(str, seed) {
    var h = 2166136261 ^ seed;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  var RISK_P = { high: 0.25, mid: 0.10, low: 0.03 };
  // 线性期望：各可打击节点独立随机失效（按 risk 标签定概率），期望保住的目标占比。
  // 采样用「节点名 + 轮次」做种子：同名节点在手术前后经历相同的坏运气（公共随机数），对比无噪声偏差。
  // v1.3（研究笔记 XXI）：opts.correlated = true 时，在独立故障之外叠加「同组共因冲击」——
  // 每个含 ≥ 2 个可打击节点的分组（group）每轮以 12% 概率整组同时失效；无分组节点仍只有单点独立故障。
  // 冲击种子用「分组名 + 轮次」，与节点种子互不相干且固定：同一张图反复计算结果逐位相同，手术前后同组经历同样的坏运气。
  var GROUP_SHOCK_P = 0.12, SHOCK_SEED = 0x21c0ffee;
  function shockGroups(c) {
    var by = dict(), out = [];
    c.attackable.forEach(function (i) { var g = c.g.nodes[i].group; if (g) (by[g] = by[g] || []).push(i); });
    Object.keys(by).sort().forEach(function (g) { if (by[g].length >= 2) out.push({ name: g, members: by[g] }); });
    return out;
  }
  function expectedSurvival(c, samples, opts) {
    if (samples && typeof samples === 'object') { opts = samples; samples = 0; }
    samples = samples > 0 ? Math.floor(samples) : 1500;
    var A = c.attackable, T = c.T, dead = new Uint8Array(c.N), cnt = new Int32Array(c.N), sum = 0;
    if (!T) return 0;
    var p = A.map(function (i) { var n = c.g.nodes[i]; return RISK_P[n.risk] || RISK_P.mid; });
    var ids = A.map(function (i) { return c.g.nodes[i].id; });
    var shocks = opts && opts.correlated ? shockGroups(c) : [], hit = shocks.length ? new Uint8Array(c.N) : null;
    for (var s = 0; s < samples; s++) {
      var set = [], j;
      if (hit) {
        hit.fill(0);
        for (var q = 0; q < shocks.length; q++) if (hash32('\u0000group:' + shocks[q].name, s ^ SHOCK_SEED) < GROUP_SHOCK_P) shocks[q].members.forEach(function (i) { hit[i] = 1; });
        for (j = 0; j < A.length; j++) if (hit[A[j]] || hash32(ids[j], s) < p[j]) set.push(A[j]);
      } else for (j = 0; j < A.length; j++) if (hash32(ids[j], s) < p[j]) set.push(A[j]);
      sum += survivors(c, set, dead, cnt);
    }
    return sum / samples / T;
  }
  // v1.4：随机均值 E[Y] 的【精确值】（不抽样）。模型与 expectedSurvival 完全相同：各可打击节点按 risk 独立失效，
  // correlated 时每个含 ≥ 2 个可打击节点的分组再以 GROUP_SHOCK_P 概率整组失效。
  // 算法：E[Y] = (1/T) Σ_t P(目标 t 存活)。纯单调图里 t 的死活只取决于它的祖先锥内的可打击节点（及波及锥内节点的分组冲击），
  // 对这些随机变量的全部取值逐一枚举、按概率加权；含非单调覆盖（~>）的图不做锥分解，直接对全部可打击节点枚举。
  // 枚举总量超过 EY_EXACT_BUDGET 时返回 null ——「算不出精确值」，调用方不得拿抽样估计顶替它去发无损认证。
  var EY_EXACT_BUDGET = 1 << 17;
  function expectedExact(c, opts) {
    var T = c.T, A = c.attackable;
    if (!T) return 0;
    var shocks = opts && opts.correlated ? shockGroups(c) : [], budget = (opts && opts.budget) || EY_EXACT_BUDGET;
    var pr = new Float64Array(c.N), isAtk = new Uint8Array(c.N), plans = [], by = dict(), cost = 0, i;
    A.forEach(function (x) { pr[x] = RISK_P[c.g.nodes[x].risk] || RISK_P.mid; isAtk[x] = 1; });
    if (c.dormantList.length) plans.push({ vars: A.slice(), targets: c.targets.slice() });
    else c.targets.forEach(function (t) {
      var cone = reachSet(c, t), vars = [];
      for (var x = 0; x < c.N; x++) if (cone[x] && isAtk[x]) vars.push(x);
      var key = vars.join(',');
      if (!by[key]) { by[key] = { vars: vars, targets: [] }; plans.push(by[key]); }
      by[key].targets.push(t);
    });
    for (i = 0; i < plans.length; i++) {
      var pl = plans[i], inV = new Uint8Array(c.N);
      pl.vars.forEach(function (x) { inV[x] = 1; });
      pl.shocks = shocks.map(function (g) { return g.members.filter(function (x) { return inV[x]; }); }).filter(function (m) { return m.length; });
      pl.bits = pl.vars.length + pl.shocks.length;
      if (pl.bits > 24) return null;
      cost += Math.pow(2, pl.bits);
      if (cost > budget) return null;
    }
    var dead = new Uint8Array(c.N), cnt = new Int32Array(c.N), hit = new Uint8Array(c.N), total = 0;
    plans.forEach(function (pl) {
      var nv = pl.vars.length, ns = pl.shocks.length, lim = Math.pow(2, pl.bits), acc = 0;
      for (var mask = 0; mask < lim; mask++) {
        var prob = 1, set = [], j, q;
        hit.fill(0);
        for (q = 0; q < ns; q++) { if (mask & (1 << (nv + q))) { prob *= GROUP_SHOCK_P; pl.shocks[q].forEach(function (x) { hit[x] = 1; }); } else prob *= 1 - GROUP_SHOCK_P; }
        for (j = 0; j < nv; j++) { var x = pl.vars[j]; if (mask & (1 << j)) { prob *= pr[x]; hit[x] = 1; } else prob *= 1 - pr[x]; }
        for (j = 0; j < nv; j++) if (hit[pl.vars[j]]) set.push(pl.vars[j]);
        killWave(c, set, dead, cnt);
        var alive = 0;
        for (j = 0; j < pl.targets.length; j++) if (!dead[pl.targets[j]]) alive++;
        acc += prob * alive;
      }
      total += acc;
    });
    return total / T;
  }
  // v1.4 审查修复（P0）：E[Y] 的【有理数精确值】。浮点版 expectedExact() 只用于展示 / 对账，带舍入误差，
  // 拿它配一个固定容差（旧实现 after >= before - 1e-12）去判「没下降」会把真实但极小的损失吞掉——
  // 例：九个 risk:low 的 OR 备用路同时失效的概率只有 0.03^9 ≈ 2×10^-14，术后 E[Y] 真的降了，却低于容差而被发证。
  // 这里把故障模型里的每个概率都写成百分之几的整数（RISK_P 与 GROUP_SHOCK_P 都恰好是 1/100 的整数倍；不是就拒算），
  // 用 BigInt 逐情形累加：E[Y] = num / den，num、den 都是整数，没有任何舍入。认证只认 cmpQ() 的符号（严格比较、零容差）。
  // 算不出（超出枚举预算 / 运行环境没有 BigInt / 概率不是 1/100 的整数倍）返回 null ——调用方只能记「未决」，不得改用浮点比较顶替。
  function pctInt(x) { var n = Math.round(x * 100); return n > 0 && n < 100 && Math.abs(n / 100 - x) < 1e-15 ? n : -1; }
  // 节点自身失效率（整数百分数）：缺省按 risk 标签；fp（v1.6，按节点名的覆盖表）里登记了 0..100 的整数就用它。不合法返回 -1。
  function effPct(n, fp) {
    if (fp && Object.prototype.hasOwnProperty.call(fp, n.id)) { var v = fp[n.id]; return typeof v === 'number' && v >= 0 && v <= 100 && Math.floor(v) === v ? v : -1; }
    return pctInt(RISK_P[n.risk] || RISK_P.mid);
  }
  function expectedExactQ(c, opts) {
    if (typeof BigInt !== 'function') return null;
    var B = BigInt, ZERO = B(0), ONE = B(1), HUND = B(100), T = c.T, A = c.attackable;
    if (!T) return { num: ZERO, den: ONE, value: 0 };
    var shocks = opts && opts.correlated ? shockGroups(c) : [], budget = (opts && opts.budget) || EY_EXACT_BUDGET;
    var pi = new Int32Array(c.N), isAtk = new Uint8Array(c.N), plans = [], by = dict(), cost = 0, i, bad = false, gp = pctInt(GROUP_SHOCK_P), maxBits = 0;
    // v1.6（研究笔记 XXV）：两个只供保权入口拆分核验使用的可选参数，缺省时行为与 v1.4 / v1.5 逐位相同——
    //   opts.weights / opts.weightSum：每个目标的整数权重（按节点下标）与总权重；E[Y] = Σ 权重·P(目标存活) / 总权重。
    //   opts.failPct：按节点名指定自身失效率（0..100 的整数百分数，可取 0 = 绝不自身失效），覆盖 risk 标签的默认值。
    var wt = opts && opts.weights ? opts.weights : null, fp = opts && opts.failPct ? opts.failPct : null;
    A.forEach(function (x) { pi[x] = effPct(c.g.nodes[x], fp); if (pi[x] < 0) bad = true; isAtk[x] = 1; });
    if (bad || (shocks.length && gp < 0)) return null;
    if (c.dormantList.length) plans.push({ vars: A.slice(), targets: c.targets.slice() });
    else c.targets.forEach(function (t) {
      var cone = reachSet(c, t), vars = [];
      for (var x = 0; x < c.N; x++) if (cone[x] && isAtk[x]) vars.push(x);
      var key = vars.join(',');
      if (!by[key]) { by[key] = { vars: vars, targets: [] }; plans.push(by[key]); }
      by[key].targets.push(t);
    });
    for (i = 0; i < plans.length; i++) {
      var pl = plans[i], inV = new Uint8Array(c.N);
      pl.vars.forEach(function (x) { inV[x] = 1; });
      pl.shocks = shocks.map(function (g) { return g.members.filter(function (x) { return inV[x]; }); }).filter(function (m) { return m.length; });
      pl.bits = pl.vars.length + pl.shocks.length;
      if (pl.bits > 24) return null;
      cost += Math.pow(2, pl.bits);
      if (cost > budget) return null;
      if (pl.bits > maxBits) maxBits = pl.bits;
    }
    var dead = new Uint8Array(c.N), cnt = new Int32Array(c.N), hit = new Uint8Array(c.N), small = [ZERO, ONE], num = ZERO;
    var pow100 = function (n) { var r = ONE; while (n-- > 0) r *= HUND; return r; };
    plans.forEach(function (pl) {
      var nv = pl.vars.length, ns = pl.shocks.length, bits = pl.bits, on = new Uint8Array(bits), w1 = [], w0 = [], acc = ZERO, j;
      for (j = 0; j < nv; j++) { w1.push(B(pi[pl.vars[j]])); w0.push(B(100 - pi[pl.vars[j]])); }
      for (j = 0; j < ns; j++) { w1.push(B(gp)); w0.push(B(100 - gp)); }
      // 深度优先枚举全部 2^bits 种情形；prob 是该情形概率的分子（分母恒为 100^bits）
      var rec = function (d, prob) {
        if (fp && prob === ZERO) return;
        if (d < bits) { on[d] = 0; rec(d + 1, prob * w0[d]); on[d] = 1; rec(d + 1, prob * w1[d]); return; }
        var set = [], q, alive = 0;
        hit.fill(0);
        for (q = 0; q < ns; q++) if (on[nv + q]) pl.shocks[q].forEach(function (x) { hit[x] = 1; });
        for (q = 0; q < nv; q++) if (on[q]) hit[pl.vars[q]] = 1;
        for (q = 0; q < nv; q++) if (hit[pl.vars[q]]) set.push(pl.vars[q]);
        killWave(c, set, dead, cnt);
        for (q = 0; q < pl.targets.length; q++) if (!dead[pl.targets[q]]) alive += wt ? wt[pl.targets[q]] : 1;
        if (alive) { while (small.length <= alive) small.push(B(small.length)); acc += prob * small[alive]; }
      };
      rec(0, ONE);
      num += acc * pow100(maxBits - bits);
    });
    var den = pow100(maxBits) * B(wt ? opts.weightSum : T), SC = B(1e15);
    // value：仅供展示的浮点近似（先做整数除法取 15 位小数，再转成 Number）；任何认证判断都不得使用它
    return { num: num, den: den, value: Number(num * SC / den) / 1e15 };
  }
  // 两个精确 E[Y] 的严格比较（交叉相乘，纯整数运算）：a > b 返回 1，a < b 返回 -1，相等返回 0。
  function cmpQ(a, b) { var l = a.num * b.den, r = b.num * a.den; return l > r ? 1 : l < r ? -1 : 0; }
  // v1.4：「W(k) 逐档不降」的枚举证明（b = 术前曲线，a = 术后曲线），对【所有】k 负责，不只是画出来的那几档：
  //   · 术前显示值永远是真值的上界（启发式找到的攻击集合是真实可行的攻击），W 又随 k 单调不升，
  //     所以 bp[min(k, nb)] 是术前第 k 档真值的上界；术前某档已精确为 0 时，该档及之后术前真值都是 0，术后不可能更差。
  //   · 术后第 k 档必须是精确枚举的真值且不低于上述上界；曲线画完之后的档位：术后已枚举到全部可打击节点时沿用最后一档
  //     （「至多 k 刀」再多也打不出新花样），否则只有术前已精确跌到 0 才算有着落。
  //   strict：存在某一档，术后精确真值严格高于术前上界（⇒ 严格高于术前真值）。
  // 任何一档靠的是启发式上界，noWorse 就是 false——两条估算曲线之间的「改善」不是证据。
  // 审查修复：图里有非单调覆盖（~>，曲线带 nonMonotone 标记）时，多抽一刀可能把休眠节点唤醒、反而救活目标，
  // 「某档已是 0 ⇒ 之后的档位不用看」这条捷径不再使用：对全部有效预算 k = 0..maxK 一档不落地逐档校验
  // 「术后是精确枚举的真值，且 after ≥ before」（W(k) 的定义是「至多 k 个节点」的最坏情形，见 wCurve）。maxK 之外的档位沿用上面的着落规则。
  function curveProof(b, a) {
    var bp = b.points, ap = a.points, nb = bp.length - 1, na = ap.length - 1, aFull = na >= a.attackable, K = Math.max(nb, na), ok = true, strict = false;
    var full = !!(b.nonMonotone || a.nonMonotone);
    for (var k = full ? 0 : 1; k <= K; k++) {
      var B = bp[Math.min(k, nb)], A = k <= na ? ap[k] : (aFull ? ap[na] : null);
      if (A && A.exact && A.w > B.w + 1e-9) strict = true;
      if (!full && B.exact && B.surv === 0) continue;
      if (!(A && A.exact && A.w >= B.w - 1e-9)) ok = false;
    }
    if (!aFull && !(bp[nb].exact && bp[nb].surv === 0)) ok = false;
    return { noWorse: ok, strict: strict, full: full, checked: K + (full ? 1 : 0) };
  }
  // min-margin 凹保底余量：相对「每刀至多带走一个目标」的理想分仓线 I(k)=max(0,1-k/T)，取最差一档的余量。
  // 它是若干线性函数的 min（凹），能选中线性加权永远选不中的帕累托折中曲线。
  function minMargin(curve) {
    var T = curve.T, m = Infinity, at = 0;
    for (var k = 1; k < curve.points.length; k++) {
      var ideal = Math.max(0, 1 - k / Math.max(T, 1));
      var d = curve.points[k].w - ideal;
      if (d < m) { m = d; at = k; }
    }
    if (m === Infinity) m = 0;
    return { value: m, at: at };
  }
  function score(c, curve, mode, k) {
    if (mode === 'floor') return minMargin(curve).value;
    if (mode === 'adversarial') { var p = curve.points[Math.min(k || 1, curve.points.length - 1)]; return p ? p.w : 0; }
    return expectedSurvival(c);
  }

  /* ---------- 假冗余（共因单点）探测 ---------- */
  function falseRedundancy(c, blast) {
    if (!c.killSet) blastAll(c);
    var out = [];
    for (var v = 0; v < c.N; v++) {
      if (!c.isOr[v] || c.deps[v].length < 2 || c.dormant[v]) continue;
      var culprits = [];
      for (var x = 0; x < c.N; x++) {
        if (x === v || !c.killSet[x]) continue;
        if (c.killSet[x][v]) culprits.push(x);
      }
      if (!culprits.length) continue;
      // 最贴近的共因：爆炸半径最小的那个支配点
      culprits.sort(function (a, b) { return count(c.killSet[a]) - count(c.killSet[b]); });
      out.push({
        or: c.g.nodes[v].id, dominator: c.g.nodes[culprits[0]].id,
        allDominators: culprits.map(function (i) { return c.g.nodes[i].id; }),
        branches: c.deps[v].map(function (i) { return c.g.nodes[i].id; })
      });
    }
    return out;
  }
  function count(u8) { var s = 0; for (var i = 0; i < u8.length; i++) s += u8[i]; return s; }

  /* ---------- 手术候选生成 ---------- */
  function byId(g) { var m = dict(); g.nodes.forEach(function (n) { m[n.id] = n; }); return m; }
  function freshId(m, base) { var id = base, i = 2; while (m[id]) id = base + i++; return id; }

  // 1. 最小解环切口
  function cycleCuts(c) {
    if (!c.cyclic.length) return [];
    var edges = [];
    for (var i = 0; i < c.N; i++) if (c.inCycle[i]) c.deps[i].forEach(function (d) { if (c.comp[d] === c.comp[i]) edges.push([i, d]); });
    function cut(list) {
      var g = cloneGraph(c.g);
      list.forEach(function (e) { var n = g.nodes[e[0]], id = c.g.nodes[e[1]].id; n.deps = n.deps.filter(function (x) { return x !== id; }); });
      return g;
    }
    function fmt(list) { return list.map(function (e) { return { from: c.g.nodes[e[1]].id, to: c.g.nodes[e[0]].id }; }); }
    // 度量：先看还有多少节点困在环里，再看环的个数
    function measure(g) { var cc = compile(g), n = 0; for (var q = 0; q < cc.N; q++) n += cc.inCycle[q]; return { nodes: n, count: cc.cyclic.length, c: cc }; }
    function better(x, y) { return x.nodes < y.nodes || (x.nodes === y.nodes && x.count < y.count); }
    var cands = [], base = c.cyclic.length, baseNodes = 0, i2, j2;
    for (i2 = 0; i2 < c.N; i2++) baseNodes += c.inCycle[i2];
    var singles = edges.map(function (e) { var g = cut([e]); return { e: [e], g: g, m: measure(g) }; });
    // 同等解环效果下，优先剪「AND 节点的入边」：这类剪边在纯单调图上数学无损（见 monotoneCut）
    singles.sort(function (x, y) { return x.m.nodes - y.m.nodes || x.m.count - y.m.count || c.isOr[x.e[0][0]] - c.isOr[y.e[0][0]]; });
    var zero = singles.filter(function (s) { return s.m.nodes === 0; });
    if (zero.length) { capNote(c, 'CYCLE_CAP', zero.length - 4); cands = zero.slice(0, 4); }
    else if (edges.length <= 70) {
      var bestM = singles[0].m, pairs = [];
      for (i2 = 0; i2 < edges.length; i2++) for (j2 = i2 + 1; j2 < edges.length; j2++) {
        var g2 = cut([edges[i2], edges[j2]]), m2 = measure(g2);
        if (better(m2, bestM)) { bestM = m2; pairs = []; }
        if (m2.nodes === bestM.nodes && m2.count === bestM.count && pairs.length < 4 && bestM !== singles[0].m) pairs.push({ e: [edges[i2], edges[j2]], g: g2, m: m2 });
      }
      cands = pairs.length ? pairs : singles.slice(0, 3);
    } else {
      // 大环：贪心取两刀
      var first = singles[0], c1 = first.m.c, e2 = [], bestS = null;
      for (i2 = 0; i2 < c1.N; i2++) if (c1.inCycle[i2]) c1.deps[i2].forEach(function (d) { if (c1.comp[d] === c1.comp[i2]) e2.push([i2, d]); });
      capNote(c, 'CYCLE_CAP', e2.length - 240);
      e2.slice(0, 240).forEach(function (e) {
        var g3 = cloneGraph(first.g), id = c1.g.nodes[e[1]].id; g3.nodes[e[0]].deps = g3.nodes[e[0]].deps.filter(function (x) { return x !== id; });
        var m3 = measure(g3);
        if (better(m3, bestS ? bestS.m : first.m)) bestS = { e: first.e.concat([[c.idx[c1.g.nodes[e[0]].id], c.idx[c1.g.nodes[e[1]].id]]]), g: g3, m: m3 };
      });
      cands = [bestS || first];
    }
    return cands.map(function (s) {
      return { kind: 'cycle', cuts: fmt(s.e), graph: s.g, cyclesBefore: base, cyclesAfter: s.m.count, cycNodesBefore: baseNodes, cycNodesAfter: s.m.nodes };
    });
  }

  // 2a. 入口按分组拆仓
  function splitCandidates(c) {
    var out = [], down = downstreamTargets(c);
    for (var v = 0; v < c.N; v++) {
      if (c.isOr[v] || c.deps[v].length < 3 || c.dormant[v]) continue;
      var groups = dict(), shared = [];
      c.deps[v].forEach(function (d) { var g = c.g.nodes[d].group; if (g) (groups[g] = groups[g] || []).push(d); else shared.push(d); });
      var gs = Object.keys(groups);
      if (gs.length < 2) continue;
      // 下游里必须至少有一个能按组对号入座，或者 v 自己就是终端目标
      var outsG = c.outs[v].filter(function (o) { return groups[c.g.nodes[o].group]; });
      if (!outsG.length && !(c.isTarget[v] && !c.outs[v].length)) continue;
      out.push({ v: v, weight: down[v] * 10 + c.deps[v].length, groups: groups, shared: shared, gs: gs });
    }
    out.sort(function (a, b) { return b.weight - a.weight; });
    capNote(c, 'SPLIT_CAP', out.length - 4);
    return out.slice(0, 4).map(function (s) {
      var g = cloneGraph(c.g), m = byId(g), E = m[c.g.nodes[s.v].id], made = dict();
      s.gs.forEach(function (gn) {
        var id = freshId(m, E.id + '@' + gn);
        var n = { id: id, label: E.label + '·' + gn, gate: 'and', deps: s.shared.concat(s.groups[gn]).map(function (i) { return c.g.nodes[i].id; }), target: E.target, risk: E.risk, group: gn, note: '拆仓后的 ' + gn + ' 专用入口', overrides: [], tag: 'new' };
        m[id] = n; made[gn] = id; g.nodes.push(n);
      });
      var all = s.gs.map(function (gn) { return made[gn]; });
      g.nodes.forEach(function (n) {
        var k = n.deps.indexOf(E.id);
        if (k < 0 || n.tag === 'new') return;
        var rep = made[n.group] ? [made[n.group]] : all;
        n.deps.splice.apply(n.deps, [k, 1].concat(rep));
      });
      g.nodes = g.nodes.filter(function (n) { return n.id !== E.id; });
      return { kind: 'split', node: E.id, groups: s.gs.slice(), created: all, graph: g };
    });
  }
  function downstreamTargets(c) {
    var res = new Int32Array(c.N);
    for (var v = 0; v < c.N; v++) {
      var seen = new Uint8Array(c.N), st = [v], n = 0; seen[v] = 1;
      while (st.length) { var u = st.pop(); if (c.isTarget[u]) n++; c.outs[u].forEach(function (o) { if (!seen[o]) { seen[o] = 1; st.push(o); } }); }
      res[v] = n;
    }
    return res;
  }

  // 2b. 高危根前提加独立旁路（原位 OR 汇聚）
  function buildBackup(c, b, wf) {
    var g = cloneGraph(c.g), m = byId(g), X = m[b.id];
    var srcId = freshId(m, X.id + (wf ? '·原岗' : '·原路')), bakId = freshId(m, X.id + (wf ? '·兜底' : '·旁路'));
    // X 原位变成 OR 汇聚点；原实现下沉为「原路」，再接一条独立「旁路」
    var src = { id: srcId, label: X.label + (wf ? '（Plan A 原方案）' : '（原路径）'), gate: X.gate, deps: X.deps.slice(), target: false, risk: X.risk, group: X.group, note: wf ? '原来的负责人 / 原有做法' : '原有实现', overrides: [], tag: 'new' };
    // 协作流程里的兜底必须放在「另一个时区 / 另一套工具」上才算数：不继承原岗的分组，否则同组冲击一来两路一起倒
    var bak = { id: bakId, label: X.label + '（Plan B 备用）', gate: 'and', deps: [], target: false, risk: wf ? '' : X.risk, group: wf ? '' : X.group, note: wf ? '新增的兜底 / 自动化代班通道（不与原岗同时区、同工具）' : '新增的独立来源（不与原路共享上游）', overrides: [], tag: 'new' };
    X.gate = 'or'; X.deps = [srcId, bakId]; X.risk = ''; X.virtual = true;
    g.nodes.push(src, bak);
    return { kind: 'backup', node: b.id, created: [srcId, bakId], graph: g, blastBefore: b.targets, siblings: [] };
  }
  function backupCandidates(c, blast, wf) {
    var picks = blast.filter(function (b) { return b.attackable && b.targets > 0 && !c.inCycle[b.i]; });
    var seen = dict(), list = [];
    if (!wf) {
      // code / logic：选点与占位规则与 v1.1–v1.3 逐字相同（需求单：旧场景行为 100% 不变）——
      // 单点连坐的目标集合完全相同的节点归为一家，只留榜上最靠前者作代表，其余记入 siblings（含义不变：「连坐集合相同的一家」）。
      // v1.4 只【追加】如实披露，不改这份名单：家族成员（_family）留给 surgeries() 逐个核对——
      // 能证明等效的记入 twins，效果不同的各自真实重算后记入 variants，没核对到的记入 unverified。
      var hi = picks.filter(function (b) { return c.g.nodes[b.i].risk === 'high'; });
      var byMask = dict(), reps = [];
      picks.forEach(function (b) { b._sib = null; b._fam = null; });
      picks.forEach(function (b) { var k = targetMask(c, b.i); if (byMask[k]) { byMask[k].sib.push(b.id); byMask[k].fam.push(b); } else { byMask[k] = { sib: [], fam: [] }; b._sib = byMask[k].sib; b._fam = byMask[k].fam; reps.push(b); } });
      var hi2 = hi.filter(function (b) { return b._sib; });
      hi2.slice(0, 2).concat(reps.slice(0, 4)).forEach(function (b) { if (!seen[b.id]) { seen[b.id] = 1; list.push(b); } });
      // 上限登记：没入选的高危代表记 HI_CAP，其余没入选的连坐类代表记 CLASS_CAP（同类成员由 VARIANT_CAP / TWIN_CHECKS 另记）
      capNote(c, 'HI_CAP', hi2.filter(function (b) { return !seen[b.id]; }).length);
      capNote(c, 'CLASS_CAP', reps.filter(function (b) { return !seen[b.id] && hi2.indexOf(b) < 0; }).length);
      return list.map(function (b) { var p = buildBackup(c, b, false); p.siblings = b._sib.slice(); p._family = b._fam.slice(); return p; });
    }
    // 协作流程（v1.4 新场景，严格口径）：兜底只开给「最大单点瓶颈」或标了高危的岗位，不给随便哪个中间环节凭空接一条旁路。
    // 这里不做任何合并：每个入选节点各自生成候选、各自在图副本上真实重算；是否算「对称兄弟」留到重算之后由 surgeries() 用同构证明核验。
    // 结构孪生键（twinKey）只用来分配重算名额：同一孪生类最多重算 TWIN_CAP 个成员，免得一排同构节点把名额占满；
    // 没轮到重算的成员不会出现在任何手术的 siblings 里（没算过就不声称）。
    var mx = 0; picks.forEach(function (b) { if (b.targets > mx) mx = b.targets; });
    picks = picks.filter(function (b) { return b.targets === mx || c.g.nodes[b.i].risk === 'high'; });
    var hiW = picks.filter(function (b) { return c.g.nodes[b.i].risk === 'high'; });
    var CLASS_CAP = 4, TWIN_CAP = 6, HI_CAP = 2, per = dict(), classes = 0, hiLeft = HI_CAP, why = dict();
    var take = function (b, isHi) {
      if (seen[b.id]) return;
      var k = twinKey(c, b.i);
      if (!per[k]) { if (isHi ? hiLeft <= 0 : classes >= CLASS_CAP) { why[b.id] = isHi ? 'HI_CAP' : 'CLASS_CAP'; return; } per[k] = 0; if (isHi) hiLeft--; else classes++; }
      if (per[k] >= TWIN_CAP) { why[b.id] = 'TWIN_CAP'; return; }
      per[k]++; seen[b.id] = 1; delete why[b.id]; list.push(b);
    };
    hiW.forEach(function (b) { take(b, true); });
    picks.forEach(function (b) { take(b, false); });
    // 上限登记：两轮都没轮到重算的入选岗位，按最后挡住它的那道上限各记一次
    Object.keys(why).forEach(function (id) { capNote(c, why[id], 1); });
    return list.map(function (b) { return buildBackup(c, b, true); });
  }

  // 某节点单独失效时连坐的目标集合（掩码字符串）。注意：掩码相同只说明「它倒了连累谁」相同，不代表给它做手术的效果相同，不能当作兄弟合并的依据（见 twinKey / sameEffect）
  function targetMask(c, i) {
    if (!c.killSet) blastAll(c);
    var ks = c.killSet[i], t = c.targets, s = '';
    if (!ks) return 'dormant:' + i;
    for (var j = 0; j < t.length; j++) s += ks[t[j]] ? '1' : '0';
    return s;
  }

  // 结构孪生键：两个节点的门类型 / 风险 / 分组 / 目标与可打击身份完全相同，直接上游集合相同、直接下游集合相同
  // （于是全部祖先依赖集与全部下游影响也相同），且都不牵涉非单调覆盖 → 互换二者是图的自同构。
  // 这只是「可能是对称兄弟」的必要结构条件；真正合并前还要过 sameEffect()：把两张术后图按节点对应改名后逐节点比对，必须是同一张图。
  function twinKey(c, i) {
    var n = c.g.nodes[i];
    if (c.dormant[i] || c.inCycle[i] || n.overrides.length || (c.overriders[i] && c.overriders[i].length)) return 'solo:' + i;
    var ids = function (list) { var seen = dict(), out = []; list.forEach(function (x) { var id = c.g.nodes[x].id; if (!seen[id]) { seen[id] = 1; out.push(id); } }); return out.sort().join('\u0001'); };
    // 消费登记（via）决定 unhub / unbarrel 把下游改接到哪里，必须进孪生键：每个下游登记了「经本节点只取用什么」。
    // （节点自己经上游枢纽取用什么，不影响失效传播，也不影响对本节点做的手术，不计入。）
    var seenO = dict(), viaOut = [];
    c.outs[i].forEach(function (o) { var on = c.g.nodes[o]; if (seenO[on.id]) return; seenO[on.id] = 1; viaOut.push(on.id + '=' + (on.via && on.via[n.id] ? on.via[n.id].slice().sort().join('\u0001') : '\u0004')); });
    return [c.isOr[i] ? 'or' : 'and', n.risk || '', n.group || '', c.isTarget[i] ? 't' : '', n.virtual ? 'v' : '', c.attackable.indexOf(i) >= 0 ? 'a' : '', ids(c.deps[i]), ids(c.outs[i]), viaOut.sort().join('\u0003')].join('\u0002');
  }
  // via 登记的规范签名（键、值都按改名映射 nm 换名后排序）
  function viaSig(via, nm) {
    if (!via) return '';
    var f = nm || function (x) { return x; };
    return Object.keys(via).map(function (h) { return f(h) + '=' + via[h].map(f).sort().join('\u0001'); }).sort().join('\u0003');
  }
  // 一张图的「带标签结构签名」：每个节点的 id、门、目标 / 风险 / 分组 / virtual 身份、依赖（多重集）、覆盖关系，外加图级的显式目标口径
  // ——这是决定失效传播与故障抽样的全部信息。两张图签名相等 ⇔ 它们是同一张带标签的传播图（节点顺序、展示用的 label / note 不计）。
  // withVia = true 时把 via 消费登记也并入签名（via 不参与传播，但它是 unhub / unbarrel 这类改接手术的依据，这两类手术要求连它也一致）。
  function graphSig(g, nm, withVia) {
    var f = nm || function (x) { return x; };
    return (g.explicitTargets ? 'T' : 't') + '\u0005' + g.nodes.map(function (n) {
      return [f(n.id), n.gate === 'or' ? 'or' : 'and', n.target ? 't' : '', n.risk || '', n.group || '', n.virtual ? 'v' : '', n.deps.map(f).sort().join('\u0001'), (n.overrides || []).map(f).sort().join('\u0001'), withVia ? viaSig(n.via, f) : ''].join('\u0002');
    }).sort().join('\u0005');
  }
  // 两台同类手术是否「可证明等效」（v1.4 修正：证明强度必须配得上卡片上「对称兄弟」的说法）。
  //   ① 构造改名映射 σ：q.node ↔ p.node，新增节点按生成顺序一一对应，其余节点不动；σ 必须是一一映射。
  //   ② 把 q 的术后图按 σ 改名后，必须与 p 的术后图是【同一张带标签的图】（graphSig 逐节点相等：节点集合、门类型、
  //      目标 / 风险 / 分组 / virtual 身份、每个节点的依赖、覆盖关系、目标口径全部一致；改接类手术 unhub / unbarrel 连 via 登记也必须一致）。
  //      这就证明了 σ 是两张术后图之间保持风险与分组的同构 ⇒ 对任意攻击集合 S，q 术后图在 S 下的结果 = p 术后图在 σ(S) 下的结果，
  //      于是 W(k) 的真值（不管显示的是精确枚举还是启发式上界）、最大连坐半径、环数、规模、E[Y] 的真实期望（独立 / 同组冲击两种口径）
  //      全部相等——这是定理，不依赖抽样，也不依赖哪一档恰好是精确值。
  //   ③ 实测数字作为交叉核验必须与定理一致：规模 / 环数 / 目标数 / 判定相同；凡两边都精确的 W(k) 档位逐档相等；
  //      最大连坐半径相等；两边各自抽样的 E[Y] 之差不超过抽样噪声（同构保证期望相等，样本按节点名哈希故估计值可有零头差异）。
  //   任何一步不成立（包括 via 不同导致改接结果不同）→ 返回 false，两条候选各自保留、各自计价。
  var EY_NOISE = 0.06;
  function isoProof(p, q) { // 步骤 ①②：纯结构证明，只看两张术后图，不需要任何重算数字
    var k;
    if (!p.node || !q.node || p.node === q.node || p.kind !== q.kind) return false;
    var pc = p.created || [], qc = q.created || [];
    if (pc.length !== qc.length) return false;
    var map = dict(), img = dict(), okMap = true;
    var bind = function (x, y) { if ((map[x] != null && map[x] !== y) || (img[y] != null && img[y] !== x)) okMap = false; map[x] = y; img[y] = x; };
    bind(q.node, p.node); bind(p.node, q.node);
    for (k = 0; k < qc.length; k++) { bind(qc[k], pc[k]); if (map[pc[k]] == null && img[qc[k]] == null) bind(pc[k], qc[k]); }
    if (!okMap) return false;
    var nm = function (id) { return map[id] != null ? map[id] : id; }, ids = dict(), dup = false;
    q.graph.nodes.forEach(function (n) { var id = nm(n.id); if (ids[id]) dup = true; ids[id] = 1; });
    if (dup || q.graph.nodes.length !== p.graph.nodes.length) return false;
    var withVia = p.kind === 'unhub' || p.kind === 'unbarrel';
    return graphSig(q.graph, nm, withVia) === graphSig(p.graph, null, withVia);
  }
  function sameEffect(p, q) {
    if (!isoProof(p, q)) return false;
    var a = p.after, b = q.after, k;
    // ③ 实测交叉核验
    if (p.dNodes !== q.dNodes || p.dEdges !== q.dEdges || p.dCycles !== q.dCycles || a.c.T !== b.c.T || a.c.N !== b.c.N || a.c.E !== b.c.E) return false;
    if (p.lossless !== q.lossless || p.meanOnly !== q.meanOnly || Math.abs(a.maxBlast - b.maxBlast) > 1e-12) return false;
    if (a.curve.points.length !== b.curve.points.length) return false;
    for (k = 0; k < a.curve.points.length; k++) { var x = a.curve.points[k], y = b.curve.points[k]; if (x.exact && y.exact && x.surv !== y.surv) return false; }
    return Math.abs(a.expected - b.expected) <= EY_NOISE;
  }

  /* ---------- 代码工程专用手术（domain: 'code'） ---------- */
  var BARREL_RE = /(^|\/)(index\.[A-Za-z0-9]+|__init__\.py|mod\.rs)$/;
  // 打包转发枢纽（Barrel File）：汇总 ≥3 个子模块再整包转发给下游。
  // 名字是 index.* / __init__.py / mod.rs；或者有下游明确登记了「经由它只取用部分子模块」（via）且自身不是业务目标。
  function isHub(c, v) {
    var n = c.g.nodes[v];
    if (c.isOr[v] || c.dormant[v] || n.virtual || n.overrides.length || c.deps[v].length < 3 || !c.outs[v].length) return false;
    if (BARREL_RE.test(n.id)) return true;
    if (c.isTarget[v]) return false;
    return c.outs[v].some(function (o) { var via = c.g.nodes[o].via; return !!(via && via[n.id]); });
  }
  // 下游 o 经由枢纽 h 真正需要哪些子模块：有 via 记录按记录；没有就按最保守的「全都要」
  function hubNeed(c, o, h) {
    var hid = c.g.nodes[h].id, subs = c.deps[h].map(function (d) { return c.g.nodes[d].id; });
    var via = c.g.nodes[o].via, list = via && via[hid] ? via[hid].filter(function (x) { return subs.indexOf(x) >= 0; }) : [];
    return list.length ? { known: true, ids: list } : { known: false, ids: subs };
  }
  function dropOrphans(g, ids) { // 改接后没人再引用、自身也不是显式目标的枢纽直接删掉（否则会被误当成终端目标）
    ids.forEach(function (id) {
      var used = g.nodes.some(function (n) { return n.id !== id && n.deps.indexOf(id) >= 0; });
      var self = g.nodes.filter(function (n) { return n.id === id; })[0];
      if (!used && self && !self.target) g.nodes = g.nodes.filter(function (n) { return n.id !== id; });
    });
    return g;
  }

  // 王牌 1：拆打包转发枢纽 —— 下游绕开 H，只直连自己真正用到的子模块
  function unbarrelCandidates(c) {
    var down = downstreamTargets(c), hubs = [];
    for (var v = 0; v < c.N; v++) if (isHub(c, v)) hubs.push({ v: v, weight: down[v] * 10 + c.deps[v].length + c.outs[v].length });
    hubs.sort(function (a, b) { return b.weight - a.weight || a.v - b.v; });
    capNote(c, 'HUB_CAP', hubs.length - 4);
    return hubs.slice(0, 4).map(function (hb) {
      var g = cloneGraph(c.g), m = byId(g), H = m[c.g.nodes[hb.v].id], consumers = [], precise = 0;
      c.outs[hb.v].forEach(function (o) {
        if (o === hb.v) return;
        var n = m[c.g.nodes[o].id], need = hubNeed(c, o, hb.v), k = n.deps.indexOf(H.id);
        if (k < 0) return;
        var rep = need.ids.filter(function (x) { return x !== n.id && n.deps.indexOf(x) < 0; });
        n.deps.splice.apply(n.deps, [k, 1].concat(rep));
        if (n.via) delete n.via[H.id];
        if (need.known) precise++;
        consumers.push({ id: n.id, need: need.ids.slice(), known: need.known });
      });
      var before = g.nodes.length;
      dropOrphans(g, [H.id]);
      return { kind: 'unbarrel', node: H.id, subs: H.deps.slice(), consumers: consumers, precise: precise, assumed: consumers.length - precise, hubRemoved: g.nodes.length < before, created: [], graph: g };
    });
  }

  /* ---------- 协作·工作流专用手术（domain: 'workflow'） ---------- */
  // 「传话筒」中转节点：自身有上游、又被 ≥ 2 个不同下游依赖的非目标 AND 节点（入度 ≥ 2 且出度 ≥ 2 是它的特例）。
  // 环上的节点先交给解环手术，不在这里处理。
  var RELAY_RE = /传话|转述|转达|转告|转交|中转|二传|传声筒|对接人|接口人|relay|proxy|forward|middle\s*-?man|go-?between/i;
  function isRelay(c, v) {
    var n = c.g.nodes[v];
    if (c.isOr[v] || c.dormant[v] || n.virtual || n.overrides.length || c.isTarget[v] || c.inCycle[v] || !c.deps[v].length) return false;
    var seen = dict(), k = 0;
    c.outs[v].forEach(function (o) { if (o !== v && !seen[o]) { seen[o] = 1; k++; } });
    return k >= 2;
  }
  // 取消中转：AND 下游绕开传话筒 H，直连自己真正需要的上游（有 [via:H=…] 登记按登记，没有就按最保守的「H 的上游全都要」）。
  // OR 下游把 H 当作一路备用通道，改接会凭空多出冗余，保持原样不动（此时 H 保留）。
  // v1.4 修正：这里【不再】先按权重截前 4 名。先给每个中转节点核对传话证据（下游的 via 登记 > 名字 / 说明写明是传话 > 无证据），
  // 按「证据强度优先、同档再比权重」排好序，返回一个惰性队列；真正在图副本上重算几个、淘汰后往下补谁，由 surgeries() 按重算结果决定。
  // 否则只要有 4 个更重的普通汇总加工节点排在前面，真正登记了 via、能严格抬高 W(k) 的传话枢纽就永远轮不到重算。
  function unhubCandidates(c) {
    var down = downstreamTargets(c), hubs = [], inapplicable = 0;
    for (var v = 0; v < c.N; v++) {
      if (!isRelay(c, v)) continue;
      var H0 = c.g.nodes[v], reg = 0, done0 = dict();
      var andOuts = 0;
      c.outs[v].forEach(function (o) { if (o === v || done0[o] || c.isOr[o]) return; done0[o] = 1; andOuts++; if (hubNeed(c, o, v).known) reg++; });
      // 下游全是 OR（都只把它当备用通道之一）：没有任何一条可改接的边，这台手术根本做不出来——不占候选名额、不算「重算过」，如实记入 inapplicable。
      if (!andOuts) { inapplicable++; continue; }
      var ev = reg > 0 ? 2 : RELAY_RE.test(H0.id + ' ' + H0.label + ' ' + H0.note) ? 1 : 0;
      hubs.push({ v: v, ev: ev, weight: down[v] * 10 + c.deps[v].length + c.outs[v].length });
    }
    hubs.sort(function (a, b) { return b.ev - a.ev || b.weight - a.weight || a.v - b.v; });
    var build = function (hb) {
      var g = cloneGraph(c.g), m = byId(g), H = m[c.g.nodes[hb.v].id], consumers = [], precise = 0, kept = [], done = dict();
      c.outs[hb.v].forEach(function (o) {
        if (o === hb.v || done[o]) return;
        done[o] = 1;
        var n = m[c.g.nodes[o].id], k = n.deps.indexOf(H.id);
        if (k < 0) return;
        if (c.isOr[o]) { kept.push(n.id); return; }
        var need = hubNeed(c, o, hb.v);
        var rep = need.ids.filter(function (x) { return x !== n.id && n.deps.indexOf(x) < 0; });
        n.deps.splice.apply(n.deps, [k, 1].concat(rep));
        if (n.via) delete n.via[H.id];
        if (need.known) precise++;
        consumers.push({ id: n.id, need: need.ids.slice(), known: need.known });
      });
      if (!consumers.length) return null;
      var before = g.nodes.length;
      dropOrphans(g, [H.id]);
      // 证据：有下游登记了「经它只要哪几样」（via），或名字 / 说明里写明它就是传话、中转
      return { kind: 'unhub', node: H.id, subs: H.deps.slice(), consumers: consumers, precise: precise, assumed: consumers.length - precise, kept: kept, evidence: hb.ev > 0, hubRemoved: g.nodes.length < before, created: [], graph: g };
    };
    var at = 0;
    // built 只数【真的生成了术后图】的候选（随后一定会在图副本上重算）；build() 返回 null（没有可改接的下游）不计入 built、不消耗重算名额，记入 inapplicable。
    // 恒等式：total === built + inapplicable（取用过程中新发现的）+ left()，其中 total 已不含预先排除的全 OR 下游节点。
    return { total: hubs.length, built: 0, inapplicable: inapplicable, left: function () { return hubs.length - at; }, take: function (n) { var out = []; while (out.length < n && at < hubs.length) { var p = build(hubs[at++]); if (p) { this.built++; out.push(p); } else { this.inapplicable++; this.total--; } } return out; } };
  }

  // 王牌 2：入口静态全量导入 → 按需加载通道（不要求跨 group；会穿透打包枢纽直达子模块）
  function reachSet(c, s) { var seen = new Uint8Array(c.N), st = [s]; seen[s] = 1; while (st.length) { var u = st.pop(), d = c.deps[u]; for (var i = 0; i < d.length; i++) if (!seen[d[i]]) { seen[d[i]] = 1; st.push(d[i]); } } return seen; }
  function lazyCandidates(c) {
    var down = downstreamTargets(c), out = [];
    for (var v = 0; v < c.N; v++) {
      var E0 = c.g.nodes[v];
      if (c.isOr[v] || c.dormant[v] || E0.virtual || E0.overrides.length || c.inCycle[v] || !c.isTarget[v] || isHub(c, v)) continue;
      var direct = [], through = [];
      c.deps[v].forEach(function (d) {
        if (d === v) return;
        if (isHub(c, d) && !c.inCycle[d]) { through.push(d); hubNeed(c, v, d).ids.forEach(function (id) { var x = c.idx[id]; if (x !== v && direct.indexOf(x) < 0) direct.push(x); }); }
        else if (direct.indexOf(d) < 0) direct.push(d);
      });
      if (direct.length < 4) continue;
      var reach = direct.map(function (d) { return reachSet(c, d); }), n = direct.length, a, b;
      // 互相可达的并成一簇；不被别的簇够到的是「顶层平行子模块」
      var par = direct.map(function (_, i) { return i; });
      var find = function (x) { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
      for (a = 0; a < n; a++) for (b = a + 1; b < n; b++) if (reach[a][direct[b]] && reach[b][direct[a]]) par[find(a)] = find(b);
      var isTop = direct.map(function (_, i) { for (var j = 0; j < n; j++) if (find(j) !== find(i) && reach[j][direct[i]]) return false; return true; });
      var clusters = [], cOf = dict();
      for (a = 0; a < n; a++) if (isTop[a]) { var r = find(a); if (cOf[r] == null) { cOf[r] = clusters.length; clusters.push({ tops: [], extra: [] }); } clusters[cOf[r]].tops.push(a); }
      if (clusters.length < 2) continue;
      var shared = [];
      for (a = 0; a < n; a++) if (!isTop[a]) {
        var owners = [];
        clusters.forEach(function (cl, ci) { if (cl.tops.some(function (t) { return reach[t][direct[a]]; })) owners.push(ci); });
        if (owners.length === 1) clusters[owners[0]].extra.push(a); else shared.push(direct[a]);
      }
      var nameOf = function (cl) { return c.g.nodes[direct[cl.tops[0]]].label.replace(/^.*\//, '').replace(/\.[A-Za-z0-9]+$/, '') || c.g.nodes[direct[cl.tops[0]]].id; };
      var chans = clusters.map(function (cl) { return { name: nameOf(cl), members: cl.tops.concat(cl.extra).map(function (i) { return direct[i]; }) }; });
      if (chans.length > 8) { // 子模块太多：先按所在目录归并
        var byG = dict(), merged = [];
        chans.forEach(function (ch) { var gname = c.g.nodes[ch.members[0]].group || '(根)'; if (!byG[gname]) { byG[gname] = { name: gname, members: [] }; merged.push(byG[gname]); } byG[gname].members = byG[gname].members.concat(ch.members); });
        if (merged.length >= 2) chans = merged; else if (chans.length > 24) { capNote(c, 'LAZY_CAP', 1); continue; }
      }
      out.push({ v: v, weight: down[v] * 10 + direct.length, chans: chans, shared: shared, through: through });
    }
    out.sort(function (x, y) { return y.weight - x.weight || x.v - y.v; });
    capNote(c, 'LAZY_CAP', out.length - 4);
    return out.slice(0, 4).map(function (s) {
      var g = cloneGraph(c.g), m = byId(g), E = m[c.g.nodes[s.v].id], all = [], names = [];
      s.chans.forEach(function (ch) {
        var id = freshId(m, E.id + '@' + ch.name);
        var nn = { id: id, label: E.label + '·' + ch.name, gate: 'and', deps: s.shared.concat(ch.members).map(function (i) { return c.g.nodes[i].id; }), target: E.target, risk: E.risk, group: E.group, note: '按需加载通道：只在用到 ' + ch.name + ' 时才加载它', overrides: [], tag: 'new', via: null };
        m[id] = nn; g.nodes.push(nn); all.push(id); names.push(ch.name);
      });
      g.nodes.forEach(function (n) { var k = n.deps.indexOf(E.id); if (k < 0 || n.tag === 'new') return; n.deps.splice.apply(n.deps, [k, 1].concat(all)); if (n.via) delete n.via[E.id]; });
      g.nodes = g.nodes.filter(function (n) { return n.id !== E.id; });
      dropOrphans(g, s.through.map(function (h) { return c.g.nodes[h].id; }));
      return { kind: 'lazy_split', node: E.id, groups: names, created: all, through: s.through.map(function (h) { return c.g.nodes[h].id; }), graph: g };
    });
  }

  // 2e. 代码模式 · 符号搬家（v1.8 / v1.8.1）：调用方从宿主文件 B 仅借用了 1–2 个具名符号，把这小组符号单独拆成新文件 X，
  //     让相关调用方改接 X（不再直接依赖整个 B），B 自身改为依赖 X。按 (宿主 B, 符号组) 合并多调用方。
  //     v1.8.1：在截断前先筛掉三类假搬家——① 符号自身依赖同文件其他符号（symDeps）；② 搬完后宿主公开面被彻底搬空（pubNames）；
  //     ③ 既不拆断环边也不能分离宿主爆炸半径的无效候选。因为新增 1 个文件（dNodes = +1），严格口径下绝不发绿色无损标。
  function extractCandidates(c) {
    if (!c.killSet) blastAll(c);
    var groups = [], byKey = dict(), i, cycNodes0 = 0;
    for (i = 0; i < c.N; i++) cycNodes0 += c.inCycle[i];
    for (i = 0; i < c.N; i++) {
      var n = c.g.nodes[i], imp = n.imports;
      if (!imp || c.dormant[i] || n.virtual) continue;
      Object.keys(imp).forEach(function (hostId) {
        var h = c.idx[hostId];
        if (h == null || h === i || c.dormant[h] || c.g.nodes[h].virtual) return;
        if (c.deps[i].indexOf(h) < 0) return;
        var syms = imp[hostId];
        if (!Array.isArray(syms) || syms.length < 1 || syms.length > 2) return;
        var key = hostId + '\u0001' + syms.join('\u0002');
        var slot = byKey[key];
        if (!slot) {
          var hb = 0;
          if (c.killSet[h]) for (var ti = 0; ti < c.targets.length; ti++) if (c.killSet[h][c.targets[ti]]) hb++;
          slot = byKey[key] = { host: h, hostId: hostId, syms: syms.slice(), callers: [], hostBlast: hb, inCycle: !!c.inCycle[h], extDeps: [], breaksCycleEdge: false, remBlast: hb };
          groups.push(slot);
        }
        if (slot.callers.indexOf(n.id) < 0) slot.callers.push(n.id);
      });
    }
    // 先筛掉假搬家再截断 CAP（避免无效/搬空整文件/同文件自依赖候选占掉前 8 名额）
    groups = groups.filter(function (gr) {
      var h = gr.host, hNode = c.g.nodes[h], si = hNode.symInfo;
      if (si) {
        // ① 同文件自依赖检查：搬出的符号代码体若引用了同文件其他顶层符号（且不在同一搬家组内），搬走后仍得回头引用宿主
        if (si.symDeps) {
          for (var sii = 0; sii < gr.syms.length; sii++) {
            var depsOfS = si.symDeps[gr.syms[sii]];
            if (depsOfS && depsOfS.some(function (d) { return gr.syms.indexOf(d) < 0; })) return false;
          }
        }
        // ② 整文件搬空检查：若宿主文件没有 star 转发且除去待搬符号后已无任何其他公开导出 / pub mod / pub use，则只是搬空整文件
        if (!si.hasStar && si.pubNames && si.pubNames.length) {
          var otherPub = si.pubNames.filter(function (pn) { return gr.syms.indexOf(pn) < 0; }).length;
          if (otherPub === 0) return false;
        }
        // 收集待搬符号自身引用的本地项目依赖，真实挂到新文件 X 上（避免误把仍连回环内的符号当成独立解环）
        if (si.symExt) {
          var extSet = dict();
          gr.syms.forEach(function (sn) {
            (si.symExt[sn] || []).forEach(function (eid) { if (eid !== gr.hostId && c.idx[eid] != null) extSet[eid] = 1; });
          });
          gr.extDeps = Object.keys(extSet).sort();
        }
      }
      var callerSet = dict();
      gr.callers.forEach(function (cid) { var ci = c.idx[cid]; if (ci != null) callerSet[ci] = 1; });
      var inSameScc = gr.inCycle && gr.callers.some(function (cid) { var ci = c.idx[cid]; return ci != null && c.comp[ci] === c.comp[h]; });
      var extHitsSameScc = gr.inCycle && gr.extDeps.some(function (eid) { var ei = c.idx[eid]; return ei != null && c.comp[ei] === c.comp[h]; });
      gr.breaksCycleEdge = !!(inSameScc && !extHitsSameScc);
      // 估算搬走 gr.callers 后宿主仍服务的目标数（仅用于前置筛选，最终指标仍在完整图副本上重算）
      var remBlast = 0;
      if (c.killSet[h]) {
        for (var ti = 0; ti < c.targets.length; ti++) {
          var tIdx = c.targets[ti];
          if (!c.killSet[h][tIdx]) continue;
          var stillHit = tIdx === h;
          if (!stillHit) {
            var outsH = c.outs[h];
            for (var oi = 0; oi < outsH.length; oi++) {
              var o = outsH[oi];
              if (!callerSet[o] && c.killSet[o] && c.killSet[o][tIdx]) { stillHit = true; break; }
            }
          }
          if (stillHit) remBlast++;
        }
      }
      gr.remBlast = remBlast;
      var canSplitBlast = (gr.callers.length < c.outs[h].length || c.isTarget[h]) && remBlast > 0 && remBlast < gr.hostBlast;
      return gr.breaksCycleEdge || canSplitBlast;
    });
    if (!groups.length) return [];
    groups.sort(function (a, b) {
      return (b.breaksCycleEdge ? 1 : 0) - (a.breaksCycleEdge ? 1 : 0)
        || (b.hostBlast - b.remBlast) - (a.hostBlast - a.remBlast)
        || b.hostBlast - a.hostBlast
        || b.callers.length - a.callers.length
        || a.syms.length - b.syms.length
        || a.hostId.localeCompare(b.hostId);
    });
    var CAP = cycNodes0 > 0 ? 16 : 8;
    capNote(c, 'EXTRACT_CAP', groups.length - CAP);
    return groups.slice(0, CAP).map(function (gr) {
      var g = cloneGraph(c.g), H0 = c.g.nodes[gr.host], callers = gr.callers.slice().sort();
      var newId = applyExtractOp(g, gr.hostId, gr.syms, callers, gr.extDeps);
      var origScc = [];
      if (gr.inCycle) {
        var hc = c.comp[gr.host];
        for (var ui = 0; ui < c.N; ui++) if (c.comp[ui] === hc) origScc.push(c.g.nodes[ui].id);
      }
      return {
        kind: 'extract', node: gr.hostId, nodeLabel: H0.label,
        symbols: gr.syms.slice(), callers: callers, created: [newId],
        extDeps: gr.extDeps.slice(),
        assumedIndependent: true, hostBlastBefore: gr.hostBlast,
        hostSccBefore: origScc.length, _origScc: origScc,
        cycNodesBefore: cycNodes0, cyclesBefore: c.cyclic.length,
        graph: g
      };
    });
  }
  function applyExtractOp(g, hostId, syms, callers, extDeps) {
    var m = byId(g), H = m[hostId];
    if (!H) return null;
    var extMatch = hostId.match(/(\.[A-Za-z0-9]+)$/), ext = extMatch ? extMatch[1] : '';
    var dirIdx = hostId.lastIndexOf('/'), dirPre = dirIdx >= 0 ? hostId.slice(0, dirIdx + 1) : '';
    var newId = freshId(m, dirPre + syms[0] + ext);
    var newLabel = newId.slice(newId.lastIndexOf('/') + 1);
    var depsX = (extDeps || []).filter(function (eid) { return eid !== hostId && !!m[eid]; });
    var nn = {
      id: newId, label: newLabel, gate: 'and', deps: depsX, target: false,
      risk: H.risk || '', group: H.group || '',
      note: '从 ' + H.label + ' 抽出的独立模块（' + syms.join(', ') + '）',
      overrides: [], tag: 'new', virtual: false, via: null, imports: null, symInfo: null
    };
    m[newId] = nn; g.nodes.push(nn);
    (callers || []).forEach(function (cid) {
      var cn = m[cid]; if (!cn) return;
      cn.deps = cn.deps.filter(function (d) { return d !== hostId; });
      if (cn.deps.indexOf(newId) < 0) cn.deps.push(newId);
      if (cn.via) delete cn.via[hostId];
      if (cn.imports) delete cn.imports[hostId];
    });
    if (H.deps.indexOf(newId) < 0) H.deps.push(newId);
    return newId;
  }

  // 3. 假冗余修复：把其中一路的共因来源换成独立源
  function redundancyFixes(c, fr) {
    capNote(c, 'REDUNDANCY_CAP', fr.length - 5);
    return fr.slice(0, 5).map(function (f) {
      var g = cloneGraph(c.g), m = byId(g), V = m[f.or], d = f.dominator, di = c.idx[d];
      var cone = function (start) {
        var seen = dict(), st = [start]; seen[start] = 1;
        while (st.length) { var u = st.pop(); (m[u] ? m[u].deps : []).forEach(function (x) { if (!seen[x] && x !== f.or) { seen[x] = 1; st.push(x); } }); }
        return seen;
      };
      var branches = V.deps.slice(), fix = null;
      // 选一条分支：它独占的、直接依赖共因 d 的节点改接独立源
      for (var bi = branches.length - 1; bi >= 0 && !fix; bi--) {
        var mine = cone(branches[bi]), others = dict();
        branches.forEach(function (b, j) { if (j !== bi) { var cc = cone(b); for (var k in cc) others[k] = 1; } });
        var users = Object.keys(mine).filter(function (u) { return !others[u] && m[u] && m[u].deps.indexOf(d) >= 0; });
        if (branches[bi] === d) continue;
        if (users.length) fix = { branch: branches[bi], users: users };
      }
      var newId = freshId(m, d + '·独立源'), mode;
      var nn = { id: newId, label: (m[d] ? m[d].label : d) + '·独立源', gate: 'and', deps: [], target: false, risk: '', group: m[d] ? m[d].group : '', note: '与 ' + d + ' 不同源的独立供给', overrides: [], tag: 'new' };
      if (fix) {
        fix.users.forEach(function (u) { var k = m[u].deps.indexOf(d); m[u].deps[k] = newId; });
        g.nodes.push(nn); mode = 'rewire';
        // 反事实校验：共因是否真的被解除；否则退回「直接给 OR 接独立旁路」
        var c2 = compile(g), dead = killWave(c2, [c2.idx[d]]);
        if (dead[c2.idx[f.or]]) { g = cloneGraph(c.g); m = byId(g); V = m[f.or]; fix = null; }
      }
      if (!fix) {
        nn.id = newId = freshId(m, f.or + '·独立旁路'); nn.label = V.label + '·独立旁路'; nn.note = '不经过 ' + d + ' 的第三条独立通路';
        V.deps.push(newId); g.nodes.push(nn); mode = 'bypass';
      }
      return { kind: 'redundancy', or: f.or, dominator: d, mode: mode, branch: fix ? fix.branch : null, rewired: fix ? fix.users : [], created: [newId], graph: g, _di: di };
    });
  }

  /* ---------- 手术评估：在图副本上真实重算 ---------- */
  function evaluate(c, opts) {
    var curve = wCurve(c, opts), blast = blastAll(c), m = metrics(c);
    var maxBlast = 0; blast.forEach(function (b) { if (b.attackable && b.frac > maxBlast) maxBlast = b.frac; });
    return { c: c, curve: curve, blast: blast, metrics: m, maxBlast: maxBlast, expected: expectedSurvival(c, 0, opts), correlated: !!(opts && opts.correlated), margin: minMargin(curve) };
  }
  function scoreOf(ev, mode, k) {
    if (mode === 'floor') return ev.margin.value;
    if (mode === 'adversarial') return ev.curve.points[Math.min(k || 1, ev.curve.points.length - 1)].w;
    return ev.expected;
  }
  function curveCompare(a, b) { // b 相对 a：逐点不降 / 有升
    var n = Math.min(a.points.length, b.points.length), ge = true, gt = false, lt = false;
    for (var k = 1; k < n; k++) { var d = b.points[k].w - a.points[k].w; if (d < -1e-9) { ge = false; lt = true; } if (d > 1e-9) gt = true; }
    return { noWorse: ge, better: gt, worse: lt };
  }

  /* ---------- v1.2：锁定原始目标集 + 单调解环的无损保证 ---------- */
  // 把原图「实际生效的目标集」显式固化成 [target]。手术副本都从这张图克隆：
  // 剪边 / 拆桶之后某个中间节点出度变 0，也不会被 compile() 的「终端节点自动当目标」规则误收为新目标（分母不漂移）。
  // 节点顺序与下标和 c 完全一致。
  function pinTargets(c) {
    var g = cloneGraph(c.g);
    c.targets.forEach(function (i) { g.nodes[i].target = true; });
    var pc = compile(g);
    if (!c.killSet) blastAll(c);
    pc.killSet = c.killSet;
    return pc;
  }
  function targetIds(c) { return c.targets.map(function (i) { return c.g.nodes[i].id; }).sort().join('\u0001'); }
  // 同口径锁定「可被击中」名单：术前可被击中的活动非虚拟节点，术后如果还在图里且仍为活动非虚拟节点，
  // 不得因为某条出边被剪断（出度变 0）就凭空变成「打不坏」的受保护终端，否则白捡的免疫会掩盖真实损失；
  // 拆分类手术（split / lazy_split）把可被击中的入口 u 拆成子入口 created 时，子入口同样继承 u 的可打击资格。
  function pinAttackable(c, cc, p) {
    var atkPre = new Uint8Array(c.N), inPost = new Uint8Array(cc.N), i, changed = false;
    c.attackable.forEach(function (x) { atkPre[x] = 1; });
    cc.attackable.forEach(function (x) { inPost[x] = 1; });
    var next = cc.attackable.slice();
    for (i = 0; i < cc.N; i++) {
      if (inPost[i] || cc.dormant[i] || cc.g.nodes[i].virtual) continue;
      var v = c.idx[cc.g.nodes[i].id];
      if (v != null && atkPre[v]) { next.push(i); inPost[i] = 1; changed = true; }
    }
    if (p && p.node && Array.isArray(p.created) && (!p.kind || p.kind === 'split' || p.kind === 'lazy_split')) {
      var u = c.idx[String(p.node)];
      if (u != null && atkPre[u]) {
        for (i = 0; i < p.created.length; i++) {
          var ci = cc.idx[String(p.created[i])];
          if (ci != null && !inPost[ci] && !cc.dormant[ci] && !cc.g.nodes[ci].virtual) { next.push(ci); inPost[ci] = 1; changed = true; }
        }
      }
    }
    if (!changed) return cc;
    next.sort(function (a, b) { return a - b; });
    return Object.assign({}, cc, { attackable: next });
  }
  // 术后图的编译：始终以「锁定目标」口径为准。若原图本来就是自动目标、且术后不加锁定时自动目标集恰好一模一样，
  // 就把锁定标记摘掉（采纳后导出的 DSL 不凭空多出一堆 [target]）；否则保留锁定（p.pinned = true）。
  // pinAtk = true 时同时按术前口径锁定「可被击中」名单（严格证明口径下防止白捡免疫）。
  function compilePinned(c, p, pinAtk) {
    var cc = compile(p.graph);
    p.pinned = false;
    if (c.autoTargets) {
      var u = cloneGraph(p.graph);
      u.nodes.forEach(function (n) { n.target = false; });
      var cu = compile(u);
      if (targetIds(cu) === targetIds(cc)) { p.graph = u; cc = cu; }
      else p.pinned = true;
    }
    return pinAtk ? pinAttackable(c, cc, p) : cc;
  }
  // 纯单调剪边：图里没有非单调覆盖、目标集没变、被剪的边全部是 AND 节点的入边。
  // 此时对任意攻击集合 S，术后失效集 ⊆ 术前失效集，故 W_after(S) ≥ W_before(S)，W(k) 逐档不降是定理而非观测。
  // （剪掉 OR 门的一条入边等于拆掉一路冗余，不在保证之内，仍按实测对比。）
  function monotoneCut(c, p, cc) {
    if (p.kind !== 'cycle' || c.dormantList.length || cc.dormantList.length || cc.T !== c.T) return false;
    return p.cuts.every(function (e) { var i = c.idx[e.to]; return i != null && !c.isOr[i]; });
  }
  // v1.4 传话筒改接的单调性证明（不信任构造过程，直接对着术前 / 术后两张图逐节点核验）：
  //   ① 两张图都没有非单调覆盖（~>），目标集逐个相同；
  //   ② 术后每个节点都是术前就有的节点，门类型（AND / OR）与 virtual 标记不变；
  //   ③ OR 节点的输入集合原封不动；
  //   ④ AND 节点术后的每条依赖 d，要么术前就直接依赖 d，要么术前直接依赖某个 AND 节点 h 而 h 直接依赖 d；
  //   ⑤ 术后可打击的节点术前同样可打击；每个节点的风险等级与分组原封不动（故障模型逐节点相同）。
  // 满足时，对任意攻击集合 S 按失效波的最小不动点逐轮归纳：术后倒下的节点术前一定也倒下
  // （④：d 倒 ⇒ 术前 d 或 h 倒 ⇒ 该 AND 节点术前也倒；③：OR 的全部输入倒 ⇒ 术前同样全倒）。
  // 于是 W_after(S) ≥ W_before(S)，W(k) 逐档不降是定理，与曲线是精确枚举还是启发式上界无关。
  // 同一论证对随机故障逐样本成立（术后的节点、风险、分组都是术前的子集 ⇒ 同一次坏运气下术后倒下的只会更少），
  // 所以随机均值 E[Y] 的【真值】不降同样是定理（独立 / 同组冲击两种口径都成立），不依赖抽样估计。
  function monotoneRewire(c, cc) {
    if (c.dormantList.length || cc.dormantList.length || cc.T !== c.T || targetIds(cc) !== targetIds(c)) return false;
    var atk = new Uint8Array(c.N), i, j;
    c.attackable.forEach(function (x) { atk[x] = 1; });
    for (i = 0; i < cc.attackable.length; i++) { var a0 = c.idx[cc.g.nodes[cc.attackable[i]].id]; if (a0 == null || !atk[a0]) return false; }
    for (i = 0; i < cc.N; i++) {
      var n = cc.g.nodes[i], v = c.idx[n.id];
      if (v == null || n.overrides.length || c.g.nodes[v].overrides.length || !!n.virtual !== !!c.g.nodes[v].virtual || cc.isOr[i] !== c.isOr[v]) return false;
      if ((n.risk || '') !== (c.g.nodes[v].risk || '') || (n.group || '') !== (c.g.nodes[v].group || '')) return false;
      var old = new Uint8Array(c.N), viaAnd = new Uint8Array(c.N), mapped = [];
      c.deps[v].forEach(function (d) { old[d] = 1; });
      for (j = 0; j < cc.deps[i].length; j++) { var d0 = c.idx[cc.g.nodes[cc.deps[i][j]].id]; if (d0 == null) return false; mapped.push(d0); }
      if (cc.isOr[i]) {
        var now = new Uint8Array(c.N);
        mapped.forEach(function (d) { now[d] = 1; });
        if (mapped.length !== c.deps[v].length) return false;
        for (j = 0; j < c.N; j++) if (now[j] !== old[j]) return false;
        continue;
      }
      c.deps[v].forEach(function (h) { if (!c.isOr[h]) c.deps[h].forEach(function (d) { viaAnd[d] = 1; }); });
      for (j = 0; j < mapped.length; j++) if (!old[mapped[j]] && !viaAnd[mapped[j]]) return false;
    }
    return true;
  }
  /* ---------- v1.6：保权入口拆分（研究笔记第 XXV 册 · Weight-Preserving Entry Splitting） ---------- */
  // 等权口径的毛病：把目标入口 u 拆成 m 个子入口后，目标个数从 |T| 变成 |T| + m - 1，分母变了，
  // 「保住的目标占比」术前术后量的不是同一件东西（第 XXV 册等权漂移反例：|T| = 2 时 W(1) 由 1/2 变 1/3，纯属分母漂移）。
  // 保权口径：术前每个目标权重 1（总权重 |T|）；拆分后其余目标权重仍为 1，每个子入口权重 1/m（总权重仍是 |T|）。
  // 本函数只【追加】只读结论，不碰等权口径的任何字段；所有数字都是普通整数 / 浮点（不含 BigInt，可直接 JSON.stringify）。
  //
  // 折叠定理（curveProof = 'folding'）：不信任构造过程，直接对着术前图 c、术后图 cc 逐节点核验全部前提——
  //   ① 术前、术后都没有非单调覆盖（~>）；
  //   ② u 是术前的 AND 目标；m ≥ 2 个子入口都是术后新增的 AND 目标、不在任何环里，
  //      每条依赖都是 u 术前的直接依赖，或经一串 AND 节点间接依赖的东西（不引入无关的新前提）；
  //   ③ 其余节点术后门类型、virtual 标记不变，不增新依赖：AND 节点的依赖只少不多，OR 节点的输入原封不动，
  //      原来依赖 u 的节点术后只依赖子入口的非空子集；术后可打击的节点术前同样可打击（子入口对应 u）；
  //   ④ 故障模型：子入口自身失效率不高于 u，其余节点失效率不升；开启同组冲击时，每个子入口（不论能否被直接打击）都不得改派到
  //      与 u 不同的分组，其余节点分组不变，且术后的每个冲击组（子入口折回 u 之后）都必须包含在术前的同名冲击组里
  //      （否则就是凭空多出一次共因冲击——第 XXV 册分组重派反例 1/2 → 1/4）。
  // 证明（折叠）：把术后任意攻击集合 S 里的子入口全部折回 u 得到术前攻击集合 P，|P| ≤ |S| 且 P 术前可行。
  // 沿术后失效波逐轮归纳：术后倒下的保留节点术前一定也倒下，任何一个子入口倒下 ⇒ u 术前也倒下。
  // 于是术后保权得分 Σ_{t≠u} 活(t) + (1/m)·Σ 活(子入口) ≥ 术前得分——对每个 S 成立，所以对任意预算 k，保权最坏保留率 W_wt(k) 不降。
  // 第 ④ 条与最坏曲线本身无关（W_wt 只看攻击集合），需求单要求一并核验，这里照办：不满足时保守地不发证。
  //
  // 保权随机均值 E_wt[Y]（分层，绝不混用）：
  //   A. u 是纯终端入口（没有任何下游）且折叠前提全部成立：同一次坏运气下每个子入口活着的情形 ⊇ u 活着的情形，
  //      由期望的线性性 E_wt[Y] 不降是定理（eyProof = 'terminal-linearity'）。
  //   B. u 有下游：不套线性性（第 XXV 册反例：下游同时依赖两个子入口时，保权均值可由 90% 降到 85.5%）。
  //      枚举预算内用有理数精确算出术前、术后保权均值，按符号定 proven / refuted；超出预算 → open。
  //   C. 折叠前提不成立：同样只认精确枚举，算不出就是 open。
  // 预算内算得出精确值时，A 也会附上 eyExact 供展示；万一精确值与定理结论相悖，以精确值为准（防御性兜底，不发证）。
  // 返回 null：保权口径不适用（u 不是术前目标 / 子入口不足 2 个 / 术后目标集不是「其余原目标 ⊔ 全部子入口」的不相交并集，例如 created 里混入了原目标、或术后多出无关新目标）。
  function andCone(c, u) {
    var seen = new Uint8Array(c.N), st = [], i;
    var push = function (x) { c.deps[x].forEach(function (d) { if (!seen[d]) { seen[d] = 1; st.push(d); } }); };
    push(u);
    while (st.length) { i = st.pop(); if (!c.isOr[i]) push(i); }
    return seen;
  }
  function foldingGap(c, cc, u, ci, opts, out) {
    var i, j, corr = !!opts.correlated, fp = opts.failPct || null, m = ci.length, isNew = new Uint8Array(cc.N), U = c.g.nodes[u];
    if (c.dormantList.length || cc.dormantList.length) return 'override';
    for (i = 0; i < c.N; i++) if (c.g.nodes[i].overrides.length) return 'override';
    for (i = 0; i < cc.N; i++) if (cc.g.nodes[i].overrides.length) return 'override';
    if (c.isOr[u] || !c.isTarget[u] || cc.idx[U.id] != null) return 'topology';
    var cone = andCone(c, u), atk = new Uint8Array(c.N), atk2 = new Uint8Array(cc.N), riskGap = false, groupGap = false, subRegroup = false, newShock = false;
    c.attackable.forEach(function (x) { atk[x] = 1; });
    cc.attackable.forEach(function (x) { atk2[x] = 1; });
    for (j = 0; j < m; j++) {
      var s = ci[j], sn = cc.g.nodes[s];
      isNew[s] = 1;
      if (c.idx[sn.id] != null || cc.isOr[s] || !cc.isTarget[s] || cc.inCycle[s] || !!sn.virtual !== !!U.virtual) return 'topology';
      if (atk2[s] && !atk[u]) return 'topology';
      for (i = 0; i < cc.deps[s].length; i++) { var d0 = c.idx[cc.g.nodes[cc.deps[s][i]].id]; if (d0 == null || d0 === u || !cone[d0]) return 'topology'; }
      if (!(effPct(sn, fp) >= 0 && effPct(U, fp) >= 0 && effPct(sn, fp) <= effPct(U, fp))) riskGap = true;
      // 需求单 ④：开启同组冲击时，【每个】子入口都必须 group === '' 或 group === u.group——不论它能否被直接打击（v1.6 审查修复：此处不得再限定 atk2[s]）
      if (corr && sn.group && sn.group !== (U.group || '')) { groupGap = true; subRegroup = true; }
    }
    for (i = 0; i < cc.N; i++) {
      if (isNew[i]) continue;
      var n = cc.g.nodes[i], v = c.idx[n.id];
      if (v == null || v === u || cc.isOr[i] !== c.isOr[v] || !!n.virtual !== !!c.g.nodes[v].virtual) return 'topology';
      if (atk2[i] && !atk[v]) return 'topology';
      var old = new Uint8Array(c.N), now = new Uint8Array(c.N), usesNew = 0, kept = 0;
      c.deps[v].forEach(function (d) { old[d] = 1; });
      for (j = 0; j < cc.deps[i].length; j++) {
        var dj = cc.deps[i][j];
        if (isNew[dj]) { usesNew++; continue; }
        var dv = c.idx[cc.g.nodes[dj].id];
        if (dv == null || !old[dv] || dv === u) return 'topology';
        if (!now[dv]) { now[dv] = 1; kept++; }
      }
      if (old[u] ? !usesNew : usesNew) return 'topology';
      if (cc.isOr[i]) { var want = 0; for (j = 0; j < c.N; j++) if (old[j] && j !== u) want++; if (kept !== want) return 'topology'; }
      if (!(effPct(n, fp) >= 0 && effPct(n, fp) <= effPct(c.g.nodes[v], fp))) riskGap = true;
      if (corr && (n.group || '') !== (c.g.nodes[v].group || '')) groupGap = true;
    }
    if (riskGap) return 'risk';
    if (corr && !groupGap) {
      var pre = dict();
      shockGroups(c).forEach(function (g) { var set = new Uint8Array(c.N); g.members.forEach(function (x) { set[x] = 1; }); pre[g.name] = set; });
      shockGroups(cc).forEach(function (g) {
        var set = pre[g.name];
        if (!set) { groupGap = newShock = true; return; }
        g.members.forEach(function (x) { var v0 = isNew[x] ? u : c.idx[cc.g.nodes[x].id]; if (v0 == null || !set[v0]) groupGap = newShock = true; });
      });
    }
    // 分组缺口的具体成因（只读事实，供解释层如实陈述）：'sub-regroup' 子入口被派到与原入口不同的分组；
    // 'node-regroup' 其余保留节点的分组变了；'new-shock' 分组标签都没变，但拆分后首次形成（或扩大）了有效的同组冲击组。
    if (groupGap && out) out.detail = subRegroup ? 'sub-regroup' : newShock ? 'new-shock' : 'node-regroup';
    return groupGap ? 'group' : '';
  }
  function weightedSplitOf(c, p, cc, opts) {
    opts = opts || {};
    var u = c.idx[str(p && p.node)], created = arr(p && p.created).map(String), m = created.length, T = c.T, i, j;
    if (u == null || m < 2 || !T || !c.isTarget[u]) return null;
    var ci = [], seen = dict();
    for (i = 0; i < m; i++) { var x = cc.idx[created[i]]; if (x == null || seen[created[i]] || !cc.isTarget[x]) return null; seen[created[i]] = 1; ci.push(x); }
    if (cc.T !== T - 1 + m) return null;
    for (i = 0; i < c.targets.length; i++) if (c.targets[i] !== u) { var t2 = cc.idx[c.g.nodes[c.targets[i]].id]; if (t2 == null || !cc.isTarget[t2]) return null; }
    // 保权定义的硬前提（赋权之前逐项核验，不依赖上面的数量巧合）：术后目标集必须【恰好】是「其余原目标 ⊔ 全部子入口」的不相交并集。
    //   · created 与全部原目标（含 u 自身）互斥——否则会把一个原目标错当成子入口赋 1/m 的权重；
    //   · 术后不存在额外目标——每个非子入口的术后目标都必须是 u 以外的原目标。
    for (i = 0; i < m; i++) { var o1 = c.idx[created[i]]; if (o1 != null && c.isTarget[o1]) return null; }
    for (i = 0; i < cc.targets.length; i++) { var tid = cc.g.nodes[cc.targets[i]].id; if (seen[tid]) continue; var o2 = c.idx[tid]; if (o2 == null || o2 === u || !c.isTarget[o2]) return null; }
    var wt = new Int32Array(cc.N);
    cc.targets.forEach(function (t) { wt[t] = m; });
    ci.forEach(function (t) { wt[t] = 1; });
    var gapOut = {}, gap = foldingGap(c, cc, u, ci, opts, gapOut);
    // 保权单点最坏底线：把「一个不抽」与每个可打击节点逐个试过，取最小值——这一档永远是精确枚举
    var dead = new Uint8Array(c.N), cnt = new Int32Array(c.N), best = T, s;
    c.attackable.forEach(function (a) { s = survivors(c, [a], dead, cnt); if (s < best) best = s; });
    var dead2 = new Uint8Array(cc.N), cnt2 = new Int32Array(cc.N), best2 = m * T;
    cc.attackable.forEach(function (a) {
      killWave(cc, [a], dead2, cnt2);
      for (s = 0, j = 0; j < cc.targets.length; j++) if (!dead2[cc.targets[j]]) s += wt[cc.targets[j]];
      if (s < best2) best2 = s;
    });
    var w1Before = { num: best, den: T, value: best / T }, w1After = { num: best2, den: m * T, value: best2 / (m * T) };
    // 防御性兜底：定理说不降，精确的单点档却降了 ⇒ 前提核验有疏漏，撤销证明
    if (!gap && best2 < best * m) gap = 'topology';
    var proven = !gap, terminal = c.outs[u].length === 0;
    // 下游合取（只读事实，供解释层如实归因）：术后是否真有保留节点必须【同时】等待 ≥ 2 个子入口。
    // need[x] = x 存活所必需的子入口集合：子入口 → {自身}；AND 节点 → 各依赖 need 的并集；OR 节点 → 各依赖 need 的交集（任一路活着即可）。
    // 从空集起迭代到最小不动点（单调，必收敛；含环时偏保守，只会少报不会多报）。
    var need = [], isSub = new Uint8Array(cc.N), changed = true, join = false, guard = 0;
    for (i = 0; i < cc.N; i++) need.push(new Uint8Array(m));
    ci.forEach(function (t, k2) { isSub[t] = 1; need[t][k2] = 1; });
    while (changed && guard++ <= cc.N * m + 2) {
      changed = false;
      for (i = 0; i < cc.N; i++) {
        if (isSub[i]) continue;
        var ds = cc.deps[i];
        for (j = 0; j < m; j++) {
          if (need[i][j] || !ds.length) continue;
          var hit = cc.isOr[i] ? 1 : 0;
          for (s = 0; s < ds.length; s++) { if (cc.isOr[i]) { if (!need[ds[s]][j]) { hit = 0; break; } } else if (need[ds[s]][j]) { hit = 1; break; } }
          if (hit) { need[i][j] = 1; changed = true; }
        }
      }
    }
    for (i = 0; i < cc.N && !join; i++) if (!isSub[i]) { for (s = 0, j = 0; j < m; j++) s += need[i][j]; if (s >= 2) join = true; }
    // 保权均值的精确值：先算术后（带权），算得出再取术前；任何一边算不出就没有精确结论
    var q = { correlated: !!opts.correlated, budget: opts.budget > 0 ? opts.budget : 0, failPct: opts.failPct || null }, ey = null;
    var qa = expectedExactQ(cc, { correlated: q.correlated, budget: q.budget, failPct: q.failPct, weights: wt, weightSum: m * T });
    if (qa) {
      var qb = typeof opts._base === 'function' && !q.failPct ? opts._base() : expectedExactQ(c, q);
      if (qb) ey = { before: qb.value, after: qa.value, cmp: cmpQ(qa, qb), rational: true };
    }
    var eyStatus = 'open', eyProof = '';
    if (ey) { eyStatus = ey.cmp >= 0 ? 'proven' : 'refuted'; eyProof = 'exact'; }
    if (proven && terminal && !(ey && ey.cmp < 0)) { eyStatus = 'proven'; eyProof = 'terminal-linearity'; }
    return {
      node: c.g.nodes[u].id, created: created.slice(), m: m, addedNodes: m - 1, totalWeight: T, subWeight: { num: 1, den: m },
      correlated: q.correlated, terminal: terminal, downstreamJoin: join,
      curveProven: proven, curveProof: proven ? 'folding' : '', curveGap: gap, curveGapDetail: gap === 'group' ? gapOut.detail || '' : '',
      w1Before: w1Before, w1After: w1After, w1Exact: true, w1Improved: best2 > best * m,
      eyStatus: eyStatus, eyProof: eyProof, eyExact: ey,
      status: !proven ? 'unproven' : eyStatus === 'proven' ? 'certified' : eyStatus === 'refuted' ? 'curve_only_ey_refuted' : 'curve_only_ey_open'
    };
  }
  // 对外入口：c = 术前图的 compile 结果，p = { node, created, graph }（graph 是术后图）。opts：correlated / budget / failPct。
  function weightedSplit(c, p, opts) { return p && p.graph ? weightedSplitOf(c, p, pinAttackable(c, compile(p.graph), p), opts) : null; }
  // 用别处找到的攻击集合收紧一条（启发式）W(k) 曲线：每个集合都是一次真实可行的攻击，只会让上界更贴近真值。
  function tightenCurve(c, curve, sets) {
    var pts = curve.points, T = curve.T, isAtk = new Uint8Array(c.N), dead = new Uint8Array(c.N), cnt = new Int32Array(c.N), changed = false, k;
    c.attackable.forEach(function (i) { isAtk[i] = 1; });
    for (k = 1; k < pts.length; k++) {
      var ids = sets[k];
      if (ids && !pts[k].exact) {
        var set = [], seen = new Uint8Array(c.N);
        ids.forEach(function (id) { var i = c.idx[id]; if (i != null && isAtk[i] && !seen[i]) { seen[i] = 1; set.push(i); } });
        if (set.length <= k) {
          var s = survivors(c, set, dead, cnt);
          if (s < pts[k].surv) { pts[k].surv = s; pts[k].w = T ? s / T : 0; pts[k].set = set.map(function (i) { return c.g.nodes[i].id; }); changed = true; }
        }
      }
      // W(k) 是「至多 k 刀」的最坏情形：不得高于 W(k-1)
      if (pts[k].surv > pts[k - 1].surv) { pts[k].surv = pts[k - 1].surv; pts[k].w = pts[k - 1].w; pts[k].set = pts[k - 1].set.slice(); pts[k].exact = pts[k].exact && pts[k - 1].exact; changed = true; }
    }
    return changed;
  }
  function curveSets(curve) { return curve.points.map(function (p) { return p.set; }); }

  // domain：'code' 只开真实工程里做得出来的手术（解环 / 拆打包枢纽 / 入口按需加载 / 假冗余）；
  //         'logic'（证明·电路·制度）才推荐「加 +2 节点 OR 独立旁路」与按分组拆仓；
  //         'workflow'（协作·工作流，v1.4）：打破返工环 / 取消传话筒中转（unhub）/ 关键岗位加兜底代班（backup）/ 假双保险。
  //         显式传入的 opts.domain 只要不是这三档之一（拼错、大小写不对、类型不对），一律回退 'logic'——
  //         绝不因为图自带 domain 就静默启用别的手术库；只有完全没传（undefined / null）时才沿用图自带的 domain。
  function surgeries(c, baseEv, mode, k, opts) {
    var asked = opts ? opts.domain : undefined;
    var domain = (asked == null ? cleanDomain(c.g.domain) : cleanDomain(asked)) || 'logic';
    // 契约（v1.4 审查修复）：code / logic 默认走【v1.3 兼容契约】——lossless / certified / monotone、曲线收紧规则、diagnose().dominated
    // 的判定与 v1.3 逐字相同（selftest 用 v1.3 引擎的输出指纹回归）。v1.4 的严格证明口径对旧两档是【显式 opt-in】：opts.strict === true。
    // workflow 是 v1.4 新场景、没有历史契约，恒为严格口径。无论哪种契约，严格口径的结论都以新增字段随结果给出
    // （proof / proven / reliabilityLossless / costNoWorse / strictLossless / certStatus），只追加、不改旧字段的含义。
    var strict = domain === 'workflow' || !!(opts && opts.strict === true);
    var fr = falseRedundancy(c, baseEv.blast);
    // v1.3：术后评估沿用术前的故障模型（独立 / 同组相关冲击），E[Y] 始终同口径对比。
    // 同口径硬约束：显式传入的 opts.correlated 与 baseEv 的口径不一致时（例如拿独立故障算出的 baseEv 却要求 { correlated: true }），
    // 必须先把术前 E[Y] 按指定口径重算并写回 baseEv（expected / correlated 两个字段同步更新，其余字段与故障模型无关），
    // 否则术前术后用的是两套故障模型，gain / dExpected / 依赖 dExpected 的无损认证都会被污染。
    // 本次实际采用的口径与术前基线随结果一并返回（result.correlated / result.baseExpected），调用方可直接核对。
    var corr = opts && opts.correlated != null ? !!opts.correlated : !!baseEv.correlated;
    if (corr !== !!baseEv.correlated) { baseEv.expected = expectedSurvival(c, 0, { correlated: corr }); baseEv.correlated = corr; }
    // v1.2：所有候选都在「目标集已锁定」的副本上构造，术前术后严格同一批目标
    var pc = pinTargets(c), caps = dict();
    pc._caps = caps;
    var pool = domain === 'code'
      ? [].concat(cycleCuts(pc), unbarrelCandidates(pc), extractCandidates(pc), lazyCandidates(pc), redundancyFixes(pc, fr))
      : domain === 'workflow'
        ? [].concat(cycleCuts(pc), backupCandidates(pc, baseEv.blast, true), redundancyFixes(pc, fr))
        : [].concat(cycleCuts(pc), splitCandidates(pc), backupCandidates(pc, baseEv.blast), redundancyFixes(pc, fr));
    // 传话筒候选分批进池：先取证据最强的 UNHUB_KEEP 个去重算；被淘汰（什么都没改善 / 无证据且只改善均值）几个就往下补几个，
    // 直到留下 UNHUB_KEEP 个、队列取完，或重算数达到 UNHUB_BUDGET（大图上的算力闸门；没轮到的数量如实记在 result.unhubScan.skipped）。
    var UNHUB_KEEP = 4, UNHUB_BUDGET = 24, uq = domain === 'workflow' ? unhubCandidates(pc) : null;
    if (uq) pool = pool.concat(uq.take(UNHUB_KEEP));
    var compiled = [];
    // 术前 E[Y] 的精确值（按本次口径）：只在需要「枚举证明」时才算，算一次缓存；算不出（图太大）记为 null。
    // opts.eyBudget：精确 E[Y] 的枚举预算（默认 EY_EXACT_BUDGET）；超出就是「算不出」，对应候选拿不到 'exact' 证明。
    var eyBase, eyBaseDone = false, eyBudget = opts && opts.eyBudget > 0 ? opts.eyBudget : 0;
    var baseExact = function () { if (!eyBaseDone) { eyBase = expectedExactQ(c, { correlated: corr, budget: eyBudget }); eyBaseDone = true; } return eyBase; };
    // 候选的术后精确 E[Y]（有理数，含 BigInt）只缓存在本次调用的局部 WeakMap 里，【绝不】挂到候选对象上——
    // 返回值必须能 JSON.stringify（BigInt 不可序列化）。与术前的严格比较结果写进 p.eyExact（只含浮点与符号）：
    //   before / after：展示用的浮点近似；cmp：术后相对术前的【精确】符号（1 升 / 0 相等 / -1 降），认证与证伪只看它，零容差。
    var eyCache = new WeakMap();
    var eyCompare = function (p, cc, eb) {
      var q = eyCache.get(p);
      if (q === undefined) { q = expectedExactQ(cc, { correlated: corr, budget: eyBudget }) || null; eyCache.set(p, q); }
      if (q == null) return false;
      p.eyExact = { before: eb.value, after: q.value, cmp: cmpQ(q, eb), rational: true };
      return true;
    };
    // 严格证明口径下，无论是否开启 strict，所有严格认证（proof / eyExact / certStatus / weightedSplit）
    // 都必须在「可被击中名单已按术前锁定（pinAttackable）」的术后图上核验，绝不允许目标出度变 0 后凭空获得免疫。
    var strictCache = new WeakMap();
    var strictViewOf = function (p, cc) {
      if (strict) return { cc: cc, ev: p.after };
      var hit = strictCache.get(p);
      if (hit) return hit;
      var ccS = pinAttackable(c, cc, p);
      hit = ccS === cc ? { cc: cc, ev: p.after } : { cc: ccS, ev: evaluate(ccS, { correlated: corr }) };
      strictCache.set(p, hit);
      return hit;
    };
    // 给一台已在图副本上重算过的候选（p.after / p.monotone 已就绪）打分并核发认证。幂等，可重复调用。
    var grade = function (p, cc) {
      p.gain = scoreOf(p.after, mode, k) - s0;
      p.dExpected = p.after.expected - baseEv.expected;
      p.cmp = curveCompare(baseEv.curve, p.after.curve);
      p.dNodes = cc.N - c.N; p.dEdges = cc.E - c.E;
      p.dCycles = cc.cyclic.length - c.cyclic.length;
      p.dBlast = p.after.maxBlast - baseEv.maxBlast;
      if (p.kind === 'extract') {
        if (!c.killSet) blastAll(c);
        var cycAfter = 0, ci2;
        for (ci2 = 0; ci2 < cc.N; ci2++) cycAfter += cc.inCycle[ci2];
        p.cycNodesAfter = cycAfter;
        var hi0 = c.idx[p.node], hi1 = cc.idx[p.node], hbAfter = 0, dec = [];
        if (hi1 != null) {
          var deadH = killWave(cc, [hi1]);
          for (ci2 = 0; ci2 < cc.targets.length; ci2++) {
            var ti2 = cc.targets[ci2];
            if (deadH[ti2]) hbAfter++;
          }
          if (hi0 != null && c.killSet && c.killSet[hi0]) {
            for (ci2 = 0; ci2 < c.targets.length; ci2++) {
              var tid0 = c.g.nodes[c.targets[ci2]].id, tiAfter = cc.idx[tid0];
              if (c.killSet[hi0][c.targets[ci2]] && tiAfter != null && !deadH[tiAfter]) dec.push(tid0);
            }
          }
        }
        p.hostBlastAfter = hbAfter;
        p.decoupledTargets = dec;
        if (p.hostSccBefore > 0 && p._origScc) {
          var remCyc = 0, sccSeen = dict(), sccCnt = 0;
          p._origScc.forEach(function (oid) {
            var ui = cc.idx[oid];
            if (ui != null && cc.inCycle[ui]) {
              remCyc++;
              if (!sccSeen[cc.comp[ui]]) { sccSeen[cc.comp[ui]] = 1; sccCnt++; }
            }
          });
          p.hostSccAfter = remCyc;
          p.hostSccCountAfter = sccCnt;
        } else {
          p.hostSccAfter = 0;
          p.hostSccCountAfter = 0;
        }
      }
      // 综合收益：当前偏好的分数增量为主，解环 / 消除假冗余 / 降低最大爆炸半径 / 符号搬家解耦为辅
      // 符号搬家只有在宿主仍服务剩余目标（hostBlastAfter > 0）时才计宿主解耦奖励，防止把全部调用方搬空变孤儿误记收益
      var extHostSplit = p.kind === 'extract' && p.hostBlastAfter > 0 && p.hostBlastAfter < p.hostBlastBefore;
      var extCycShrink = p.kind === 'extract' && p.cycNodesBefore > 0 && p.cycNodesAfter < p.cycNodesBefore;
      var extBonus = p.kind === 'extract'
        ? (extHostSplit ? 0.25 * (p.hostBlastBefore - p.hostBlastAfter) / Math.max(c.T, 1) : 0)
          + (extCycShrink ? 0.25 * (p.cycNodesBefore - p.cycNodesAfter) / p.cycNodesBefore : 0)
        : 0;
      p.benefit = p.gain + extBonus + 0.25 * Math.max(0, -p.dBlast) + (p.dCycles < 0 ? 0.3 + 0.02 * -p.dCycles : 0) + (p.kind === 'cycle' && p.cycNodesBefore ? 0.2 * (p.cycNodesBefore - p.cycNodesAfter) / p.cycNodesBefore : 0) + (p.kind === 'redundancy' ? 0.12 : 0) - 0.004 * Math.max(0, p.dNodes);
      // 「无损」认证（v1.4 收口：五类可能拿到无损标签的手术——解环 / 取消传话筒 / 拆打包枢纽 / 分组拆仓 / 入口按需加载——走同一道闸）。
      // p.proof 只有两种来源，缺了就不发标签；两条启发式上界之间的「逐档改善」、抽样估计的 E[Y] 都不算证据：
      //   'monotone'：定理。纯单调剪边（monotoneCut）或单调改接（monotoneRewire，unhub / unbarrel）逐节点核验通过 ⇒
      //               对任意故障集合术后倒下的只会更少：W(k) 逐档不降、E[Y] 真值不降都是定理。
      //   'exact'  ：枚举。不在定理内的手术（剪了 OR 输入 / 图含 ~> 覆盖 / 拆仓与按需加载会新增节点、改变目标个数）必须两样都拿出真值：
      //               ① curveProof：每一档（含画出来之外的档位）术后都是精确枚举且不低于术前上界；
      //               ② E[Y]：术前、术后都用 expectedExactQ 逐情形枚举出【有理数】精确值（不抽样、不用浮点、零容差），术后不低于术前。
      //                  哪怕只低 10^-14 也是真实损失：记为证伪（refuted / expected），绝不发标签。
      //               任何一样算不出来（图太大超出枚举预算）→ 没有证明 → 不发标签，界面如实说明。
      // 解环之外的四类还要求 strict：某个精确档位严格变好（解环的收益是环变小，本身由结构直接可见）。
      var sv = strictViewOf(p, cc), ccS = sv.cc, evS = sv.ev;
      var cmpS = evS === p.after ? p.cmp : curveCompare(baseEv.curve, evS.curve);
      var cp = curveProof(baseEv.curve, evS.curve), gated = p.kind === 'cycle' || p.kind === 'unhub' || p.kind === 'unbarrel' || p.kind === 'split' || p.kind === 'lazy_split';
      p.strict = cp.strict; p.curveProven = cp.noWorse; p.proof = ''; p.eyExact = null;
      if (gated && p.monotoneProof && (p.kind === 'cycle' || cp.strict)) p.proof = 'monotone';
      else if (gated && !p.monotoneProof && cp.noWorse && (p.kind === 'cycle' || cp.strict)) {
        var eb = baseExact();
        if (eb != null && eyCompare(p, ccS, eb) && p.eyExact.cmp >= 0) p.proof = 'exact';
      }
      p.proven = !!p.proof;
      // 认证分两层，不许混用：
      //   reliabilityLossless —— 只对【可靠性指标】负责：W(k) 逐档不降 + E[Y] 不降（上面的 'monotone' / 'exact' 证明）。
      //   costNoWorse         —— 结构成本的证明：节点数、依赖边数都是精确计数，术后两样都不多于术前（dNodes ≤ 0 且 dEdges ≤ 0）。
      //   lossless（「白捡的优化 / 严格支配」）= 两样都有证明。拆仓 / 按需加载要新增节点，可靠性再怎么获证也只是
      //   「可靠性无损、但要多花结构」的花钱换稳，不是严格支配——只发 reliabilityLossless，不发 lossless。
      p.reliabilityLossless = p.kind === 'cycle' ? (cmpS.noWorse && p.cycNodesAfter < p.cycNodesBefore && p.proven) : gated ? (cmpS.noWorse && p.proven && cp.strict) : false;
      p.costNoWorse = p.dNodes <= 0 && p.dEdges <= 0;
      p.strictLossless = p.reliabilityLossless && p.costNoWorse && (p.kind !== 'unhub' || p.evidence);
      // v1.3 的原判定，逐字保留（p._cut 即 v1.3 的 p.monotone：只认纯单调剪边）
      p.legacyCertified = p._cut || (!baseEv.curve.anyApprox && !p.after.curve.anyApprox && p.dExpected >= -1e-9);
      p.legacyLossless = p.kind === 'cycle' ? (p.cmp.noWorse && p.cycNodesAfter < p.cycNodesBefore && p.legacyCertified) : (p.kind === 'split' || p.kind === 'lazy_split' || p.kind === 'unbarrel') ? (p.cmp.noWorse && p.cmp.better) : false;
      p.contract = strict ? 'strict' : 'v1.3';
      p.certified = strict ? p.proven : p.legacyCertified;
      p.lossless = strict ? p.strictLossless : p.legacyLossless;
      // 治本与否：没破环、没降最大爆炸半径、也没抬高最坏曲线 W(k) → 只是改善了随机均值
      p.meanOnly = p.dCycles === 0 && p.dBlast >= -1e-9 && p.cmp.better === false && !(extCycShrink || extHostSplit);
      // 解环切口缩小了环、假冗余修复解除了共因、符号搬家缩小了环或真实分离了宿主目标，都算治本（排序上不降级）
      p.rootFix = !p.meanOnly || p.kind === 'redundancy' || (p.kind === 'cycle' && p.cycNodesAfter < p.cycNodesBefore) || extCycShrink || extHostSplit;
      p.siblings = p.siblings || [];
      // v1.6（研究笔记 XXV）：拆分类手术追加保权口径的只读结论；只算一次，不改上面任何等权口径字段
      if ((p.kind === 'split' || p.kind === 'lazy_split') && p.weightedSplit === undefined) p.weightedSplit = weightedSplitOf(c, p, ccS, { correlated: corr, budget: eyBudget, _base: baseExact });
    };
    // 认证结案（v1.4 审查修复）：「没拿到无损标签」有两种截然不同的情况，必须分开记——
    //   refuted：已【证明】它不是严格支配的改进。certGap 给出理由：
    //            'cost'（要新增节点 / 依赖，精确计数）、'curve'（某个术前已精确的档位上，术后上界严格更低 ⇒ W 真变差）、
    //            'expected'（E[Y] 精确值下降）、'nogain'（曲线全程精确且逐档相等、E[Y] 精确值不升、成本与环都没减少 ⇒ 什么也没改善）。
    //   open   ：证明不了、也否定不了——'curve'（有档位只是启发式上界）、'expected'（E[Y] 超出枚举预算，算不出精确值）、
    //            'strict'（可靠性确实不降、成本不增，但引擎的认证规则没给它发标签，它仍可能是一个弱支配改进）。
    //   inadmissible（审查修复 P0）：【语义不适用】，作为独立准入门槛在认证与展示前统一执行。
    //            凡是没有任何证据表明该环节只是转述（无 via 登记、名字/说明也没写传话 / 中转）的 unhub 候选，
    //            即便绕开它能改善 W(k) 或 E[Y] 且减少节点与边，也不能把真实业务加工步骤当成传话筒删除或发无损标签。
    //            它单独记为 certStatus = 'inadmissible'（certGap = 'evidence'，admissible = false），同时把纯数字结案结果如实写进
    //            p.mathStatus / p.mathGap（'certified' / 'refuted' / 'open'）。
    var settle = function (p, cc) {
      var sv = strictViewOf(p, cc), ccS = sv.cc, evS = sv.ev;
      var bp = baseEv.curve.points, ap = evS.curve.points, nb = bp.length - 1, kmax = Math.min(nb, ap.length - 1), k;
      var inadm = p.kind === 'unhub' && !p.evidence;
      var done = function (st, gap) {
        p.mathStatus = st; p.mathGap = gap; p.admissible = !inadm;
        if (inadm) { p.certStatus = 'inadmissible'; p.certGap = 'evidence'; } else { p.certStatus = st; p.certGap = gap; }
      };
      if (p.reliabilityLossless && p.costNoWorse) return done('certified', '');
      if (!p.costNoWorse) return done('refuted', 'cost');
      // 显示值永远是真值的上界：术前该档精确、术后上界还更低 ⇒ 真值确实下降
      for (k = 1; k <= kmax; k++) if (bp[k].exact && ap[k].w < bp[k].w - 1e-9) return done('refuted', 'curve');
      if (p.eyExact && p.eyExact.cmp < 0) return done('refuted', 'expected');
      // 单调手术的「可靠性不降」是定理，不依赖曲线枚举；其余手术必须先有逐档枚举证明
      if (!p.monotoneProof && !p.curveProven) return done('open', 'curve');
      var eb = baseExact();
      if (eb == null || !eyCompare(p, ccS, eb)) return done('open', p.monotoneProof ? 'strict' : 'expected');
      if (p.eyExact.cmp < 0) return done('refuted', 'expected');
      var bFull = !baseEv.curve.anyApprox && (nb >= baseEv.curve.attackable || bp[nb].surv === 0);
      var noGain = !p.strict && p.curveProven && bFull && p.eyExact.cmp <= 0 && p.dNodes >= 0 && p.dEdges >= 0 && p.dCycles >= 0 && !(p.cycNodesAfter < p.cycNodesBefore);
      return noGain ? done('refuted', 'nogain') : done('open', 'strict');
    };
    var keepable = function (p) { return (p.rootFix || p.gain > 1e-9 || p.dExpected > 1e-9) && (p.kind !== 'unhub' || p.evidence); };
    var s0 = 0, baseTightened = false;
    for (;;) {
    for (var ci = compiled.length; ci < pool.length; ci++) {
      var p0 = pool[ci], cc0 = compilePinned(c, p0, strict);
      p0.after = evaluate(cc0, { correlated: corr });
      p0.targetsBefore = c.T; p0.targetsAfter = cc0.T;
      // monotoneProof：v1.4 的单调性证明（纯单调剪边，或 unhub / unbarrel 的单调改接）。
      // monotone：v1.3 字段。兼容契约下只认纯单调剪边（与 v1.3 相同，下面的曲线收紧也因此与 v1.3 相同）；严格口径下等于 monotoneProof。
      p0._cut = monotoneCut(c, p0, cc0);
      p0.monotoneProof = p0._cut || ((p0.kind === 'unhub' || p0.kind === 'unbarrel') && monotoneRewire(c, strict ? cc0 : pinAttackable(c, cc0)));
      p0.monotone = strict ? p0.monotoneProof : p0._cut;
      compiled.push(cc0);
    }
    // 同口径严格对比：纯单调剪边时，术后找到的任何攻击集合对术前图同样可行且杀伤只多不少，
    // 用它收紧术前曲线；再用术前的最坏集合作种子收紧术后曲线。两步之后 W_after(k) ≥ W_before(k) 逐档成立，
    // 启发式搜索的抖动不会再把数学上无损的解环标成「有得有失」。
    pool.forEach(function (p) { if (p.monotone && (baseEv.curve.anyApprox || p.after.curve.anyApprox) && tightenCurve(c, baseEv.curve, curveSets(p.after.curve))) baseTightened = true; });
    if (baseTightened) baseEv.margin = minMargin(baseEv.curve);
    pool.forEach(function (p, pi) { if ((p.kind === 'cycle' || p.kind === 'unhub' || (p.kind === 'unbarrel' && p.monotone)) && p.after.curve.anyApprox && tightenCurve(compiled[pi], p.after.curve, curveSets(baseEv.curve))) p.after.margin = minMargin(p.after.curve); });
    s0 = scoreOf(baseEv, mode, k);
    pool.forEach(function (p, pi) { grade(p, compiled[pi]); });
    // 每一轮都对全池重新打分（术前曲线可能刚被新一批候选找到的攻击集合收紧；收紧与打分都是幂等的）
    if (!uq || !uq.left() || uq.built >= UNHUB_BUDGET) break;
    var okU = pool.filter(function (p) { return p.kind === 'unhub' && keepable(p); }).length;
    if (okU >= UNHUB_KEEP) break;
    var more = uq.take(Math.min(UNHUB_KEEP - okU, UNHUB_BUDGET - uq.built));
    if (!more.length && !uq.left()) break;
    pool = pool.concat(more);
    }
    // unhubScan.evaluated 由池子里实际重算过的 unhub 候选【数出来】（每条都有 after），不沿用任何计数器；relays === evaluated + skipped。
    var unhubDone = pool.filter(function (p) { return p.kind === 'unhub' && p.after && p.after.curve; }).length;
    var unhubScan = uq ? { relays: uq.total, evaluated: unhubDone, skipped: uq.left(), inapplicable: uq.inapplicable, inadmissible: 0 } : { relays: 0, evaluated: 0, skipped: 0, inapplicable: 0, inadmissible: 0 };
    // evaluated：本次【全部】在图副本上真实重算过的候选，一条不少、互不嵌套——在任何筛选 / 合并 / 排名之前留底。
    // 诊断（diagnose）只认这份名单；list / all / variants 是给界面看的展示分组，怎么合并、怎么换代表都不影响数学结论。
    pool.forEach(function (p, pi) { settle(p, compiled[pi]); });
    // unhubScan.inadmissible：重算过、但因没有转述证据被判「语义不适用」的中转环节数（不是数学证伪，见 settle）
    unhubScan.inadmissible = pool.filter(function (p) { return p.certStatus === 'inadmissible'; }).length;
    var evaluated = pool.slice();
    // 什么都没改善的候选（最坏没降、均值也没涨）不上手术单；符号搬家要求缩环、真实分离宿主目标（hostBlastAfter > 0）、提升 W(k) 或有显著收益
    pool = pool.filter(function (p) {
      if (p.kind === 'extract') return p.dCycles < 0 || p.cycNodesAfter < p.cycNodesBefore || (p.hostBlastAfter > 0 && p.hostBlastAfter < p.hostBlastBefore) || p.dBlast < -1e-9 || p.cmp.better || p.gain > 1e-6;
      return p.rootFix || p.gain > 1e-9 || p.dExpected > 1e-9;
    });
    // 传话筒手术的独立语义准入：没有证据表明该节点只是转述（无 via 登记、名字与说明也没写传话 / 中转）
    // → 无论数字指标是否上升，都不能把真实业务加工步骤当成传话筒推荐删除。
    pool = pool.filter(function (p) { return p.kind !== 'unhub' || p.evidence; });
    // 对称兄弟合并。
    var rank = rankSurg;
    var merged = [];
    pool.forEach(function (p) { p.twins = []; p.variants = []; p.unverified = []; });
    if (domain === 'workflow') {
      // 协作·工作流（v1.4 新场景，严格口径）：只有同时满足 ① 同类手术，② 作用节点是结构孪生（twinKey），
      // ③ 两张术后图按节点对应改名后是同一张图（sameEffect：同构证明 + 实测交叉核对）时，才并进排名靠前者的 siblings。
      // 证明不了等效（哪怕数字碰巧一样）就各自保留为独立候选；「单点连坐的目标集合相同」不是合并依据。siblings 与 twins 相同。
      var twins = dict();
      pool.slice().sort(rank).forEach(function (p) {
        if (!p.node || c.idx[p.node] == null) { merged.push(p); return; }
        var key = p.kind + '|' + twinKey(c, c.idx[p.node]), reps = twins[key] || (twins[key] = []), rep = null;
        for (var ri = 0; ri < reps.length && !rep; ri++) if (sameEffect(reps[ri], p)) rep = reps[ri];
        if (!rep) { reps.push(p); merged.push(p); return; }
        if (rep.siblings.indexOf(p.node) < 0) rep.siblings.push(p.node);
        p.twinOf = rep.node;
      });
      merged.forEach(function (p) { p.twins = p.siblings.slice(); });
    } else {
      // code / logic：占位规则与 v1.1–v1.3 逐字相同——同类手术、作用节点单点连坐的目标集合完全相同 → 只留排名最高的一条，
      // 其余记入 siblings。siblings 的含义不变：「连坐集合相同的一家」，它【不等于】「给谁做手术效果都一样」。
      var seenMask = dict();
      pool.slice().sort(rank).forEach(function (p) {
        if (!p.node || p.kind === 'extract' || c.idx[p.node] == null) { merged.push(p); return; }
        var key = p.kind + '|' + targetMask(c, c.idx[p.node]), rep = seenMask[key];
        if (!rep) { seenMask[key] = p; merged.push(p); return; }
        [p.node].concat(p.siblings).forEach(function (id) { if (id !== rep.node && rep.siblings.indexOf(id) < 0) rep.siblings.push(id); });
        (rep._absorbed = rep._absorbed || []).push(p);
      });
      // v1.4 追加的如实披露（不改上面的名单与排名）：把每一家的成员逐个核对，分成三类——
      //   twins     ：与代表【可证明等效】（结构孪生 + 两张术后图改名后是同一张图，见 isoProof / sameEffect）；
      //   variants  ：效果与代表不同（或证明不了相同）→ 各自在图副本上真实重算，带着自己的数字单列，界面可单独预览 / 采纳；
      //   unverified：超出核对名额、没算过的成员——只说「连坐范围相同」，不声称等效。
      // 例：cards/index.ts 与 5 张卡片连坐集合相同，但给枢纽加旁路 W(1) 0% → 100%，给卡片加旁路 W(1) 不变——前者进 variants，不冒充兄弟。
      var VARIANT_CAP = 3, TWIN_CHECKS = 64;
      merged.forEach(function (rp) {
        if (!rp.siblings.length) { delete rp._family; delete rp._absorbed; return; }
        var handled = dict(), checks = 0, repKey = twinKey(c, c.idx[rp.node]);
        handled[rp.node] = 1;
        var place = function (q) { // q：已重算的同家族候选
          handled[q.node] = 1;
          if (twinKey(c, c.idx[q.node]) === repKey && sameEffect(rp, q)) { rp.twins.push(q.node); q.twinOf = rp.node; return; }
          for (var vi = 0; vi < rp.variants.length; vi++) if (sameEffect(rp.variants[vi], q)) { rp.variants[vi].twins.push(q.node); q.twinOf = rp.variants[vi].node; return; }
          q.siblings = []; q.twins = q.twins || []; q.variants = []; q.unverified = []; q.variantOf = rp.node;
          rp.variants.push(q);
        };
        var fam = (rp._family || []).slice();
        (rp._absorbed || []).forEach(function (q) { fam = fam.concat(q._family || []); place(q); });
        fam.forEach(function (b) {
          if (handled[b.id] || rp.kind !== 'backup') return;
          handled[b.id] = 1;
          var key = twinKey(c, b.i), q = null, cq = null, vi;
          var make = function () { if (!q) { q = buildBackup(pc, b, false); cq = compilePinned(c, q, strict); } return q; };
          // 等效证明只需要术后图本身（同构是结构事实，不必重算）
          if (key === repKey && checks < TWIN_CHECKS) { checks++; if (isoProof(rp, make())) { rp.twins.push(b.id); return; } }
          for (vi = 0; vi < rp.variants.length; vi++) if (rp.variants[vi].kind === 'backup' && twinKey(c, c.idx[rp.variants[vi].node]) === key && checks < TWIN_CHECKS) { checks++; if (isoProof(rp.variants[vi], make())) { rp.variants[vi].twins.push(b.id); return; } }
          if (rp.variants.length >= VARIANT_CAP) { rp.unverified.push(b.id); capNote(pc, 'VARIANT_CAP', 1); return; }
          make();
          q.after = evaluate(cq, { correlated: corr });
          q.targetsBefore = c.T; q.targetsAfter = cq.T; q.monotone = false; q.monotoneProof = false; q._cut = false;
          grade(q, cq); settle(q, cq); evaluated.push(q);
          q.twins = []; q.variants = []; q.unverified = []; q.variantOf = rp.node;
          rp.variants.push(q);
        });
        rp.siblings.forEach(function (id) { if (!handled[id]) { rp.unverified.push(id); capNote(pc, 'VARIANT_CAP', 1); } });
        rp.variants.sort(rank);
        delete rp._family; delete rp._absorbed;
        rp.variants.forEach(function (v) { delete v._family; delete v._absorbed; });
      });
    }
    pool = merged;
    var cycleLossless = evaluated.some(function (p) { return p.kind === 'cycle' && p.lossless; });
    var CAT = { cycle: 'cycle', unbarrel: 'unbarrel', unhub: 'unbarrel', split: 'decouple', backup: 'decouple', lazy_split: 'decouple', extract: 'decouple', redundancy: 'redundancy' };
    var kinds = { cycle: [], unbarrel: [], decouple: [], redundancy: [] };
    pool.forEach(function (p) { kinds[CAT[p.kind]].push(p); });
    var top = [], rest = [];
    ['cycle', 'unbarrel', 'decouple', 'redundancy'].forEach(function (kd) {
      // 解环类：无损的切口优先上榜（与「偏好反推」里“循环是白捡的优化”保持一致）
      kinds[kd].sort(kd === 'cycle' ? function (a, b) { return (b.lossless ? 1 : 0) - (a.lossless ? 1 : 0) || rank(a, b); } : rank);
      if (kinds[kd].length) { top.push(kinds[kd][0]); rest = rest.concat(kinds[kd].slice(1)); }
    });
    rest.sort(rank);
    // 同一节点 / 同一 OR 门不重复开刀（符号搬家按 宿主+符号组 区分）
    var key = function (p) { return p.kind === 'extract' ? 'extract:' + p.node + ':' + (p.symbols || []).join(',') : p.kind + ':' + (p.node || p.or || JSON.stringify(p.cuts)); }, used = dict();
    top.forEach(function (p) { used[key(p)] = 1; });
    while (top.length < 3 && rest.length) { var p = rest.shift(); if (!used[key(p)] && p.benefit > 1e-6) { used[key(p)] = 1; top.push(p); } }
    // 治本优先：仅改善均值的手术严格排在任何治本手术之后
    top.sort(rank);
    // 有无损解环可做时，它必须留在手术单上（否则诊断说“白捡”、手术单却看不到）
    var keepCyc = top.filter(function (p) { return p.kind === 'cycle' && p.lossless; })[0];
    if (keepCyc && top.indexOf(keepCyc) > 2) { top.splice(top.indexOf(keepCyc), 1); top.splice(2, 0, keepCyc); }
    top = top.slice(0, 3);
    // v1.9：同一个循环的多种剪法并列挂在首张解环卡片的 altCuts 上，不默认只推第一种（保留稳定序号 cutIdx，无循环引用）
    kinds.cycle.forEach(function (q, qi) { q.cutIdx = qi; q.altCuts = []; });
    var mainCyc = top.filter(function (q) { return q.kind === 'cycle'; })[0];
    if (mainCyc && kinds.cycle.length > 1) {
      mainCyc.altCuts = kinds.cycle.filter(function (q) { return q !== mainCyc; });
    }
    // offList（v1.4 审查修复：诊断与手术单闭环）：已获证无损（lossless）、却没排进 Top 3 的候选，一条不落地单列出来，
    // 每条都带完整的术后图与重算数字，界面在手术单里照常展示 / 预览 / 采纳（见 surgeryView）。
    // 已被证明与另一条候选等效而并入其 twins 的（twinOf）不重复列出：它的代表要么在 list、要么也在 offList。
    // 同一个环的另一种无损切法是「同一台手术的备选刀口」：榜上已有无损解环时不重复单列（keepCyc 保证它一定在榜上）。
    var offList = offListOf(evaluated, top);
    // v1.9.1：代码场景下单独汇总「能缩小循环的符号搬家」（不占前 3 名额，按减少的环内文件数排序），并在单一图副本上合并重算总缩环效果
    var cycleExtracts = [], cycleExtractsCombined = null;
    if (domain === 'code') {
      var allCe = pool.filter(function (p) { return p.kind === 'extract' && p.cycNodesBefore > 0 && p.cycNodesAfter < p.cycNodesBefore; });
      allCe.sort(function (a, b) {
        return (b.cycNodesBefore - b.cycNodesAfter) - (a.cycNodesBefore - a.cycNodesAfter)
          || (a.dCycles - b.dCycles)
          || rank(a, b);
      });
      var inTopCe = allCe.filter(function (p) { return top.indexOf(p) >= 0; });
      var outTopCe = allCe.filter(function (p) { return top.indexOf(p) < 0; }).slice(0, 5);
      cycleExtracts = inTopCe.concat(outTopCe).sort(function (a, b) {
        return (b.cycNodesBefore - b.cycNodesAfter) - (a.cycNodesBefore - a.cycNodesAfter)
          || (a.dCycles - b.dCycles)
          || rank(a, b);
      });
      if (cycleExtracts.length >= 2) {
        var gComb = cloneGraph(c.g);
        cycleExtracts.forEach(function (p) { applyExtractOp(gComb, p.node, p.symbols, p.callers, p.extDeps); });
        var ccComb = compile(gComb), cycComb = 0, cycBase0 = 0, ciC;
        for (ciC = 0; ciC < c.N; ciC++) cycBase0 += c.inCycle[ciC];
        for (ciC = 0; ciC < ccComb.N; ciC++) cycComb += ccComb.inCycle[ciC];
        cycleExtractsCombined = {
          count: cycleExtracts.length,
          cycNodesBefore: cycBase0,
          cycNodesAfter: cycComb,
          cyclesBefore: c.cyclic.length,
          cyclesAfter: ccComb.cyclic.length
        };
      }
    }
    evaluated.forEach(function (p) { if (p._origScc) delete p._origScc; });
    // caps：本次候选生成 / 重算中每道上限各挡掉了多少（0 = 没触发）。UNHUB_BUDGET 与 unhubScan.skipped 同值。
    var capsOut = { CLASS_CAP: 0, TWIN_CAP: 0, HI_CAP: 0, VARIANT_CAP: 0, UNHUB_BUDGET: unhubScan.skipped };
    Object.keys(caps).forEach(function (kc) { capsOut[kc] = (capsOut[kc] || 0) + caps[kc]; });
    return { caps: capsOut, list: top, offList: offList, cycleExtracts: cycleExtracts, cycleExtractsCombined: cycleExtractsCombined, strict: strict, contract: strict ? 'strict' : 'v1.3', all: pool.slice().sort(rank), evaluated: evaluated, domain: domain, falseRedundancy: fr, missing: { cycle: !kinds.cycle.length, decouple: !kinds.decouple.length && !kinds.unbarrel.length, redundancy: !kinds.redundancy.length }, poolSize: pool.length, unhubScan: unhubScan, cycleLossless: cycleLossless, baseTightened: baseTightened, correlated: corr, baseExpected: baseEv.expected };
  }

  // 治本优先的排序（手术单 / 榜外名单 / variants 共用）
  function rankSurg(a, b) { return (a.rootFix ? 0 : 1) - (b.rootFix ? 0 : 1) || b.benefit - a.benefit; }
  // 榜外获证名单的【唯一】生成规则：surgeries() 首次生成、swapVariant() 换代表之后都调它，名单永远由（evaluated, 当前 Top 3）推出来，
  // 不存在「另一份需要手工同步的展示名单」——同一候选不可能同时在榜上和榜外，也不会因为换代表而从两边都消失。
  function offListOf(evaluated, top) {
    var cycTop = top.some(function (q) { return q.kind === 'cycle' && (q.lossless || (q.altCuts && q.altCuts.some(function (a) { return a.lossless; }))); });
    var off = (evaluated || []).filter(function (p) { return p.lossless && top.indexOf(p) < 0 && !p.twinOf && !(p.kind === 'cycle' && cycTop); }).sort(rankSurg);
    off.forEach(function (p) { p.siblings = p.siblings || []; p.twins = p.twins || []; p.variants = p.variants || []; p.unverified = p.unverified || []; });
    return off;
  }
  // 换代表（界面「改看这一台」，v1.4 审查修复 P1）：把手术单第 i 台（按 surgeryView 的下标）的第 j 个 variant 换上来。
  //   · i 在 Top 3 内：variant 顶替原代表占住这个名次，原代表退为它的备选（可再换回）；随后按 offListOf 重新推出榜外名单——
  //     换上来的 variant 若原本单列在榜外，它从榜外消失（不会同时占两个位置）；被换下的原代表若持有无损认证，它进入榜外（不会就此看不到）。
  //   · i 在榜外：榜外只列获证方案，不能把别的方案换进这一栏。variant 自己已在名单上（它也获证）时返回它的位置供界面跳转；否则返回 null。
  // 只改展示分组（list / offList / all 与候选的 variants 归属）；evaluated 与每台候选的重算数字、认证结论一概不动。
  // 返回 { swapped, index, cand }：index 是该 variant 现在在 surgeryView 里的下标。
  function swapVariant(surg, i, j) {
    if (!surg || !surg.list) return null;
    var view = surgeryView(surg), p = view[i], v = p && p.variants && p.variants[j];
    if (!v) return null;
    if (i >= surg.list.length) { var at = view.indexOf(v); return at >= 0 ? { swapped: false, index: at, cand: v } : null; }
    var others = p.variants.filter(function (x) { return x !== v; });
    v.variants = [p].concat(others); v.unverified = p.unverified || []; v.twins = v.twins || [];
    v.siblings = [p.node].concat(p.twins || [], v.twins, v.unverified);
    others.forEach(function (o) { v.siblings.push(o.node); (o.twins || []).forEach(function (t) { v.siblings.push(t); }); });
    p.variants = []; p.unverified = [];
    p.variantOf = v.node; delete v.variantOf;
    others.forEach(function (o) { o.variantOf = v.node; });
    surg.list[i] = v;
    var k = surg.all ? surg.all.indexOf(p) : -1; if (k >= 0) surg.all[k] = v;
    surg.offList = offListOf(surg.evaluated || flatCands(surg), surg.list);
    return { swapped: true, index: i, cand: v };
  }
  // v1.9：切换同一循环的备选剪法（界面并列选择器「切换看这种」），不改动 evaluated / all 与任何诊断结论。
  function swapCycleCut(surg, i, j) {
    if (!surg || !surg.list || i < 0 || i >= surg.list.length) return null;
    var p = surg.list[i], v = p && p.kind === 'cycle' && p.altCuts && p.altCuts[j];
    if (!v) return null;
    var others = p.altCuts.filter(function (x) { return x !== v; });
    v.altCuts = [p].concat(others).sort(function (a, b) { return (a.cutIdx || 0) - (b.cutIdx || 0); });
    p.altCuts = [];
    var prevAt = surg.list.indexOf(v);
    surg.list[i] = v;
    if (prevAt >= 0 && prevAt !== i) surg.list[prevAt] = p;
    surg.offList = offListOf(surg.evaluated || flatCands(surg), surg.list);
    return { swapped: true, index: i, cand: v };
  }

  /* ---------- 结构诊断：Dominated vs Pareto ---------- */
  // 「白捡的优化」（dominated）只认有证明的无损手术：① 被认证无损的解环切口；② 被认证无损的拆仓 / 拆枢纽 / 取消传话筒。
  // v1.4 修正：假双保险【不】算白捡。它只说明「OR 的几路共用一个单点，那个单点一倒几路齐断」，
  // 并不说明其中哪一路是多余的——反例：A <- 公共源, 甲；B <- 公共源, 乙；交付 <- A, B [or]。公共源能一刀击穿两路，
  // 但单独抽掉甲时是 B 在保住交付；删掉 B 这一路，交付立刻失效。所以既不能说「删一路不会更糟」，
  // 修它（给一路换独立来源 / 另接旁路）也要多花一个节点，是有代价的加固。诊断里只把它作为如实提示列出（lossless: false）。
  // v1.4 审查修复：
  //   · 诊断只扫 surg.evaluated（全部已重算候选的平铺名单）。surg.all 在 code / logic 下已按连坐掩码合并、效果不同的成员收在 variants 里，
  //     只看顶层代表会漏掉「代表没获证、variant 获证」的情况；界面换代表（swapVariant）也不应改变同一张图的客观结论。
  //     旧调用方没给 evaluated 时，把 all / list 连同各自的 variants 摊平后使用。
  //   · 「白捡」只认 lossless（可靠性证明 + 成本不增证明）；可靠性获证但要新增节点 / 依赖的手术单列为 costed（花钱换稳，不算被支配）。
  //   · unresolved：既没获证、也没被证伪的候选（certStatus === 'open'，见 surgeries 里的 settle）。只要有一条，就不得宣称帕累托前沿。
  function flatCands(surg) {
    if (surg.evaluated) return surg.evaluated;
    var out = [], seen = [], walk = function (p) { if (!p || seen.indexOf(p) >= 0) return; seen.push(p); out.push(p); (p.variants || []).forEach(walk); };
    (surg.all || surg.list || []).forEach(walk);
    return out;
  }
  // 严格口径下的「获证无损」：引擎产出的候选读 strictLossless（与契约无关）；手工构造的旧式候选没有该字段时读 lossless。
  function SL(p) { return p.strictLossless != null ? !!p.strictLossless : !!p.lossless; }
  function certState(p) {
    if (SL(p)) return 'certified';
    if (p.certStatus) return p.certStatus;
    // 旧式候选没有结案记录：能确定要多花结构的算已证伪，其余一律按「未决」保守处理
    return p.dNodes > 0 || p.dEdges > 0 ? 'refuted' : 'open';
  }
  // 契约分流（v1.4 审查修复）：
  //   · surg.strict === true（workflow 恒为真；code / logic 须显式 opts.strict）→ 返回严格口径诊断（diagnoseStrict）。
  //   · 否则（code / logic 的默认，以及没有 strict 标记的旧式入参）→ 【v1.3 兼容契约】：dominated / reasons 与 v1.3 的 diagnose() 逐字相同
  //     （循环看 cycleLossless、检出假双保险即计入、耦合只看 list 里的 lossless 拆仓 / 按需加载 / 拆枢纽）。
  //     严格口径的完整结论作为新增字段 strictView 一并返回，界面据此如实披露两种口径的差异；旧字段一个不改。
  function diagnose(baseEv, surg) {
    var strict = surg.strict != null ? !!surg.strict : surg.domain === 'workflow';
    var sv = diagnoseStrict(baseEv, surg);
    sv.contract = 'strict';
    if (strict) return sv;
    var m = baseEv.metrics, reasons = [];
    if (m.sccCount) reasons.push({ type: 'cycle', n: m.sccCount, lossless: !!surg.cycleLossless });
    if (surg.falseRedundancy.length) reasons.push({ type: 'redundancy', n: surg.falseRedundancy.length, items: surg.falseRedundancy });
    var lossless = (surg.list || []).filter(function (p) { return p.lossless && (p.kind === 'split' || p.kind === 'lazy_split' || p.kind === 'unbarrel'); });
    if (lossless.length) reasons.push({ type: 'coupling', n: lossless.length });
    var w1 = baseEv.curve.points[1] ? baseEv.curve.points[1].w : 1;
    return { dominated: reasons.some(function (r) { return r.type !== 'cycle' || r.lossless; }), reasons: reasons, w1: w1, reuse: m.reuse, compression: m.compression, depth: m.depth, maxBlast: baseEv.maxBlast, contract: 'v1.3', strictView: sv };
  }
  function diagnoseStrict(baseEv, surg) {
    var m = baseEv.metrics, reasons = [], cands = flatCands(surg), onList = surg.list || [];
    // 循环只有在「确实存在无损解环切口」时才算白捡的优化；否则（如只能剪 OR 冗余边、或含非单调覆盖）如实标成需要权衡
    var strictCyc = cands.some(function (p) { return p.kind === 'cycle' && SL(p); });
    var cycLossless = surg.evaluated ? strictCyc : ((!!surg.cycleLossless && surg.strict !== false) || strictCyc);
    if (m.sccCount) reasons.push({ type: 'cycle', n: m.sccCount, lossless: cycLossless });
    if (surg.falseRedundancy.length) reasons.push({ type: 'redundancy', n: surg.falseRedundancy.length, items: surg.falseRedundancy, lossless: false });
    var COUPLING = { split: 1, lazy_split: 1, unbarrel: 1, unhub: 1 };
    var lossless = cands.filter(function (p) { return SL(p) && COUPLING[p.kind]; });
    // offList：获证方案里没排进手术单 Top 3 的条数；offListShown：其中能在手术单「榜外获证方案」里直接查看 / 采纳的条数
    // （surgeries() 的 offList 里有它本身，或有与它已证明等效的代表）。两者相等才算诊断与手术单闭环；引擎自己产出的结果恒相等。
    var view = surgeryView(surg), reach = function (p) { return view.some(function (q) { return q === p || (p.twinOf && (q.node === p.twinOf || (q.twins || []).indexOf(p.node) >= 0)); }); };
    var off = lossless.filter(function (p) { return onList.indexOf(p) < 0; });
    if (lossless.length) reasons.push({ type: 'coupling', n: lossless.length, lossless: true, nodes: lossless.map(function (p) { return p.node; }), offList: off.length, offListShown: off.filter(reach).length, onList: lossless.length - off.length });
    var costed = cands.filter(function (p) { return p.reliabilityLossless && !SL(p) && certState(p) !== 'inadmissible' && !p.costNoWorse; });
    if (costed.length) reasons.push({ type: 'costed', n: costed.length, lossless: false, nodes: costed.map(function (p) { return p.node; }), maxNodes: Math.max.apply(null, costed.map(function (p) { return p.dNodes || 0; })), maxEdges: Math.max.apply(null, costed.map(function (p) { return p.dEdges || 0; })) });
    var w1 = baseEv.curve.points[1] ? baseEv.curve.points[1].w : 1;
    // 诚实边界：搜索或证明不完整时，「没找到无损方案」不等于「不存在」。
    //   searchBounded —— 传话筒候选超出重算名额（unhubScan.skipped > 0），有中转环节根本没被算过；
    //   partial       —— W(k) 的精确枚举预算耗尽：术前曲线或某条候选的术后曲线有档位只是启发式近似上界；
    //   unresolved    —— 有候选的认证悬而未决（曲线无法逐档证明 / E[Y] 算不出精确值 / 可靠性不降但没发标签）。
    var skipped = surg.unhubScan ? surg.unhubScan.skipped || 0 : 0;
    var approxCands = cands.filter(function (p) { return p.after && p.after.curve && p.after.curve.anyApprox; }).length;
    var partial = !!baseEv.curve.anyApprox || approxCands > 0;
    // 审查修复 P1：inadmissible（语义不适用）不属于数学结案集合。单独数出来；其中纯按数字仍未被证伪的（mathStatus !== 'refuted'）
    // 记为 inadmissibleOpen——只要有一条，就不得说「全部已评估候选都已结案、没有一台同时不亏」。
    var inadm = cands.filter(function (p) { return certState(p) === 'inadmissible'; });
    var inadmOpen = inadm.filter(function (p) { return p.mathStatus !== 'refuted'; });
    var open = cands.filter(function (p) { return certState(p) === 'open'; }), gaps = { curve: 0, expected: 0, strict: 0 };
    open.forEach(function (p) { var g = p.certGap || 'strict'; gaps[g] = (gaps[g] || 0) + 1; });
    var dominated = reasons.some(function (r) { return r.lossless === true; });
    // 审查修复：所有候选生成上限（CLASS_CAP / TWIN_CAP / HI_CAP / VARIANT_CAP / unhubScan.skipped 以及其余生成器的名额）是否触发，逐项如实记录；
    // 曲线近似按「术前 / 候选术后」分开记。任何一道上限触发，都说明有候选根本没被生成或没被重算 → 记入 bounded，结论只对「实际评估过的候选」负责。
    var caps = { CLASS_CAP: 0, TWIN_CAP: 0, HI_CAP: 0, VARIANT_CAP: 0 }, capsHit = [], capDropped = 0;
    Object.keys(surg.caps || {}).forEach(function (kc) { caps[kc] = surg.caps[kc] || 0; });
    caps.UNHUB_BUDGET = skipped;
    Object.keys(caps).forEach(function (kc) { if (caps[kc] > 0) { capsHit.push(kc); capDropped += caps[kc]; } });
    var capped = capsHit.length > 0;
    var bounded = skipped > 0 || capped || partial || open.length > 0 || inadmOpen.length > 0;
    // provenPareto 是历史字段名：它只表示「本次实际评估的候选全部结案、没有上限触发、曲线全程精确，且其中没有获证无损方案」，
    // 即 catalogSettled && !dominated——是相对于本引擎有限手术库的结论，【不是】全局帕累托前沿的证明。界面文案据此限定措辞。
    // settled：数学上已结案（获证或已证伪）的候选数 = candidates − unresolved − inadmissible；诊断结论只对这一部分（外加 mathStatus 已证伪的不适用项）负责。
    return { dominated: dominated, searchBounded: skipped > 0 || capped, capped: capped, partial: partial, unresolved: open.length, inadmissible: inadm.length, inadmissibleOpen: inadmOpen.length, bounded: bounded, catalogSettled: !bounded, provenPareto: !dominated && !bounded, scope: 'evaluated-catalog',
      bounds: { caps: caps, capsHit: capsHit, capDropped: capDropped, curveApprox: { base: !!baseEv.curve.anyApprox, candidates: approxCands }, unhubSkipped: skipped, unhubRelays: surg.unhubScan ? surg.unhubScan.relays || 0 : 0, baseApprox: !!baseEv.curve.anyApprox, approxCandidates: approxCands, candidates: cands.length, unresolved: open.length, unresolvedGaps: gaps, unresolvedNodes: open.map(function (p) { return p.node || p.or || ''; }), costed: costed.length,
        settled: cands.length - open.length - inadm.length, inadmissible: inadm.length, inadmissibleOpen: inadmOpen.length, inadmissibleNodes: inadm.map(function (p) { return p.node || ''; }), inadmissibleOpenNodes: inadmOpen.map(function (p) { return p.node || ''; }) },
      reasons: reasons, w1: w1, reuse: m.reuse, compression: m.compression, depth: m.depth, maxBlast: baseEv.maxBlast };
  }

  // 手术单的完整可见名单：Top 3（list）+ 榜外获证方案（offList）+ 代码场景榜外缩环搬家（cycleExtracts）。界面的展示、预览、采纳全部按这份名单的下标取候选。
  function surgeryView(surg) {
    var base = (surg && surg.list || []).concat(surg && surg.offList || []);
    var extras = (surg && surg.cycleExtracts || []).filter(function (p) { return base.indexOf(p) < 0; });
    return base.concat(extras);
  }

  var API = {
    normalize: normalize, cloneGraph: cloneGraph, compile: compile, simulate: simulate, metrics: metrics,
    blastAll: blastAll, wCurve: wCurve, expectedSurvival: expectedSurvival, shockGroups: shockGroups, GROUP_SHOCK_P: GROUP_SHOCK_P, minMargin: minMargin, score: score,
    falseRedundancy: falseRedundancy, evaluate: evaluate, surgeries: surgeries, diagnose: diagnose, diagnoseStrict: diagnoseStrict, surgeryView: surgeryView,
    scoreOf: scoreOf, curveCompare: curveCompare, targetMask: targetMask, twinKey: twinKey, sameEffect: sameEffect, isoProof: isoProof, curveProof: curveProof, expectedExact: expectedExact, expectedExactQ: expectedExactQ, cmpQ: cmpQ, swapVariant: swapVariant, swapCycleCut: swapCycleCut, offListOf: offListOf, EY_EXACT_BUDGET: EY_EXACT_BUDGET, graphSig: graphSig, isHub: isHub, isRelay: isRelay, monotoneRewire: monotoneRewire, cleanDomain: cleanDomain, pinTargets: pinTargets, tightenCurve: tightenCurve, weightedSplit: weightedSplit, binom: binom, EXACT_BUDGET: EXACT_BUDGET, MAX_K: MAX_K
  };
  root.LAEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
