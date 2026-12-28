/* Logic Auditor — observability workspace (stepwise diagnosis, budget probes & full cover).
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
    function details(id, title, body, open) {
      return '<details id="' + id + '"' + (open ? ' open' : '') + '><summary>' + esc(title) + '</summary>' + body + '</details>';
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
      state.budgetPlan = null;
      if (!a.recommended || !a.recommended.length) state.mark = false;
      if (a.status === 'unsupported') return;
      if (a.upper >= 2) {
        const opts = budgetChoices(a.upper);
        if (!opts.includes(state.budgetK)) state.budgetK = opts.includes(2) ? 2 : opts[0];
      } else {
        state.budgetK = 0;
      }
      // A pinned column can be dropped. Forget its reading as well.
      const valid = new Set(a.targets.concat(a.pinned));
      for (const id of state.readings.keys()) if (!valid.has(id)) state.readings.delete(id);
    }
    function budgetChoices(upper) {
      return [1, 2, 3, 5].filter(k => k < upper);
    }
    function currentBudget(a) {
      if (!obs.budgetPlan || a.status === 'unsupported' || a.upper < 2 || !state.budgetK) return null;
      if (!state.budgetPlan || state.budgetPlan.requested !== state.budgetK) {
        state.budgetPlan = obs.budgetPlan(c, a, state.budgetK);
      }
      return state.budgetPlan;
    }
    function context() {
      return '<div class="tr-context">' + badge(scope.preview ? L('手术预览图', 'Preview') : L('当前图', 'Current'), scope.preview ? 'amber' : 'cyan') +
        '<span>' + esc(scope.name) + '</span></div>' +
        (scope.partial ? note(L('使用扫描保留的子图，未覆盖所有文件。', 'Only the retained subgraph is analysed.'), true) : '') +
        (scope.warning ? note('⚠ ' + scope.warning, true) : '');
    }
    function comparison(a) {
      if (!state.before || state.before.base !== scope.base)
        state.before = { base: scope.base, result: obs.analyze(scope.base) };
      const prev = state.before.result;
      if (prev.status === 'unsupported') return '';
      const same = (x, y) => x.length === y.length && x.every(v => y.includes(v));
      const comparable = same(a.targets, prev.targets) && same(a.faults, prev.faults);
      return '<div class="tr-block"><b>' + L('手术前后 · 两种能力', 'Before / preview') + '</b>' +
        '<p>W(1)　' + esc(scope.wBefore) + ' → ' + esc(scope.wNow) + '</p>' +
        '<p>' + L('逐步排查最多', 'Stepwise max') + '　' + prev.stepwise.max + ' → ' + a.stepwise.max + L(' 次', ' checks') + '</p>' +
        '<p>' + L('仅目标能定位', 'Targets only') + '　' + prev.before.unique + '/' + prev.faults.length + ' → ' + a.before.unique + '/' + a.faults.length + '</p>' +
        '<p>' + L('全观测能定位', 'All sensors') + '　' + prev.after.unique + '/' + prev.faults.length + ' → ' + a.after.unique + '/' + a.faults.length + '</p>' +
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
    function budgetBlock(a) {
      const choices = budgetChoices(a.upper);
      if (!choices.length) return '';
      const bp = currentBudget(a);
      if (!bp || bp.status === 'unsupported') return '';
      const isExact = bp.status === 'exact';
      const pills = choices.map(k =>
        '<button type="button" class="tr-pill' + (k === state.budgetK ? ' on' : '') + '" data-tr="budget" data-arg="' + k + '">' +
        L('只装 ' + k + ' 个', 'Add ' + k) + '</button>').join('');
      const probeBtns = bp.probes.map(id =>
        '<button class="tr-link tr-chip" type="button" data-locate="' + esc(id) + '">' + esc(name(id)) + '</button>').join(' ');
      return '<div class="tr-block tr-budget"><div class="tr-row"><b>' + L('预算有限？只装几个最划算', 'Limited budget? Best probes to add') + '</b>' +
        badge(isExact ? L('精确最优', 'Optimal for k') : L('启发式方案', 'Heuristic'), isExact ? 'cyan' : 'amber') + '</div>' +
        '<div class="tr-pills">' + pills + '</div>' +
        '<p class="tr-probes">' + L('建议优先装：', 'Recommended: ') + probeBtns + '</p>' +
        '<p class="tr-muted">' +
        L('最大混淆组 ', 'Largest ambiguous group ') + '<strong>' + bp.before.largest + ' → ' + bp.after.largest + '</strong>' +
        L(' · 唯一定位 ', ' · Uniquely located ') + '<strong>' + bp.before.unique + ' → ' + bp.after.unique + '</strong>/' + a.faults.length +
        L(' · 逐步排查最多 ', ' · Stepwise max ') + '<strong>' + bp.stepwiseBefore.max + ' → ' + bp.stepwiseAfter.max + '</strong>' + L(' 次', '') + '</p>' +
        row(btn('budget-apply', L('把这 ' + bp.probes.length + ' 个加入试算', 'Pin these ' + bp.probes.length), '', 'primary') +
          btn('budget-mark', state.mark === 'budget' ? L('隐藏标记', 'Hide marks') : L('在图上标记', 'Mark on graph'))) +
        '</div>';
    }
    function faultPanel() {
      if (!obs) return problem();
      if (!state.a) scan([]);
      const a = state.a;
      if (a.status === 'unsupported') return context() + problem(a.reason);
      const n = a.faults.length, exact = a.status === 'exact', sw = a.stepwise || { max: 0, avg: 0 }, hasResidual = a.after.groups.length > 0;
      const title = sw.max
        ? (hasResidual
          ? L('出故障时，最多查 ' + sw.max + ' 次，剩下不超过 ' + a.after.largest + ' 种可能', 'At most ' + sw.max + ' checks, narrowing to ≤ ' + a.after.largest + ' possibilities')
          : L('出故障时，最多查 ' + sw.max + ' 次就能找到', 'At most ' + sw.max + ' checks to locate a fault'))
        : L('无需额外观测点', 'No extra sensors needed');
      const subBadge = sw.max
        ? badge(L('平均 ' + sw.avg.toFixed(1) + ' 次', 'Avg ' + sw.avg.toFixed(1)), 'cyan')
        : badge(L('已达上限', 'At limit'), 'green');
      let h = context() + '<div class="tr-hero"><div class="tr-row"><strong>' + title + '</strong>' + subBadge + '</div>' +
        (sw.max
          ? '<p class="tr-muted">' + (hasResidual
              ? L('按下方「逐步反查」依次核对即可。若想平时一次装齐固定监控达到可区分上限，', 'Follow step-by-step checks below. To reach the localization limit upfront without follow-up checks, ')
              : L('按下方「逐步反查」依次核对即可。若想平时一次装齐固定监控（无需逐步查），', 'Follow step-by-step checks below. To distinguish all faults upfront without follow-up checks, ')) +
            (exact
              ? L('最少还需装 <b>' + a.upper + '</b> 个点（已证最少）。', 'add at least <b>' + a.upper + '</b> sensors (minimum proven).')
              : L('可行方案为 <b>' + a.upper + '</b> 个点（最少在 ' + a.lower + '–' + a.upper + ' 之间）。', 'a feasible plan adds <b>' + a.upper + '</b> sensors (bounds ' + a.lower + '–' + a.upper + ').')) + '</p>'
          : '<p class="tr-muted">' + L('现有观测点已达到单点故障的区分上限。', 'Current sensors already reach the single-fault localization limit.') + '</p>') +
        '<p>' + L('能唯一定位的单点故障', 'Uniquely identifiable single faults') + '</p>' +
        metricLine(L('只看目标', 'Targets'), a.before, n) +
        (a.pinned.length ? metricLine(L('当前记录', 'Pinned'), a.current, n) : '') +
        metricLine(L('全区分上限', 'With full plan'), a.after, n) +
        '<p class="tr-muted">' + L('只看目标时，有 ', 'Targets alone hide ') +
        '<b>' + a.before.hidden.length + '</b>' + L(' 种故障与未干预时表现相同。', ' faults.') +
        (a.before.hidden.length ? ' ' + idsLine(a.before.hidden, 3) : '') + '</p></div>';
      if (!exact) h += note(L('固定监控方案已到搜索预算。上界方案可复查，最少数量仍在上下界之间。', 'Static placement hit the search cap. The upper bound is feasible; optimality is open.'), true);
      if (a.after.groups.length) h += note(L('即使查看全部许可节点，仍有 ' + a.after.groups.length + ' 组无法区分。方案只保证达到可区分上限。',
        'Indistinguishable groups even with all sensors: ' + a.after.groups.length + '. The plan reaches that limit.'), true);
      if (a.paradox.length) h += note(L('涉及覆盖冲突，按现有传播规则解释。请复查节点 ', 'Override conflicts under current propagation rules: ') + a.paradox.map(name).join(', '), true);
      if (scope.preview) h += comparison(a);
      h += '<div class="tr-actions">' + btn('diagnose', L('逐步反查故障', 'Step-by-step diagnose'), '', 'primary') +
        btn('pins', L('已有监控点', 'Existing sensors') + ' · ' + a.pinned.length) + btn('save', L('导出', 'Export')) + '</div>';
      h += '<div id="tr-live"></div>' + details('tr-diag', L('根据观测逐步反查故障', 'Step-by-step fault diagnosis'),
        note(L('填入你目前确认的状态，未填的留「未知」。系统会提示下一步查哪一个最省事。', 'Enter known readings only. Leave unknown nodes blank to get the next best check.')) +
        '<div id="tr-match" aria-live="polite"></div><div id="tr-inputs"></div>' +
        row(btn('use', L('填入当前模拟', 'Read simulation')) + btn('clear', L('清空读数', 'Clear'))));
      h += budgetBlock(a);
      h += details('tr-pins', L('配置已有观测点', 'Set existing sensors'),
        note(L('目标始终纳入方案。勾选你已经监控的点，重新计算还缺哪些。', 'Targets are always visible. Choose sensors you already have.')) +
        (a.candidates.length ? '<div class="tr-scroll">' + a.candidates.map((id, i) => '<label class="tr-check"><input type="checkbox" data-pin="' + i + '"' +
          (a.pinned.includes(id) ? ' checked' : '') + '>' + esc(name(id)) + '</label>').join('') + '</div>' + row(btn('reset', L('只保留目标', 'Targets only'))) :
          note(L('没有额外可观测的节点。', 'No additional eligible nodes.'))));
      if (a.recommended.length) {
        const fullHead = L('平时一次装齐固定监控（' + (exact ? '已证最少 ' : '可行方案 ') + a.upper + ' 个）',
          'Install all static sensors upfront (' + (exact ? 'min proven ' : 'plan ') + a.upper + ')');
        let fullBody = row(btn('accept', L('全部加入试算', 'Try all')) +
          btn('highlight', state.mark === 'full' ? L('隐藏标记', 'Hide marks') : L('在图上标记', 'Mark on graph'))) +
          note(L('每个建议点都附带一对只能由它分开的故障见证。点击情形即可替换画布模拟。', 'Each pair needs this point within the plan. Click a scenario to replace the canvas simulation.'));
        if (state.mark) fullBody += note(L('图上蓝点表示建议，绿点表示已监控。', 'Blue dots mark suggestions, green dots mark pinned sensors.'));
        fullBody += a.witnesses.map(p => '<article class="tr-sensor"><div class="tr-row">' +
          '<button class="tr-link" type="button" data-locate="' + esc(p.id) + '">' + esc(name(p.id)) + '</button>' +
          (p.forced ? badge(L('必选', 'Required'), 'cyan') : '') +
          btn('add', L('加入', 'Add'), a.candidates.indexOf(p.id)) + '</div>' +
          [p.a, p.b].map((x, j) => '<div class="tr-proof">' + btn('run', name(x), a.faults.indexOf(x), 'tr-link') +
            '<b class="' + ((j ? p.bOk : p.aOk) ? 'tr-good' : 'warn') + '">' + ((j ? p.bOk : p.aOk) ? L('可用', 'Up') : L('不可用', 'Down')) + '</b></div>').join('') + '</article>').join('');
        h += details('tr-full', fullHead, fullBody, a.upper <= 4);
      }
      h += groups(L('当前仍混淆', 'Currently ambiguous'), a.current.groups, 'tr-ambiguous') +
        groups(L('全部观测仍混淆', 'Irreducible groups'), a.after.groups, 'tr-residual');
      h += details('tr-scope', L('假设与口径', 'Assumptions'), note(L('按正常或恰好一个节点直接失效，比较各点可用状态（含目标本身失效；跳过虚拟和休眠故障源）。最适合流程、服务架构、CI 流水线与电路规划。不会写入日志或改动原图。',
        'Baseline or one failed node, including targets (virtual and dormant sources excluded). Best suited for workflows, services, pipelines, and circuits. No logs or graph edits.')) +
        note(L('目标 ' + a.targets.length + ' 个，单点故障 ' + n + ' 种。逐步排查次数按「下一步建议」单步最坏最小策略实测；一次装齐按最小命中集求解（必选表示这对情形只能靠该点区分）。',
          a.targets.length + ' targets, ' + n + ' faults. Stepwise counts follow the one-step minimax policy; upfront placement solves minimum hitting set (Required means only this sensor separates its pair).')));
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
    function splitReadings() {
      const hard = [], suspect = [];
      for (const [id, v] of state.readings) {
        if (v === 'suspect') suspect.push(id);
        else if (typeof v === 'boolean') hard.push({ id, ok: v });
      }
      return { hard, suspect };
    }
    function fields() {
      const ids = state.a.targets.concat(state.a.pinned);
      $('tr-inputs').innerHTML = ids.length ? '<div class="tr-scroll">' + ids.map((id, i) =>
        '<label class="tr-reading"><span>' + esc(name(id)) + '</span><select data-reading="' + i + '">' +
        [[undefined, L('未知', 'Unknown')], [true, L('可用', 'Up')], [false, L('不可用', 'Down')], ['suspect', L('疑似（慢/异常）', 'Suspect (slow)')]].map((o, j) =>
          '<option value="' + j + '"' + (state.readings.get(id) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
        '</select></label>').join('') + '</div>' : '';
      match();
    }
    function match() {
      const a = state.a, sp = splitReadings();
      const r = obs.match(c, a, sp.hard, sp.suspect.length ? { suspect: sp.suspect } : undefined);
      if (r.status !== 'exact') { $('tr-match').innerHTML = problem(r.reason); return; }
      const m = r.matches, p = r.next;
      let html = '';
      if (!m.length) {
        html = note(L('没有相符情形。请检查读数、并发故障和图中遗漏的依赖；拿不准的慢节点请改选「疑似」。', 'No match. Check readings, concurrent faults, and missing dependencies; mark slow/uncertain nodes as Suspect.'), true);
      } else if (r.suspect && r.suspect.length) {
        const pr = r.prioritized || [], ot = r.otherMatches || [];
        if (pr.length) {
          const fmt = x => esc(name(x.id)) + (x.total > 1 ? ' (' + x.explained + '/' + x.total + ')' : '');
          html += '<b>' + L('优先排查（能解释疑似点）', 'Priority suspects') + ' · ' + pr.length + '</b><p>' +
            pr.slice(0, 6).map(fmt).join(L('、', ', ')) + (pr.length > 6 ? ' … (+' + (pr.length - 6) + ')' : '') + '</p>' +
            (pr.length > 6 ? details('tr-prio-all', L('查看全部优先嫌疑', 'All priority suspects'), '<div class="tr-scroll">' + pr.map(fmt).join(L('、', ', ')) + '</div>') : '');
        } else {
          html += note(L('当前硬约束下，没有单一故障会波及所标疑似节点；已保留全部相容情形供核对。若入口/下游只是变慢而非完全正常，请把入口也从「可用」改标为「疑似」。', 'No single compatible fault impacts the marked suspect node(s); all compatible scenarios are kept below. If an entry/downstream node is merely slow, mark it as Suspect instead of Up.'), true);
        }
        html += note(L('「疑似」不做硬排除，避免因半死不活/超时误杀真凶。', 'Suspect nodes never hard-eliminate candidates, avoiding false negatives on slow/degraded states.'));
        if (ot.length) {
          html += details('tr-other-matches', L('其余相容情形（未波及疑似点）', 'Other compatible scenarios') + ' · ' + ot.length,
            '<div class="tr-scroll">' + idsLine(ot, ot.length) + '</div>');
        }
      } else {
        html = '<b>' + (m.length === 1 ? L('只符合一种情形', 'One possible scenario') : L('仍可能的情形', 'Possible scenarios') + ' · ' + m.length) + '</b><p>' + idsLine(m, 6) + '</p>' +
          (m.length > 6 ? details('tr-possible', L('查看全部情形', 'All possibilities'), '<div class="tr-scroll">' + idsLine(m, m.length) + '</div>') : '');
      }
      if (p) {
        html += '<div class="tr-next">' + L('建议下一步查 ', 'Check next: ') + '<b>' + esc(name(p.id)) + '</b><br>' +
          (p.focus
            ? L('在最高嫌疑层中：可用剩 ' + p.focusYes + ' 种，不可用剩 ' + p.focusNo + ' 种（全部相容 ' + p.yes + '/' + p.no + '）。',
              'Among top-tier suspects: ' + p.focusYes + ' if up, ' + p.focusNo + ' if down (overall ' + p.yes + '/' + p.no + ').')
            : L('可用时剩 ' + p.yes + ' 种，不可用时剩 ' + p.no + ' 种。', p.yes + ' if up, ' + p.no + ' if down.')) +
          btn(p.pinned ? 'focus' : 'extra', p.pinned ? L('填读数', 'Enter') : L('加入并查', 'Add sensor'),
            p.pinned ? a.targets.concat(a.pinned).indexOf(p.id) : a.candidates.indexOf(p.id)) + '</div>';
      } else if (m.length > 1) html += note(L('这些情形在所有可见点上都同答，需要额外类型的证据。', 'All permitted signals agree. Further evidence is needed.'), true);
      $('tr-match').innerHTML = html;
    }
    function paint() {
      const a = state.a;
      if (!a || a.status === 'unsupported' || !state.mark) { api.mark([], []); return; }
      if (state.mark === 'budget') {
        const bp = currentBudget(a);
        api.mark(a.pinned, bp && bp.probes ? bp.probes : []);
      } else {
        api.mark(a.pinned, a.recommended);
      }
    }
    function draw() {
      host.innerHTML = faultPanel();
      if ($('tr-inputs')) { fields(); live(api.pulled()); }
      paint();
    }
    function render(graph, contextInfo) {
      const same = c === graph && scope && scope.base === contextInfo.base &&
        ['lang', 'name', 'partial', 'warning', 'preview', 'wBefore', 'wNow'].every(k => scope[k] === contextInfo[k]);
      c = graph; scope = contextInfo;
      if (!cache.has(c)) cache.set(c, { readings: new Map(), mark: false, budgetK: 2, budgetPlan: null });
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
      const a = state.a, sp = splitReadings();
      const bp = currentBudget(a);
      const report = {
        type: 'single-fault-observation',
        graph: scope.name,
        preview: scope.preview,
        partial: scope.partial,
        result: a,
        budgetPlan: bp || undefined,
        readings: sp.hard,
        suspect: sp.suspect.length ? sp.suspect : undefined,
        match: obs.match(c, a, sp.hard, sp.suspect.length ? { suspect: sp.suspect } : undefined)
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
        if (el.value === '0') state.readings.delete(id);
        else if (el.value === '3') state.readings.set(id, 'suspect');
        else state.readings.set(id, el.value === '1');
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
      if (op === 'highlight') { state.mark = state.mark === 'full' ? false : 'full'; update(); return; }
      if (op === 'budget') {
        state.budgetK = +arg;
        state.budgetPlan = null;
        update();
        return;
      }
      if (op === 'budget-mark') { state.mark = state.mark === 'budget' ? false : 'budget'; update(); return; }
      if (op === 'budget-apply') {
        const bp = currentBudget(a);
        if (bp && bp.probes && bp.probes.length) {
          scan(a.pinned.concat(bp.probes));
          update();
          jump('tr-diag');
        }
        return;
      }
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
