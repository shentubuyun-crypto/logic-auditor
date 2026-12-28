/* 逻辑审查器 · 工作台（画布渲染、状态控制、面板） */
(function () {
  'use strict';
  var E = window.LAEngine, SC = window.LAScanner, PRESETS = window.LAPresets, X = window.LAExplainer;
  var $ = function (id) { return document.getElementById(id); };
  var SVGNS = 'http://www.w3.org/2000/svg';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d).replace(/\.0$/, '') + '%'; }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  var S = {
    lang: store('la.lang') === 'acad' ? 'acad' : 'plain', muted: store('la.muted') === '1',
    preset: 0, view: 0, channel: 'home', inputCh: '', welcome: store('la.welcomed') !== '1', tab: 'dash',
    graph: null, c: null, ev: null, surg: null, diag: null, name: '',
    pulled: [], sim: null, k: 1, mode: 'linear', corr: false, preview: null, hot: [], sel: null,
    vp: { x: 0, y: 0, s: 1 }, pos: Object.create(null), gen: 0, afterSurg: null, blastAll: false, scanNote: '',
    domain: 'logic', code: null, scope: { mode: 'entry', dirs: [] },
    strict: true, // v1.6：默认按严格证明口径展示；关闭后回到 v1.3 兼容口径（旧分支完整保留）
    undoStack: [], change: null, quiz: null // v1.5：采纳撤销栈 / 「本次改动说明」卡片 / 偏好校准进度
  };
  function L(plain, acad) { return S.lang === 'acad' ? acad : plain; }

  /* ================= 音效（Web Audio 实时合成） ================= */
  var AC = null, master = null, gestured = false;
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (t) { window.addEventListener(t, function (e) { if (e.isTrusted) gestured = true; }, { capture: true, passive: true }); });
  function audio() {
    if (S.muted || !gestured) return null;
    try {
      if (!AC) { var Ctor = window.AudioContext || window.webkitAudioContext; if (!Ctor) return null; AC = new Ctor(); master = AC.createGain(); master.gain.value = 0.5; master.connect(AC.destination); }
      if (AC.state === 'suspended') AC.resume();
      return AC;
    } catch (e) { return null; }
  }
  function tone(freq, t0, dur, type, vol, slideTo) {
    var ac = audio(); if (!ac) return;
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + t0;
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.03);
  }
  function noise(t0, dur, vol, freq) {
    var ac = audio(); if (!ac) return;
    var n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq || 500; g.gain.value = vol || 0.2;
    src.connect(f); f.connect(g); g.connect(master); src.start(ac.currentTime + t0);
  }
  var SFX = {
    pull: function () { tone(190, 0, 0.16, 'triangle', 0.28, 90); noise(0, 0.07, 0.12, 900); },
    collapse: function (sim) {
      var waves = Object.create(null); Object.keys(sim.wave).forEach(function (id) { var w = sim.wave[id]; waves[w] = (waves[w] || 0) + 1; });
      Object.keys(waves).forEach(function (w) { if (+w === 0 || +w > 14) return; var v = Math.min(0.3, 0.07 + waves[w] * 0.03); noise(w * 0.085, 0.2, v, 380 - Math.min(200, w * 16)); tone(110 - Math.min(50, w * 4), w * 0.085, 0.2, 'sine', v * 0.8, 50); });
    },
    restore: function () { tone(392, 0, 0.14, 'sine', 0.16); tone(523.25, 0.07, 0.16, 'sine', 0.16); tone(659.25, 0.14, 0.26, 'sine', 0.14); },
    chime: function () { [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { tone(f, i * 0.09, 0.5, 'sine', 0.13); }); },
    tick: function () { tone(880, 0, 0.05, 'sine', 0.06); },
    revive: function () { tone(330, 0.1, 0.3, 'triangle', 0.14, 495); }
  };

  /* ================= 图的装载与重算 ================= */
  function setGraph(graph, o) {
    o = o || {};
    var norm = E.normalize(graph);
    // 场景：显式指定 > 图自带 > 沿用当前（DSL 编辑、采纳手术时不变）
    S.domain = o.domain || norm.domain || S.domain || 'logic'; norm.domain = S.domain;
    S.sourceFormat = o.sourceFormat !== undefined ? o.sourceFormat : (o.syncDsl === false ? S.sourceFormat : null);
    S.graph = norm; S.c = E.compile(norm); S.name = o.name != null ? o.name : S.name;
    S.preview = null; $('previewBanner').hidden = true; S.hot = []; S.sel = null; S.gen++;
    var ids = S.c.idx;
    S.pulled = o.keepPulled ? S.pulled.filter(function (id) { return ids[id] != null; }) : [];
    S.ev = E.evaluate(S.c, { correlated: S.corr }); S.surg = null; S.diag = null;
    S.k = Math.max(1, Math.min(S.k, S.ev.curve.points.length - 1)) || 1;
    if (o.syncDsl !== false && o.dsl == null) $('dsl').value = SC.toDSL(norm, S.name);
    if (o.dsl != null) $('dsl').value = o.dsl;
    if (o.syncDsl !== false || o.dsl != null) { updateGutter([]); $('dslErrors').innerHTML = ''; dslStatus([], norm.nodes.length); }
    hideTip(); $('searchList').hidden = true; $('search').value = '';
    renderGraph(o.keepView ? 'keep' : 'fit');
    applySim(false);
    renderPanels();
    hideInspector();
    if (!o.keepCard) closeCard();
    scheduleSurgery();
    if (o.flash) setTimeout(function () { flash(o.flash); }, 350);
  }
  // 口径（严格开关 / 场景 / 偏好 / 故障模型 / k）一变，旧手术单与旧诊断立即作废：必须【先】调用它、【再】渲染，
  // 这样开关生效的那一帧面板只会显示「正在重算」，绝不会出现「新口径 + 旧标签」的矛盾画面，也没有点了没反应的旧按钮。
  function invalidateSurgery() { clearTimeout(kT); S.gen++; S.surg = null; S.diag = null; }
  // 新结果还没算完时点了预览 / 采纳 / 换代表：给出明确反馈（返回 true 表示现在不能操作）
  function surgBusy() {
    if (S.surg) return false;
    toast(L('手术单正在按新口径重算，稍等一下就能操作', 'Surgeries are being re-evaluated — one moment'));
    return true;
  }
  function scheduleSurgery() {
    var gen = S.gen;
    S.surg = null; S.diag = null;
    setTimeout(function () {
      if (gen !== S.gen) return;
      // 契约：workflow 恒为严格证明口径；code / logic 默认 v1.3 兼容契约，用户在手术单里打开「严格证明口径」才切换
      S.surg = E.surgeries(S.c, S.ev, S.mode, S.k, { domain: S.domain, correlated: S.corr, strict: S.domain === 'workflow' || !!S.strict });
      S.diag = E.diagnose(S.ev, S.surg);
      if (S.tab !== 'dash' || S.surg.baseTightened) renderPanels(); // 术前曲线若被更狠的攻击集合收紧，体检页也要跟着刷新
      if (S.afterSurg) { var f = S.afterSurg; S.afterSurg = null; f(); }
    }, 40);
  }
  function shown() { return S.preview ? S.preview.c : S.c; }
  // 手术单上第 i 台（Top 3 之后接着排「榜外获证方案」）：展示、预览、采纳、换代表都按这份完整名单取，诊断提到的获证方案一定点得到
  function surgAt(i) { return S.surg ? E.surgeryView(S.surg)[i] : null; }
  function setStrict(on) {
    on = !!on; if (on === !!S.strict || S.domain === 'workflow') return;
    S.strict = on; SFX.tick();
    invalidateSurgery();
    if (S.preview) exitPreview();
    renderPanels(); scheduleSurgery();
    toast(on ? L('已切到严格证明口径：「无损优化」必须带定理或逐情形枚举的证明', 'Strict proof contract: lossless labels require a theorem or exhaustive enumeration') : L('已切回 v1.3 兼容口径：判定与旧版逐字一致', 'Back to the v1.3-compatible contract'));
  }

  /* ================= 布局 ================= */
  function textW(s) { var w = 0; for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 0x2e7f ? 13 : 7.3; return w; }
  function clip(s, max) { if (textW(s) <= max) return s; var out = ''; for (var i = 0; i < s.length; i++) { if (textW(out + s[i]) > max - 10) break; out += s[i]; } return out + '…'; }
  function layout(c, cw, ch) {
    var N = c.N, layer = new Array(N), i, maxL = 0;
    for (i = 0; i < N; i++) { layer[i] = c.layer[c.comp[i]]; if (layer[i] > maxL) maxL = layer[i]; }
    for (i = 0; i < N; i++) {
      if (c.deps[i].length) continue;
      if (c.outs[i].length) layer[i] = Math.max(0, Math.min.apply(null, c.outs[i].map(function (o) { return layer[o]; })) - 1);
      else if (!c.dormant[i]) layer[i] = maxL;       // 孤立节点放到目标一侧
    }
    for (i = 0; i < N; i++) if (c.dormant[i] && !c.deps[i].length && !c.outs[i].length) { layer[i] = Math.max.apply(null, c.overriders[i].map(function (o) { return layer[o]; })) + 1; if (layer[i] > maxL) maxL = layer[i]; }
    var layers = []; for (i = 0; i <= maxL; i++) layers.push([]);
    for (i = 0; i < N; i++) layers[layer[i]].push(i);
    layers = layers.filter(function (l) { return l.length; });
    layers.forEach(function (l, li) { l.forEach(function (v) { layer[v] = li; }); });
    var rank = new Float64Array(N);
    function setRank() { layers.forEach(function (l) { l.forEach(function (v, j) { rank[v] = j - (l.length - 1) / 2; }); }); }
    setRank();
    function bary(v, useDeps) {
      var arr = useDeps ? c.deps[v] : c.outs[v], s = 0, n = 0;
      arr.forEach(function (u) { if (layer[u] !== layer[v]) { s += rank[u]; n++; } });
      if (useDeps) c.overriders[v].forEach(function (u) { s += rank[u]; n++; });
      return n ? s / n : rank[v];
    }
    for (var it = 0; it < 6; it++) {
      var fwd = it % 2 === 0, order = fwd ? layers : layers.slice().reverse();
      order.forEach(function (l) { var key = Object.create(null), grp = Object.create(null); l.forEach(function (v) { key[v] = bary(v, fwd); if (c.inCycle[v]) { var g = grp[c.comp[v]] = grp[c.comp[v]] || { s: 0, n: 0 }; g.s += key[v]; g.n++; } }); l.forEach(function (v) { if (c.inCycle[v]) key[v] = grp[c.comp[v]].s / grp[c.comp[v]].n + key[v] * 1e-4; }); l.sort(function (a, b) { return key[a] - key[b] || a - b; }); l.forEach(function (v, j) { rank[v] = j - (l.length - 1) / 2; }); });
    }
    // 过宽的层（例如几十个终端入口）拆成相邻的几列，避免一层排成一条细线
    var cap = Math.max(8, Math.ceil(Math.sqrt(N) * 1.6)), split = [];
    layers.forEach(function (l) {
      if (l.length <= cap) { split.push(l); return; }
      var parts = Math.ceil(l.length / cap), per = Math.ceil(l.length / parts);
      for (var a = 0; a < l.length; a += per) split.push(l.slice(a, a + per));
    });
    layers = split; layers.forEach(function (l, li) { l.forEach(function (v) { layer[v] = li; }); }); setRank();
    var size = c.g.nodes.map(function (n, i) { var t = clip(n.label, 150); return { t: t, w: Math.max(46, Math.round(textW(t) + 26 + (c.isOr[i] ? 14 : 0))), h: 32 }; });
    // 朝向与分带：纵向一种；横向可把很深的图像排版一样折成 1–5 行「带」，取适配比例最大的方案
    var thickH = layers.map(function (l) { var mw = 0; l.forEach(function (v) { if (size[v].w > mw) mw = size[v].w; }); return mw + 64; });
    function splitBands(B) {
      var total = 0, acc = 0, bands = [[]], bw = [0], bh = [0];
      thickH.forEach(function (t) { total += t; });
      layers.forEach(function (l, li) {
        var bi = bands.length - 1;
        if (bands[bi].length && bands.length < B && acc + thickH[li] / 2 > total * bands.length / B) { bands.push([]); bw.push(0); bh.push(0); bi++; }
        bands[bi].push(li); bw[bi] += thickH[li]; if (l.length * 46 > bh[bi]) bh[bi] = l.length * 46; acc += thickH[li];
      });
      var W = Math.max.apply(null, bw), H = (bands.length - 1) * 74; bh.forEach(function (x) { H += x; });
      return { bands: bands, W: W, H: H };
    }
    var vW = 0, vH = layers.length * 96;
    layers.forEach(function (l) { var sw = 0; l.forEach(function (v) { sw += size[v].w + 20; }); if (sw > vW) vW = sw; });
    function fitScale(W, H) { return Math.min(1.1, cw / (W + 60), ch / (H + 130)); }
    var best = { score: fitScale(vW, vH), horiz: false, bands: [layers.map(function (_, i) { return i; })] };
    for (var B = 1; B <= Math.min(5, layers.length); B++) {
      var sp = splitBands(B), sc = fitScale(sp.W, sp.H) * (1 - 0.13 * (sp.bands.length - 1));
      if (sc > best.score + 1e-9) best = { score: sc, horiz: true, bands: sp.bands };
    }
    var horiz = best.horiz, bandOf = new Int32Array(N), layerBand = [];
    best.bands.forEach(function (ls, bi) { ls.forEach(function (li) { layerBand[li] = bi; }); });
    for (i = 0; i < N; i++) bandOf[i] = layerBand[layer[i]];
    var pos = Object.create(null), cross = new Float64Array(N), flowAt = new Float64Array(N);
    best.bands.forEach(function (ls) {
      var flow = 0;
      ls.forEach(function (li) {
        var l = layers[li], thick = 0, at = 0;
        l.forEach(function (v) { var t = horiz ? size[v].w : size[v].h; if (t > thick) thick = t; });
        l.forEach(function (v) { var span = horiz ? 46 : size[v].w + 20; cross[v] = at + span / 2; at += span; flowAt[v] = flow + thick / 2; });
        l.forEach(function (v) { cross[v] -= at / 2; });
        flow += thick + (horiz ? 64 : 62);
      });
    });
    // 松弛：向同带邻居的重心靠拢，同时保持层内顺序与最小间距
    for (var r = 0; r < 8; r++) {
      (r % 2 ? layers.slice().reverse() : layers).forEach(function (l) {
        var want = l.map(function (v) { var s = 0, n = 0; c.deps[v].concat(c.outs[v]).forEach(function (u) { if (layer[u] !== layer[v] && bandOf[u] === bandOf[v]) { s += cross[u]; n++; } }); return n ? s / n : cross[v]; });
        var cg = Object.create(null); l.forEach(function (v, j) { if (c.inCycle[v]) { var g = cg[c.comp[v]] = cg[c.comp[v]] || { s: 0, n: 0 }; g.s += want[j]; g.n++; } });
        l.forEach(function (v, j) { if (c.inCycle[v]) want[j] = cg[c.comp[v]].s / cg[c.comp[v]].n; });
        var p = [], j;
        for (j = 0; j < l.length; j++) { var half = horiz ? 23 : size[l[j]].w / 2 + 10, prevHalf = j ? (horiz ? 23 : size[l[j - 1]].w / 2 + 10) : 0; p[j] = j ? Math.max(want[j], p[j - 1] + half + prevHalf) : want[j]; }
        var shift = 0; for (j = 0; j < l.length; j++) shift += want[j] - p[j]; shift /= l.length || 1;
        for (j = 0; j < l.length; j++) cross[l[j]] = p[j] + shift;
      });
    }
    if (horiz && best.bands.length > 1) {
      var y0 = 0;
      best.bands.forEach(function (ls, bi) {
        var lo = Infinity, hi = -Infinity;
        for (i = 0; i < N; i++) if (bandOf[i] === bi) { if (cross[i] - 16 < lo) lo = cross[i] - 16; if (cross[i] + 16 > hi) hi = cross[i] + 16; }
        for (i = 0; i < N; i++) if (bandOf[i] === bi) cross[i] += y0 - lo;
        y0 += hi - lo + 78;
      });
    }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (i = 0; i < N; i++) {
      var x = horiz ? flowAt[i] : cross[i], y = horiz ? cross[i] : flowAt[i], sz = size[i];
      pos[c.g.nodes[i].id] = { x: x, y: y, w: sz.w, h: sz.h, t: sz.t, layer: layer[i], band: bandOf[i] };
      minX = Math.min(minX, x - sz.w / 2); maxX = Math.max(maxX, x + sz.w / 2); minY = Math.min(minY, y - sz.h / 2); maxY = Math.max(maxY, y + sz.h / 2);
    }
    if (!N) { minX = minY = 0; maxX = maxY = 1; }
    return { pos: pos, horiz: horiz, box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
  }

  /* ================= 画布渲染 ================= */
  var svg = $('graph'), vpG = $('vp'), gEdges = $('gEdges'), gNodes = $('gNodes'), gOverlay = $('gOverlay');
  var nodeEl = Object.create(null), edgeEls = [], LAY = null, pvBadges = [], pvScale = 0;
  function el(tag, attrs, parent) { var e = document.createElementNS(SVGNS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  function edgePath(a, b, horiz, sameLayer) {
    var x1, y1, x2, y2;
    if (horiz && a.band < b.band) { // 跨带：从下沿出、上沿入
      var ya = a.y + a.h / 2, yb = b.y - b.h / 2 - 3, dv = Math.max(26, (yb - ya) * 0.45);
      return 'M' + a.x + ' ' + ya + ' C' + a.x + ' ' + (ya + dv) + ' ' + b.x + ' ' + (yb - dv) + ' ' + b.x + ' ' + yb;
    }
    if (horiz) { x1 = a.x + a.w / 2; y1 = a.y; x2 = b.x - b.w / 2 - 3; y2 = b.y; } else { x1 = a.x; y1 = a.y + a.h / 2; x2 = b.x; y2 = b.y - b.h / 2 - 3; }
    if (sameLayer || (horiz ? x2 < x1 : y2 < y1)) { // 环内 / 回边：从侧面绕一个弧
      if (horiz) { var sx = Math.max(a.x + a.w / 2, b.x + b.w / 2) + 26 + Math.abs(a.y - b.y) * 0.12; return 'M' + (a.x + a.w / 2) + ' ' + a.y + ' C' + sx + ' ' + a.y + ' ' + sx + ' ' + b.y + ' ' + (b.x + b.w / 2 + 3) + ' ' + b.y; }
      var sy = Math.max(a.y, b.y) + 30 + Math.abs(a.x - b.x) * 0.12; return 'M' + a.x + ' ' + (a.y + a.h / 2) + ' C' + a.x + ' ' + sy + ' ' + b.x + ' ' + sy + ' ' + b.x + ' ' + (b.y + b.h / 2 + 3);
    }
    if (horiz) { var dx = Math.max(28, (x2 - x1) * 0.5); return 'M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2; }
    var dy = Math.max(24, (y2 - y1) * 0.5); return 'M' + x1 + ' ' + y1 + ' C' + x1 + ' ' + (y1 + dy) + ' ' + x2 + ' ' + (y2 - dy) + ' ' + x2 + ' ' + y2;
  }
  function renderGraph(viewMode) {
    var c = shown(), r = svg.getBoundingClientRect(), cw = Math.max(r.width, 280), ch = Math.max(r.height, 240);
    LAY = layout(c, cw, ch); S.pos = LAY.pos;
    gEdges.textContent = ''; gNodes.textContent = ''; gOverlay.textContent = ''; pvBadges = []; pvScale = 0; nodeEl = Object.create(null); edgeEls = [];
    $('emptyState').hidden = c.N > 0;
    var nodes = c.g.nodes, i;
    for (i = 0; i < c.N; i++) {
      var n = nodes[i], pb = S.pos[n.id];
      c.deps[i].forEach(function (d) {
        var dn = nodes[d], pa = S.pos[dn.id], same = pa.layer === pb.layer;
        var p = el('path', { d: edgePath(pa, pb, LAY.horiz, same), 'class': 'edge' + (c.comp[d] === c.comp[i] && c.inCycle[i] ? ' e-cyc' : ''), 'marker-end': 'url(#arr)' }, gEdges);
        edgeEls.push({ el: p, from: dn.id, to: n.id });
      });
      n.overrides.forEach(function (o) {
        var po = S.pos[o];
        var p = el('path', { d: edgePath(pb, po, LAY.horiz, pb.layer === po.layer), 'class': 'edge e-ov', 'marker-end': 'url(#arr)' }, gEdges);
        edgeEls.push({ el: p, from: n.id, to: o, ov: true });
      });
    }
    for (i = 0; i < c.N; i++) {
      var nd = nodes[i], p2 = S.pos[nd.id], isRoot = !c.deps[i].length;
      var cls = 'node' + (isRoot ? ' k-root' : '') + (c.isTarget[i] ? ' k-target' : '') + (c.isOr[i] ? ' k-or' : '') + (c.inCycle[i] ? ' k-cyc' : '') + (nd.tag === 'new' ? ' is-new' : '') + (nd.risk === 'high' ? ' k-risk' : '') + (nd.virtual ? ' k-wire' : '');
      var g = el('g', { 'class': cls, transform: 'translate(' + p2.x + ',' + p2.y + ')', 'data-id': nd.id, tabindex: '0', role: 'button', 'aria-label': nd.label }, gNodes);
      if (c.inCycle[i]) el('rect', { 'class': 'cyc-ring', x: -p2.w / 2 - 5, y: -p2.h / 2 - 5, width: p2.w + 10, height: p2.h + 10, rx: 14 }, g);
      if (c.isTarget[i]) el('rect', { 'class': 'target-ring', x: -p2.w / 2 - 3.5, y: -p2.h / 2 - 3.5, width: p2.w + 7, height: p2.h + 7, rx: 12 }, g);
      el('rect', { 'class': 'body', x: -p2.w / 2, y: -p2.h / 2, width: p2.w, height: p2.h, rx: 9 }, g);
      if (isRoot && !c.dormant[i]) el('rect', { 'class': 'rootbar', x: -p2.w / 2, y: -p2.h / 2, width: 5, height: p2.h, rx: 2.5 }, g);
      var t2 = el('text', { 'class': 'lbl', x: c.isOr[i] && LAY.horiz ? 7 : 0, y: 4.5, 'text-anchor': 'middle' }, g); t2.textContent = p2.t;
      if (c.isOr[i]) {
        var bx = LAY.horiz ? -p2.w / 2 : 0, by = LAY.horiz ? 0 : -p2.h / 2;
        el('rect', { 'class': 'orb', x: bx - 11, y: by - 8, width: 22, height: 16, rx: 8 }, g);
        var ot = el('text', { 'class': 'ort', x: bx, y: by + 3.5, 'text-anchor': 'middle' }, g); ot.textContent = 'OR';
      }
      if (nd.risk === 'high') { var rk = el('text', { 'class': 'riskm', x: p2.w / 2 - 2, y: -p2.h / 2 + 3, 'text-anchor': 'middle' }, g); rk.textContent = '▲'; }
      var xm = el('text', { 'class': 'xmark', x: p2.w / 2 - 9, y: 5, 'text-anchor': 'middle' }, g); xm.textContent = '✕';
      nodeEl[nd.id] = g;
    }
    if (S.tab === 'trace' && tracePane) tracePane.paint();
    drawPreviewOverlay(c);
    if (viewMode !== 'keep') fit(false); else placeBadges();
  }
  /* v1.3 手术预览聚光灯：被剪的边 / 新增的边 / 剪刀徽章画在节点之上的独立覆盖层，其余元素压暗 */
  function improvedTargets(c0, c1) { // 「能单独带走它的节点数」变少的目标
    function exposure(cc) { var m = Object.create(null), ks = cc.killSet || []; cc.targets.forEach(function (t) { var n = 0; for (var i = 0; i < cc.N; i++) if (ks[i] && ks[i][t]) n++; m[cc.g.nodes[t].id] = n; }); return m; }
    var a = exposure(c0), b = exposure(c1), out = [];
    Object.keys(b).forEach(function (id) { if (a[id] != null && b[id] < a[id]) out.push(id); });
    return out;
  }
  function drawPreviewOverlay(c) {
    svg.classList.toggle('pv-focus', !!S.preview);
    if (!S.preview) return;
    var p = S.preview.p, base = S.c, keep = Object.create(null), nodes = c.g.nodes;
    (p.created || []).forEach(function (id) { keep[id] = 1; });
    // 新增的边：术后图里有、术前图里没有的依赖
    edgeEls.forEach(function (e) {
      if (e.ov) return;
      var bf = base.idx[e.from], bt = base.idx[e.to];
      if (bf != null && bt != null && base.deps[bt].indexOf(bf) >= 0) return;
      e.el.classList.add('e-pv-under'); keep[e.from] = keep[e.to] = 1;
      el('path', { d: e.el.getAttribute('d'), 'class': 'pv-edge pv-new', 'marker-end': 'url(#arrNew)' }, gOverlay);
    });
    (p.cuts || []).forEach(function (cu) {
      var pa = S.pos[cu.from], pb = S.pos[cu.to]; if (!pa || !pb) return;
      keep[cu.from] = keep[cu.to] = 1;
      var path = el('path', { d: edgePath(pa, pb, LAY.horiz, pa.layer >= pb.layer), 'class': 'pv-edge pv-cut', 'marker-end': 'url(#arrCut)' }, gOverlay);
      pvBadges.push({ path: path, len: path.getTotalLength ? path.getTotalLength() : 0, a: pa, b: pb, g: null });
    });
    gOverlay.classList.toggle('pv-many', gOverlay.childNodes.length > 60);
    var gain = Object.create(null);
    try { improvedTargets(base, c).forEach(function (id) { gain[id] = 1; }); } catch (e) { /* 聚光灯只是视觉辅助，算不出就不标 */ }
    // 动刀现场（新增节点、被剪 / 新增边的两端）全亮；被改善的目标次一档亮度 + 绿色目标环，其余压暗
    nodes.forEach(function (n) { var g = nodeEl[n.id]; if (!g) return; if (keep[n.id]) g.classList.add('pv-keep'); if (gain[n.id]) g.classList.add('pv-gain'); });
    // 徽章最后画：压在所有预览边之上
    pvBadges.forEach(function (bd) {
      var g = bd.g = el('g', { 'class': 'pv-badge' }, gOverlay);
      el('circle', { 'class': 'halo', r: 19 }, g); el('circle', { 'class': 'disc', r: 14 }, g);
      var t = el('text', { x: 0, y: 5.5, 'text-anchor': 'middle' }, g); t.textContent = '✂';
    });
  }
  // 徽章在屏幕上恒定 ~14px 半径（大图缩得很小时也看得清），两枚太近就沿各自的边错开
  function placeBadges() {
    var s = S.vp.s || 1; if (s === pvScale) return; pvScale = s;
    var k = Math.max(0.6, Math.min(4.5, 1 / s)), need = 30 * k, placed = [], TS = [0.5, 0.36, 0.64, 0.26, 0.74, 0.18, 0.82];
    gOverlay.style.setProperty('--pvw', Math.max(1, Math.min(4.5, 1 / s)));
    pvBadges.forEach(function (bd, bi) {
      function at(t) { return bd.len ? bd.path.getPointAtLength(bd.len * t) : { x: bd.a.x + (bd.b.x - bd.a.x) * t, y: bd.a.y + (bd.b.y - bd.a.y) * t }; }
      function free(pt) { return placed.every(function (q) { var dx = q.x - pt.x, dy = q.y - pt.y; return dx * dx + dy * dy >= need * need; }); }
      var pt = null, i;
      for (i = 0; i < TS.length && !pt; i++) { var c0 = at(TS[i]); if (free(c0)) pt = c0; }
      if (!pt) { pt = at(0.5); for (i = 1; i <= 12 && !free(pt); i++) pt = { x: at(0.5).x + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * need * 0.55, y: at(0.5).y + Math.ceil(i / 2) * need * 0.55 }; }
      placed.push(pt);
      if (bd.g) bd.g.setAttribute('transform', 'translate(' + pt.x + ',' + pt.y + ') scale(' + k + ')');
    });
  }
  function setVp(anim) {
    vpG.classList.toggle('anim', !!anim);
    vpG.style.transform = 'translate(' + S.vp.x + 'px,' + S.vp.y + 'px) scale(' + S.vp.s + ')';
    if (pvBadges.length) placeBadges();
  }
  function fit(anim) {
    if (!LAY) return;
    var r = svg.getBoundingClientRect(), b = LAY.box, padT = (r.width < 560 ? 128 : 120) + (S.welcome ? (r.width < 560 ? 62 : 40) : 0), padB = 28, padX = r.width < 560 ? 14 : 26;
    var s = Math.min((r.width - padX * 2) / Math.max(b.w, 1), (r.height - padT - padB) / Math.max(b.h, 1));
    s = Math.max(0.22, Math.min(1.25, s));
    S.vp.s = s; S.vp.x = r.width / 2 - (b.x + b.w / 2) * s; S.vp.y = padT + (r.height - padT - padB) / 2 - (b.y + b.h / 2) * s;
    setVp(anim);
  }
  function centerOn(id, minScale) {
    var p = S.pos[id]; if (!p) return;
    var r = svg.getBoundingClientRect();
    if (minScale && S.vp.s < minScale) S.vp.s = minScale;
    S.vp.x = r.width / 2 - p.x * S.vp.s; S.vp.y = r.height / 2 - p.y * S.vp.s; setVp(true);
  }
  function zoomAt(cx, cy, f, anim) {
    var s2 = Math.max(0.15, Math.min(3, S.vp.s * f)), k = s2 / S.vp.s;
    S.vp.x = cx - (cx - S.vp.x) * k; S.vp.y = cy - (cy - S.vp.y) * k; S.vp.s = s2; setVp(anim);
  }
  function flash(ids) {
    ids.forEach(function (id) { var g = nodeEl[id]; if (!g) return; g.classList.remove('flash'); void g.getBoundingClientRect(); g.classList.add('flash'); });
    if (ids.length === 1) centerOn(ids[0], 0.7);
  }

  /* ================= 模拟失效 ================= */
  function applySim(animate, playSound) {
    var c = shown(), prev = S.sim;
    S.sim = E.simulate(c, S.pulled);
    var sim = S.sim;
    c.g.nodes.forEach(function (n) {
      var g = nodeEl[n.id]; if (!g) return;
      var st = sim.status[n.id], was = prev && prev.status[n.id];
      g.style.setProperty('--d', (animate && st !== 'ok' && sim.wave[n.id] != null ? Math.min(sim.wave[n.id], 16) * 85 : 0) + 'ms');
      ['s-ok', 's-removed', 's-dead', 's-dormant', 's-revived', 'fall'].forEach(function (k) { g.classList.remove(k); });
      g.classList.add('s-' + st);
      if (animate && (st === 'dead' || st === 'removed') && was === 'ok') { void g.getBoundingClientRect(); g.classList.add('fall'); }
      g.classList.toggle('hot', S.hot.indexOf(n.id) >= 0);
    });
    edgeEls.forEach(function (e) {
      var sf = sim.status[e.from], stt = sim.status[e.to], dead = !e.ov && sf !== 'ok';
      e.el.classList.toggle('e-dead', dead);
      e.el.classList.toggle('e-live-ov', !!e.ov && stt === 'dormant');
      e.el.setAttribute('marker-end', dead ? 'url(#arrDead)' : 'url(#arr)');
      e.el.style.setProperty('--d', (animate && dead && sim.wave[e.from] != null ? Math.min(sim.wave[e.from], 16) * 85 : 0) + 'ms');
    });
    renderStatus();
    if (S.tab === 'trace' && tracePane) tracePane.live(S.pulled);
    $('resetBtn').disabled = !S.pulled.length;
    if (playSound && animate) {
      if (prev && sim.deadNodes < prev.deadNodes) SFX.restore();
      else { SFX.pull(); if (sim.deadNodes > sim.removedCount) SFX.collapse(sim); }
      if (sim.revived.length && !(prev && prev.revived.length)) SFX.revive();
    }
  }
  function pull(ids, replace) {
    var c = shown();
    ids = ids.filter(function (id) { return c.idx[id] != null; });
    S.pulled = replace ? ids.slice() : S.pulled.concat(ids.filter(function (id) { return S.pulled.indexOf(id) < 0; }));
    S.hot = [];
    applySim(true, true);
    return S.sim;
  }
  function togglePull(id) {
    var i = S.pulled.indexOf(id);
    if (i >= 0) S.pulled.splice(i, 1); else S.pulled.push(id);
    S.hot = [];
    applySim(true, true);
    showInspector(id);
  }
  function resetPulled(silent) {
    if (!S.pulled.length && !S.hot.length) return;
    S.pulled = []; S.hot = [];
    applySim(true, !silent);
  }
  // 画布上当前这张图对应的体检结果：预览手术时是术后那份
  function shownEv() { return S.preview ? S.preview.p.after : S.ev; }
  function renderStatus() {
    var sim = S.sim, c = shown(), h;
    var wel = S.welcome ? '<div class="welcome" role="note"><span>👋 在左侧输入你的代码 / 工作流 / 论证即可立刻体检；也可以点顶部「📚 案例库」先动手模拟体验</span><button class="wx" data-welcome-x aria-label="关闭提示" title="知道了">×</button></div>' : '';
    if (!c.N) { $('statusbar').innerHTML = wel; return; }
    // v1.5 一句话总览：正常态给出目标数 / 最高风险节点 / 单点底线；模拟失效后给出仍可达成的目标数与受影响的目标
    var sum = '<span class="st-sum' + (S.pulled.length ? ' sim' : '') + '" id="summaryLine" title="' + L('一句话总览', 'One-line summary') + '">' + esc(X.summarizeGraph(c, shownEv(), S.diag, { pulled: S.pulled, sim: sim, lang: S.lang, domain: S.domain })) + '</span>';
    if (!S.pulled.length) {
      h = sum + '<span class="st-idle">👆 ' + L('点击任意节点模拟失效，再点一次恢复', 'Click a node to inject a fault') + '</span><span class="st-meta">' + c.N + L(' 个节点', ' nodes') + (c.autoTargets ? L(' · 未指定目标，自动取最末端的节点', ' · auto targets: sinks') : '') + '</span>';
    } else {
      var narrow = window.matchMedia('(max-width: 980px)').matches, cap = narrow ? 2 : 4, kept = sim.keptTargets, show = kept.slice(0, cap).map(function (id) { return '<button class="chip" data-locate="' + esc(id) + '">' + esc(clip(labelOf(id), 110)) + '</button>'; }).join('');
      h = sum +
        '<span class="st-bad">' + L('失效节点 ', 'Failed nodes ') + '<b>' + sim.deadNodes + ' / ' + sim.activeNodes + '</b> (' + pct(sim.nodeFrac) + ')</span>' +
        (sim.revived.length ? '<span class="st-rev">' + L('复活 ', 'Revived ') + '<b>' + sim.revived.length + '</b></span>' : '') +
        '<span class="st-ok">' + L('仍可达成 ', 'Surviving ') + (kept.length ? show + (kept.length > cap ? '<i>+' + (kept.length - cap) + '</i>' : '') : '<b>' + L('无', 'none') + '</b>') + '</span>';
    }
    $('statusbar').innerHTML = wel + h;
  }
  function dismissWelcome(forget) { if (forget) store('la.welcomed', '1'); if (!S.welcome) return; S.welcome = false; renderStatus(); }
  function labelOf(id) { var c = shown(), i = c.idx[id]; return i == null ? id : c.g.nodes[i].label; }

  /* ================= 画布交互：拖拽 / 缩放 / 点击 ================= */
  (function () {
    var pts = Object.create(null), drag = null, pinch = null, moved = false;
    function local(e) { var r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    svg.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      pts[e.pointerId] = local(e); moved = false;
      var ids = Object.keys(pts);
      if (ids.length === 1) drag = { x: e.clientX, y: e.clientY, vx: S.vp.x, vy: S.vp.y, node: e.target.closest ? e.target.closest('.node') : null };
      else if (ids.length === 2) { var a = pts[ids[0]], b = pts[ids[1]]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: S.vp.s }; drag = null; moved = true; }
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    svg.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = local(e);
      var ids = Object.keys(pts);
      if (pinch && ids.length >= 2) {
        var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch.d > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch.s * d / pinch.d) / S.vp.s, false);
      } else if (drag) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true; svg.classList.add('dragging'); hideTip();
        S.vp.x = drag.vx + dx; S.vp.y = drag.vy + dy; setVp(false);
      }
    });
    function up(e) {
      if (!pts[e.pointerId]) return;
      delete pts[e.pointerId];
      if (Object.keys(pts).length < 2) pinch = null;
      svg.classList.remove('dragging');
      if (drag && !moved && e.type === 'pointerup') { if (drag.node) togglePull(drag.node.getAttribute('data-id')); else hideInspector(); }
      if (!Object.keys(pts).length) drag = null;
    }
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', function (e) { e.preventDefault(); var p = local(e); zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), false); }, { passive: false });
    svg.addEventListener('keydown', function (e) { var n = e.target.closest && e.target.closest('.node'); if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); togglePull(n.getAttribute('data-id')); } });
    svg.addEventListener('pointerover', function (e) {
      if (e.pointerType === 'touch' || drag) return;
      var n = e.target.closest && e.target.closest('.node'); if (!n) return;
      var id = n.getAttribute('data-id');
      svg.classList.add('hovering');
      edgeEls.forEach(function (ed) { var on = ed.from === id || ed.to === id; ed.el.classList.toggle('hl', on); if (!ed.el.classList.contains('e-dead')) ed.el.setAttribute('marker-end', on ? 'url(#arrHot)' : 'url(#arr)'); });
      showTip(nodeTip(id), e.clientX, e.clientY);
    });
    svg.addEventListener('pointerout', function (e) {
      var n = e.target.closest && e.target.closest('.node'); if (!n || (e.relatedTarget && n.contains(e.relatedTarget))) return;
      svg.classList.remove('hovering'); hideTip();
      edgeEls.forEach(function (ed) { ed.el.classList.remove('hl'); if (!ed.el.classList.contains('e-dead')) ed.el.setAttribute('marker-end', 'url(#arr)'); });
    });
    $('zoomIn').onclick = function () { var r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.3, true); };
    $('zoomOut').onclick = function () { var r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1 / 1.3, true); };
    $('zoomFit').onclick = function () { fit(true); };
    $('resetBtn').onclick = function () { resetPulled(); closeCard(); };
    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { if (S.c) { renderGraph('fit'); applySim(false); } }, 180); });
  })();

  function blastOf(id) { if (S.preview) { var b2 = S.preview.p.after.blast; for (var j = 0; j < b2.length; j++) if (b2[j].id === id) return b2[j]; return null; } var b = S.ev.blast; for (var i = 0; i < b.length; i++) if (b[i].id === id) return b[i]; return null; }
  function kindText(c, i) {
    var parts = [];
    if (c.dormant[i]) parts.push(L('休眠条文', 'Overridden'));
    else if (!c.deps[i].length) parts.push(L('根前提', 'Root'));
    else parts.push(c.isOr[i] ? L('备用冗余（满足其一即可）', 'Monotone Disjunction (OR Gate)') : L('缺一不可', 'Monotone Conjunction (AND Gate)'));
    if (c.isTarget[i]) parts.push(L('目标', 'Target'));
    if (c.inCycle[i]) parts.push(L('循环依赖', 'In Non-Trivial SCC (Feedback Cycle)'));
    if (c.g.nodes[i].risk === 'high') parts.push(L('高危', 'risk:high'));
    if (c.g.nodes[i].group) parts.push(L('分组 ', 'group ') + c.g.nodes[i].group);
    return parts.join(' · ');
  }
  function nodeTip(id) {
    var c = shown(), i = c.idx[id]; if (i == null) return '';
    var n = c.g.nodes[i], b = blastOf(id);
    return '<b>' + esc(n.label) + '</b><span>' + esc(kindText(c, i)) + '</span>' + (n.note ? '<p>' + esc(n.note) + '</p>' : '') +
      (b ? '<span class="tb">' + L('它单独失效：波及 ', 'Single-point blast radius: ') + b.nodes + L(' 个节点，影响 ', ' nodes, ') + b.targets + ' / ' + c.T + L(' 个目标', ' targets') + '</span>' : '');
  }
  function showInspector(id) {
    var c = shown(), i = c.idx[id]; if (i == null) return hideInspector();
    S.sel = id;
    var n = c.g.nodes[i], b = blastOf(id), st = S.sim.status[id];
    var stTxt = { ok: L('正常', 'OK'), removed: L('已模拟失效', 'Removed'), dead: L('受影响而失效', 'Failed (propagated)'), dormant: L('休眠中', 'Dormant'), revived: L('复活了', 'Revived') }[st];
    function list(arr) { return arr.length ? arr.map(function (j) { var m = c.g.nodes[j]; return '<button class="chip st-' + S.sim.status[m.id] + '" data-locate="' + esc(m.id) + '">' + esc(clip(m.label, 120)) + '</button>'; }).join('') : '<i>' + L('无', 'none') + '</i>'; }
    $('inspector').innerHTML = '<button class="x" data-close="inspector" aria-label="关闭">×</button><h4>' + esc(n.label) + ' <em class="st-' + st + '">' + stTxt + '</em></h4>' +
      '<p class="kind">' + esc(kindText(c, i)) + '</p>' + (n.note ? '<p>' + esc(n.note) + '</p>' : '') +
      (b ? '<p class="br">' + L('它失效的影响范围', 'Single-Point Blast Radius') + '：<b>' + b.nodes + '</b>' + L(' 个节点 · 影响目标 ', ' nodes · targets ') + '<b>' + b.targets + ' / ' + c.T + '</b></p>' : '') +
      '<div class="dl"><span>' + L('它依赖', 'Depends on') + '</span><div>' + list(c.deps[i]) + '</div></div>' +
      '<div class="dl"><span>' + L('依赖它的', 'Used by') + '</span><div>' + list(c.outs[i]) + '</div></div>' +
      (n.overrides.length ? '<div class="dl"><span>' + L('它覆盖', 'Overrides') + '</span><div>' + list(n.overrides.map(function (o) { return c.idx[o]; })) + '</div></div>' : '');
    $('inspector').hidden = false;
  }
  function hideInspector() { $('inspector').hidden = true; S.sel = null; }

  /* ================= 提示浮层 / Toast / 彩蛋卡片 ================= */
  var tipEl = $('tip');
  function showTip(html, x, y) {
    if (!html) return;
    tipEl.innerHTML = html; tipEl.hidden = false;
    var w = tipEl.offsetWidth, h = tipEl.offsetHeight, px = x + 14, py = y + 16;
    if (px + w > window.innerWidth - 8) px = x - w - 12;
    if (py + h > window.innerHeight - 8) py = y - h - 12;
    tipEl.style.left = Math.max(6, px) + 'px'; tipEl.style.top = Math.max(6, py) + 'px';
  }
  function hideTip() { tipEl.hidden = true; }
  document.addEventListener('pointerover', function (e) { if (e.pointerType === 'touch') return; var t = e.target.closest && e.target.closest('[data-tip]'); if (t) showTip(t.getAttribute('data-tip'), e.clientX, e.clientY); });
  document.addEventListener('pointerout', function (e) { var t = e.target.closest && e.target.closest('[data-tip]'); if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) hideTip(); });
  var toastT;
  function toast(msg, tone) { var t = $('toast'); t.textContent = msg; t.className = 'toast ' + (tone || ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }
  function card(o) {
    var c = $('eggCard');
    c.className = 'egg-card tone-' + (o.tone || 'cyan');
    c.innerHTML = '<button class="x" data-close="card" aria-label="关闭">×</button><h4>' + X.plainify(o.title) + '</h4>' + X.plainify(o.html); // 案例文案里的旧说法在显示时统一为平实说法
    var wide = !window.matchMedia('(max-width: 980px)').matches, host = wide ? (S.channel === 'specimen' ? $('cardDock') : $('stage')) : $('cardDockM');
    if (c.parentNode !== host) host.appendChild(c);
    c.classList.toggle('docked', host !== $('stage'));
    c.hidden = false; $('stage').classList.toggle('has-card', host === $('stage'));
    if (host === $('cardDock')) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function closeCard() { $('eggCard').hidden = true; $('stage').classList.remove('has-card'); }

  /* ================= 标本与彩蛋 ================= */
  function loadPreset(pi, vi, o) {
    S.preset = pi; S.view = vi || 0; S.blastAll = false; clearUndo();
    var p = PRESETS[pi], v = p.views[S.view];
    S.scanNote = '';
    setGraph(SC.parseDSL(v.dsl).graph, Object.assign({ name: p.full + (p.views.length > 1 ? ' · ' + v.name : ''), dsl: v.dsl, domain: p.domain || 'logic' }, o || {}));
    renderSpecimen();
  }
  var eggApi = {
    pull: function (ids) { return pull(ids, true); },
    reset: function () { resetPulled(true); },
    has: function (id) { return S.c.idx[id] != null; },
    simOn: function (dsl, ids) { return E.simulate(dsl ? E.compile(SC.parseDSL(dsl).graph) : S.c, ids); },
    load: function (dsl, o) { clearUndo(); setGraph(SC.parseDSL(dsl).graph, { dsl: dsl, flash: o && o.flash, keepCard: true, name: dslTitle(dsl, S.name) }); },
    // 现场把一张图（缺省 = 当前图）完整体检一遍：环数、W(k)、最大单点影响、两种故障口径下的平均保住
    stats: function (dsl) {
      var c = dsl ? E.compile(SC.parseDSL(dsl).graph) : S.c, ev = dsl ? E.evaluate(c) : S.ev;
      return { N: c.N, T: c.T, cycles: c.cyclic.length, points: ev.curve.points, maxBlast: ev.maxBlast, expected: E.expectedSurvival(c, 0, { correlated: false }), expectedCorr: E.expectedSurvival(c, 0, { correlated: true }) };
    },
    view: function (i) { loadPreset(S.preset, i); SFX.tick(); },
    worst: function (k) { return S.ev.curve.points[k]; },
    blast: function () { return S.ev.blast; },
    card: card, chime: function () { SFX.chime(); },
    openSurgery: function (i) {
      setTab('surgery');
      var go = function () { if (surgAt(i)) togglePreview(i, true); };
      if (S.surg) go(); else S.afterSurg = go;
      if (window.matchMedia('(max-width: 980px)').matches) $('rightPane').scrollIntoView({ behavior: 'smooth' });
    }
  };
  function dslTitle(text, fb) { // 第一条不是场景指令的开头注释
    var ls = String(text || '').split('\n');
    for (var i = 0; i < ls.length; i++) { var m = ls[i].match(/^\s*#\s*(.+)/); if (m && !/^domain\s*[:：]/i.test(m[1])) return m[1].trim(); if (!m && ls[i].trim()) break; }
    return fb;
  }
  function renderSpecimen() {
    var p = PRESETS[S.preset], v = p.views[S.view], inCase = S.channel === 'specimen';
    $('libMenu').innerHTML = (PRESETS.categories || []).map(function (ct) {
      return '<div class="lib-group" role="group" aria-label="' + esc(ct.name) + '"><h4><i aria-hidden="true">' + ct.icon + '</i>' + esc(ct.name) + '</h4>' + PRESETS.map(function (q, i) {
        if (q.cat !== ct.id) return '';
        var on = inCase && i === S.preset;
        return '<button type="button" class="lib-item' + (on ? ' on' : '') + '" role="menuitemradio" aria-checked="' + on + '" tabindex="-1" data-sp="' + i + '"><i aria-hidden="true">' + q.icon + '</i><span><b>' + esc(q.full) + '</b><em>' + esc(X.plainify(q.tag || '')) + '</em></span>' + (on ? '<u>当前</u>' : '') + '</button>';
      }).join('') + '</div>';
    }).join('') + '<div class="lib-foot"><span>想测自己的内容？</span><button type="button" class="btn sm primary" role="menuitem" tabindex="-1" data-home>✍️ 输入你的内容</button></div>';
    $('nowCase').hidden = !inCase;
    $('nowCase').innerHTML = inCase ? '<span>当前案例</span><b>' + p.icon + ' ' + esc(p.full) + '</b>' : '';
    $('libBtn').classList.toggle('on', inCase);
    $('homeBtn').classList.toggle('cur', !inCase);
    if (!inCase) $('homeBtn').setAttribute('aria-current', 'page'); else $('homeBtn').removeAttribute('aria-current');
    $('spTitle').textContent = p.icon + ' ' + p.full;
    $('spBlurb').textContent = X.plainify(p.blurb);
    $('spViews').innerHTML = p.views.length > 1 ? p.views.map(function (w, i) { return '<button class="btn sm' + (i === S.view ? ' on' : '') + '" data-view="' + i + '" aria-pressed="' + (i === S.view) + '">' + esc(w.name) + '</button>'; }).join('') : '';
    $('eggs').innerHTML = v.eggs.map(function (e, i) { return '<button class="egg" data-egg="' + i + '"><b>' + esc(X.plainify(e.label)) + '</b><span>' + esc(X.plainify(e.tip)) + '</span></button>'; }).join('');
  }
  /* 顶栏「📚 案例库」下拉：Esc / 点空白处关闭，方向键在条目间移动 */
  function libItems() { return [].slice.call($('libMenu').querySelectorAll('button')); }
  function openLib(focusFirst) {
    $('libMenu').hidden = false; $('libBtn').setAttribute('aria-expanded', 'true'); $('lib').classList.add('open');
    if (focusFirst) { var it = libItems(), cur = it.filter(function (b) { return b.classList.contains('on'); })[0] || it[0]; if (cur) cur.focus(); }
  }
  function closeLib(refocus) {
    if ($('libMenu').hidden) return false;
    $('libMenu').hidden = true; $('libBtn').setAttribute('aria-expanded', 'false'); $('lib').classList.remove('open');
    if (refocus) $('libBtn').focus();
    return true;
  }
  $('libBtn').addEventListener('click', function () { if ($('libMenu').hidden) { openLib(false); SFX.tick(); } else closeLib(false); });
  $('libBtn').addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openLib(true); } });
  $('libMenu').addEventListener('keydown', function (e) {
    var it = libItems(), k = it.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); it[(k + (e.key === 'ArrowDown' ? 1 : it.length - 1) + (k < 0 && e.key === 'ArrowUp' ? 1 : 0)) % it.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); it[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); it[it.length - 1].focus(); }
    else if (e.key === 'Tab') closeLib(false);
  });
  $('libMenu').addEventListener('click', function (e) {
    var b = e.target.closest('[data-sp]');
    if (b) { closeLib(true); dismissWelcome(); setChannel('specimen'); loadPreset(+b.getAttribute('data-sp'), 0); $('leftPane').scrollTop = 0; SFX.tick(); return; }
    if (e.target.closest('[data-home]')) { closeLib(false); goHome(); }
  });
  document.addEventListener('pointerdown', function (e) { if (!$('libMenu').hidden && !$('lib').contains(e.target)) closeLib(false); });
  $('spViews').addEventListener('click', function (e) { var b = e.target.closest('[data-view]'); if (b) { loadPreset(S.preset, +b.getAttribute('data-view')); SFX.tick(); } });
  $('eggs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-egg]'); if (!b) return;
    if (S.preview) exitPreview();
    PRESETS[S.preset].views[S.view].eggs[+b.getAttribute('data-egg')].run(eggApi);
    if (window.matchMedia('(max-width: 980px)').matches) $('stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  /* ================= 通道切换 ================= */
  // 'home' = 「输入你的内容」三张入口卡片；'code' / 'dsl' / 'byok' = 展开其中一张；'specimen' = 案例库里的案例
  function setChannel(ch) {
    S.channel = ch;
    var input = ch !== 'specimen', open = input && ch !== 'home';
    if (open) S.inputCh = ch;
    $('inputHome').hidden = !input; $('ch-specimen').hidden = input;
    $('inputHome').classList.toggle('compact', open);
    $('homeTip').hidden = open;
    [].forEach.call($('entries').children, function (b) { var on = b.getAttribute('data-ch') === ch; b.classList.toggle('on', on); b.setAttribute('aria-expanded', on ? 'true' : 'false'); });
    ['dsl', 'code', 'byok'].forEach(function (k) { $('ch-' + k).hidden = k !== ch; });
    renderSpecimen();
    if (ch === 'dsl') updateGutter(lastErrors);
    if ($('eggCard').parentNode === $('cardDock') && input) closeCard();
  }
  function goHome() {
    setChannel(S.inputCh || 'home'); dismissWelcome(); SFX.tick();
    $('leftPane').scrollTop = 0;
    if (window.matchMedia('(max-width: 980px)').matches) $('leftPane').scrollIntoView({ behavior: 'smooth', block: 'start' });
    var hero = $('inputHome'); hero.classList.remove('pulse'); void hero.offsetWidth; hero.classList.add('pulse');
  }
  $('entries').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ch]'); if (!b) return;
    var ch = b.getAttribute('data-ch');
    setChannel(S.channel === ch ? 'home' : ch); dismissWelcome(); SFX.tick();
    if (S.channel !== 'home' && window.matchMedia('(max-width: 980px)').matches) $('ch-' + ch).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('homeBtn').addEventListener('click', goHome);
  $('backHome').addEventListener('click', goHome);

  /* ================= DSL 编辑器 ================= */
  var dslT, lastErrors = [];
  function updateGutter(errors) {
    lastErrors = errors || [];
    var n = $('dsl').value.split('\n').length, bad = Object.create(null), out = [];
    lastErrors.forEach(function (e) { bad[e.line] = 1; });
    for (var i = 1; i <= n; i++) out.push(bad[i] ? '<b>' + i + '</b>' : String(i));
    $('dslGutter').innerHTML = out.join('\n');
    $('dslGutter').scrollTop = $('dsl').scrollTop;
  }
  function dslStatus(errors, n) {
    $('dslStatus').className = 'dsl-status ' + (errors.length ? 'bad' : 'ok');
    var px = S.c && S.c.paradox && S.c.paradox.length ? S.c.paradox : null;
    if (px && !errors.length) $('dslStatus').className = 'dsl-status bad';
    $('dslStatus').textContent = (errors.length ? '有 ' + errors.length + ' 处写法问题（其余行已照常生效）' : '✓ 已解析 ' + n + ' 个节点，图谱实时更新') +
      (px ? ' · ⚠ 覆盖关系自相矛盾：「' + px.slice(0, 3).join('」「') + '」一复活就会救活它的覆盖者，已按「保持休眠」处理' : '');
  }
  function loadConfigYAML(text, filename) {
    var parsed = SC.parseConfigYAML(text, filename);
    if (!parsed || !parsed.graph.nodes.length) return false;
    var kindLabel = parsed.kind === 'docker-compose' ? 'Docker Compose' : 'GitHub Actions';
    var dsl = SC.toDSL(parsed.graph, parsed.title + ' (' + kindLabel + ')');
    var warn = parsed.stats.warnings && parsed.stats.warnings.length ? parsed.stats.warnings[0] : '';
    clearTimeout(dslT); clearUndo();
    $('dsl').value = dsl;
    updateGutter([]);
    $('dslErrors').innerHTML = '';
    S.scanNote = warn;
    setGraph(parsed.graph, { name: parsed.title.slice(0, 40), syncDsl: false, domain: 'workflow', sourceFormat: parsed.kind });
    setChannel('dsl');
    if (warn) {
      $('dslStatus').className = 'dsl-status bad';
      $('dslStatus').textContent = '⚠ ' + warn;
    } else {
      dslStatus([], parsed.graph.nodes.length);
    }
    fit(true);
    toast(warn ? ('⚠ ' + warn) : ('已从 ' + kindLabel + ' 自动提取 ' + parsed.stats.nodes + ' 个节点、' + parsed.stats.edges + ' 条依赖'), warn ? 'warn' : 'ok');
    SFX.chime();
    return true;
  }
  function onDslInput(domain) {
    var raw = $('dsl').value;
    if (!/<-|←|<—|⇐|~>/.test(raw) && SC.looksLikeConfigYAML && SC.looksLikeConfigYAML(raw)) {
      var yp = SC.parseConfigYAML(raw);
      if (yp && (yp.stats.edges > 0 || yp.graph.nodes.length >= 2)) {
        loadConfigYAML(raw);
        return;
      }
    }
    var r = SC.parseDSL(raw);
    updateGutter(r.errors);
    $('dslErrors').innerHTML = r.errors.slice(0, 8).map(function (e) { return '<li><button data-line="' + e.line + '">第 ' + e.line + ' 行</button>' + esc(e.msg) + '</li>'; }).join('') + (r.errors.length > 8 ? '<li>… 另有 ' + (r.errors.length - 8) + ' 处</li>' : '');
    var title = dslTitle(raw, '自定义逻辑体系');
    S.scanNote = '';
    if (!/^# .*\((Docker Compose|GitHub Actions)\)/.test(raw)) S.sourceFormat = null;
    setGraph(r.graph, { name: title.slice(0, 40), syncDsl: false, keepPulled: true, domain: typeof domain === 'string' ? domain : undefined });
    dslStatus(r.errors, r.graph.nodes.length);
    if (!/<-|←|<—|⇐|~>/.test(raw) && SC.looksLikeConfigYAML && SC.looksLikeConfigYAML(raw)) {
      var yp1 = SC.parseConfigYAML(raw);
      if (yp1 && yp1.graph.nodes.length) {
        var kl = yp1.kind === 'docker-compose' ? 'Docker Compose' : 'GitHub Actions';
        $('dslStatus').className = 'dsl-status ok';
        $('dslStatus').innerHTML = '检测到 <b>' + kl + '</b> 配置（' + yp1.stats.nodes + ' 个节点、' + yp1.stats.edges + ' 条依赖） <button type="button" class="btn xs primary" id="convertYamlBtn">一键转为依赖图</button>';
        $('convertYamlBtn').onclick = function () { loadConfigYAML(raw); };
      }
    }
  }
  $('dsl').addEventListener('input', function () { clearTimeout(dslT); updateGutter(lastErrors); dslT = setTimeout(function () { onDslInput(); }, 220); });
  $('dsl').addEventListener('scroll', function () { $('dslGutter').scrollTop = $('dsl').scrollTop; });
  $('dsl').addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); var t = e.target, s = t.selectionStart; t.value = t.value.slice(0, s) + '  ' + t.value.slice(t.selectionEnd); t.selectionStart = t.selectionEnd = s + 2; } });
  $('dslErrors').addEventListener('click', function (e) {
    var b = e.target.closest('[data-line]'); if (!b) return;
    var line = +b.getAttribute('data-line'), ta = $('dsl'), lines = ta.value.split('\n'), pos = 0;
    for (var i = 0; i < line - 1; i++) pos += lines[i].length + 1;
    ta.focus(); ta.setSelectionRange(pos, pos + (lines[line - 1] || '').length);
    ta.scrollTop = Math.max(0, (line - 4) * 20);
  });
  $('dslHelpBtn').onclick = function () { $('dslHelp').hidden = !$('dslHelp').hidden; };
  var DSL_EXAMPLE = ['# 辩题：城市应当全面禁止燃油车进入市中心', '应当禁止燃油车进入市中心 <- 空气质量会改善, 出行不会瘫痪, 政策合法 [target]', '空气质量会改善 <- 尾气是主要污染源', '尾气是主要污染源 <- 环保局监测数据 [risk:high]', '出行不会瘫痪 <- 地铁运力充足, 共享单车覆盖 [or]', '地铁运力充足 <- 财政持续投入', '共享单车覆盖 <- 财政持续投入   # 两条“备用路线”其实同源', '政策合法 <- 地方立法权, 公众支持', '公众支持 <- 空气质量会改善, 媒体正面报道', '媒体正面报道 <- 公众支持   # 循环论证'].join('\n');
  var WF_EXAMPLE = ['# domain: workflow', '# 示例：小团队周更视频的协作流程（改成你自己的：谁 <- 等谁）', '负责人 [group:内容组] [risk:high] [note:选题、审片、对接客户都要他点头]', '策划 [group:内容组]', '运营 [group:内容组]', '摄影师 [group:制作组]', '剪辑师 [group:制作组]', '客户意见 [group:外部]', '平台数据 [group:外部]', '负责人转述 <- 负责人, 客户意见, 平台数据 [note:客户意见和数据都先到负责人，再由他转述给大家]', '脚本 <- 策划, 负责人转述 [via:负责人转述=客户意见]', '拍摄素材 <- 脚本, 摄影师', '粗剪 <- 拍摄素材, 剪辑师, 审片意见   # 返工环：粗剪 → 审片 → 打回 → 再剪', '审片意见 <- 粗剪, 负责人', '封面 <- 设计师, 外包设计 [or]   # 备用冗余：谁有空谁做', '成片发布 <- 粗剪, 审片意见, 封面 [target]', '周复盘 <- 运营, 负责人转述 [target] [via:负责人转述=平台数据]'].join('\n');
  function fillTemplate(text, domain, msg) { clearTimeout(dslT); clearUndo(); S.sourceFormat = null; $('dsl').value = text; onDslInput(domain); fit(true); SFX.tick(); toast(msg, 'ok'); }
  $('dslExample').onclick = function () { fillTemplate(DSL_EXAMPLE, 'logic', '已填入辩论立论示例 · 手术库：证明·法律·设定'); };
  $('tplWorkflow').onclick = function () { fillTemplate(WF_EXAMPLE, 'workflow', '已填入协作流程示例 · 手术库：协作·工作流'); };
  if ($('yamlImport')) $('yamlImport').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      if (!loadConfigYAML(String(rd.result || ''), f.name)) {
        toast('未识别为 Docker Compose（services:）或 GitHub Actions（jobs:）配置', 'bad');
      }
    };
    rd.readAsText(f); e.target.value = '';
  });
  $('promptPreview').textContent = SC.PROMPT;
  function copyText(text, okMsg) {
    function fallback() { var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* ignore */ } document.body.removeChild(ta); toast(ok ? okMsg : '复制失败：请展开预览后手动选择复制', ok ? 'ok' : 'bad'); }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { toast(okMsg, 'ok'); }, fallback); else fallback();
  }
  $('copyPrompt').onclick = function () { copyText(SC.PROMPT, '提示词已复制：把它和你的文本一起发给任意 AI'); };

  /* ================= 代码扫描 ================= */
  function progress(done, total, text) { $('scanProgress').hidden = false; $('scanBar').style.width = (total ? Math.round(done / total * 100) : 8) + '%'; $('scanText').textContent = text; }
  function scanReport(html, tone, where) { var r = $(where || 'scanReport'); r.className = 'scan-report ' + (tone || ''); r.innerHTML = html; }
  function useCodeFiles(files, name, extra) {
    var res = SC.buildCodeGraph(files, { excludeTests: true }), st = res.stats;
    $('scanProgress').hidden = true;
    if (!res.graph.nodes.length) { scanReport('读到了 ' + st.files + ' 个源文件，但没有解析出任何内部依赖（可能全是外部包引用，或语言不在支持范围内）。', 'bad'); return; }
    var langName = { js: 'JS/TS', py: 'Python', java: 'Java', rs: 'Rust' };
    var langs = Object.keys(st.langs).map(function (k) { return langName[k] + ' ' + st.langs[k]; }).join(' · ');
    var html = '<b>✓ ' + esc(name) + '</b><br>源文件 ' + st.files + '（' + langs + '）→ 有内部依赖的 ' + st.linked + ' 个，依赖边 ' + st.edges + ' 条。' +
      (st.excludedTests ? '<br>已默认略去 ' + st.excludedTests + ' 个测试文件（不把测试入口当成业务目标）。' : '') +
      (st.isolated ? '<br>已略去 ' + st.isolated + ' 个与其他文件没有引用关系的孤立文件。' : '') +
      (st.truncated ? '<br><span class="warn">⚠ 超过 ' + st.maxNodes + ' 个文件：已按引用频次保留最核心的 ' + st.kept + ' 个（另有 ' + (st.linked - st.kept) + ' 个低频文件未画出，指标只反映核心子图）。</span>' : '') + (extra || '');
    scanReport(html, st.truncated ? 'warn' : 'ok');
    S.scanNote = st.truncated ? '核心子图：' + st.kept + ' / ' + st.linked + ' 个文件' : '';
    S.code = { graph: res.graph, name: name, note: S.scanNote, kept: st.kept, linked: st.linked, truncated: !!st.truncated }; S.scope = { mode: 'entry', dirs: [] };
    clearUndo(); // 重新扫描代码：撤销历史清空
    setGraph(E.cloneGraph(res.graph), { name: name, domain: 'code' });
    renderScope();
    SFX.chime();
  }
  /* 目标口径：扫描结果留在内存里，换口径只改 target 标记并重算，不重新读文件 / 下载 */
  function dirLabel(d, dirs) { return !d ? '（根目录）' : d + '/' + ((dirs || []).some(function (x) { return x.dir.lastIndexOf(d + '/', 0) === 0; }) ? '（直属文件）' : ''); }
  function renderScope() {
    var box = $('scopeBox');
    if (!S.code) { box.hidden = true; box.innerHTML = ''; return; }
    var dirs = SC.listDirs(S.code.graph), sc = S.scope, T = S.c ? S.c.T : 0;
    var opt = function (v, t, d) { return '<label class="scope-opt' + (sc.mode === v ? ' on' : '') + '"><input type="radio" name="scopeMode" value="' + v + '"' + (sc.mode === v ? ' checked' : '') + '><span><b>' + t + '</b><em>' + d + '</em></span></label>'; };
    var h = '<h3>目标口径 <span class="dim">· 你想保住的是什么</span></h3>' +
      opt('entry', '终端入口（默认）', '没人引用的入口文件就是要保住的目标') +
      opt('dirs', '按目录选目标', '勾选核心业务目录（细到二级，如 src/tools、crates/xxx），目录里每个文件都要保住') +
      opt('all', '全模块平等保护', '每个文件都算目标，看谁的影响范围最大');
    if (sc.mode === 'dirs') {
      h += '<div class="scope-dirs">' + dirs.map(function (d) {
        return '<label class="scope-dir"><input type="checkbox" value="' + esc(d.dir) + '"' + (sc.dirs.indexOf(d.dir) >= 0 ? ' checked' : '') + '><span>' + esc(dirLabel(d.dir, dirs)) + '</span><em>' + d.count + '</em></label>';
      }).join('') + '</div>';
      if (!sc.dirs.length) h += '<p class="hint">还没勾选目录：暂按「终端入口」口径计算。</p>';
    }
    h += '<p class="hint scope-now">当前口径下共 <b>' + T + '</b> 个目标。换口径即时重算画布、' + L('最坏情况保留曲线', 'W(k)') + '与手术单，不会重新读取或下载文件。</p>';
    box.innerHTML = h; box.hidden = false;
  }
  function applyScope() {
    if (!S.code) return;
    var g = SC.applyTargetScope(E.cloneGraph(S.code.graph), S.scope);
    S.scanNote = S.code.note; clearUndo();
    setGraph(g, { name: S.code.name, domain: 'code', keepPulled: true });
    renderScope();
    var what = S.scope.mode === 'all' ? '全模块平等保护' : S.scope.mode === 'dirs' && S.scope.dirs.length ? '按目录：' + S.scope.dirs.map(function (d) { return dirLabel(d); }).join('、') : '终端入口';
    toast('目标口径 → ' + what + '（' + S.c.T + ' 个目标），已重算', 'ok'); SFX.tick();
  }
  $('scopeBox').addEventListener('change', function (e) {
    var t = e.target;
    if (t.name === 'scopeMode') S.scope.mode = t.value;
    else if (t.type === 'checkbox') { var d = t.value, k = S.scope.dirs.indexOf(d); if (t.checked && k < 0) S.scope.dirs.push(d); if (!t.checked && k >= 0) S.scope.dirs.splice(k, 1); }
    else return;
    applyScope();
  });
  function runLocal(list) {
    if (!list.length) { scanReport('没有读到文件。', 'bad'); return; }
    if (list.length === 1 && /\.ya?ml$/i.test(list[0].path) && list[0].file) {
      var rdY = new FileReader();
      rdY.onload = function () {
        $('scanProgress').hidden = true;
        if (!loadConfigYAML(String(rdY.result || ''), list[0].path)) {
          scanReport('未识别为 Docker Compose（services:）或 GitHub Actions（jobs:）配置。', 'bad');
        }
      };
      rdY.readAsText(list[0].file);
      return;
    }
    var rootName = (list[0].path.split('/')[0] || '本地目录');
    progress(0, 1, '正在本地读取…');
    SC.scanLocal(list, function (d, t) { progress(d, t, '本地读取 ' + d + ' / ' + t); }).then(function (r) {
      if (!r.files.length) { $('scanProgress').hidden = true; scanReport('这个目录里（共 ' + r.seen + ' 个文件）没有找到 JS/TS、Python、Java 或 Rust 源码。已自动跳过 node_modules、dist、target 等目录。', 'bad'); return; }
      useCodeFiles(r.files, '本地 · ' + rootName, '<br><span class="dim">全程离线：没有任何文件离开你的浏览器。</span>');
    });
  }
  $('dirInput').addEventListener('change', function (e) { runLocal([].slice.call(e.target.files).map(function (f) { return { path: f.webkitRelativePath || f.name, file: f }; })); e.target.value = ''; });
  var dz = $('dropZone');
  ['dragenter', 'dragover'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('over'); }); });
  dz.addEventListener('drop', function (e) { progress(0, 1, '正在遍历目录…'); SC.entriesFromDrop(e.dataTransfer).then(runLocal); });
  dz.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('dirInput').click(); } });
  $('ghForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var spec = SC.parseRepo($('ghRepo').value);
    if (!spec) { scanReport('请输入 <code>owner/repo</code> 或形如 https://github.com/owner/repo 的地址。', 'bad'); return; }
    if ($('ghBranch').value.trim()) spec.branch = $('ghBranch').value.trim();
    if ($('ghDir').value.trim()) spec.dir = $('ghDir').value.trim();
    var btn = $('ghBtn'); btn.disabled = true; btn.textContent = '扫描中…';
    scanReport('', '');
    progress(0, 0, '连接 GitHub…');
    SC.scanGitHub(spec, function (p) { progress(p.done || 0, p.total || 0, p.text); }).then(function (r) {
      var extra = '<br><span class="dim">分支 ' + esc(r.branch) + (r.dir ? ' · 目录 ' + esc(r.dir) : '') + ' · 下载 ' + r.fetched + ' 个文件' + (r.failed ? '（' + r.failed + ' 个失败已跳过）' : '') + '</span>' +
        (r.capped ? '<br><span class="warn">⚠ 仓库共有 ' + r.totalSource + ' 个源文件，为控制请求量只下载了路径最浅的 ' + r.fetched + ' 个；想看全貌请填写子目录或改用本地扫描。</span>' : '') +
        (r.treeTruncated ? '<br><span class="warn">⚠ 仓库过大，GitHub 返回的目录树本身已被截断。</span>' : '');
      useCodeFiles(r.files, spec.owner + '/' + spec.repo + (r.dir ? '/' + r.dir : ''), extra);
    }).catch(function (err) {
      $('scanProgress').hidden = true;
      scanReport('<b>扫描失败</b><br>' + esc(err && err.message ? err.message : String(err)), err && err.kind === 'rate' ? 'warn' : 'bad');
    }).then(function () { btn.disabled = false; btn.textContent = '扫描仓库'; });
  });

  /* ================= BYOK ================= */
  (function () {
    var cfg = SC.byokLoad();
    $('byokBase').value = cfg.base || ''; $('byokKey').value = cfg.key || ''; $('byokModel').value = cfg.model || '';
    function saved() { $('byokSaved').textContent = SC.byokLoad().key ? '本标签页已暂存' : ''; }
    saved();
    ['byokBase', 'byokKey', 'byokModel'].forEach(function (id) { $(id).addEventListener('change', function () { SC.byokSave({ base: $('byokBase').value.trim(), key: $('byokKey').value.trim(), model: $('byokModel').value.trim() }); saved(); }); });
    $('byokForget').onclick = function () { SC.byokClear(); $('byokKey').value = ''; saved(); toast('已清除本页保存的密钥', 'ok'); };
    $('byokText').addEventListener('input', function () { $('byokCount').textContent = $('byokText').value.length + ' 字'; });
    $('byokRun').onclick = function () {
      var text = $('byokText').value.trim();
      if (text.length < 20) { scanReport('请先粘贴一段要分析的长文（至少 20 个字）。', 'bad', 'byokReport'); return; }
      var c2 = { base: $('byokBase').value.trim(), key: $('byokKey').value.trim(), model: $('byokModel').value.trim() };
      SC.byokSave(c2); saved();
      var btn = $('byokRun'); btn.disabled = true; btn.textContent = '抽取中…';
      scanReport('正在请求 ' + esc(c2.base || '…') + ' ，长文可能需要十几秒。', '', 'byokReport');
      SC.byokExtract(c2, text.slice(0, 60000)).then(function (dsl) {
        var r = SC.parseDSL(dsl);
        if (!r.graph.nodes.length) { scanReport('模型有回复，但里面没有可解析的 DSL。原文已放进编辑器，可手动修改。', 'warn', 'byokReport'); }
        else scanReport('<b>✓ 抽取完成</b>：' + r.graph.nodes.length + ' 个节点' + (r.errors.length ? '，另有 ' + r.errors.length + ' 行需要你手动修一下' : '') + '。已落入「文本 DSL」编辑器，可继续微调。', r.errors.length ? 'warn' : 'ok', 'byokReport');
        $('dsl').value = dsl; setChannel('dsl'); onDslInput(); fit(true); SFX.chime();
      }).catch(function (err) { scanReport('<b>抽取失败</b><br>' + esc(err && err.message ? err.message : String(err)), 'bad', 'byokReport'); })
        .then(function () { btn.disabled = false; btn.textContent = '抽取为 DSL'; });
    };
  })();

  /* ================= 图表（W(k) 曲线） ================= */
  // series: [{name, pts:[{k,w,surv,exact}], cls}]
  function chart(series, o) {
    o = o || {};
    var W = 320, H = o.h || 168, ml = 36, mr = 14, mt = 14, mb = 28, kmax = 1;
    series.forEach(function (s) { kmax = Math.max(kmax, s.pts.length - 1); });
    function X(k) { return ml + (W - ml - mr) * k / kmax; }
    function Y(w) { return mt + (H - mt - mb) * (1 - w); }
    var h = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.label || 'W(k)') + '">';
    [0, 0.5, 1].forEach(function (g) { h += '<line class="grid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(g) + '" y2="' + Y(g) + '"/><text class="ax" x="' + (ml - 6) + '" y="' + (Y(g) + 3.5) + '" text-anchor="end">' + g * 100 + '%</text>'; });
    for (var k = 0; k <= kmax; k++) h += '<text class="ax" x="' + X(k) + '" y="' + (H - 9) + '" text-anchor="middle">' + k + '</text>';
    h += '<text class="ax axt" x="' + (W - mr) + '" y="' + (H - 9) + '" text-anchor="end" dx="12">k</text>';
    if (o.sel != null && o.sel <= kmax) h += '<line class="sel" x1="' + X(o.sel) + '" x2="' + X(o.sel) + '" y1="' + mt + '" y2="' + (H - mb) + '"/>';
    series.forEach(function (s) {
      var d = s.pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p.k).toFixed(1) + ' ' + Y(p.w).toFixed(1); }).join(' ');
      h += '<path class="ln ' + s.cls + '" d="' + d + '"/>';
    });
    series.forEach(function (s) {
      s.pts.forEach(function (p) {
        var tip = '<b>' + esc(s.name) + ' · k = ' + p.k + '</b><span>' + L('最低保留 ', 'W(k) = ') + p.surv + ' / ' + s.T + '（' + pct(p.w) + '）</span><span>' + (p.exact ? L('精确值：所有组合都试过', 'Exact (exhaustive enumeration)') : L('近似值：真实情况只会一样或更糟', 'Heuristic upper bound (greedy + 1-swap)')) + '</span>';
        h += '<circle class="pt ' + s.cls + (p.exact ? '' : ' approx') + (o.sel === p.k ? ' on' : '') + '" cx="' + X(p.k) + '" cy="' + Y(p.w) + '" r="' + (o.sel === p.k ? 5.5 : 4) + '"/>' +
          '<circle class="hit" cx="' + X(p.k) + '" cy="' + Y(p.w) + '" r="13" data-tip="' + esc(tip) + '"' + (o.pick ? ' data-k="' + p.k + '"' : '') + '/>';
      });
    });
    if (o.sel != null && series.length) {
      var main = series[series.length - 1], sp = main.pts[Math.min(o.sel, main.pts.length - 1)];
      h += '<text class="val" x="' + Math.min(X(sp.k) + 9, W - 44) + '" y="' + Math.max(Y(sp.w) - 9, 11) + '">' + pct(sp.w) + '</text>';
    }
    h += '</svg>';
    return h;
  }
  function curveTable(series) {
    var kmax = 0; series.forEach(function (s) { kmax = Math.max(kmax, s.pts.length - 1); });
    var h = '<details class="tbl"><summary>' + L('数据表', 'Data table') + '</summary><table class="mini"><tr><th>k</th>' + series.map(function (s) { return '<th>' + esc(s.name) + '</th>'; }).join('') + '</tr>';
    for (var k = 0; k <= kmax; k++) h += '<tr><td>' + k + '</td>' + series.map(function (s) { var p = s.pts[k]; return '<td class="num">' + (p ? p.surv + '/' + s.T + ' · ' + pct(p.w) + (p.exact ? '' : ' ≈') : '—') + '</td>'; }).join('') + '</tr>';
    return h + '</table></details>';
  }
  function ser(name, curve, cls) { return { name: name, pts: curve.points, T: curve.T, cls: cls }; }

  /* ================= 右侧面板 ================= */
  // Trace is lazy. Measurements belong to the displayed compiled graph, never to its title.
  var tracePane = null;
  function traceMarks(pinned, extra) {
    [].forEach.call(gNodes.querySelectorAll('.tr-marker'), function (e) { e.remove(); });
    function mark(id, cls) {
      var pos = S.pos[id], group = nodeEl[id];
      if (group && pos) el('circle', { 'class': 'tr-marker ' + cls, r: 5, cx: -pos.w / 2 + 5, cy: -pos.h / 2 + 2 }, group);
    }
    pinned.forEach(function (id) { mark(id, 'pin'); });
    extra.forEach(function (id) { mark(id, 'extra'); });
  }
  function renderTrace() {
    if (!window.createTracePane) {
      $('tab-trace').textContent = L('请检查 trace-pane.js 是否已加载。', 'Check trace-pane.js.'); return;
    }
    if (!tracePane) tracePane = window.createTracePane($('tab-trace'), {
      esc: esc, L: L, mark: traceMarks, pulled: function () { return S.pulled; },
      simulate: function (ids) { hideInspector(); pull(ids, true); if (ids.length) flash(ids); scrollToStage(); },
      save: function (kind, report) {
        download(fileBase() + '.' + kind + '.json', JSON.stringify(report, null, 2) + '\n', 'application/json');
      }
    });
    function one(ev) { var p = ev.curve.points[1]; return p ? (p.exact ? '' : '≤') + pct(p.w) : '—'; }
    tracePane.render(shown(), { lang: S.lang, name: S.name, base: S.c, preview: !!S.preview,
      partial: !!(S.scanNote && S.code && S.code.truncated), warning: (S.sourceFormat && S.scanNote) ? S.scanNote : '', wBefore: one(S.ev), wNow: one(shownEv()) });
  }
  function setTab(t) {
    if (S.tab === 'trace' && t !== S.tab) traceMarks([], []);
    if (S.tab !== t && (t === 'trace' || S.tab === 'trace')) $('rightPane').scrollTop = 0;
    S.tab = t;
    [].forEach.call($('panelTabs').children, function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === t); });
    ['dash', 'surgery', 'trace', 'pref'].forEach(function (k) { $('tab-' + k).hidden = k !== t; });
    renderPanels();
  }
  $('panelTabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) { setTab(b.getAttribute('data-tab')); SFX.tick(); } });
  function renderPanels() {
    if (!S.ev) return;
    var keepFocus = document.activeElement && document.activeElement.id === 'corrToggle'; // 面板整体重绘后把键盘焦点还给相关冲击开关
    if (S.tab === 'dash') renderDash(); else if (S.tab === 'surgery') renderSurgery(); else if (S.tab === 'trace') renderTrace(); else renderPref();
    if (keepFocus && $('corrToggle')) $('corrToggle').focus();
  }
  function tile(v, plain, acad, tipP, tone) {
    return '<div class="tile ' + (tone || '') + '" data-tip="' + esc('<b>' + L(plain, acad) + '</b><p>' + tipP + '</p>') + '"><b>' + v + '</b><span>' + L(plain, acad) + '</span></div>';
  }
  function fmtX(x) { return x >= 1e6 ? x.toExponential(1).replace('+', '') : x >= 100 ? Math.round(x).toLocaleString() : x.toFixed(x >= 10 ? 1 : 2); }
  function renderDash() {
    var m = S.ev.metrics, cv = S.ev.curve, c = S.c, pk = cv.points[Math.min(S.k, cv.points.length - 1)], kmax = cv.points.length - 1;
    var h = '<div class="src"><b>' + esc(S.name || '未命名图谱') + '</b>' + (S.scanNote ? '<span class="warn">' + esc(S.scanNote) + '</span>' : '') + (S.preview ? '<span class="warn">' + L('画布正在预览手术；本页仍是术前体检', 'Canvas shows surgery preview; this tab is pre-op') + '</span>' : '') + '</div>';
    h += '<div class="tiles">' +
      tile(m.nodes, '个节点 · ' + m.edges + ' 条依赖', 'Nodes |V| · ' + m.edges + ' edges |E|', L('图里一共有多少个节点（命题或模块），以及多少条「谁靠谁」。', 'Vertex and edge counts of the dependency digraph G = (V, E).')) +
      tile(m.targets, '要保住的目标', 'Target Set |T|', c.autoTargets ? L('你没有特别指定要保住谁，所以自动把「没人再依赖它」的最末端当目标。', 'No explicit [target]: sinks (out-degree 0) form the target set T.') : L('你标了 [target] 的那些。保住多少都按它们算。', 'Explicit [target] nodes; every survival fraction is taken over T.')) +
      tile(m.sccCount, '循环依赖', 'Non-Trivial SCC (Feedback Cycle)', L('互相依赖、形成闭环的地方有几处。环上共 ' + m.cycNodes + ' 个节点互相等待。失效可能沿环传开，但有“满足其一即可”备用来源的节点不一定受影响，具体以模拟结果为准。', 'Number of non-trivial strongly connected components; ' + m.cycNodes + ' vertices lie on feedback cycles (with OR gates an SCC is not necessarily a common-failure set).'), m.sccCount ? 'bad' : 'good') +
      tile(m.depth, '最长一条链有几步', 'Max Depth (Condensation DAG)', L('从最底层的前提走到最远的结论要几步。越长，上游的问题传得越远。', 'Longest path in the SCC-condensed DAG.')) +
      tile('×' + fmtX(m.reuse), '复用倍数', 'DAG Tree-Unfolding Compression', L('如果每个目标都把自己用到的东西单独抄一份，总量会是现在的多少倍（全部展开要 ' + fmtX(m.treeSize) + ' 个节点，现在只用 ' + m.dagSize + ' 个）。越大说明共用越多，也越容易出现一处失效影响一片。', 'Tree-unfolding size / DAG size = ' + fmtX(m.treeSize) + ' / ' + m.dagSize + ' (compression ratio ' + pct(m.compression) + '). More sharing ⇒ more correlated-failure exposure.')) +
      tile(pct(m.selfRef), '循环内依赖占比', 'Feedback Edge Ratio', L('有多少条依赖落在循环内部（' + m.feedbackEdges + ' / ' + m.edges + '）。0 表示完全没有「自己证明自己」。', 'Fraction of edges internal to non-trivial SCCs: ' + m.feedbackEdges + ' / ' + m.edges + '.'), m.selfRef ? 'bad' : '') +
      tile(cv.points[1] ? pct(cv.points[1].w) : '—', '单点失效后最低保留率', 'W(1) Worst-Case Survival', L('至多 1 个节点失效时（取最坏的那一个），最少还能保住多少目标。', 'W(1) = min over single attackable faults of the surviving target fraction.'), cv.points[1] && cv.points[1].w < 0.34 ? 'bad' : cv.points[1] && cv.points[1].w >= 0.75 ? 'good' : '') +
      tile(pct(S.ev.maxBlast), '最大单点影响范围', 'Max 1-Fault Blast Radius', L('单个节点失效时，最多影响多大比例的目标。', 'max over attackable v of |T ∩ fail({v})| / |T|.')) +
      '</div>';
    h += '<button class="tr-entry" type="button" data-goto="trace"><span>' + L('故障表现一样，怎么区分？', 'Which failures look identical?') +
      '</span><b>' + L('去溯源 →', 'Trace →') + '</b></button>';
    // W(k)
    h += '<h3>' + L('最坏情况保留曲线', 'Worst-Case Survival Curve W(k)') + '<span class="badge ' + (cv.anyApprox ? 'amber' : 'cyan') + '">' + (cv.anyApprox ? L('空心点 = 近似值', 'hollow = heuristic upper bound') : L('全部为精确值', 'exact')) + '</span></h3>' +
      '<p class="hint">' + L('横着看：至多 k 个节点失效（k 是上限，不是“恰好 k 个”，按其中最坏的组合计算）；竖着看：最少还能保住多少目标。', 'W(k) = min over S ⊆ A, |S| ≤ k of |T \\ fail(S)| / |T|, A = attackable set.') + '</p>' +
      '<div id="wkChart">' + wkChart() + '</div>';
    if (kmax >= 1) {
      h += '<div class="kslide"><label for="kRange">' + L('失效数量上限 k', 'Fault budget k') + ' = <b id="kVal">' + S.k + '</b></label><input type="range" id="kRange" min="1" max="' + kmax + '" step="1" value="' + S.k + '"></div><div id="kInfo">' + kInfo() + '</div>' +
        (cv.anyApprox ? '<p class="hint">' + L('图比较大：组合超过 ', 'Beyond ') + E.EXACT_BUDGET.toLocaleString() + L(' 种的档位改用「先选影响最大的组合、再逐个替换比较」得到近似值，真实值不会更高。', ' subsets: greedy + 1-swap local search; values are upper bounds on the true W(k).') + '</p>' : '') +
        '<p class="hint">' + L('可能失效的有 ', 'Attackable set |A| = ') + cv.attackable + L(' 个节点（最末端的目标本身不算，它们是要保的结果）。', ' (sink targets are protected outputs).') + '</p>';
    }
    h += curveTable([ser(L('还剩多少', 'W(k)'), cv, 'cur')]);
    // 排行榜
    var bl = S.ev.blast.filter(function (b) { return b.nodes > 1 || b.targets > 0; }), showN = S.blastAll ? bl.length : Math.min(8, bl.length);
    h += '<h3>' + L('高风险节点排行', 'Single-Point Blast Radius Ranking') + '</h3><ol class="rank">';
    for (var i = 0; i < showN; i++) {
      var b = bl[i];
      h += '<li><button class="rk" data-locate="' + esc(b.id) + '"><span class="nm">' + esc(clip(labelOf2(b.id), 150)) + '</span><span class="bar"><i style="width:' + Math.max(2, b.frac * 100) + '%"></i></span><span class="rv">' + L('影响 ', '') + b.targets + '/' + c.T + ' · ' + L('波及 ', '') + b.nodes + L(' 节点', ' nodes') + '</span></button><button class="btn xs" data-pull="' + esc(b.id) + '" title="' + L('模拟它失效', 'Remove') + '">' + L('模拟', '✕') + '</button></li>';
    }
    h += '</ol>' + (bl.length > 8 ? '<button class="btn sm ghost" id="blastMore">' + (S.blastAll ? L('收起', 'Less') : L('显示全部 ', 'Show all ') + bl.length) + '</button>' : '') + (!bl.length ? '<p class="hint">' + L('没有任何一个节点单独失效会影响到目标。', 'No single fault affects any target.') + '</p>' : '');
    $('tab-dash').innerHTML = h;
  }
  function wkChart() { return chart([ser(L('当前结构', 'Current'), S.ev.curve, 'cur')], { sel: S.k, pick: true, label: 'W(k) 曲线' }); }
  function kInfo() {
    var cv = S.ev.curve, pk = cv.points[Math.min(S.k, cv.points.length - 1)];
    return '<div class="kline">' + L('至多 ', 'W(') + S.k + L(' 个节点失效时（取最坏组合），最少还剩 ', ') worst-case survival: ') + '<b>' + pk.surv + ' / ' + cv.T + '（' + pct(pk.w) + '）</b> <span class="badge ' + (pk.exact ? 'cyan' : 'amber') + '">' + (pk.exact ? L('精确值 · 已枚举 ', 'exact · ') + E.binom(cv.attackable, S.k).toLocaleString() + L(' 种组合', ' subsets') : L('近似值 · 真实值不会更高', 'upper bound · greedy + 1-swap')) + '</span></div>' +
      '<div class="row gap wrap"><button class="btn sm' + (S.hot.length ? ' on' : '') + '" id="hotBtn">🎯 ' + L('标出最坏情况对应的节点', 'Highlight worst-case fault set') + '</button><button class="btn sm" id="hotPull">' + L('按此模拟失效', 'Apply it') + '</button></div>' +
      '<div class="attack">' + pk.set.map(function (id) { return '<button class="chip" data-locate="' + esc(id) + '">' + esc(clip(labelOf2(id), 130)) + '</button>'; }).join('') + '</div>';
  }
  // v1.3（研究笔记 XXI）：独立随机失效 vs 同组相关一起失效
  function expPair() {
    var ev = S.ev;
    if (!ev._pair || ev._pair.c !== S.c) ev._pair = { c: S.c, ind: E.expectedSurvival(S.c, 0, { correlated: false }), cor: E.expectedSurvival(S.c, 0, { correlated: true }), groups: E.shockGroups(S.c).length };
    return ev._pair;
  }
  function corrSwitch() {
    var pr = expPair(), d = (pr.cor - pr.ind) * 100;
    return '<div class="corr"><label class="switch"><input type="checkbox" id="corrToggle"' + (S.corr ? ' checked' : '') + '><i></i><span>' + L('模拟同组一起失效（相关冲击）', 'Correlated Group-Shock Failure (Vol. XXI)') + '</span></label>' +
      '<p class="hint">' + (pr.groups
        ? L('各自失效 ', 'Independent ') + '<b' + (S.corr ? '' : ' class="cur"') + '>' + pct(pr.ind) + '</b> ↔ ' + L('同组一起失效 ', 'correlated ') + '<b' + (S.corr ? ' class="cur"' : '') + '>' + pct(pr.cor) + '</b>' + L('（差 ', ' (Δ ') + (d >= 0 ? '+' : '') + d.toFixed(1) + L(' 个百分点；' + pr.groups + ' 个分组会整组同时失效）', ' pts; ' + pr.groups + ' shock group(s))')
        : L('这张图里没有「至少 2 个节点同组」的分组，打开也不会有差别。给节点标上分组（group）后再试。', 'No group with ≥ 2 attackable nodes here: the switch has no effect until nodes carry group labels.')) + '</p></div>';
  }
  function setCorr(on) {
    on = !!on; if (on === S.corr) return;
    S.corr = on; SFX.tick();
    invalidateSurgery();
    if (S.preview) exitPreview();
    var pr = expPair(); S.ev.expected = on ? pr.cor : pr.ind; S.ev.correlated = on;
    renderPanels(); scheduleSurgery();
  }
  // W(k) 的 k 是失效数量的上限（至多 k 个），不是「恰好 k 个」：含 ~> 覆盖关系时多失效一个节点可能让休眠节点恢复，两种口径并不等价
  function wkName(k) { return k === 1 ? '单点失效后最低保留率' : '至多 ' + k + ' 点失效后最低保留率'; }
  function labelOf2(id) { var i = S.c.idx[id]; return i == null ? id : S.c.g.nodes[i].label; }

  var MODES = {
    linear: { p: '重整体效率', a: 'Expected Survival E[Y]', dp: '各节点都可能随机失效，平均保住的目标越多越好', da: 'Maximize E[Y], Y = surviving target fraction under random faults' },
    floor: { p: '重保底稳定', a: 'Concave Min-Margin V_T(W)', dp: '关注各种失效数量下最吃紧的一档，每一档都要有保底', da: 'Maximize V_T(W) = min_k [W(k) − max(0, 1 − k/T)]' },
    adversarial: { p: '重防最坏情况', a: 'Adversarial Worst-Case W(k)', dp: '假设至多 k 个最关键的节点失效，看最少还能保住多少（k 用体检页的滑块）', da: 'Maximize W(k) at the selected fault budget k' }
  };
  function scoreText(ev, mode) {
    if (mode === 'floor') return (ev.margin.value >= 0 ? '+' : '') + (ev.margin.value * 100).toFixed(1) + L(' 分', ' pts');
    return pct(E.scoreOf(ev, mode, S.k));
  }
  function delta(a, b, lowerBetter, fmt) {
    var d = b - a, good = lowerBetter ? d < -1e-9 : d > 1e-9, bad = lowerBetter ? d > 1e-9 : d < -1e-9;
    return '<span class="was">' + fmt(a) + '</span><span class="arrow">→</span><b class="' + (good ? 'up' : bad ? 'down' : '') + '">' + fmt(b) + '</b>';
  }
  function surgeryTitle(p) { return X.surgeryTitle(p, { lang: S.lang, domain: S.domain }); }
  // v1.5 三步行动清单：当前问题 / 具体改法 / 改动效果（文字全部来自 explainer.js 的纯函数，数字取自同一次重算）
  function explainHtml(ex, open) {
    return '<details class="explain"' + (open ? ' open' : '') + '><summary>' + L('行动清单：照着做的三步', 'Action checklist') + '</summary>' +
      '<p><em>' + L('当前问题', 'Problem') + '</em>' + esc(ex.problem) + '</p>' +
      '<div class="ex-steps"><em>' + L('具体改法', 'Steps') + '</em><ol>' + ex.steps.map(function (st) { return '<li>' + esc(st) + '</li>'; }).join('') + '</ol></div>' +
      '<p><em>' + L('改动效果', 'Effect') + '</em>' + esc(ex.impact) + '</p>' +
      (ex.costNote ? '<p class="cost"><em>' + L('额外成本', 'Cost') + '</em>' + esc(ex.costNote) + '</p>' : '') + '</details>';
  }
  function nm(id) { return '<b>' + esc(labelOf2(id)) + '</b>'; }
  function surgeryDesc(p) {
    var nCycOpts = p.kind === 'cycle' && p.altCuts && p.altCuts.length ? p.altCuts.length + 1 : 1;
    if (S.domain === 'workflow' && p.kind === 'cycle') return (nCycOpts > 1 ? L('这里存在互相等待的返工循环，共有 ' + nCycOpts + ' 种剪法（不默认推荐某一种，请在下方并列选项中按实际流程选择）。当前查看的是：', 'A mutual-wait rework loop with ' + nCycOpts + ' ways to cut (listed equally below without a default recommendation). Currently viewing: ') : p.cycNodesAfter === 0 ? L('这里存在互相等待：A 等 B、B 又等 A，反复返工。切断 ', 'A mutual-wait rework loop. Cut ') + p.cuts.length + L(' 条「谁等谁」就能彻底解除：', ' wait-for edge(s) to remove every loop: ') : L('这个返工循环比较复杂，切断 ', 'Too entangled: cutting ') + p.cuts.length + L(' 条还不能完全解除，但能把处于循环中的环节从 ', ' edge(s) shrinks the looping steps from ') + p.cycNodesBefore + L(' 个减到 ', ' to ') + p.cycNodesAfter + L(' 个（采纳后可以继续处理）：', ' (adopt and repeat): ')) + p.cuts.map(function (c) { return nm(c.to) + L(' 不再等待 ', ' no longer waits on ') + nm(c.from); }).join('；') + L('。请先确认这条等待依赖能去掉或改写——常见做法：把要对方确认的内容做成前置信息模板 / 检查清单，或交给自动校验。', '. First confirm this wait dependency can be removed or reworked — e.g. front-load via a template/checklist or automate the check.');
    if (S.domain === 'workflow' && p.kind === 'backup') {
      var isInfra = S.sourceFormat === 'docker-compose' || S.sourceFormat === 'github-actions';
      return isInfra
        ? nm(p.node) + L(' 一旦不可用（宕机、磁盘满、网络中断或配置故障）就会影响 ', ' being unavailable alone takes down ') + p.blastBefore + ' / ' + S.c.T + L(' 个目标。为这个关键单点准备 Plan B 备用方案：增加冗余实例、故障转移节点、独立 Runner 或降级兜底——Plan A 与 Plan B 任一可用，即可满足对它的依赖（下游目标的其他必要依赖仍需正常）。', ' targets. Add a standby replica, failover instance, independent runner, or fallback behind an OR junction.') + '<span class="dim">' + L('（Plan B 要放在不同的主机 / 网段 / 可用区上：与 Plan A 同组的备用方案，在同组一起失效时起不到作用。）', ' (Keep Plan B outside Plan A\'s fault group / network, otherwise a common-cause outage takes both.)') + '</span>'
        : nm(p.node) + L(' 一旦不在岗（休息、请假、离职、设备故障）就会影响 ', ' being unavailable alone takes down ') + p.blastBefore + ' / ' + S.c.T + L(' 个目标。为这个关键单点准备 Plan B 备用方案：安排可接手的人、写成操作手册，或交给自动化——Plan A 与 Plan B 任一可用，即可满足对它的依赖（下游目标的其他必要依赖仍需正常）。', ' targets. Add a stand-in channel (a deputy, a runbook, or automation) behind an OR junction.') + '<span class="dim">' + L('（Plan B 要放在不同的时区 / 不同的工具上：与 Plan A 同组的备用方案，在同组一起失效时起不到作用。）', ' (The backup must sit outside the original shock group, otherwise a common-cause failure takes both.)') + '</span>';
    }
    if (p.kind === 'unhub') {
      var ux = p.consumers.filter(function (x) { return x.known; }).slice(0, 3).map(function (x) { return nm(x.id) + L(' 直接拿 ', ' ← ') + x.need.map(function (y) { return esc(labelOf2(y)); }).join('、'); }).join('；');
      return nm(p.node) + L(' 是个中间转发节点：', ' is a relay hub: ') + p.subs.length + L(' 路上游先汇到它手里，再由它转给 ', ' upstream input(s) are funnelled through it to ') + (p.consumers.length + p.kept.length) + L(' 个下游——', ' consumers. ') +
        (p.kept.length
          ? L('它一旦失效，' + p.consumers.length + ' 个强依赖下游会被直接卡住，另有备用通道的 ' + p.kept.length + ' 个 OR 下游虽有备用通道，仍可能受上游影响（备用通道如果也中断，它们同样会停止）。', 'When it is offline, the ' + p.consumers.length + ' hard-dependency (AND) consumer(s) are blocked outright; the ' + p.kept.length + ' OR consumer(s) with an alternative channel can fall back on it, yet remain exposed to upstream failures (they stop too once the alternative also fails).')
          : L('它一旦失效，这 ' + p.consumers.length + ' 个强依赖（AND）下游会被直接卡住，上游任何一路失效也会经它传到它们那里。', 'When it is offline, these ' + p.consumers.length + ' hard-dependency (AND) consumer(s) are blocked outright, and any upstream failure reaches them through it.')) +
        L('手术：强依赖下游绕开它，直接去拿自己真正要的东西（共享文档、自动通知、自助查询）。', ' Fix: the hard-dependency consumers fetch what they actually need directly (shared docs, automatic notifications, self-service).') +
        (ux ? L('例如 ', ' E.g. ') + ux + '。' : '') +
        (p.assumed ? '<span class="dim">' + L('（有 ' + p.assumed + ' 个下游没登记经它到底要什么，按「它手里的全都要」保守计算；可以在那一行写 [via:' + esc(labelOf2(p.node)) + '=真正要的东西] 来说明。）', ' (' + p.assumed + ' consumer(s) with unregistered needs are conservatively assumed to need every input; annotate with [via:hub=needs].)') + '</span>' : '') +
        (p.kept.length ? '<span class="dim">' + L('（' + p.kept.length + ' 个把它当备用通道之一的下游保持不动。）', ' (' + p.kept.length + ' OR-gate consumer(s) keep using it as one of their alternatives.)') + '</span>' : '');
    }
    if (S.domain === 'logic' && p.kind === 'cycle') return (nCycOpts > 1 ? L('这里存在循环论证，共有 ' + nCycOpts + ' 种打破方式（不默认推荐某一种，请在下方并列选项中按实际情况选择）。当前查看的是：', 'Circular reasoning with ' + nCycOpts + ' ways to break it (listed equally below without a default recommendation). Currently viewing: ') : L('这里存在循环论证：', 'Circular reasoning: ')) + p.cuts.map(function (c) { return L('保留 ', 'keep ') + nm(c.to) + L('，给这条理由另找不依赖本循环的独立证据，使其不再反向依赖 ', ' and find independent evidence outside the cycle so it no longer relies on ') + nm(c.from); }).join('；') + L('（不要直接删掉这条理由）。', ' (do not delete the reason).');
    if (p.kind === 'cycle') return (p.cycNodesAfter === 0 ? L('剪断 ', 'Cut ') + p.cuts.length + L(' 条依赖就能彻底解除循环依赖：', ' edge(s) to eliminate every feedback cycle: ') : L('这个循环依赖比较复杂，切断 ', 'Too entangled: cutting ') + p.cuts.length + L(' 条依赖还不能完全解除，但能把处于循环中的节点从 ', ' edge(s) shrinks the cyclic node set from ') + p.cycNodesBefore + L(' 个减到 ', ' to ') + p.cycNodesAfter + L(' 个（采纳后可以继续处理下一处）：', ' (adopt and repeat): ')) + p.cuts.map(function (c) { return nm(c.to) + L(' 不再依赖 ', ' ⇍ ') + nm(c.from); }).join('；') + L('。常见做法：把共用的部分抽成独立模块，或改成延迟 / 反向注入。', '. Typical: extract shared piece or invert the dependency.');
    if (p.kind === 'split') return nm(p.node) + L(' 把 ', ' statically couples ') + p.groups.length + L(' 组互不相干的东西绑在了一起（', ' groups (') + p.groups.map(esc).join(' / ') + L('），任何一组失效，这个入口就整体失效，强依赖它的下游都会受影响。按分组拆成 ', '). Split into ') + p.groups.length + L(' 个专用入口，下游各走各的。', ' per-group entries.');
    if (p.kind === 'unbarrel') {
      var ex = p.consumers.filter(function (x) { return x.known; }).slice(0, 2).map(function (x) { return nm(x.id) + L(' 只直连 ', ' → ') + x.need.map(function (y) { return esc(labelOf2(y)); }).join('、'); }).join('；');
      return nm(p.node) + L(' 是个过度集中节点：它把 ', ' is a barrel / aggregation hub: it bundles ') + p.subs.length + L(' 个平级子模块捆成一包，再整包转发给 ', ' sibling modules and re-exports them wholesale to ') + p.consumers.length + L(' 个下游——任何一个子模块失效，它就整体失效，强依赖它的下游都会受影响。手术：下游绕开它，只直接引用自己真正用到的子模块。', ' consumers, so any one failing takes the hub and its hard-dependency consumers down. Fix: consumers import only what they actually use, directly.') +
        (ex ? L('例如 ', ' E.g. ') + ex + '。' : '') +
        (p.assumed ? '<span class="dim">' + L('（有 ' + p.assumed + ' 个下游没能识别出具体用了哪些子模块，按「全都用到」的最保守情形计算。）', ' (' + p.assumed + ' consumer(s) with unknown usage are conservatively assumed to need everything.)') + '</span>' : '');
    }
    if (p.kind === 'lazy_split') return nm(p.node) + L(' 一启动就把 ', ' statically imports ') + p.groups.length + L(' 个互不依赖的平行子模块全部静态导入（', ' mutually independent modules (') + p.groups.slice(0, 6).map(esc).join(' / ') + (p.groups.length > 6 ? ' …' : '') + L('），任何一个加载失败，整个入口都无法使用。手术：改成按需加载（动态 import / 独立入口），拆成 ', '); one failing kills the whole entry. Fix: load on demand, split into ') + p.groups.length + L(' 条互不影响的通道。', ' independent channels.') +
      (p.through && p.through.length ? L('顺带绕开过度集中节点 ', ' Also bypasses the aggregation hub ') + p.through.map(nm).join('、') + L('，直达子模块。', '.') : '');
    if (p.kind === 'extract') {
      var callersHtml = (p.callers || []).slice(0, 4).map(nm).join(L('、', ', ')) + ((p.callers || []).length > 4 ? L(' 等 ' + p.callers.length + ' 个文件', ' and ' + (p.callers.length - 4) + ' more') : '');
      var symsHtml = (p.symbols || []).map(function (s) { return '<code>' + esc(s) + '</code>'; }).join(L('、', ', '));
      var newHtml = p.created && p.created[0] ? nm(p.created[0]) : '';
      var ceTxt = p.cycNodesAfter < p.cycNodesBefore ? X.extractCycleSummary(p, S.lang === 'acad') : '';
      return callersHtml + (S.lang === 'acad'
        ? ' only import(s) ' + symsHtml + ' from ' + nm(p.node) + ', yet end up coupled to the whole file. Fix: extract them into ' + newHtml + ' and rewire the caller(s) to it.' + (ceTxt ? ' (<b>' + esc(ceTxt) + '</b>.)' : '')
        : ' 只从 ' + nm(p.node) + ' 借用了 ' + symsHtml + '，却连带依赖了整个文件。手术：把它们单独拆入新文件 ' + newHtml + '，调用方改从新文件导入' + (ceTxt ? '（<b>' + esc(ceTxt) + '</b>）' : '') + '。') +
        '<span class="dim">' + L('（以被拆出的符号自身不依赖宿主其余模块为前提，需新增 1 个文件。）', ' (Assumes the extracted symbol(s) do not depend on the rest of the host file; adds 1 file.)') + '</span>';
    }
    if (p.kind === 'backup') return nm(p.node) + L(' 单独失效就会影响 ', ' alone takes down ') + p.blastBefore + ' / ' + S.c.T + L(' 个目标。为它增加一条相互独立的 Plan B 备用路径，两条满足其一即可：不再只依赖单一来源。', ' targets. Add an upstream-disjoint source behind a monotone disjunction (OR junction).');
    return nm(p.or) + L(' 表面上有多路可选，但所有路都必经 ', ' looks redundant, but every branch passes through ') + nm(p.dominator) + L('这个共用前提——它一旦失效，几条分支同时中断。', ' (shared dominator). ') +
      (p.mode === 'rewire' ? L('手术：把「', 'Fix: rewire branch “') + esc(labelOf2(p.branch)) + L('」这一路改接到独立来源（改动 ', '” to an independent source (') + p.rewired.map(function (r) { return esc(labelOf2(r)); }).join('、') + '）。' : L('手术：给它加一条完全不经过该共用前提的备用分支。', 'Fix: add a bypass that avoids the shared dominator.'));
  }
  // v1.6（研究笔记 XXV）：拆分类手术的保权徽章。只在严格证明口径下展示；绝不是绿色——拆分一定会新增入口节点。
  // 折叠定理不适用（status = 'unproven'）或引擎没给保权结论时返回空串，沿用原有徽章。
  function weightedView(p) {
    var ws = (p.kind === 'split' || p.kind === 'lazy_split') && p.contract === 'strict' && !p.strictLossless ? p.weightedSplit : null;
    return ws && ws.status !== 'unproven' ? ws : null;
  }
  function weightedBadge(p) {
    var ws = weightedView(p); if (!ws) return '';
    var n = ws.addedNodes;
    if (ws.status === 'certified') return '<span class="badge amber wsplit" title="' + L('把原入口的权重均分给各子入口后，最坏情况与平均表现都有证明不会下降；代价是多出 ' + n + ' 个入口节点，所以不是无损优化', 'With the entry weight shared equally among the sub-entries, both W_wt(k) and E_wt[Y] are proven non-decreasing; the price is ' + n + ' extra entry node(s), so this is not a strict dominance') + '">' + L('保权可靠性获证 · 需新增 +' + n + ' 个入口', 'Weight-Preserving Certified · +' + n + ' nodes') + '</span>';
    if (ws.status === 'curve_only_ey_refuted') return '<span class="badge amber" title="' + (ws.downstreamJoin ? L('最坏情况有证明不会下降，但下游要同时等待多个子入口，平均保留率经精确计算确有下降', 'W_wt(k) is proven non-decreasing, but downstream nodes now wait on several sub-entries and the exact E_wt[Y] drops') : L('最坏情况有证明不会下降，但平均保留率经精确计算确有下降', 'W_wt(k) is proven non-decreasing, but the exact E_wt[Y] drops')) + '">' + L('保权底线不降 · 下游拉低均值', 'W_wt(k) Certified · E_wt[Y] Drops') + '</span>';
    return '<span class="badge soft" title="' + L('最坏情况有证明不会下降；平均保留率因图较大、且原入口有下游，暂时无法精确核验', 'W_wt(k) is proven non-decreasing; E_wt[Y] is not yet verified (downstream consumers, graph beyond the exact enumeration budget)') + '">' + L('保权底线获证 · 均值待核验', 'W_wt(k) Certified · E_wt[Y] Open') + '</span>';
  }
  // 保权证明说明：结论（X.weightedNote，数字全部来自引擎）+ 为什么不发绿色「无损优化」
  function weightedHint(p) {
    var ws = p.contract === 'strict' && (p.kind === 'split' || p.kind === 'lazy_split') ? p.weightedSplit : null;
    if (!ws) return '';
    var n = ws.addedNodes, tail;
    if (ws.status === 'certified') tail = L('为什么不发绿色“无损优化”：它要新增 ' + n + ' 个入口节点（节点 ' + S.c.N + ' → ' + p.after.c.N + '、依赖 ' + S.c.E + ' → ' + p.after.c.E + '），可靠性不退步是用结构成本换来的。', 'Why no green lossless badge: it adds ' + n + ' entry node(s) (nodes ' + S.c.N + ' → ' + p.after.c.N + ', edges ' + S.c.E + ' → ' + p.after.c.E + '); the reliability guarantee is paid for with structure.');
    else if (ws.status === 'curve_only_ey_refuted' && !ws.downstreamJoin) tail = L('为什么不发绿色“无损优化”：除了要新增 ' + n + ' 个入口节点，平均表现经逐情形精确计算确实变差了——这是权衡方案。', 'Why no green lossless badge: besides the ' + n + ' extra entry node(s), the exact average verifiably drops — a trade-off.');
    else if (ws.status === 'curve_only_ey_refuted') tail = L('为什么不发绿色“无损优化”：除了要新增 ' + n + ' 个入口节点，下游节点原来只等一个入口，现在要同时等多个子入口，任何一个出问题都会受影响，所以平均表现确实变差了——这是权衡方案。', 'Why no green lossless badge: besides the ' + n + ' extra entry node(s), downstream nodes that used to wait on one entry now wait on several sub-entries at once, so the average verifiably drops — a trade-off.');
    else if (ws.status === 'curve_only_ey_open') tail = L('为什么不发绿色“无损优化”：它要新增 ' + n + ' 个入口节点；并且原入口有下游，平均表现不能套用定理，图又太大无法逐情形精确计算，所以这一项如实标为待核验。', 'Why no green lossless badge: it adds ' + n + ' entry node(s); and because the entry has downstream consumers, E_wt[Y] is covered by no theorem and the graph is too large for exact enumeration, so that part is honestly left open.');
    else tail = L('所以这里不发保权证书，仍按下面重算出来的数字如实对比。', 'So no weight-preserving certificate is issued; the recomputed figures below stand on their own.');
    return '<p class="hint wsplit">' + esc(X.weightedNote(ws, S.lang === 'acad')) + L('。', '. ') + tail + '</p>';
  }
  // 无损标签背后的证明，原样讲给用户听；拿不出证明时也如实说明为什么没发标签
  function proofHint(p) {
    var gated = p.kind === 'cycle' || p.kind === 'unhub' || p.kind === 'unbarrel' || p.kind === 'split' || p.kind === 'lazy_split';
    if (!gated) return '';
    if (p.contract === 'v1.3' && p.lossless && !p.strictLossless) return legacyNote(p);
    // 两段说明分属两种口径：先讲保权结论，再给等权口径（每个目标各算一份）的对照，避免读者把两者混为一谈
    var w = weightedHint(p), core = proofHintCore(p);
    if (w && core) core = core.replace('<p class="hint">', '<p class="hint">' + L('等权口径（每个目标各算一份）的对照：', 'Equal-weight view, for comparison: '));
    return w + core;
  }
  function proofHintCore(p) {
    var costOk = L(' 成本方面也是精确计数：节点 ' + S.c.N + ' → ' + p.after.c.N + '、依赖 ' + S.c.E + ' → ' + p.after.c.E + '，一样都没多。', ' Structural cost by exact count: nodes ' + S.c.N + ' → ' + p.after.c.N + ', edges ' + S.c.E + ' → ' + p.after.c.E + ' (no increase).');
    var costBad = L(' 但它要增加结构（节点 ' + S.c.N + ' → ' + p.after.c.N + '、依赖 ' + S.c.E + ' → ' + p.after.c.E + '），所以只能说「可靠性方面不退步」，是用成本换稳定，不属于无损优化。', ' It does add structure (nodes ' + S.c.N + ' → ' + p.after.c.N + ', edges ' + S.c.E + ' → ' + p.after.c.E + '), so this is a reliability-only certificate: a paid-for hardening, not a strict dominance.');
    var cycNonCode = p.kind === 'cycle' && S.domain !== 'code';
    var why = p.strictLossless ? (cycNonCode ? L('为什么判定为结构上无损：', 'Structural certificate: ') : L('为什么判定为无损优化：', 'Certificate: ')) : L('可靠性方面的证明：', 'Reliability certificate: '), costTail = p.strictLossless ? costOk : costBad;
    var cycConfirm = cycNonCode ? L('（注意：这是纯结构证明，请先确认这条依赖在现实中确实能去掉或改写。）', ' (Note: this is a structural proof only — first confirm this dependency can actually be removed or reworked.)') : '';
    if (p.reliabilityLossless && p.proof === 'monotone') {
      if (p.kind === 'cycle') return '<p class="hint">' + why + L('术前术后要保的是同一批目标（' + p.targetsAfter + ' 个，一个不多一个不少），而且只是少了几条「谁靠谁」——无论哪几个节点失效，受影响的只会更少，不会更多。', 'target set pinned (|T| = ' + p.targetsAfter + ' before and after); pure monotone edge deletion ⇒ fail_after(S) ⊆ fail_before(S), hence W_after(S) ≥ W_before(S) for every fault set S.') + costTail + cycConfirm + '</p>';
      return '<p class="hint">' + why + L('术前术后要保的是同一批目标（' + p.targetsAfter + ' 个），每个下游改接后要等的东西，原本就是经' + (p.kind === 'unhub' ? '中间转发节点' : '这个集中节点') + '间接在等的——无论哪几个节点失效，受影响的只会更少，不会更多（所以最坏情况、平均表现都不会变差）；并且至少有一档是逐个情形数出来的、确实变好了。', 'Target set pinned (|T| = ' + p.targetsAfter + '); every rewired AND dependency was already an indirect dependency through the AND hub, no non-monotone overrides ⇒ fail_after(S) ⊆ fail_before(S) for every fault set S (so neither W(k) nor the true E[Y] can drop); strict gain witnessed at an exactly enumerated k.') + costTail + '</p>';
    }
    if (p.reliabilityLossless && p.proof === 'exact') {
      var ey = p.eyExact ? L('平均保住的比例也不是抽样估的，而是把所有情形按概率逐个算出来的精确值：' + pct(p.eyExact.before) + ' → ' + pct(p.eyExact.after) + '，按分数逐位精确比较（不留任何误差余量）' + (p.eyExact.cmp > 0 ? '确实升了' : '恰好相等') + '。', 'E[Y] is computed exactly by full enumeration in rational arithmetic (zero tolerance): ' + pct(p.eyExact.before) + ' → ' + pct(p.eyExact.after) + (p.eyExact.cmp > 0 ? ' (strictly higher).' : ' (exactly equal).')) : '';
      return '<p class="hint">' + why + L('这台手术套不了现成的定理（' + (p.kind === 'split' || p.kind === 'lazy_split' ? '它会新增节点' : p.kind === 'cycle' ? '它剪到了“两条通一条就行”的线，或图里有新条文取代旧条文' : '图里有「新条文取代旧条文」') + '），所以每一档都是把所有情形逐个数过的真值——逐档不变差' + (p.kind === 'cycle' ? '' : '、至少一档变好') + '。', 'No theorem applies here, so every k is backed by exhaustive enumeration (pointwise non-decreasing' + (p.kind === 'cycle' ? '' : ', strictly better somewhere') + '). ') + ey + costTail + cycConfirm + '</p>';
    }
    if (!p.strictLossless && p.kind !== 'cycle' && !p.cmp.worse && p.cmp.better) {
      return '<p class="hint">' + (!p.curveProven || !p.strict
        ? L('曲线看上去每一档都没变差，但图太大，有些档位只是估算（不是逐个情形数出来的），无法给出完整证明，所以这里不发“无损优化”标签。', 'The curve looks pointwise no worse, but some points are heuristic upper bounds rather than exact enumeration, so no lossless label is issued.')
        : p.eyExact && p.eyExact.cmp < 0
          ? L('最坏情况每一档都确实没变差，但平均保住的比例按分数精确算下来是降了的（' + pct(p.eyExact.before) + ' → ' + pct(p.eyExact.after) + (pct(p.eyExact.before) === pct(p.eyExact.after) ? '，差距小到这个精度显示不出来，约 ' + (p.eyExact.before - p.eyExact.after).toExponential(1) + '——再小也是真的损失' : '') + '），所以这是权衡方案，不是无损优化。', 'W(k) is provably no worse, but the exact E[Y] drops (' + pct(p.eyExact.before) + ' → ' + pct(p.eyExact.after) + (pct(p.eyExact.before) === pct(p.eyExact.after) ? ', a gap of about ' + (p.eyExact.before - p.eyExact.after).toExponential(1) + ' — tiny but real' : '') + '): a trade-off, not a free win.')
          : L('最坏情况每一档都确实没变差，但这张图太大，平均保住的比例只能抽样估计、算不出精确值——估计值不能当证明，所以这里不发“无损优化”标签。', 'W(k) is provably no worse, but the graph is too large to compute E[Y] exactly; a sampled estimate is not a proof, so no lossless label is issued.')) + '</p>';
    }
    return '';
  }
  // v1.3 兼容口径下命中旧规则、但严格口径不认或精确证伪时的说明
  function legacyNote(p) {
    var gap = p.reliabilityLossless ? L('可靠性方面有完整证明，但它需新增 ' + Math.max(0, p.dNodes) + ' 个节点 / ' + Math.max(0, p.dEdges) + ' 条依赖，只能算「可靠性不退步、以成本换取稳定」', 'reliability is fully certified, but it adds ' + Math.max(0, p.dNodes) + ' node(s) / ' + Math.max(0, p.dEdges) + ' edge(s): a paid-for hardening')
      : !p.costNoWorse ? L('它需新增 ' + Math.max(0, p.dNodes) + ' 个节点 / ' + Math.max(0, p.dEdges) + ' 条依赖，而且可靠性方面也无法给出完整证明', 'it adds structure and reliability is not fully proven')
      : p.certGap === 'expected' ? L(p.certStatus === 'refuted' ? '平均保住的比例按分数精确算下来确实降了' : '平均保住的比例算不出精确值（图太大），抽样估计不能当证明', p.certStatus === 'refuted' ? 'the exact rational E[Y] strictly drops' : 'the exact E[Y] exceeds the enumeration budget')
      : L('曲线有些档位只是估算，或没有哪个精确档位能作证「确实变好」，无法给出完整证明', 'some W(k) points are heuristic bounds or no exactly enumerated k witnesses the gain');
    if (p.eyExact && p.eyExact.cmp < 0) return '<p class="hint legacy">' + L('口径说明：旧版 v1.3 兼容规则曾因抽样容差命中本条，但精确分数核验已证伪（' + gap + '），因此界面不再发放绿色「无损优化」标签，按权衡方案标示。', 'Contract note: the legacy v1.3 tolerance rule matched this candidate, but exact rational verification refuted it (' + gap + '), so the green lossless badge is suppressed and it is marked as a trade-off.') + '</p>';
    return '<p class="hint legacy">' + L('口径说明：本条仅命中 v1.3 兼容规则（' + (p.kind === 'cycle' ? '环变小、曲线逐档不降，且通过了 v1.3 认证规则' : '术前术后两条曲线逐档不降、至少一档变好') + '），尚未获得 v1.4 严格证明（' + gap + '），故仅作「旧口径命中」区分展示、不发绿色“无损优化”。打开上方「严格证明口径」可只看已获证结论。', 'Contract note: this candidate matched the legacy v1.3 rule (' + (p.kind === 'cycle' ? 'smaller cyclic set, pointwise no-worse curve, v1.3 certificate' : 'pointwise no-worse curve, better somewhere') + ') but lacks a strict v1.4 proof (' + gap + '), so it is shown distinctly as a legacy rule hit rather than a proven green lossless badge. Turn on “Strict proof contract” above for proven results only.') + '</p>';
  }
  // v1.9：同一个循环的几种剪法并列给用户选，不默认推荐第一种（v1.9.1：每条剪法自带无损/权衡标签）
  function cycleAltsHtml(p, i) {
    if (p.kind !== 'cycle' || !p.altCuts || !p.altCuts.length) return '';
    var opts = [p].concat(p.altCuts).sort(function (a, b) { return (a.cutIdx || 0) - (b.cutIdx || 0); });
    var b1 = S.ev.curve.points[1] ? S.ev.curve.points[1].w : 1;
    var title = S.domain === 'logic'
      ? L('这个循环论证有 ' + opts.length + ' 种打破方式（并列可选，不默认推荐某一种；优先给对应理由另找独立证据）：', opts.length + ' ways to break this circular reasoning (listed equally, no default recommendation; prefer finding independent evidence):')
      : S.domain === 'workflow'
        ? L('这个返工循环有 ' + opts.length + ' 种剪法（并列可选，不默认推荐某一种；请先确认哪条依赖能去掉）：', opts.length + ' ways to cut this rework loop (listed equally, no default recommendation; confirm which dependency can be removed):')
        : L('这个循环共有 ' + opts.length + ' 种切法（并列可选）：', opts.length + ' ways to cut this cycle (choose any):');
    var rows = opts.map(function (opt, oi) {
      var cur = opt === p, a1 = opt.after && opt.after.curve.points[1] ? opt.after.curve.points[1].w : 1;
      var desc = opt.cuts.map(function (ct) {
        if (S.domain === 'logic') return L('给 ', 'ground ') + nm(ct.to) + L(' 另找独立证据（不再依赖 ', ' independently (no longer relies on ') + nm(ct.from) + L('）', ')');
        if (S.domain === 'workflow') return nm(ct.to) + L(' 不再等待 ', ' no longer waits on ') + nm(ct.from);
        return nm(ct.to) + L(' 不再依赖 ', ' ⇍ ') + nm(ct.from);
      }).join(L('；', '; '));
      var altJ = cur ? -1 : p.altCuts.indexOf(opt);
      var lbl = S.domain === 'logic' ? L('方式 ' + (oi + 1), 'Option ' + (oi + 1)) : L('剪法 ' + (oi + 1), 'Cut ' + (oi + 1));
      var tag = opt.strictLossless
        ? '<span class="badge green">' + (S.domain === 'code' ? L('无损优化', 'Lossless') : L('结构上无损', 'Structurally lossless')) + '</span>'
        : opt.certStatus === 'open'
          ? '<span class="badge soft">' + L('尚未获证', 'Unresolved') + '</span>'
          : '<span class="badge amber">' + L('权衡方案', 'Trade-off') + '</span>';
      var act = cur
        ? '<span class="tag-cur">' + L('当前查看', 'Viewing') + '</span>'
        : '<button class="btn sm" type="button" data-cycle-cut="' + i + ':' + altJ + '">' + L('切换看这种', 'View this cut') + '</button>';
      return '<div class="cycle-alt' + (cur ? ' on' : '') + '"><div class="cycle-alt-main"><em>' + lbl + '</em>' + tag + desc + '</div><div class="cycle-alt-meta"><span class="dim">' + L('单点底线 ', 'W(1) ') + pct(b1) + ' → <b>' + pct(a1) + '</b> · ' + L('环节点 ', 'cyclic ') + opt.cycNodesBefore + ' → <b>' + opt.cycNodesAfter + '</b></span>' + act + '</div></div>';
    }).join('');
    return '<div class="cycle-alts"><p class="cycle-alts-h">' + title + '</p>' + rows + '</div>';
  }
  // 「影响范围相同的一组」如实分三类：已证明等效的同类节点 / 效果不同须单列的成员 / 没核对到的成员
  function familyHtml(p, i) {
    if (!p.siblings || !p.siblings.length) return '';
    var chips = function (ids) { return ids.slice(0, 3).map(function (id) { return '<button class="chip" data-locate="' + esc(id) + '">' + esc(labelOf2(id)) + '</button>'; }).join('') + (ids.length > 3 ? L(' 等', ' …') : '') + L(' 共 ' + ids.length + ' 个', ' (' + ids.length + ' total)'); };
    var view = E.surgeryView(S.surg), nTop = S.surg.list.length, tw = p.twins || [], vs = p.variants || [], un = p.unverified || [], h = '', b1 = S.ev.curve.points[1] ? S.ev.curve.points[1].w : 1;
    if (tw.length) h += '<p class="sibs">' + L('完全对称的同类节点：', 'Symmetric siblings: ') + chips(tw) + '<span class="dim">' + L('（已逐块核对：把名字对调后，给它们做同样手术得到的是同一张术后图，所以最坏情况保留曲线、最大单点影响必然相同，平均保住只可能差一点随机抽样带来的微小差别。逐个去补不如看看它们共同的下游）', ' (verified node by node: after swapping names the post-surgery graphs are identical, so W(k) and max blast radius are provably equal, with E[Y] differing at most by sampling noise — consider fixing their common consumer instead)') + '</span></p>';
    if (vs.length) h += '<p class="sibs warn">' + L('失效时同样影响这批目标、但<b>手术效果不一样</b>的（各自重算过，不算同类）：', 'Same blast set but a <b>different surgery outcome</b> (each re-evaluated separately): ') + vs.map(function (v, j) {
      var a1 = v.after.curve.points[1] ? v.after.curve.points[1].w : 1;
      return '<span class="variant"><button class="chip" data-locate="' + esc(v.node) + '">' + esc(labelOf2(v.node)) + '</button>' + (v.twins && v.twins.length ? L(' 及它的 ' + v.twins.length + ' 个对称的同类节点', ' +' + v.twins.length + ' twin(s)') : '') + L(' 单点失效后最低保留率 ', ' W(1) ') + pct(b1) + ' → <b>' + pct(a1) + '</b>' + L('，最大单点影响 ', ', max blast ') + pct(S.ev.maxBlast) + ' → <b>' + pct(v.after.maxBlast) + '</b> ' + (i < nTop ? '<button class="btn sm" data-variant="' + i + ':' + j + '">' + L('改看这一台', 'Show this one') + '</button>' : view.indexOf(v) >= 0 ? '<button class="btn sm" data-variant="' + i + ':' + j + '">' + L('去看这一台', 'Go to it') + '</button>' : '<span class="dim">' + L('（未获证，不列入榜外获证方案）', '(not certified — not listed here)') + '</span>') + '</span>';
    }).join('') + '</p>';
    if (un.length) h += '<p class="sibs">' + L('还有影响范围相同的：', 'Also same blast set: ') + chips(un) + '<span class="dim">' + L('（超出了逐个核对的数量上限，没有计算——只能说它们失效时影响的目标相同，不代表给它们做手术效果一样）', ' (not individually checked — same blast set only; no claim that surgery on them is equivalent)') + '</span></p>';
    return h;
  }
  // 把同一家里效果不同的那台换到手术单上（原来那台退为它的备选，可随时换回）。
  // 名单的改写全部交给引擎 E.swapVariant()：它在换代表的同时按唯一规则重推榜外名单，同一台手术不会同时出现在榜上和榜外，
  // 被换下的获证方案也不会消失。这里只负责刷新界面；数学结论基于 sg.evaluated（全部已重算候选的平铺名单），与展示分组无关，不重算。
  function swapVariant(i, j) {
    if (surgBusy()) return;
    exitPreview();
    var r = E.swapVariant(S.surg, i, j);
    if (!r) return;
    renderPanels();
    var card = document.querySelector('[data-surg="' + r.index + '"]');
    if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); card.classList.add('ping'); }
    toast(r.swapped ? L('已换成给「' + labelOf2(r.cand.node) + '」做手术的方案，数字是它自己重算的', 'Switched to the surgery on ' + labelOf2(r.cand.node)) : L('「' + labelOf2(r.cand.node) + '」这一台已单列在手术单上，已为你定位', 'That surgery is already listed — scrolled to it'));
  }
  function swapCycleCut(i, j) {
    if (surgBusy()) return;
    var wasPv = S.preview && S.preview.i === i;
    if (!wasPv) exitPreview();
    var r = E.swapCycleCut(S.surg, i, j);
    if (!r) return;
    if (wasPv) { togglePreview(i, true); }
    else { renderPanels(); }
    var card = document.querySelector('[data-surg="' + r.index + '"]');
    if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); card.classList.add('ping'); }
    var ct = r.cand.cuts && r.cand.cuts[0];
    toast(ct ? L('已切换查看：' + labelOf2(ct.to) + ' 不再依赖 ' + labelOf2(ct.from), 'Switched cut: ' + labelOf2(ct.to) + ' ⇍ ' + labelOf2(ct.from)) : L('已切换解环方式', 'Switched cycle cut'));
  }
  function renderSurgery() {
    var box = $('tab-surgery');
    var h = '<div class="domain-bar"><div class="seg" id="domainSeg" role="group" aria-label="' + L('场景', 'Domain') + '">' +
      '<button data-domain="code" aria-pressed="' + (S.domain === 'code') + '"' + (S.domain === 'code' ? ' class="on"' : '') + '>' + L('代码工程', 'Code Project') + '</button>' +
      '<button data-domain="logic" aria-pressed="' + (S.domain === 'logic') + '"' + (S.domain === 'logic' ? ' class="on"' : '') + '>' + L('证明·法律·设定', 'Proof · Law · Lore') + '</button>' +
      '<button data-domain="workflow" aria-pressed="' + (S.domain === 'workflow') + '"' + (S.domain === 'workflow' ? ' class="on"' : '') + '>' + L('协作·工作流', 'Collaboration · Workflow') + '</button></div>' +
      '<p class="hint">' + (S.domain === 'workflow' ? L('针对协作流程中的三类常见问题：反复退回的返工循环、所有事情都经同一人转发的中间节点、没有备用人选的关键岗位。每台手术都在流程副本上实际执行一遍再重算。', 'Workflow surgeries: break rework loops, remove relay hubs, add a stand-in for single points — each applied to a copy and fully re-evaluated.') : S.domain === 'code' ? L('只开真实工程里做得出来的手术：解除循环依赖、符号搬家（把被少量借用的符号单独拆出）、拆分过度集中节点、入口改为按需加载。不会建议「把业务文件抄一份当备用」。', 'Only surgeries you can actually do in a codebase: break cycles, extract misplaced symbols, unbarrel, lazy-load entries. No “duplicate the file as a backup”.') : L('允许另接备用路、按组拆分：适合证明、法条、电路、制度、世界观这类可以另起一路的体系。', 'Allows independent OR bypasses and group splits: for proofs, statutes, circuits, rules and world-building.')) + '</p></div>';
    h += S.domain === 'workflow'
      ? '<p class="hint contract">' + L('协作·工作流固定使用严格证明口径：“无损优化”标签必须有定理或逐情形枚举的证明，并且不新增任何节点 / 依赖。', 'Workflow always uses the strict proof contract: a lossless label needs a theorem or exhaustive enumeration, and no added nodes / edges.') + '</p>'
      : '<div class="contract"><label class="switch"><input type="checkbox" id="strictToggle"' + (S.strict ? ' checked' : '') + '><i></i><span>' + L('严格证明口径', 'Strict proof contract') + '</span></label><p class="hint">' + (S.strict ? L('默认按严格数学标准核验，每条结论都带证明或明确边界：“无损优化”必须有定理或逐情形枚举的证明，且不新增节点 / 依赖；拆分入口的方案另按保权口径单独核验。关闭可对比旧版 v1.3 宽松口径。', 'On by default: every verdict carries a proof or an explicit boundary. A lossless label needs a theorem or exhaustive enumeration and no added structure; entry splits are additionally checked under the weight-preserving view. Turn off to compare with the legacy v1.3 contract.') : L('已关闭：当前按旧版 v1.3 宽松口径展示（判定与旧版逐字一致），仅供对比；其中未获严格证明的结论会如实注明。重新打开即回到默认的严格证明口径。', 'Off: showing the legacy v1.3 contract (verbatim rules) for comparison only; verdicts without a strict proof are disclosed as such. Turn back on for the default strict contract.')) + '</p></div>';
    if (!S.surg) { box.innerHTML = h + '<div class="loading"><i></i>' + L('正在图副本上逐个试做手术并重算…', 'Evaluating counterfactual surgeries…') + '</div>'; return; }
    var sg = S.surg, base = S.ev, c = S.c;
    h += '<p class="hint">' + L('每台手术都在图的副本上实际执行一遍，再重跑同一套体检；下面的数字全部来自重算。排序依据当前偏好：', 'Every surgery is applied to a copy and fully re-evaluated. Ranked by: ') + '<b>' + L(MODES[S.mode].p, MODES[S.mode].a) + '</b>' + L('（可在「偏好分析」里切换）。', ' (switch under Inverse Preference Inference P(G)).') + '</p>';
    if (!sg.list.length) h += '<div class="okbox">✓ ' + (S.domain === 'workflow' ? L('没找到值得做的流程手术：没有返工循环、' + (sg.unhubScan && sg.unhubScan.skipped ? '已重算的中转环节里' : '') + '没有可取消的中间转发节点，也没有哪个岗位能单独导致目标失效。', 'No worthwhile workflow surgery found: no rework loop, no relay hub, no single point of failure.') : S.domain === 'code' ? L('没找到值得做的工程手术：没有循环依赖、没有可拆的过度集中节点，也没有可拆分的捆绑式入口。想看「另接备用路」这类方案，可切到上面的「证明·法律·设定」。', 'No worthwhile code surgery found. Switch domain above to see bypass-style options.') : L('没找到值得做的手术：没有循环依赖、没有伪冗余，也没有哪个节点能单独导致目标失效。', 'No worthwhile surgery found.')) + '</div>';
    var nTop = sg.list.length, nOff = (sg.offList || []).length, view = E.surgeryView(sg), nCe = view.length - nTop - nOff, ceAll = sg.cycleExtracts || [], ceComb = sg.cycleExtractsCombined, lastCeIdx = -1, foldedCyc = [], cardNo = 0;
    for (var ck = view.length - 1; ck >= 0; ck--) if (ceAll.indexOf(view[ck]) >= 0) { lastCeIdx = ck; break; }
    if (S.domain !== 'code') sg.list.forEach(function (q) { if (q.kind === 'cycle' && q.altCuts && q.altCuts.length) foldedCyc = foldedCyc.concat(q.altCuts); });
    E.surgeryView(sg).forEach(function (p, i) {
      if (i === nTop && nOff > 0) h += '<h3 id="offListHead" class="offhead">' + L('榜外获证方案（' + nOff + ' 台）', 'Certified, Outside the Top 3 (' + nOff + ')') + '</h3><p class="hint">' + L('上面的前三名按当前偏好下的综合收益排序。下面 ' + nOff + ' 台没挤进前三，但同样拿到了“无损优化”认证——诊断里说「有证明，见手术单」指的也包括它们。每一台都是在图副本上实际执行并重算的，可以照常预览和采纳。', 'The top three are ranked by benefit under the current preference. The ' + nOff + ' surger(ies) below did not make the top three but hold the same lossless certificate; each was applied to a copy and fully re-evaluated, and can be previewed and adopted as usual.') + '</p>';
      if (i === nTop + nOff && nCe > 0) h += '<h3 id="cycleExtHead" class="offhead">' + L('还有这些搬家能让循环变小（' + nCe + ' 条）', 'More Symbol Extractions That Shrink Cycles (' + nCe + ')') + '</h3><p class="hint">' + L('上面的前三名按当前偏好下的综合收益排序。下面 ' + nCe + ' 条符号搬家没挤进前三，但各自都能把循环变小（不占前 3 名额，需新增 1 个文件）；每一条都是在图副本上实际执行并重算的，可以直接预览和采纳。', 'The top three are ranked by benefit under the current preference. These ' + nCe + ' extra symbol extraction(s) each shrink a cycle without taking Top 3 slots (each adds 1 file and is re-evaluated on a graph copy); preview and adopt them as usual.') + '</p>';
      if (i < nTop && S.domain !== 'code' && p.kind === 'cycle' && foldedCyc.indexOf(p) >= 0) return;
      cardNo++;
      var on = S.preview && S.preview.i === i, a = p.after, kk = Math.min(S.k, base.curve.points.length - 1, a.curve.points.length - 1);
      var f = function (x) { return pct(x); }, n0 = function (x) { return String(x); };
      h += '<article class="surg' + (on ? ' on' : '') + (i >= nTop ? ' off' : '') + '" data-surg="' + i + '"><header><span class="no">' + cardNo + '</span><div><h4>' + esc(surgeryTitle(p)) + '</h4>' +
        (p.meanOnly && !p.rootFix ? '<span class="badge soft" title="' + L('没有解除循环依赖、最大单点影响范围没有缩小，最坏情况保留曲线也没有哪一档变好', 'No cycle broken, max 1-fault blast radius unchanged, W(k) not raised at any k') + '">' + L('仅改善平均表现，最坏情况不变', 'E[Y] only · W(k) unchanged') + '</span>' : '') +
        (p.strictLossless ? '<span class="badge green">' + (p.kind === 'cycle' && S.domain !== 'code' ? L('结构上无损，请先确认这条依赖能去掉', 'Structurally Lossless — Confirm Dependency Can Be Removed') : L('无损优化', 'Strictly Dominated (Lossless Improvement)')) + '</span>' : weightedBadge(p) ? weightedBadge(p) : p.kind === 'extract' ? '<span class="badge amber">' + L('权衡方案（需新增文件）', 'Trade-off (adds 1 file)') + '</span>' : (p.eyExact && p.eyExact.cmp < 0) ? '<span class="badge amber">' + L('权衡方案', 'Trade-off (Non-Dominated)') + '</span>' : (p.contract === 'strict' && p.certStatus === 'open') ? '<span class="badge soft" title="' + L('既没有证明它无损，也没有证实它会让指标变差', 'Neither proven lossless nor refuted') + '">' + L('尚未获证（待核验）', 'Unresolved (Not Yet Proven)') + '</span>' : p.lossless ? '<span class="badge soft" title="' + L('仅按 v1.3 兼容规则命中，未获得 v1.4 严格数学证明', 'Matched legacy v1.3 rule only; not strictly proven under v1.4') + '">' + L('旧口径命中（未获严格证明）', 'Legacy v1.3 Hit (Unproven)') + '</span>' : p.reliabilityLossless ? '<span class="badge amber" title="' + L('最坏情况保留曲线、平均保住比例都有证明不变差，但要新增节点 / 依赖——是以成本换取稳定，不是严格支配', 'W(k) and E[Y] are certified non-decreasing, but the surgery adds nodes / edges: not a strict dominance') + '">' + L('可靠性不退步 · 需新增 ' + Math.max(0, p.dNodes) + ' 个节点 / ' + Math.max(0, p.dEdges) + ' 条依赖', 'Reliability-lossless · cost +' + Math.max(0, p.dNodes) + ' nodes / +' + Math.max(0, p.dEdges) + ' edges') + '</span>' : (p.cmp.worse || (p.kind === 'cycle' && p.dExpected < -1e-9)) ? '<span class="badge amber">' + L('权衡方案', 'Trade-off (Non-Dominated)') + '</span>' : p.dNodes > 0 ? '<span class="badge amber">' + L('需新增 ' + p.dNodes + ' 个节点', 'Cost +' + p.dNodes + ' nodes') + '</span>' : '') +
        '</div></header><p class="desc">' + surgeryDesc(p) + '</p>' +
        cycleAltsHtml(p, i) +
        explainHtml(X.explainSurgery(c, base, p, { domain: S.domain, lang: S.lang, sourceFormat: S.sourceFormat }), i < nTop) +
        proofHint(p) +
        familyHtml(p, i) +
        '<table class="cmp">' +
        '<tr><td>' + L(MODES[S.mode].p + '得分', 'Score (' + MODES[S.mode].a + ')') + '</td><td>' + delta(E.scoreOf(base, S.mode, S.k), E.scoreOf(a, S.mode, S.k), false, S.mode === 'floor' ? function (x) { return (x * 100).toFixed(1); } : f) + '</td></tr>' +
        '<tr><td>' + L(wkName(kk), 'W(' + kk + ') Worst-Case Survival') + '</td><td>' + delta(base.curve.points[kk].w, a.curve.points[kk].w, false, f) + '</td></tr>' +
        '<tr><td>' + L('最大单点影响范围', 'Max 1-Fault Blast Radius') + '</td><td>' + delta(base.maxBlast, a.maxBlast, true, f) + '</td></tr>' +
        '<tr><td>' + L('循环依赖处数 · 循环中的节点', 'Non-Trivial SCCs · cyclic nodes') + '</td><td>' + delta(base.metrics.sccCount, a.metrics.sccCount, true, n0) + ' <span class="was">·</span> ' + delta(base.metrics.cycNodes, a.metrics.cycNodes, true, n0) + '</td></tr>' +
        '<tr><td>' + L('要保住的目标数', 'Target set |T|') + '</td><td><span class="was">' + c.T + '</span><span class="arrow">→</span><b>' + a.c.T + '</b>' + (a.c.T === c.T ? ' <span class="dim">' + L('（同一批）', '(pinned)') + '</span>' : '') + '</td></tr>' +
        '<tr><td>' + L('节点 / 依赖', 'Nodes / Edges') + '</td><td><span class="was">' + c.N + ' / ' + c.E + '</span><span class="arrow">→</span><b>' + a.c.N + ' / ' + a.c.E + '</b></td></tr>' +
        '</table>' +
        '<label class="switch"><input type="checkbox" data-preview="' + i + '"' + (on ? ' checked' : '') + '><i></i><span>' + L('预览手术效果', 'Preview surgery') + '</span></label>';
      if (on) {
        h += '<div class="pv"><div class="lgd"><span><i class="l-before"></i>' + L('术前', 'Before') + '</span><span><i class="l-after"></i>' + L('术后', 'After') + '</span>' + (a.curve.anyApprox || base.curve.anyApprox ? '<span class="dim">' + L('空心 = 近似值', 'hollow = upper bound') + '</span>' : '') + '</div>' +
          chart([ser(L('术前', 'Before'), base.curve, 'before'), ser(L('术后', 'After'), a.curve, 'cur')], { sel: kk, h: 150, label: '术前术后 W(k) 对比' }) +
          curveTable([ser(L('术前', 'Before'), base.curve), ser(L('术后', 'After'), a.curve)]) +
          '<p class="hint">' + L('画布已换成术后的图，并打了聚光灯：红色虚线 + ✂ 红圆徽章 = 剪掉的边，绿色虚线 = 新增的边；和这台手术无关的地方先压暗。你之前模拟失效的节点保持不变，可以直接对比同一处失效的影响范围。', 'Canvas shows the post-op graph in spotlight mode: red dashed + ✂ badge = cut edges, green dashed = added edges; everything unrelated is dimmed. Your removed nodes are kept for a like-for-like comparison.') + '</p>' +
          '<button class="btn primary sm" data-adopt="' + i + '">' + L('采纳这台手术，作为新的当前图', 'Adopt as current graph') + '</button></div>';
      }
      h += '</article>';
      if (i === lastCeIdx && ceComb && ceComb.count >= 2) {
        h += '<div class="ce-total">' + L('全部 ' + ceComb.count + ' 条能缩环的搬家一起做（按图副本合并重算）：循环中的文件 ', 'All ' + ceComb.count + ' cycle-shrinking extractions combined (recomputed on one merged graph copy): cyclic files ') + '<b>' + ceComb.cycNodesBefore + ' → ' + ceComb.cycNodesAfter + '</b>' + (ceComb.cyclesAfter !== ceComb.cyclesBefore ? L('，循环依赖 ', ', cycles ') + '<b>' + ceComb.cyclesBefore + ' → ' + ceComb.cyclesAfter + '</b>' + L(' 处', '') : '') + '</div>';
      }
    });
    var ms = [];
    if (sg.missing.cycle) ms.push(S.domain === 'workflow' ? L('没有互相等待的返工循环', 'No rework loop (non-trivial SCC)') : L('没有循环依赖，无需解除', 'No non-trivial SCC'));
    if (sg.missing.redundancy) ms.push(L('没有发现伪冗余', 'No shared-dominator pseudo-redundancy'));
    if (sg.missing.decouple) ms.push(L('没有需要特别处理的高风险单点', 'No high-risk single point'));
    if (sg.unhubScan && sg.unhubScan.skipped) h += '<p class="hint">' + L('这张流程图里有 ' + sg.unhubScan.relays + ' 个中转环节，已按「有登记 / 名字写明是传话的优先」重算了前 ' + sg.unhubScan.evaluated + ' 个，还有 ' + sg.unhubScan.skipped + ' 个没轮到——没算过的不下结论，不代表它们不是中间转发节点。' + (sg.unhubScan.inapplicable ? '（另有 ' + sg.unhubScan.inapplicable + ' 个环节的下游都只把它当备用通道之一，没有可改接的线，不计入上面的数字。）' : ''), sg.unhubScan.relays + ' relay candidates; the ' + sg.unhubScan.evaluated + ' with the strongest evidence were re-evaluated, ' + sg.unhubScan.skipped + ' were not reached (no claim is made about them).') + '</p>';
    if (ms.length && sg.list.length) h += '<div class="okbox">' + ms.map(function (x) { return '✓ ' + x; }).join('<br>') + '</div>';
    if (sg.falseRedundancy.length) h += '<h3>' + L('伪冗余清单', 'Shared-Dominator Pseudo-Redundancy Report') + '</h3><ul class="fr">' + sg.falseRedundancy.map(function (f) { return '<li><button class="chip" data-locate="' + esc(f.or) + '">' + esc(labelOf2(f.or)) + '</button> ' + L('的 ', ': ') + f.branches.length + L(' 路都要经过 ', ' branches all pass ') + f.allDominators.map(function (d) { return '<button class="chip bad" data-locate="' + esc(d) + '">' + esc(labelOf2(d)) + '</button>'; }).join(' ') + '</li>'; }).join('') + '</ul>';
    box.innerHTML = h;
  }
  function surgCardNo(idx) {
    if (!S.surg) return idx + 1;
    var sg = S.surg, nTop = sg.list.length, folded = [], no = 0;
    if (S.domain !== 'code') sg.list.forEach(function (q) { if (q.kind === 'cycle' && q.altCuts && q.altCuts.length) folded = folded.concat(q.altCuts); });
    var view = E.surgeryView(sg);
    for (var k = 0; k <= idx && k < view.length; k++) {
      var q = view[k];
      if (k < nTop && S.domain !== 'code' && q.kind === 'cycle' && folded.indexOf(q) >= 0) continue;
      no++;
    }
    return no || (idx + 1);
  }
  function togglePreview(i, on) {
    if (surgBusy()) { renderPanels(); return; }
    if (!surgAt(i)) return;
    if (!on) { exitPreview(); return; }
    var p = surgAt(i);
    S.preview = { i: i, p: p, c: p.after.c };
    var ids = p.after.c.idx; S.pulled = S.pulled.filter(function (id) { return ids[id] != null; }); S.hot = [];
    renderGraph('fit'); applySim(false); hideInspector();
    $('previewBanner').hidden = false;
    $('previewBanner').innerHTML = '<span>🩺 ' + L('正在预览手术 ', 'Previewing surgery ') + surgCardNo(i) + '：' + esc(surgeryTitle(p)) + '</span><button class="btn xs" id="exitPv">' + L('退出预览', 'Exit') + '</button>';
    (p.created || []).forEach(function (id) { var g = nodeEl[id]; if (g) g.classList.add('flash'); });
    SFX.chime(); renderPanels();
  }
  function exitPreview() {
    if (!S.preview) return;
    S.preview = null; $('previewBanner').hidden = true;
    var ids = S.c.idx; S.pulled = S.pulled.filter(function (id) { return ids[id] != null; });
    renderGraph('fit'); applySim(false); renderPanels();
  }
  $('previewBanner').addEventListener('click', function (e) { if (e.target.id === 'exitPv') { exitPreview(); SFX.tick(); } });

  function renderPref() {
    var box = $('tab-pref'), ev = S.ev, m = ev.metrics;
    var h = '<div class="row between pref-head"><h3>' + L('你更在乎什么？', 'Risk Preference Functional') + '</h3><button class="btn sm quiz-btn" id="quizBtn" type="button" aria-haspopup="dialog" title="' + L('不确定选哪种？回答 3–5 道二选一的小题，自动推荐排序偏好', 'Not sure? Answer 3–5 either-or questions for a recommendation') + '">🧭 ' + L('帮我选偏好（3–5 题）', 'Help me choose (3–5 questions)') + '</button></div><div class="modes">';
    Object.keys(MODES).forEach(function (k, i) {
      var md = MODES[k];
      h += '<button class="mode' + (S.mode === k ? ' on' : '') + '" data-mode="' + k + '"><span class="mno">' + '①②③'[i] + '</span><div><b>' + L(md.p, md.a) + '</b><span>' + L(md.dp, md.da) + '</span></div><em>' + scoreText(ev, k) + '</em></button>';
      if (k === 'linear') h += corrSwitch();
    });
    h += '</div><p class="hint">' +
      (S.mode === 'linear' ? L('怎么算：每个节点各自随机失效（一般 10%，标了高危的 25%，标了低危的 3%），用固定种子抽样模拟 1500 轮，看平均能保住多少目标（这是估算值，不是精确值）。', 'E[Y] under independent faults (p = 10% default, 25% risk:high, 3% risk:low), 1500 seeded samples; common random numbers across surgeries.') +
        (S.corr ? L('已打开相关冲击：在此之外，每个至少有 2 个节点的分组每轮还有 12% 的可能整组一起失效；没分组的节点照旧只会单独失效。', ' Correlated mode adds a common-cause shock: each group with ≥ 2 attackable nodes fails as a whole with p = 12% per sample (fixed seed); ungrouped nodes keep independent faults only.') : '') :
        S.mode === 'floor' ? L('怎么算：拿「每失效一个节点最多只丢一个目标」当及格线，一档一档地比，看最吃紧的那一档差多少（现在最吃紧的是至多 ' + ev.margin.at + ' 个节点失效的那一档）。这种算法能挑中「哪头都不极端」的折中方案。', 'V_T(W) = min_k [W(k) − max(0, 1 − k/T)], binding at k = ' + ev.margin.at + '. A concave (min-of-linear) functional: it selects unsupported Pareto points that no linear scalarization can reach (Research Notes XVI–XX).') :
          L('怎么算：直接看体检页滑块那一档——至多 ' + S.k + ' 个最关键的节点失效时，最少还剩多少。', 'Adversarial worst case W(k) at the selected budget k = ' + S.k + '.')) + '</p>';
    if (!S.diag) { box.innerHTML = h + '<div class="loading"><i></i>' + L('正在诊断…', 'Diagnosing…') + '</div>' + boundary(); return; }
    var d = S.diag, sg = S.surg;
    if (d.contract === 'v1.3') {
      // v1.3 兼容口径（code / logic 默认）：dominated / reasons 与 v1.3 逐字相同；严格口径的结论在下方如实并列
      // 审查修复：兼容命中 ≠ 严格获证。d.dominated / r.lossless 是旧口径字段（引擎契约保持不变），这里逐条对照严格口径（X.legacyView）：
      // 只有严格证明成立（lv.proven）才用「无损优化」标题与绿色结论；其余一律标为「旧口径命中（未获严格证明）」或「已被严格核验否定」，与手术卡、报告一致。
      var lv = X.legacyView(d, sg), lvOf = function (r) { return lv.items[d.reasons.indexOf(r)] || { state: 'legacy', proven: 0, refuted: 0, unproven: 0, exactRefuted: 0 }; };
      if (d.dominated) {
        h += '<div class="verdict ' + (lv.proven ? 'dom' : 'par legacyhit') + '"><h4>' + (lv.proven ? L('无损优化（含已获严格证明的项目）', 'Strictly Dominated (Strictly Proven Items Included)') : L('旧口径命中（未获严格证明）', 'Legacy v1.3 Hit (Not Strictly Proven)')) + '</h4><p>' +
          (lv.proven ? L('按 v1.3 兼容口径，下面这些被列为旧口径无损项。每一条都单独注明了它在严格证明口径下的状态——只有写明「已获严格证明」的才是有证明的无损优化：', 'Under the v1.3-compatible contract the items below are listed as dominated. Each carries its status under the strict contract; only those marked strictly proven are proven lossless:')
            : L('按 v1.3 兼容口径，下面这些被列为旧口径无损项；但其中<b>没有一条获得严格证明</b>，所以这里不宣称「无损优化」，手术单里对应的方案也不发绿色标签：', 'Under the v1.3-compatible contract the items below are listed as dominated, but <b>none of them is strictly proven</b>, so no lossless claim is made here and no green badge is issued in the surgery list:')) + '</p><ul>' +
          d.reasons.map(function (r) {
            var it = lvOf(r);
            if (r.type === 'cycle') return '<li>' + cycleReason(r, it.state) + '</li>';
            if (r.type === 'redundancy') return '<li>' + L('有 ' + r.n + ' 处伪冗余：几条备用分支共用同一前提，该前提一旦失效，几条分支同时中断。v1.3 口径把它计入本栏；注意这<b>不代表其中哪一路是多余的</b>，修法（给一路换独立来源）要多加一个节点，手术单里按实际重算计价——它不属于无损优化。', r.n + ' shared-dominator pseudo-redundanc(ies): the OR branches share a single point. Counted here under the v1.3 contract; this does <b>not</b> make any branch removable, and the fix costs an extra node (priced in the surgery list) — not a lossless improvement.') + '</li>';
            return '<li>' + L('有个大入口 / 过度集中节点把互不相干的几组东西绑在了一起：按 v1.3 兼容规则（术前术后两条曲线逐档比较），拆开之后最坏情况保留曲线每一档都不变差、至少一档变好。', 'An entry / hub couples unrelated groups: by the v1.3 rule (curve comparison) splitting it raises W(k) pointwise.') + couplingStatus(it) + '</li>';
          }).join('') + '</ul><button class="btn sm" data-goto="surgery">' + L('去看手术单 →', 'Open surgery list →') + '</button>' + contractNote(d) + '</div>';
      } else {
        h += '<div class="verdict par"><h4>' + L('未发现无损优化（仅限已评估的候选）', 'No lossless dominance found within the evaluated surgery catalog (v1.3 contract)') + '</h4><p>' + L('在本次实际评估的候选手术范围内未发现客观无损改进（v1.3 兼容口径）：算过的候选里没有可无损解除的循环依赖、没有伪冗余、没有可无损拆分的捆绑式入口。这些候选要么需要新增结构，要么有某项指标退步或尚无证明，是否值得取决于你的偏好；这不代表提高稳定性一定要付出代价——候选之外的改法没有评估过。' + scopeNote(d.strictView), 'No lossless dominance found within the evaluated surgery catalog (v1.3-compatible contract). Each evaluated candidate either adds structure, worsens some metric, or lacks a proof — a value choice; this does not show that resilience must cost something, since rewrites outside the catalog were not examined.' + scopeNote(d.strictView)) + '</p>' + d.reasons.filter(function (r) { return r.type === 'cycle'; }).map(function (r) { return '<p>' + cycleReason(r, lvOf(r).state) + '</p>'; }).join('') + contractNote(d) + '</div>';
      }
    } else if (d.dominated) {
      h += '<div class="verdict dom"><h4>' + L('无损优化', 'Strictly Dominated (Lossless Improvement)') + '</h4><p>' + L('下面这些问题可以无损解决：处理之后，最坏情况保留曲线每一档都不变差、平均保住的比例不降，而且不用新增任何节点或依赖（这三样都有证明，见手术单）。认证只覆盖这三项指标：', 'The current structure is dominated on the certified axes: each item below can be removed with W(k) pointwise non-decreasing, E[Y] non-decreasing, and no added nodes or edges (exact counts). The certificate covers these three metrics only.') + '</p><ul>' +
        d.reasons.filter(function (r) { return r.type !== 'redundancy'; }).map(function (r) {
          if (r.type === 'costed') return '';
          if (r.type === 'cycle') return '<li>' + cycleReason(r) + '</li>';
          if (S.domain === 'workflow') return '<li>' + L('有个中间转发节点把互不相干的几件事绑在了同一个人 / 同一个环节上：取消中转之后，最坏情况保留曲线每一档都不变差、至少一档变好（有证明，见手术单）。', 'A relay hub couples unrelated hand-offs: removing it is certified lossless (W(k) non-decreasing everywhere, strictly better at an exactly enumerated k).') + '</li>';
          return '<li>' + L('有个过度集中节点把互不相干的几组东西绑在了一起：改成各取所需之后，最坏情况保留曲线每一档都不变差、至少一档变好，且不新增节点或依赖。', 'A hub couples unrelated groups: rewiring raises W(k) pointwise (non-decreasing everywhere, strictly somewhere) without adding nodes or edges.') + '</li>';
        }).join('') + '</ul>' + offListNote(d) + costedNote(d) + unresolvedNote(d) + inadmNote(d) + redundancyNote(d) + '<button class="btn sm" data-goto="surgery">' + L('去看手术单 →', 'Open surgery list →') + '</button>' + strictBack() + '</div>';
    } else if (d.bounded) {
      // 搜索受限（有中转环节没轮到重算 / W(k) 有档位只是近似）：没找到 ≠ 不存在，不宣称已证帕累托最优
      var why = [];
      if (d.bounds.unhubSkipped > 0) why.push(L('有 ' + d.bounds.unhubSkipped + ' 个中转环节超出重算数量上限、没有计算', d.bounds.unhubSkipped + ' of ' + d.bounds.unhubRelays + ' relay candidates were not re-evaluated'));
      if (d.unresolved) why.push(L('有 ' + d.unresolved + ' 台候选手术的认证悬而未决（' + gapText(d.bounds.unresolvedGaps) + '）——没证明它无损，也没证明它有损', d.unresolved + ' candidate(s) have an unresolved certificate (' + gapText(d.bounds.unresolvedGaps) + '): neither proven lossless nor refuted'));
      if (d.inadmissibleOpen) why.push(inadmWhy(d));
      if (d.capped && d.bounds.capsHit.join() !== 'UNHUB_BUDGET') why.push(L('候选生成上限已触发（' + capText(d.bounds) + '），共有 ' + d.bounds.capDropped + ' 个候选没有生成或没有重算', 'candidate-generation caps were hit (' + capText(d.bounds) + '): ' + d.bounds.capDropped + ' candidate(s) were never generated or re-evaluated'));
      if (d.partial) why.push(L('图太大，最坏情况保留曲线有些档位只能估算（估算档位不发「无损」标签）', 'W(k) is a heuristic upper bound at some k (exact-enumeration budget exhausted; no lossless label is issued there)'));
      h += '<div class="verdict par bounded"><h4>' + L('未发现无损优化（搜索范围有限）', 'No lossless dominance found within the evaluated surgery catalog (Bounded Search)') + '</h4><p>' + L('在本次实际评估的候选手术范围内未发现客观无损改进（受限搜索边界）', 'No lossless dominance found within the evaluated surgery catalog (bounded search)') + L('：', ': ') + why.join(L('；', '; ')) + L('。这只说明「算过的 ' + d.bounds.candidates + ' 个候选里没有<b>已获证</b>的」，不代表这张图已经没有无损优化，更不是「已证明最优」。', '. This covers only the ' + d.bounds.candidates + ' evaluated candidates; it is not a proof of global optimality.') + '</p>' + d.reasons.filter(function (r) { return r.type === 'cycle'; }).map(function (r) { return '<p>' + cycleReason(r) + '</p>'; }).join('') + inadmNote(d) + costedNote(d) + redundancyNote(d) + strictBack() + '</div>';
    } else {
      h += '<div class="verdict par"><h4>' + L('未发现无损优化（仅限已评估的候选）', 'No lossless dominance found within the evaluated surgery catalog') + '</h4><p>' + L('在本次实际评估的候选手术范围内未发现客观无损改进：' + d.bounds.candidates + ' 台候选全部算完，' + (d.inadmissible ? '其中 ' + d.bounds.settled + ' 台适用的候选逐一从数学上结案' : '并逐一结案') + '，没有哪一台能在「最坏情况保留曲线、平均保住比例、节点数 / 依赖数」三项上同时不退步。这些候选要么需要新增结构，要么有某项指标退步或尚无证明，是否值得取决于你的偏好；这不代表提高稳定性一定要付出代价——候选之外的改法没有评估过。' + scopeNote(d), 'No lossless dominance found within the evaluated surgery catalog: ' + (d.inadmissible ? d.bounds.settled + ' admissible of ' : 'all ') + d.bounds.candidates + ' evaluated candidates are settled, and none of those is no-worse on W(k), E[Y] and node / edge count simultaneously. Each of them either adds structure or worsens some metric — a value choice; this does not show that resilience must cost something, since rewrites outside the catalog were not examined.' + scopeNote(d)) + '</p>' + d.reasons.filter(function (r) { return r.type === 'cycle'; }).map(function (r) { return '<p>' + cycleReason(r) + '</p>'; }).join('') + inadmNote(d) + costedNote(d) + redundancyNote(d) + strictBack() + '</div>';
    }
    // 偏好反推
    var w1 = d.w1, r = m.reuse, lines = [];
    if (w1 >= 0.75 && r < 1.6) lines.push(L('这是一个<b>分仓抗灾型</b>结构：单点失效后最低保留率 ' + pct(w1) + '，而复用倍数只有 ×' + fmtX(r) + '。设计者宁可每件事单独写一遍，也不让一处失效牵连全局。', '<b>Compartmentalized</b>: W(1) = ' + pct(w1) + ' at tree-unfolding compression ×' + fmtX(r) + '.'));
    else if (d.maxBlast >= 0.6 && r >= 1.6) lines.push(L('这是一个<b>极致复用型</b>结构：把共享部分全部抄开会膨胀到 ×' + fmtX(r) + '，换来的代价是单个节点最多能影响 ' + pct(d.maxBlast) + ' 的目标。设计者默认「地基不会失效」，更看重省工、优雅或戏剧张力。', '<b>Reuse-maximizing</b>: tree-unfolding compression ×' + fmtX(r) + ', at the cost of a ' + pct(d.maxBlast) + ' max 1-fault blast radius.'));
    else if (d.maxBlast >= 0.6) lines.push(L('这是一个<b>单点承重型</b>结构：复用并不高（×' + fmtX(r) + '），却仍有一个节点能单独影响 ' + pct(d.maxBlast) + ' 的目标——通常意味着存在一条绕不开的关键通道。', '<b>Bottlenecked</b>: modest compression ×' + fmtX(r) + ' but max 1-fault blast radius ' + pct(d.maxBlast) + '.'));
    else lines.push(L('这是一个<b>折中型</b>结构：复用倍数 ×' + fmtX(r) + '，单点失效后最低保留率 ' + pct(w1) + '。既共用了一部分基础，又没有让所有目标依赖同一处。', '<b>Balanced</b>: compression ×' + fmtX(r) + ', W(1) = ' + pct(w1) + '.'));
    lines.push(m.depth >= 8 ? L('推理链长达 ' + m.depth + ' 层：偏好层层递进的演绎，上游的任何瑕疵都会传得很远。', 'Depth ' + m.depth + ': long deductive chains.') : m.depth <= 3 ? L('只有 ' + m.depth + ' 层深：偏好扁平、就近、少中转。', 'Depth ' + m.depth + ': flat.') : L('深度 ' + m.depth + ' 层，属于中等。', 'Depth ' + m.depth + '.'));
    // 三种偏好下各自还能提升多少 → 这张图最像是为哪种偏好而建
    if (sg.list.length) {
      var best = Object.create(null), keys = Object.keys(MODES);
      keys.forEach(function (k) { var b = 0; sg.list.forEach(function (p) { var g = E.scoreOf(p.after, k, S.k) - E.scoreOf(ev, k, S.k); if (g > b) b = g; }); best[k] = b; });
      var srt = keys.slice().sort(function (a, b) { return best[a] - best[b]; });
      if (best[srt[2]] - best[srt[0]] > 0.005 && best[srt[0]] > 0.08) lines.push(L('反推：三种偏好下都还有明显的提升空间（「' + MODES[srt[0]].p + '」+' + (best[srt[0]] * 100).toFixed(1) + '，「' + MODES[srt[2]].p + '」+' + (best[srt[2]] * 100).toFixed(1) + ' 个百分点）。它不像是为其中任何一种偏好精心优化过的结构，更像是自然生长出来的——相对而言亏欠「' + MODES[srt[0]].p + '」最少。', 'Inverse reading: sizeable gains remain under all three preferences (' + MODES[srt[0]].a + ' +' + (best[srt[0]] * 100).toFixed(1) + ', ' + MODES[srt[2]].a + ' +' + (best[srt[2]] * 100).toFixed(1) + ' pts): not optimized for any of them.'));
      else if (best[srt[2]] - best[srt[0]] > 0.005) lines.push(L('反推：在三种偏好里，这张图对「<b>' + MODES[srt[0]].p + '</b>」已经最接近改无可改（手术最多再提 ' + (best[srt[0]] * 100).toFixed(1) + ' 个百分点），对「<b>' + MODES[srt[2]].p + '</b>」则留有最大空间（+' + (best[srt[2]] * 100).toFixed(1) + '）。也就是说，它最像是出自一位信奉「' + MODES[srt[0]].p + '」的设计者之手。', 'Inverse reading: closest to optimal under <b>' + MODES[srt[0]].a + '</b> (best surgery +' + (best[srt[0]] * 100).toFixed(1) + ' pts), furthest under <b>' + MODES[srt[2]].a + '</b> (+' + (best[srt[2]] * 100).toFixed(1) + ').'));
      else lines.push(L('反推：三种偏好下可获得的提升几乎一样，单凭结构看不出设计者更偏向哪一种。', 'Inverse reading: gains are nearly identical across the three preferences — not identifiable from structure alone.'));
    }
    h += '<h3>' + L('偏好分析', 'Inverse Preference Inference P(G)') + '</h3><div class="infer">' + lines.map(function (x) { return '<p>' + x + '</p>'; }).join('') + '</div>';
    h += prefScatter();
    box.innerHTML = h + boundary();
  }
  // 结论的适用范围（审查修复）：引擎只评估了自己手术库里有限的候选，「没找到」只对这些候选成立，不是全局最优 / 帕累托前沿的证明。
  function capText(b) { return (b.capsHit || []).map(function (k) { return k + ' ×' + b.caps[k]; }).join(L('、', ', ')); }
  function scopeNote(d) {
    var b = d && d.bounds, t = L('这个结论只对本次实际评估过的' + (b ? ' ' + b.candidates + ' 台' : '') + '候选手术成立：手术库之外的改法没有算过，所以它不是「全局最优」或「已在帕累托前沿」的证明。', ' This holds only for the' + (b ? ' ' + b.candidates : '') + ' surgery candidates actually evaluated; rewrites outside the catalog were not examined, so it is not a proof of global or Pareto optimality.');
    if (d && d.capped) t += L('另外，候选生成上限已触发（' + capText(b) + '），有 ' + b.capDropped + ' 个候选没有生成或没有重算。', ' In addition, candidate-generation caps were hit (' + capText(b) + '): ' + b.capDropped + ' candidate(s) were never generated or re-evaluated.');
    return t;
  }
  // 获证方案排在 Top 3 之外时：明说它在手术单的哪里，并给一个直达入口（诊断 → 手术单闭环）
  function offListNote(d) {
    var r = d.reasons.filter(function (x) { return x.type === 'coupling'; })[0], n = S.surg && S.surg.offList ? S.surg.offList.length : 0;
    if (!r || !n) return ''; // n 取自当前手术单（换代表后榜外名单会变），不用诊断时刻的计数
    return '<p class="frnote">' + L('上面说的获证方案里，有 ' + n + ' 台没排进手术单前三名（前三按当前偏好下的综合收益排序）。它们单列在手术单底部的「榜外获证方案」，数字同样是重算出来的，可以直接预览、采纳。', n + ' of the certified surger(ies) did not make the top three (ranked by benefit under the current preference). They are listed under “Certified, Outside the Top 3” at the bottom of the surgery list, and can be previewed and adopted there.') + ' <button class="btn sm" data-goto="surgery" data-jump="offListHead">' + L('直接看这 ' + n + ' 台 →', 'Show them →') + '</button></p>';
  }
  // 两种契约的结论并列：v1.3 兼容口径下，如实给出严格证明口径会怎么说，以及一键切换
  function contractNote(d) {
    var sv = d.strictView; if (!sv) return '';
    var verdict = sv.dominated ? L('存在带完整证明的无损优化', 'a fully proven lossless improvement exists') : sv.bounded ? L('暂未发现带证明的无损优化（搜索 / 证明范围有限，不下「已最优」的结论）', 'no proven lossless improvement found (bounded search; no optimality claim)') : L('在本次实际评估的候选手术范围内未发现客观无损改进（候选已逐一结案）', 'No lossless dominance found within the evaluated surgery catalog (all candidates settled)');
    var diff = sv.dominated !== d.dominated;
    return '<p class="frnote">' + L('口径说明：你已关闭严格证明口径，当前按旧版 v1.3 的判定展示（与旧版逐字一致）。按默认的严格证明口径（标签必须有定理或逐情形枚举的证明、不新增节点 / 依赖，伪冗余只作提示），这张图的结论是：<b>' + verdict + '</b>' + (diff ? '——与上面不同。' : '——与上面一致。'), 'Contract note: the strict contract is switched off, so the legacy v1.3 rules are shown verbatim. Under the default strict contract the verdict is: <b>' + verdict + '</b>' + (diff ? ' — different from the above.' : ' — same as above.')) + ' <button class="btn sm" data-strict="1">' + L('回到严格证明口径', 'Back to strict contract') + '</button></p>';
  }
  function strictBack() {
    return S.domain === 'workflow' ? '' : '<p class="frnote">' + L('当前是严格证明口径（默认）。', 'Strict proof contract is on (default).') + ' <button class="btn sm" data-strict="0">' + L('对比旧版 v1.3 口径', 'Compare with legacy v1.3') + '</button></p>';
  }
  // 可靠性获证、但要新增节点 / 依赖的手术：如实单列为「以成本换取稳定」，不计入无损优化
  function costedNote(d) {
    var r = d.reasons.filter(function (x) { return x.type === 'costed'; })[0];
    if (!r) return '';
    return '<p class="frnote">' + L('另有 ' + r.n + ' 台手术的可靠性有证明不变差（最坏情况保留曲线逐档不降、平均保住比例不降），但要新增节点 / 依赖（最多 +' + Math.max(0, r.maxNodes) + ' 个节点、+' + Math.max(0, r.maxEdges) + ' 条）——这是用成本换稳定，不属于无损优化，是否采纳取决于你的偏好。', r.n + ' more surger(ies) are certified reliability-lossless (W(k), E[Y] non-decreasing) but add structure (up to +' + Math.max(0, r.maxNodes) + ' nodes / +' + Math.max(0, r.maxEdges) + ' edges): a paid-for trade-off, not counted as dominated.') + '</p>';
  }
  function gapText(g) {
    var t = [];
    if (g.curve) t.push(L(g.curve + ' 台的曲线有档位只是估算', g.curve + ' with heuristic W(k) points'));
    if (g.expected) t.push(L(g.expected + ' 台的平均保住比例算不出精确值', g.expected + ' whose exact E[Y] exceeds the enumeration budget'));
    if (g.strict) t.push(L(g.strict + ' 台可靠性不降、成本不增，但没达到发证条件', g.strict + ' no-worse on every metric but short of the labelling rule'));
    return t.join(L('，', ', '));
  }
  // 「语义不适用」≠「数学证伪」（审查修复 P1）：没有传话证据的环节，引擎不推荐取消它（它可能在实打实加工），所以不上手术单；
  // 但这是适用性判断，不是算出来它会变差。数量如实披露；其中纯按数字并未被证伪的，明说「上面的结论不覆盖它们」。
  function inadmChips(ids) { return (ids || []).slice(0, 4).map(function (id) { return '<button class="chip" data-locate="' + esc(id) + '">' + esc(labelOf2(id)) + '</button>'; }).join(' ') + ((ids || []).length > 4 ? L(' 等', ' …') : ''); }
  function inadmWhy(d) {
    return L('有 ' + d.inadmissibleOpen + ' 个环节（' + inadmChips(d.bounds.inadmissibleOpenNodes) + '）的「取消中转」方案因为<b>没有证据表明它只是传话</b>而不予推荐——这是语义上的不适用，不是数学上证明了它会变差；纯按数字，它并没有被证伪（可能可靠性、节点数、依赖数都不退步）', d.inadmissibleOpen + ' relay-removal candidate(s) (' + inadmChips(d.bounds.inadmissibleOpenNodes) + ') were withheld as <b>semantically inadmissible</b> (no evidence the step merely relays) — that is not a mathematical refutation; on the numbers alone they are not refuted');
  }
  function inadmNote(d) {
    if (!d.inadmissible) return '';
    var nR = d.inadmissible - d.inadmissibleOpen;
    return '<p class="frnote">' + L('适用范围说明：已重算的候选里有 ' + d.inadmissible + ' 台「取消中转」方案被判为<b>不适用</b>（' + inadmChips(d.bounds.inadmissibleNodes) + '）——没有登记、名字也没写明它只是传话，引擎把它当作实打实的加工步骤，不建议删。这是语义判断，<b>不计入数学结案</b>：' + (d.inadmissibleOpen ? '其中 ' + d.inadmissibleOpen + ' 台纯按数字并未被证伪（可靠性与结构成本可能都不退步），所以上面的结论只覆盖适用的候选，不能读成「所有算过的方案都有损失」。如果这一步其实只是转手传话，在名字里写明「传话 / 中转」或登记 via 后重算，它就会进入正式比较。' : '') + (nR ? (d.inadmissibleOpen ? '另外 ' : '这 ') + nR + ' 台纯按数字也确实有损失（已证伪）。' : ''), 'Scope: ' + d.inadmissible + ' evaluated relay-removal candidate(s) were classed <b>inadmissible</b> (' + inadmChips(d.bounds.inadmissibleNodes) + '): nothing indicates the step merely relays, so the engine will not recommend deleting it. This is a semantic judgement and is <b>excluded from the mathematically settled set</b>. ' + (d.inadmissibleOpen ? d.inadmissibleOpen + ' of them are not refuted on the numbers alone (possibly no worse on reliability and structure), so the verdict above covers admissible candidates only. If the step really is a pure relay, say so in its name or register a via, then re-run. ' : '') + (nR ? nR + ' are also refuted on the numbers.' : '')) + '</p>';
  }
  function unresolvedNote(d) {
    if (!d.unresolved) return '';
    return '<p class="frnote">' + L('另外还有 ' + d.unresolved + ' 台候选的认证悬而未决（' + gapText(d.bounds.unresolvedGaps) + '）：上面列出的只是「已证明」的无损优化，不代表只有这些。', d.unresolved + ' further candidate(s) remain unresolved (' + gapText(d.bounds.unresolvedGaps) + '): the list above is what is proven, not necessarily everything.') + '</p>';
  }
  // 伪冗余不是无损优化（v1.4 修正）：共用同一前提 ≠ 其中一路多余。如实提示弱点和修法的代价，不说「删一路不会更糟」。
  function redundancyNote(d) {
    var r = d.reasons.filter(function (x) { return x.type === 'redundancy'; })[0];
    if (!r) return '';
    return '<p class="frnote">' + L('另外提醒（不属于无损优化）：有 ' + r.n + ' 处伪冗余——几条备用分支共用同一前提，该前提一旦失效，几条分支同时中断，所以它防不住这个共用前提失效。但这<b>不代表其中哪一条分支是多余的</b>：其他节点失效时，可能正是另一条分支在起作用，删掉任何一条都可能更糟。修法是给其中一条分支换独立来源（要多加一个节点），属于用成本换稳定，手术单里按实际重算计价。', 'Note (not a free win): ' + r.n + ' shared-dominator pseudo-redundanc(ies) — the OR branches share a single point whose failure defeats all of them. This does <b>not</b> make any branch removable: under other faults the remaining branch may be exactly what keeps the target alive. The fix (an independent source for one branch) costs an extra node and is priced by re-evaluation in the surgery list.') + '</p>';
  }
  // 循环是否算「无损优化」取决于手术单里有没有被证明无损的解环切口——两处说法必须一致
  // 审查修复：state 是【严格口径】下的状态（proven / legacy / refuted / tradeoff）。严格诊断里 r.lossless 本身就是严格结论；
  // v1.3 兼容诊断里 r.lossless 只是旧口径命中，必须由调用方传入 X.legacyView 核对后的 state——只有 proven 才能说「已获证明」。
  function cycleReason(r, state) {
    state = state || (r.lossless ? 'proven' : 'tradeoff');
    var head = L('有 ' + r.n + ' 处循环依赖：', r.n + ' non-trivial SCC(s). ');
    if (state === 'proven') return head + L('环上的节点互相等待，失效可能沿环传开（有“满足其一即可”备用来源的节点不一定受影响）。手术单里的「解除循环依赖」已获严格证明：解除后各项核心指标都不退步，所以标着“无损优化”。', 'The feedback cut in the surgery list is certified lossless on a pinned target set (proven via monotone edge deletion or exhaustive enumeration of W(k) and exact rational E[Y]).');
    if (state === 'legacy') return head + L('环上的节点互相等待，失效可能沿环传开。手术单里的「解除循环依赖」<b>仅命中 v1.3 兼容规则，尚未获得严格证明</b>——不能据此断言各项核心指标都不退步，手术单里标为「旧口径命中（未获严格证明）」。', 'The feedback cut <b>matched the legacy v1.3 rule only and is not strictly proven</b>; no lossless claim is made (shown as a legacy hit in the surgery list).');
    if (state === 'refuted') return head + L('环上的节点互相等待，失效可能沿环传开。手术单里的「解除循环依赖」曾命中 v1.3 兼容规则，但<b>严格核验已否定它是无损优化</b>（有指标退步，或需要新增结构），不发“无损优化”标签。', 'The feedback cut matched the legacy v1.3 rule but <b>strict verification refuted it</b> as lossless; reported as a trade-off.');
    return head + L('不过这里要剪的线会顺带拆掉一路备用冗余（或牵动被新条文取代的旧条文），解除它属于权衡方案，手术单里如实标出。', 'No certified-lossless cut exists (every cut removes OR-gate redundancy or interacts with non-monotone overrides): reported as a trade-off.');
  }
  // v1.3 兼容口径下「拆分 / 各取所需」类理由的严格口径状态说明（紧跟在旧口径描述之后）
  function couplingStatus(it) {
    var parts = [];
    if (it.proven) parts.push(L(it.proven + ' 台已获严格证明，属于无损优化（见手术单绿色标签）', it.proven + ' strictly proven lossless (green badge)'));
    if (it.unproven) parts.push(L(it.unproven + ' 台仅命中旧口径、尚未获得严格证明，不宣称无损', it.unproven + ' legacy hit(s) without a strict proof'));
    if (it.refuted) parts.push(L(it.refuted + ' 台在严格口径下已被否定为无损优化（需要新增节点 / 依赖，或有指标退步' + (it.exactRefuted ? '；其中 ' + it.exactRefuted + ' 台的平均保住比例经精确计算确实下降' : '') + '），不发“无损优化”标签', it.refuted + ' refuted by strict verification' + (it.exactRefuted ? ' (' + it.exactRefuted + ' by exact E[Y])' : '') + ', shown as trade-offs'));
    if (!parts.length) parts.push(L('尚未获得严格证明，不宣称无损', 'not strictly proven'));
    return ' <b>' + L('严格口径核对：', 'Strict check: ') + '</b>' + parts.join(L('；', '; ')) + L('。', '.');
  }
  function boundary() { return '<p class="boundary in jbu">' + L('提示：如果各节点失效的概率本身未知，或存在“同组一起失效”的相关故障，单靠看现成结构分不清设计者是“以为哪个节点容易失效（信念）”还是“更在乎保住哪一块（价值）”，需要额外做对照测试才能分开。', 'Joint Belief–Utility Identifiability (Vol. XXI): Under unknown or correlated failure distributions, distinct (belief, utility) pairs can induce identical rankings across all candidate structures; separating them requires controlled anchor or adaptive intervention tests.') + '</p><p class="boundary in">适用边界：仅分析给定依赖图的结构传播与容错韧性，不判定命题真伪、法律正义、代码业务正确性或文学优劣。</p>'; }
  // 省工（复用倍数）× 抗灾（W(k)）平面：当前结构与各手术落点
  function prefScatter() {
    var ev = S.ev, sg = S.surg, kk = S.k, W = 320, H = 190, ml = 40, mr = 16, mt = 14, mb = 34;
    var ptsD = [{ n: L('当前', 'Now'), x: ev.metrics.reuse, y: ev.curve.points[Math.min(kk, ev.curve.points.length - 1)].w, cur: true }];
    sg.list.forEach(function (p, i) { ptsD.push({ n: '①②③'[i], full: surgeryTitle(p), x: p.after.metrics.reuse, y: p.after.curve.points[Math.min(kk, p.after.curve.points.length - 1)].w }); });
    var xs = ptsD.map(function (p) { return Math.log(p.x) / Math.LN10; }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    if (x1 - x0 < 0.3) { var mid = (x0 + x1) / 2; x0 = mid - 0.15; x1 = mid + 0.15; }
    x0 = Math.max(0, x0 - 0.06); x1 += 0.06;
    function X(v) { return ml + (W - ml - mr) * (Math.log(v) / Math.LN10 - x0) / (x1 - x0); }
    function Y(v) { return mt + (H - mt - mb) * (1 - v); }
    var h = '<h3>' + L('省工 × 稳不稳', 'Compression × Resilience Plane') + '</h3><p class="hint">' + L('往右 = 复用更多；往上 = 更稳。编号是手术单里各台手术做完后落在哪。', 'Right = higher tree-unfolding compression; up = higher W(k). Numbers are post-surgery positions.') + '</p><svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="省工与抗灾平面">';
    [0, 0.5, 1].forEach(function (g) { h += '<line class="grid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(g) + '" y2="' + Y(g) + '"/><text class="ax" x="' + (ml - 6) + '" y="' + (Y(g) + 3.5) + '" text-anchor="end">' + g * 100 + '%</text>'; });
    var ticks = [x0, (x0 + x1) / 2, x1];
    ticks.forEach(function (t) { var v = Math.pow(10, t); h += '<text class="ax" x="' + X(v) + '" y="' + (H - 16) + '" text-anchor="middle">×' + fmtX(v) + '</text>'; });
    h += '<text class="ax axt" x="' + (W - mr) + '" y="' + (H - 3) + '" text-anchor="end">' + L('复用倍数 →', 'compression (log) →') + '</text><text class="ax axt" x="' + 4 + '" y="10">' + L(wkName(kk), 'W(' + kk + ')') + '</text>';
    var c0 = ptsD[0];
    ptsD.slice(1).forEach(function (p) { h += '<line class="mv" x1="' + X(c0.x) + '" y1="' + Y(c0.y) + '" x2="' + X(p.x) + '" y2="' + Y(p.y) + '"/>'; });
    ptsD.forEach(function (p, i) {
      var tip = '<b>' + (p.cur ? L('当前结构', 'Current') : p.n + ' ' + esc(p.full)) + '</b><span>' + L('复用倍数 ×', 'compression ×') + fmtX(p.x) + '</span><span>' + L(wkName(kk) + ' ', 'W(' + kk + ') = ') + pct(p.y) + '</span>';
      var px = X(p.x), py = Y(p.y), off = p.cur ? -12 : 4.5;
      h += (p.cur ? '<circle class="pt cur on" cx="' + px + '" cy="' + py + '" r="6"/><text class="val" x="' + px + '" y="' + (py + (py < 30 ? 20 : -11)) + '" text-anchor="middle">' + p.n + '</text>'
        : '<circle class="pt sg" cx="' + (px + (i - 2) * 3) + '" cy="' + py + '" r="9"/><text class="sgn" x="' + (px + (i - 2) * 3) + '" y="' + (py + off) + '" text-anchor="middle">' + i + '</text>') +
        '<circle class="hit" cx="' + px + '" cy="' + py + '" r="14" data-tip="' + esc(tip) + '"/>';
    });
    return h + '</svg>';
  }

  /* 右侧面板事件委托 */
  $('rightPane').addEventListener('click', function (e) {
    var t = e.target, b;
    if ((b = t.closest('[data-locate]'))) { locate(b.getAttribute('data-locate')); return; }
    if ((b = t.closest('[data-pull]'))) { if (S.preview) exitPreview(); togglePull(b.getAttribute('data-pull')); centerOn(b.getAttribute('data-pull'), 0.6); scrollToStage(); return; }
    if ((b = t.closest('[data-k]'))) { setK(+b.getAttribute('data-k')); return; }
    if (t.closest('#quizBtn')) { openQuiz(); return; }
    if ((b = t.closest('[data-mode]'))) { setMode(b.getAttribute('data-mode')); return; }
    if ((b = t.closest('[data-strict]'))) { setStrict(b.getAttribute('data-strict') === '1'); return; }
    if ((b = t.closest('[data-goto]'))) { var jump = b.getAttribute('data-jump'); setTab(b.getAttribute('data-goto')); if (jump && $(jump)) { $(jump).scrollIntoView({ behavior: 'smooth', block: 'start' }); $(jump).classList.add('ping'); } return; }
    if ((b = t.closest('[data-variant]'))) { var vv = b.getAttribute('data-variant').split(':'); swapVariant(+vv[0], +vv[1]); return; }
    if ((b = t.closest('[data-cycle-cut]'))) { var cv = b.getAttribute('data-cycle-cut').split(':'); swapCycleCut(+cv[0], +cv[1]); return; }
    if ((b = t.closest('[data-adopt]'))) { adopt(+b.getAttribute('data-adopt')); return; }
    if ((b = t.closest('[data-domain]'))) { setDomain(b.getAttribute('data-domain')); return; }
    if (t.id === 'hotBtn') { toggleHot(); return; }
    if (t.id === 'hotPull') { if (S.preview) exitPreview(); var set = S.ev.curve.points[S.k].set; pull(set, true); closeCard(); scrollToStage(); return; }
    if (t.id === 'blastMore') { S.blastAll = !S.blastAll; renderDash(); }
  });
  $('rightPane').addEventListener('input', function (e) { if (e.target.id === 'kRange') setK(+e.target.value, true); });
  $('rightPane').addEventListener('change', function (e) { var a = e.target.getAttribute && e.target.getAttribute('data-preview'); if (a != null) togglePreview(+a, e.target.checked); else if (e.target.id === 'corrToggle') setCorr(e.target.checked); else if (e.target.id === 'strictToggle') setStrict(e.target.checked); });
  function scrollToStage() { if (window.matchMedia('(max-width: 980px)').matches) $('stage').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  function locate(id) { if (!nodeEl[id]) { if (S.preview) { exitPreview(); } if (!nodeEl[id]) return; } flash([id]); showInspector(id); scrollToStage(); }
  var kT;
  function setK(k, fromSlider) {
    k = Math.max(1, Math.min(k, S.ev.curve.points.length - 1)); if (!k || k === S.k) return;
    S.k = k; SFX.tick();
    if (S.hot.length) { S.hot = S.preview ? [] : S.ev.curve.points[k].set.slice(); applySim(false); }
    clearTimeout(kT);
    if (S.mode === 'adversarial') {
      invalidateSurgery();
      if (S.preview) exitPreview();
      if (S.tab === 'dash' && $('kInfo')) { $('wkChart').innerHTML = wkChart(); $('kInfo').innerHTML = kInfo(); $('kVal').textContent = k; if (!fromSlider) $('kRange').value = k; } else renderPanels();
      kT = setTimeout(function () { renderPanels(); scheduleSurgery(); }, 300);
      return;
    }
    if (S.tab === 'dash' && $('kInfo')) { $('wkChart').innerHTML = wkChart(); $('kInfo').innerHTML = kInfo(); $('kVal').textContent = k; if (!fromSlider) $('kRange').value = k; } else renderPanels();
  }
  function toggleHot() {
    if (S.preview) exitPreview();
    S.hot = S.hot.length ? [] : S.ev.curve.points[S.k].set.slice();
    applySim(false); if ($('kInfo')) $('kInfo').innerHTML = kInfo();
    if (S.hot.length) { SFX.tick(); if (S.hot.length === 1) centerOn(S.hot[0], 0.6); else fit(true); scrollToStage(); }
  }
  function setMode(mo) {
    if (mo === S.mode) return;
    S.mode = mo; SFX.tick();
    invalidateSurgery();
    if (S.preview) exitPreview();
    renderPanels(); scheduleSurgery();
  }
  function setDomain(d) {
    d = d === 'code' || d === 'workflow' ? d : 'logic';
    if (d === S.domain) return;
    S.domain = d; S.graph.domain = d; S.c.g.domain = d; SFX.tick();
    // 编辑器里的场景指令跟着走：只有工作流需要写明，其余两档不留指令
    var ta = $('dsl'), v = ta.value.replace(/^[ \t]*#[ \t]*domain[ \t]*[:：][^\n]*\n?/im, '');
    if (d === 'workflow') v = '# domain: workflow\n' + v;
    if (v !== ta.value) { ta.value = v; updateGutter(SC.parseDSL(v).errors); }
    invalidateSurgery();
    if (S.preview) exitPreview();
    renderPanels(); scheduleSurgery();
  }
  /* ---------- v1.5：采纳对照卡 + 多步撤销 ---------- */
  var UNDO_MAX = 30;
  function syncUndo() {
    var n = S.undoStack.length, b = $('undoBtn');
    b.disabled = !n;
    b.textContent = n ? L('↩ 撤销 (' + n + ')', '↩ Undo (' + n + ')') : L('↩ 撤销', '↩ Undo');
    b.title = n ? L('撤销最近一次采纳的改动（还可撤销 ' + n + ' 步）', 'Undo the last adopted surgery (' + n + ' step(s) available)') : L('还没有采纳过改动', 'Nothing to undo');
  }
  // 切换案例 / 重新扫描代码 / 导入 / 套用模板：换了一张不相干的图，撤销历史随之清空
  function clearUndo() { S.undoStack = []; S.change = null; syncUndo(); renderChange(); }
  function renderChange() {
    var box = $('changeCard'), ch = S.change;
    if (!ch) { box.hidden = true; box.innerHTML = ''; $('stage').classList.remove('has-change'); return; }
    var ex = ch.summary[S.lang === 'acad' ? 'acad' : 'plain'];
    box.hidden = false; $('stage').classList.add('has-change');
    box.innerHTML = '<button class="x" data-change-close aria-label="' + L('关闭', 'Close') + '">×</button><h4>' + L('本次改动说明', 'What Just Changed') + '</h4>' +
      '<p class="ch-title"><b>' + esc(ex.title) + '</b><span class="badge ' + (ch.lossless ? 'green' : ch.open ? 'soft' : 'amber') + '">' + esc(ex.verdict) + '</span></p>' +
      '<div class="ex-steps"><em>' + L('具体变动', 'Steps applied') + '</em><ol>' + ex.steps.map(function (st) { return '<li>' + esc(st) + '</li>'; }).join('') + '</ol></div>' +
      '<p><em>' + L('指标前后对比', 'Before → after') + '</em>' + esc(ex.impact) + '</p>' +
      (ex.costNote ? '<p class="cost"><em>' + L('额外成本', 'Cost') + '</em>' + esc(ex.costNote) + '</p>' : '') +
      '<div class="row gap wrap ch-act"><button class="btn sm primary" data-change-undo>' + L('↩ 撤销此次改动', '↩ Undo this change') + '</button><button class="btn sm" data-change-close>' + L('关闭', 'Close') + '</button></div>';
  }
  function adopt(i) {
    if (surgBusy()) return;
    var p = surgAt(i); if (!p) return;
    // 采纳前保存快照：图、编辑器 DSL、场景、标题，以及这次改动的说明（说明必须在换图之前生成，之后术前图就不在了）
    var summary = { plain: X.explainSurgery(S.c, S.ev, p, { domain: S.domain, lang: 'plain', sourceFormat: S.sourceFormat }), acad: X.explainSurgery(S.c, S.ev, p, { domain: S.domain, lang: 'acad', sourceFormat: S.sourceFormat }) };
    S.undoStack.push({ graph: E.cloneGraph(S.graph), dsl: $('dsl').value, domain: S.domain, title: S.name, summary: summary, scanNote: S.scanNote, sourceFormat: S.sourceFormat });
    if (S.undoStack.length > UNDO_MAX) S.undoStack.shift();
    var g = E.cloneGraph(p.graph); g.nodes.forEach(function (n) { n.tag = ''; });
    $('previewBanner').hidden = true;
    S.scanNote = '';
    setGraph(g, { name: (S.name || '图谱').replace(/ · 术后.*$/, '') + ' · 术后', keepPulled: true, sourceFormat: S.sourceFormat });
    S.change = { summary: summary, lossless: !!p.strictLossless, open: !p.strictLossless && p.certStatus === 'open' };
    renderChange(); syncUndo();
    toast(L('已采纳：当前图换成术后结构，DSL 已同步到编辑器；画布下方有「本次改动说明」，可随时撤销', 'Adopted: the graph and DSL now reflect the surgery. See “What Just Changed” below the canvas; undo any time.'), 'ok'); SFX.chime();
  }
  function undoAdopt() {
    var snap = S.undoStack.pop();
    if (!snap) { syncUndo(); return; }
    invalidateSurgery(); // 旧手术单 / 旧诊断立即作废，再还原图谱与编辑器 DSL
    $('previewBanner').hidden = true;
    S.scanNote = snap.scanNote || '';
    setGraph(snap.graph, { name: snap.title, dsl: snap.dsl, domain: snap.domain, keepPulled: true, sourceFormat: snap.sourceFormat || null });
    S.change = null; renderChange(); syncUndo();
    var left = S.undoStack.length;
    toast(L('已撤销「' + snap.summary.plain.title + '」：图谱与编辑器已还原' + (left ? '（还可再撤销 ' + left + ' 步）' : ''), 'Undone: graph and DSL restored' + (left ? ' (' + left + ' more step(s) available)' : '')), 'ok'); SFX.restore();
  }
  $('undoBtn').onclick = undoAdopt;

  /* ---------- v1.5：偏好快速校准（研究笔记 XXII，状态机在 explainer.js） ---------- */
  var QUIZ = X.preferenceQuiz(), quizFrom = null;
  function renderQuiz() {
    var st = S.quiz, qn = QUIZ.next(st), n = st.answers.length, h, i;
    var dots = '';
    for (i = 0; i < QUIZ.maxQuestions; i++) dots += '<i class="' + (i < n ? 'done' : i === n && qn ? 'cur' : '') + (i >= QUIZ.minQuestions ? ' extra' : '') + '"></i>';
    if (qn) {
      h = '<p class="quiz-step">第 ' + (n + 1) + ' 题<span>通常 3 题，最多 5 题</span></p><div class="quiz-dots" aria-hidden="true">' + dots + '</div>' +
        (n >= QUIZ.minQuestions ? '<p class="quiz-note">前面的选择有一处不太一致，再确认一题。</p>' : '') +
        '<h3 class="quiz-q">' + esc(qn.text) + '</h3>' +
        '<button class="quiz-opt" type="button" data-quiz="a"><i>A</i><span>' + esc(qn.a.text) + '</span></button>' +
        '<button class="quiz-opt" type="button" data-quiz="b"><i>B</i><span>' + esc(qn.b.text) + '</span></button>' +
        '<div class="row between quiz-foot"><button class="btn sm ghost" type="button" data-quiz="unsure">说不准，两者差不多</button>' + (n ? '<button class="btn sm ghost" type="button" data-quiz-back>← 上一题</button>' : '') + '</div>';
    } else {
      var r = QUIZ.result(st), same = r.mode === S.mode;
      h = '<p class="quiz-step">已完成<span>共回答 ' + r.asked + ' 题</span></p><div class="quiz-dots" aria-hidden="true">' + dots + '</div>' +
        '<div class="quiz-result"><span>推荐的排序偏好</span><h3>' + esc(r.title) + (S.lang === 'acad' ? ' <small>' + esc(MODES[r.mode].a) + '</small>' : '') + '</h3><p>' + esc(r.explain) + '</p><p class="hint">采用后，优化方案将' + esc(r.sort) + '。</p>' +
        (r.note ? '<p class="quiz-note">' + esc(r.note) + '</p>' : '') + '</div>' +
        '<div class="row gap wrap quiz-foot"><button class="btn primary" type="button" data-quiz-apply="' + r.mode + '">' + (same ? '保持该偏好并查看方案' : '应用该偏好并重排方案') + '</button><button class="btn" type="button" data-quiz-restart>重新作答</button></div>' +
        '<p class="hint">原理：研究笔记 XXII《有误差的回答》——允许 1 次误选，一种偏好要有 2 次回答与它不符才会被排除，因此个别犹豫不会带偏结果。</p>';
    }
    $('quizBody').innerHTML = h;
    var first = $('quizBody').querySelector('.quiz-opt, [data-quiz-apply]'); if (first) first.focus();
  }
  function openQuiz() { quizFrom = document.activeElement; S.quiz = QUIZ.start(); $('quizModal').hidden = false; document.body.classList.add('modal-open'); renderQuiz(); SFX.tick(); }
  function closeQuiz() { if ($('quizModal').hidden) return false; $('quizModal').hidden = true; document.body.classList.remove('modal-open'); if (quizFrom && quizFrom.focus && document.body.contains(quizFrom)) quizFrom.focus(); return true; }
  function applyQuiz(mode) {
    var same = mode === S.mode;
    closeQuiz();
    setMode(mode); // 同步作废旧手术单并按新偏好重排
    setTab('surgery');
    toast(same ? '当前已是「' + MODES[mode].p + '」，方案排序保持不变' : '已应用「' + MODES[mode].p + '」：优化方案已按该偏好重新排序', 'ok');
  }
  $('quizModal').addEventListener('click', function (e) {
    var t = e.target, b;
    if (t === e.currentTarget || t.closest('[data-close]')) { closeQuiz(); return; }
    if ((b = t.closest('[data-quiz]'))) { S.quiz = QUIZ.answer(S.quiz, b.getAttribute('data-quiz')); SFX.tick(); renderQuiz(); if (!QUIZ.next(S.quiz)) SFX.chime(); return; }
    if (t.closest('[data-quiz-back]')) { S.quiz = { answers: S.quiz.answers.slice(0, -1) }; SFX.tick(); renderQuiz(); return; }
    if (t.closest('[data-quiz-restart]')) { S.quiz = QUIZ.start(); SFX.tick(); renderQuiz(); return; }
    if ((b = t.closest('[data-quiz-apply]'))) applyQuiz(b.getAttribute('data-quiz-apply'));
  });

  /* ---------- v1.5：复制分析报告 ---------- */
  function closeReport() { if ($('reportModal').hidden) return false; $('reportModal').hidden = true; document.body.classList.remove('modal-open'); return true; }
  $('reportModal').addEventListener('click', function (e) { if (e.target === e.currentTarget || e.target.closest('[data-close]')) closeReport(); });
  function copyReport() {
    if (!S.ev || !S.c.N) { toast('图是空的，暂时没有可复制的报告', 'warn'); return; }
    if (!S.surg) { toast('优化方案正在重算，请稍候再点一次「复制分析报告」', 'warn'); return; }
    var truncNote = '';
    if (S.scanNote) {
      if (S.code && S.code.truncated) {
        var om = S.code.linked - S.code.kept, rec = Math.max(1000, S.code.linked);
        truncNote = S.lang === 'acad'
          ? 'Repository has ' + S.code.linked + ' linked files; only the top ' + S.code.kept + ' core files by reference count were analysed (' + om + ' low-frequency files omitted, so cycle and target counts reflect this core subgraph only). Use CLI with --max-nodes ' + rec + ' to analyse all files.'
          : '仓库共有 ' + S.code.linked + ' 个有内部依赖的文件，本次只分析了按引用频次最核心的 ' + S.code.kept + ' 个（另有 ' + om + ' 个低频文件未计入，以上环数与目标数只反映核心子图）；命令行加 --max-nodes ' + rec + ' 可分析全部文件。';
      } else {
        truncNote = S.scanNote;
      }
    }
    var text = X.buildPlainReport(S.c, S.ev, S.surg, S.diag, { name: S.name, domain: S.domain, mode: S.mode, sourceFormat: S.sourceFormat, scanNote: truncNote, lang: S.lang });
    var okMsg = '分析报告已复制，可以直接粘贴发送';
    // 两种自动复制都被浏览器拒绝时：把报告显示出来并全选，由用户手动复制
    function manual() {
      $('reportText').value = text; $('reportModal').hidden = false; document.body.classList.add('modal-open');
      $('reportText').focus(); $('reportText').select();
      toast('浏览器未允许自动复制：报告已显示并全选，请按 Ctrl+C（Mac 为 ⌘C）复制', 'warn');
    }
    // file:// 等没有剪贴板权限的环境：降级为隐藏 textarea + document.execCommand('copy')
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.left = '-9999px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (ok) { toast(okMsg + '（已用兼容方式复制）', 'ok'); SFX.chime(); } else manual();
    }
    var pr = null;
    if (navigator.clipboard && navigator.clipboard.writeText) { try { pr = navigator.clipboard.writeText(text); } catch (e) { pr = null; } }
    if (!pr || !pr.then) { fallback(); return; }
    // 个别环境下剪贴板请求既不成功也不报错：超过 1.2 秒没有结果就改走兼容方式，保证一定有反馈
    var settled = false, timer = setTimeout(function () { if (!settled) { settled = true; fallback(); } }, 1200);
    pr.then(function () { if (settled) return; settled = true; clearTimeout(timer); toast(okMsg, 'ok'); SFX.chime(); }, function () { if (settled) return; settled = true; clearTimeout(timer); fallback(); });
  }
  $('copyReport').onclick = copyReport;

  /* ================= 搜索 ================= */
  (function () {
    var inp = $('search'), list = $('searchList'), hits = [], cur = 0;
    function render() {
      var q = inp.value.trim().toLowerCase(), c = shown();
      hits = q ? c.g.nodes.filter(function (n) { return (n.label + ' ' + n.id + ' ' + n.note).toLowerCase().indexOf(q) >= 0; }).slice(0, 8) : [];
      cur = 0; list.hidden = !hits.length && !q;
      list.innerHTML = hits.length ? hits.map(function (n, i) { return '<li class="' + (i === cur ? 'on' : '') + '" data-id="' + esc(n.id) + '"><b>' + esc(n.label) + '</b>' + (n.note ? '<span>' + esc(n.note.slice(0, 40)) + '</span>' : '') + '</li>'; }).join('') : (q ? '<li class="none">没有匹配的节点</li>' : '');
    }
    function go(id) { list.hidden = true; inp.blur(); flash([id]); showInspector(id); }
    inp.addEventListener('input', render); inp.addEventListener('focus', render);
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && hits[cur]) go(hits[cur].id);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!hits.length) return; cur = (cur + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; [].forEach.call(list.children, function (li, i) { li.classList.toggle('on', i === cur); }); }
      else if (e.key === 'Escape') { list.hidden = true; inp.blur(); }
    });
    list.addEventListener('pointerdown', function (e) { var li = e.target.closest('[data-id]'); if (li) { e.preventDefault(); go(li.getAttribute('data-id')); } });
    inp.addEventListener('blur', function () { setTimeout(function () { list.hidden = true; }, 120); });
  })();

  /* ================= 舞台上的委托（芯片定位 / 关闭按钮） ================= */
  $('eggCard').addEventListener('click', function (e) { if ($('eggCard').parentNode === $('stage')) return; var b = e.target.closest('[data-close]'); if (b) closeCard(); });
  $('cardDockM').addEventListener('click', function (e) { var b = e.target.closest('[data-locate]'); if (b) { flash([b.getAttribute('data-locate')]); } });
  $('stage').addEventListener('click', function (e) {
    if (e.target.closest('[data-welcome-x]')) { dismissWelcome(true); SFX.tick(); return; }
    if (e.target.closest('[data-change-undo]')) { undoAdopt(); return; }
    if (e.target.closest('[data-change-close]')) { S.change = null; renderChange(); SFX.tick(); return; }
    var b = e.target.closest('[data-locate]'); if (b) { var id = b.getAttribute('data-locate'); flash([id]); showInspector(id); return; }
    b = e.target.closest('[data-close]'); if (b) { if (b.getAttribute('data-close') === 'card') closeCard(); else hideInspector(); }
  });

  /* ================= 导入 / 导出 ================= */
  function download(name, text, mime) {
    var a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a); setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  }
  function fileBase() { return (S.name || 'logic-graph').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'logic-graph'; }
  $('expDsl').onclick = function () { download(fileBase() + '.dsl.txt', SC.toDSL(S.graph, S.name) + '\n', 'text/plain'); toast('已导出 DSL', 'ok'); };
  $('expJson').onclick = function () {
    var g = { format: 'logic-auditor/1', name: S.name, domain: S.domain, nodes: S.graph.nodes.map(function (n) { var o = { id: n.id }; if (n.label !== n.id) o.label = n.label; if (n.deps.length) o.deps = n.deps; if (n.gate === 'or') o.gate = 'or'; if (n.target) o.target = true; if (n.risk) o.risk = n.risk; if (n.group) o.group = n.group; if (n.note) o.note = n.note; if (n.overrides.length) o.overrides = n.overrides; if (n.virtual) o.virtual = true; if (n.via) { o.via = {}; Object.keys(n.via).forEach(function (h) { o.via[h] = n.via[h]; }); } return o; }) };
    download(fileBase() + '.json', JSON.stringify(g, null, 2) + '\n', 'application/json'); toast('已导出 JSON', 'ok');
  };
  $('impFile').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var text = String(rd.result || ''), name = f.name.replace(/\.(dsl\.txt|txt|json|dsl|md)$/i, '');
      if (/^\s*\{/.test(text)) {
        try {
          var j = JSON.parse(text);
          if (!j || !Array.isArray(j.nodes) || !j.nodes.length) throw new Error('JSON 里没有 nodes 数组');
          S.scanNote = ''; clearUndo(); setGraph({ nodes: j.nodes }, { name: typeof j.name === 'string' && j.name ? j.name : name, domain: E.cleanDomain(j.domain) || 'logic' }); setChannel('dsl'); toast('已导入 JSON：' + S.c.N + ' 个节点', 'ok'); SFX.chime();
        } catch (err) { toast('导入失败：' + err.message, 'bad'); }
      } else if ((/\.ya?ml$/i.test(f.name) || SC.looksLikeConfigYAML(text, f.name)) && loadConfigYAML(text, f.name)) {
        // 已作为 Docker Compose / GitHub Actions 导入
      } else {
        var r = SC.parseDSL(SC.cleanAIOutput(text));
        if (!r.graph.nodes.length) { toast('导入失败：文件里没有可解析的 DSL 或 Compose / Actions 配置', 'bad'); }
        else { clearUndo(); S.sourceFormat = null; $('dsl').value = SC.cleanAIOutput(text); setChannel('dsl'); onDslInput(); fit(true); toast('已导入 DSL：' + r.graph.nodes.length + ' 个节点' + (r.errors.length ? '，' + r.errors.length + ' 行有问题' : ''), r.errors.length ? 'warn' : 'ok'); SFX.chime(); }
      }
    };
    rd.readAsText(f); e.target.value = '';
  });

  /* ================= 术语切换 / 静音 ================= */
  function applyLang() {
    document.documentElement.setAttribute('data-lang', S.lang);
    [].forEach.call(document.querySelectorAll('[data-plain]'), function (n) { n.textContent = n.getAttribute(S.lang === 'acad' ? 'data-acad' : 'data-plain'); });
    [].forEach.call($('langSeg').children, function (b) { b.classList.toggle('on', b.getAttribute('data-lang') === S.lang); });
  }
  $('langSeg').addEventListener('click', function (e) {
    var b = e.target.closest('[data-lang]'); if (!b) return;
    S.lang = b.getAttribute('data-lang'); store('la.lang', S.lang); applyLang(); renderStatus(); renderPanels(); renderChange(); syncUndo(); if (S.sel) showInspector(S.sel); SFX.tick();
    if (S.preview) { var x = $('previewBanner').querySelector('span'); if (x) x.textContent = '🩺 ' + L('正在预览手术 ', 'Previewing surgery ') + (S.preview.i + 1) + '：' + surgeryTitle(S.preview.p); }
  });
  /* ================= 新手介绍弹窗 ================= */
  var introFrom = null;
  function openIntro() { introFrom = document.activeElement; $('introModal').hidden = false; document.body.classList.add('modal-open'); $('introClose').focus(); SFX.tick(); }
  function closeIntro() { if ($('introModal').hidden) return; $('introModal').hidden = true; document.body.classList.remove('modal-open'); if (introFrom && introFrom.focus) introFrom.focus(); }
  $('introBtn').onclick = openIntro;
  $('introModal').addEventListener('click', function (e) { if (e.target === e.currentTarget || e.target.closest('[data-close]')) closeIntro(); });
  function applyMute() { $('muteBtn').textContent = S.muted ? '🔇' : '🔊'; $('muteBtn').classList.toggle('off', S.muted); $('muteBtn').title = S.muted ? '音效已关闭（点击开启）' : '音效已开启（点击静音）'; }
  $('muteBtn').onclick = function () { S.muted = !S.muted; store('la.muted', S.muted ? '1' : '0'); applyMute(); if (!S.muted) SFX.restore(); };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { if (!$('introModal').hidden) { closeIntro(); return; } if (closeQuiz() || closeReport()) return; if (closeLib(true)) return; closeCard(); hideInspector(); }
    if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('search').focus(); }
  });

  /* ================= 启动 ================= */
  applyLang(); applyMute();
  // 首屏 C 位是「输入你的内容」；画布先放一张一看就懂的示范图（协作流程），不出现空黑屏
  var demo = 0; PRESETS.forEach(function (p, i) { if (p.id === 'workflow') demo = i; });
  loadPreset(demo, 0, { name: '示范图 · ' + PRESETS[demo].full });
  setChannel('home');
  window.addEventListener('load', function () { if (S.c) { renderGraph('fit'); applySim(false); } });
  window.LAApp = { state: S, pull: pull, loadPreset: loadPreset, setChannel: setChannel, goHome: goHome, openLib: openLib, closeLib: closeLib, setTab: setTab, togglePreview: togglePreview, setMode: setMode, setCorr: setCorr, setK: setK, setDomain: setDomain, useCodeFiles: useCodeFiles, openIntro: openIntro, adopt: adopt, undoAdopt: undoAdopt, copyReport: copyReport, openQuiz: openQuiz };
})();
