/* Logic Auditor — observability workspace (single-fault localization & minimum probes).
 * Graph and simulations stay in app.js.
 * Cache by compiled graph identity, including separate surgery previews. */
(function (root) {
  'use strict';
  root.createTracePane = function (host, api) {
    const { L, esc } = api, obs = root.LAObserve;
    const cache = new WeakMap();
    let c, state, scope;
    const $ = id => host.querySelector('#' + id);
    const badge = (msg, cls) => '<span class="badge ' + cls + '">' + esc(msg) + '</span>';
    const note = (msg, warn) => '<p class="tr-note' + (warn ? ' warn' : '') + '">' + esc(msg) + '</p>';
    function name(id) {
      if (id === null) return L('未施加故障', 'No injected fault');
      const n = c.g.nodes[c.idx[id]];
      return n && n.label && n.label !== id ? n.label + ' (' + id + ')' : id;
    }
    function btn(action, text, arg, cls) {
      return '<button type="button" class="btn sm ' + (cls || '') + '" data-tr="' + action + '" data-arg="' +
        esc(arg == null ? '' : arg) + '">' + esc(text) + '</button>';
    }
    const row = str => '<div class="tr-row">' + str + '</div>';
    function details(id, title, body) {
      return '<details id="' + id + '"><summary>' + esc(title) + '</summary>' + body + '</details>';
    }
    function problem(reason) {
      const text = {
        size: L('仅支持至多 250 个节点。', 'Use at most 250 nodes.'),
        'override-cost': L('覆盖关系的试算超出预算，暂不提供定位建议。', 'Override analysis exceeds the work limit.'),
        budget: L('精确求解超出预算。', 'Exact analysis exceeds the work limit.'),
        targets: L('请检查是否标出了有效目标。', 'Check target selection.')
      };
      return note(text[reason] || L('无法计算，请检查输入图及本地脚本。', 'Check graph and local scripts.'), true);
    }
    function scan(pinned) {
      const a = obs.analyze(c, { pinned });
      state.a = a;
      if (!a.recommended || !a.recommended.length) state.mark = false;
      if (a.status === 'unsupported') return;
      // A pinned column can be dropped. Forget its reading as well.
      const valid = new Set(a.targets.concat(a.pinned));
      for (const id of state.readings.keys()) if (!valid.has(id)) state.readings.delete(id);
    }
    function context() {
      return '<div class="tr-context">' + badge(scope.preview ? L('手术预览图', 'Preview') : L('当前图', 'Current'), scope.preview ? 'amber' : 'cyan') +
        '<span>' + esc(scope.name) + '</span></div>' + (scope.partial ? note(L('使用扫描保留的子图，未覆盖所有文件。', 'Only the retained subgraph is analysed.'), true) : '');
    }
    function comparison(a) {
      if (!state.before || state.before.base !== scope.base)
        state.before = { base: scope.base, result: obs.analyze(scope.base) };
      const prev = state.before.result;
      if (prev.status === 'unsupported') return '';
      const same = (x, y) => x.length === y.length && x.every(v => y.includes(v));
      const comparable = same(a.targets, prev.targets) && same(a.faults, prev.faults);
      return '<div class="tr-block"><b>' + L('手术前后 · 两种能力', 'Before / preview') + '</b>' +
        '<p>W(1)　' + esc(scope.wBefore) + ' → ' + esc(scope.wNow) + '</p><p>' + L('仅目标能定位', 'Targets only') + '　' +
        prev.before.unique + '/' + prev.faults.length + ' → ' + a.before.unique + '/' + a.faults.length + '</p><p>' +
        L('全观测能定位', 'All sensors') + '　' + prev.after.unique + '/' + prev.faults.length + ' → ' + a.after.unique + '/' + a.faults.length + '</p>' +
        note(comparable ? L('两项分别衡量最低保留率和定位能力。', 'Survival and localization use different measures.') :
          L('目标或故障集合已变，请分别看待两个比例。', 'Different targets or fault sets. Compare with care.'), !comparable) + '</div>';
    }
    function metricLine(label, s, n) {
      return '<div class="tr-meter"><div>' + esc(label) + '<strong>' + s.unique + ' / ' + n + '</strong></div><div class="tr-track"><i style="width:' +
        (n ? 100 * s.unique / n : 0) + '%"></i></div></div>';
    }
    function idsLine(ids, limit) {
      return ids.slice(0, limit).map(x => esc(name(x))).join(L('、', ', ')) + (ids.length > limit ? ' … (+' + (ids.length - limit) + ')' : '');
    }
    function groups(title, sets, id) {
      if (!sets.length) return '';
      return details(id, title + ' · ' + sets.length, sets.map((g, i) => '<div class="tr-group"><b>G' + (i + 1) + '</b> ' + idsLine(g, g.length) + '</div>').join(''));
    }
    function faultPanel() {
      if (!obs) return problem();
      if (!state.a) scan([]);
      const a = state.a;
      if (a.status === 'unsupported') return context() + problem(a.reason);
      const n = a.faults.length, exact = a.status === 'exact';
      const title = a.upper ? (exact ? L('最少再看 ' + a.upper + ' 个点', 'Observe ' + a.upper + ' more') :
        L('可行方案加看 ' + a.upper + ' 个点', 'Plan: add ' + a.upper + ' points')) : L('无需额外观测点', 'No extra sensors needed');
      let h = context() + '<div class="tr-hero"><div class="tr-row"><strong>' + title + '</strong>' +
        badge(exact ? L('已证最少', 'Minimum proven') : L('最优数 ', 'Bounds ') + a.lower + '–' + a.upper, exact ? 'green' : 'amber') + '</div>' +
        '<p>' + L('能唯一定位的单点故障', 'Uniquely identifiable single faults') + '</p>' +
        metricLine(L('只看目标', 'Targets'), a.before, n) +
        (a.pinned.length ? metricLine(L('当前记录', 'Pinned'), a.current, n) : '') +
        metricLine(L('按建议记录', 'With plan'), a.after, n) +
        '<p class="tr-muted">' + L('只看目标时，有 ', 'Targets alone hide ') +
        '<b>' + a.before.hidden.length + '</b>' + L(' 种故障与未干预时表现相同。', ' faults.') +
        (a.before.hidden.length ? ' ' + idsLine(a.before.hidden, 3) : '') + '</p></div>';
      if (!exact) h += note(L('已到搜索预算。上界方案可复查，最少数量仍在上下界之间。', 'Search cap reached. The upper bound is feasible, optimality is open.'), true);
      if (a.after.groups.length) h += note(L('即使查看全部许可节点，仍有 ' + a.after.groups.length + ' 组无法区分。方案只保证达到可区分上限。',
        'Indistinguishable groups even with all sensors: ' + a.after.groups.length + '. The plan reaches that limit.'), true);
      if (a.paradox.length) h += note(L('涉及覆盖冲突，按现有传播规则解释。请复查节点 ', 'Override conflicts under current propagation rules: ') + a.paradox.map(name).join(', '), true);
      if (scope.preview) h += comparison(a);
      h += '<div class="tr-actions">' + btn('diagnose', L('用读数反查', 'Diagnose')) +
        btn('pins', L('已有记录点', 'Existing points') + ' · ' + a.pinned.length) + btn('save', L('导出', 'Export')) + '</div>';
      h += '<div id="tr-live"></div>' + details('tr-diag', L('根据观测反查故障', 'Diagnose observed states'),
        note(L('选取你确实知道的读数。未填的值保持未知。', 'Enter known readings only. Empty values remain unknown.')) +
        '<div id="tr-match" aria-live="polite"></div><div id="tr-inputs"></div>' +
        row(btn('use', L('填入当前模拟', 'Read simulation')) + btn('clear', L('清空读数', 'Clear'))));
      h += details('tr-pins', L('配置已有观测点', 'Set existing sensors'),
        note(L('目标始终纳入方案。勾选你已经记录的点，计算还缺哪些。', 'Targets are always visible. Choose sensors you already have.')) +
        (a.candidates.length ? '<div class="tr-scroll">' + a.candidates.map((id, i) => '<label class="tr-check"><input type="checkbox" data-pin="' + i + '"' +
          (a.pinned.includes(id) ? ' checked' : '') + '>' + esc(name(id)) + '</label>').join('') + '</div>' + row(btn('reset', L('只保留目标', 'Targets only'))) :
          note(L('没有额外可观测的节点。', 'No additional eligible nodes.'))));
      if (a.recommended.length) {
        h += '<h3>' + L('增设记录点', 'Additional sensors') + '</h3>' + row(btn('accept', L('全部加入试算', 'Try all'), '', 'primary') +
          btn('highlight', state.mark ? L('隐藏标记', 'Hide marks') : L('在图上标记', 'Mark on graph'))) +
          note(L('查看一对故障如何由该点区分。点击情形即可替换画布上的模拟。', 'Each pair needs this point within the plan. Click a scenario to replace the canvas simulation.'));
        if (state.mark) h += note(L('图上蓝点表示建议，绿点表示已记录。', 'Blue dots mark suggestions, green dots mark pinned sensors.'));
        h += a.witnesses.map(p => '<article class="tr-sensor"><div class="tr-row">' +
          '<button class="tr-link" type="button" data-locate="' + esc(p.id) + '">' + esc(name(p.id)) + '</button>' +
          (p.forced ? badge(L('必选', 'Required'), 'cyan') : '') +
          btn('add', L('加入', 'Add'), a.candidates.indexOf(p.id)) + '</div>' +
          [p.a, p.b].map((x, j) => '<div class="tr-proof">' + btn('run', name(x), a.faults.indexOf(x), 'tr-link') +
            '<b class="' + ((j ? p.bOk : p.aOk) ? 'tr-good' : 'warn') + '">' + ((j ? p.bOk : p.aOk) ? L('可用', 'Up') : L('不可用', 'Down')) + '</b></div>').join('') + '</article>').join('');
      }
      h += groups(L('当前仍混淆', 'Currently ambiguous'), a.current.groups, 'tr-ambiguous') +
        groups(L('全部观测仍混淆', 'Irreducible groups'), a.after.groups, 'tr-residual');
      h += details('tr-scope', L('假设与口径', 'Assumptions'), note(L('按正常或恰好一个节点直接失效，比较各点可用状态。包括目标本身失效。跳过虚拟和休眠故障源。这里只建议读哪些状态，不会写入日志或改动你的图。',
        'Baseline or one failed node, including a target. Virtual and dormant fault sources are excluded. Observations are availability bits. No logs or graph edits.')) +
        note(L('目标 ' + a.targets.length + ' 个，单点故障 ' + n + ' 种。它们与 W(1) 的失效范围可以不同。求最少新增点以区分所有能区分的情形。必选表示这对情形只能靠该点区分。',
          a.targets.length + ' targets, ' + n + ' faults. Fault sets can differ from W(1). Minimize extra sensors separating all distinguishable pairs. Required means only this sensor separates its pair.')));
      return h;
    }
    function live(pulled) {
      if (host.hidden || !state || !$('tr-live')) return;
      const a = state.a, id = pulled.length ? pulled[0] : null;
      if (!a || a.status === 'unsupported') return;
      const valid = pulled.length <= 1 && (id === null || a.faults.includes(id));
      const group = valid && a.current.groups.find(g => g.includes(id));
      $('tr-live').innerHTML = !valid ? note(L('当前模拟超出单点范围，仍可手填读数。', 'Outside the single-fault model. Manual entry is available.'), true) :
        '<div class="tr-live"><b>' + L('画布模拟', 'Simulation') + '</b> ' + esc(name(id)) +
        (group ? '<br>' + L('按现有读数也可能是 ', 'Also consistent with ') + idsLine(group.filter(x => x !== id), 3) : ' · ' + L('可单独识别', 'Identifiable')) + '</div>';
      $('tr-live').dataset.valid = valid ? 'yes' : 'no';
      host.querySelector('[data-tr="use"]').disabled = !valid;
    }
    function fields() {
      const ids = state.a.targets.concat(state.a.pinned);
      $('tr-inputs').innerHTML = ids.length ? '<div class="tr-scroll">' + ids.map((id, i) =>
        '<label class="tr-reading"><span>' + esc(name(id)) + '</span><select data-reading="' + i + '">' +
        [[undefined, L('未知', 'Unknown')], [true, L('可用', 'Up')], [false, L('不可用', 'Down')]].map((o, j) =>
          '<option value="' + j + '"' + (state.readings.get(id) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
        '</select></label>').join('') + '</div>' : '';
      match();
    }
    function match() {
      const a = state.a;
      const r = obs.match(c, a, Array.from(state.readings, ([id, ok]) => ({ id, ok })));
      if (r.status !== 'exact') { $('tr-match').innerHTML = problem(r.reason); return; }
      const m = r.matches, p = r.next;
      let html = m.length ? '<b>' + (m.length === 1 ? L('只符合一种情形', 'One possible scenario') : L('仍可能的情形', 'Possible scenarios') + ' · ' + m.length) + '</b><p>' + idsLine(m, 6) + '</p>' +
        (m.length > 6 ? details('tr-possible', L('查看全部情形', 'All possibilities'), '<div class="tr-scroll">' + idsLine(m, m.length) + '</div>') : '') :
        note(L('没有相符情形。请检查读数、并发故障和图中遗漏的依赖。', 'No match. Check readings, concurrent faults and missing dependencies.'), true);
      if (p) {
        html += '<div class="tr-next">' + L('建议下一步查 ', 'Check next: ') + '<b>' + esc(name(p.id)) + '</b><br>' +
          L('可用时剩 ' + p.yes + ' 种，不可用时剩 ' + p.no + ' 种。', p.yes + ' if up, ' + p.no + ' if down.') +
          btn(p.pinned ? 'focus' : 'extra', p.pinned ? L('填读数', 'Enter') : L('加入并查', 'Add sensor'),
            p.pinned ? a.targets.concat(a.pinned).indexOf(p.id) : a.candidates.indexOf(p.id)) + '</div>';
      } else if (m.length > 1) html += note(L('这些情形在所有可见点上都同答，需要额外类型的证据。', 'All permitted signals agree. Further evidence is needed.'), true);
      $('tr-match').innerHTML = html;
    }
    function paint() {
      const a = state.a;
      if (a && state.mark && a.status !== 'unsupported') api.mark(a.pinned, a.recommended);
      else api.mark([], []);
    }
    function draw() {
      host.innerHTML = faultPanel();
      if ($('tr-inputs')) { fields(); live(api.pulled()); }
      paint();
    }
    function render(graph, contextInfo) {
      const same = c === graph && scope && scope.base === contextInfo.base &&
        ['lang', 'name', 'partial', 'preview', 'wBefore', 'wNow'].every(k => scope[k] === contextInfo[k]);
      c = graph; scope = contextInfo;
      if (!cache.has(c)) cache.set(c, { readings: new Map(), mark: false });
      state = cache.get(c);
      if (!same) draw();
      else { paint(); live(api.pulled()); }
    }
    function jump(id) {
      const target = $(id);
      if (!target) return;
      if (target.tagName === 'DETAILS') target.open = true;
      target.scrollIntoView({ block: 'nearest' });
    }
    function update(keep) {
      const opened = Array.from(host.querySelectorAll('details[open]'), e => e.id);
      const scroll = $('tr-pins') && $('tr-pins').querySelector('.tr-scroll');
      const offset = scroll ? scroll.scrollTop : 0;
      const pos = host.parentElement.scrollTop;
      draw();
      opened.forEach(id => { if ($(id)) $(id).open = true; });
      if ($('tr-pins') && $('tr-pins').querySelector('.tr-scroll')) $('tr-pins').querySelector('.tr-scroll').scrollTop = offset;
      if (keep && $(keep)) $(keep).focus({ preventScroll: true });
      host.parentElement.scrollTop = pos;
    }
    function focusRead(i) {
      const item = host.querySelector('[data-reading="' + i + '"]');
      if (item) { item.focus(); item.scrollIntoView({ block: 'nearest' }); }
    }
    function save() {
      const a = state.a;
      const readings = Array.from(state.readings, ([id, ok]) => ({ id, ok }));
      const report = {
        type: 'single-fault-observation',
        graph: scope.name,
        preview: scope.preview,
        partial: scope.partial,
        result: a,
        readings: readings,
        match: obs.match(c, a, readings)
      };
      api.save('observe', report);
    }
    host.addEventListener('change', e => {
      const el = e.target;
      if (el.hasAttribute('data-pin')) {
        const id = state.a.candidates[+el.dataset.pin], pins = state.a.pinned;
        scan(el.checked ? pins.concat(id) : pins.filter(v => id !== v));
        update();
        const active = host.querySelector('[data-pin="' + el.dataset.pin + '"]');
        if (active) active.focus({ preventScroll: true });
      } else if (el.hasAttribute('data-reading')) {
        const id = state.a.targets.concat(state.a.pinned)[+el.dataset.reading];
        if (el.value === '0') state.readings.delete(id); else state.readings.set(id, el.value === '1');
        match();
      }
    });
    host.addEventListener('click', e => {
      const el = e.target.closest('[data-tr]');
      if (!el) return;
      const op = el.dataset.tr, arg = el.dataset.arg;
      if (op === 'save') { save(); return; }
      const a = state.a;
      if (op === 'diagnose' || op === 'pins') { jump(op === 'pins' ? 'tr-pins' : 'tr-diag'); return; }
      if (op === 'highlight') { state.mark = !state.mark; update(); return; }
      if (op === 'run') { api.simulate(+arg < 0 ? [] : [a.faults[+arg]]); return; }
      if (op === 'focus') { focusRead(+arg); return; }
      if (op === 'use' || op === 'clear') {
        const ids = a.targets.concat(a.pinned);
        if (op === 'use') {
          const f = api.pulled();
          if (f.length > 1) return;
          const data = obs.readout(c, f.length ? f[0] : null, ids);
          if (!data) return;
          state.readings = new Map(ids.map((id, i) => [id, data[i]]));
        } else state.readings.clear();
        fields(); jump('tr-match'); return;
      }
      const add = a.candidates[+arg];
      if (op === 'accept') scan(a.pinned.concat(a.recommended));
      if (op === 'reset') scan([]);
      if (op === 'add' || op === 'extra') scan(a.pinned.concat(add));
      update();
      if (op === 'extra') focusRead(state.a.targets.concat(state.a.pinned).indexOf(add));
      if (op === 'accept') jump('tr-diag');
    });
    return { render, live, paint };
  };
})(window);
