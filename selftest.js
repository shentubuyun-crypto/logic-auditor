/* 引擎自检：node selftest.js —— v1.0–v1.6 全部断言都在这一个文件里（不依赖任何其它自测文件）：
   核对六个内置案例的彩蛋数字、传播语义、W(k) 与手术单重算 */
'use strict';
var E = require('./engine.js'), S = require('./scanner.js'), P = require('./presets.js');
var fails = 0;
function ok(cond, msg) { if (!cond) fails++; console.log((cond ? '  ✓ ' : '  ✗ ') + msg); }
function load(dsl) { var r = S.parseDSL(dsl); if (r.errors.length) { fails++; console.log('  ✗ DSL 错误', r.errors); } return E.compile(r.graph); }
function pct(x) { return (x * 100).toFixed(1) + '%'; }
var byId = {}; P.forEach(function (p) { byId[p.id] = p; });

console.log('几何原本');
var c = load(byId.elements.views[0].dsl), r = E.simulate(c, ['公设5']);
ok(c.N === 54 && c.T === 48, '54 节点 / 48 命题 (' + c.N + '/' + c.T + ')');
ok(r.keptTargets.length === 29, '抽掉第五公设保住 29/48 = ' + pct(1 - r.lostFrac));
ok(r.keptTargets.indexOf('I.31') >= 0 && r.keptTargets.indexOf('I.29') < 0, 'I.31 幸存、I.29 倒下');
ok(c.cyclic.length === 0, '无环');

console.log('费马大定理');
c = load(byId.wiles.views[0].dsl); r = E.simulate(c, ['Kolyvagin–Flach欧拉系']);
ok(c.N === 21, '21 节点 (' + c.N + ')');
ok(r.deadNodes === 7, '1993 塌方 7/21 = ' + pct(r.nodeFrac));
var eggs = byId.wiles.views[0].eggs, w94 = null;
eggs[1].run({ simOn: function (d, ids) { return E.simulate(d ? load(d) : c, ids); }, load: function (d) { w94 = d; c = load(d); }, chime: function () {}, card: function () {} });
ok(c.N === 21 && E.simulate(c, []).deadNodes === 0 && !c.idx['Kolyvagin–Flach欧拉系'] && c.idx['Taylor–Wiles拼补法'] != null, '1994 热替换后仍 21 节点且全部完好');
c = load(byId.wiles.views[1].dsl);
r = E.simulate(c, ['复分析·Weierstrass分解', '傅里叶分析·L²理论', '积分理论·逐项积分']);
ok(r.lostTargets.length === 0 && r.status['柯西初等证法'] === 'ok' && r.status['欧拉乘积证法'] === 'dead' && r.status['傅里叶证法'] === 'dead' && r.status['二重积分证法'] === 'dead', '巴塞尔：关掉高等分析后仅柯西证法存活，结论仍在');
var cv = E.wCurve(c);
ok(cv.points[3].w === 1 && cv.points[4].w === 0 && cv.points[4].exact, '巴塞尔 W(3)=100%, W(4)=0（精确）');

console.log('美国宪法');
c = load(byId.constitution.views[0].dsl); cv = E.wCurve(c);
ok(c.N === 26, '26 节点 (' + c.N + ')，目标 ' + c.T);
ok(cv.points[1].w >= 0.8, 'W(1) = ' + pct(cv.points[1].w) + '，最致命：' + cv.points[1].set.join(','));
r = E.simulate(c, ['第21修正案·废除禁酒']);
ok(r.revived.join() === '第18修正案·禁酒令', '撤回第 21 修正案 → 禁酒令复活');
ok(E.metrics(c).depth <= 3, '深度 ' + E.metrics(c).depth);

console.log('三体');
c = load(byId.threebody.views[0].dsl);
ok(c.N === 22 && c.T === 13, '22 节点 / 13 剧情');
r = E.simulate(c, ['太阳增益镜面']); ok(pct(r.lostFrac) === '92.3%', '太阳增益镜面 → ' + pct(r.lostFrac));
r = E.simulate(c, ['光速上限']); ok(pct(r.lostFrac) === '76.9%', '光速上限 → ' + pct(r.lostFrac));

console.log('代码 / 电路');
c = load(byId.mixed.views[0].dsl);
var ev = E.evaluate(c), sg = E.surgeries(c, ev, 'linear', 1), dg = E.diagnose(ev, sg);
ok(c.cyclic.length === 1 && c.comps[c.cyclic[0]].length === 3, '1 个 3 节点环');
ok(sg.falseRedundancy.length === 2, '2 处假冗余：' + sg.falseRedundancy.map(function (f) { return f.or + '⇐' + f.dominator; }).join('；'));
ok(!ev.curve.anyApprox, 'W(k) 全程精确：' + ev.curve.points.map(function (p) { return p.surv; }).join(','));
ok(dg.dominated, '诊断为 Dominated');
sg.list.forEach(function (p, i) {
  console.log('    手术' + (i + 1), p.kind, p.node || p.or || JSON.stringify(p.cuts), '| 增益', p.gain.toFixed(3), '| 环', c.cyclic.length, '→', p.after.c.cyclic.length, '| 无损', p.lossless, '| 最大半径', pct(ev.maxBlast), '→', pct(p.after.maxBlast), '| W:', p.after.curve.points.map(function (q) { return q.surv + '/' + p.after.curve.T; }).join(' '));
});
ok(sg.list.length === 3 && sg.list.some(function (p) { return p.kind === 'cycle' && p.after.c.cyclic.length === 0; }), '手术单含解环且解环后 0 环');
ok(sg.list.some(function (p) { return p.kind === 'redundancy'; }) && sg.list.some(function (p) { return p.kind === 'split' || p.kind === 'backup'; }), '手术单覆盖三类');

console.log('语义与边界');
c = E.compile({ nodes: [{ id: 'a', deps: ['b'] }, { id: 'b', deps: ['a', 'x'] }, { id: 'x' }, { id: 't', deps: ['a', 'y'], gate: 'or' }, { id: 'y' }] });
r = E.simulate(c, ['x']); ok(r.status.a === 'dead' && r.status.b === 'dead' && r.status.t === 'ok', '环内传播终止；OR 仍有一路存活');
r = E.simulate(c, ['x', 'y']); ok(r.status.t === 'dead', 'OR 全部前驱失效才失效');
c = E.compile({ nodes: [{ id: 's', deps: ['s'] }] }); ok(c.cyclic.length === 1 && E.simulate(c, ['s']).deadNodes === 1, '自环不死循环');
// 非单调修法：复活必须重新向下游传播
c = load('新法 ~> 旧法\n结论 <- 新法, 旧法 [or] [target]\n判决 <- 结论 [target]');
r = E.simulate(c, []); ok(r.status['旧法'] === 'dormant' && r.status['结论'] === 'ok' && r.lostTargets.length === 0, '基线：旧法休眠，结论成立');
r = E.simulate(c, ['新法']); ok(r.status['旧法'] === 'revived' && r.status['结论'] === 'ok' && r.status['判决'] === 'ok' && r.lostTargets.length === 0, '抽掉新法 → 旧法复活 → 结论与判决仍成立（' + r.status['结论'] + '）');
r = E.simulate(c, ['新法', '旧法']); ok(r.status['结论'] === 'dead' && r.status['判决'] === 'dead' && !r.revived.length, '新法旧法都抽掉 → 结论倒下');
var bl = E.blastAll(c).filter(function (b) { return b.id === '新法'; })[0]; cv = E.wCurve(c);
ok(bl.targets === 0 && cv.points[1].set.join() !== '新法', '爆炸半径榜与画布一致：新法单点震碎 0 个目标');
c = load('新法 ~> 旧法\n旧法 <- 授权\n结论 <- 旧法, 新法 [or] [target]');
r = E.simulate(c, ['新法', '授权']); ok(r.status['旧法'] === 'dormant' && r.status['结论'] === 'dead', '复活的旧法自身前驱不满足 → 不复活，结论倒下');
c = load('B ~> A\nC ~> B\nT <- A [target]');
r = E.simulate(c, []); ok(r.status.B === 'dormant' && r.status.A === 'revived' && r.status.T === 'ok', '链式覆盖基线：C 压住 B，B 压不住 A，A 生效');
r = E.simulate(c, ['C']); ok(r.status.B === 'revived' && r.status.A === 'dormant' && r.status.T === 'dead', '链式覆盖：抽 C → B 复活并继续压住 A');
c = load('A ~> B\nA <- B\nT <- A [target]'); r = E.simulate(c, []);
ok(c.paradox.join() === 'B' && r.status.B === 'dormant', '悖论覆盖（A 覆盖 B 又依赖 B）不振荡，B 保持休眠并被标记');
c = load('A ~> B\nB ~> A\nT <- A, B [or] [target]'); r = E.simulate(c, ['A']); ok(r.status.B === 'revived' && r.status.T === 'ok', '互相覆盖也终止');
// 原型链节点名：constructor / toString / __proto__ / hasOwnProperty 都是合法名字
var evil = 'constructor <- toString, __proto__\nvalueOf <- constructor, hasOwnProperty [or] [target]\n__proto__ ~> prototype\n终点 <- valueOf, prototype [or] [target] [group:constructor] [risk:high]';
pr = S.parseDSL(evil); ok(!pr.errors.length && pr.graph.nodes.length === 7, '原型链名字 DSL 解析：' + pr.graph.nodes.length + ' 个节点，0 报错');
c = E.compile(pr.graph); ok(c.N === 7 && c.E === 6 && c.idx['__proto__'] != null && c.idx['constructor'] != null, '编译 7 节点 / 6 边');
r = E.simulate(c, ['toString']); ok(r.status['constructor'] === 'dead' && r.status['valueOf'] === 'ok' && r.status['__proto__'] === 'ok', 'constructor 被连坐、valueOf 靠另一路存活');
r = E.simulate(c, ['__proto__']); ok(r.status['prototype'] === 'revived' && r.status['终点'] === 'ok' && r.status['constructor'] === 'dead', '抽掉 __proto__ → prototype 复活撑住终点');
ev = E.evaluate(c); sg = E.surgeries(c, ev, 'linear', 1); E.diagnose(ev, sg);
ok(ev.curve.points.length > 1 && isFinite(ev.expected), '原型链名字：W(k) / 期望存活 / 手术单全流程不抛错');
ok(S.parseDSL(S.toDSL(pr.graph)).graph.nodes.length === 7, '原型链名字 DSL 往返');
ok(S.parseDSL('x [risk:constructor]').errors.length === 1 && S.parseDSL('x [risk:constructor]').graph.nodes[0].risk === '', 'risk:constructor 被拒绝');
c = E.compile(JSON.parse('{"nodes":[{"id":"__proto__","deps":["constructor","toString"],"risk":"constructor","overrides":"oops"},{"id":"hasOwnProperty","deps":"bad"},{"id":"t","deps":["__proto__",null],"gate":"or","group":{"a":1}},null,7]}'));
r = E.simulate(c, ['constructor']); ok(c.N === 5 && r.status['__proto__'] === 'dead' && r.status.t === 'dead' && c.g.nodes[0].risk === '' && isFinite(E.evaluate(c).expected), '脏 JSON 导入（原型链 id、非法 risk / deps / overrides）不崩且传播正确');
ok(E.compile(null).N === 0 && E.compile({ nodes: 'x' }).N === 0, '空图 / 非法图不抛错');
cg = S.buildCodeGraph([{ path: 'main.js', text: "import './constructor'; import './toString'; require('./__proto__'); import './util';" }, { path: 'util.js', text: '' }]);
ok(cg.graph.nodes.length === 2 && cg.graph.nodes.filter(function (n) { return n.id === 'main.js'; })[0].deps.join() === 'util.js', '代码扫描：import ./constructor 不会凭空连到原型链');
// 大图：启发式并标注近似
var big = { nodes: [] }; for (var i = 0; i < 120; i++) big.nodes.push({ id: 'n' + i, deps: i < 40 ? [] : [('n' + (i % 40)), ('n' + ((i * 7) % 40))] });
var t0 = Date.now(); c = E.compile(big); cv = E.wCurve(c);
ok(cv.anyApprox && cv.points[1].exact, '120 节点大图自动切启发式（' + (Date.now() - t0) + 'ms）：' + cv.points.map(function (p) { return p.surv + (p.exact ? '' : '~'); }).join(' '));
var mono = true; for (i = 1; i < cv.points.length; i++) if (cv.points[i].surv > cv.points[i - 1].surv) mono = false; ok(mono, 'W(k) 单调不增');
// DSL 报错行号
var pr = S.parseDSL('A <- B,, C\n<- D\nE [risk:zzz]\nF [wat]\nG <- H [or]');
ok(pr.errors.map(function (e) { return e.line; }).join() === '1,2,3,4', 'DSL 错误行号 1,2,3,4');
ok(S.parseDSL(S.toDSL(S.parseDSL(byId.constitution.views[0].dsl).graph)).graph.nodes.length === 26, 'DSL 导出再导入往返一致');
// 代码依赖提取
var cg = S.buildCodeGraph([
  { path: 'src/a.ts', text: "import {b} from './b';\nimport x from './lib/c.js';\nconst d = require('./d');" },
  { path: 'src/b.ts', text: "export * from './lib';" }, { path: 'src/lib/index.ts', text: "import '../d'" }, { path: 'src/lib/c.ts', text: '' }, { path: 'src/d.js', text: '' },
  { path: 'py/app/main.py', text: 'from . import util\nfrom app.core import engine\nimport app.models' },
  { path: 'py/app/util.py', text: '' }, { path: 'py/app/core/engine.py', text: 'from ..models import X' }, { path: 'py/app/models.py', text: '' }, { path: 'py/app/core/__init__.py', text: '' },
  { path: 'j/com/x/A.java', text: 'package com.x;\nimport com.y.B;\nclass A { Helper h; }' }, { path: 'j/com/y/B.java', text: 'package com.y; class B {}' }, { path: 'j/com/x/Helper.java', text: 'package com.x; class Helper {}' },
  { path: 'r/src/main.rs', text: 'mod net;\nuse crate::util::{parse, fmt::Show};' }, { path: 'r/src/net/mod.rs', text: 'use super::util;' }, { path: 'r/src/util.rs', text: '' }
]);
var em = {}; cg.graph.nodes.forEach(function (n) { em[n.id] = n.deps.slice().sort().join(' '); });
ok(em['src/a.ts'] === 'src/b.ts src/d.js src/lib/c.ts' && em['src/b.ts'] === 'src/lib/index.ts' && em['src/lib/index.ts'] === 'src/d.js', 'JS/TS 解析');
ok(em['py/app/main.py'] === 'py/app/core/engine.py py/app/models.py py/app/util.py' && em['py/app/core/engine.py'] === 'py/app/models.py', 'Python 解析：' + em['py/app/main.py']);
ok(em['j/com/x/A.java'] === 'j/com/x/Helper.java j/com/y/B.java', 'Java 解析');
ok(em['r/src/main.rs'] === 'r/src/util.rs' && em['r/src/net/mod.rs'] === 'r/src/util.rs', 'Rust 解析（v1.7 纯 mod 声明不误连边）：' + em['r/src/main.rs'] + ' | ' + em['r/src/net/mod.rs']);
ok(JSON.stringify(S.parseRepo('https://github.com/a/b/tree/dev/src/x')) === '{"owner":"a","repo":"b","branch":"dev","dir":"src/x"}' && S.parseRepo('a/b').repo === 'b' && !S.parseRepo('nope'), '仓库地址解析');

console.log('v1.1 · 场景感知手术 / 对称去重 / 目标口径');
// Barrel File 场景：cards/index.ts 汇总 5 张对称卡片，被 2 个入口引用（典型 TypeScript Barrel 汇总结构）
function barrelFiles(named) {
  var cards = ['progress', 'auth', 'confirm', 'info', 'identity-form'];
  var fs = cards.map(function (k) { return { path: 'src/cards/' + k + '.ts', text: 'export function ' + k.replace(/-(\w)/g, function (_, x) { return x.toUpperCase(); }) + 'Card() { return 1; }' }; });
  fs.push({ path: 'src/cards/index.ts', text: "export { progressCard } from './progress';\nexport * from './auth';\nexport { confirmCard } from './confirm.js';\nexport * from './info';\nexport * from './identity-form';" });
  fs.push({ path: 'src/tools/a.ts', text: named ? "import { progressCard, authCard } from '../cards';" : "import * as Cards from '../cards';" });
  fs.push({ path: 'src/tools/b.ts', text: named ? "import { confirmCard, infoCard, identityFormCard } from '../cards/index.js';" : "import '../cards';" });
  return fs;
}
function run(graph, domain) { var cc = E.compile(graph), e0 = E.evaluate(cc); return { c: cc, ev: e0, sg: E.surgeries(cc, e0, 'linear', 1, domain ? { domain: domain } : undefined) }; }
function show(tag, x) { x.sg.list.forEach(function (p, i) { console.log('    ' + tag + (i + 1), p.kind, p.node || p.or || JSON.stringify(p.cuts), '| W(1)', pct(x.ev.curve.points[1].w), '→', pct(p.after.curve.points[1].w), '| 最大半径', pct(x.ev.maxBlast), '→', pct(p.after.maxBlast), '| 仅均值', p.meanOnly, '| 兄弟', p.siblings.length); }); }
var bg = S.buildCodeGraph(barrelFiles(true)).graph, vm = {};
bg.nodes.forEach(function (n) { if (n.via) vm[n.id] = n.via['cards/index.ts'].join(' '); });
ok(bg.domain === 'code', '扫描产出的代码图默认 domain = code');
ok(vm['tools/a.ts'] === 'cards/auth.ts cards/progress.ts' && vm['tools/b.ts'] === 'cards/confirm.ts cards/identity-form.ts cards/info.ts', 'Barrel 用量识别（具名转发 + export * 反查）：a → ' + vm['tools/a.ts'] + '；b → ' + vm['tools/b.ts']);
var xc = run(bg); show('code ', xc);
ok(xc.sg.domain === 'code' && xc.ev.curve.points[1].w === 0 && xc.ev.maxBlast === 1, '术前：任一张卡片或 index.ts 坏掉，两个入口全灭（W(1)=0，最大半径 100%）');
ok(!xc.sg.list.some(function (p) { return p.kind === 'backup' || p.kind === 'split'; }), 'code 模式：手术单里不再出现「+2 节点 OR 旁路」');
var ub = xc.sg.list[0];
ok(ub && ub.kind === 'unbarrel' && ub.node === 'cards/index.ts' && ub.precise === 2 && ub.assumed === 0, 'code 模式：Top 1 是 unbarrel（拆 cards/index.ts，2 个下游都精确改接）');
ok(ub && ub.after.curve.points[1].w === 0.5 && ub.after.maxBlast === 0.5 && ub.cmp.better && !ub.meanOnly && ub.lossless && ub.gain > 0, 'unbarrel 真实重算：W(1) 0% → ' + pct(ub.after.curve.points[1].w) + '，最大半径 100% → ' + pct(ub.after.maxBlast) + '，得分 +' + ub.gain.toFixed(3));
ok(ub && ub.after.c.idx['cards/index.ts'] == null && ub.after.c.T === 2 && E.simulate(ub.after.c, ['cards/auth.ts']).lostTargets.join() === 'tools/a.ts', '术后图：枢纽已拆除；抽掉 auth.ts 只连坐 tools/a.ts，不再整锅端');
// 用量说不清（import * / 副作用导入）：unbarrel 只能按最保守估计，入口按需加载顶上
var bg2 = S.buildCodeGraph(barrelFiles(false)).graph, xc2 = run(bg2); show('code*', xc2);
var lz = xc2.sg.list.filter(function (p) { return p.kind === 'lazy_split'; })[0], ub2 = xc2.sg.list.filter(function (p) { return p.kind === 'unbarrel'; })[0];
ok(lz && lz.groups.length === 5 && lz.through.join() === 'cards/index.ts' && lz.cmp.better && lz.dBlast < 0 && !lz.meanOnly, 'lazy_split：同目录、不跨 group 也能拆——入口穿透枢纽拆成 5 条按需通道，W(1) 0% → ' + (lz ? pct(lz.after.curve.points[1].w) : '?'));
ok(!xc2.sg.list.some(function (p) { return p.kind === 'backup'; }), 'code 模式（用量不明）同样不推荐 OR 旁路');
// 治本优先 + 诚实标签
ok(ub2 && ub2.assumed === 2 && ub2.meanOnly && !ub2.rootFix && ub2.dCycles === 0 && ub2.dBlast >= -1e-9 && !ub2.cmp.better, '保守 unbarrel 没降最坏连坐 → 标记「仅改善随机均值」');
ok(ub2 && xc2.sg.list.indexOf(ub2) === xc2.sg.list.length - 1 && xc2.sg.list.slice(0, -1).every(function (p) { return p.rootFix; }), '排序：仅改善均值的手术严格排在所有治本手术之后');
// 对称兄弟去重 + logic 模式保留 OR 旁路
var xl = run(bg, 'logic'); show('logic', xl);
var bks = xl.sg.list.filter(function (p) { return p.kind === 'backup'; });
ok(bks.length === 1, 'logic 模式：仍保留 OR 旁路手术，且 5 张同构卡片只占 1 个坑位（' + bks.length + ' 条）');
var fam = bks[0] ? [bks[0].node].concat(bks[0].siblings).sort().join(' ') : '';
ok(fam === 'cards/auth.ts cards/confirm.ts cards/identity-form.ts cards/index.ts cards/info.ts cards/progress.ts' && bks[0].siblings.length === 5 && bks[0].siblings.indexOf(bks[0].node) < 0, 'siblings 字段：代表 ' + (bks[0] && bks[0].node) + ' + 5 个连坐集合相同的对称兄弟');
ok(bks[0] && bks[0].meanOnly && bks[0].after.curve.points[1].w === 0 && bks[0].after.maxBlast === 1, '对称卡片上的 OR 旁路：W(1) 与最大半径都没变 → 诚实标「仅改善随机均值」');
// 对称去重的通用路径：两个连坐集合相同的同类候选合并
var sym = run(S.parseDSL('入口A <- 汇总\n入口B <- 汇总\n汇总 <- 甲, 乙, 丙').graph, 'logic');
ok(sym.sg.list.filter(function (p) { return p.kind === 'backup'; }).length === 1 && sym.sg.list.filter(function (p) { return p.kind === 'backup'; })[0].siblings.length === 3, '手写 DSL：甲乙丙与汇总互为对称兄弟，Top 3 不被同构节点占满');
// —— 以上 6 条是 v1.1–v1.3 的原断言，一字未改（code / logic 的占位规则与 siblings 名单保持 v1.3 契约）。
// —— 以下是 v1.4 追加的如实披露：siblings（连坐集合相同的一家）之内，谁可证明等效（twins）、谁效果不同须单列（variants）、谁没核对（unverified）。
var bk0 = bks[0], vIdx = bk0 && bk0.variants.filter(function (v) { return v.node === 'cards/index.ts'; })[0];
ok(bk0 && bk0.twins.slice().sort().join(' ') === 'cards/confirm.ts cards/identity-form.ts cards/info.ts cards/progress.ts' && bk0.twins.indexOf('cards/index.ts') < 0 && bk0.unverified.length === 0, 'twins 字段：只有另外 4 张卡片被证明与代表等效（术后图改名后是同一张图）；枢纽 cards/index.ts 虽在 siblings 里，却不在 twins 里');
ok(bk0 && bk0.variants.length === 1 && vIdx && vIdx.variantOf === bk0.node && vIdx.after.curve.points[1].w === 1 && !vIdx.meanOnly && vIdx.graph && vIdx.after.c.idx['cards/index.ts·旁路'] != null && E.targetMask(xl.c, xl.c.idx['cards/index.ts']) === E.targetMask(xl.c, xl.c.idx['cards/auth.ts']), 'variants 字段：cards/index.ts 与卡片连坐集合相同，但给它加旁路 W(1) 0% → 100%，与卡片旁路（W(1) 不变）天差地别 → 各自真实重算、带自己的数字单列，不冒充等效兄弟');
ok(bk0 && bk0.twins.length + bk0.variants.length + bk0.unverified.length === bk0.siblings.length && bk0.twins.every(function (id) { return bk0.siblings.indexOf(id) >= 0; }), 'siblings = twins ∪ variants ∪ unverified：v1.3 的名单一个不少，每个成员都有明确的证明状态');
var symRep = sym.sg.list.filter(function (p) { return p.kind === 'backup'; })[0], symHub = symRep && (symRep.node === '汇总' ? symRep : symRep.variants.filter(function (v) { return v.node === '汇总'; })[0]), symLeaf = symRep && (symRep.node !== '汇总' ? symRep : symRep.variants[0]);
ok(symRep && symRep.node !== '汇总' && symRep.twins.length === 2 && [symRep.node].concat(symRep.twins).sort().join() === '丙,乙,甲' && symRep.variants.length === 1 && symRep.variants[0].node === '汇总', '手写 DSL：甲乙丙是可证明等效的一家（twins 2 个）；「汇总」连坐集合相同但旁路效果不同 → 进 variants 单列');
ok(symHub && symLeaf && symHub.after.curve.points[1].w === 1 && symLeaf.after.curve.points[1].w === 0 && symHub.after.expected > symLeaf.after.expected + 0.05, '两条都是各自真实重算：汇总旁路 W(1) = 100%，甲旁路 W(1) = 0%，E[Y] ' + (symHub ? symHub.after.expected.toFixed(3) : '?') + ' vs ' + (symLeaf ? symLeaf.after.expected.toFixed(3) : '?'));
// 结构对称但风险不同 → 证明不了等效，不进 twins
var asym = run(S.parseDSL('产出 <- 甲, 乙 [target]\n甲 [risk:high]\n乙').graph, 'logic'), asB = asym.sg.all.filter(function (p) { return p.kind === 'backup'; });
ok(asB.length === 1 && asB[0].siblings.length === 1 && asB[0].twins.length === 0 && asB[0].variants.length === 1 && Math.abs(asB[0].variants[0].after.expected - asB[0].after.expected) > 0.01, '上下游相同但风险等级不同的两个前提：连坐集合相同（v1.3 名单里是一家），但旁路收益不同 → twins 为空，另一个进 variants 各自计价');
// 协作·工作流是 v1.4 新场景，没有历史包袱：采用严格口径，siblings 只收可证明等效的成员
var symW = run(S.parseDSL('入口A <- 汇总\n入口B <- 汇总\n汇总 <- 甲, 乙, 丙').graph, 'workflow'), symWB = symW.sg.all.filter(function (p) { return p.kind === 'backup'; });
ok(symWB.length === 2 && symWB.every(function (p) { return p.variants.length === 0 && p.twins.join() === p.siblings.join(); }) && symWB.filter(function (p) { return p.node === '汇总'; })[0].siblings.length === 0 && symWB.filter(function (p) { return p.node !== '汇总'; })[0].siblings.length === 2, 'workflow 场景（严格口径）：同一张图给出 2 条 backup——甲乙丙一家（2 个已证明的兄弟），「汇总」单独成条；siblings 与 twins 完全一致');
// 原有标本在 logic 模式下体验不变
['elements', 'wiles', 'threebody'].forEach(function (id) {
  var x = run(S.parseDSL(byId[id].views[0].dsl).graph);
  ok(x.sg.domain === 'logic' && x.sg.list.some(function (p) { return p.kind === 'backup'; }) && !x.sg.list.some(function (p) { return p.kind === 'unbarrel' || p.kind === 'lazy_split'; }), byId[id].name + '：默认 logic 模式，OR 旁路手术仍在（' + x.sg.list.map(function (p) { return p.kind; }).join(' / ') + '）');
  var x2 = run(S.parseDSL(byId[id].views[0].dsl).graph, 'code');
  ok(!x2.sg.list.some(function (p) { return p.kind === 'backup' || p.kind === 'split'; }), byId[id].name + '：切到 code 模式后旁路 / 分组拆仓被禁用');
});
var top3 = run(S.parseDSL(byId.threebody.views[0].dsl).graph).sg.list, masks = {};
ok(top3.every(function (p) { if (!p.node) return true; var k = p.kind + '|' + E.targetMask(E.compile(S.parseDSL(byId.threebody.views[0].dsl).graph), E.compile(S.parseDSL(byId.threebody.views[0].dsl).graph).idx[p.node]); if (masks[k]) return false; masks[k] = 1; return true; }), '三体：Top 3 中没有两台同类且连坐集合相同的手术');
// 目标口径
var sg0 = S.buildCodeGraph(barrelFiles(true)).graph, dirs = S.listDirs(sg0);
ok(dirs.map(function (d) { return d.dir + ':' + d.count; }).join() === 'cards:6,tools:2', '目录清单：' + dirs.map(function (d) { return d.dir + '/ ' + d.count; }).join('，'));
var c0 = E.compile(sg0), w0 = E.wCurve(c0);
ok(c0.T === 2 && c0.autoTargets, '默认口径（终端入口）：2 个目标');
S.applyTargetScope(sg0, { mode: 'dirs', dirs: ['cards/'] });
var c1 = E.compile(sg0), w1 = E.wCurve(c1);
ok(sg0.nodes.filter(function (n) { return n.target; }).map(function (n) { return n.id; }).sort().join() === 'cards/auth.ts,cards/confirm.ts,cards/identity-form.ts,cards/index.ts,cards/info.ts,cards/progress.ts' && c1.T === 6 && !c1.autoTargets, 'applyTargetScope(dirs: cards/)：[target] 落在 cards/ 的 6 个文件上');
ok(w0.points[1].w === 0 && Math.abs(w1.points[1].w - 4 / 6) < 1e-9, 'W(1) 随口径改变：' + pct(w0.points[1].w) + ' → ' + pct(w1.points[1].w));
ok(/cards\/auth\.ts \[target\]/.test(S.toDSL(sg0)) && !/tools\/a\.ts[^\n]*\[target\]/.test(S.toDSL(sg0)), '导出的 DSL 带上了新的 [target] 标记');
S.applyTargetScope(sg0, { mode: 'all' }); ok(E.compile(sg0).T === 8, 'applyTargetScope(all)：8 个文件全部是目标');
S.applyTargetScope(sg0, { mode: 'dirs', dirs: [] }); ok(E.compile(sg0).T === 2 && E.compile(sg0).autoTargets, 'applyTargetScope(dirs 为空) 退回终端入口');
S.applyTargetScope(sg0, { mode: 'entry' }); ok(!sg0.nodes.some(function (n) { return n.target; }) && E.wCurve(E.compile(sg0)).points[1].w === w0.points[1].w, 'applyTargetScope(entry) 还原默认口径');
// via 往返与清洗
var rt = S.parseDSL(S.toDSL(bg)); vm = {}; rt.graph.nodes.forEach(function (n) { if (n.via) vm[n.id] = n.via['cards/index.ts'].join(' '); });
ok(!rt.errors.length && vm['tools/a.ts'] === 'cards/auth.ts cards/progress.ts', 'via 标签 DSL 往返一致');
var dirty = E.normalize(JSON.parse('{"domain":"hack","nodes":[{"id":"a","deps":["h"],"via":{"h":["x","nope",null,"a"],"__proto__":["x"],"ghost":["x"]}},{"id":"h","deps":["x","y","z"]},{"id":"b","deps":["h"],"via":"bad"}]}'));
ok(dirty.domain === '' && dirty.nodes[0].via && dirty.nodes[0].via.h.join() === 'x' && Object.keys(dirty.nodes[0].via).join() === 'h' && dirty.nodes[2].via === null, '脏 via / 非法 domain 被清洗');

console.log('v1.2 · 目标集锁定 / 单调解环无损 / 二级目录口径');
// ① 未标 [target] 的代码图：stm32/mod.rs 声明 f1 / f4，f1 / f4 又 use super::* 回指 mod.rs（典型 Rust 模块环）。
//    剪掉 mod.rs -> f1.rs / f4.rs 后 f1、f4 出度变 0 —— v1.1 会把它们误收为新目标，分母漂移。
var driftG = { domain: 'code', nodes: [
  { id: 'app/main_a.rs', deps: ['stm32/mod.rs', 'app/util.rs'] }, { id: 'app/main_b.rs', deps: ['stm32/mod.rs'] }, { id: 'app/util.rs', deps: [] },
  { id: 'stm32/mod.rs', deps: ['stm32/f1.rs', 'stm32/f4.rs', 'stm32/hal.rs'] }, { id: 'stm32/hal.rs', deps: [] },
  { id: 'stm32/f1.rs', deps: ['stm32/mod.rs'] }, { id: 'stm32/f4.rs', deps: ['stm32/mod.rs'] }
] };
var dc = E.compile(driftG), dev = E.evaluate(dc), dsg = E.surgeries(dc, dev, 'linear', 1), ddg = E.diagnose(dev, dsg);
ok(dc.autoTargets && dc.T === 2 && dc.cyclic.length === 1 && dc.comps[dc.cyclic[0]].length === 3, '术前：未标 [target]，自动目标 2 个（main_a / main_b），1 个 3 节点环');
function cutMod(g) { g.nodes.forEach(function (n) { if (n.id === 'stm32/mod.rs') n.deps = n.deps.filter(function (d) { return d !== 'stm32/f1.rs' && d !== 'stm32/f4.rs'; }); }); return g; }
var naive = E.compile(cutMod(E.cloneGraph(dc.g))), pinnedC = E.compile(cutMod(E.cloneGraph(E.pinTargets(dc).g)));
ok(naive.T === 4 && naive.cyclic.length === 0, '复现旧口径 Bug：不锁定目标直接剪边，f1 / f4 出度变 0 被误当目标，分母 2 → ' + naive.T);
ok(pinnedC.T === 2 && pinnedC.targets.map(function (i) { return pinnedC.g.nodes[i].id; }).join() === 'app/main_a.rs,app/main_b.rs' && pinnedC.cyclic.length === 0, 'pinTargets 锁定后同样剪边：目标仍是 main_a / main_b，分母 2 → ' + pinnedC.T);
ok(pinnedC.attackable.some(function (i) { return pinnedC.g.nodes[i].id === 'stm32/f1.rs'; }), '剪边后出度为 0 的 f1.rs 仍是普通可出事节点，不是受保护目标');
var dcy = dsg.list.filter(function (p) { return p.kind === 'cycle'; });
dcy.forEach(function (p) { console.log('    解环', JSON.stringify(p.cuts), '| 目标', p.targetsBefore, '→', p.targetsAfter, '| 单调', p.monotone, '| 无损', p.lossless, '| 环内节点', p.cycNodesBefore, '→', p.cycNodesAfter, '| W:', p.after.curve.points.map(function (q) { return q.surv + '/' + p.after.curve.T; }).join(' ')); });
ok(dcy.length >= 1 && dcy.every(function (p) { return p.after.c.T === dc.T && p.targetsAfter === dc.T && p.after.curve.T === dev.curve.T; }), '手术单里的解环：术后目标数严格不变（' + dc.T + ' → ' + (dcy[0] && dcy[0].after.c.T) + '，无分母漂移）');
ok(dcy.length >= 1 && dcy.every(function (p) { return p.lossless === true && p.monotone && !p.cmp.worse && p.cycNodesAfter < p.cycNodesBefore; }), '该解环手术 lossless === true（纯单调剪边，W(k) 逐档不降）');
var cyR = ddg.reasons.filter(function (r) { return r.type === 'cycle'; })[0];
ok(ddg.dominated && cyR && cyR.lossless === true && dsg.cycleLossless === true, '前后一致：偏好反推判「存在白捡的优化（循环）」⇔ 手术单里的解环标无损');
// 手术单里所有候选的术后图：自动目标口径下不再多出目标
['elements', 'wiles', 'constitution', 'threebody', 'mixed'].forEach(function (id) {
  var x = run(S.parseDSL(byId[id].views[0].dsl).graph);
  ok(x.sg.list.every(function (p) { return p.kind === 'split' || p.kind === 'lazy_split' ? p.after.c.T >= x.c.T : p.after.c.T === x.c.T; }), byId[id].name + '：非拆分类手术术后目标数不变（' + x.c.T + '）');
});
// split：被拆的入口本身是目标 → 新通道继承 target；其余目标不动，中间节点不被新增为目标
var spx = run(S.parseDSL('入口 <- 甲1, 甲2, 乙1, 乙2\n甲1 <- 地基 [group:甲]\n甲2 <- 地基 [group:甲]\n乙1 [group:乙]\n乙2 [group:乙]\n旁观 <- 地基').graph, 'logic');
var spp = spx.sg.list.filter(function (p) { return p.kind === 'split'; })[0];
ok(spp && spp.after.c.targets.map(function (i) { return spp.after.c.g.nodes[i].id; }).sort().join() === spp.created.concat(['旁观']).sort().join(), 'split：入口是目标 → 拆出的通道继承目标身份，原有目标「旁观」保留，无其他节点混入（' + (spp ? spp.after.c.T : '?') + ' 个）');

// ② 96 节点大图 + 循环：W(k) 走启发式（贪心 + 1-swap）。v1.1 在这些种子上会把解环标成「有得有失」。
function bigCyclic(seed, N) {
  var s = seed >>> 0, rnd = function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  var nodes = [], R = 14, i;
  for (i = 0; i < N; i++) {
    var deps = [];
    if (i >= R) { var nd = 1 + Math.floor(rnd() * 3); while (deps.length < nd) { var d = 'm' + Math.floor(rnd() * i); if (deps.indexOf(d) < 0) deps.push(d); } }
    nodes.push({ id: 'm' + i, deps: deps });
  }
  for (i = 0; i < 5; i++) { var a = R + Math.floor(rnd() * (N - R - 20)), b = a + 1 + Math.floor(rnd() * 18); if (nodes[a].deps.indexOf('m' + b) < 0) nodes[a].deps.push('m' + b); }
  return { domain: 'code', nodes: nodes };
}
var tightSeen = false;
[4, 8, 11, 30, 57, 60].forEach(function (seed) {
  var t1 = Date.now(), bc = E.compile(bigCyclic(seed, 96)), bev = E.evaluate(bc), w1b = bev.curve.points.map(function (q) { return q.surv; });
  var bsg = E.surgeries(bc, bev, 'linear', 1), bcy = bsg.list.filter(function (p) { return p.kind === 'cycle'; });
  if (bsg.baseTightened) tightSeen = true;
  var good = bc.N >= 80 && bc.cyclic.length > 0 && bev.curve.anyApprox && bcy.length >= 1 && bcy.every(function (p) {
    var pw = true; for (var q = 1; q < Math.min(p.after.curve.points.length, bev.curve.points.length); q++) if (p.after.curve.points[q].surv < bev.curve.points[q].surv) pw = false;
    return p.monotone && p.lossless === true && !p.cmp.worse && p.after.c.T === bc.T && pw;
  });
  var honest = bev.curve.points.every(function (q, k) { return q.surv <= w1b[k] && (k === 0 || q.surv <= bev.curve.points[k - 1].surv) && (k === 0 || E.simulate(bc, q.set).keptTargets.length === q.surv); });
  ok(good, '种子 ' + seed + '：' + bc.N + ' 节点 / ' + bc.cyclic.length + ' 环，启发式 W(k)，解环 lossless === true，目标 ' + bc.T + ' → ' + (bcy[0] && bcy[0].after.c.T) + (bsg.baseTightened ? '（术前曲线被更狠的攻击集合收紧）' : '') + '（' + (Date.now() - t1) + 'ms）');
  ok(honest, '种子 ' + seed + '：收紧后的术前曲线仍单调不增，且每一档的攻击集合真实复算一致（不是硬抹平）');
});
ok(tightSeen, '至少一个种子触发了「同口径收紧」路径（启发式抖动被真实攻击集合纠正）');
// 剪 OR 门入边不在无损保证内：照实测标注，不滥发无损标签
var orx = run({ nodes: [{ id: 't', deps: ['o'], target: true }, { id: 'o', gate: 'or', deps: ['a', 'b'] }, { id: 'a', deps: ['o'] }, { id: 'b', deps: [] }] }, 'logic');
var orcs = orx.sg.list.filter(function (p) { return p.kind === 'cycle'; });
orcs.forEach(function (p) { console.log('    解环', JSON.stringify(p.cuts), '| 单调', p.monotone, '| 无损', p.lossless, '| 变差', p.cmp.worse, '| W:', p.after.curve.points.map(function (q) { return q.surv; }).join(' ')); });
var cutsOr = function (p) { return p.cuts.some(function (e) { return e.to === 'o'; }); };
ok(orcs.length >= 1 && !cutsOr(orcs[0]) && orcs[0].monotone && orcs[0].lossless, '同等解环效果下优先剪 AND 节点的入边（a 不再依赖 o）并标无损，不先去拆 OR 冗余');
ok(orcs.every(function (p) { return cutsOr(p) ? (!p.monotone && p.lossless === false && p.dExpected < 0) : p.monotone; }), '诚实边界：剪 OR 门入边的候选不套用单调无损定理（monotone = false）；W(k) 看不出损失但 E[Y] 掉了 → 不发无损标签');
// 评审反例 A：A = OR(B, X)，B <- A，目标 T <- A、U <- X。剪 B→A（A 不再依赖 B）= 拆掉 A 的备用通道，W(1) 50% → 0%，绝不能标无损；
//           剪 A→B（B 不再依赖 A）才是安全剪边。显式目标 / 自动目标两种口径都要成立。
[true, false].forEach(function (explicit) {
  var cx = run({ nodes: [{ id: 'A', gate: 'or', deps: ['B', 'X'] }, { id: 'B', deps: ['A'] }, { id: 'X', deps: [] }, { id: 'T', deps: ['A'], target: explicit }, { id: 'U', deps: ['X'], target: explicit }] }, 'code');
  var cy = cx.sg.list.filter(function (p) { return p.kind === 'cycle'; });
  var bad = cy.filter(function (p) { return p.cuts.some(function (e) { return e.from === 'B' && e.to === 'A'; }); })[0], safe = cy.filter(function (p) { return p.cuts.length === 1 && p.cuts[0].from === 'A' && p.cuts[0].to === 'B'; })[0];
  var tag = explicit ? '显式目标' : '自动目标';
  ok(cx.c.T === 2 && cx.ev.curve.points[1].surv === 1 && cy.every(function (p) { return p.after.c.T === 2; }), '反例 A（' + tag + '）：术前 W(1) = 1/2，所有解环候选术后目标数仍为 2');
  ok(safe && safe.monotone && safe.lossless === true && safe.after.curve.points[1].surv === 1 && cy[0] === safe, '反例 A（' + tag + '）：安全剪边 A→B（剪 AND 入边）标无损且排在最前，W(1) 保持 1/2');
  ok(!bad || (bad.monotone === false && bad.lossless === false && bad.cmp.worse === true && bad.after.curve.points[1].surv === 0), '反例 A（' + tag + '）：剪 OR 输入 B→A 使 W(1) 1/2 → 0/2，monotone = false、lossless = false、明确标「变差」');
});
// 评审反例 B：A、B 互相依赖，T <- A，未标目标。剪 B→A 后 B 出度变 0 —— 目标数必须仍为 1（v1.1 会变成 2）。
var cb = run({ nodes: [{ id: 'A', deps: ['B'] }, { id: 'B', deps: ['A'] }, { id: 'T', deps: ['A'] }] }, 'code'), cbc = cb.sg.list.filter(function (p) { return p.kind === 'cycle'; });
ok(cb.c.autoTargets && cb.c.T === 1 && cbc.length >= 1 && cbc.every(function (p) { return p.after.c.T === 1 && p.after.c.g.nodes[p.after.c.targets[0]].id === 'T' && p.lossless === true && p.monotone; }), '反例 B：A ⇄ B、T <- A 未标目标，任一解环切口术后目标仍只有 T（1 → 1），无损标签建立在同一分母上');
// 只有 OR 入边可剪的环：没有定理可用，且剪掉后随机均值 E[Y] 下降 → 没有无损解环，偏好反推也不得声称循环是「白捡的优化」
var co = run({ nodes: [{ id: 'A', gate: 'or', deps: ['B', 'X'] }, { id: 'B', gate: 'or', deps: ['A', 'Y'] }, { id: 'X', deps: [] }, { id: 'Y', deps: [] }, { id: 'T', deps: ['A'], target: true }, { id: 'U', deps: ['X'], target: true }, { id: 'V', deps: ['B'], target: true }] }, 'code');
co.dg = E.diagnose(co.ev, co.sg);
var coc = co.sg.list.filter(function (p) { return p.kind === 'cycle'; }), coR = co.dg.reasons.filter(function (r) { return r.type === 'cycle'; })[0];
ok(coc.length >= 1 && coc.every(function (p) { return !p.monotone && p.lossless === false; }) && co.sg.cycleLossless === false && coR && coR.lossless === false && co.dg.dominated === false, '纯 OR 环：所有切口都在拆备用通道 → 无一标无损，诊断不再说「存在白捡的优化」（手术单与偏好反推一致）');

// ③ 二级目录口径（monorepo）
var mono2 = { domain: 'code', nodes: ['src/tools/a.ts', 'src/tools/b.ts', 'src/tools/deep/c.ts', 'src/cards/b.ts', 'src/broker/x.ts', 'src/main.ts', 'crates/demo/src/lib.rs', 'crates/demo-gpio/src/f1.rs', 'crates/demo-gpio/src/f4.rs', 'crates/demo-gpio/src/stm32/mod.rs', 'crates/demo-gpio/Cargo.rs', 'build.rs'].map(function (id) { return { id: id, deps: [] }; }) };
mono2.nodes[5].deps = ['src/tools/a.ts', 'src/cards/b.ts']; mono2.nodes[6].deps = ['crates/demo-gpio/src/f1.rs'];
var d2 = S.listDirs(mono2), d2s = d2.map(function (d) { return d.dir + ':' + d.count; }).join();
ok(d2s === 'crates/demo-gpio:4,src/tools:3,:1,crates/demo:1,src:1,src/broker:1,src/cards:1', 'listDirs 二级粒度 + 按文件数排序：' + d2.map(function (d) { return (d.dir || '(根)') + ' ' + d.count; }).join('，'));
ok(d2.every(function (d) { return d.dir.split('/').length <= 2; }) && !d2.some(function (d) { return d.dir === 'crates'; }), '目录项最深两级；有二级子目录时不再只列笼统的 crates/');
function tg(g) { return g.nodes.filter(function (n) { return n.target; }).map(function (n) { return n.id; }).join(); }
S.applyTargetScope(mono2, 'dirs', ['crates/demo']);
ok(tg(mono2) === 'crates/demo/src/lib.rs', "applyTargetScope(g, 'dirs', ['crates/demo']) 精确命中，不误中 crates/demo-gpio：" + tg(mono2));
S.applyTargetScope(mono2, { mode: 'dirs', dirs: ['src/tools/', 'crates/demo-gpio'] });
ok(tg(mono2) === 'src/tools/a.ts,src/tools/b.ts,src/tools/deep/c.ts,crates/demo-gpio/src/f1.rs,crates/demo-gpio/src/f4.rs,crates/demo-gpio/src/stm32/mod.rs,crates/demo-gpio/Cargo.rs' && E.compile(mono2).T === 7, '多选 src/tools + crates/demo-gpio：7 个文件（含更深层 src/tools/deep、stm32/mod.rs），与清单计数 3 + 4 一致');
S.applyTargetScope(mono2, { mode: 'dirs', dirs: ['src'] });
ok(tg(mono2) === 'src/main.ts', '勾「src/（直属文件）」只命中直接位于 src/ 下的文件，不吞并 src/tools：' + tg(mono2));
S.applyTargetScope(mono2, { mode: 'dirs', dirs: ['crates'] });
ok(tg(mono2).split(',').length === 5 && tg(mono2).split(',').every(function (x) { return x.indexOf('crates/') === 0; }), '传入未列出的上级目录 crates → 按路径前缀命中其下全部 5 个文件');
S.applyTargetScope(mono2, { mode: 'dirs', dirs: [''] }); ok(tg(mono2) === 'build.rs', '根目录桶只命中 build.rs');
var wA = E.wCurve(E.compile(S.applyTargetScope(mono2, 'dirs', ['src']))).points[1].w, wB = E.wCurve(E.compile(S.applyTargetScope(mono2, 'dirs', ['src/tools']))).points[1].w;
ok(wA === 0 && Math.abs(wB - 2 / 3) < 1e-9, '换口径即时改变 W(1)：src 直属 ' + pct(wA) + ' → src/tools ' + pct(wB));
S.applyTargetScope(mono2, 'entry'); ok(tg(mono2) === '' && E.compile(mono2).autoTargets, "applyTargetScope(g, 'entry') 还原自动口径");

console.log('v1.3 · 相关共因失效（研究笔记 XXI）');
// 两个分组各 3 个根、每组各撑一个 OR 目标：独立故障下三路同时坏极罕见，同组冲击一来整组全灭
var cg = E.compile(E.normalize({ nodes: [
  { id: 'a1', group: 'A' }, { id: 'a2', group: 'A' }, { id: 'a3', group: 'A' }, { id: 'b1', group: 'B' }, { id: 'b2', group: 'B' }, { id: 'b3', group: 'B' }, { id: 'solo' },
  { id: 'TA', gate: 'or', deps: ['a1', 'a2', 'a3'], target: true }, { id: 'TB', gate: 'or', deps: ['b1', 'b2', 'b3'], target: true }, { id: 'TS', deps: ['solo'], target: true }] }));
var eInd = E.expectedSurvival(cg, 1500, { correlated: false }), eCor = E.expectedSurvival(cg, 1500, { correlated: true }), eCor2 = E.expectedSurvival(cg, 1500, { correlated: true });
ok(eCor === eCor2 && E.expectedSurvival(E.compile(E.cloneGraph(cg.g)), 1500, { correlated: true }) === eCor, 'expectedSurvival(c, 1500, { correlated: true }) 固定种子、逐位可复现：' + pct(eCor));
ok(eCor >= 0 && eCor <= 1 && eInd >= 0 && eInd <= 1, '返回值落在 [0, 1]：独立 ' + pct(eInd) + ' / 相关 ' + pct(eCor));
ok(eInd === E.expectedSurvival(cg, 1500) && eInd === E.expectedSurvival(cg), 'correlated: false 与 v1.2 的默认口径逐位一致（旧行为不变）');
ok(eInd - eCor > 0.03, '多节点同组图上相关冲击明显压低 E[Y]：' + pct(eInd) + ' → ' + pct(eCor) + '（差 ' + ((eInd - eCor) * 100).toFixed(1) + ' 个百分点）');
ok(E.shockGroups(cg).map(function (g) { return g.name + ':' + g.members.length; }).join() === 'A:3,B:3', '冲击分组只收 ≥ 2 个可打击节点的 group：A:3,B:3（无分组的 solo 不参与）');
var cs = E.compile(E.normalize({ nodes: [{ id: 'x', group: 'G1' }, { id: 'y', group: 'G2' }, { id: 'z' }, { id: 'T', deps: ['x', 'y', 'z'], target: true }] }));
ok(E.shockGroups(cs).length === 0 && E.expectedSurvival(cs, 1500, { correlated: true }) === E.expectedSurvival(cs, 1500, { correlated: false }), '没有 ≥ 2 节点的分组时，开关不改变结果（单点仍按独立故障）');
var evC = E.evaluate(cg, { correlated: true }), evI = E.evaluate(cg), sgC = E.surgeries(cg, evC, 'linear', 1, { domain: 'logic' });
ok(evC.correlated === true && evC.expected === eCor && evI.correlated === false && evI.expected === eInd && sgC.list.every(function (p) { return p.after.correlated === true && Math.abs(p.dExpected - (p.after.expected - evC.expected)) < 1e-12; }), 'evaluate / surgeries 沿用同一故障模型：术前术后 E[Y] 同口径（' + sgC.list.length + ' 台手术）');
// 同口径反例回归：baseEv 的故障模型与 opts.correlated 不一致时，surgeries 必须先把术前 E[Y] 按指定口径重算，
// 结果要与「一开始就用该口径 evaluate」逐位一致——否则术前独立、术后相关，收益排序 / dExpected / 无损认证全被污染。
var sgSig = function (sg) { return sg.list.map(function (p) { return [p.kind, p.node || p.or || JSON.stringify(p.cuts), p.gain, p.dExpected, p.benefit, p.after.expected, p.lossless, p.certified, p.meanOnly, p.rootFix].join('|'); }).join('\n'); };
var mixCase = function (c, domain, want) {
  var evRef = E.evaluate(c, { correlated: want }), ref = E.surgeries(c, evRef, 'linear', 1, { domain: domain });
  var evMix = E.evaluate(c, { correlated: !want }), stale = evMix.expected, mix = E.surgeries(c, evMix, 'linear', 1, { domain: domain, correlated: want });
  var same = sgSig(mix) === sgSig(ref) && mix.list.length === ref.list.length && mix.list.length > 0;
  var synced = evMix.correlated === want && evMix.expected === evRef.expected && mix.correlated === want && mix.baseExpected === evRef.expected && ref.correlated === want;
  var honest = mix.list.every(function (p) { return p.after.correlated === want && Math.abs(p.dExpected - (p.after.expected - evRef.expected)) < 1e-12 && Math.abs(p.gain - p.dExpected) < 1e-12; });
  var polluted = mix.list.some(function (p) { return Math.abs((p.after.expected - stale) - p.dExpected) > 1e-6; });
  return { ok: same && synced && honest, differs: Math.abs(stale - evRef.expected) > 1e-6, polluted: polluted, n: mix.list.length, stale: stale, fresh: evRef.expected };
};
var mx1 = mixCase(cg, 'logic', true), mx2 = mixCase(cg, 'logic', false);
ok(mx1.ok && mx1.differs && mx1.polluted, '反例：独立故障的 baseEv + { correlated: true } → 术前 E[Y] 被重算（' + pct(mx1.stale) + ' → ' + pct(mx1.fresh) + '），' + mx1.n + ' 台手术的 gain / dExpected / 无损标签与「全程相关口径」逐位一致（若沿用旧基线，dExpected 会被污染）');
ok(mx2.ok && mx2.differs, '反向反例：相关口径的 baseEv + { correlated: false } → 同样重算术前，结果与「全程独立口径」逐位一致');
var evKeep = E.evaluate(cg, { correlated: true }), keepExp = evKeep.expected, sgKeep = E.surgeries(cg, evKeep, 'linear', 1, { domain: 'logic' });
ok(evKeep.expected === keepExp && evKeep.correlated === true && sgKeep.correlated === true && sgKeep.baseExpected === keepExp && E.surgeries(cg, E.evaluate(cg), 'linear', 1, { domain: 'logic' }).correlated === false, '没传 opts.correlated 时沿用 baseEv 的口径、不动术前基线；结果里回报实际口径（result.correlated / baseExpected）');
var cE = load(byId.elements.views[0].dsl), xE = E.expectedSurvival(cE, 1500, { correlated: true });
ok(xE >= 0 && xE <= 1 && xE === E.expectedSurvival(cE, 1500, { correlated: true }), '几何原本标本：相关模式同样可复现且在 [0, 1]（' + pct(xE) + '）');

console.log('v1.4 · 协作·工作流场景（domain: workflow）');
// v1.4 的严格证明口径：workflow 恒为严格；code / logic 须显式 opts.strict（默认仍是 v1.3 兼容契约，见文末「兼容契约」一节）。
function runS(graph, domain) { var cc = E.compile(graph), e0 = E.evaluate(cc), o = { strict: true }; if (domain) o.domain = domain; return { c: cc, ev: e0, sg: E.surgeries(cc, e0, 'linear', 1, o) }; }
// ① 场景枚举三档 + 向后兼容
ok(E.normalize({ domain: 'workflow', nodes: [{ id: 'a' }] }).domain === 'workflow' && E.normalize({ domain: 'code', nodes: [] }).domain === 'code' && E.normalize({ domain: 'logic', nodes: [] }).domain === 'logic' && E.normalize({ domain: 'Workflow', nodes: [] }).domain === '', 'domain 枚举三档：code / logic / workflow 原样保留，非法值被清洗');
var wfDsl = ['# domain: workflow', '老板 [risk:high]', '资料A', '资料B', '写手', '分析师',
  '老板传话 <- 老板, 资料A, 资料B', '甲稿 <- 写手, 老板传话, 审稿意见 [via:老板传话=资料A]', '审稿意见 <- 甲稿', '乙报表 <- 分析师, 老板传话 [via:老板传话=资料B]', '交付甲 <- 甲稿', '交付乙 <- 乙报表'].join('\n');
var wfp = S.parseDSL(wfDsl);
ok(!wfp.errors.length && wfp.graph.domain === 'workflow' && wfp.graph.nodes.length === 11, 'DSL 场景指令「# domain: workflow」被识别（' + wfp.graph.nodes.length + ' 个节点，0 报错）');
ok(S.parseDSL(S.toDSL(E.normalize(wfp.graph), '标题')).graph.domain === 'workflow' && S.parseDSL('# 只是注释 domain: workflow\nA <- B').graph.domain === undefined && !/domain/.test(S.toDSL(E.normalize(S.parseDSL('A <- B').graph))), '场景指令 DSL 往返一致；普通注释不会被误认，logic 图导出不带指令');
var wx = runS(wfp.graph); show('wf   ', wx);
ok(wx.sg.domain === 'workflow' && E.surgeries(wx.c, E.evaluate(wx.c), 'linear', 1, {}).domain === 'workflow' && E.surgeries(wx.c, E.evaluate(wx.c), 'linear', 1, { domain: null, correlated: false }).domain === 'workflow' && runS({ domain: 'bogus', nodes: [{ id: 'a' }, { id: 'b', deps: ['a'] }] }).sg.domain === 'logic', '没指定场景（不传 / undefined / null）时沿用图自带的 domain = workflow；图自带的值非法则落到 logic');
var bogus = ['bogus', 'Workflow', 'WORKFLOW', ' workflow', '', 0, false, 42, {}, ['workflow']].map(function (d) { return E.surgeries(wx.c, E.evaluate(wx.c), 'linear', 1, { domain: d }); });
ok(bogus.every(function (sg) { return sg.domain === 'logic' && !sg.list.some(function (p) { return p.kind === 'unhub'; }); }) && bogus[0].list.map(function (p) { return p.kind + ':' + (p.node || '') + ':' + p.lossless; }).join() === runS(wfp.graph, 'logic').sg.list.map(function (p) { return p.kind + ':' + (p.node || '') + ':' + p.lossless; }).join(), '显式传入非法 domain（拼错 / 大小写不对 / 空串 / 非字符串，共 ' + bogus.length + ' 种）一律回退 logic：即使图自带 workflow 也不启用工作流手术库，手术单与显式 logic 完全一致');
ok(wx.c.autoTargets && wx.c.T === 2 && wx.c.cyclic.length === 1 && wx.ev.curve.points[1].w === 0 && wx.ev.maxBlast === 1, '术前：自动目标 2 个（交付甲 / 交付乙），1 个返工环，老板一不在全停（W(1) = 0）');
var wk = {}; wx.sg.list.forEach(function (p) { wk[p.kind] = p; });
ok(wx.sg.list.length === 3 && wk.cycle && wk.unhub && wk.backup, 'workflow 手术单同时给出 cycle / unhub / backup 三类（' + wx.sg.list.map(function (p) { return p.kind; }).join(' / ') + '）');
ok(wx.sg.list.every(function (p) { return p.targetsBefore === 2 && p.targetsAfter === 2 && p.after.c.T === 2 && p.after.curve.T === 2 && p.after.c.targets.map(function (i) { return p.after.c.g.nodes[i].id; }).sort().join() === '交付乙,交付甲'; }), '三台手术术后目标数锁定不漂移（2 → 2，仍是交付甲 / 交付乙；剪边后出度为 0 的「审稿意见」没有被误收为目标）');
ok(wk.cycle && wk.cycle.monotone === true && wk.cycle.lossless === true && !wk.cycle.cmp.worse && wk.cycle.after.c.cyclic.length === 0 && wk.cycle.cuts.every(function (e) { return !wx.c.isOr[wx.c.idx[e.to]]; }), 'cycle（打破返工环）：只剪 AND 节点入边，单调无损定理成立 → lossless === true，术后 0 环（' + (wk.cycle ? JSON.stringify(wk.cycle.cuts) : '') + '）');
var uh = wk.unhub;
ok(uh && uh.node === '老板传话' && uh.precise === 2 && uh.assumed === 0 && uh.hubRemoved && uh.after.c.idx['老板传话'] == null, 'unhub（取消传话筒）：识别出「老板传话」，2 个下游都按 via 登记精确直连，中转节点被取消');
ok(uh && uh.after.curve.points[1].w === 0.5 && uh.after.maxBlast === 0.5 && uh.cmp.noWorse && uh.cmp.better && uh.lossless === true && !uh.meanOnly && uh.gain > 0, 'unhub 真实重算：W(1) 0% → ' + (uh ? pct(uh.after.curve.points[1].w) : '?') + '，最大连坐 100% → ' + (uh ? pct(uh.after.maxBlast) : '?') + '，逐档不降且有升 → 无损');
ok(uh && E.simulate(uh.after.c, ['老板']).lostTargets.length === 0 && E.simulate(uh.after.c, ['资料A']).lostTargets.join() === '交付甲' && E.simulate(wx.c, ['资料A']).lostTargets.length === 2, 'unhub 术后图：老板不在不再连坐任何交付；资料A 只影响真正用到它的交付甲（术前会连坐两个）');
var bk = wk.backup, wAll = wx.sg.all.filter(function (p) { return p.kind === 'backup'; }), bkBoss = wAll.filter(function (p) { return p.node === '老板'; })[0], bkRelay = wAll.filter(function (p) { return p.node === '老板传话'; })[0];
ok(bkBoss && bkBoss.created.join() === '老板·原岗,老板·兜底' && bkBoss.after.c.isOr[bkBoss.after.c.idx['老板']] === 1 && E.simulate(bkBoss.after.c, ['老板·原岗']).lostTargets.length === 0 && E.simulate(bkBoss.after.c, ['老板·原岗', '老板·兜底']).lostTargets.length === 2, 'backup（关键岗位加兜底）：最大单点「老板」原位变 OR 汇聚，原岗 / 兜底任一在岗即可，两路都倒才停摆');
ok(bk && bk.lossless === false && bk.dNodes === 2 && bk.dExpected > 0 && bkBoss.lossless === false && bkBoss.dNodes === 2 && bkBoss.dExpected > 0, 'backup 如实计价：多花 2 个节点、不发无损标签');
// 审查阻断项回归：单点连坐集合相同 ≠ 兜底效果相同，必须各自真实重算，不得并成兄弟
ok(E.targetMask(wx.c, wx.c.idx['老板']) === E.targetMask(wx.c, wx.c.idx['老板传话']) && bkBoss && bkRelay && bkBoss !== bkRelay && bkBoss.siblings.length === 0 && bkRelay.siblings.length === 0, '「老板」与「老板传话」单点连坐集合相同，但两条兜底候选各自在图副本上重算、各自成条，互不出现在对方的 siblings 里');
ok(bkBoss && bkRelay && E.simulate(bkBoss.after.c, ['资料A']).lostTargets.length === 2 && E.simulate(bkRelay.after.c, ['资料A']).lostTargets.length === 0 && bkBoss.after.curve.points[1].w === 0 && bkRelay.after.curve.points[1].w === 0.5 && bkRelay.after.maxBlast < bkBoss.after.maxBlast && bkRelay.after.expected > bkBoss.after.expected + 0.02, '资料A 失效：给「老板」兜底后仍连坐 2 个交付，给「老板传话」兜底后 0 个；W(1) 0% vs 50%，E[Y] ' + (bkBoss ? bkBoss.after.expected.toFixed(3) : '?') + ' vs ' + (bkRelay ? bkRelay.after.expected.toFixed(3) : '?'));
ok(bk === bkRelay && wx.sg.all.indexOf(bkRelay) < wx.sg.all.indexOf(bkBoss), '先重算后排序：真实收益更高的「老板传话」兜底排在「老板」兜底之前并上榜（不再由重算前的榜单顺序决定代表）');
// 审查给出的链式反例：资料A -> 老板 -> 老板传话 -> 交付
var chain = runS(S.parseDSL('# domain: workflow\n资料A\n老板 <- 资料A\n老板传话 <- 老板\n交付 <- 老板传话 [target]').graph), chB = {};
chain.sg.all.forEach(function (p) { if (p.kind === 'backup') chB[p.node] = p; });
var chMask = ['资料A', '老板', '老板传话'].map(function (id) { return E.targetMask(chain.c, chain.c.idx[id]); });
ok(chMask[0] === chMask[1] && chMask[1] === chMask[2] && chB['资料A'] && chB['老板'] && chB['老板传话'] && chain.sg.all.every(function (p) { return p.siblings.length === 0; }), '链式反例：资料A / 老板 / 老板传话 的单点连坐集合完全相同，三条兜底候选全部各自重算、没有任何一条被并成兄弟');
ok(chB['老板'] && chB['老板传话'] && E.simulate(chB['老板'].after.c, ['老板传话']).lostTargets.join() === '交付' && E.simulate(chB['老板传话'].after.c, ['老板传话·原岗']).lostTargets.length === 0 && E.simulate(chB['资料A'].after.c, ['老板']).lostTargets.join() === '交付' && E.simulate(chB['老板传话'].after.c, ['老板']).lostTargets.length === 0, '链式反例的术后图：给「老板」兜底挡不住「老板传话」出事，给「资料A」兜底挡不住「老板」出事，给「老板传话」兜底则上游谁倒都不停摆');
var chE = ['资料A', '老板', '老板传话'].map(function (id) { return chB[id] ? chB[id].after.expected : -1; });
ok(chE[2] > chE[1] + 0.01 && chE[1] > chE[0] + 0.01 && chain.sg.all.indexOf(chB['老板传话']) < chain.sg.all.indexOf(chB['老板']) && chain.sg.all.indexOf(chB['老板']) < chain.sg.all.indexOf(chB['资料A']), '链式反例的 E[Y] 各不相同（资料A ' + chE[0].toFixed(3) + ' < 老板 ' + chE[1].toFixed(3) + ' < 老板传话 ' + chE[2].toFixed(3) + '），按真实重算结果排序');
// 真正的对称兄弟仍然合并：两位并列的把关人，上下游、风险、分组全同
var twin = runS(S.parseDSL('# domain: workflow\n素材\n校对甲 <- 素材\n校对乙 <- 素材\n成稿 <- 校对甲, 校对乙 [target]').graph), twB = twin.sg.all.filter(function (p) { return p.kind === 'backup' && /^校对/.test(p.node); });
ok(E.twinKey(twin.c, twin.c.idx['校对甲']) === E.twinKey(twin.c, twin.c.idx['校对乙']) && E.twinKey(twin.c, twin.c.idx['校对甲']) !== E.twinKey(twin.c, twin.c.idx['素材']) && twB.length === 1 && twB[0].siblings.length === 1 && /^校对/.test(twB[0].siblings[0]) && twB[0].siblings[0] !== twB[0].node, '真对称兄弟（校对甲 / 校对乙：上游、下游一模一样，重算后数字逐项一致）才合并为 1 条 + 1 个兄弟');
ok(!runS(wfp.graph, 'code').sg.list.some(function (p) { return p.kind === 'unhub' || p.kind === 'backup'; }) && !runS(wfp.graph, 'logic').sg.list.some(function (p) { return p.kind === 'unhub' || p.kind === 'unbarrel' || p.kind === 'lazy_split'; }) && runS(wfp.graph, 'logic').sg.list.some(function (p) { return p.kind === 'backup'; }), '同一张图切到 code / logic：手术库与 v1.3 完全一致（没有 unhub；code 无旁路，logic 保留旁路）');
// 传话筒手术的诚实边界
function unhubOf(dsl) { var x = runS(S.parseDSL(dsl).graph, 'workflow'); return x.sg.list.filter(function (p) { return p.kind === 'unhub'; })[0]; }
var plainHub = '汇总 <- 甲, 乙\n产出一 <- 汇总 [target]\n产出二 <- 汇总 [target]', namedHub = plainHub.replace(/汇总/g, '组长转述');
ok(!unhubOf(plainHub), '没有 via 登记、名字里也没写传话 / 中转，绕开它又不改善最坏情况 → 不把普通加工环节当传话筒劝退');
var nh = unhubOf(namedHub);
ok(nh && nh.assumed === 2 && nh.precise === 0 && nh.meanOnly && !nh.lossless && nh.dExpected > 0, '名字写明是转述的中转节点（无 via）：按「全都要」保守直连，只少一个会掉线的中间人 → 如实标「仅改善随机均值」，不发无损标签');
var oh = unhubOf('传话 <- 甲, 乙\n备用通道 <- 丙\n产出一 <- 传话, 备用通道 [or] [target]\n产出二 <- 传话 [target] [via:传话=乙]');
ok(oh && oh.kept.join() === '产出一' && oh.consumers.length === 1 && !oh.hubRemoved && oh.after.c.idx['传话'] != null && oh.after.c.T === 2, 'OR 下游把传话筒当备用通道之一：保持不动，不凭空多算冗余（中转节点保留）');
ok(E.isRelay(wx.c, wx.c.idx['老板传话']) && !E.isRelay(wx.c, wx.c.idx['甲稿']) && !E.isRelay(wx.c, wx.c.idx['老板']) && !E.isRelay(wx.c, wx.c.idx['交付甲']), 'isRelay：有上游且被 ≥ 2 个下游依赖的非目标节点才算；环上节点、根节点、目标都不算');
// unhub 无损认证：必须有单调性定理 + 精确档位上的严格提升，或两条曲线全程精确枚举；启发式上界之间的改善不算证据
ok(uh && uh.monotone === true && uh.proof === 'monotone' && uh.certified === true && E.monotoneRewire(wx.c, uh.after.c) && !E.monotoneRewire(wx.c, wk.backup.after.c), '小图 unhub：逐节点核验通过单调改接定理（proof = monotone）；加兜底那种新增节点的手术不会被误认成单调改接');
var ovDsl = wfDsl + '\n新流程 <- 分析师\n旧流程 <- 分析师\n新流程 ~> 旧流程\n交付乙 <- 乙报表, 新流程', ovx = runS(S.parseDSL(ovDsl).graph), ovu = ovx.sg.list.filter(function (p) { return p.kind === 'unhub'; })[0];
ok(ovx.c.dormantList.length === 1 && ovu && ovu.monotone === false && !ovx.ev.curve.anyApprox && !ovu.after.curve.anyApprox && ovu.proof === 'exact' && ovu.lossless === true, '含 ~> 覆盖的小图：单调定理不适用（monotone = false），只因每一档都有精确枚举的真值作证（逐档不降且有升）、E[Y] 没掉才发无损标签（proof = exact）');
function bigWf(extra) { var pads = []; for (var i = 0; i < 360; i++) pads.push('填充' + i); return S.parseDSL(['# domain: workflow', '总闸', '甲料', '乙料', '传话 <- 甲料, 乙料', '工序一 <- 传话 [via:传话=甲料]', '工序二 <- 传话 [via:传话=乙料]', '产出1 <- 工序一 [target]', '产出2 <- 工序二 [target]', '产出3 <- 总闸 [target]', '产出4 <- 总闸 [target]', '产出5 <- 总闸 [target]', '产出6 <- 总闸 [target]', '归档 <- ' + pads.join(', ')].concat(extra || []).join('\n')).graph; }
var bg = runS(bigWf()), bu = bg.sg.list.filter(function (p) { return p.kind === 'unhub'; })[0];
ok(bg.c.T === 6 && E.binom(bg.c.attackable.length, 2) > E.EXACT_BUDGET && bg.ev.curve.anyApprox && bg.ev.curve.points[1].exact && !bg.ev.curve.points[2].exact, '大图（' + bg.c.attackable.length + ' 个可打击节点）：W(1) 精确，W(2) 起是启发式上界');
ok(bu && bu.node === '传话' && bu.monotone === true && bu.cmp.noWorse && bu.cmp.better && bu.after.curve.points[1].surv === bg.ev.curve.points[1].surv && bu.after.curve.points[2].surv > bg.ev.curve.points[2].surv && !bu.after.curve.points[2].exact, '大图 unhub：单调定理成立、曲线看上去也逐档不降且有升——但唯一变好的一档 W(2)（' + (bu ? bg.ev.curve.points[2].surv + ' → ' + bu.after.curve.points[2].surv : '?') + ' / 6）只是启发式上界');
ok(bu && bu.proof === '' && bu.certified === false && bu.lossless === false && !E.diagnose(bg.ev, bg.sg).reasons.some(function (r) { return r.type === 'coupling'; }), '→ 严格提升没有精确档位作证，不发无损标签，诊断也不把它算作「白捡的优化」（v1.4 初版在这里会误发）');
var bg1 = runS(bigWf(['产出1 <- 工序一, 工序二'])), bu1 = bg1.sg.list.filter(function (p) { return p.kind === 'unhub'; })[0];
ok(bu1 && bu1.monotone === true && bg1.ev.curve.anyApprox && bu1.after.curve.points[1].exact && bu1.after.curve.points[1].surv > bg1.ev.curve.points[1].surv === false && bu1.lossless === false, '大图、W(1) 没变好的变体同样不发标签');
var bgW = runS(S.parseDSL(['# domain: workflow', '甲料', '乙料', '传话 <- 甲料, 乙料', '工序一 <- 传话 [via:传话=甲料]', '工序二 <- 传话 [via:传话=乙料]', '产出1 <- 工序一 [target]', '产出2 <- 工序二 [target]', '归档 <- ' + Array.apply(null, { length: 360 }).map(function (_, i) { return '填充' + i; }).join(', ')].join('\n')).graph), buW = bgW.sg.list.filter(function (p) { return p.kind === 'unhub'; })[0];
ok(buW && buW.after.curve.anyApprox && buW.monotone === true && buW.after.curve.points[1].exact && buW.after.curve.points[1].surv === 1 && bgW.ev.curve.points[1].surv === 0 && buW.proof === 'monotone' && buW.lossless === true, '大图上有据可依的情形：单调定理保证逐档不降 + 精确的 W(1) 从 0/2 升到 1/2 → 仍然发无损标签（不是一刀切封杀大图）');
var ovLines = ['新规 <- 填充0', '旧规 <- 填充1', '新规 ~> 旧规', '归档二 <- 旧规, 填充2'];
var bgO = runS(bigWf(ovLines)), buO = bgO.sg.list.filter(function (p) { return p.kind === 'unhub'; })[0];
ok(buO && bgO.c.dormantList.length === 1 && bgO.ev.curve.anyApprox && buO.monotone === false && buO.cmp.noWorse && buO.cmp.better && buO.proof === '' && buO.lossless === false, '大图加一条 ~> 覆盖：整张图不再单调（monotone = false），变好的那一档又只是启发式上界 → 看上去逐档不降且有升也不发无损标签');
// 定理交叉验证：随机小图上，凡是 monotoneRewire 核验通过的 unhub，暴力枚举所有 ≤ 3 刀的攻击集合，术后丢的目标必须是术前丢的目标的子集
(function () {
  var seed = 20261227, rnd = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, pick = function (n) { return Math.floor(rnd() * n); };
  var graphs = 0, proved = 0, sets = 0, bad = 0, labelled = 0;
  for (var t = 0; t < 400; t++) {
    var n = 7 + pick(6), nodes = [], i, j;
    for (i = 0; i < n; i++) {
      var deps = [], nd = i < 2 ? 0 : pick(4);
      for (j = 0; j < nd; j++) { var d = rnd() < 0.12 ? pick(n) : pick(i); if (d !== i && deps.indexOf('n' + d) < 0) deps.push('n' + d); }
      nodes.push({ id: 'n' + i, deps: deps, gate: rnd() < 0.25 ? 'or' : 'and', target: i >= n - 3 });
    }
    nodes.forEach(function (x) { if (x.deps.length && rnd() < 0.5) { var h = nodes[+x.deps[0].slice(1)]; if (h.deps.length) { x.via = {}; x.via[h.id] = [h.deps[pick(h.deps.length)]]; } } });
    var c0 = E.compile(E.normalize({ domain: 'workflow', nodes: nodes })), sg = E.surgeries(c0, E.evaluate(c0), 'linear', 1);
    graphs++;
    sg.list.forEach(function (p) {
      if (p.kind !== 'unhub') return;
      if (p.lossless) { labelled++; if (!p.proof) bad++; }
      if (!p.monotone) return;
      proved++;
      var ca = p.after.c, A = ca.attackable.map(function (x) { return ca.g.nodes[x].id; }), chk = function (ids) { sets++; var lb = E.simulate(c0, ids).lostTargets, la = E.simulate(ca, ids).lostTargets; if (la.some(function (x) { return lb.indexOf(x) < 0; })) bad++; };
      for (var a = 0; a < A.length; a++) { chk([A[a]]); for (var b = a + 1; b < A.length; b++) { chk([A[a], A[b]]); for (var e = b + 1; e < A.length; e++) chk([A[a], A[b], A[e]]); } }
    });
  }
  ok(proved >= 30 && sets > 5000 && bad === 0, '单调改接定理的暴力交叉验证：' + graphs + ' 张随机图（含环 / OR 门 / via）里 ' + proved + ' 台被核验为单调的 unhub，枚举 ' + sets + ' 个 ≤ 3 刀攻击集合，术后丢的目标无一例外都是术前丢的目标的子集；' + labelled + ' 个无损标签全部带证明');
})();
// —— v1.4 审查修复：无损标签的证明强度（拆仓 / 按需加载 / 拆枢纽 / 非单调改接一律走「定理或枚举」这道闸，抽样与启发式上界都不算证据）——
// ① 精确 E[Y]：与手算 / 独立暴力枚举逐位吻合
var RP = { high: 0.25, mid: 0.10, low: 0.03 };
function bruteEY(c0, corr) { // 测试自带的独立实现：不分锥，直接枚举全部可打击节点与分组冲击，用 simulate() 逐情形数
  var A = c0.attackable.map(function (i) { return c0.g.nodes[i]; }), G = corr ? E.shockGroups(c0) : [], nb = A.length + G.length, sum = 0;
  for (var mask = 0; mask < (1 << nb); mask++) {
    var pr = 1, down = {}, q;
    for (q = 0; q < G.length; q++) { if (mask & (1 << (A.length + q))) { pr *= E.GROUP_SHOCK_P; G[q].members.forEach(function (i) { down[c0.g.nodes[i].id] = 1; }); } else pr *= 1 - E.GROUP_SHOCK_P; }
    for (q = 0; q < A.length; q++) { var pq = RP[A[q].risk] || RP.mid; if (mask & (1 << q)) { pr *= pq; down[A[q].id] = 1; } else pr *= 1 - pq; }
    sum += pr * E.simulate(c0, Object.keys(down)).keptTargets.length;
  }
  return sum / c0.T;
}
var eyc = E.compile(S.parseDSL('甲 [group:夜班] [risk:high]\n乙 [group:夜班]\n丙 [risk:low]\n成品 <- 甲, 乙 [target]\n副品 <- 乙, 丙 [or] [target]').graph);
var eyI = E.expectedExact(eyc), eyC = E.expectedExact(eyc, { correlated: true });
var eyIhand = (0.75 * 0.9 + (1 - 0.1 * 0.03)) / 2, eyChand = (0.88 * 0.75 * 0.9 + (1 - (0.12 + 0.88 * 0.1) * 0.03)) / 2;
ok(Math.abs(eyI - eyIhand) < 1e-12 && Math.abs(eyC - eyChand) < 1e-12 && Math.abs(eyI - bruteEY(eyc, false)) < 1e-12 && Math.abs(eyC - bruteEY(eyc, true)) < 1e-12, 'expectedExact：精确 E[Y] 与手算逐位吻合（独立 ' + eyI.toFixed(6) + '，同组冲击 ' + eyC.toFixed(6) + '），也与独立暴力枚举一致');
ok(Math.abs(E.expectedSurvival(eyc) - eyI) < 0.03 && Math.abs(E.expectedSurvival(eyc) - eyI) > 1e-9 && E.expectedExact(eyc, { budget: 4 }) === null, '抽样估计只是在精确值附近（差 ' + Math.abs(E.expectedSurvival(eyc) - eyI).toFixed(4) + '，不为 0）——所以不能拿它证明「E[Y] 没掉」；枚举预算不够时 expectedExact 返回 null，而不是退回抽样');
var eyOv = E.compile(S.parseDSL(byId.constitution.views[0].dsl).graph);
ok(eyOv.dormantList.length > 0 && (E.expectedExact(eyOv) === null || E.expectedExact(eyOv) > 0), '含 ~> 覆盖的图不做锥分解，直接全局枚举；《美国宪法》太大枚举不了就老实返回 null');
// ② curveProof：只认精确档位
var cpB = { attackable: 20, points: [{ w: 1, surv: 4, exact: true }, { w: 0.5, surv: 2, exact: true }, { w: 0.25, surv: 1, exact: false }, { w: 0, surv: 0, exact: false }] };
var cpA = function (ex2, w2, full) { return { attackable: full ? 3 : 20, points: [{ w: 1, surv: 4, exact: true }, { w: 0.75, surv: 3, exact: true }, { w: w2, surv: w2 * 4, exact: ex2 }, { w: 0, surv: 0, exact: ex2 }] }; };
ok(E.curveProof(cpB, cpA(false, 0.5, false)).noWorse === false && E.curveCompare(cpB, cpA(false, 0.5, false)).noWorse === true && E.curveProof(cpB, cpA(false, 0.5, false)).strict === true, 'curveProof：术后 W(2) 只是启发式上界 → 「看上去逐档不降」（curveCompare.noWorse = true）不构成证明（noWorse = false）；W(1) 的精确提升仍如实记为 strict');
ok(E.curveProof(cpB, cpA(true, 0.5, false)).noWorse === false && E.curveProof(cpB, cpA(true, 0.5, true)).noWorse === true && E.curveProof(cpB, cpA(true, 0, true)).noWorse === false, 'curveProof 对所有 k 负责：术后画出来的每档都精确，但可打击节点没枚举完、术前又没精确跌到 0 → 画面之外的档位没着落，不算证明；术后已枚举到全部可打击节点且逐档不低于术前上界 → 成立；有一档低于术前上界 → 证明不成立');
// ③ 小图：三类手术的无损标签都带证明
ok(ub.lossless && ub.strictLossless && ub.proof === 'monotone' && ub.monotoneProof && ub.monotone === false && ub.contract === 'v1.3' && E.monotoneRewire(xc.c, ub.after.c), 'unbarrel（cards/index.ts 精确改接）：无损标签来自单调改接定理（proof = monotone），不再只凭两条曲线的比较');
var cdx = runS(S.parseDSL(byId.mixed.views[0].dsl).graph, 'logic'), spx = cdx.sg.all.filter(function (p) { return p.kind === 'split'; })[0];
ok(spx && spx.reliabilityLossless && spx.proof === 'exact' && !spx.monotone && spx.curveProven && spx.strict && spx.eyExact && spx.eyExact.after >= spx.eyExact.before && Math.abs(spx.eyExact.before - bruteEY(cdx.c, false)) < 1e-9, '「代码 / 电路」标本的分组拆仓：新增节点、不在单调定理内 → 可靠性靠枚举拿证明（proof = exact，reliabilityLossless）：W(k) 每档精确且逐档不降、有升，E[Y] 精确值 ' + (spx ? spx.eyExact.before.toFixed(4) + ' → ' + spx.eyExact.after.toFixed(4) : '?') + '（术前值与独立暴力枚举一致）');
var spx1 = E.surgeries(cdx.c, E.evaluate(cdx.c), 'linear', 1, { domain: 'logic', eyBudget: 8, strict: true }).all.filter(function (p) { return p.kind === 'split'; })[0];
ok(spx1 && spx1.cmp.noWorse && spx1.cmp.better && spx1.dExpected > 0 && spx1.eyExact === null && spx1.proof === '' && spx1.lossless === false, '同一台拆仓，把 E[Y] 枚举预算压到算不出：曲线逐档不降且有升、抽样 E[Y] 也涨了（+' + (spx1 ? spx1.dExpected.toFixed(3) : '?') + '）——但没有精确值就没有证明，不发无损标签（旧规则 noWorse && better 会直接发）');
// ④ 大图反例：两条启发式上界之间的「改善」不再换来无损标签
function bigSplit(dom) { var pads = []; for (var i = 0; i < 360; i++) pads.push('填充' + i); return S.parseDSL(['# domain: ' + dom, 'a1 [group:甲组]', 'a2 [group:甲组]', 'b1 [group:乙组]', 'b2 [group:乙组]', '总入口 <- a1, a2, b1, b2', '产出甲 <- 总入口 [group:甲组] [target]', '产出乙 <- 总入口 [group:乙组] [target]', '归档 <- ' + pads.join(', ') + ' [target]'].join('\n')).graph; }
var bsx = runS(bigSplit('logic')), bsp = bsx.sg.all.filter(function (p) { return p.kind === 'split'; })[0];
ok(bsx.ev.curve.anyApprox && bsp && bsp.cmp.noWorse && bsp.cmp.better && bsp.after.curve.points[1].exact && bsp.strict && !bsp.curveProven && bsp.proof === '' && bsp.lossless === false, '大图（' + bsx.c.attackable.length + ' 个可打击节点）上的分组拆仓：W(1) 精确变好、曲线看上去逐档不降——但 W(2) 起是启发式上界，E[Y] 也枚举不了 → 没有证明，lossless = false（v1.3 规则 noWorse && better 在这里会误发）');
ok(!E.diagnose(bsx.ev, bsx.sg).reasons.some(function (r) { return r.type === 'coupling'; }) && E.diagnose(bsx.ev, bsx.sg).dominated === false, '→ diagnose() 不再把这台未经证明的拆仓算作「白捡的优化」');
function bigBarrel(named) { var L = ['# domain: code', '子甲', '子乙', '子丙', 'index.ts <- 子甲, 子乙, 子丙', '入口一 <- index.ts' + (named ? ' [via:index.ts=子甲]' : '') + ' [target]', '入口二 <- index.ts' + (named ? ' [via:index.ts=子乙]' : '') + ' [target]'], pads = []; for (var i = 0; i < 360; i++) pads.push('填充' + i); L.push('归档 <- ' + pads.join(', ') + ' [target]'); return S.parseDSL(L.join('\n')).graph; }
var bbx = runS(bigBarrel(true)), bbu = bbx.sg.all.filter(function (p) { return p.kind === 'unbarrel'; })[0];
ok(bbx.ev.curve.anyApprox && bbu && bbu.monotone && bbu.proof === 'monotone' && bbu.lossless && bbu.after.curve.points[1].exact && bbu.after.curve.points[1].surv > bbx.ev.curve.points[1].surv, '大图上的 unbarrel：曲线后段同样是启发式上界，但单调改接定理对任意故障集合成立、W(1) 的严格提升是精确值 → 有证明，照发无损标签（证明强度够就不误伤）');
// ⑤ 非单调改接（图含 ~>）：E[Y] 用精确值作证，不用抽样
ok(ovu && ovu.proof === 'exact' && ovu.eyExact && ovu.eyExact.after >= ovu.eyExact.before - 1e-12 && Math.abs(ovu.eyExact.before - bruteEY(ovx.c, false)) < 1e-9 && Math.abs(ovu.eyExact.after - bruteEY(ovu.after.c, false)) < 1e-9, '含 ~> 的 unhub：proof = exact 现在附带术前 / 术后 E[Y] 的精确值（' + (ovu && ovu.eyExact ? ovu.eyExact.before.toFixed(5) + ' → ' + ovu.eyExact.after.toFixed(5) : '?') + '），与独立暴力枚举一致');
var ovLow = E.surgeries(ovx.c, E.evaluate(ovx.c), 'linear', 1, { eyBudget: 8 }).all.filter(function (p) { return p.kind === 'unhub'; })[0];
ok(ovLow && ovLow.dExpected >= -1e-9 && ovLow.curveProven && ovLow.strict && ovLow.eyExact === null && ovLow.proof === '' && ovLow.lossless === false, '同一台手术在 E[Y] 算不出精确值时：抽样估计 dExpected ≥ 0、曲线全程精确都不够 → proof 为空，不发无损标签（v1.4 初版在这里凭抽样发证）');
var ovCorr = E.surgeries(ovx.c, E.evaluate(ovx.c, { correlated: true }), 'linear', 1).all.filter(function (p) { return p.kind === 'unhub'; })[0];
ok(ovCorr && ovCorr.eyExact && Math.abs(ovCorr.eyExact.before - bruteEY(ovx.c, true)) < 1e-9 && Math.abs(ovCorr.eyExact.after - bruteEY(ovCorr.after.c, true)) < 1e-9, '同组冲击口径下，认证用的精确 E[Y] 也按同一口径枚举（' + (ovCorr && ovCorr.eyExact ? ovCorr.eyExact.before.toFixed(5) + ' → ' + ovCorr.eyExact.after.toFixed(5) : '?') + '）');
// ⑥ 暴力交叉验证：随机小图上每一个无损标签都经得起「所有故障集合 + 精确 E[Y]」的检验
(function () {
  var seed = 20261227, rnd = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, pick = function (n) { return Math.floor(rnd() * n); };
  var stat = { graphs: 0, cands: 0, labelled: 0, bad: 0, kinds: {}, unproven: 0, costed: 0 }, GR = ['甲组', '乙组', ''], RK = ['high', '', 'low'];
  var fullCurve = function (c0) { return E.wCurve(c0, { budget: 1e12, maxK: 64 }); };
  for (var t = 0; t < 360; t++) {
    var dom = t % 2 ? 'code' : 'logic', n = 7 + pick(4), nodes = [], i, j;
    for (i = 0; i < n; i++) {
      var deps = [], nd = i < 3 ? 0 : 1 + pick(4);
      for (j = 0; j < nd; j++) { var d = rnd() < 0.06 ? pick(n) : pick(i); if (d !== i && deps.indexOf('n' + d) < 0) deps.push('n' + d); }
      nodes.push({ id: 'n' + i, deps: deps, gate: deps.length > 1 && rnd() < 0.15 ? 'or' : 'and', target: i >= n - 3, group: GR[pick(3)], risk: RK[pick(3)] });
    }
    nodes.forEach(function (x) { if (x.deps.length && rnd() < 0.6) { var h = nodes[+x.deps[0].slice(1)]; if (h.deps.length) { x.via = {}; x.via[h.id] = [h.deps[pick(h.deps.length)]]; } } });
    var corr = t % 3 === 0, c0 = E.compile(E.normalize({ domain: dom, nodes: nodes }));
    if (c0.attackable.length > 9) continue;
    var sg = E.surgeries(c0, E.evaluate(c0, { correlated: corr }), 'linear', 1, { strict: true }), wb = null, eb = null;
    stat.graphs++;
    sg.evaluated.forEach(function (p) {
      stat.cands++;
      if (p.lossless && !(p.reliabilityLossless && p.dNodes <= 0 && p.dEdges <= 0 && p.certStatus === 'certified')) stat.bad++;
      if (!p.lossless && p.reliabilityLossless) { stat.costed++; if (!(p.dNodes > 0 || p.dEdges > 0) || p.certStatus !== 'refuted' || p.certGap !== 'cost') stat.bad++; }
      if (!p.certStatus) stat.bad++;
      if ((p.kind === 'split' || p.kind === 'lazy_split' || p.kind === 'unbarrel') && p.cmp.noWorse && p.cmp.better && !p.reliabilityLossless) stat.unproven++;
      if (!p.reliabilityLossless) return;
      stat.labelled++; stat.kinds[p.kind] = (stat.kinds[p.kind] || 0) + 1;
      if (!p.proof) stat.bad++;
      if (p.after.c.attackable.length > 11) { stat.bad++; return; }
      wb = wb || fullCurve(c0); if (eb == null) eb = bruteEY(c0, corr);
      var wa = fullCurve(p.after.c), K = Math.max(wb.points.length, wa.points.length), strict = false;
      for (var k = 1; k < K; k++) { var x = wb.points[Math.min(k, wb.points.length - 1)].w, y = wa.points[Math.min(k, wa.points.length - 1)].w; if (y < x - 1e-12) stat.bad++; if (y > x + 1e-12) strict = true; }
      if (p.kind !== 'cycle' && !strict) stat.bad++;
      if (bruteEY(p.after.c, corr) < eb - 1e-9) stat.bad++;
    });
  }
  ok(stat.graphs > 150 && stat.labelled >= 40 && (stat.kinds.split || 0) + (stat.kinds.lazy_split || 0) >= 5 && (stat.kinds.unbarrel || 0) >= 5 && stat.bad === 0, '无损标签的暴力交叉验证：' + stat.graphs + ' 张随机小图（code / logic 各半，含环 / OR / via / 分组 / 风险，三分之一开同组冲击）共 ' + stat.cands + ' 台已重算候选（surg.evaluated），' + stat.labelled + ' 台获得可靠性无损证明（' + JSON.stringify(stat.kinds) + '）——逐个用「全部故障集合的精确 W(k) + 独立暴力枚举的精确 E[Y]」复核，无一反例；其中 ' + stat.costed + ' 台要新增节点 / 依赖，只发 reliabilityLossless、不发 lossless（certGap = cost）；另有 ' + stat.unproven + ' 台「曲线看上去更好」但拿不出证明的拆仓 / 拆枢纽被拒发');
})();
// 相关冲击同口径
var wxc = E.surgeries(wx.c, E.evaluate(wx.c, { correlated: true }), 'linear', 1);
ok(wxc.list.every(function (p) { return p.after.correlated === true; }) && wxc.domain === 'workflow', 'workflow 手术同样沿用 { correlated } 故障口径（' + wxc.list.length + ' 台）');

console.log('v1.4 · 内置案例「跨时区协作与发版流程」');
var WF = byId.workflow, WFB = WF.views[0], WFA = WF.views[1];
ok(P.length === 6 && WF.domain === 'workflow' && WF.views.length === 2 && P.categories.length === 3 && P.every(function (q) { return q.tag && P.categories.some(function (ct) { return ct.id === q.cat; }); }), '6 个内置案例，全部归入案例库的 3 个分组并带一句标签；新案例 domain = workflow、双视图');
var cb0 = load(WFB.dsl), ca0 = load(WFA.dsl), evb = E.evaluate(cb0), eva = E.evaluate(ca0);
ok(cb0.g.domain === 'workflow' && ca0.g.domain === 'workflow' && cb0.N >= 14 && cb0.N <= 18 && ca0.N >= 14 && ca0.N <= 18 && cb0.T === 3 && ca0.T === 3, '两套视图：' + cb0.N + ' / ' + ca0.N + ' 个节点（14–18），同样 3 个目标');
function grp(c0) { return E.shockGroups(c0).map(function (g) { return g.name + ':' + g.members.length; }).join(); }
ok(/云端自动化:\d+,制作人时区:\d+,服主时区:\d+/.test(grp(cb0)) && /云端自动化:\d+,制作人时区:\d+,服主时区:\d+/.test(grp(ca0)), '三个分组都能触发相关冲击：优化前 ' + grp(cb0) + '；优化后 ' + grp(ca0));
ok(cb0.cyclic.length === 1 && evb.curve.points[1].w === 0 && evb.maxBlast === 1 && !evb.curve.anyApprox, '优化前：1 个返工环（' + cb0.comps[cb0.cyclic[0]].map(function (i) { return cb0.g.nodes[i].id; }).join(' ⇄ ') + '），存在单点瓶颈（W(1) = 0，最大连坐 100%）');
ok(ca0.cyclic.length === 0 && eva.curve.points[1].w > evb.curve.points[1].w && eva.curve.points[2].w > evb.curve.points[2].w && eva.maxBlast < evb.maxBlast && !eva.curve.anyApprox && E.falseRedundancy(ca0, eva.blast).length === 0, '优化后：0 环，W(1) ' + pct(evb.curve.points[1].w) + ' → ' + pct(eva.curve.points[1].w) + '、W(2) ' + pct(evb.curve.points[2].w) + ' → ' + pct(eva.curve.points[2].w) + ' 严格更优，最大连坐 ' + pct(evb.maxBlast) + ' → ' + pct(eva.maxBlast) + '，且没有假双保险');
['workflow', 'code', 'logic'].forEach(function (dm) {
  var r1 = mixCase(cb0, dm, true), r2 = mixCase(cb0, dm, false);
  ok(r1.ok && r2.ok && r1.differs && r1.polluted, '发版流程（优化前）· ' + dm + ' 手术库：baseEv 口径与 opts.correlated 相反时术前同步重算，正反两向都与同口径基准逐位一致（' + r1.n + ' / ' + r2.n + ' 台）');
});
var ebI = E.expectedSurvival(cb0, 0, { correlated: false }), ebC = E.expectedSurvival(cb0, 0, { correlated: true }), eaI = E.expectedSurvival(ca0, 0, { correlated: false }), eaC = E.expectedSurvival(ca0, 0, { correlated: true });
ok(ebI - ebC > 0.05 && eaI - eaC > 0.05 && ebC === E.expectedSurvival(cb0, 0, { correlated: true }), '{ correlated: true } 相比独立故障有显著差异且可复现：优化前 ' + pct(ebI) + ' → ' + pct(ebC) + '；优化后 ' + pct(eaI) + ' → ' + pct(eaC));
ok(eaI > ebI && eaC > ebC, '两种故障口径下优化后的平均保住都更高（独立 +' + ((eaI - ebI) * 100).toFixed(1) + '，相关 +' + ((eaC - ebC) * 100).toFixed(1) + ' 个百分点）');
var xb = runS(S.parseDSL(WFB.dsl).graph); show('发版 ', xb);
var xk = {}; xb.sg.list.forEach(function (p) { xk[p.kind] = p; });
ok(xb.sg.domain === 'workflow' && xk.cycle && xk.unhub && xk.backup && xb.sg.list.every(function (p) { return p.after.c.T === 3; }), '优化前的手术单：解返工环 + 取消传话筒 + 关键单点兜底，目标数始终是 3');
ok(xk.cycle && xk.cycle.monotone && xk.cycle.lossless === true && xk.cycle.after.c.cyclic.length === 0 && xk.cycle.cuts.length === 1 && xk.cycle.cuts[0].to === '代码改动' && xk.cycle.cuts[0].from === '打回返工', '解环切口 =「代码改动 不再干等 打回返工」，单调 AND 剪边 → lossless === true');
ok(xk.unhub && xk.unhub.node === '制作人人工传话' && xk.unhub.precise === 3 && xk.unhub.lossless === true && xk.unhub.after.curve.points[1].surv === 1 && xk.unhub.after.maxBlast < 1, '取消「制作人人工传话」：3 个下游精确直连，W(1) 0/3 → ' + (xk.unhub ? xk.unhub.after.curve.points[1].surv : '?') + '/3，白捡的优化');
var xBk = {}; xb.sg.all.forEach(function (p) { if (p.kind === 'backup') xBk[p.node] = p; });
ok(xBk['制作人'] && xBk['制作人'].lossless === false && xBk['制作人'].meanOnly === true && xBk['制作人'].after.curve.points[1].surv === 0 && E.simulate(xBk['制作人'].after.c, ['制作人·原岗']).lostTargets.length === 0, '给最大单点「制作人」加兜底：制作人睡觉不再停摆，但其余单点仍在、W(1) 没变 → 不发无损标签，如实标「仅改善随机均值」');
ok(xk.backup && xk.backup.node === '制作人人工传话' && xk.backup.lossless === false && xk.backup.siblings.length === 0 && xk.backup.after.curve.points[1].surv === 1 && xk.backup.after.expected > xBk['制作人'].after.expected + 0.02 && E.targetMask(xb.c, xb.c.idx['制作人']) === E.targetMask(xb.c, xb.c.idx['制作人人工传话']), '「制作人」与「制作人人工传话」连坐集合相同但兜底效果不同：各自重算后，收益更高的传话岗兜底上榜（W(1) 0/3 → 1/3），二者不称兄弟');
// 彩蛋：用假的 app 接口跑一遍，数字全部来自引擎
function eggApi(dsl) {
  var cc = load(dsl), st = { cards: [], pulled: null, view: null };
  st.api = { pull: function (ids) { st.pulled = ids; return E.simulate(cc, ids); }, reset: function () {}, has: function (id) { return cc.idx[id] != null; }, simOn: function (d, ids) { return E.simulate(d ? load(d) : cc, ids); }, view: function (i) { st.view = i; }, card: function (o) { st.cards.push(o); }, chime: function () {},
    stats: function (d) { var c2 = d ? load(d) : cc, e2 = E.evaluate(c2); return { N: c2.N, T: c2.T, cycles: c2.cyclic.length, points: e2.curve.points, maxBlast: e2.maxBlast, expected: E.expectedSurvival(c2, 0, { correlated: false }), expectedCorr: E.expectedSurvival(c2, 0, { correlated: true }) }; } };
  return st;
}
ok(WFB.eggs.length >= 3 && WFA.eggs.length >= 3, '彩蛋按钮：优化前 ' + WFB.eggs.length + ' 个，优化后 ' + WFA.eggs.length + ' 个（含视图切换）');
var g1 = eggApi(WFB.dsl); WFB.eggs[0].run(g1.api);
ok(g1.pulled.join() === '制作人' && E.simulate(cb0, ['制作人']).lostTargets.length === 3 && /3 \/ 3/.test(g1.cards[0].title), '彩蛋 1「假如制作人离线 / 睡觉」：抽掉制作人 → 3 / 3 个目标停摆');
var g2 = eggApi(WFB.dsl); WFB.eggs[1].run(g2.api);
var tzIds = cb0.g.nodes.filter(function (n) { return n.group === '制作人时区' && cb0.attackable.indexOf(cb0.idx[n.id]) >= 0; }).map(function (n) { return n.id; }).sort().join();
ok(g2.pulled.slice().sort().join() === tzIds && g2.pulled.length >= 2 && g2.cards.length === 1, '彩蛋 2「触发跨时区休眠冲击」：同时抽掉「制作人时区」整组 ' + g2.pulled.length + ' 个节点（与图上的分组完全一致）');
var g3 = eggApi(WFB.dsl); WFB.eggs[2].run(g3.api);
ok(g3.view === 1 && /66\.7%/.test(g3.cards[0].html) && /0 \/ 3/.test(g3.cards[0].html), '视图切换彩蛋：切到「优化后」并现场对比 W(k) / 环数（卡片里的数字来自重算）');
var g4 = eggApi(WFA.dsl); WFA.eggs[0].run(g4.api);
ok(E.simulate(ca0, ['制作人']).lostTargets.length === 0 && /3 \/ 3 → 0 \/ 3/.test(g4.cards[0].title), '优化后同一刀：制作人去睡觉，停摆 3 / 3 → 0 / 3');
var g5 = eggApi(WFA.dsl); WFA.eggs[1].run(g5.api);
var cloudIds = ca0.g.nodes.filter(function (n) { return n.group === '云端自动化'; }).map(function (n) { return n.id; }).sort().join();
ok(g5.pulled.slice().sort().join() === cloudIds && E.simulate(ca0, g5.pulled).keptTargets.join() === '线上故障止血', '优化后「云端自动化整组宕机」：整组 ' + g5.pulled.length + ' 个节点同时倒，只有带跨时区人工兜底的「线上故障止血」幸存');
var g6 = eggApi(WFA.dsl); WFA.eggs[WFA.eggs.length - 1].run(g6.api); ok(g6.view === 0, '优化后视图可一键切回「优化前」');
// 提图提示词
ok(/工作流 \/ SOP/.test(S.PROMPT) && /# domain: workflow/.test(S.PROMPT) && /返工循环/.test(S.PROMPT) && /备用方案/.test(S.PROMPT) && /\[group:/.test(S.PROMPT) && /谁等谁/.test(S.PROMPT) && S.PROMPT.split('【待转写文本】').length === 2, 'AI 提图提示词补充了工作流 / SOP 抽取规则（谁等谁 / 返工循环 / 备用方案 / 同组）');
var pm = S.PROMPT.match(/【示例 2 · 工作流】\n```\n([\s\S]*?)```/), pg = pm ? S.parseDSL(pm[1]) : null;
ok(pg && !pg.errors.length && pg.graph.domain === 'workflow' && E.compile(pg.graph).cyclic.length === 1, '提示词里的工作流示例本身就是合法 DSL（含一个返工环）');

console.log('v1.4 · 审查阻断项回归（假双保险 ≠ 白捡 / 兄弟等效证明 / 传话筒候选不被提前截断）');
// ① 假双保险不是「删一路也不会更糟」。评审反例：公共源能同时击穿两路，但单独抽掉甲时是 B 在保住交付。
var frDsl = '公共源\n甲\n乙\nA <- 公共源, 甲\nB <- 公共源, 乙\n交付 <- A, B [or] [target]';
var frP = S.parseDSL(frDsl), frC = E.compile(frP.graph);
var frCut = E.compile(S.parseDSL(frDsl.replace('交付 <- A, B [or] [target]', '交付 <- A [or] [target]')).graph);
ok(!frP.errors.length && frC.isOr[frC.idx['交付']] === 1 && frC.T === 1 && frCut.T === 1 && frCut.N === frC.N, '评审反例建图：A <- 公共源, 甲；B <- 公共源, 乙；交付 <- A, B [or] [target]（对照图只删掉 B 这一路，节点数不变）');
ok(E.simulate(frC, ['公共源']).lostTargets.join() === '交付' && E.simulate(frC, ['甲']).lostTargets.length === 0 && E.simulate(frC, ['乙']).lostTargets.length === 0, '原图：公共源一倒两路齐断（确实是假双保险）；但单独抽掉甲 / 乙，交付都还在');
ok(E.simulate(frCut, ['甲']).lostTargets.join() === '交付' && E.expectedSurvival(frCut) < E.expectedSurvival(frC) - 0.02, '删掉 B 这一路后：单独抽掉甲，交付立即失效；E[Y] ' + pct(E.expectedSurvival(frC)) + ' → ' + pct(E.expectedSurvival(frCut)) + ' —— 「删掉多余那路也不会更糟」是错的');
['logic', 'workflow', 'code'].forEach(function (dm) {
  var x = runS(S.parseDSL(frDsl).graph, dm), dg = E.diagnose(x.ev, x.sg), rr = dg.reasons.filter(function (r) { return r.type === 'redundancy'; })[0], fx = x.sg.all.filter(function (p) { return p.kind === 'redundancy'; })[0];
  ok(x.sg.falseRedundancy.length === 1 && x.sg.falseRedundancy[0].or === '交付' && x.sg.falseRedundancy[0].dominator === '公共源' && rr && rr.lossless === false && dg.dominated === false && !dg.reasons.some(function (r) { return r.lossless === true; }), dm + '：假双保险照常被检出并列为提示（lossless: false），但诊断不再因此判「存在白捡的优化」（dominated = false）');
  ok(fx && fx.lossless === false && fx.dNodes >= 1 && fx.after.c.T === 1, dm + '：修法是给一路换独立来源 / 另接旁路——多花 ' + (fx ? fx.dNodes : '?') + ' 个节点，是有代价的加固，不发无损标签');
});
var mxd = runS(S.parseDSL(byId.mixed.views[0].dsl).graph, 'logic'), mxg = E.diagnose(mxd.ev, mxd.sg);
ok(mxd.sg.falseRedundancy.length === 2 && mxg.reasons.filter(function (r) { return r.type === 'redundancy'; })[0].lossless === false && mxg.dominated === mxg.reasons.some(function (r) { return r.type !== 'redundancy' && r.lossless === true; }), '「代码 / 电路」标本：2 处假双保险只作提示；dominated 只取决于有证明的无损手术（解环 / 拆仓），与假双保险无关');
ok(E.diagnoseStrict({ metrics: mxd.ev.metrics, curve: mxd.ev.curve, maxBlast: mxd.ev.maxBlast }, { falseRedundancy: mxd.sg.falseRedundancy, list: [], cycleLossless: false }).dominated === false, '只剩假双保险这一条理由（没有任何无损手术）时，dominated 必为 false');
var appSrc = require('fs').readFileSync(require('path').join(__dirname, 'app.js'), 'utf8');
ok(!/删掉多余那路也不会更糟/.test(appSrc) && /不代表其中哪一路是多余的/.test(appSrc), '界面文案：不再出现「删掉多余那路也不会更糟」，改为如实说明「共用一块砖 ≠ 其中一路多余」');

// ② 对称兄弟：合并前必须证明两张术后图按节点对应改名后是同一张图
function gj(nodes) { return E.normalize({ domain: 'workflow', nodes: nodes }); }
function twoHubs(v1, v2) { return gj([{ id: '甲' }, { id: '乙' }, { id: '中转一', deps: ['甲', '乙'] }, { id: '中转二', deps: ['甲', '乙'] },
  { id: '工序一', deps: ['中转一', '中转二'], via: v1 }, { id: '工序二', deps: ['中转一', '中转二'], via: v2 }, { id: '产出1', deps: ['工序一'], target: true }, { id: '产出2', deps: ['工序二'], target: true }]); }
var hSame = runS(twoHubs({ '中转一': ['甲'], '中转二': ['甲'] }, { '中转一': ['乙'], '中转二': ['乙'] })), hDiff = runS(twoHubs({ '中转一': ['甲'], '中转二': ['乙'] }, { '中转一': ['乙'], '中转二': ['甲'] }));
var uSame = hSame.sg.all.filter(function (p) { return p.kind === 'unhub'; }), uDiff = hDiff.sg.all.filter(function (p) { return p.kind === 'unhub'; });
ok(E.twinKey(hSame.c, hSame.c.idx['中转一']) === E.twinKey(hSame.c, hSame.c.idx['中转二']) && uSame.length === 1 && uSame[0].siblings.length === 1, '两个中转节点上下游相同、下游的 via 登记也相同 → 是真兄弟：取消哪一个得到的术后图改名后完全相同，合并为 1 条 + 1 个兄弟');
ok(E.twinKey(hDiff.c, hDiff.c.idx['中转一']) !== E.twinKey(hDiff.c, hDiff.c.idx['中转二']) && uDiff.length === 2 && uDiff.every(function (p) { return p.siblings.length === 0; }) && E.sameEffect(uDiff[0], uDiff[1]) === false, '上下游相同但 via 登记不同（工序一经中转一要甲、经中转二要乙）→ twinKey 已纳入 via，不再是孪生；取消后的改接结果不同，两条候选各自保留');
var swapHub = function (id) { return id === '中转一' ? '中转二' : id === '中转二' ? '中转一' : id; };
ok(uDiff.length === 2 && uDiff[0].dNodes === uDiff[1].dNodes && uDiff[0].dEdges === uDiff[1].dEdges && uDiff[0].after.curve.points.map(function (q) { return q.surv; }).join() === uDiff[1].after.curve.points.map(function (q) { return q.surv; }).join() && uDiff[0].after.maxBlast === uDiff[1].after.maxBlast && E.graphSig(uDiff[1].graph, swapHub, true) !== E.graphSig(uDiff[0].graph, null, true), '这一对的规模变化、W(k) 每一档、最大连坐半径碰巧全都一样——旧的「比数字」核验分不出来；现在因术后图改名后逐节点比对不一致而拒绝合并');
// 数字全同但结构不对称：两条互不相干的平行链
var par = runS(S.parseDSL('根一\n根二\n岗一 <- 根一\n岗二 <- 根二\n交付一 <- 岗一 [target]\n交付二 <- 岗二 [target]').graph, 'workflow'), parB = {};
par.sg.all.forEach(function (p) { if (p.kind === 'backup') parB[p.node] = p; });
ok(parB['岗一'] && parB['岗二'] && parB['岗一'].after.curve.points.map(function (q) { return q.surv; }).join() === parB['岗二'].after.curve.points.map(function (q) { return q.surv; }).join() && parB['岗一'].after.maxBlast === parB['岗二'].after.maxBlast && E.sameEffect(parB['岗一'], parB['岗二']) === false && par.sg.all.every(function (p) { return p.siblings.length === 0; }), '平行链上的「岗一 / 岗二」：两条旁路的 W(k) / 最大半径 / 规模一模一样，但上下游不同、术后图对调名字后不是同一张图 → sameEffect = false，不称兄弟');
ok(E.sameEffect(parB['岗一'], parB['岗一']) === false && E.sameEffect(parB['岗一'], par.sg.all.filter(function (p) { return p.kind !== 'backup'; })[0] || { kind: 'cycle', node: 'x', after: parB['岗一'].after }) === false, 'sameEffect 的边界：同一候选自身、不同类手术一律不合并');
// 近似档位不再是漏洞：大图上 W(2) 起只是启发式上界，等效性由结构证明给出，而不是「两边都精确才比」
var padIds = Array.apply(null, { length: 360 }).map(function (_, i) { return '填充' + i; });
var bigTw = runS(S.parseDSL(['# domain: workflow', '素材', '校对甲 <- 素材', '校对乙 <- 素材', '成稿 <- 校对甲, 校对乙 [target]', '杂项 [risk:high]', '副产出 <- 杂项 [target]', '归档 <- ' + padIds.join(', ')].join('\n')).graph), btB = {};
bigTw.sg.all.forEach(function (p) { if (p.kind === 'backup') btB[p.node] = p; });
var btRep = btB['校对甲'] || btB['校对乙'];
ok(bigTw.ev.curve.anyApprox && btRep && btRep.after.curve.anyApprox && btRep.siblings.length === 1 && !(btB['校对甲'] && btB['校对乙']), '大图（W(2) 起为近似上界）上的真兄弟「校对甲 / 校对乙」：靠术后图同构证明合并，不依赖哪一档恰好是精确值');
ok(btRep && btB['杂项'] && E.sameEffect(btRep, btB['杂项']) === false && btB['杂项'].siblings.length === 0, '同一张大图上结构不同的「杂项」：近似档位无法比较也不会被放行——结构对不上就不是兄弟');
var gs1 = E.graphSig(E.normalize({ nodes: [{ id: 'a' }, { id: 'b', deps: ['a'], risk: 'high' }] })), gs2 = E.graphSig(E.normalize({ nodes: [{ id: 'b', deps: ['a'], risk: 'high' }, { id: 'a' }] })), gs3 = E.graphSig(E.normalize({ nodes: [{ id: 'a' }, { id: 'b', deps: ['a'] }] })), gs4 = E.graphSig(E.normalize({ nodes: [{ id: 'a' }, { id: 'b', deps: ['a'], risk: 'high', gate: 'or' }] }));
ok(gs1 === gs2 && gs1 !== gs3 && gs1 !== gs4, 'graphSig：与节点顺序无关；风险等级、门类型任何一处不同都会改变签名');
ok(/逐块核对/.test(appSrc) && !/最倒霉存活曲线、平均保住、最惨连累的数字完全相同/.test(appSrc), '界面文案与证明强度一致：兄弟卡片写的是「术后图相同 ⇒ 曲线与最惨连累必然相同，平均保住只差抽样零头」，不再声称所有数字完全相同');

// ③ 传话筒候选：先看证据再排队，淘汰后往下补，不被 4 个更重的普通汇总节点挤掉
function hubDsl(withVia, nPlain) {
  var L = ['# domain: workflow'];
  for (var i = 1; i <= nPlain; i++) { var raw = []; for (var j = 1; j <= 16; j++) raw.push('料' + i + '_' + j); L.push('汇总' + i + ' <- ' + raw.join(', '), '成品' + i + 'a <- 汇总' + i + ' [target]', '成品' + i + 'b <- 汇总' + i + ' [target]'); }
  L.push('统筹 <- 甲料, 乙料, 丙料');
  ['甲', '乙', '丙'].forEach(function (x, k) { L.push('工序' + (k + 1) + ' <- 统筹' + (withVia ? ' [via:统筹=' + x + '料]' : ''), '产出' + (k + 1) + ' <- 工序' + (k + 1) + ' [target]'); });
  return L.join('\n');
}
var h5 = runS(S.parseDSL(hubDsl(true, 4)).graph), h5u = h5.sg.all.filter(function (p) { return p.kind === 'unhub'; });
var relayIds = h5.c.g.nodes.filter(function (n, i) { return E.isRelay(h5.c, i); }).map(function (n) { return n.id; });
var wOf = function (id) { var i = h5.c.idx[id]; return h5.c.outs[i].length * 10 + h5.c.deps[i].length + h5.c.outs[i].length; };
ok(relayIds.length === 5 && ['汇总1', '汇总2', '汇总3', '汇总4'].every(function (id) { return wOf(id) > wOf('统筹'); }) && h5.ev.curve.points[1].exact && h5.ev.curve.points[1].surv === 8 && h5.c.T === 11, '反例建图：5 个中转节点，4 个普通汇总（16 进 2 出、无 via、名字也不带传话）的权重都高于真正登记了 via 的「统筹」；术前 W(1) = 8/11');
ok(h5u.length === 1 && h5u[0].node === '统筹' && h5u[0].precise === 3 && h5u[0].lossless === true && h5u[0].proof === 'monotone' && h5u[0].after.curve.points[1].exact && h5u[0].after.curve.points[1].surv === 9 && h5.sg.list.indexOf(h5u[0]) >= 0, '第 5 名的「统筹」被重算并上榜：3 个下游精确直连，W(1) 8/11 → ' + (h5u[0] ? h5u[0].after.curve.points[1].surv : '?') + '/11，带证明的无损（旧实现先截前 4 名，它永远轮不到）');
ok(h5.sg.unhubScan.relays === 5 && h5.sg.unhubScan.evaluated === 5 && h5.sg.unhubScan.skipped === 0, '重算名额：首批 4 个里 3 个普通汇总被淘汰（无证据且只改善均值）→ 往下补到第 5 个，全部 5 个都真实重算过（unhubScan = ' + JSON.stringify(h5.sg.unhubScan) + '）');
var h5n = runS(S.parseDSL(hubDsl(false, 4)).graph);
ok(!h5n.sg.all.some(function (p) { return p.kind === 'unhub'; }) && h5n.sg.unhubScan.evaluated === 5 && h5n.sg.unhubScan.skipped === 0, '对照：去掉 via 登记后 5 个都只是普通加工环节——逐个重算、逐个淘汰后才下结论「没有可取消的传话筒」（evaluated = 5，不是只看前 4 个）');
var h30 = runS(S.parseDSL(hubDsl(true, 30)).graph), h30u = h30.sg.all.filter(function (p) { return p.kind === 'unhub'; });
ok(h30.sg.unhubScan.relays === 31 && h30.sg.unhubScan.evaluated === 24 && h30.sg.unhubScan.skipped === 7 && h30u.length === 1 && h30u[0].node === '统筹', '31 个中转节点的大流程：有 via 证据的「统筹」排在最前照样上榜；重算数封顶 24，没轮到的 7 个如实记在 unhubScan.skipped（界面会说明「没算过的不下结论」）');
ok(runS(S.parseDSL(hubDsl(true, 4)).graph, 'logic').sg.unhubScan.evaluated === 0 && runS(S.parseDSL(hubDsl(true, 4)).graph, 'code').sg.unhubScan.relays === 0, 'code / logic 手术库不受影响：不扫描传话筒（unhubScan 全 0）');

console.log('v1.4 · 诊断扫描完整候选列表 + 受限搜索的诚实边界');
// ① diagnose 看 surg.all，而不是只看上榜的 Top 3
var smDsl = '# domain: workflow\n甲料\n乙料\n丙料\n统筹 <- 甲料, 乙料, 丙料\n工序1 <- 统筹 [via:统筹=甲料]\n工序2 <- 统筹 [via:统筹=乙料]\n工序3 <- 统筹 [via:统筹=丙料]\n产出1 <- 工序1 [target]\n产出2 <- 工序2 [target]\n产出3 <- 工序3 [target]';
var sm = runS(S.parseDSL(smDsl).graph), smN = runS(S.parseDSL(smDsl.replace(/ \[via:[^\]]*\]/g, '')).graph), dSm = E.diagnose(sm.ev, sm.sg), dSmN = E.diagnose(smN.ev, smN.sg);
var dgFull = E.diagnose(h5.ev, h5.sg), h5cert = h5.sg.all.filter(function (p) { return p.lossless && p.kind === 'unhub'; });
ok(h5cert.length === 1 && dgFull.dominated === true && dgFull.reasons.some(function (r) { return r.type === 'coupling' && r.lossless === true && r.n === 1 && r.nodes.join() === '统筹'; }), '基准：获证无损的「取消统筹传话」在候选列表里 → dominated = true');
var offTop = { list: h5.sg.all.filter(function (p) { return !p.lossless; }).slice(0, 3), all: h5.sg.all, falseRedundancy: h5.sg.falseRedundancy, cycleLossless: h5.sg.cycleLossless, unhubScan: h5.sg.unhubScan };
var dgOff = E.diagnoseStrict(h5.ev, offTop), cpOff = dgOff.reasons.filter(function (r) { return r.type === 'coupling'; })[0];
ok(offTop.list.length >= 1 && offTop.list.indexOf(h5cert[0]) < 0 && offTop.list.every(function (p) { return !p.lossless; }) && dgOff.dominated === true && cpOff && cpOff.n === 1 && cpOff.offList === 1, '获证无损方案被挤出 Top 3（surg.list 里全是有代价的手术）时，diagnose 仍从 surg.all 里找到它：dominated = true，offList = 1（旧实现只扫 list，会误判成「各有利弊」）');
ok(E.diagnoseStrict(h5.ev, { list: offTop.list, all: offTop.list, falseRedundancy: [], cycleLossless: false, unhubScan: h5.sg.unhubScan }).dominated === false, '对照：完整列表里确实没有获证无损方案时，dominated = false');
// 真实排名下也成立：造一张获证无损方案自然排在第 4 名以后的图不稳定，这里直接核对「all 中每一条获证无损的拆仓 / 传话筒都被计入」
[h5, hSame, hDiff, mxd, bigTw, h30].forEach(function (x, xi) {
  var n = x.sg.all.filter(function (p) { return p.lossless && ['split', 'lazy_split', 'unbarrel', 'unhub'].indexOf(p.kind) >= 0; }).length, d = E.diagnose(x.ev, x.sg), cr = d.reasons.filter(function (r) { return r.type === 'coupling'; })[0];
  ok((cr ? cr.n : 0) === n && d.dominated === (n > 0 || (x.ev.metrics.sccCount > 0 && !!x.sg.cycleLossless)), '样本图 ' + (xi + 1) + '：coupling 计数 = surg.all 中获证无损方案数（' + n + '），dominated = ' + d.dominated);
});
// ② 搜索受限时如实标记，不宣称已证帕累托最优
ok(!sm.ev.curve.anyApprox && dSm.dominated === true && dSm.searchBounded === false && dSm.partial === false && dSm.bounded === false && dSm.bounds.unhubSkipped === 0, '10 节点小图、全部候选重算完、W(k) 全程精确 → searchBounded / partial 均为 false');
ok(!smN.sg.all.some(function (q) { return q.lossless; }) && dSmN.dominated === false && dSmN.bounded === false && dSmN.provenPareto === true, '搜索完整且无获证方案（去掉 via 的对照图）→ provenPareto = true，可以说「各有利弊」');
var d30 = E.diagnose(h30.ev, h30.sg);
ok(d30.searchBounded === true && d30.bounded === true && d30.bounds.unhubSkipped === 7 && d30.bounds.unhubRelays === 31 && d30.provenPareto === false, '31 个中转节点的大流程：7 个没轮到重算 → searchBounded = true，provenPareto = false（bounds = ' + JSON.stringify(d30.bounds) + '）');
var h30n = runS(S.parseDSL(hubDsl(false, 30)).graph), d30n = E.diagnose(h30n.ev, h30n.sg);
ok(h30n.sg.unhubScan.skipped > 0 && d30n.dominated === false && d30n.searchBounded === true && d30n.provenPareto === false, '同一张大流程去掉 via：没发现获证方案，但有 ' + h30n.sg.unhubScan.skipped + ' 个中转环节没算过 → dominated = false 且 searchBounded = true，不得宣称已证最优');
var dBig = E.diagnose(bigTw.ev, bigTw.sg);
ok(bigTw.ev.curve.anyApprox && dBig.partial === true && dBig.bounds.baseApprox === true && dBig.searchBounded === false && dBig.bounded === true && dBig.provenPareto === false, 'W(k) 精确枚举预算耗尽的大图（W(2) 起为近似）：partial = true（与 searchBounded 分开记），provenPareto = false');
var fakeApprox = { list: [], all: [{ kind: 'backup', lossless: false, after: { curve: { anyApprox: true } } }], falseRedundancy: [], cycleLossless: false, unhubScan: { relays: 0, evaluated: 0, skipped: 0 } };
ok(E.diagnoseStrict(smN.ev, fakeApprox).partial === true && E.diagnoseStrict(smN.ev, { list: [], falseRedundancy: [], cycleLossless: false }).bounded === false, '术前曲线精确、但某条候选的术后曲线含近似档位 → 同样记 partial；旧式入参（无 all / unhubScan）不报错、不误标');
ok(/在本次实际评估的候选手术范围内未发现客观无损改进（受限搜索边界）/.test(appSrc) && /d\.bounded/.test(appSrc) && !/Pareto-Efficient Frontier/.test(appSrc), '界面文案：搜索受限且未发现获证方案时写「在本次实际评估的候选手术范围内未发现客观无损改进（受限搜索边界）」，界面不再出现 Pareto-Efficient Frontier 结论');

console.log('v1.4 · 审查修复：未决认证 / 完整候选名单 / 成本维度');
// ① 未决认证：没证明某候选无损 ≠ 证明了不存在无损改进
var rvDsl = ['# domain: workflow', '老板 [risk:high]', '资料A', '资料B', '写手', '分析师', '老板传话 <- 老板, 资料A, 资料B', '甲稿 <- 写手, 老板传话 [via:老板传话=资料A]', '乙报表 <- 分析师, 老板传话 [via:老板传话=资料B]', '交付甲 <- 甲稿', '新流程 <- 分析师', '旧流程 <- 分析师', '新流程 ~> 旧流程', '交付乙 <- 乙报表, 新流程'].join('\n');
var rvC = E.compile(S.parseDSL(rvDsl).graph), rvEv = E.evaluate(rvC), rvFull = E.surgeries(rvC, rvEv, 'linear', 1), rvDF = E.diagnose(rvEv, rvFull);
var rvEv2 = E.evaluate(rvC), rvLow = E.surgeries(rvC, rvEv2, 'linear', 1, { eyBudget: 8 }), rvDL = E.diagnose(rvEv2, rvLow), rvU = rvLow.evaluated.filter(function (p) { return p.kind === 'unhub'; })[0];
ok(rvEv.metrics.sccCount === 0 && rvC.dormantList.length > 0 && rvDF.dominated === true && rvDF.unresolved === 0 && rvFull.evaluated.filter(function (p) { return p.kind === 'unhub'; })[0].certStatus === 'certified', '对照（无返工环、含 ~> 覆盖的流程，默认枚举预算）：取消传话筒拿到 exact 证明 → dominated = true，无未决认证');
ok(rvU && rvU.curveProven && rvU.strict && rvU.eyExact === null && rvU.lossless === false && rvU.certStatus === 'open' && rvU.certGap === 'expected', '同一张图把 E[Y] 枚举预算压到 8：曲线逐档精确改善，但 expectedExact() 返回 null → 该候选记为未决（certStatus = open，certGap = expected），既不是获证也不是证伪');
ok(!rvLow.evaluated.some(function (p) { return p.lossless; }) && !rvEv2.curve.anyApprox && rvLow.unhubScan.skipped === 0 && rvDL.dominated === false && rvDL.searchBounded === false && rvDL.partial === false && rvDL.unresolved === 1 && rvDL.bounds.unresolvedGaps.expected === 1 && rvDL.bounded === true && rvDL.provenPareto === false, '→ 没有任何获证方案、没有跳过的中转、曲线全程精确（旧判据三项全过，会给出 provenPareto = true）；现在因 1 条未决认证 → bounded = true，provenPareto = false（bounds = ' + JSON.stringify(rvDL.bounds.unresolvedGaps) + '）');
ok([rvFull, rvLow, cdx.sg, xl.sg, sym.sg, h5.sg, bsx.sg].every(function (g) { return g.evaluated.every(function (p) { return (p.certStatus === 'certified') === !!p.lossless && ['certified', 'refuted', 'open', 'inadmissible'].indexOf(p.certStatus) >= 0 && (p.certStatus !== 'refuted' || ['cost', 'curve', 'expected', 'nogain'].indexOf(p.certGap) >= 0) && (p.certStatus !== 'inadmissible' || (p.certGap === 'evidence' && p.admissible === false && ['certified', 'refuted', 'open'].indexOf(p.mathStatus) >= 0)); }); }), '每一条已重算候选都有结案状态：certified ⇔ lossless；refuted 必带数学理由（cost / curve / expected / nogain）；inadmissible（语义不适用）单列且带纯数字结论 mathStatus；其余为 open');
var bsD = E.diagnose(bsx.ev, bsx.sg), bsS = bsx.sg.evaluated.filter(function (p) { return p.kind === 'split'; })[0];
ok(bsS.certStatus === 'refuted' && bsS.certGap === 'cost' && bsD.provenPareto === false && bsD.partial === true, '大图分组拆仓：可靠性拿不出证明，但它要新增节点（精确计数）→ 已证伪为「非严格支配」，不占未决名额；该图因曲线近似仍不得宣称帕累托');
var fakeOpen = { list: [], all: [{ kind: 'unhub', node: 'x', lossless: false, dNodes: -1, dEdges: 0, after: { curve: { anyApprox: false } } }], falseRedundancy: [], cycleLossless: false, unhubScan: { relays: 1, evaluated: 1, skipped: 0 } };
ok(E.diagnoseStrict(smN.ev, fakeOpen).provenPareto === false && E.diagnoseStrict(smN.ev, fakeOpen).unresolved === 1 && E.diagnoseStrict(smN.ev, { list: [], all: [{ kind: 'backup', node: 'y', lossless: false, dNodes: 2, dEdges: 2, after: { curve: { anyApprox: false } } }], falseRedundancy: [], cycleLossless: false }).provenPareto === true, '旧式入参（候选没有 certStatus）：成本不增又没获证的一律按未决处理（provenPareto = false）；确定要多花结构的不算未决');
ok(/d\.unresolved/.test(appSrc) && /认证悬而未决/.test(appSrc) && !/Pareto-Efficient Frontier/.test(appSrc), '界面：有未决认证时走「暂未发现白捡的优化」分支并写明原因，不展示 Pareto-Efficient Frontier');
// ② 诊断扫描完整的已评估候选；展示分组（代表 / variants / 换代表）不改变数学结论
var flatOf = function (g) { var o = []; g.all.forEach(function (p) { o.push(p); (p.variants || []).forEach(function (v) { o.push(v); }); }); return o; };
ok([cdx.sg, xl.sg, sym.sg, h5.sg, rvFull, mxd.sg].every(function (g) { return flatOf(g).every(function (p) { return g.evaluated.indexOf(p) >= 0; }) && g.list.every(function (p) { return g.evaluated.indexOf(p) >= 0; }) && g.evaluated.length >= g.all.length; }) && xl.sg.evaluated.length > xl.sg.all.length, 'surg.evaluated 是全部已重算候选的平铺名单：all 的每个代表、每条 variant、list 的每一条都在其中（内置代码标本 evaluated ' + xl.sg.evaluated.length + ' 条 > all ' + xl.sg.all.length + ' 条）');
var hidRep = { kind: 'split', node: '代表', lossless: false, reliabilityLossless: false, dNodes: 0, dEdges: 0, certStatus: 'refuted', certGap: 'curve', after: { curve: { anyApprox: false } }, variants: [] }, hidVar = { kind: 'split', node: '同家另一台', lossless: true, reliabilityLossless: true, dNodes: 0, dEdges: -1, certStatus: 'certified', after: { curve: { anyApprox: false } }, variants: [], variantOf: '代表' };
hidRep.variants.push(hidVar);
var hidNew = E.diagnoseStrict(smN.ev, { list: [hidRep], all: [hidRep], evaluated: [hidRep, hidVar], falseRedundancy: [], cycleLossless: false, unhubScan: { relays: 0, evaluated: 0, skipped: 0 } }), hidOld = E.diagnoseStrict(smN.ev, { list: [hidRep], all: [hidRep], falseRedundancy: [], cycleLossless: false });
var hidCp = hidNew.reasons.filter(function (r) { return r.type === 'coupling'; })[0];
ok(hidNew.dominated === true && hidCp && hidCp.n === 1 && hidCp.nodes[0] === '同家另一台' && hidCp.offList === 1 && hidOld.dominated === true, '同一家里代表没获证、另一条 variant 获证：diagnose 从 evaluated 里找到它（dominated = true，offList = 1）；旧式入参没有 evaluated 时把 variants 摊平，同样不漏报（旧实现只扫顶层代表，会判成「各有利弊」）');
(function () {
  var g = E.surgeries(xl.c, E.evaluate(xl.c), 'linear', 1, { domain: 'logic', strict: true }), ev0 = E.evaluate(xl.c), i = -1;
  g.list.forEach(function (p, k) { if (i < 0 && p.variants && p.variants.length) i = k; });
  var before = JSON.stringify(E.diagnose(ev0, g)), p = g.list[i], v = p && p.variants[0];
  if (v) E.swapVariant(g, i, 0); // 界面「改看这一台」调用的就是这个引擎函数
  var after = JSON.stringify(E.diagnose(ev0, g)), dz = JSON.parse(after), dl = JSON.parse(JSON.stringify(E.diagnose(ev0, { list: g.list, all: g.all, falseRedundancy: g.falseRedundancy, cycleLossless: g.cycleLossless, unhubScan: g.unhubScan, strict: true })));
  ok(!!v && before === after && dl.dominated === dz.dominated && dl.unresolved === dz.unresolved && dl.bounds.candidates === dz.bounds.candidates, '把手术单上的代表换成同家的 variant（界面「改看这一台」）前后，diagnose 的结果逐字节相同；摊平 all + variants 得到的候选数与 evaluated 一致（' + dz.bounds.candidates + '）');
  var sw = appSrc.slice(appSrc.indexOf('function swapVariant'), appSrc.indexOf('function renderSurgery'));
  ok(sw.length > 100 && !/E\.diagnose/.test(sw) && !/S\.diag\s*=/.test(sw), 'app.js swapVariant() 不再重新诊断：换展示方案不触碰 S.diag');
})();
// ③ 成本维度：lossless = 可靠性证明 + 成本不增证明；新增节点的手术只发 reliabilityLossless
var cdSp = cdx.sg.evaluated.filter(function (p) { return p.kind === 'split'; })[0], cdD = E.diagnose(cdx.ev, cdx.sg), cdCost = cdD.reasons.filter(function (r) { return r.type === 'costed'; })[0];
ok(cdSp && cdSp.reliabilityLossless === true && cdSp.proof === 'exact' && cdSp.dNodes > 0 && cdSp.costNoWorse === false && cdSp.lossless === false && cdSp.certStatus === 'refuted' && cdSp.certGap === 'cost', '「代码 / 电路」标本的分组拆仓（+' + (cdSp ? cdSp.dNodes : '?') + ' 节点）：W(k) / E[Y] 获证不降 → reliabilityLossless = true；但结构成本上升 → lossless = false（certGap = cost），不再冒充「什么都不用牺牲」');
ok(cdCost && cdCost.n >= 1 && cdCost.lossless === false && cdCost.nodes.indexOf(cdSp.node) >= 0 && !cdD.reasons.some(function (r) { return r.type === 'coupling'; }) && cdD.dominated === true && cdD.reasons.filter(function (r) { return r.type === 'cycle'; })[0].lossless === true, '→ diagnose 把它单列为 costed（花成本换稳），不计入 coupling；该标本的 dominated 只来自获证无损的解环');
var spOnly = runS(S.parseDSL(['# domain: logic', 'a1 [group:甲组]', 'a2 [group:甲组]', 'b1 [group:乙组]', 'b2 [group:乙组]', '总入口 <- a1, a2, b1, b2', '产出甲 <- 总入口 [group:甲组] [target]', '产出乙 <- 总入口 [group:乙组] [target]'].join('\n')).graph), spD = E.diagnose(spOnly.ev, spOnly.sg), spS = spOnly.sg.evaluated.filter(function (p) { return p.kind === 'split'; })[0];
ok(spS && spS.reliabilityLossless && !spS.lossless && spS.dNodes > 0 && spD.dominated === false && spD.reasons.some(function (r) { return r.type === 'costed' && r.n >= 1; }) && spD.unresolved === 0 && spD.provenPareto === true, '只有「拆仓」可做的小图：可靠性获证但要 +' + (spS ? spS.dNodes : '?') + ' 节点 → dominated = false（v1.4 初版在这里判「白捡」）；全部候选结案 → 如实归为取舍');
var allLossless = []; [cdx.sg, xl.sg, sym.sg, h5.sg, rvFull, mxd.sg, wx.sg, bbx.sg, spOnly.sg].forEach(function (g) { g.evaluated.forEach(function (p) { if (p.lossless) allLossless.push(p); }); });
ok(allLossless.length >= 6 && allLossless.every(function (p) { return p.reliabilityLossless && p.costNoWorse && p.dNodes <= 0 && p.dEdges <= 0 && p.after.c.N <= p.after.c.N - p.dNodes && !!p.proof; }) && allLossless.every(function (p) { return p.kind !== 'split' && p.kind !== 'lazy_split' && p.kind !== 'backup' && p.kind !== 'redundancy'; }), allLossless.length + ' 个 lossless 标签逐个核对：都带可靠性证明，且节点数、依赖数都不多于术前；新增节点的手术类别（拆仓 / 按需加载 / 备用路）一个都没混进来');
ok(!/什么都不用牺牲/.test(appSrc) && !/reuse axis/.test(appSrc) && !/reuse ↔ resilience Pareto frontier/.test(appSrc) && /可靠性不退步 · 需新增/.test(appSrc) && /p\.reliabilityLossless/.test(appSrc) && /costedNote/.test(appSrc), '界面文案：不再宣称「什么都不用牺牲」/「no loss on the reuse axis」；「白捡」明确限定为 W(k)、E[Y]、节点 / 依赖数三项；可靠性获证但有成本的手术标「可靠性不退步 · 需新增 N 个节点」');
console.log('v1.4 · 审查修复：v1.3 兼容契约（code / logic 默认行为与 v1.3 逐字相同，严格口径为显式 opt-in）');
// —— v1.3 契约指纹：把 code / logic 默认契约下的全部 v1.3 字段（手术单每一条的类别 / 作用点 / 切口 / siblings / lossless / certified / monotone /
//    meanOnly / rootFix / 各项增量 / 术后曲线逐档 / 术后图逐节点，以及 falseRedundancy、missing、poolSize、cycleLossless、baseTightened、
//    收紧后的术前曲线、diagnose() 的 dominated / reasons / 各指标）规范化后取 FNV-1a 摘要。
//    下面的期望值是用 v1.3 的 engine.js（git 提交 780def4，即 main 上的 v1.3）跑同一段代码生成的，不是用当前引擎回填的。
function v13Fingerprint(E, S, P) {
  function h32(s, h) { h = h == null ? 2166136261 : h; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function r9(x) { return typeof x === 'number' ? Math.round(x * 1e9) / 1e9 : x; }
  function curve(cv) { return cv.points.map(function (p) { return [p.k, p.surv, p.exact ? 1 : 0, p.set.join(',')]; }); }
  function cand(p) { return [p.kind, p.node || '', p.or || '', JSON.stringify(p.cuts || ''), (p.siblings || []).join(','), !!p.lossless, !!p.certified, !!p.monotone, !!p.meanOnly, !!p.rootFix, r9(p.gain), r9(p.dExpected), r9(p.benefit), p.dNodes, p.dEdges, p.dCycles, r9(p.dBlast), p.cmp, p.targetsBefore, p.targetsAfter, curve(p.after.curve), r9(p.after.expected), r9(p.after.maxBlast), r9(p.after.margin.v), (p.created || []).join(','), p.graph.nodes.map(function (n) { return n.id + '<' + n.deps.join(',') + '|' + n.gate + (n.target ? 'T' : ''); }).join(';')]; }
  function fp(graph, domain, corr, mode) {
    var c = E.compile(E.normalize(graph)), ev = E.evaluate(c, { correlated: corr }), sg = E.surgeries(c, ev, mode, 1, { correlated: corr, domain: domain }), d = E.diagnose(ev, sg);
    return JSON.stringify([sg.domain, sg.list.map(cand), sg.falseRedundancy, sg.missing, sg.poolSize, sg.cycleLossless, sg.baseTightened, curve(ev.curve), r9(ev.expected), r9(ev.margin.v),
      d.dominated, d.reasons.map(function (r) { return r.type === 'cycle' ? ['cycle', r.n, r.lossless] : r.type === 'redundancy' ? ['redundancy', r.n, r.items] : [r.type, r.n]; }), r9(d.w1), r9(d.reuse), r9(d.compression), d.depth, r9(d.maxBlast)]);
  }
  function rng(seed) { var s = seed >>> 0; return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
  function randGraph(seed, n) {
    var R = rng(seed), nodes = [], G = ['甲', '乙', '丙'], i;
    for (i = 0; i < n; i++) {
      var nd = { id: 'n' + i, deps: [] }, k = i ? Math.floor(R() * 4) : 0;
      for (var j = 0; j < k; j++) { var d = 'n' + Math.floor(R() * (R() < 0.12 ? n : i)); if (d !== nd.id && nd.deps.indexOf(d) < 0) nd.deps.push(d); }
      if (nd.deps.length >= 2 && R() < 0.3) nd.gate = 'or';
      if (R() < 0.5) nd.group = G[Math.floor(R() * 3)];
      if (R() < 0.2) nd.risk = R() < 0.5 ? 'high' : 'low';
      if (R() < 0.15) nd.target = true;
      if (i > 2 && R() < 0.04) nd.overrides = ['n' + Math.floor(R() * i)];
      nodes.push(nd);
    }
    return { name: 'r' + seed, nodes: nodes };
  }
  var groups = { presets: [], rand: [], big: [] }, s, i;
  P.forEach(function (p) { p.views.forEach(function (v, vi) { var g = S.parseDSL(v.dsl).graph; if (g.domain !== 'workflow') groups.presets.push([p.id + '#' + vi, g, 1]); }); });
  for (s = 1; s <= 50; s++) groups.rand.push(['rand' + s, randGraph(s, 6 + s % 13), 1]);
  for (s = 1; s <= 2; s++) groups.big.push(['big' + s, randGraph(1000 + s, 70 + 15 * s), 0]);
  var bb = [], subs = [];
  for (i = 0; i < 6; i++) { bb.push({ id: 'lib/s' + i, group: 'g' + (i % 2) }); subs.push('lib/s' + i); }
  bb.push({ id: 'lib/index', deps: subs });
  for (i = 0; i < 6; i++) { var via = {}; via['lib/index'] = ['lib/s' + i]; bb.push({ id: 'app/p' + i, deps: ['lib/index'], via: via, target: true, group: 'g' + (i % 2) }); }
  for (i = 0; i < 300; i++) bb.push({ id: 'pad' + i, deps: i ? ['pad' + (i - 1)] : [], target: i % 50 === 49 });
  groups.big.push(['bigbarrel', { name: 'bb', nodes: bb }, 0]);
  var out = { n: 0, approx: 0, lossless: 0, dominated: 0 };
  Object.keys(groups).forEach(function (gk) {
    var h = 2166136261;
    groups[gk].forEach(function (cs) {
      ['code', 'logic'].forEach(function (dm) { [false, true].forEach(function (corr) { ['linear', 'floor', 'worst'].forEach(function (mode) {
        if (!cs[2] && (mode !== 'linear' || corr)) return;
        var g = JSON.parse(JSON.stringify(cs[1])); delete g.domain;
        var f = fp(g, dm, corr, mode);
        h = h32(cs[0] + '|' + dm + '|' + corr + '|' + mode + '|' + f, h); out.n++;
        if (f.indexOf(',0,"') >= 0) out.approx++;
        var j = JSON.parse(f); if (j[1].some(function (c) { return c[5]; })) out.lossless++; if (j[10]) out.dominated++;
      }); }); });
    });
    out[gk] = h.toString(16);
  });
  return out;
}
var fp13 = v13Fingerprint(E, S, P);
ok(fp13.n === 678 && fp13.presets === '20f48226' && fp13.rand === 'aed18097' && fp13.big === '84c3de4c' && fp13.approx === 6 && fp13.lossless === 147 && fp13.dominated === 366, 'v1.3 契约指纹：' + fp13.n + ' 组（5 个旧案例全部视图 + 50 张随机图 × code / logic × 独立 / 同组冲击 × 三种偏好，另加 3 张含启发式档位的大图）的手术单与诊断，与 v1.3 引擎的输出摘要逐字节一致（presets ' + fp13.presets + ' / rand ' + fp13.rand + ' / big ' + fp13.big + '；其中 ' + fp13.lossless + ' 组含 lossless 手术、' + fp13.dominated + ' 组 dominated = true、' + fp13.approx + ' 组含近似档位）');
// 两种契约下，同一批候选的「旧字段」与「严格字段」各归各位
function kRng(seed) { var s = seed >>> 0; return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function kGraph(seed, wf) {
  var R = kRng(seed), n = 7 + seed % 9, nodes = [], G = ['甲', '乙'], i;
  for (i = 0; i < n; i++) {
    var nd = { id: 'n' + i, deps: [] }, k = i ? 1 + Math.floor(R() * 3) : 0;
    for (var j = 0; j < k; j++) { var d = 'n' + Math.floor(R() * (R() < 0.1 ? n : i)); if (d !== nd.id && nd.deps.indexOf(d) < 0) nd.deps.push(d); }
    if (nd.deps.length >= 2 && R() < 0.25) nd.gate = 'or';
    if (R() < 0.5) nd.group = G[Math.floor(R() * 2)];
    if (R() < 0.2) nd.risk = 'high';
    if (i >= n - 3 || R() < 0.1) nd.target = true;
    nodes.push(nd);
  }
  if (wf) nodes.forEach(function (nd) { nd.deps.forEach(function (d) { var h = nodes[+d.slice(1)]; if (h.deps.length >= 2 && !h.gate && R() < 0.6) { nd.via = nd.via || {}; nd.via[d] = [h.deps[Math.floor(R() * h.deps.length)]]; } }); });
  return { name: 'k' + seed, domain: wf ? 'workflow' : undefined, nodes: nodes };
}
var kKey = function (p) { return p.kind + '|' + (p.node || p.or || JSON.stringify(p.cuts)); }, kStat = { n: 0, bad: 0, differ: 0 };
for (var ks = 1; ks <= 60; ks++) ['code', 'logic'].forEach(function (dm) {
  var g = kGraph(ks, false), c0 = E.compile(E.normalize(g)), ev0 = E.evaluate(c0), a = E.surgeries(c0, ev0, 'linear', 1, { domain: dm }), c1 = E.compile(E.normalize(g)), b = E.surgeries(c1, E.evaluate(c1), 'linear', 1, { domain: dm, strict: true }), bm = {};
  b.evaluated.forEach(function (p) { bm[kKey(p)] = p; });
  if (a.strict !== false || a.contract !== 'v1.3' || b.strict !== true || b.contract !== 'strict') kStat.bad++;
  a.evaluated.forEach(function (p) {
    kStat.n++;
    var v13Mono = p.kind === 'cycle' && p.cuts.every(function (e) { return !c0.isOr[c0.idx[e.to]]; }) && !c0.dormantList.length && !p.after.c.dormantList.length && p.targetsAfter === p.targetsBefore;
    var v13Cert = v13Mono || (!ev0.curve.anyApprox && !p.after.curve.anyApprox && p.dExpected >= -1e-9);
    var v13Loss = p.kind === 'cycle' ? (p.cmp.noWorse && p.cycNodesAfter < p.cycNodesBefore && v13Cert) : (p.kind === 'split' || p.kind === 'lazy_split' || p.kind === 'unbarrel') ? (p.cmp.noWorse && p.cmp.better) : false;
    if (p.contract !== 'v1.3' || p.lossless !== v13Loss || p.certified !== v13Cert || p.legacyCertified !== v13Cert || p.legacyLossless !== v13Loss || p.monotone !== v13Mono) kStat.bad++;
    var q = bm[kKey(p)];
    if (q) { if (q.contract !== 'strict' || q.lossless !== q.strictLossless || q.certified !== q.proven || q.strictLossless !== p.strictLossless || q.proof !== p.proof || q.certStatus !== p.certStatus || q.legacyLossless !== p.legacyLossless) kStat.bad++; if (q.lossless !== p.lossless || q.certified !== p.certified) kStat.differ++; }
  });
});
ok(kStat.bad === 0 && kStat.n > 300 && kStat.differ > 0, '60 张随机图 × code / logic，共 ' + kStat.n + ' 台候选：默认契约下 lossless / certified / monotone 等于在测试里按 v1.3 公式独立复算的值（monotone 只认纯单调剪边）；opts.strict 下等于 strictLossless / proven；两种契约给同一台候选的严格字段（strictLossless / proof / certStatus）完全相同，只是「旧字段」取谁不同（其中 ' + kStat.differ + ' 台两种契约的 lossless / certified 取值不一样——正是需要制作人知情的差异，所以严格口径不做成默认）');
// 三处有据可查的差异，默认仍是 v1.3 行为
var kMx = run(S.parseDSL(byId.mixed.views[0].dsl).graph, 'logic'), kMxD = E.diagnose(kMx.ev, kMx.sg), kMxS = runS(S.parseDSL(byId.mixed.views[0].dsl).graph, 'logic'), kMxSD = E.diagnose(kMxS.ev, kMxS.sg), kRed = kMxD.reasons.filter(function (r) { return r.type === 'redundancy'; })[0];
ok(kMxD.contract === 'v1.3' && kMxD.dominated === true && kRed && kRed.n === 2 && !('lossless' in kRed) && kMxD.reasons.every(function (r) { return r.type === 'cycle' || r.type === 'redundancy' || r.type === 'coupling'; }) && Object.keys(kMxD).sort().join() === 'compression,contract,depth,dominated,maxBlast,reasons,reuse,strictView,w1', '差异 ①（假双保险）· 默认契约：diagnose() 与 v1.3 相同——检出假双保险即 dominated = true，reasons 只有 v1.3 的三种类型，返回值只在 v1.3 的字段之外追加 contract / strictView');
ok(kMxSD.contract === 'strict' && JSON.stringify(kMxD.strictView.reasons.map(function (r) { return [r.type, r.n, r.lossless]; })) === JSON.stringify(kMxSD.reasons.map(function (r) { return [r.type, r.n, r.lossless]; })) && kMxD.strictView.dominated === kMxSD.dominated && kMxSD.reasons.filter(function (r) { return r.type === 'redundancy'; })[0].lossless === false, '差异 ①· 严格口径（opts.strict）：假双保险只作提示（lossless: false）；默认契约返回的 strictView 与真正打开 opts.strict 得到的诊断结论一致——界面据此并列披露两种口径');
var kSpDsl = ['# domain: logic', 'a1 [group:甲组]', 'a2 [group:甲组]', 'b1 [group:乙组]', 'b2 [group:乙组]', '总入口 <- a1, a2, b1, b2', '产出甲 <- 总入口 [group:甲组] [target]', '产出乙 <- 总入口 [group:乙组] [target]'].join('\n');
var kSp = run(S.parseDSL(kSpDsl).graph), kSpP = kSp.sg.list.filter(function (p) { return p.kind === 'split'; })[0], kSpD = E.diagnose(kSp.ev, kSp.sg), kSpS = runS(S.parseDSL(kSpDsl).graph), kSpSP = kSpS.sg.evaluated.filter(function (p) { return p.kind === 'split'; })[0], kSpSD = E.diagnose(kSpS.ev, kSpS.sg);
ok(kSpP && kSpP.lossless === true && kSpP.contract === 'v1.3' && kSpP.cmp.noWorse && kSpP.cmp.better && kSpP.dNodes > 0 && kSpP.strictLossless === false && kSpP.reliabilityLossless === true && kSpD.dominated === true && kSpD.reasons.some(function (r) { return r.type === 'coupling' && r.n === 1; }), '差异 ②（拆仓要多花节点）· 默认契约：分组拆仓按 v1.3 规则 noWorse && better 拿到 lossless = true、diagnose 计入 coupling；同一对象上 strictLossless = false、reliabilityLossless = true（+' + (kSpP ? kSpP.dNodes : '?') + ' 块）如实并列');
ok(kSpSP && kSpSP.lossless === false && kSpSP.reliabilityLossless === true && kSpSD.dominated === false && kSpSD.reasons.some(function (r) { return r.type === 'costed'; }) && kSpD.strictView.dominated === false, '差异 ②· 严格口径：同一台拆仓 lossless = false，诊断单列为 costed（花成本换稳），不算被支配');
var kOld = E.diagnose({ metrics: kMx.ev.metrics, curve: kMx.ev.curve, maxBlast: kMx.ev.maxBlast }, { falseRedundancy: kMx.sg.falseRedundancy, list: [], cycleLossless: false });
ok(kOld.dominated === true && kOld.contract === 'v1.3' && E.diagnose(kMx.ev, { falseRedundancy: [], list: [{ kind: 'unbarrel', lossless: true }], cycleLossless: false }).dominated === true && E.diagnose(kMx.ev, { falseRedundancy: [], list: [], all: [{ kind: 'unbarrel', lossless: true, node: 'x' }], cycleLossless: false }).dominated === false, 'v1.3 形状的旧式入参（只有 list / falseRedundancy / cycleLossless）：按 v1.3 规则诊断——只看 list，不因为 all 里另有候选而改判');
var kWf = S.parseDSL(byId.workflow.views[0].dsl).graph, kWc = E.compile(kWf), kWs = E.surgeries(kWc, E.evaluate(kWc), 'linear', 1, { strict: false });
ok(kWs.strict === true && kWs.contract === 'strict' && E.diagnose(E.evaluate(kWc), kWs).contract === 'strict' && ['yes', 1, 'true', {}].every(function (v) { var cc = E.compile(S.parseDSL(kSpDsl).graph); return E.surgeries(cc, E.evaluate(cc), 'linear', 1, { strict: v }).strict === false; }), 'workflow 没有历史契约，恒为严格口径（传 strict: false 也不放宽）；code / logic 只有 opts.strict === true 才切严格，其它取值一律按默认的 v1.3 契约');
ok(/strict: S\.domain === 'workflow' \|\| !!S\.strict/.test(appSrc) && /id="strictToggle"/.test(appSrc) && /function setStrict/.test(appSrc) && /function contractNote/.test(appSrc) && /function legacyNote/.test(appSrc) && /d\.contract === 'v1\.3'/.test(appSrc), 'app.js：code / logic 默认按 v1.3 契约调用引擎，手术单里有「严格证明口径」开关（strictToggle → setStrict）；默认口径下诊断与手术卡片并列注明严格口径的结论（contractNote / legacyNote）');

console.log('v1.4 · 审查修复：传话筒重算计数只数真的重算过的');
var kOrDsl = ['# domain: workflow', '甲', '乙', '丙', '丁', '传话 <- 甲, 乙', '交付一 <- 传话, 丙 [or] [target]', '交付二 <- 传话, 丁 [or] [target]'].join('\n');
var kOr = runS(S.parseDSL(kOrDsl).graph), kOrU = kOr.sg.evaluated.filter(function (p) { return p.kind === 'unhub'; });
ok(E.isRelay(kOr.c, kOr.c.idx['传话']) && kOrU.length === 0 && kOr.sg.unhubScan.evaluated === 0 && kOr.sg.unhubScan.relays === 0 && kOr.sg.unhubScan.skipped === 0 && kOr.sg.unhubScan.inapplicable === 1, '审查反例（传话 <- 甲, 乙；两个下游都是 OR）：isRelay 认它是中转，但没有任何一条可改接的线、没有生成术后图 → unhubScan.evaluated = 0（修复前是 1），如实记为 inapplicable = 1');
var kMany = ['# domain: workflow', '源一', '源二', '备用'];
for (var km = 0; km < 30; km++) kMany.push('空转' + km + ' <- 源一, 源二', '甲交付' + km + ' <- 空转' + km + ', 备用 [or] [target]', '乙交付' + km + ' <- 空转' + km + ', 备用 [or] [target]');
kMany.push('需求X', '需求Y', '组长转述 <- 需求X, 需求Y', '开发X <- 组长转述 [via:组长转述=需求X] [target]', '开发Y <- 组长转述 [via:组长转述=需求Y] [target]');
var kMn = runS(S.parseDSL(kMany.join('\n')).graph), kMnU = kMn.sg.evaluated.filter(function (p) { return p.kind === 'unhub'; });
ok(kMn.sg.unhubScan.inapplicable === 30 && kMn.sg.unhubScan.relays === 1 && kMn.sg.unhubScan.evaluated === 1 && kMn.sg.unhubScan.skipped === 0 && kMnU.length === 1 && kMnU[0].node === '组长转述' && kMnU[0].lossless === true && E.surgeryView(kMn.sg).indexOf(kMnU[0]) >= 0, '30 个「下游全是 OR」的空转中转排在前面，也耗不掉 24 个重算名额：它们一个都不计入 evaluated，真正登记了 via 的「组长转述」照常被重算并拿到无损认证（修复前 24 个名额被空转节点占满、界面却声称重算了 24 个）');
var kScanOk = [kOr.sg, kMn.sg, h30.sg, h5.sg, wx.sg, kWs].every(function (g) { var n = g.evaluated.filter(function (p) { return p.kind === 'unhub'; }); return g.unhubScan.evaluated === n.length && n.every(function (p) { return p.after && p.after.curve && p.after.curve.points.length > 0 && p.graph && p.targetsAfter === p.targetsBefore; }) && g.unhubScan.relays === g.unhubScan.evaluated + g.unhubScan.skipped; });
ok(kScanOk && h30.sg.unhubScan.evaluated === 24 && h30.sg.unhubScan.skipped === 7, '恒等式（6 张图，含 30 个中转、名额 24 的那张）：unhubScan.evaluated === surg.evaluated 里 unhub 候选的条数，每一条都有术后图与重算曲线、目标数不漂移；relays === evaluated + skipped');

console.log('v1.4 · 审查修复：诊断 → 手术单闭环（榜外获证方案可查看、可采纳）');
var kOffDsl = ['# domain: workflow', '需求A', '需求B', '需求C', '需求D', '素材甲', '素材乙',
  '组长转述 <- 需求A, 需求B', '开发一 <- 组长转述 [via:组长转述=需求A] [target]', '开发二 <- 组长转述 [via:组长转述=需求B] [target]',
  '接口人转达 <- 需求C, 需求D', '测试一 <- 接口人转达 [via:接口人转达=需求C] [target]', '测试二 <- 接口人转达 [via:接口人转达=需求D] [target]',
  '排期 <- 评审, 素材甲', '评审 <- 排期', '上线 <- 评审, 素材乙 [target]',
  '发布机 [risk:high]', '公告 <- 发布机 [target]', '归档 <- 发布机 [target]', '通知 <- 发布机 [target]'].join('\n');
var kOff = runS(S.parseDSL(kOffDsl).graph), kOffD = E.diagnose(kOff.ev, kOff.sg), kCp = kOffD.reasons.filter(function (r) { return r.type === 'coupling'; })[0], kView = E.surgeryView(kOff.sg), kP = kOff.sg.offList[0];
ok(kOff.sg.list.length === 3 && kOff.sg.offList.length === 1 && kP.kind === 'unhub' && kP.lossless === true && kOff.sg.list.indexOf(kP) < 0 && kOff.sg.list.filter(function (p) { return p.kind === 'unhub'; }).length === 1, '真实排名下自然出现的榜外获证方案：一个返工环 + 一台高危单点 + 两个登记了 via 的传话筒 → Top 3 只装得下一台取消传话筒，另一台（' + (kP ? kP.node : '?') + '）获证无损却排第 4，进入 surg.offList');
ok(kOffD.dominated === true && kCp && kCp.n === 2 && kCp.offList === 1 && kCp.offListShown === 1 && kCp.onList === 1 && kView.length === 4 && kView[3] === kP, 'diagnose 报 2 台获证的取消传话筒、其中 1 台在榜外（offList = 1），且这 1 台确实在手术单的完整名单里（offListShown = 1，surgeryView 的第 4 台就是它）');
var kAd = E.compile(E.normalize(E.cloneGraph(kP.graph))), kAe = E.evaluate(kAd), kRe = E.surgeries(kAd, kAe, 'linear', 1);
ok(kP.after.curve.points[1].w > kOff.ev.curve.points[1].w - 1e-12 && kAd.N === kP.after.c.N && kAd.T === kOff.c.T && kAe.curve.points.every(function (pt, i) { return Math.abs(pt.w - kP.after.curve.points[i].w) < 1e-12; }) && kAd.idx['组长转述'] == null !== (kP.node !== '组长转述') && !kRe.evaluated.some(function (p) { return p.kind === 'unhub' && p.node === kP.node; }), '采纳这台榜外方案（照 app.js adopt() 的做法：克隆它的术后图重新编译体检）：节点数、目标数、W(k) 逐档都与卡片上显示的重算数字一致；采纳后再开手术单，这个传话筒不再出现');
var kClose = { graphs: 0, certified: 0, off: 0, bad: 0 };
var kCheck = function (x) {
  var d = E.diagnose(x.ev, x.sg), view = E.surgeryView(x.sg), cyc = x.sg.list.some(function (p) { return p.kind === 'cycle' && p.lossless; });
  kClose.graphs++;
  x.sg.evaluated.forEach(function (p) {
    if (!p.lossless) return;
    kClose.certified++;
    var shown = view.indexOf(p) >= 0 || (p.twinOf && view.some(function (q) { return q.node === p.twinOf || (q.twins || []).indexOf(p.node) >= 0; })) || (p.kind === 'cycle' && cyc);
    if (!shown) kClose.bad++;
  });
  kClose.off += x.sg.offList.length;
  if (x.sg.list.length > 3 || x.sg.offList.some(function (p) { return !p.lossless || !p.graph || !p.after || x.sg.list.indexOf(p) >= 0 || !p.siblings || !p.variants; })) kClose.bad++;
  d.reasons.forEach(function (r) { if (r.type === 'coupling' && r.offList !== r.offListShown) kClose.bad++; if (r.type === 'cycle' && r.lossless && !cyc) kClose.bad++; });
};
for (var kc = 1; kc <= 150; kc++) kCheck(runS(kGraph(kc, true)));
for (kc = 1; kc <= 40; kc++) { kCheck(runS(kGraph(kc, false), 'code')); kCheck(runS(kGraph(kc, false), 'logic')); kCheck(run(kGraph(kc, false), 'code')); kCheck(run(kGraph(kc, false), 'logic')); }
[kOff, h5, h30, wx, sm, kMn].forEach(kCheck);
ok(kClose.bad === 0 && kClose.certified > 50 && kClose.off > 0, '闭环不变量（' + kClose.graphs + ' 张图：150 张随机工作流 + 160 组 code / logic 两种契约 + 6 张手工图，共 ' + kClose.certified + ' 台获证候选、' + kClose.off + ' 台在榜外）：每一台 lossless 候选要么在 surgeryView 里，要么是其中某台已证明等效的兄弟，要么是榜上无损解环的备选刀口；diagnose 的 offList 恒等于 offListShown');
ok(/E\.surgeryView\(sg\)\.forEach/.test(appSrc) && /function surgAt\(i\) \{ return S\.surg \? E\.surgeryView\(S\.surg\)\[i\]/.test(appSrc) && (appSrc.match(/var p = surgAt\(i\)/g) || []).length === 2 && !/S\.surg\.list\[i\]/.test(appSrc) && /id="offListHead"/.test(appSrc) && /data-jump="offListHead"/.test(appSrc) && /function offListNote/.test(appSrc) && /offListNote\(d\)/.test(appSrc), 'app.js：手术单按 surgeryView（Top 3 + 榜外获证方案）渲染，预览 / 采纳 / 换代表都经 surgAt(i) 取同一份名单；诊断在有榜外获证方案时给出说明和直达按钮（data-jump="offListHead"）');

console.log('v1.4 · 审查阻断项回归（curveProof 逐档校验 / 候选上限如实记录 / 结论文案限定 / 传话筒 AND·OR 下游）');
// (1) 覆盖复活的非单调反例：抽掉「地基」结论倒下；再多抽一个「新法」，旧法复活，结论反而活过来——「恰好 k 个」的存活数随 k 回升。
var nmC = load('新法 ~> 旧法\n结论 <- 地基, 旧法 [or] [target]'), nmEv = E.evaluate(nmC), nmPts = nmEv.curve.points;
ok(nmC.dormantList.length === 1 && nmEv.curve.nonMonotone === true && nmEv.curve.attackable === 2 && E.simulate(nmC, ['地基']).status['结论'] !== 'ok' && E.simulate(nmC, ['地基', '新法']).status['结论'] === 'ok' && nmPts.length === 3 && nmPts[1].surv === 0 && nmPts[2].surv === 0 && nmPts.every(function (p) { return p.exact; }), '覆盖复活反例：只抽「地基」结论失效，「地基 + 新法」一起抽旧法复活、结论反而成立；W(k) 按「至多 k 个节点」取最坏，W(1) = W(2) = 0 且单调不升，曲线带 nonMonotone 标记');
var nmCopy = function (flag, ex2) { return { attackable: 2, T: 1, nonMonotone: flag, points: [{ k: 0, w: 1, surv: 1, exact: true }, { k: 1, w: 0, surv: 0, exact: true }, { k: 2, w: 0, surv: 0, exact: ex2 }] }; };
var nmFull = E.curveProof(nmEv.curve, nmCopy(true, true)), nmGap = E.curveProof(nmEv.curve, nmCopy(true, false));
ok(nmFull.noWorse === true && nmFull.full === true && nmFull.checked === 3 && nmGap.noWorse === false && E.curveProof(nmCopy(false, true), nmCopy(false, false)).noWorse === true && E.curveProof(nmCopy(false, true), nmCopy(true, false)).noWorse === false, 'curveProof 在含 ~> 的图上不走「某档已是 0 就跳过后续档位」的捷径：k = 0..maxK 共 3 档逐档校验 after ≥ before；术后 W(2) 只是启发式上界 → 证明不成立（旧实现因术前 W(1) = 0 直接放行）；术前 / 术后任一方带 nonMonotone 标记即完整校验，纯单调图行为不变');
var nmReadme = require('fs').readFileSync(require('path').join(__dirname, 'README.md'), 'utf8'), nmBad = nmCopy(true, true); nmBad.points[0] = { k: 0, w: 0, surv: 0, exact: true };
ok(E.curveProof(nmEv.curve, nmBad).noWorse === false && /至多 k 个节点/.test(nmReadme) && !/精准抽掉 k 块，最少还剩/.test(nmReadme) && !/精准抽掉 k 个节点后最少/.test(nmReadme) && !/Pareto-Efficient Frontier/.test(nmReadme), '完整校验包含 k = 0 档（术后 W(0) 低于术前 → 不成立）；README 的 W(k) 定义统一为「至多 k 个节点」');
// (2) 候选生成上限如实记录
var capRun = function (dsl, dom, strict) { var cc = E.compile(S.parseDSL(dsl).graph), e0 = E.evaluate(cc), o = { strict: strict !== false }; if (dom) o.domain = dom; var sg = E.surgeries(cc, e0, 'linear', 1, o); return { sg: sg, d: E.diagnoseStrict(e0, sg), dd: E.diagnose(e0, sg) }; };
var capTw = capRun('# domain: workflow\n交付 <- s1, s2, s3, s4, s5, s6, s7, s8 [target]', 'workflow');
var capChain = '交付 <- n1 [target]\nn1 <- n2\nn2 <- n3\nn3 <- n4\nn4 <- n5\nn5 <- n6\nn6 <- n7';
var capCl = capRun('# domain: workflow\n' + capChain, 'workflow'), capVa = capRun(capChain, 'logic'), capVa13 = capRun(capChain, 'logic', false), capNo = capRun('# domain: workflow\n交付 <- a, b [target]', 'workflow');
ok(capTw.sg.caps.TWIN_CAP === 2 && capTw.d.bounds.caps.TWIN_CAP === 2 && capTw.d.bounds.capsHit.join() === 'TWIN_CAP' && capTw.d.capped === true && capTw.d.bounded === true && capTw.d.provenPareto === false && capTw.d.bounds.candidates === 6, 'TWIN_CAP：8 个结构孪生的关键单点只重算 6 个 → caps.TWIN_CAP = 2，capped / bounded = true，不得宣称候选已全部结案');
ok(capCl.d.bounds.caps.CLASS_CAP === 3 && capCl.d.capped === true && capCl.d.provenPareto === false && capVa.d.bounds.caps.VARIANT_CAP === 3 && capVa.d.capped === true && capVa.d.provenPareto === false && capVa13.dd.strictView.bounds.caps.VARIANT_CAP === 3 && capVa13.dd.contract === 'v1.3', 'CLASS_CAP（工作流 7 个不同孪生类只算 4 类 → 3）与 VARIANT_CAP（logic 同一连坐家族 3 个成员没重算 → 3）逐项记录；v1.3 兼容契约下同样随 strictView.bounds 给出');
ok(capNo.d.capped === false && capNo.d.bounds.capsHit.length === 0 && capNo.d.bounds.capDropped === 0 && ['CLASS_CAP', 'TWIN_CAP', 'HI_CAP', 'VARIANT_CAP', 'UNHUB_BUDGET'].every(function (k) { return capNo.d.bounds.caps[k] === 0; }) && capNo.d.catalogSettled === true && capNo.d.scope === 'evaluated-catalog' && d30.bounds.caps.UNHUB_BUDGET === 7 && d30.bounds.capsHit.indexOf('UNHUB_BUDGET') >= 0 && dBig.bounds.curveApprox.base === true && typeof dBig.bounds.curveApprox.candidates === 'number', '没触发任何上限的小图：五项上限全部记 0、capped = false；unhubScan.skipped 记作 UNHUB_BUDGET（31 个中转的大流程 = 7）；曲线近似按术前 / 候选分开记在 bounds.curveApprox；结论范围标为 evaluated-catalog');
ok((appSrc.match(/在本次实际评估的候选手术范围内未发现客观无损改进/g) || []).length >= 1 && /No lossless dominance found within the evaluated surgery catalog/.test(appSrc) && !/Pareto-Efficient Frontier/.test(appSrc) && !/Pareto-efficient \(/.test(appSrc) && !/各有利弊（看你在乎哪头）/.test(appSrc) && /function scopeNote/.test(appSrc) && /d\.capped/.test(appSrc), '界面结论文案：未发现无损优化时统一写「在本次实际评估的候选手术范围内未发现客观无损改进」（学术版 No lossless dominance found within the evaluated surgery catalog），不再把有限候选搜索的结果称作 Pareto-Efficient Frontier / 各有利弊定论；上限触发时写明原因');
// (3) 传话筒说明区分 AND 下游与 OR 下游
ok(!/所有下游一起干等/.test(appSrc) && !/everyone waits/.test(appSrc) && /p\.kept\.length\s*\n?\s*\? L\('它一旦失效，' \+ p\.consumers\.length \+ ' 个强依赖下游会被直接卡住，另有备用通道的 ' \+ p\.kept\.length \+ ' 个 OR 下游虽有备用通道，仍可能受上游影响/.test(appSrc), 'surgeryDesc(unhub)：存在 OR 下游时写「强依赖下游会被直接卡住，另有备用通道的 OR 下游虽有备用通道，仍可能受上游影响」，不再断言「所有下游一起干等」');
var orHub = unhubOf('# domain: workflow\n资料A\n资料B\n备用渠道\n传话 <- 资料A, 资料B\n甲稿 <- 传话 [via:传话=资料A]\n乙稿 <- 传话 [via:传话=资料B]\n丙稿 <- 传话, 备用渠道 [or]\n交付甲 <- 甲稿 [target]\n交付乙 <- 乙稿 [target]\n交付丙 <- 丙稿 [target]');
ok(!!orHub && orHub.kept.join() === '丙稿' && orHub.consumers.length === 2 && E.simulate(orHub.after ? E.compile(S.parseDSL('# domain: workflow\n资料A\n资料B\n备用渠道\n传话 <- 资料A, 资料B\n甲稿 <- 传话\n乙稿 <- 传话\n丙稿 <- 传话, 备用渠道 [or]\n交付丙 <- 丙稿 [target]').graph) : nmC, ['传话']).status['交付丙'] === 'ok', '引擎口径与文案一致：传话节点的 OR 下游（丙稿）记在 kept、AND 下游记在 consumers；抽掉传话节点时 OR 下游靠备用通道仍成立，并非「所有下游一起干等」');

console.log('v1.4 · 审查阻断项回归（P0 精确有理数 E[Y]，零容差 / P1 换代表后榜上·榜外名单一致）');
// P0：九个 risk:low 的 OR 备用路 + A ⇄ B 互等。剪 B → A 能解环，W(1) 术前术后都是 0，
// 但「九个 x 全挂、A / B 没被直接打掉」时术前交付还活着（A、B 互相撑着）、术后挂了。
// 按本引擎的传播语义（只有全部输入失效才倒，C 是否正常不影响这一情形）该事件概率恰为 0.03^9 × 0.9^2 ≈ 1.59×10^-14；
// 审查按「C 也须正常」估的是 0.03^9 × 0.9^3 ≈ 1.43×10^-14。两种算法都远低于旧实现的 1e-12 容差。
(function () {
  var xs = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { return 'x' + i; });
  var dsl = ['# domain: workflow'].concat(xs.map(function (x) { return x + ' [risk:low]'; }), ['C', 'A <- B, ' + xs.join(', ') + ' [or]', 'B <- A, C [or]', '交付 <- A [target]']).join('\n');
  var c0 = load(dsl), ev0 = E.evaluate(c0), sg = E.surgeries(c0, ev0, 'linear', 1, { domain: 'workflow' });
  var cut = sg.evaluated.filter(function (p) { return p.kind === 'cycle' && p.cuts.length === 1 && p.cuts[0].from === 'B' && p.cuts[0].to === 'A'; })[0];
  var down = xs.slice(), b0 = E.simulate(c0, down).status['交付'] === 'ok', a0 = cut ? E.simulate(cut.after.c, down).status['交付'] === 'ok' : null;
  ok(!!cut && b0 === true && a0 === false && ev0.curve.points[1].w === 0 && cut.after.curve.points[1].w === 0 && cut.cycNodesAfter < cut.cycNodesBefore && cut.curveProven === true && cut.monotoneProof === false, 'P0 反例成立：剪 B → A 解了环、W(1) 术前术后都是 0、曲线逐档精确不降，且不在单调定理内；九个 x 同时失效时术前交付存活、术后失效（真实损失）');
  var gap = cut && cut.eyExact ? cut.eyExact.before - cut.eyExact.after : NaN, qb = E.expectedExactQ(c0), qa = cut ? E.expectedExactQ(cut.after.c) : null;
  ok(!!cut && cut.eyExact && cut.eyExact.rational === true && cut.eyExact.cmp === -1 && gap < 1e-12 && cut.eyExact.after >= cut.eyExact.before - 1e-12 && E.cmpQ(qa, qb) === -1 && E.cmpQ(qb, qa) === 1 && E.cmpQ(qb, qb) === 0, '术后 E[Y] 精确值严格更低（有理数比较 cmp = -1），差距只有约 ' + (isFinite(gap) ? gap.toExponential(2) : '?') + '——落在旧实现的 1e-12 容差之内（旧判定 after >= before - 1e-12 会放行）');
  ok(!!cut && cut.proof === '' && cut.proven === false && cut.reliabilityLossless === false && cut.strictLossless === false && cut.lossless === false && cut.certStatus === 'refuted' && cut.certGap === 'expected' && !sg.cycleLossless && sg.evaluated.every(function (p) { return !(p.eyExact && p.eyExact.cmp < 0 && (p.lossless || p.proof === 'exact')); }), '该切口不发 exact 证明、不发无损标签，结案为「已证伪（E[Y] 精确值下降）」；整张手术单里没有任何一台 E[Y] 精确下降却获证的候选');
  // 差值的精确值：术后比术前恰好少 (3/100)^9 × P(A 没被打掉) × P(B 没被打掉) —— 用整数核对，不用浮点
  var B = BigInt, diff = qb.num * qa.den - qa.num * qb.den, den = qb.den * qa.den, lost = B(1), full = B(1), i, aliveP = 2;
  for (i = 0; i < 9; i++) { lost *= B(3); full *= B(100); }
  for (i = 0; i < aliveP; i++) { lost *= B(90); full *= B(100); }
  var onlyAB = E.simulate(c0, xs.concat(['C'])).status['交付'] === 'ok' && E.simulate(c0, xs.concat(['B'])).status['交付'] !== 'ok';
  ok(onlyAB && diff > B(0) && diff * full === lost * den && Math.abs(Number(lost) / Number(full) - gap) < 1e-15, 'E[Y] 的下降量与手算逐位相等：恰为 0.03^9 × 0.9^' + aliveP + '（整数交叉相乘核对，无舍入）≈ ' + (Number(lost) / Number(full)).toExponential(3));
  // 另一个方向的切口（A → B）同样真实损失更小的一档，也不得发证
  var cut2 = sg.evaluated.filter(function (p) { return p.kind === 'cycle' && p.cuts.length === 1 && p.cuts[0].from === 'A' && p.cuts[0].to === 'B'; })[0];
  ok(!cut2 || (cut2.lossless === false && (cut2.monotoneProof || (cut2.eyExact && cut2.eyExact.cmp < 0 && cut2.certStatus === 'refuted'))), '同一个环的另一种剪法（A → B）也有真实损失，同样不发证');
})();
(function () {
  // 有理数精确值与既有浮点精确值 / 手算 / 暴力枚举一致；预算不足、无法判定时返回 null（→ 候选记为未决），不退回浮点比较
  var qI = E.expectedExactQ(eyc), qC = E.expectedExactQ(eyc, { correlated: true }), B = BigInt;
  ok(Math.abs(qI.value - eyI) < 1e-12 && Math.abs(qC.value - eyC) < 1e-12 && qI.num * B(1000) === B(836) * qI.den && qC.num * B(100000) === B(79388) * qC.den && E.expectedExactQ(eyc, { budget: 4 }) === null, 'expectedExactQ：有理数精确 E[Y] 与浮点精确值、手算一致，且恰好等于分数 836/1000（独立）与 79388/100000（同组冲击），整数交叉相乘核对；枚举预算不够时返回 null');
  var engSrc = require('fs').readFileSync(require('path').join(__dirname, 'engine.js'), 'utf8'), gradeSrc = engSrc.slice(engSrc.indexOf('var grade = function'), engSrc.indexOf('var keepable'));
  ok(gradeSrc.length > 500 && !/_eyAfter/.test(engSrc) && !/eyExact\.(after|before)\s*[<>]/.test(engSrc) && !/1e-12/.test(gradeSrc) && /eyExact\.cmp >= 0\) p\.proof = 'exact'/.test(gradeSrc) && /expectedExactQ\(cc/.test(engSrc) && !/eyExact\.after\s*[<>]=?\s*p\.eyExact\.before/.test(appSrc), 'engine.js 的认证 / 证伪（grade、settle）只看有理数比较的符号 eyExact.cmp：不再出现 E[Y] 的固定容差，也不拿展示用的浮点值做判断；app.js 同样只读 cmp');
  // 既有 exact 证明不退化：代码标本的分组拆仓、含 ~> 的 unhub 仍获证，且 cmp ≥ 0
  ok(spx && spx.proof === 'exact' && spx.eyExact.cmp >= 0 && spx.eyExact.rational === true && ovu && ovu.proof === 'exact' && ovu.eyExact.cmp >= 0, '既有的 exact 证明不退化：代码标本分组拆仓（cmp = ' + (spx ? spx.eyExact.cmp : '?') + '）与含 ~> 的 unhub（cmp = ' + (ovu ? ovu.eyExact.cmp : '?') + '）在零容差比较下照样成立');
})();
// P1：换代表（E.swapVariant）之后，榜上（list）与榜外（offList）两份名单始终一致
(function () {
  var mk = function (node, lossless, benefit) { return { kind: 'split', node: node, lossless: lossless, strictLossless: lossless, reliabilityLossless: lossless, rootFix: true, benefit: benefit, dNodes: 0, dEdges: lossless ? -1 : 0, certStatus: lossless ? 'certified' : 'refuted', certGap: lossless ? '' : 'curve', after: { curve: { anyApprox: false } }, siblings: [], twins: [], variants: [], unverified: [] }; };
  var build = function (repL, varL) {
    var rp = mk('代表', repL, 0.9), v = mk('同家获证的另一台', varL, 0.5), w = mk('同家第三台', false, 0.2), other = mk('别家', false, 0.7);
    rp.variants = [v, w]; rp.siblings = [v.node, w.node]; v.variantOf = w.variantOf = rp.node;
    var sg = { list: [rp, other], all: [rp, other], evaluated: [rp, other, v, w], falseRedundancy: [], cycleLossless: false, unhubScan: { relays: 0, evaluated: 0, skipped: 0 }, strict: true };
    sg.offList = E.offListOf(sg.evaluated, sg.list);
    return { sg: sg, rp: rp, v: v, w: w };
  };
  var uniq = function (sg) { var view = E.surgeryView(sg); return view.every(function (p, i) { return view.indexOf(p) === i; }) && sg.offList.every(function (p) { return p.lossless && sg.list.indexOf(p) < 0; }) && sg.evaluated.every(function (p) { return !p.lossless || view.indexOf(p) >= 0 || !!p.twinOf || (p.kind === 'cycle' && sg.list.some(function (q) { return q.kind === 'cycle' && q.lossless; })); }) && JSON.stringify(sg.offList.map(function (p) { return p.node; })) === JSON.stringify(E.offListOf(sg.evaluated, sg.list).map(function (p) { return p.node; })); };
  var cp = function (sg) { var d = E.diagnoseStrict(smN.ev, sg), r = d.reasons.filter(function (x) { return x.type === 'coupling'; })[0]; return { d: d, r: r }; };
  // (a) 审查指出的情形：代表没获证，获证的 variant 同时单列在榜外
  var a = build(false, true), a0 = cp(a.sg);
  ok(a.sg.offList.length === 1 && a.sg.offList[0] === a.v && a.rp.variants[0] === a.v && uniq(a.sg) && a0.r.offList === 1 && a0.r.offListShown === 1 && a0.r.onList === 0, 'P1 前置：代表未获证、同家一台 variant 获证 → 它既是代表的 variant，又单列在 offList（引擎的初始状态，审查指出的重叠情形）');
  var ra = E.swapVariant(a.sg, 0, 0), a1 = cp(a.sg);
  ok(ra && ra.swapped === true && ra.index === 0 && ra.cand === a.v && a.sg.list[0] === a.v && a.sg.offList.indexOf(a.v) < 0 && a.sg.offList.length === 0 && E.surgeryView(a.sg).filter(function (p) { return p === a.v; }).length === 1 && a.sg.all[0] === a.v && uniq(a.sg), '把这台获证 variant 换到榜上：它只占榜上一个位置，同时从榜外名单消失（旧实现里它会同时出现在榜上和榜外），榜外数量 1 → 0');
  ok(a.v.variants[0] === a.rp && a.v.variants.indexOf(a.w) === 1 && a.rp.variants.length === 0 && a.rp.variantOf === a.v.node && a.v.variantOf === undefined && a1.d.dominated === a0.d.dominated && a1.r.n === a0.r.n && a1.r.nodes.join() === a0.r.nodes.join() && a1.r.onList === 1 && a1.r.offList === 0 && a1.r.offListShown === 0 && a1.d.unresolved === a0.d.unresolved, '原代表退为它的备选；重新诊断：数学结论（dominated / 获证方案 / 未决）不变，位置计数如实更新为「榜上 1、榜外 0」且 offList === offListShown');
  var rb = E.swapVariant(a.sg, 0, 0), a2 = cp(a.sg);
  ok(rb && rb.swapped && a.sg.list[0] === a.rp && a.sg.offList.length === 1 && a.sg.offList[0] === a.v && a.rp.variants[0] === a.v && a.rp.variants.length === 2 && a.v.variants.length === 0 && uniq(a.sg) && JSON.stringify(a2.r) === JSON.stringify(a0.r) && a.sg.all[0] === a.rp, '再换回来：榜上 / 榜外 / variants 归属与诊断计数全部回到初始状态（换代表可逆）');
  // (b) 反方向：代表获证、换上来的 variant 没获证 → 被换下的获证代表必须进榜外，不能就此看不到
  var b = build(true, false), b0 = cp(b.sg), rb1 = E.swapVariant(b.sg, 0, 0), b1 = cp(b.sg);
  ok(b0.r.onList === 1 && b0.r.offList === 0 && rb1.swapped && b.sg.list[0] === b.v && b.sg.offList.length === 1 && b.sg.offList[0] === b.rp && uniq(b.sg) && b1.r.onList === 0 && b1.r.offList === 1 && b1.r.offListShown === 1 && b1.d.dominated === true && b1.r.n === 1, '反方向：获证代表被未获证的 variant 换下 → 它进入榜外获证方案（仍可查看 / 采纳），诊断的 offList === offListShown === 1，结论不变');
  // (c) 榜外卡片上的 variants：已单列的返回其位置供界面跳转，不改名单；未获证的不得换进「榜外获证方案」
  var cc = build(true, true); cc.sg.list = [cc.sg.list[1]]; cc.sg.offList = E.offListOf(cc.sg.evaluated, cc.sg.list);
  var iRep = E.surgeryView(cc.sg).indexOf(cc.rp), snap = JSON.stringify(E.surgeryView(cc.sg).map(function (p) { return p.node; })), jump = E.swapVariant(cc.sg, iRep, 0), deny = E.swapVariant(cc.sg, iRep, 1);
  ok(iRep >= cc.sg.list.length && cc.sg.offList.length === 2 && jump && jump.swapped === false && jump.cand === cc.v && E.surgeryView(cc.sg)[jump.index] === cc.v && deny === null && snap === JSON.stringify(E.surgeryView(cc.sg).map(function (p) { return p.node; })) && cc.rp.variants.length === 2 && uniq(cc.sg) && E.swapVariant(cc.sg, 99, 0) === null && E.swapVariant(null, 0, 0) === null, '榜外卡片上点「去看这一台」：已单列的获证 variant 只返回它的位置（不改名单）；未获证的 variant 不能换进榜外获证方案（返回 null）；越界下标安全返回 null');
  // (d) 真实引擎产出上的不变量：内置案例 + 随机图，逐个换代表、再换回，名单始终无重复且与 offListOf 规则一致
  var st = { swaps: 0, bad: 0 }, sweep = function (cc0, opts) {
    var sg = E.surgeries(cc0, E.evaluate(cc0), 'linear', 1, opts);
    if (!uniq(sg)) st.bad++;
    for (var i = 0; i < sg.list.length; i++) for (var j = 0; j < (sg.list[i].variants || []).length; j++) {
      var before = JSON.stringify(E.surgeryView(sg).map(function (p) { return p.node; })), p = sg.list[i], v = p.variants[j], r1 = E.swapVariant(sg, i, j);
      st.swaps++;
      if (!r1 || !r1.swapped || sg.list[i] !== v || v.variants[0] !== p || !uniq(sg) || sg.evaluated.indexOf(v) < 0) st.bad++;
      var r2 = E.swapVariant(sg, i, 0);
      if (!r2 || sg.list[i] !== p || !uniq(sg)) st.bad++;
      // 换回后原代表排在 variants 的位置可能变化（它回到榜上），但可见名单必须与换之前相同
      if (JSON.stringify(E.surgeryView(sg).map(function (q) { return q.node; })) !== before) st.bad++;
    }
  };
  P.forEach(function (pp) { pp.views.forEach(function (vw) { var g = S.parseDSL(vw.dsl).graph; if (g.nodes.length > 60) return; ['code', 'logic'].forEach(function (dm) { sweep(E.compile(g), { domain: dm }); sweep(E.compile(g), { domain: dm, strict: true }); }); }); });
  for (var ks = 1; ks <= 40; ks++) { sweep(E.compile(E.normalize(kGraph(ks, false))), { domain: 'logic' }); sweep(E.compile(E.normalize(kGraph(ks, false))), { domain: 'logic', strict: true }); }
  ok(st.bad === 0 && st.swaps > 50, '真实引擎产出上的换代表不变量（内置案例 + 40 张随机图 × 两种契约，共 ' + st.swaps + ' 次换上 / 换回）：surgeryView 无重复、每台获证候选都看得到（或是已证明等效的兄弟 / 榜上无损解环的备选刀口）、offList 恒等于 offListOf(evaluated, list)，换回后可见名单复原');
  var sw = appSrc.slice(appSrc.indexOf('function swapVariant'), appSrc.indexOf('function renderSurgery'));
  ok(/E\.swapVariant\(S\.surg, i, j\)/.test(sw) && !/slot\[si\]\s*=/.test(sw) && !/sg\.offList/.test(sw) && !/r\.offList \|\|/.test(appSrc) && /view\.indexOf\(v\) >= 0/.test(appSrc), 'app.js：换代表统一走 E.swapVariant()，界面不再自己改写 list / offList；诊断里的榜外提示按当前手术单的实际条数显示；榜外卡片只对已单列的 variant 提供跳转');
})();

console.log('v1.4 · 审查阻断项回归（inadmissible ≠ 数学证伪 / 切换口径先失效旧结果 / 返回值可 JSON 序列化）');
(function () {
  // (a) 审查给出的反例：加工没有任何「传话」证据，取消它之后 W(k) 不变、E[Y] 0.81 → 0.9、节点 4 → 3、边 3 → 2。
  var g = S.parseDSL('# domain: workflow\n原料\n加工 <- 原料\n交付甲 <- 加工 [target]\n交付乙 <- 加工 [target]').graph, c = E.compile(g), ev = E.evaluate(c);
  var sg = E.surgeries(c, ev, 'linear', 1, { domain: 'workflow' }), d = E.diagnose(ev, sg);
  var u = sg.evaluated.filter(function (p) { return p.kind === 'unhub' && p.node === '加工'; })[0];
  ok(!!u && u.cmp.noWorse && !u.cmp.better && u.meanOnly && u.dNodes === -1 && u.dEdges === -1 && u.eyExact && u.eyExact.cmp > 0 && Math.abs(u.eyExact.before - 0.81) < 1e-12 && Math.abs(u.eyExact.after - 0.9) < 1e-12, '反例重算属实：取消「加工」后 W(k) 不变、E[Y] 精确值 0.81 → 0.9、节点 4 → 3、边 3 → 2（数字上处处不亏）');
  ok(!!u && u.certStatus === 'inadmissible' && u.certGap === 'evidence' && u.admissible === false && u.mathStatus === 'open' && u.mathGap === 'strict' && u.lossless === false && sg.list.indexOf(u) < 0 && sg.all.indexOf(u) < 0 && sg.unhubScan.inadmissible === 1, '该候选记为 inadmissible（语义不适用，不上手术单、不发标签），【不】记为 refuted；纯数字结论如实为 mathStatus = open');
  ok(sg.evaluated.every(function (p) { return !(p.certStatus === 'refuted' && p.certGap === 'inadmissible'); }) && !/done\('refuted', 'inadmissible'\)/.test(require('fs').readFileSync(require('path').join(__dirname, 'engine.js'), 'utf8')), '引擎不再把「不适用」写成 refuted');
  ok(d.inadmissible === 1 && d.inadmissibleOpen === 1 && d.bounds.inadmissible === 1 && d.bounds.inadmissibleOpen === 1 && d.bounds.inadmissibleNodes.join() === '加工' && d.bounds.settled === d.bounds.candidates - d.unresolved - 1 && d.bounded === true && d.catalogSettled === false && d.provenPareto === false && d.dominated === false, '诊断把它从数学结案集合中剔除并披露数量（inadmissible = 1，settled = candidates − unresolved − 1）；因为它数字上未被证伪，catalogSettled / provenPareto 均为 false——不得宣称「全部候选没有一台同时不亏」');
  // (b) 不适用、但数字上确实被证伪的候选（mathStatus = refuted）不阻止结案，只披露数量
  var fake = function (ms) { return { kind: 'unhub', node: 'X', lossless: false, strictLossless: false, reliabilityLossless: false, dNodes: -1, dEdges: 1, certStatus: 'inadmissible', certGap: 'evidence', mathStatus: ms, mathGap: ms === 'refuted' ? 'cost' : 'strict', after: { curve: { anyApprox: false } }, variants: [] }; };
  var mkSg = function (ms) { return { strict: true, domain: 'workflow', list: [], offList: [], all: [], evaluated: [fake(ms)], falseRedundancy: [], unhubScan: { relays: 1, evaluated: 1, skipped: 0, inapplicable: 0, inadmissible: 1 }, caps: {} }; };
  var dR = E.diagnose(ev, mkSg('refuted')), dO = E.diagnose(ev, mkSg('open'));
  ok(dR.inadmissible === 1 && dR.inadmissibleOpen === 0 && dR.bounded === false && dR.provenPareto === true && dR.bounds.settled === 0 && dO.inadmissibleOpen === 1 && dO.bounded === true && dO.provenPareto === false, '不适用候选按纯数字结论分流：数字上已证伪的只披露、不挡结案；数字上未证伪的一律挡住「候选已全部结案」');
  // (c) 有传话证据的同构图不受影响：照常进入数学结案
  var g2 = S.parseDSL('# domain: workflow\n原料\n人工传话 <- 原料\n交付甲 <- 人工传话 [target]\n交付乙 <- 人工传话 [target]').graph, c2 = E.compile(g2), ev2 = E.evaluate(c2), sg2 = E.surgeries(c2, ev2, 'linear', 1, { domain: 'workflow' });
  ok(sg2.evaluated.every(function (p) { return p.certStatus !== 'inadmissible' && p.admissible === true && p.mathStatus === p.certStatus; }) && E.diagnose(ev2, sg2).inadmissible === 0, '名字写明是传话的中转节点有证据 → 适用，certStatus 与 mathStatus 一致，不计入 inadmissible');
  // (d) 内置案例上：inadmissible 永不冒充 refuted，且 mathStatus 齐全
  var allOk = true, nInadm = 0;
  P.forEach(function (pp) { pp.views.forEach(function (vw) { var gg = S.parseDSL(vw.dsl).graph; if (gg.nodes.length > 60) return; var cc = E.compile(gg), e2 = E.evaluate(cc), s2 = E.surgeries(cc, e2, 'linear', 1, { domain: 'workflow' }), d2 = E.diagnose(e2, s2); s2.evaluated.forEach(function (p) { if (!p.mathStatus || (p.certStatus === 'inadmissible') !== (p.admissible === false) || (p.admissible && p.mathStatus !== p.certStatus)) allOk = false; if (p.certStatus === 'inadmissible') nInadm++; }); if (d2.inadmissible !== s2.unhubScan.inadmissible || (d2.inadmissibleOpen > 0 && (d2.provenPareto || d2.catalogSettled))) allOk = false; }); });
  ok(allOk, '全部内置案例按 workflow 重算：每条候选都有 mathStatus，admissible 与 certStatus 自洽，诊断披露数与 unhubScan.inadmissible 相等（共 ' + nInadm + ' 条不适用）');
  // (e) 完整返回对象可 JSON 序列化（BigInt 精确分数不得泄漏到候选上）
  var ser = function (x) { var seen = []; return JSON.stringify(x, function (k, v) { if (typeof v === 'bigint') throw new TypeError('BigInt leaked at key ' + k); if (v && typeof v === 'object') { if (seen.indexOf(v) >= 0) return undefined; seen.push(v); } return v; }); };
  var nSer = 0, nEy = 0, badSer = '';
  P.forEach(function (pp) { pp.views.forEach(function (vw) { var gg = S.parseDSL(vw.dsl).graph; if (gg.nodes.length > 60) return; [{ domain: 'code' }, { domain: 'logic' }, { domain: 'code', strict: true }, { domain: 'logic', strict: true }, { domain: 'workflow' }].forEach(function (o) {
    var cc = E.compile(gg), e2 = E.evaluate(cc), s2 = E.surgeries(cc, e2, 'linear', 1, o);
    s2.evaluated.forEach(function (p) { if (p.eyExact) nEy++; if (Object.keys(p).indexOf('_eyQ') >= 0) badSer = '_eyQ'; });
    try { JSON.stringify(s2); ser(E.diagnose(e2, s2)); ser(s2); nSer++; } catch (e) { badSer = pp.id + '/' + o.domain + ': ' + e.message; }
  }); }); });
  ok(!badSer && nSer >= 20 && nEy > 0, 'JSON.stringify(surgeries(...)) 不再抛 BigInt 异常：' + nSer + ' 份完整返回值（内置案例 × code / logic 默认与严格 / workflow）全部可序列化，其中 ' + nEy + ' 条候选做过精确 E[Y] 比较' + (badSer ? '（失败：' + badSer + '）' : ''));
  var cdP = P.filter(function (pp) { return /code|circuit|代码/.test(pp.id + pp.name); })[0];
  if (cdP) { var cg = E.compile(S.parseDSL(cdP.views[0].dsl).graph), ce = E.evaluate(cg), cs = E.surgeries(cg, ce, 'linear', 1, { domain: 'logic' }), spl = cs.evaluated.filter(function (p) { return p.kind === 'split' && p.eyExact; })[0], str = ''; try { str = JSON.stringify(cs); } catch (e) { str = ''; }
    ok(!!spl && str.length > 100 && JSON.parse(str).evaluated.length === cs.evaluated.length && typeof JSON.parse(str).evaluated[cs.evaluated.indexOf(spl)].eyExact.cmp === 'number', '「代码 / 电路」案例（默认 logic 契约）的拆仓做过精确期望比较，整份手术单仍可 JSON 往返，eyExact 只含普通数字'); }
  // (f) app.js：切换口径 / 场景 / 偏好 / 故障模型时，先让旧结果失效再渲染
  var fn = function (name) { var a = appSrc.indexOf('function ' + name + '('); return a < 0 ? '' : appSrc.slice(a, appSrc.indexOf('\n  }', a)); };
  var order = function (body) { var i = body.indexOf('invalidateSurgery()'), r = body.indexOf('renderPanels()'), x = body.indexOf('exitPreview()'); return i >= 0 && r > i && (x < 0 || x > i); };
  var inv = fn('invalidateSurgery');
  ok(/clearTimeout\(kT\)/.test(inv) && /S\.gen\+\+/.test(inv) && /S\.surg = null/.test(inv) && /S\.diag = null/.test(inv) && ['setStrict', 'setDomain', 'setMode', 'setK'].every(function (n) { return order(fn(n)); }), 'app.js：setStrict / setDomain / setMode / setK 都先同步 invalidateSurgery()（含 clearTimeout(kT)、S.gen++、清空 S.surg / S.diag），之后才退出预览、渲染面板——防抖只延迟重算，绝不暴露旧 k 或旧口径结果');
  ok(!/setTimeout\([^)]*invalidateSurgery/.test(fn('setK')), 'app.js：setK() 不再把 invalidateSurgery() 延迟进 300ms setTimeout');
  ok(!/S\.gen\+\+; renderPanels\(\); scheduleSurgery\(\)/.test(appSrc), 'app.js：不再存在「先 renderPanels() 后清空旧手术」的调用顺序');
  ok(/function togglePreview[\s\S]{0,120}surgBusy\(\)/.test(appSrc) && /function adopt[\s\S]{0,160}surgBusy\(\)/.test(appSrc) && /function surgBusy/.test(appSrc), 'app.js：新结果就绪前点预览 / 采纳 / 换代表会得到明确提示（surgBusy），不再静默失效');
  // (g) P0 传话证据独立准入反例：原料先加兜底形成虚拟 OR 汇聚，再接「加工 <- 原料；交付甲 <- 加工；交付乙 <- 加工」
  var rawG = S.parseDSL('# domain: workflow\n原料\n加工 <- 原料\n交付甲 <- 加工 [target]\n交付乙 <- 加工 [target]').graph;
  var rawC = E.compile(rawG), rawEv = E.evaluate(rawC), rawSg = E.surgeries(rawC, rawEv, 'linear', 1, { domain: 'workflow' });
  var rawBk = rawSg.evaluated.filter(function (p) { return p.kind === 'backup' && p.node === '原料'; })[0];
  ok(!!rawBk, '前置：能为「原料」生成兜底手术（产出带 virtual OR 汇聚的术后图）');
  if (rawBk) {
    var vC = E.compile(rawBk.graph), vEv = E.evaluate(vC), vSg = E.surgeries(vC, vEv, 'linear', 1, { domain: 'workflow' }), vD = E.diagnose(vEv, vSg);
    var vU = vSg.evaluated.filter(function (p) { return p.kind === 'unhub' && p.node === '加工'; })[0];
    ok(!!vU && vU.evidence === false && vU.meanOnly === false && vEv.curve.points[1].w === 0 && vU.after.curve.points[1].w === 1, 'Codex P0 反例复现：原料已有虚拟 OR 兜底后，删「加工」可使 W(1) 从 0% 升至 100% 且减少节点与边');
    ok(!!vU && vU.admissible === false && vU.strictLossless === false && vU.lossless === false && vU.certStatus === 'inadmissible' && vU.certGap === 'evidence' && vU.mathStatus === 'certified' && vSg.list.indexOf(vU) < 0 && vSg.all.indexOf(vU) < 0 && vSg.offList.indexOf(vU) < 0 && vD.dominated === false && vD.inadmissibleOpen === 1 && vD.bounds.costed === 0 && !vD.reasons.some(function (r) { return r.type === 'costed'; }), '传话证据作为独立准入门槛：即便取消「加工」在纯数字上满足单调改接与 W(1) 跃升（mathStatus = certified），因无传话证据仍被判 inadmissible，绝不发 strictLossless / lossless 标签、绝不上手术单或榜外获证名单、也绝不泄漏进 costed 理由');
  }
  // (h) P1 兼容口径界面徽章：绿色「稳赚不亏」仅限 strictLossless；eyExact.cmp < 0 时强制按有得有失展示，旧口径命中与已证明无损明确区分
  var rsSrc = appSrc.slice(appSrc.indexOf('function renderSurgery'), appSrc.indexOf('function renderPref'));
  ok(/\(p\.strictLossless \? '<span class="badge green">'/.test(rsSrc) && !/\(p\.lossless \? '<span class="badge green">'/.test(rsSrc) && /\(p\.eyExact && p\.eyExact\.cmp < 0\) \? '<span class="badge amber">'/.test(rsSrc) && /p\.lossless \? '<span class="badge soft"/.test(rsSrc), 'app.js：绿色「稳赚不亏」徽章严格绑定 p.strictLossless；eyExact.cmp < 0 精确证伪时绝不显示绿色徽章；未获严格证明的 v1.3 兼容命中以柔和徽章明确区分');
})();

console.log('v1.5 · 自解释行动清单 / 一句话总览 / 白话报告 / 偏好快速校准 / 采纳撤销 / 平实词表');
(function () {
  var fs5 = require('fs'), path5 = require('path'), X = require('./explainer.js');
  var rd = function (f) { return fs5.readFileSync(path5.join(__dirname, f), 'utf8'); };
  var app5 = rd('app.js'), html5 = rd('index.html'), exp5 = rd('explainer.js'), readme5 = rd('README.md'), eng5 = rd('engine.js');
  var BAD = /undefined|NaN|\[object Object\]/;
  var KINDS = ['unhub', 'unbarrel', 'split', 'lazy_split', 'backup', 'cycle', 'redundancy'];
  function build(g, dom) { var c = E.compile(E.normalize(g)), ev = E.evaluate(c), sg = E.surgeries(c, ev, 'linear', 1, { domain: dom }); return { c: c, ev: ev, sg: sg, dg: E.diagnose(ev, sg) }; }
  function nameOf(c, id) { var i = c.idx[id]; return i == null ? id : c.g.nodes[i].label; }

  // ① explainSurgery：内置案例 × 三档场景里【全部】重算过的候选逐条解释，7 类手术全覆盖
  var seen = {}, total = 0, bad = 0, noName = 0, noFrac = 0, acadBad = 0;
  P.forEach(function (pr) {
    pr.views.forEach(function (v) {
      ['code', 'logic', 'workflow'].forEach(function (dom) {
        var x = build(S.parseDSL(v.dsl).graph, dom);
        x.sg.evaluated.forEach(function (p) {
          var ex = X.explainSurgery(x.c, x.ev, p, { domain: dom }), ea = X.explainSurgery(x.c, x.ev, p, { domain: dom, lang: 'acad' });
          total++;
          if (!seen[p.kind]) seen[p.kind] = { x: x, p: p, ex: ex, dom: dom };
          var key = nameOf(x.c, p.kind === 'redundancy' ? p.or : p.kind === 'cycle' ? p.cuts[0].to : p.node);
          if (!ex.problem || !ex.steps.length || !ex.impact || ex.steps.some(function (s) { return !s; }) || BAD.test(JSON.stringify(ex))) bad++;
          if (ex.steps.join('\n').indexOf('「' + key + '」') < 0 || ex.problem.indexOf('「' + key + '」') < 0) noName++;
          if (!/\d+\/\d+（[\d.]+%）/.test(ex.impact) || !/最大单点影响/.test(ex.impact)) noFrac++;
          if (!ea.problem || !ea.steps.length || !ea.impact || BAD.test(JSON.stringify(ea)) || /[「」]/.test(JSON.stringify(ea)) || ea.steps.length !== ex.steps.length) acadBad++;
        });
      });
    });
  });
  ok(KINDS.every(function (k) { return seen[k]; }) && total >= 40, 'explainSurgery：内置案例 × 三档场景共 ' + total + ' 台重算过的候选，覆盖全部 7 类手术（' + KINDS.filter(function (k) { return seen[k]; }).join(' / ') + '）');
  ok(bad === 0, 'explainSurgery：每一台都输出非空的 problem / steps / impact，且不含 undefined / NaN / [object Object]');
  ok(noName === 0, 'explainSurgery：problem 与 steps 都用图里的真实节点名（「…」）点名被改动的节点');
  ok(noFrac === 0, 'explainSurgery：impact 用「目标个数 + 百分比」写出改前 → 改后（如 1/5（20%）），并给出最大单点影响的对比');
  ok(acadBad === 0, 'explainSurgery：lang: \'acad\' 输出同样步数的英文版本，不夹带中文引号');
  KINDS.forEach(function (k) {
    var s = seen[k]; if (!s) { ok(false, 'explainSurgery(' + k + ')：缺少样例'); return; }
    var w0 = s.x.ev.curve.points[1], w1 = s.p.after.curve.points[1];
    ok(s.ex.impact.indexOf(w0.surv + '/' + s.x.c.T + '（') >= 0 && s.ex.impact.indexOf(w1.surv + '/' + s.p.after.c.T) >= 0 && s.ex.title && s.ex.verdict, 'explainSurgery(' + k + ')：' + s.ex.title + '【' + s.ex.verdict + '】——impact 里的目标分数与引擎重算结果一致（' + w0.surv + '/' + s.x.c.T + ' → ' + w1.surv + '/' + s.p.after.c.T + '）');
  });
  // 逐类核对「具体改法」的内容
  var wfP = P.filter(function (p) { return p.id === 'workflow'; })[0], wf = build(S.parseDSL(wfP.views[0].dsl).graph, 'workflow');
  var uh = wf.sg.evaluated.filter(function (p) { return p.kind === 'unhub' && p.node === '制作人人工传话'; })[0], uhx = uh && X.explainSurgery(wf.c, wf.ev, uh, { domain: 'workflow' });
  ok(uhx && /去掉中间转发节点「制作人人工传话」/.test(uhx.steps[0]) && uhx.steps.some(function (s) { return s.indexOf('「代码改动」直接对接「玩家群反馈」、「服务器崩溃日志」') === 0; }) && /撤掉「制作人人工传话」/.test(uhx.steps[uhx.steps.length - 1]) && /由 0\/3（0%）提升至 1\/3（33\.3%）/.test(uhx.impact) && /最大单点影响由 3\/3 降至 2\/3/.test(uhx.impact) && /同时减少 1 个节点、2 条依赖/.test(uhx.impact) && /属于无损优化，不依赖个人偏好/.test(uhx.impact) && uhx.costNote === '' && uh.strictLossless === true, 'unhub（跨时区协作流程）：逐条写出「下游 直接对接 上游」，impact = ' + (uhx ? uhx.impact : '?'));
  var bk = wf.sg.evaluated.filter(function (p) { return p.kind === 'backup'; })[0], bkx = bk && X.explainSurgery(wf.c, wf.ev, bk, { domain: 'workflow' });
  var bkN = bk && bk.created.map(function (id) { return bk.after.c.g.nodes[bk.after.c.idx[id]]; });
  ok(bk && bk.created[0] === bk.node + '·原岗' && bk.created[1] === bk.node + '·兜底' && bkN[0].label === nameOf(wf.c, bk.node) + '（Plan A 原方案）' && bkN[1].label === nameOf(wf.c, bk.node) + '（Plan B 备用）', 'backup 节点：内部 id 仍是「X·原岗 / X·兜底」，只有展示名改为「X（Plan A 原方案）/ X（Plan B 备用）」');
  ok(bkx && /Plan A（原方案）/.test(bkx.steps[0]) && /Plan B（备用方案）/.test(bkx.steps[0]) && bkx.steps[0].indexOf('「' + bkN[1].label + '」') >= 0 && /Plan A 与 Plan B 任一可用，即可满足对「/.test(bkx.steps.join('')) && !/即可保住下游目标/.test(bkx.steps.join('')) && /不要与 Plan A 落在同一故障分组/.test(bkx.steps.join('')) && /需要额外准备 1 个备用方案/.test(bkx.costNote), 'backup：用 Plan A / Plan B 说明二选一、任一可用即可，并提醒不要落在同一故障分组；costNote 如实注明需要额外准备备用方案');
  // —— 审查阻断项回归 ①：backup 的保证只到「X」这一层，不得越过下游目标的其他必要依赖 ——
  var andB = build(S.parseDSL('交付 <- X, Y [target]\nX [risk:high]\nY').graph, 'workflow'), andP = andB.sg.evaluated.filter(function (p) { return p.kind === 'backup' && p.node === 'X'; })[0];
  ok(!!andP, '前置：「交付 <- X, Y」能为 X 生成备用方案手术');
  if (andP) {
    var andX = X.explainSurgery(andB.c, andB.ev, andP, { domain: 'workflow' }), andS = andX.steps.join(''), andA = X.explainSurgery(andB.c, andB.ev, andP, { domain: 'workflow', lang: 'acad' }).steps.join(' ');
    var ac5 = andP.after.c, deadY = E.simulate(ac5, ['Y']).status, deadA = E.simulate(ac5, [andP.created[0]]).status;
    ok(deadY['交付'] === 'dead' && deadY[andP.created[1]] === 'ok' && deadA['交付'] === 'ok' && deadA.X === 'ok', '反例复现（引擎真实传播）：术后 Plan B 可用时，Y 失效仍让「交付」失败；而只有 Plan A 失效时 X 与「交付」都保住');
    ok(/任一可用，即可满足对「X」的依赖/.test(andS) && /能否保住，还要看它们的其他必要依赖是否正常/.test(andS) && /不替代其他依赖/.test(andS) && !/即可保住下游目标/.test(andS) && !/enough to keep the downstream/.test(andA) && /still depends on their other required dependencies/.test(andA), 'backup 行动清单：只承诺「任一方案可用即满足对 X 的依赖」，并明说下游目标还取决于其他必要依赖（通俗 / 学术两种文案一致）');
    ok(!/即可保住下游目标/.test(exp5) && !/enough to keep the downstream target/.test(exp5), 'explainer.js 源码里不再有「任一可用即可保住下游目标」的无条件说法');
  }
  // —— 审查阻断项回归 ③：logic / code 场景 Plan B 继承原分组 → 解释层按术后图真实分组如实披露 ——
  var grpB = build(S.parseDSL('目标 <- 中间 [target]\n中间 <- 来源 [risk:high] [group:甲组]\n来源 [group:甲组]').graph, 'logic'), grpP = grpB.sg.evaluated.filter(function (p) { return p.kind === 'backup' && p.node === '中间'; })[0];
  ok(!!grpP, '前置：logic 场景能为带分组的「中间」生成备用方案手术');
  if (grpP) {
    var gN = grpP.created.map(function (id) { return grpP.after.c.g.nodes[grpP.after.c.idx[id]]; }), gg = X.backupGroups(grpP);
    var gx = X.explainSurgery(grpB.c, grpB.ev, grpP, { domain: 'logic' }).steps.join(''), gxa = X.explainSurgery(grpB.c, grpB.ev, grpP, { domain: 'logic', lang: 'acad' }).steps.join(' ');
    var shock = E.shockGroups(grpP.after.c).filter(function (s) { return s.name === '甲组'; })[0];
    ok(gN[0].group === '甲组' && gN[1].group === '甲组' && gg.same === true && gg.a === '甲组' && !!shock && grpP.created.every(function (id) { return shock.members.indexOf(grpP.after.c.idx[id]) >= 0; }), '引擎红线不变：logic 场景 Plan A / Plan B 都继承原分组「甲组」，相关冲击的分组成员里同时包含两者（backupGroups 读到的是术后图真实分组）');
    ok(/Plan B 与 Plan A 仍在同一故障分组「甲组」/.test(gx) && /按“两者同组”计算/.test(gx) && /一次同组故障会让两套方案同时失效/.test(gx) && /Plan B 在这种故障下不起保护作用/.test(gx) && /不要与 Plan A 落在同一故障分组/.test(gx) && /把 Plan B 的分组改成/.test(gx) && /still in the same shock group as Plan A \("甲组"/.test(gxa), 'backup（同组）：行动清单明确提示当前模拟图里两套方案同组、相关冲击下会同时失效，以及落地与重算的做法');
    var wfG = X.backupGroups(bk), wfS = bkx.steps.join('');
    ok(wfG.same === false && wfG.b === '' && /当前模拟图里 Plan B 没有归入任何故障分组/.test(wfS) && /按“Plan B 独立于 Plan A 所在分组”计算/.test(wfS) && !/仍在同一故障分组/.test(wfS), 'backup（workflow 不同组）：如实写明当前模拟图按 Plan B 独立计算，不误报同组');
    var allSame = 0, allTold = 0;
    P.forEach(function (pr) { pr.views.forEach(function (v) { ['code', 'logic', 'workflow'].forEach(function (dom) { var x = build(S.parseDSL(v.dsl).graph, dom); x.sg.evaluated.forEach(function (p) { if (p.kind !== 'backup' || !X.backupGroups(p).same) return; allSame++; if (/仍在同一故障分组「/.test(X.explainSurgery(x.c, x.ev, p, { domain: dom }).steps.join(''))) allTold++; }); }); }); });
    ok(allSame > 0 && allTold === allSame, '内置案例全量：凡是术后 Plan A / Plan B 真实同组的备用方案（' + allSame + ' 台），行动清单全部披露同组及其影响');
  }
  // —— 审查阻断项回归 ②：偏好面板的 v1.3 兼容分支，兼容命中 ≠ 严格获证 ——
  var elP = P.filter(function (p) { return p.id === 'elements'; })[0], el5 = build(S.parseDSL(elP.views[0].dsl).graph, 'code'), elV = X.legacyView(el5.dg, el5.sg);
  var elHits = el5.sg.evaluated.filter(function (p) { return p.lossless && (p.kind === 'split' || p.kind === 'lazy_split' || p.kind === 'unbarrel'); });
  ok(el5.dg.contract === 'v1.3' && el5.dg.dominated === true && el5.dg.strictView.dominated === false && elHits.length > 0 && elHits.every(function (p) { return !p.strictLossless; }), '反例复现（《几何原本》code 场景）：v1.3 兼容口径 dominated = true，但命中的 ' + elHits.length + ' 台候选没有一台 strictLossless，严格口径 dominated = false');
  ok(elV.proven === false && elV.legacyOnly === true && elV.items.length === el5.dg.reasons.length && elV.items.every(function (it) { return it.state !== 'proven'; }) && elV.items.filter(function (it) { return it.type === 'coupling'; })[0].proven === 0, 'legacyView：上述情形判为「仅旧口径命中」（proven = false、legacyOnly = true），不存在任何 proven 条目');
  var wf13 = build(S.parseDSL(wfP.views[0].dsl).graph, 'code'), wfV = X.legacyView(wf13.dg, wf13.sg);
  ok(wf13.dg.contract === 'v1.3' && wfV.proven === true && wfV.legacyOnly === false && wfV.items.some(function (it) { return it.type === 'cycle' && it.state === 'proven' && it.proven > 0; }) && wf13.sg.evaluated.some(function (p) { return p.kind === 'cycle' && p.strictLossless; }), 'legacyView：确有严格获证的候选时（跨时区协作流程 code 场景的解除循环依赖）才判 proven');
  var mk = function (o) { return { reasons: o.r, dominated: true, contract: 'v1.3' }; };
  var synC = function (ps, ll) { return X.legacyView(mk({ r: [{ type: 'cycle', n: 1, lossless: ll }] }), { evaluated: ps }); };
  ok(synC([{ kind: 'cycle', lossless: true, strictLossless: false, certStatus: 'open' }], true).items[0].state === 'legacy' && synC([{ kind: 'cycle', lossless: true, strictLossless: false, certStatus: 'refuted', eyExact: { cmp: -1 } }], true).items[0].state === 'refuted' && synC([{ kind: 'cycle', lossless: true, strictLossless: false, eyExact: { cmp: -1 } }], true).proven === false && synC([{ kind: 'cycle', lossless: true, strictLossless: true }], true).items[0].state === 'proven' && synC([{ kind: 'cycle', lossless: false, strictLossless: false }], false).items[0].state === 'tradeoff' && synC([], true).items[0].state === 'legacy', 'legacyView（循环依赖）：旧口径命中但未决 → legacy；被精确 E[Y] 证伪 → refuted；严格获证 → proven；无无损切口 → tradeoff；查不到候选时保守按 legacy');
  var synK = X.legacyView(mk({ r: [{ type: 'coupling', n: 3 }, { type: 'redundancy', n: 1 }] }), { evaluated: [{ kind: 'split', lossless: true, strictLossless: false, certStatus: 'open' }, { kind: 'unbarrel', lossless: true, strictLossless: false, certStatus: 'refuted', eyExact: { cmp: -1 } }, { kind: 'lazy_split', lossless: true, strictLossless: false, certStatus: 'refuted' }] });
  ok(synK.proven === false && synK.items[0].state === 'legacy' && synK.items[0].unproven === 1 && synK.items[0].refuted === 2 && synK.items[0].exactRefuted === 1 && synK.items[1].state === 'note', 'legacyView（拆分类）：逐台区分未获证 / 已否定（含精确 E[Y] 证伪计数）；伪冗余恒为 note，不计入获证');
  var rp5 = app5.slice(app5.indexOf('function renderPref'), app5.indexOf('function capText')), v13 = rp5.slice(rp5.indexOf("d.contract === 'v1.3'"), rp5.indexOf('} else if (d.dominated) {'));
  ok(/var lv = X\.legacyView\(d, sg\)/.test(v13) && /lv\.proven \? 'dom' : 'par legacyhit'/.test(v13) && /lv\.proven \? L\('无损优化（含已获严格证明的项目）'/.test(v13) && /L\('旧口径命中（未获严格证明）'/.test(v13) && /没有一条获得严格证明/.test(v13) && !/<h4>' \+ L\('无损优化', /.test(v13) && /cycleReason\(r, it\.state\)/.test(v13) && /cycleReason\(r, lvOf\(r\)\.state\)/.test(v13) && !/cycleReason\(r\)/.test(v13) && /couplingStatus\(it\)/.test(v13), 'app.js renderPref（v1.3 兼容分支）：标题与样式由 legacyView 的严格核对结果决定，不再直接凭 d.dominated 显示「无损优化」；循环依赖与拆分类理由都带严格口径状态');
  var cr5 = app5.slice(app5.indexOf('function cycleReason'), app5.indexOf('function couplingStatus')), crP = cr5.slice(cr5.indexOf("state === 'proven'"), cr5.indexOf("state === 'legacy'")), crRest = cr5.slice(cr5.indexOf("state === 'legacy'"));
  ok(/function cycleReason\(r, state\)/.test(cr5) && /已获严格证明/.test(crP) && /各项核心指标都不退步/.test(crP) && !/已获严格证明：|已获证明：/.test(crRest) && /仅命中 v1\.3 兼容规则，尚未获得严格证明/.test(crRest) && /严格核验已否定它是无损优化/.test(crRest) && !/所以标着“无损优化”/.test(crRest), 'app.js cycleReason：只有 state = proven 才写「已获严格证明 / 各项核心指标都不退步」；旧口径命中与已否定各有如实措辞');
  var lgB = build(S.parseDSL('目标 <- 中间 [target]\n中间 <- 来源 [risk:high]\n来源').graph, 'logic').sg.evaluated.filter(function (p) { return p.kind === 'backup'; })[0];
  ok(lgB && /·原路$/.test(lgB.created[0]) && /·旁路$/.test(lgB.created[1]) && /（原路径）$/.test(lgB.after.c.g.nodes[lgB.after.c.idx[lgB.created[0]]].label) && /（Plan B 备用）$/.test(lgB.after.c.g.nodes[lgB.after.c.idx[lgB.created[1]]].label), 'backup（logic 场景）：id 仍是「X·原路 / X·旁路」，展示名为「X（原路径）/ X（Plan B 备用）」');
  var cy = seen.cycle, rdn = seen.redundancy, sp = seen.split, lz = seen.lazy_split, ub = seen.unbarrel;
  ok(cy && cy.p.cuts.every(function (ct, i) { return cy.ex.steps[i].indexOf('切断循环等待：「' + nameOf(cy.x.c, ct.to) + '」') === 0 && cy.ex.steps[i].indexOf('「' + nameOf(cy.x.c, ct.from) + '」') > 0 && /落地方式：(改为前置约定|接口解耦)/.test(cy.ex.steps[i]); }) && /循环依赖由 \d+ 处变为 \d+ 处/.test(cy.ex.impact), 'cycle：逐条列出切断哪条循环等待边及落地方式（前置约定 / 接口解耦），impact 写明循环依赖处数变化');
  ok(rdn && rdn.ex.problem.indexOf('都依赖同一前提「' + nameOf(rdn.x.c, rdn.p.dominator) + '」') > 0 && /共用同一前提/.test(rdn.ex.steps[0]) && (rdn.p.mode === 'rewire' ? rdn.ex.steps[1].indexOf('把分支「' + nameOf(rdn.x.c, rdn.p.branch) + '」改接到独立来源') === 0 : /新增一条完全不经过/.test(rdn.ex.steps[1])) && /需要额外准备/.test(rdn.ex.costNote), 'redundancy：写明哪几条分支共用同一前提「D」，以及具体把哪一条改接到独立来源');
  ok(sp && lz && [sp, lz].every(function (s) { return /拆成 \d+ 个互不影响的独立子目标/.test(s.ex.steps[0]) && s.p.created.every(function (id, n) { return s.ex.steps[1 + n].indexOf('「' + nameOf(s.p.after.c, id)) === 0 && /」只依赖：/.test(s.ex.steps[1 + n]); }) && s.ex.steps.length >= s.p.created.length + 2; }), 'split / lazy_split：列出拆成哪几个互不影响的独立子目标及各自依赖（每个子目标逐项核对，不因数量多而跳过）');
  ok(ub && /去掉中间汇总节点/.test(ub.ex.steps[0]) && ub.ex.steps.filter(function (s) { return /直接对接/.test(s) && s.indexOf('去掉') !== 0; }).length === Math.min(6, ub.p.consumers.length), 'unbarrel：写清去掉哪个中间汇总节点，并逐条列出下游直接对接的上游');
  // 超过 6 条改接 + OR 下游保持不变
  var bigDsl = ['# domain: workflow', '中转 <- 甲, 乙 [note:只负责转述甲和乙]'];
  for (var bi = 1; bi <= 8; bi++) bigDsl.push('下游' + bi + ' <- 中转 [via:中转=甲] [target]');
  bigDsl.push('备选结果 <- 中转, 丙 [or] [target]');
  var big = build(S.parseDSL(bigDsl.join('\n')).graph, 'workflow'), bigU = big.sg.evaluated.filter(function (p) { return p.kind === 'unhub'; })[0], bigX = bigU && X.explainSurgery(big.c, big.ev, bigU, { domain: 'workflow' });
  ok(bigU && bigU.consumers.length === 8 && bigU.kept.length === 1 && bigX.steps.filter(function (s) { return /^「下游\d」直接对接「甲」/.test(s); }).length === 6 && bigX.steps.some(function (s) { return /^…等共 8 条/.test(s); }) && bigX.steps.some(function (s) { return /「备选结果」.*满足其一即可.*保持不变/.test(s); }), 'unhub：改接超过 6 条时只列前 6 条并写「…等共 8 条」；OR 下游如实注明保持不变');
  ok(X.numbered(['甲', '乙', '丙']).join('|') === '① 甲|② 乙|③ 丙', 'numbered()：行动清单按 ①②③ 编号');

  // ② summarizeGraph
  var sum0 = X.summarizeGraph(wf.c, wf.ev, wf.dg, {}), top = wf.ev.blast.filter(function (b) { return b.attackable; })[0], w1 = wf.ev.curve.points[1];
  ok(sum0 === '共 ' + wf.c.T + ' 个目标 ｜ 最高风险节点：「' + nameOf(wf.c, top.id) + '」（失效将影响 ' + top.targets + '/' + wf.c.T + ' 个目标） ｜ 单点失效最低保留 ' + w1.surv + '/' + wf.c.T + '（' + (w1.w * 100).toFixed(1).replace(/\.0$/, '') + '%） ｜ 含 ' + wf.ev.metrics.sccCount + ' 处循环依赖' && wf.c.T === 3 && top.targets === 3, 'summarizeGraph（正常态）：' + sum0);
  var simW = E.simulate(wf.c, ['制作人']), sum1 = X.summarizeGraph(wf.c, wf.ev, wf.dg, { pulled: ['制作人'] });
  ok(sum1 === '已模拟失效 1 项 → 当前仍可达成 ' + simW.keptTargets.length + '/3 个目标（受影响：' + simW.lostTargets.map(function (id) { return nameOf(wf.c, id); }).join('、') + '）' && simW.lostTargets.length === 3, 'summarizeGraph（模拟失效态）：' + sum1);
  var eu = P.filter(function (p) { return p.id === 'euclid'; })[0] || P[0], euX = build(S.parseDSL(eu.views[0].dsl).graph, 'logic');
  var simE = E.simulate(euX.c, ['公设5']), sumE = X.summarizeGraph(euX.c, euX.ev, euX.dg, { pulled: ['公设5', '不存在的节点'] });
  ok(sumE.indexOf('已模拟失效 1 项 → 当前仍可达成 ' + simE.keptTargets.length + '/' + euX.c.T + ' 个目标（受影响：') === 0 && sumE.indexOf('等 ' + simE.lostTargets.length + ' 个') > 0 && simE.keptTargets.length === 29, 'summarizeGraph：《几何原本》模拟「公设5」失效 → ' + sumE + '（不存在的节点不计入已失效项数）');
  var safe = build(S.parseDSL('结果 <- 甲, 乙 [or] [target]').graph, 'logic'), sumS = X.summarizeGraph(safe.c, safe.ev, safe.dg, {});
  ok(sumS === '共 1 个目标 ｜ 无单点致命风险 ｜ 单点失效最低保留 1/1（100%）' && X.summarizeGraph(safe.c, safe.ev, safe.dg, { pulled: ['甲'] }) === '已模拟失效 1 项 → 当前仍可达成 1/1 个目标（暂无目标受影响）', 'summarizeGraph：没有任何单点能影响目标时写「无单点致命风险」；模拟失效但无目标受影响时如实说明');
  ok(/^\|T\| = 3 \| Top risk: "制作人"/.test(X.summarizeGraph(wf.c, wf.ev, wf.dg, { lang: 'acad' })), 'summarizeGraph：学术模式输出英文术语版本');

  // ③ buildPlainReport
  [[wfP.full, wf, 'workflow'], [eu.full, euX, 'logic']].forEach(function (t) {
    var rep = X.buildPlainReport(t[1].c, t[1].ev, t[1].sg, t[1].dg, { name: t[0], domain: t[2], mode: 'floor' }), tp = t[1].ev.blast.filter(function (b) { return b.attackable; })[0];
    var okRep = !BAD.test(rep) && rep.indexOf('《' + t[0] + '》逻辑结构分析报告') === 0 && ['一、图谱概况', '二、高风险节点 Top 3', '三、单点底线', '四、推荐的优化方案 Top 3（当前排序偏好：重保底稳定）', '五、适用边界'].every(function (h) { return rep.indexOf('\n' + h) > 0; }) &&
      rep.indexOf('1. 「' + nameOf(t[1].c, tp.id) + '」：失效将影响 ' + tp.targets + '/' + t[1].c.T + ' 个目标') > 0 && /单点失效后最低保留率：\d+\/\d+（[\d.]+%）/.test(rep) && (rep.match(/\n方案 \d：/g) || []).length === Math.min(3, t[1].sg.list.length) && t[1].sg.list.length >= 1 && /具体改法：\n    ① /.test(rep) && /改动效果：单点失效时最低保留目标/.test(rep) &&
      /—— 以可靠性理论与故障树分析为基础（配套研究笔记第 XVI–XXV 册）· Logic Auditor（逻辑审查器）$/.test(rep) && !/<[a-z]+[ >]/.test(rep) && rep.split('\n').length > 25;
    ok(okRep, 'buildPlainReport《' + t[0] + '》：' + rep.split('\n').length + ' 行纯文本，五个小节 + Top 3 方案的行动清单 + 落款齐全，不含 undefined / NaN / [object Object] / HTML 标签');
  });
  var repNull = X.buildPlainReport(wf.c, wf.ev, null, null, { name: '未算完' });
  ok(!BAD.test(repNull) && /优化方案尚未计算完成/.test(repNull), 'buildPlainReport：手术单尚未算完（surg = null）时如实说明，不报错');

  // ④ preferenceQuiz（研究笔记 XXII，r = 1）
  var Q = X.preferenceQuiz(), TITLE = { linear: '重整体效率', floor: '重保底稳定', adversarial: '重防最坏情况' };
  ok(Q.modes.join() === 'linear,floor,adversarial' && Q.r === 1 && Q.minQuestions === 3 && Q.maxQuestions === 5 && Q.questions.length >= 5 && Q.questions.every(function (q) { return q.text && q.a.text && q.b.text && q.a.modes.concat(q.b.modes).sort().join() === 'adversarial,floor,linear'; }), 'preferenceQuiz：题库 ' + Q.questions.length + ' 道二选一情景题，每题都把三种偏好分成互补的两边；容错 r = 1，最少 3 题、最多 5 题');
  var consistent = Q.modes.map(function (mo) { return Q.run(function (q) { return Q.truthful(q, mo); }); });
  ok(consistent.every(function (r, i) { return r && r.mode === Q.modes[i] && r.asked === 3 && r.inconsistent === false && r.note === '' && r.title === TITLE[r.mode] && r.explain.length > 8; }), 'preferenceQuiz：回答前后一致时 3 题直接锁定——' + consistent.map(function (r) { return r.mode + ' → ' + r.title; }).join('；'));
  var flips = [], unsure = [];
  Q.modes.forEach(function (mo) {
    for (var fi = 0; fi < 3; fi++) (function (fi) {
      flips.push({ mo: mo, r: Q.run(function (q, i) { var t = Q.truthful(q, mo); return i === fi ? (t === 'a' ? 'b' : 'a') : t; }) });
      unsure.push({ mo: mo, r: Q.run(function (q, i) { return i === fi ? 'unsure' : Q.truthful(q, mo); }) });
    })(fi);
  });
  ok(flips.length === 9 && flips.every(function (f) { return f.r.mode === f.mo && f.r.asked >= 4 && f.r.asked <= 5 && f.r.inconsistent === true && /检测到 1 处选择存在权衡波动，已通过追问确认最终倾向（依据研究笔记 XXII 容错识别原理）/.test(f.r.note); }), 'preferenceQuiz：前 3 题任意 1 题反选（3 种偏好 × 3 个位置 = 9 种情形）→ 自动追问，' + flips.map(function (f) { return f.r.asked; }).join('/') + ' 题内全部恢复正确偏好，并标注 inconsistent: true');
  ok(unsure.every(function (f) { return f.r.mode === f.mo && f.r.asked >= 4 && f.r.asked <= 5 && f.r.inconsistent === true && f.r.unsure === 1; }), 'preferenceQuiz：前 3 题任意 1 题选「说不准」（犹豫）→ 同样触发追问并恢复正确偏好');
  var lateFlip = Q.modes.every(function (mo) { var r = Q.run(function (q, i) { var t = Q.truthful(q, mo); return i === 0 || i === 3 ? (t === 'a' ? 'b' : 'a') : t; }); return r.asked >= 4 && r.asked <= 5 && r.inconsistent === true && Q.modes.indexOf(r.mode) >= 0; });
  var allSeq = 0, allOk = true, CH = ['a', 'b', 'unsure'];
  (function walk(st, depth) {
    var q = Q.next(st);
    if (!q) { allSeq++; var r = Q.result(st); if (!r || Q.modes.indexOf(r.mode) < 0 || r.asked < 3 || r.asked > 5 || r.asked !== st.answers.length || (r.asked === 3) === r.inconsistent) allOk = false; return; }
    if (depth >= 5 || Q.result(st) !== null) { allOk = false; return; }
    if (st.answers.some(function (a) { return a.id === q.id; })) allOk = false; // 不重复出同一道题
    CH.forEach(function (ch) { var before = JSON.stringify(st), nx = Q.answer(st, ch); if (JSON.stringify(st) !== before) allOk = false; walk(nx, depth + 1); });
  })(Q.start(), 0);
  ok(lateFlip && allOk && allSeq > 50, 'preferenceQuiz 状态机：穷举全部 ' + allSeq + ' 条作答路径（A / B / 说不准）——都在 3–5 题内结束并给出三种偏好之一、不重复出题、未答完时 result 为 null、answer() 不改动传入的状态（纯函数）；超出 r = 1 的两次反选也在 5 题内收口');
  ok(Q.questions.every(function (q) { return !/倒霉|最惨|白捡|搞|一锅端|塌|口味|心思/.test(q.text + q.a.text + q.b.text); }), 'preferenceQuiz：题面与选项用语平实，不含旧的口语化说法');

  // ⑤ 界面接线（源码检查）
  var undoSrc = app5.slice(app5.indexOf('function undoAdopt()'), app5.indexOf("$('undoBtn').onclick")), adoptSrc = app5.slice(app5.indexOf('function adopt(i)'), app5.indexOf('function undoAdopt()'));
  ok(/undoStack: \[\]/.test(app5) && /S\.undoStack\.push\(\{ graph: E\.cloneGraph\(S\.graph\), dsl: \$\('dsl'\)\.value, domain: S\.domain, title: S\.name, summary: summary/.test(adoptSrc) && adoptSrc.indexOf('S.undoStack.push') < adoptSrc.indexOf('setGraph(g'), 'app.js：adopt() 在换图之前把 { graph, dsl, domain, title, summary } 快照压入 S.undoStack');
  ok(/S\.undoStack\.pop\(\)/.test(undoSrc) && /invalidateSurgery\(\);/.test(undoSrc) && undoSrc.indexOf('invalidateSurgery()') < undoSrc.indexOf('setGraph(snap.graph') && /dsl: snap\.dsl/.test(undoSrc) && /domain: snap\.domain/.test(undoSrc) && /\$\('undoBtn'\)\.onclick = undoAdopt/.test(app5), 'app.js：undoAdopt() 弹出快照后先同步调用 invalidateSurgery()，再还原图谱与编辑器 DSL');
  ok(/function clearUndo\(\) \{ S\.undoStack = \[\]/.test(app5) && /S\.preset = pi;[^\n]*clearUndo\(\);/.test(app5) && /clearUndo\(\); \/\/ 重新扫描代码/.test(app5) && /'↩ 撤销 \(' \+ n \+ '\)'/.test(app5) && /b\.disabled = !n;/.test(app5), 'app.js：切换案例 / 重新扫描代码时清空撤销栈；按钮无历史时 disabled，有历史时显示步数「↩ 撤销 (n)」');
  ok(/本次改动说明/.test(app5) && /data-change-undo/.test(app5) && /↩ 撤销此次改动/.test(app5) && /data-change-close/.test(app5) && /id="changeCard"/.test(html5) && /id="undoBtn" disabled/.test(html5) && html5.indexOf('id="resetBtn"') < html5.indexOf('id="undoBtn"'), '界面：采纳后显示可关闭的「本次改动说明」卡片（含「↩ 撤销此次改动」「关闭」），工具栏「↺ 复原」旁有「↩ 撤销」');
  var crSrc = app5.slice(app5.indexOf('function copyReport()'), app5.indexOf("$('copyReport').onclick"));
  ok(/X\.buildPlainReport\(S\.c, S\.ev, S\.surg, S\.diag/.test(crSrc) && /navigator\.clipboard\.writeText\(text\)/.test(crSrc) && /document\.execCommand\('copy'\)/.test(crSrc) && /document\.createElement\('textarea'\)/.test(crSrc) && crSrc.indexOf('navigator.clipboard.writeText') > crSrc.indexOf('function fallback()') && /toast\(/.test(crSrc) && /id="copyReport"[^>]*>📋 复制分析报告</.test(html5), '界面：底部「📋 复制分析报告」优先 navigator.clipboard.writeText，失败时降级为隐藏 textarea + document.execCommand(\'copy\')，每条路径都有明确提示');
  ok(/🧭 ' \+ L\('帮我选偏好（3–5 题）'/.test(app5) && /id="quizBtn"/.test(app5) && /X\.preferenceQuiz\(\)/.test(app5) && /应用该偏好并重排方案/.test(app5) && /function applyQuiz\(mode\) \{[\s\S]{0,160}setMode\(mode\);/.test(app5) && /id="quizModal"/.test(html5), '界面：「偏好分析」顶部有「🧭 帮我选偏好（3–5 题）」入口，答完可「应用该偏好并重排方案」（同步调用 setMode(mode)）');
  ok(/X\.summarizeGraph\(c, shownEv\(\), S\.diag, \{ pulled: S\.pulled/.test(app5) && /explainHtml\(X\.explainSurgery\(c, base, p, \{ domain: S\.domain, lang: S\.lang\b/.test(app5), '界面：画布顶部状态栏输出一句话总览；每张手术单内置三步行动清单');
  ok(html5.indexOf('<script src="explainer.js"></script>') > html5.indexOf('<script src="scanner.js"></script>') && html5.indexOf('<script src="explainer.js"></script>') < html5.indexOf('<script src="app.js"></script>') && !/<script[^>]+src="https?:/.test(html5) && !/<link[^>]+href="https?:/.test(html5) && /window\.LAExplainer|root\.LAExplainer = API/.test(exp5) && /module\.exports = API/.test(exp5) && !/document\.|window\.document/.test(exp5), 'index.html 在 app.js 之前引入 explainer.js，仍然零外部脚本 / 样式；explainer.js 不碰 DOM，浏览器与 Node 共用');

  // ⑥ 平实词表：通俗模式不再出现旧说法，新说法就位
  var OLD = ['最倒霉', '最惨', '最怕出事', '结构透露的心思', '白捡', '稳赚不亏', '有得有失', '换口味', '兜圈子', '死结', '一锅端', '假双保险', '真双保险', '平时多保住', '绝不塌底', '专防要害', '抽积木', '看连累', '大白话', '陪葬', '大锅饭', '拍脑袋', '同一块砖',
    '连坐', '一起挂', '三种病', '纯亏', '不亏', '这头', '死保底线', '均衡保多', '抗定向打击', '爆炸半径', '抽掉', '多花工夫', '算准', '估出来', '塌方', '散架', '传话筒', '不靠估计', '点同时失效后', '个节点同时失效，', '恰好失效'];
  // explainer.js 里有一张「旧说法 → 平实说法」的映射表（只用于把 presets.js 的案例文案在显示时替换掉），扫描前剔除这张表本身
  var expScan = exp5.replace(/LEGACY-TERMS-BEGIN[\s\S]*?LEGACY-TERMS-END/, '');
  var left = [];
  ok(expScan.length < exp5.length - 200 && /var LEGACY_TERMS = \[/.test(exp5) && !/LEGACY_TERMS/.test(expScan.replace(/LEGACY_TERMS\.forEach/, '')), '平实词表：explainer.js 的旧词映射表有明确边界（LEGACY-TERMS-BEGIN / END），表外不再定义任何旧说法');
  [['app.js', app5], ['index.html', html5], ['explainer.js', expScan], ['README.md', readme5]].forEach(function (f) { OLD.forEach(function (w) { if (f[1].indexOf(w) >= 0) left.push(f[0] + '：' + w); }); });
  ok(left.length === 0, '平实词表：app.js / index.html / explainer.js / README.md（含正文与术语表）里不再出现 ' + OLD.length + ' 个旧说法' + (left.length ? '（残留：' + left.join('、') + '）' : ''));
  // 内置案例（presets.js 不在改动范围内）：所有会显示到界面上的文案，经 plainify() 之后同样不含旧说法；节点名一个都不会被改写
  var shown = [], cardsN = 0, eggErr = 0, renamed = 0;
  P.forEach(function (pr) {
    shown.push(pr.tag || '', pr.blurb || '', pr.full || '', pr.name || '');
    pr.views.forEach(function (v) {
      shown.push(v.name || '');
      S.parseDSL(v.dsl).graph.nodes.forEach(function (n) { if (X.plainify(n.id) !== n.id || X.plainify(n.label) !== n.label) renamed++; });
      v.eggs.forEach(function (e) {
        shown.push(e.label || '', e.tip || '');
        var st = eggApi(v.dsl), api = new Proxy(st.api, { get: function (o, k) { return k in o ? o[k] : function () { return {}; }; } });
        try { e.run(api); } catch (err) { eggErr++; }
        st.cards.forEach(function (cd) { cardsN++; shown.push(String(cd.title || ''), String(cd.html || '')); });
      });
    });
  });
  var rawHit = OLD.filter(function (w) { return shown.join('\n').indexOf(w) >= 0; }), plainHit = OLD.filter(function (w) { return X.plainify(shown.join('\n')).indexOf(w) >= 0; });
  ok(cardsN >= 10 && rawHit.length >= 5 && plainHit.length === 0 && renamed === 0 && X.plainify('去右侧「结构透露的心思」') === '去右侧「偏好分析」' && X.plainify(null) === '', '平实词表：内置案例的 ' + shown.length + ' 段展示文案（分类标签 / 简介 / 彩蛋按钮 / ' + cardsN + ' 张说明卡）原文含 ' + rawHit.length + ' 种旧说法，经 plainify() 显示后为 0 种' + (plainHit.length ? '（残留：' + plainHit.join('、') + '）' : '') + '；全部节点名保持原样');
  ok(/X\.plainify\(o\.title\)/.test(app5) && /X\.plainify\(o\.html\)/.test(app5) && /X\.plainify\(p\.blurb\)/.test(app5) && /X\.plainify\(q\.tag \|\| ''\)/.test(app5) && /X\.plainify\(e\.label\)/.test(app5) && /X\.plainify\(e\.tip\)/.test(app5), 'app.js：案例简介、分类标签、彩蛋按钮与说明卡在显示前统一经过 X.plainify()');
  var hasMeta5 = fs5.existsSync(path5.join(__dirname, 'meta.json')), metaSrc = hasMeta5 ? rd('meta.json') : '', preSrc = rd('presets.js');
  ok((!hasMeta5 || /亲手抽积木看连坐塌方/.test(metaSrc)) && /结构透露的心思/.test(preSrc) && /假双保险/.test(preSrc), '文件白名单：presets.js（及存在时的 meta.json）保持 v1.4 原文，本次迭代没有改动它们');
  var NEW = ['单点失效后最低保留率', '最坏情况保留曲线', '最大单点影响范围', '高风险节点排行', '偏好分析', '无损优化', '权衡方案', '循环依赖', '过度集中节点', '伪冗余（共用同一前提）', '备用冗余（满足其一即可）', '重整体效率', '重保底稳定', '重防最坏情况', '点击任意节点模拟失效，再点一次恢复'];
  var both = app5 + html5 + exp5, miss = NEW.filter(function (w) { return both.indexOf(w) < 0; });
  ok(miss.length === 0 && /data-plain="模拟失效 · 评估影响 · 优化结构"/.test(html5) && /data-plain="偏好分析"/.test(html5) && /linear: \{ p: '重整体效率'/.test(app5) && /floor: \{ p: '重保底稳定'/.test(app5) && /adversarial: \{ p: '重防最坏情况'/.test(app5), '平实词表：' + NEW.length + ' 个新说法全部出现在界面里' + (miss.length ? '（缺：' + miss.join('、') + '）' : '') + '；标语为「模拟失效 · 评估影响 · 优化结构」');
  ok(/Worst-Case Survival Curve W\(k\)/.test(app5) && /Strictly Dominated \(Lossless Improvement\)/.test(app5) && /Trade-off \(Non-Dominated\)/.test(app5) && /Shared-Dominator Pseudo-Redundancy/.test(app5) && /Inverse Preference Inference P\(G\)/.test(app5) && /Non-Trivial SCC \(Feedback Cycle\)/.test(app5), '学术模式的英文术语保持不变');
  ok(/以可靠性理论和故障树分析为基础/.test(html5) && /XVI–XXV/.test(html5) && /以可靠性理论和故障树分析为基础，具体推导见配套研究笔记第 XVI–XXV 册/.test(readme5) && /#+ v1\.5 更新/.test(readme5) && /explainer\.js/.test(readme5) && NEW.slice(0, 14).every(function (w) { return readme5.indexOf(w) >= 0; }), 'README 与「? 介绍」弹窗：以可靠性理论和故障树分析为基础，具体推导见配套研究笔记第 XVI–XXV 册，并说明 v1.5 的新功能与新词表');
  ok(/freshId\(m, X\.id \+ \(wf \? '·原岗' : '·原路'\)\), bakId = freshId\(m, X\.id \+ \(wf \? '·兜底' : '·旁路'\)\)/.test(eng5) && /label: X\.label \+ \(wf \? '（Plan A 原方案）' : '（原路径）'\)/.test(eng5) && /label: X\.label \+ '（Plan B 备用）'/.test(eng5), 'engine.js：buildBackup 只改展示 label，生成节点的内部 id 规则原封不动');

  // ⑦ 审查阻断项回归（v1.5）
  // P0 报告结论只转述严格诊断的状态，不越权下数学结论
  var OVER = /继续提高稳定性需要付出额外结构成本/, mk = function (o) { return Object.assign({ dominated: false, bounded: false, searchBounded: false, capped: false, partial: false, unresolved: 0, inadmissibleOpen: 0, bounds: { candidates: 5, capDropped: 0 } }, o); };
  var cl = function (o) { return X.conclusionLines(o).join('\n'); };
  var cSet = cl(mk({})), cUn = cl(mk({ bounded: true, unresolved: 2 })), cIn = cl(mk({ bounded: true, inadmissibleOpen: 1 })), cCap = cl(mk({ bounded: true, capped: true, searchBounded: true, bounds: { candidates: 5, capDropped: 3 } })), cPar = cl(mk({ bounded: true, partial: true })), cDom = cl(mk({ dominated: true })), cDomB = cl(mk({ dominated: true, bounded: true, unresolved: 1 })), cWrap = cl({ contract: 'v1.3', dominated: true, strictView: mk({ bounded: true, unresolved: 1 }) }), cNone = cl({ dominated: false });
  ok([cUn, cIn, cCap, cPar].every(function (s) { return /没有找到已获证明的无损优化；但这个结论并不完整/.test(s) && /既不能断定“不存在无损优化”，也不能断定“继续提高稳定性一定要付出额外成本”/.test(s) && !OVER.test(s); }) && /有 2 个候选方案既没有被证明无损，也没有被证明有损/.test(cUn) && /有 1 个“取消中转”方案因为缺少/.test(cIn) && /超出了评估上限，有 3 个候选没有生成或没有重算/.test(cCap) && /部分档位只是近似值/.test(cPar), '报告结论（P0）：unresolved / inadmissibleOpen / 候选截断 / 近似曲线任一成立时，只说「没有找到已获证明的无损优化、结论不完整」并写明原因，不断定必须增加成本');
  ok(/5 个候选方案都已有定论，其中没有无损优化/.test(cSet) && /不代表不存在其他无损的改法/.test(cSet) && /也不代表提高稳定性一定要增加结构成本——有的方案不增加结构，而是以另一项指标的退步来换取稳定/.test(cSet) && !OVER.test(cSet), '报告结论（P0）：候选全部结案且无无损方案时，结论限定在已评估的候选内，并说明「没有无损方案 ≠ 必须增加结构成本」');
  ok(/存在已获证明的无损优化/.test(cDom) && cDom.split('\n').length === 2 && /只有标注【无损优化】的方案获得了严格证明/.test(cDom) && !/补充说明/.test(cDom) && /补充说明：有 1 个候选方案既没有被证明无损/.test(cDomB) && /没有找到已获证明的无损优化/.test(cWrap) && !/存在已获证明/.test(cWrap) && /尚不确定/.test(cNone) && !OVER.test(cNone), '报告结论（P0）：v1.3 兼容诊断一律读取 strictView（兼容口径 dominated = true 而严格口径未获证时不说「存在无损优化」）；缺少严格诊断字段时明说尚不确定');
  var states = {}, repBad = 0, repN = 0;
  P.forEach(function (pr) { pr.views.forEach(function (v) { ['code', 'logic', 'workflow'].forEach(function (dom) {
    var x = build(S.parseDSL(v.dsl).graph, dom), sv = x.dg.strictView || x.dg, rep = X.buildPlainReport(x.c, x.ev, x.sg, x.dg, { name: pr.full, domain: dom });
    repN++; states[sv.dominated ? 'dom' : sv.bounded ? 'bounded' : 'settled'] = 1;
    var want = sv.dominated ? /结论：存在已获证明的无损优化/ : sv.bounded ? /但这个结论并不完整/ : /都已有定论，其中没有无损优化/;
    if (!want.test(rep) || OVER.test(rep) || BAD.test(rep) || /两点同时失效/.test(rep) || (!sv.dominated && /结论：存在/.test(rep)) || !/轮固定种子抽样的估算值，不是精确值/.test(rep)) repBad++;
    if (x.ev.curve.points[2] && !/至多两点失效后最低保留率：[^\n]*不是“恰好 2 个”/.test(rep)) repBad++;
    if (x.ev.curve.nonMonotone && x.ev.curve.points[2] && !/覆盖关系/.test(rep)) repBad++;
  }); }); });
  ok(repBad === 0 && states.dom && states.bounded && states.settled && repN >= 20, '报告（P0）：' + repN + ' 份真实报告（内置案例 × 三档场景，覆盖 已获证 / 结论不完整 / 全部结案 三种状态）的结论与 diagnoseStrict 的状态逐一对应；两点失效写作「至多两点」并注明不是「恰好 2 个」，平均保留率注明是抽样估算值');
  // P1 获证口径：报告列出的是按偏好排序的前三名，不等于已获证明的方案（混合名单 / 获证方案只在榜外）
  var OLDP = /上面列出的只是已经证明的部分/, pvPool = wf.sg.evaluated.slice(0, 4), pvMk = function (p, strict) { return Object.assign({}, p, { strictLossless: strict, twinOf: null }); };
  var pvDiag = mk({ dominated: true, bounded: true, unresolved: 1 }), pvRep = function (list, off) { return X.buildPlainReport(wf.c, wf.ev, { list: list, offList: off, evaluated: list.concat(off) }, pvDiag, { name: '获证口径', domain: 'workflow' }); };
  var pvMixL = [pvMk(pvPool[0], false), pvMk(pvPool[1], true), pvMk(pvPool[2], false)], pvMix = pvRep(pvMixL, []);
  var pvOffP = pvMk(pvPool[3], true), pvOff = pvRep([pvMk(pvPool[0], false), pvMk(pvPool[1], false), pvMk(pvPool[2], false)], [pvOffP]);
  var pvBoth = pvRep(pvMixL, [pvOffP]), pvAll = pvRep([pvMk(pvPool[0], true), pvMk(pvPool[1], true)], []), tagN = function (r) { return r.split('四、')[1].split('五、')[0].split('\n').filter(function (l) { return /^方案 \d+：.*【(?:无损优化|结构上无损，请先确认这条依赖能去掉)】$/.test(l); }).length; };
  var pvMarkRe = /【(?:无损优化|结构上无损，请先确认这条依赖能去掉)】(?:或【结构上无损，请先确认这条依赖能去掉】)?/;
  ok(pvPool.length === 4 && [pvMix, pvOff, pvBoth, pvAll].every(function (r) { return !OLDP.test(r) && !BAD.test(r) && /结论：存在已获证明的无损优化/.test(r) && /不等于已获证明的方案/.test(r) && /补充说明：有 1 个候选方案既没有被证明无损[^\n]*不一定只有目前发现的这些/.test(r); }) && !OLDP.test(exp5)
    && tagN(pvMix) === 1 && new RegExp('其中只有标注' + pvMarkRe.source + '的 1 个（方案 2）获得了严格证明；其余 2 个未获严格证明').test(pvMix) && !/名之外/.test(pvMix)
    && tagN(pvOff) === 0 && new RegExp('它们都没有标注' + pvMarkRe.source + '，均未获严格证明；已获证明的无损优化排在前 3 名之外，共 1 个（').test(pvOff) && pvOff.indexOf('共 1 个（' + X.surgeryTitle(pvOffP, { domain: 'workflow' }) + '）') > 0
    && tagN(pvBoth) === 1 && /（方案 2）获得了严格证明；其余 2 个未获严格证明[^\n]*另有已获证明的无损优化排在前 3 名之外，共 1 个/.test(pvBoth)
    && tagN(pvAll) === 2 && new RegExp('这 2 个方案都标注了' + pvMarkRe.source + '、均已获严格证明').test(pvAll),
    '获证口径（P1）：dominated 且搜索 / 证明受限时，报告不再把前三名统称为「已经证明的部分」——混合名单逐一点名获证方案与未获证方案；获证方案只在榜外时明说前三名均未获证、获证方案在前三名之外并列出名称');
  var pvReal = 0, pvRealBad = 0;
  P.forEach(function (pr) { pr.views.forEach(function (v) { ['code', 'logic', 'workflow'].forEach(function (dom) {
    var x = build(S.parseDSL(v.dsl).graph, dom), sv = x.dg.strictView || x.dg; if (!sv.dominated) return;
    var rep = X.buildPlainReport(x.c, x.ev, x.sg, x.dg, { name: pr.full, domain: dom }), rawTop = x.sg.list.slice(0, 3);
    var folded = [];
    if (dom !== 'code') rawTop.forEach(function (q) { if (q.kind === 'cycle' && q.altCuts && q.altCuts.length) folded = folded.concat(q.altCuts); });
    var top = folded.length ? rawTop.filter(function (q) { return !(q.kind === 'cycle' && folded.indexOf(q) >= 0); }) : rawTop;
    var nP = top.filter(function (p) { return p.strictLossless; }).length, nOut = (x.sg.offList || []).filter(function (p) { return p.strictLossless && top.indexOf(p) < 0 && !p.twinOf; }).length;
    pvReal++;
    var want = nP === top.length ? /均已获严格证明/ : nP ? new RegExp('其中只有标注' + pvMarkRe.source + '的 ' + nP + ' 个（方案 [\\d、]+）获得了严格证明；其余 ' + (top.length - nP) + ' 个未获严格证明') : new RegExp('它们都没有标注' + pvMarkRe.source + '，均未获严格证明');
    if (OLDP.test(rep) || !want.test(rep) || tagN(rep) !== nP || (nOut > 0) !== /名之外，共 \d+ 个/.test(rep) || (nOut > 0 && rep.indexOf('名之外，共 ' + nOut + ' 个') < 0)) pvRealBad++;
  }); }); });
  ok(pvReal > 0 && pvRealBad === 0, '获证口径（P1）：' + pvReal + ' 份「存在已获证明的无损优化」的真实报告里，点名的获证方案数与方案标题上的严格无损标注数、引擎的 strictLossless 逐一相符，榜外获证方案数如实写出');
  ok(/\| 备用冗余（满足其一即可） \| 多个可选来源，任一可用即可；是否相互独立需另行检查/.test(readme5) && !/多条相互独立的来源，任一可用即可/.test(readme5 + html5 + app5 + exp5) && (function () { var fr = build(S.parseDSL('A <- 公共源, 甲\nB <- 公共源, 乙\n交付 <- A, B [or] [target]\n公共源\n甲\n乙').graph, 'logic'); return E.simulate(fr.c, ['公共源']).lostTargets.length === 1 && E.simulate(fr.c, ['甲']).lostTargets.length === 0; })(), 'README 术语表（P1）：OR 门写作「多个可选来源，任一可用即可；是否相互独立需另行检查」——伪冗余反例里交付为 OR，但公共源一倒两路齐断，来源独立不是 OR 门的固有性质');
  // P0 W(k) = 至多 k 个节点失效
  var wkBad = [/个节点同时失效，最少/, /点同时失效后最低保留率/, /恰好失效/, /同时失效 k 个节点/, /同时失效数量 k/].filter(function (re) { return re.test(app5) || re.test(html5) || re.test(expScan); });
  ok(wkBad.length === 0 && /'至多 ' \+ k \+ ' 点失效后最低保留率'/.test(app5) && /L\('至多 ', 'W\('\)/.test(app5) && /失效数量上限 k/.test(app5) && /k 是上限，不是“恰好 k 个”/.test(app5) && /至多 k 个节点失效时（k 是上限，不是“恰好 k 个”/.test(html5) && /至多 k 个节点\*\*失效时（k 是上限，不是“恰好 k 个”/.test(readme5) && /至多 k 个最关键的节点失效/.test(app5) && /至多 k 个最关键的节点失效/.test(exp5), 'W(k) 的通俗解释（P0）：体检说明、kInfo()、wkName()、偏好说明、介绍弹窗、README 与报告一律写「至多 k 个节点失效」，不再写成恰好 k 个同时失效');
  // P1 循环依赖：强连通分量 ≠ 共同失效集合（审查给出的反例）
  var cyc = build(S.parseDSL('A <- B, X [or]\nB <- A\n交付 <- A [target]\nX').graph, 'logic'), cycSim = E.simulate(cyc.c, ['B']);
  var cycEx = cyc.sg.evaluated.filter(function (p) { return p.kind === 'cycle'; }).map(function (p) { return [p, X.explainSurgery(cyc.c, cyc.ev, p, { domain: 'logic' }), X.explainSurgery(cyc.c, cyc.ev, p, { domain: 'logic', lang: 'acad' })]; });
  var cycRep = X.buildPlainReport(cyc.c, cyc.ev, cyc.sg, cyc.dg, { name: '反例' }), CYC_BAD = /同一循环里的节点会全部失效|整个环都会失效|任意一个失效|whole cycle down|fail as one unit/;
  ok(cycSim.lostTargets.length === 0 && cyc.c.inCycle[cyc.c.idx.A] && cyc.c.inCycle[cyc.c.idx.B] && cycEx.length >= 1 && cycEx.every(function (e) { return !CYC_BAD.test(JSON.stringify(e[1]) + JSON.stringify(e[2])) && /不一定受影响/.test(e[1].problem) && /以模拟结果为准/.test(e[1].problem) && e[1].problem.indexOf('「' + e[0].cuts[0].to + '」单独失效将影响 ' + E.simulate(cyc.c, [e[0].cuts[0].to]).lostTargets.length + '/1 个目标') > 0; }) && !CYC_BAD.test(cycRep) && !CYC_BAD.test(app5) && !CYC_BAD.test(exp5) && /备用来源的节点不一定受影响/.test(app5), '循环依赖（P1）：反例 A <- B, X [or] / B <- A / 交付 <- A——单独移除 B 时交付仍成立；行动清单、报告与界面都不再断言「环上一处失效整个环都失效」，影响数字取自模拟');
  // P1 OR 下游：强依赖下游与备用通道下游分开说明，第一步不再要求拆除仍被使用的中转节点
  ok(bigX && bigU.hubRemoved === false && bigU.after.c.idx['中转'] != null && /^只调整强依赖下游，中间转发节点「中转」本身保留、不要撤掉/.test(bigX.steps[0]) && /「备选结果」仍把它当作备用通道/.test(bigX.steps[0]) && !bigX.steps.some(function (s) { return /^去掉/.test(s) || /撤掉「中转」这个节点/.test(s); }) && /不要拆除/.test(bigX.steps[bigX.steps.length - 1]) && /其中 8 个下游只能经它取得（强依赖），另有 1 个下游（「备选结果」）只把它当作备用通道之一/.test(bigX.problem) && /传给这 8 个强依赖下游（有其他备用通道的下游不一定受影响）/.test(bigX.problem) && !/传给所有下游/.test(bigX.problem + exp5), 'unhub / unbarrel（P1）：有 OR 下游时，problem 分开写强依赖下游与备用通道下游，第一步写明中转节点本身保留，全文不出现「传给所有下游」或撤掉该节点的指令');
  ok(uhx && /其中 \d+ 个下游只能经它取得（强依赖）。/.test(uhx.problem) && !/备用通道/.test(uhx.problem), 'unhub（P1）：没有 OR 下游时不提备用通道，仍按「去掉中转 → 逐条改接 → 撤掉节点」说明');
  // P1 拆分清单完整：子目标与各自依赖都不截断
  var spDsl = ['# domain: logic'], spDeps = [];
  for (var sg1 = 1; sg1 <= 8; sg1++) for (var sj = 1; sj <= (sg1 === 1 ? 7 : 2); sj++) { spDsl.push('件' + sg1 + '_' + sj + ' [group:组' + sg1 + ']'); spDeps.push('件' + sg1 + '_' + sj); }
  spDsl.push('总入口 <- ' + spDeps.join(', ') + ' [target]');
  var spB = build(S.parseDSL(spDsl.join('\n')).graph, 'logic'), spP = spB.sg.evaluated.filter(function (p) { return p.kind === 'split'; })[0], spX = spP && X.explainSurgery(spB.c, spB.ev, spP, { domain: 'logic' });
  var fullList = function (c0, p, ex) { var heads = {}; return p.created.every(function (id, n) { var a = p.after.c, k = a.idx[id], line = ex.steps[1 + n] || '', head = line.split('只依赖：')[0]; if (heads[head]) return false; heads[head] = 1; return line.indexOf('「' + a.g.nodes[k].label) === 0 && /」只依赖：/.test(line) && a.deps[k].every(function (d) { return line.indexOf('「' + a.g.nodes[d].label + '」', head.length) > 0; }); }); }; // 第 n 个子目标对应第 n+1 步；步骤开头互不相同（同名子目标带序号）
  ok(spP && spP.created.length === 8 && spX.steps.length === 10 && fullList(spB.c, spP, spX) && spX.steps[1].split('「件1_').length - 1 === 7 && !/…|等 \d+ 个|等共/.test(spX.steps.join('')) && spP.groups.every(function (g) { return spX.problem.indexOf(g) > 0; }), 'split（P1）：8 个子目标、其中一个有 7 项依赖的大型拆分——8 个子目标与各自的全部依赖逐条列出，没有任何截断');
  var splitAll = 0, splitMiss = 0;
  P.forEach(function (pr) { pr.views.forEach(function (v) { ['code', 'logic'].forEach(function (dom) { var x = build(S.parseDSL(v.dsl).graph, dom); x.sg.evaluated.forEach(function (p) { if (p.kind !== 'split' && p.kind !== 'lazy_split') return; splitAll++; if (!fullList(x.c, p, X.explainSurgery(x.c, x.ev, p, { domain: dom }))) splitMiss++; }); }); }); });
  var splitSrc = exp5.slice(exp5.indexOf("} else if (p.kind === 'split' || p.kind === 'lazy_split') {"), exp5.indexOf("} else if (p.kind === 'backup') {"));
  ok(splitAll >= 4 && splitMiss === 0 && splitSrc.length > 200 && !/\.slice\(|listNames\(/.test(splitSrc), 'split / lazy_split（P1）：内置案例里全部 ' + splitAll + ' 台拆分方案的每个子目标、每项依赖都出现在行动清单里（展示名相同的子目标按序号区分）；该分支源码不含任何 slice / listNames 截断');
  // P1 目标口径与估算精度如实披露
  var tc = null;
  P.forEach(function (pr) { pr.views.forEach(function (v) { if (tc) return; var x = build(S.parseDSL(v.dsl).graph, 'code'); x.sg.evaluated.forEach(function (p) { if (!tc && p.after.c.T !== x.c.T) tc = { x: x, p: p }; }); }); });
  var tcX = tc && X.explainSurgery(tc.x.c, tc.x.ev, tc.p, { domain: 'code' }), tb = tc && tc.x.ev.curve.points[1], ta = tc && tc.p.after.curve.points[1];
  ok(tc && tcX.impact.indexOf('由 ' + tb.surv + '/' + tc.x.c.T + '（') > 0 && tcX.impact.indexOf('变为 ' + ta.surv + '/' + tc.p.after.c.T + '（') > 0 && /目标数由 \d+ 个变为 \d+ 个（原目标被拆成独立子目标），前后两个分数的分母不是同一批目标/.test(tcX.impact) && !/单点失效时最低保留目标保持/.test(tcX.impact), '目标口径（P1）：拆分改变目标总数时（' + (tc ? tc.x.c.T + ' → ' + tc.p.after.c.T : '?') + '），impact 写出前后两个分数并注明分母不是同一批目标');
  // 比例相等但目标数不同的情形（如 0/48 → 0/49）：不得把旧分数写成「保持不变」
  var eqEv = tc && Object.assign({}, tc.x.ev, { curve: Object.assign({}, tc.x.ev.curve, { points: [tc.x.ev.curve.points[0], Object.assign({}, tb, { surv: 0, w: 0 })] }) });
  var eqP = tc && Object.assign({}, tc.p, { after: Object.assign({}, tc.p.after, { curve: Object.assign({}, tc.p.after.curve, { points: [tc.p.after.curve.points[0], Object.assign({}, ta, { surv: 0, w: 0 })] }) }) });
  var eqI = tc && X.explainSurgery(tc.x.c, eqEv, eqP, { domain: 'code' }).impact;
  ok(tc && eqI.indexOf('由 0/' + tc.x.c.T + '（0%）变为 0/' + tc.p.after.c.T + '（0%），比例相同') > 0 && !/保持 0\/\d+（0%）不变/.test(eqI) && /分母不是同一批目标/.test(eqI), '目标口径（P1）：比例相等但目标数不同（0/' + (tc ? tc.x.c.T : '?') + ' → 0/' + (tc ? tc.p.after.c.T : '?') + '）时写「比例相同」并给出两个分数，不把旧分数写成「保持不变」');
  var eyBad = 0, eyEst = 0, eyExactN = 0;
  P.forEach(function (pr) { pr.views.forEach(function (v) { ['code', 'logic', 'workflow'].forEach(function (dom) { var x = build(S.parseDSL(v.dsl).graph, dom); x.sg.evaluated.forEach(function (p) { var im = X.explainSurgery(x.c, x.ev, p, { domain: dom }).impact; if (!/平均保留率/.test(im)) return; var est = /平均保留率（1500 轮固定种子抽样的估算值）由约 /.test(im), exa = /平均保留率（逐情形精确计算）由 /.test(im); if (est) eyEst++; if (exa) eyExactN++; if (est === exa || (exa && !p.eyExact)) eyBad++; }); }); }); });
  ok(eyBad === 0 && eyEst > 0 && X.EY_SAMPLES === 1500 && Math.abs(E.expectedSurvival(wf.c, 1500) - E.expectedSurvival(wf.c)) === 0, '估算精度（P1）：impact 里的平均保留率逐条注明来源——抽样估算 ' + eyEst + ' 条、引擎逐情形精确值 ' + eyExactN + ' 条（EY_SAMPLES 与引擎默认的 1500 轮一致）');
  var approxEv = Object.assign({}, wf.ev, { curve: Object.assign({}, wf.ev.curve, { points: wf.ev.curve.points.map(function (pt, k) { return k ? Object.assign({}, pt, { exact: false }) : pt; }) }) });
  var approxRep = X.buildPlainReport(wf.c, approxEv, wf.sg, wf.dg, { name: '近似', domain: 'workflow' });
  ok(/单点失效后最低保留率：\d+\/\d+（[\d.]+%）（近似值，真实值不会更高）/.test(approxRep) && /至多两点失效后最低保留率：[^\n]*此项为近似值/.test(approxRep) && /以上最低保留数为近似值/.test(approxRep) && /数字口径：/.test(approxRep), '估算精度（P1）：曲线档位只是近似上界时，报告与 impact 都标注「近似值」，适用边界里写明数字口径');
  ok(!/不靠估计/.test(html5 + readme5 + app5) && /拆分类方案会把一个目标拆成几个子目标，目标总数随之变化/.test(html5) && /1500 轮固定种子抽样的估算值/.test(html5) && /目标总数随之变化/.test(readme5) && /这是估算值，不是精确值/.test(app5), '披露（P1）：介绍弹窗与 README 不再宣称「同一批目标、数字不靠估计」，改为分别说明目标集变化、精确值与估算值');
  ok(!/想更稳就得多花/.test(app5) && /这不代表提高稳定性一定要付出代价——候选之外的改法没有评估过/.test(app5), '界面诊断文案（P0 同源）：「偏好分析」里未发现无损优化时，同样不再断言想更稳就必须增加成本');
  // 审查收口回归：cycleReason 学术文案覆盖 monotone 与 exhaustive enumeration；verdictOf / impactOf 如实区分 open / inadmissible / 需新增结构 / 近似上界偏低
  ok(/monotone edge deletion or exhaustive enumeration/.test(crP) && !/\(monotone edge deletion on a pinned target set\)/.test(crP), 'app.js cycleReason：学术文案如实涵盖单调定理与穷举枚举两类无损证明，不再把所有已获证解环硬写为单调剪边');
  ok(X.verdictOf({ strictLossless: true }) === '无损优化' && X.verdictOf({ strictLossless: true }, { lang: 'acad' }) === 'Lossless improvement' &&
    X.verdictOf({ strictLossless: false, certStatus: 'open', certGap: 'expected' }) === '尚未获证（待核验）' && X.verdictOf({ strictLossless: false, certStatus: 'open', certGap: 'expected' }, { lang: 'acad' }) === 'Unresolved (not yet proven)' &&
    X.verdictOf({ strictLossless: false, certStatus: 'inadmissible', certGap: 'evidence' }) === '不适用（缺少仅转发依据）' &&
    X.verdictOf({ strictLossless: false, certStatus: 'refuted', reliabilityLossless: true, costNoWorse: false }) === '权衡方案（需新增结构）' &&
    X.verdictOf({ strictLossless: false, certStatus: 'refuted', meanOnly: true, rootFix: false }) === '仅改善平均表现' &&
    X.verdictOf({ strictLossless: false, certStatus: 'refuted', certGap: 'curve' }) === '权衡方案', 'explainer.js verdictOf：严格区分无损优化 / 尚未获证（open）/ 不适用（inadmissible）/ 权衡方案（需新增结构）/ 仅改善平均表现 / 权衡方案');
  var openP = Object.assign({}, uh, { strictLossless: false, reliabilityLossless: false, costNoWorse: true, certStatus: 'open', certGap: 'expected', cmp: { worse: false, better: true, noWorse: true }, eyExact: null });
  var openEx = X.explainSurgery(wf.c, wf.ev, openP, { domain: 'workflow' }), openEa = X.explainSurgery(wf.c, wf.ev, openP, { domain: 'workflow', lang: 'acad' });
  ok(openEx.verdict === '尚未获证（待核验）' && /尚未获得严格证明/.test(openEx.impact) && /既未证明无损也未证实退步/.test(openEx.impact) && !/权衡方案/.test(openEx.impact) && /neither proven lossless nor refuted/.test(openEa.impact), 'explainer.js impactOf（open 候选）：不误判为权衡方案，中英文均明示既未证明无损也未证实退步');
  var approxBase = Object.assign({}, wf.ev, { curve: Object.assign({}, wf.ev.curve, { anyApprox: true, points: wf.ev.curve.points.map(function (pt, k) { return k ? Object.assign({}, pt, { exact: false, w: 0.8, surv: 2 }) : pt; }) }) });
  var approxAfter = Object.assign({}, uh.after, { curve: Object.assign({}, uh.after.curve, { anyApprox: true, points: uh.after.curve.points.map(function (pt, k) { return k ? Object.assign({}, pt, { exact: false, w: 0.5, surv: 1 }) : pt; }) }) });
  var approxOpenP = Object.assign({}, uh, { strictLossless: false, reliabilityLossless: false, costNoWorse: true, certStatus: 'open', certGap: 'curve', cmp: { worse: true, better: false, noWorse: false }, eyExact: null, after: approxAfter });
  var approxEx = X.explainSurgery(wf.c, approxBase, approxOpenP, { domain: 'workflow' }), approxEa = X.explainSurgery(wf.c, approxBase, approxOpenP, { domain: 'workflow', lang: 'acad' });
  ok(/近似上界显示部分档位偏低（受图规模估算限制，不构成严格退步证明）/.test(approxEx.impact) && !/经精确核验有指标变差/.test(approxEx.impact) && !/权衡方案/.test(approxEx.impact) && /not a strict proof of degradation/.test(approxEa.impact), 'explainer.js impactOf（启发式近似上界偏低）：绝不把两条近似上界的高低差当成严格退步证明');
  var exactRefP = Object.assign({}, uh, { strictLossless: false, reliabilityLossless: false, costNoWorse: true, certStatus: 'refuted', certGap: 'curve', cmp: { worse: true, better: false, noWorse: false }, eyExact: null, after: approxAfter });
  var exactRefEx = X.explainSurgery(wf.c, Object.assign({}, wf.ev, { curve: Object.assign({}, wf.ev.curve, { points: wf.ev.curve.points.map(function (pt, k) { return k ? Object.assign({}, pt, { exact: true, w: 0.8, surv: 2 }) : pt; }) }) }), exactRefP, { domain: 'workflow' });
  ok(exactRefEx.verdict === '权衡方案' && /经精确核验有指标变差/.test(exactRefEx.impact), 'explainer.js impactOf（术前精确档位高于术后上界）：严格证伪时明确写入「经精确核验有指标变差」');
})();

console.log('v1.4 · 自测单文件');
var fsb = require('fs'), pathb = require('path'), selfSrc = fsb.readFileSync(__filename, 'utf8'), readme = fsb.readFileSync(pathb.join(__dirname, 'README.md'), 'utf8');
ok(!fsb.existsSync(pathb.join(__dirname, 'selftest.v13-baseline.js')) && !/spawnSync|child_process/.test(selfSrc.replace(/ok\(.*$/gm, '')) && fsb.readdirSync(__dirname).filter(function (f) { return /^selftest.*\.js$/.test(f); }).join() === 'selftest.js', 'v1.0–v1.5 全部断言都在 selftest.js 单文件内直接执行：不存在 selftest.v13-baseline.js，也不派生子进程回放别的文件');
ok(!/兼容性例外/.test(readme) && !/EX-[1-4]/.test(readme) && !/v13-baseline/.test(readme), 'README 不登记任何「兼容性例外」，也不再引用已删除的基线文件');

console.log('v1.6 · 保权入口拆分（研究笔记 XXV）/ 默认严格证明口径');
(function () {
  var X = require('./explainer.js'), fs6 = require('fs'), path6 = require('path');
  var rd = function (f) { return fs6.readFileSync(path6.join(__dirname, f), 'utf8'); };
  var N = function (id, deps, o) { var n = { id: id, deps: deps || [] }; Object.keys(o || {}).forEach(function (k) { n[k] = o[k]; }); return n; };
  var WS = function (pre, post, node, created, opts) { return E.weightedSplit(E.compile({ nodes: pre }), { node: node, created: created, graph: { nodes: post } }, opts); };
  var TG = { target: true };
  // 独立的暴力核验器（不走引擎的保权代码）：对全部「至多 k 个可打击节点」的攻击集合逐个模拟，取保权得分的最小值（整数，已乘 m）
  var bruteWorst = function (g, weightOf, k) {
    var c = E.compile(g), A = c.attackable.map(function (i) { return c.g.nodes[i].id; }), best = Infinity;
    for (var mask = 0; mask < (1 << A.length); mask++) {
      var set = [], b = 0, s = 0;
      for (b = 0; b < A.length; b++) if (mask & (1 << b)) set.push(A[b]);
      if (set.length > k) continue;
      E.simulate(c, set).keptTargets.forEach(function (t) { s += weightOf(t); });
      if (s < best) best = s;
    }
    return best;
  };
  var foldHolds = function (pre, post, created) {
    var m = created.length, kmax = post.length;
    for (var k = 0; k <= kmax; k++) if (bruteWorst({ nodes: post }, function (t) { return created.indexOf(t) >= 0 ? 1 : m; }, k) < m * bruteWorst({ nodes: pre }, function () { return 1; }, k)) return false;
    return true;
  };

  // ① 等权漂移反例：|T| = 2，拆分后等权 W(1) 1/2 → 1/3，等权 E[Y] 也下降；保权口径下底线与均值都不变
  var pre1 = [N('a'), N('v', [], TG), N('u', ['a'], TG)], post1 = [N('a'), N('v', [], TG), N('i', ['a'], TG), N('j', ['a'], TG)];
  var c1 = E.compile({ nodes: pre1 }), c1b = E.compile({ nodes: post1 }), w1 = WS(pre1, post1, 'u', ['i', 'j']);
  var q1 = E.expectedExactQ(c1), q1b = E.expectedExactQ(c1b);
  ok(E.wCurve(c1).points[1].surv === 1 && c1.T === 2 && E.wCurve(c1b).points[1].surv === 1 && c1b.T === 3 && E.cmpQ(q1b, q1) < 0, '① 等权漂移反例：等权口径下 W(1) 由 1/2 变为 1/3、E[Y] 精确值由 ' + q1.value + ' 降至 ' + q1b.value.toFixed(4) + '（纯属目标数由 2 变 3 的分母漂移）');
  ok(w1 && w1.curveProven === true && w1.curveProof === 'folding' && w1.curveGap === '' && w1.w1Before.num === 1 && w1.w1Before.den === 2 && w1.w1After.num === 2 && w1.w1After.den === 4 && w1.w1Before.value === 0.5 && w1.w1After.value === 0.5 && w1.w1Exact === true && w1.w1Improved === false && w1.eyExact.cmp === 0 && w1.eyExact.before === 0.95 && w1.eyExact.after === 0.95 && w1.status === 'certified' && foldHolds(pre1, post1, ['i', 'j']), '① 同一拆分按保权口径：折叠定理获证，W_wt(1) = 1/2 → 2/4（不降），保权 E_wt[Y] 精确值 95% → 95%（恰好相等），暴力枚举全部预算交叉核验通过');
  ok(w1.m === 2 && w1.addedNodes === 1 && w1.totalWeight === 2 && w1.subWeight.num === 1 && w1.subWeight.den === 2 && w1.node === 'u' && w1.created.join() === 'i,j', '保权权重定义：其余目标权重 1，每个子入口 1/m，总权重保持 |T|（m = 2，|T| = 2，新增 +1 节点）');

  // ② 纯终端入口：折叠定理 + 期望线性性 → certified；但新增节点，绝不发 strictLossless
  var run = function (nodes, dom, o) { var c = E.compile({ nodes: nodes }), ev = E.evaluate(c, { correlated: !!(o && o.correlated) }), opts = { domain: dom, strict: true }; Object.keys(o || {}).forEach(function (k) { opts[k] = o[k]; }); var sg = E.surgeries(c, ev, 'linear', 1, opts); return { c: c, ev: ev, sg: sg, dg: E.diagnose(ev, sg), json: JSON.stringify(sg) }; };
  var pick = function (r, kind) { return r.sg.evaluated.filter(function (p) { return p.kind === kind; })[0]; };
  var rT = run([N('a', [], { group: 'g1' }), N('b', [], { group: 'g1' }), N('c', [], { group: 'g2' }), N('u', ['a', 'b', 'c'], TG), N('w', ['c'], TG)], 'logic'), pT = pick(rT, 'split'), wT = pT && pT.weightedSplit;
  ok(!!wT && wT.terminal === true && wT.status === 'certified' && wT.curveProven === true && wT.curveProof === 'folding' && wT.eyStatus === 'proven' && wT.eyProof === 'terminal-linearity' && wT.eyExact && wT.eyExact.cmp > 0 && wT.w1Improved === true && wT.w1Before.num === 0 && wT.w1After.num === 1 && wT.w1After.den === 4, '② 纯终端入口保权拆分（引擎生成的 split）：terminal = true → status = certified，curveProof = folding，eyProof = terminal-linearity；W_wt(1) 0 → 1/4');
  ok(pT.strictLossless === false && pT.lossless === false && pT.dNodes === 1 && pT.costNoWorse === false && pT.certStatus === 'refuted' && pT.certGap === 'cost', '② 严格成本红线不变：保权获证的拆分 dNodes = +1，costNoWorse = false，strictLossless / lossless 均为 false（certStatus 仍是 refuted / cost）');
  var rL = run([N('m1'), N('m2'), N('m3'), N('m4'), N('app', ['m1', 'm2', 'm3', 'm4'], TG), N('cli', ['m1'], TG)], 'code'), pL = pick(rL, 'lazy_split'), wL = pL && pL.weightedSplit;
  ok(!!wL && wL.m === 4 && wL.addedNodes === 3 && wL.status === 'certified' && wL.eyProof === 'terminal-linearity' && wL.w1After.num === 3 && wL.w1After.den === 8 && pL.strictLossless === false && pL.dNodes === 3, '② 入口改为按需加载（引擎生成的 lazy_split，m = 4）：保权获证，W_wt(1) 0 → 3/8，新增 +3 节点，不发 strictLossless');

  // ③ 下游合取期望反例：u <- a, b [target]；v <- u [target]；拆分后 v <- i, j
  var pre3 = [N('a'), N('b'), N('u', ['a', 'b'], TG), N('v', ['u'], TG)], post3 = [N('a'), N('b'), N('i', ['a'], TG), N('j', ['b'], TG), N('v', ['i', 'j'], TG)];
  var w3 = WS(pre3, post3, 'u', ['i', 'j'], { failPct: { a: 0, b: 0 } });
  ok(w3.terminal === false && w3.curveProven === true && w3.curveProof === 'folding' && w3.eyStatus === 'refuted' && w3.eyProof === 'exact' && w3.status === 'curve_only_ey_refuted' && w3.eyExact.before === 0.9 && w3.eyExact.after === 0.855 && w3.eyExact.cmp === -1 && w3.eyExact.rational === true && foldHolds(pre3, post3, ['i', 'j']), '③ 下游合取期望反例（第 XXV 册参数：只有入口自身以 10% 失效）：折叠定理仍成立（暴力枚举核验），但保权 E_wt[Y] 精确值 0.9 → 0.855 严格下降 → status = curve_only_ey_refuted，绝不套用线性性');
  var w3b = WS(pre3, post3, 'u', ['i', 'j'], { failPct: { a: 0, b: 0, u: 9, i: 9, j: 9 } });
  ok(w3b.eyExact.before === 0.91 && w3b.eyExact.after === 0.86905 && w3b.status === 'curve_only_ey_refuted', '③ 同一反例换成 91% 健康率：0.91 → 0.86905（与 verify_split_XXV.py 的 86905/100000 一致）');
  var hi = { target: true, risk: 'high' }, lo = { risk: 'low' };
  var w3c = WS([N('a', [], lo), N('b', [], lo), N('u', ['a', 'b'], hi), N('v', ['u'], TG)], [N('a', [], lo), N('b', [], lo), N('i', ['a'], hi), N('j', ['b'], hi), N('v', ['i', 'j'], TG)], 'u', ['i', 'j']);
  var w3d = WS(pre3, post3, 'u', ['i', 'j']);
  ok(w3c.status === 'curve_only_ey_refuted' && w3c.eyExact.cmp < 0 && w3d.status === 'certified' && w3d.eyProof === 'exact' && w3d.eyExact.cmp > 0, '③ 引擎默认故障模型下同样分层如实判定：入口高风险、上游低风险时均值经精确计算下降（refuted）；全部中风险时均值上升（eyProof = exact，不是线性性）');
  var w3e = WS(pre3, post3, 'u', ['i', 'j'], { budget: 2 });
  ok(w3e.curveProven === true && w3e.eyStatus === 'open' && w3e.eyProof === '' && w3e.eyExact === null && w3e.status === 'curve_only_ey_open', '③ 有下游且超出枚举预算：eyStatus = open → status = curve_only_ey_open（不发均值结论）');

  // ④ 非单调覆盖（~>）反例：绝不误发保权证书
  var pre4 = [N('a'), N('u', ['a'], { target: true, overrides: ['h'] }), N('h'), N('v', ['u', 'h'], { gate: 'or', target: true })];
  var post4 = [N('a'), N('i', ['a'], { target: true, overrides: ['h'] }), N('j', ['a'], TG), N('h'), N('v', ['j', 'h'], { gate: 'or', target: true })];
  var w4 = WS(pre4, post4, 'u', ['i', 'j']);
  ok(w4.curveProven === false && w4.curveProof === '' && w4.curveGap === 'override' && w4.status === 'unproven' && w4.w1Before.num === 1 && w4.w1Before.den === 2 && w4.w1After.num === 1 && w4.w1After.den === 4 && w4.w1Improved === false && w4.eyStatus === 'refuted' && !foldHolds(pre4, post4, ['i', 'j']), '④ 含 ~> 覆盖边：curveProven = false，curveGap = override，status = unproven；保权 W_wt(1) 真的由 1/2 降到 1/4（与第 XXV 册覆盖反例一致，暴力枚举同样确认折叠不成立）');

  // ⑤ 相关分组冲击下的分组重派
  var G5 = function (gu, gs) { return [[N('a', [], { group: 'A' }), N('b', [], { group: 'A' }), N('u', ['a', 'b'], { target: true, group: gu }), N('v', ['u'], TG)], [N('a', [], { group: 'A' }), N('b', [], { group: 'A' }), N('i', ['a'], { target: true, group: gs }), N('j', ['b'], { target: true, group: gs }), N('v', ['i', 'j'], TG)]]; };
  var g5 = function (gu, gs, corr) { var x = G5(gu, gs); return WS(x[0], x[1], 'u', ['i', 'j'], { correlated: corr }); };
  var same = g5('A', 'A', true), none = g5('A', '', true), moved = g5('A', 'B', true), movedInd = g5('A', 'B', false), fresh = g5('G', 'G', true);
  ok(same.curveProven && same.curveGap === '' && same.correlated === true && none.curveProven && none.curveGap === '', '⑤ 同组冲击开启：子入口留在原入口所在分组、或不属于任何分组 → 折叠定理前提成立');
  ok(moved.curveProven === false && moved.curveGap === 'group' && moved.status === 'unproven' && moved.eyStatus === 'refuted' && moved.eyExact.cmp < 0 && movedInd.curveProven === true && movedInd.curveGap === '', '⑤ 子入口改派到不同的新分组：curveGap = group，不发证（精确保权均值 ' + moved.eyExact.before.toFixed(4) + ' → ' + moved.eyExact.after.toFixed(4) + ' 确实下降）；关闭同组冲击时分组与故障无关，同一拆分照常获证');
  ok(fresh.curveProven === false && fresh.curveGap === 'group' && fresh.eyExact.cmp < 0, '⑤ 追加防线：原入口独占一个分组（术前不构成冲击组），拆成两个同组子入口后凭空多出一次共因冲击 → 同样记 curveGap = group（精确均值确实下降）');

  // ⑤ 审查修复回归：不可直接打击的子入口被改派到不同的非空分组，同样必须拒发证（分组检查不得限定「可直接打击」）
  var NA = function (g) { return { target: true, group: g, attackable: false }; };
  var preG = [N('a'), N('v', [], TG), N('u', ['a'], NA('A'))], postG = function (gi, gj) { return [N('a'), N('v', [], TG), N('i', ['a'], NA(gi)), N('j', ['a'], NA(gj))]; };
  var cG = E.compile({ nodes: postG('B', 'C') }), atkG = cG.attackable.map(function (x) { return cG.g.nodes[x].id; });
  var gBC = WS(preG, postG('B', 'C'), 'u', ['i', 'j'], { correlated: true }), gA_ = WS(preG, postG('A', ''), 'u', ['i', 'j'], { correlated: true }), gAB = WS(preG, postG('A', 'B'), 'u', ['i', 'j'], { correlated: true }), gInd = WS(preG, postG('B', 'C'), 'u', ['i', 'j'], { correlated: false });
  ok(atkG.indexOf('i') < 0 && atkG.indexOf('j') < 0 && E.shockGroups(cG).length === 0, '⑤ 回归用例前提：两个子入口都不可直接打击，B / C 两组也没有形成任何新的冲击组');
  ok(!!gBC && gBC.terminal === true && gBC.curveProven === false && gBC.curveProof === '' && gBC.curveGap === 'group' && gBC.status === 'unproven' && gBC.eyProof !== 'terminal-linearity', '⑤ 审查修复：原入口 A 组，不可直接打击的两个子入口改派到 B / C 组（开启同组冲击）→ curveGap = group，status = unproven，不凭终端线性性发证');
  ok(gAB.curveProven === false && gAB.curveGap === 'group' && gA_.curveProven === true && gA_.curveGap === '' && gA_.status === 'certified' && gInd.curveProven === true && gInd.curveGap === '', '⑤ 审查修复：只要有一个不可直接打击的子入口换了组就拒发证；留在原组 / 不设分组照常获证；关闭同组冲击时分组与故障无关');
  var uNo = [N('a'), N('v', [], TG), N('u', ['a'], TG)], gNoGrp = WS(uNo, [N('a'), N('v', [], TG), N('i', ['a'], NA('B')), N('j', ['a'], TG)], 'u', ['i', 'j'], { correlated: true });
  ok(gNoGrp.curveProven === false && (gNoGrp.curveGap === 'group' || gNoGrp.curveGap === 'topology'), '⑤ 审查修复：原入口不属于任何分组时，子入口被派进一个非空分组同样不发证');

  // 其余前提缺口：risk / topology；保权口径不适用时返回 null
  var riskUp = WS(pre3, [N('a'), N('b'), N('i', ['a'], hi), N('j', ['b'], TG), N('v', ['i', 'j'], TG)], 'u', ['i', 'j']);
  var newDep = WS(pre3.concat([N('z')]), [N('a'), N('b'), N('z'), N('i', ['a', 'z'], TG), N('j', ['b'], TG), N('v', ['i', 'j'], TG)], 'u', ['i', 'j']);
  var orKid = WS(pre3, [N('a'), N('b'), N('i', ['a', 'b'], { target: true, gate: 'or' }), N('j', ['b'], TG), N('v', ['i', 'j'], TG)], 'u', ['i', 'j']);
  var grew = WS(pre3, [N('a', ['b']), N('b'), N('i', ['a'], TG), N('j', ['b'], TG), N('v', ['i', 'j'], TG)], 'u', ['i', 'j']);
  ok(riskUp.curveGap === 'risk' && riskUp.status === 'unproven' && newDep.curveGap === 'topology' && orKid.curveGap === 'topology' && grew.curveGap === 'topology' && [riskUp, newDep, orKid, grew].every(function (w) { return !w.curveProven && w.curveProof === ''; }), '前提缺口如实分类：子入口风险高于原入口 → risk；子入口引入无关新前提 / 子入口是 OR 门 / 其它节点新增依赖 → topology');
  ok(WS([N('a'), N('u', ['a']), N('v', ['u'], TG)], [N('a'), N('i', ['a']), N('j', ['a']), N('v', ['i', 'j'], TG)], 'u', ['i', 'j']) === null && WS(pre3, post3, 'u', ['i']) === null && WS(pre3, post3, 'nope', ['i', 'j']) === null && WS(pre3, [N('a'), N('b'), N('i', ['a'], TG), N('j', ['b']), N('v', ['i', 'j'], TG)], 'u', ['i', 'j']) === null, '保权口径不适用时返回 null：原节点不是目标（目标数不变，没有分母漂移）/ 子入口不足 2 个 / 节点不存在 / 子入口不是目标');

  // 审查修复回归：术后目标集必须【恰好】是「其余原目标 ⊔ 全部子入口」的不相交并集，否则保权定义不成立，赋权之前就返回 null
  var preD = [N('a'), N('u', ['a'], TG), N('v', ['a'], TG)];
  var mixD = WS(preD, [N('a'), N('v', ['a'], TG), N('j', ['a'], TG), N('z', [], TG)], 'u', ['v', 'j']);
  var mixD2 = WS(preD, [N('a'), N('v', ['a'], TG), N('j', ['a'], TG), N('z', [], TG)], 'u', ['v', 'j'], { correlated: true, budget: 2 });
  ok(mixD === null && mixD2 === null, '审查修复（不相交并集）：术前目标 u、v，术后目标 v、j、z，created = [v, j]——数量检查（3 = 2 − 1 + 2）与「原目标保留」检查都能通过，但 created 混入了原目标 v、术后多出无关新目标 z → 返回 null，不再把 v 赋权 1/2、z 赋权 1 后输出所谓精确保权结论');
  var keepU = WS(preD, [N('a'), N('u', ['a'], TG), N('v', ['a'], TG), N('j', ['a'], TG)], 'u', ['u', 'j']);
  var extraT = WS([N('a'), N('u', ['a'], TG), N('v', ['a'], TG), N('w', ['a'], TG)], [N('a'), N('v', ['a'], TG), N('w', ['a'], TG), N('i', ['a'], TG), N('j', ['a'], TG), N('z', [], TG)], 'u', ['i', 'j']);
  var swapT = WS([N('a'), N('q', ['a']), N('u', ['a'], TG), N('v', ['a'], TG)], [N('a'), N('q', ['a'], TG), N('v', ['a'], TG), N('j', ['a'], TG)], 'u', ['q', 'j']);
  var okD = WS(preD, [N('a'), N('v', ['a'], TG), N('i', ['a'], TG), N('j', ['a'], TG)], 'u', ['i', 'j']);
  ok(keepU === null && extraT === null && !!swapT && swapT.curveProven === false && swapT.curveGap === 'topology' && !!okD && okD.status === 'certified' && okD.totalWeight === 2 && okD.w1After.den === 4, '审查修复（不相交并集）：created 里含原入口自身 / 术后多出额外目标 → null；created 借用术前已存在的非目标节点时保权权重仍有定义（目标集恰为不相交并集），但折叠定理拒发证（topology）；合规拆分照常获证');
  var dj = 0, djN = 0;
  [[preD, 'u'], [pre3, 'u'], [pre1, 'u']].forEach(function (t) {
    var others = t[0].filter(function (n) { return n.target && n.id !== t[1]; }).map(function (n) { return n.id; });
    others.forEach(function (o) {
      // 把一个原目标冒充成子入口，再补一个无关新目标凑数：无论补在哪里都必须是 null
      var post = t[0].filter(function (n) { return n.id !== t[1]; }).map(function (n) { return N(n.id, n.deps.filter(function (d) { return d !== t[1]; }), { target: !!n.target }); }).concat([N('j9', [], TG), N('z9', [], TG)]);
      djN++; if (WS(t[0], post, t[1], [o, 'j9']) !== null) dj++;
    });
  });
  ok(djN >= 3 && dj === 0, '审查修复（不相交并集）：在 ' + djN + ' 个变体上把某个原目标冒充成子入口、再补一个无关新目标凑足数量，weightedSplit 一律返回 null');

  // 随机小图 × 随机拆分：凡是折叠定理发证的，暴力枚举全部预算都不降；凡是终端线性性发证的，精确均值都不降
  var seed = 20261227, rnd = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, ri = function (n) { return Math.floor(rnd() * n); };
  var stat = { n: 0, proven: 0, unproven: 0, term: 0, refuted: 0, bad: 0, badEy: 0, gapHit: 0, gaps: {} };
  for (var it = 0; it < 400; it++) {
    var ns = 2 + ri(2), srcs = [], pre = [], k, corr = it % 4 === 3, GR = ['', 'A', 'B'], RK = ['', 'low', 'high'];
    for (k = 0; k < ns; k++) { srcs.push('s' + k); pre.push(N('s' + k, [], { group: GR[ri(3)], risk: RK[ri(3)] })); }
    if (ri(2)) { pre.push(N('h', srcs.filter(function () { return ri(2); }), {})); if (!pre[pre.length - 1].deps.length) pre[pre.length - 1].deps = [srcs[0]]; }
    var hasH = pre.some(function (n) { return n.id === 'h'; }), pool = srcs.concat(hasH ? ['h'] : []), ud = pool.filter(function () { return ri(3) > 0; });
    if (!ud.length) ud = [pool[0]];
    var uRisk = RK[ri(3)], uGroup = GR[ri(3)];
    pre.push(N('u', ud, { target: true, risk: uRisk, group: uGroup }));
    var nd = ri(3), downs = [];
    for (k = 0; k < nd; k++) { var dd = ['u'].concat(srcs.filter(function () { return ri(3) === 0; })); downs.push(N('d' + k, dd, { target: ri(3) > 0, gate: ri(4) === 0 ? 'or' : 'and', group: GR[ri(3)] })); }
    pre.push(N('t', [srcs[ri(ns)]], TG));
    pre = pre.concat(downs);
    // 术后：m 个子入口各取 u 依赖锥里的非空子集（h 可被穿透成它的依赖）；下游各自依赖子入口的非空子集；少数样本故意破坏前提
    var m = 2 + ri(2), created = [], post = pre.filter(function (n) { return n.id !== 'u'; }).map(function (n) { return N(n.id, n.deps.slice(), { target: !!n.target, gate: n.gate || 'and', group: n.group || '', risk: n.risk || '' }); });
    var hDeps = hasH ? pre.filter(function (n) { return n.id === 'h'; })[0].deps : [], cone = ud.concat(ud.indexOf('h') >= 0 ? hDeps : []), sabotage = ri(6);
    for (k = 0; k < m; k++) {
      var sd = cone.filter(function () { return ri(2); }); if (!sd.length) sd = [cone[ri(cone.length)]];
      if (sabotage === 1 && k === 0) sd = sd.concat(srcs.filter(function (s) { return cone.indexOf(s) < 0; }));
      created.push('u@' + k);
      post.push(N('u@' + k, sd.filter(function (x, i2, arr2) { return arr2.indexOf(x) === i2; }), { target: true, risk: sabotage === 2 && k === 0 ? 'high' : uRisk, group: sabotage === 3 ? 'B' : uGroup, gate: sabotage === 4 && k === 0 && sd.length > 1 ? 'or' : 'and' }));
    }
    post.forEach(function (n) { var at = n.deps.indexOf('u'); if (at < 0 || created.indexOf(n.id) >= 0) return; var sub = created.filter(function () { return ri(2); }); if (!sub.length) sub = [created[ri(m)]]; n.deps.splice.apply(n.deps, [at, 1].concat(sub)); });
    if (sabotage === 5 && downs.length) post.filter(function (n) { return n.id === 'd0'; })[0].deps.push('t');
    var w = WS(pre, post, 'u', created, { correlated: corr });
    if (!w) continue;
    stat.n++;
    var holds = foldHolds(pre, post, created);
    if (w.curveProven) { stat.proven++; if (!holds) stat.bad++; if (w.w1After.num < m * w.w1Before.num) stat.bad++; } else { stat.unproven++; stat.gaps[w.curveGap] = (stat.gaps[w.curveGap] || 0) + 1; if (!holds) stat.gapHit++; }
    if (w.eyProof === 'terminal-linearity') { stat.term++; if (!w.eyExact || w.eyExact.cmp < 0) stat.badEy++; }
    if (w.terminal && w.curveProven && w.eyStatus !== 'proven') stat.badEy++;
    if (w.status === 'curve_only_ey_refuted') stat.refuted++;
    if (w.w1Before.num !== bruteWorst({ nodes: pre }, function () { return 1; }, 1) || w.w1After.num !== bruteWorst({ nodes: post }, function (t) { return created.indexOf(t) >= 0 ? 1 : m; }, 1)) stat.bad++;
  }
  ok(stat.n >= 300 && stat.proven >= 80 && stat.unproven >= 40 && stat.bad === 0, '随机核验：' + stat.n + ' 组随机小图拆分里，' + stat.proven + ' 组获折叠定理证明——对每一组、每一档预算 k 用独立的暴力枚举复核，保权最坏保留率无一下降；W_wt(1) 的术前 / 术后数值与暴力枚举逐组一致');
  ok(stat.term >= 20 && stat.badEy === 0 && stat.refuted >= 5, '随机核验：' + stat.term + ' 组由终端线性性发证的拆分，精确保权均值无一下降；另有 ' + stat.refuted + ' 组「底线获证、均值经精确计算下降」被如实分到 curve_only_ey_refuted');
  ok(stat.gaps.topology > 0 && stat.gaps.risk > 0 && stat.gaps.group > 0 && stat.gapHit > 0, '随机核验：故意破坏前提的样本被拒发证（topology ' + stat.gaps.topology + ' / risk ' + stat.gaps.risk + ' / group ' + stat.gaps.group + '），其中 ' + stat.gapHit + ' 组经暴力枚举确认保权最坏底线真的下降了');

  // 序列化与兼容性：全部内置案例 × 三档场景 × 两种故障模型 × 两种口径
  var runs = 0, jsonBad = 0, withWs = 0, greenSplit = 0, wsBad = 0, legacyShift = 0, ST = { certified: 1, curve_only_ey_refuted: 1, curve_only_ey_open: 1, unproven: 1 };
  P.forEach(function (pr) {
    pr.views.forEach(function (v) {
      var g = S.parseDSL(v.dsl).graph;
      ['code', 'logic', 'workflow'].forEach(function (dom) {
        [false, true].forEach(function (corr) {
          [false, true].forEach(function (strict) {
            var c = E.compile(g), ev = E.evaluate(c, { correlated: corr }), sg = E.surgeries(c, ev, 'linear', 1, { domain: dom, correlated: corr, strict: strict }), txt = '';
            runs++;
            try { txt = JSON.stringify(sg); JSON.stringify(E.diagnose(ev, sg)); } catch (e) { jsonBad++; }
            if (!txt || /undefined|NaN/.test(txt.replace(/"(label|note|id|name)":"[^"]*"/g, ''))) jsonBad++;
            sg.evaluated.forEach(function (p) {
              var split = p.kind === 'split' || p.kind === 'lazy_split';
              if (!split) { if (p.weightedSplit !== undefined) wsBad++; return; }
              if (p.weightedSplit === undefined) wsBad++;
              if (p.strictLossless) greenSplit++;
              var w = p.weightedSplit; if (!w) return;
              withWs++;
              if (!ST[w.status] || (w.status === 'certified') !== (w.curveProven && w.eyStatus === 'proven') || (w.status === 'unproven') !== !w.curveProven || w.curveProven !== (w.curveProof === 'folding') || w.curveProven !== (w.curveGap === '') || !w.w1Exact || w.w1Improved !== (w.w1After.value > w.w1Before.value) || w.addedNodes !== w.m - 1 || w.created.length !== w.m) wsBad++;
              if ((w.eyStatus === 'open') !== (w.eyProof === '') || (w.eyProof === 'exact' && !w.eyExact) || (w.eyProof === 'terminal-linearity' && !w.terminal)) wsBad++;
            });
          });
        });
      });
    });
  });
  ok(jsonBad === 0 && wsBad === 0 && greenSplit === 0 && withWs > 0, '序列化：全部内置案例 × code / logic / workflow × 独立 / 同组冲击 × 兼容 / 严格口径共 ' + runs + ' 组 surgeries() 与 diagnose() 都能完整 JSON.stringify（零 BigInt 泄漏、不含 undefined / NaN）；' + withWs + ' 条拆分候选带 weightedSplit 且字段自洽，没有任何拆分拿到 strictLossless；非拆分手术不带该字段');
  var engSrc = rd('engine.js'), wsSrc = engSrc.slice(engSrc.indexOf('function weightedSplitOf'), engSrc.indexOf('function weightedSplit(c, p, opts)'));
  ok(wsSrc.length > 500 && !/BigInt|\bB\(/.test(wsSrc.replace(/\/\/.*$/gm, '')) && /p\.strictLossless = p\.reliabilityLossless && p\.costNoWorse && \(p\.kind !== 'unhub' \|\| p\.evidence\);/.test(engSrc) && /p\.weightedSplit === undefined\) p\.weightedSplit = weightedSplitOf\(/.test(engSrc) && typeof E.weightedSplit === 'function', 'engine.js：weightedSplit 的返回值里只有普通数字（BigInt 只留在 expectedExactQ 内部）；strictLossless 的判定式一字未改，保权结论只是追加的只读字段');
  var plainQ = E.expectedExactQ(c1b), wtQ = E.expectedExactQ(c1b, { weights: (function () { var a = new Int32Array(c1b.N); c1b.targets.forEach(function (t) { a[t] = 1; }); return a; })(), weightSum: c1b.T });
  ok(E.cmpQ(plainQ, wtQ) === 0 && E.expectedExactQ(c1, { failPct: { a: 7.5 } }) === null && E.expectedExactQ(c1, { failPct: { a: 0 } }).value === 1, 'expectedExactQ 新增的可选参数向后兼容：全 1 权重与缺省结果逐位相同；failPct 只接受 0..100 的整数（7.5 拒算，0 表示绝不自身失效）');

  // 解释层：三种保权状态的定性、改动效果与纯文本报告
  var rR = run([N('a', [], { group: 'g1', risk: 'low' }), N('b', [], { group: 'g1', risk: 'low' }), N('c', [], { group: 'g2', risk: 'low' }), N('u', ['a', 'b', 'c'], hi), N('x', ['u'], { target: true, group: 'g1' }), N('v', ['u'], TG)], 'logic'), pR = pick(rR, 'split');
  var rO = run([N('a', [], { group: 'g1', risk: 'low' }), N('b', [], { group: 'g1', risk: 'low' }), N('c', [], { group: 'g2', risk: 'low' }), N('u', ['a', 'b', 'c'], hi), N('x', ['u'], { target: true, group: 'g1' }), N('v', ['u'], TG)], 'logic', { eyBudget: 2 }), pO = pick(rO, 'split');
  ok(!!pR && pR.weightedSplit.status === 'curve_only_ey_refuted' && pR.weightedSplit.terminal === false && !!pO && pO.weightedSplit.status === 'curve_only_ey_open' && pO.weightedSplit.eyExact === null && !pR.strictLossless && !pO.strictLossless, '引擎生成的 split（原入口有下游，其中一个下游同时等待两个子入口）：精确保权均值下降 → curve_only_ey_refuted；枚举预算不足 → curve_only_ey_open');
  var zh = function (p) { return X.verdictOf(p); }, en = function (p) { return X.verdictOf(p, { lang: 'acad' }); };
  ok(zh(pT) === '保权可靠性获证（需新增结构）' && en(pT) === 'Weight-preserving reliability certified (adds structure)' && zh(pR) === '权衡方案（保权底线不降，但均值下降）' && en(pR) === 'Trade-off (W_wt(k) no worse, E_wt[Y] drops)' && zh(pO) === '权衡方案（保权底线获证，均值待核验）' && en(pO) === 'Trade-off (W_wt(k) certified, E_wt[Y] open)', 'explainer.js verdictOf：certified / curve_only_ey_refuted / curve_only_ey_open 三种状态的中英文定性逐字符合需求单');
  var unp = { kind: 'split', strictLossless: false, reliabilityLossless: true, costNoWorse: false, certStatus: 'refuted', weightedSplit: { status: 'unproven' } };
  ok(zh(unp) === '权衡方案（需新增结构）' && zh({ kind: 'split', strictLossless: false, certStatus: 'refuted', weightedSplit: null }) === '权衡方案' && zh({ strictLossless: true, weightedSplit: { status: 'certified' } }) === '无损优化', 'verdictOf：折叠定理不适用（unproven）或没有保权结论时沿用原有定性；strictLossless 仍优先');
  var OLD6 = ['最倒霉', '最惨', '最怕出事', '结构透露的心思', '白捡', '稳赚不亏', '有得有失', '换口味', '兜圈子', '死结', '一锅端', '假双保险', '真双保险', '平时多保住', '绝不塌底', '专防要害', '抽积木', '看连累', '大白话', '陪葬', '大锅饭', '拍脑袋', '同一块砖', '连坐', '一起挂', '三种病', '纯亏', '不亏', '这头', '死保底线', '均衡保多', '抗定向打击', '爆炸半径', '抽掉', '多花工夫', '算准', '估出来', '塌方', '散架', '传话筒', '不靠估计', '点同时失效后', '个节点同时失效，', '恰好失效'];
  var clean = function (t) { return typeof t === 'string' && t.length > 0 && !/undefined|NaN|\[object/.test(t) && OLD6.every(function (w) { return t.indexOf(w) < 0; }); };
  var imp = function (r, p, lang) { return X.explainSurgery(r.c, r.ev, p, { domain: 'logic', lang: lang }).impact; };
  var iT = imp(rT, pT), iTe = imp(rT, pT, 'acad'), iR = imp(rR, pR), iRe = imp(rR, pR, 'acad'), iO = imp(rO, pO), iOe = imp(rO, pO, 'acad');
  ok(/前后两个分数的分母不是同一批目标，按保权口径（把原入口的权重均分给 2 个子入口，总权重不变/.test(iT) && /最坏保权保留率由 0% 变为 25%，经折叠定理（研究笔记第 XXV 册）证明/.test(iT) && /原入口没有下游，由期望的线性性可证保权平均保留率不会下降（精确值 81\.5% → 87\.8%）/.test(iT) && /等权口径（每个目标各算一份）下，随机故障下的平均保留率/.test(iT) && /需要新增 1 个入口节点，因此不属于无损优化。$/.test(iT) && !/属于权衡方案/.test(iT), 'impactOf（certified · 中文）：目标集变化说明之后紧跟保权对照结论——单点最坏保权保留率、折叠定理、终端线性性、精确值，并交代为何不属于无损优化');
  ok(/W_wt\(1\) goes from 0% to 25%; by the folding theorem \(Research Notes XXV\) W_wt\(k\) cannot decrease for any budget k; the entry has no downstream consumer, so E_wt\[Y\] is non-decreasing by linearity of expectation/.test(iTe) && /adds 1 entry node\(s\), so it is not a lossless improvement\.$/.test(iTe), 'impactOf（certified · 学术）：W_wt(1)、folding theorem、linearity of expectation 与结构成本俱全');
  var eR = pR.weightedSplit.eyExact, pc6 = function (x) { return (x * 100).toFixed(1).replace(/\.0$/, '') + '%'; };
  ok(iR.indexOf('但下游节点现在要同时等待多个子入口，保权平均保留率经逐情形精确计算由 ' + pc6(eR.before) + ' 降至 ' + pc6(eR.after)) > 0 && /属于权衡方案：保权最坏底线不降，但保权平均保留率确有下降/.test(iR) && !/线性性/.test(iR) && iRe.indexOf('E_wt[Y] by exact rational enumeration drops: ' + pc6(eR.before) + ' → ' + pc6(eR.after)) > 0 && /the weight-preserving average verifiably drops/.test(iRe), 'impactOf（curve_only_ey_refuted · 中英文）：如实写明下游合取导致保权均值由 ' + pc6(eR.before) + ' 降至 ' + pc6(eR.after) + '，不提线性性');
  ok(/保权平均保留率尚待核验（原入口有下游，不能直接套用线性性；图较大，暂时无法逐情形精确计算）/.test(iO) && /属于权衡方案：保权最坏底线已获证明，保权平均保留率尚待核验。$/.test(iO) && /E_wt\[Y\] is not yet verified \(the entry has downstream consumers, so linearity does not apply/.test(iOe) && /the weight-preserving average is not yet verified\.$/.test(iOe), 'impactOf（curve_only_ey_open · 中英文）：底线获证、均值待核验，并说明原因');
  ok([iT, iTe, iR, iRe, iO, iOe].every(clean) && X.weightedNote(null, false) === '' && /折叠定理不适用，最坏底线未获证明/.test(X.weightedNote(w4, false)) && /覆盖关系（~>）/.test(X.weightedNote(w4, false)) && /the folding theorem does not apply \(the graph contains non-monotone overrides/.test(X.weightedNote(w4, true)) && /故障分组与原入口不一致/.test(X.weightedNote(moved, false)) && clean(X.weightedNote(riskUp, false)) && clean(X.weightedNote(newDep, true)), 'impactOf / weightedNote：六段文案都不含 undefined / NaN / 已停用的旧说法；折叠定理不适用时写明原因（覆盖关系 / 分组 / 风险 / 结构）且不声称获证');
  // 审查修复回归：均值下降的归因必须来自真实依赖结构（ws.downstreamJoin），折叠定理不适用时只陈述下降与前提缺口
  var n4 = X.weightedNote(w4, false), n4e = X.weightedNote(w4, true), nM = X.weightedNote(moved, false), nMe = X.weightedNote(moved, true), nRk = X.weightedNote(riskUp, false), nRke = X.weightedNote(riskUp, true);
  ok(w3.downstreamJoin === true && w3b.downstreamJoin === true && pR.weightedSplit.downstreamJoin === true && w1.downstreamJoin === false && wT.downstreamJoin === false && w4.downstreamJoin === false && w4.terminal === false && moved.downstreamJoin === true, '引擎 downstreamJoin（只读事实）：③ 的 v <- i, j 真有下游合取；纯终端拆分没有；④ 覆盖反例术后 v 是 OR 门、只依赖 j 和 h，并不同时等待多个子入口');
  var orJoin = WS([N('a'), N('b'), N('x'), N('u', ['a', 'b'], TG), N('d', ['u', 'x'], { gate: 'or', target: true })], [N('a'), N('b'), N('x'), N('i', ['a'], TG), N('j', ['b'], TG), N('d', ['i', 'j', 'x'], { gate: 'or', target: true })], 'u', ['i', 'j']);
  var deepJoin = WS([N('a'), N('b'), N('u', ['a', 'b'], TG), N('d', ['u']), N('e', ['d', 'u'], TG)], [N('a'), N('b'), N('i', ['a'], TG), N('j', ['b'], TG), N('d', ['i']), N('e', ['d', 'j'], TG)], 'u', ['i', 'j']);
  ok(orJoin.curveProven === true && orJoin.downstreamJoin === false && orJoin.eyStatus === 'proven' && deepJoin.curveProven === true && deepJoin.downstreamJoin === true, 'downstreamJoin 按实际门类型判断：OR 下游任一子入口可用即可，不算合取；经中间节点间接同时等待两个子入口，算合取');
  ok(/保权平均保留率经逐情形精确计算由 .+ 降至 /.test(n4) && !/同时等待多个子入口/.test(n4) && !/；但/.test(n4) && /E_wt\[Y\] by exact rational enumeration drops: /.test(n4e) && !/wait on several sub-entries/.test(n4e) && !/downstream nodes now/.test(n4e), '审查修复（w4 · 中英文反向断言）：覆盖反例只陈述“折叠定理不适用（覆盖关系）+ 精确核验到的均值下降”，不再把下降归因于下游同时等待多个子入口');
  ok(!/同时等待多个子入口/.test(nM) && /故障分组与原入口不一致/.test(nM) && /降至/.test(nM) && !/wait on several sub-entries/.test(nMe) && /fault group/.test(nMe) && !/同时等待多个子入口/.test(nRk) && /失效风险高于拆分之前/.test(nRk) && !/wait on several sub-entries/.test(nRke) && [n4, n4e, nM, nMe, nRk, nRke].every(clean), '审查修复：分组重派、风险升高等未获折叠证明的情形同样不做“下游合取”归因（即使术后确有合取），只写真实前提缺口与精确结果');
  var w3x = JSON.parse(JSON.stringify(w3)); w3x.downstreamJoin = false;
  ok(/但下游节点现在要同时等待多个子入口，保权平均保留率经逐情形精确计算由 90% 降至 85\.5%/.test(X.weightedNote(w3, false)) && /downstream nodes now wait on several sub-entries at once, and E_wt\[Y\] by exact rational enumeration drops: 90% → 85\.5%/.test(X.weightedNote(w3, true)) && /；但保权平均保留率经逐情形精确计算由 90% 降至 85\.5%/.test(X.weightedNote(w3x, false)) && !/同时等待/.test(X.weightedNote(w3x, false)), '下游合取归因只在“折叠定理成立 + 引擎核出真有合取”时出现（③ 反例照常写明；没有该事实就不写）');
  ok(/ws\.status === 'curve_only_ey_refuted' && !ws\.downstreamJoin/.test(rd('app.js')) && /ws\.downstreamJoin \? L\('最坏情况有证明不会下降，但下游要同时等待多个子入口/.test(rd('app.js')), 'app.js：卡片提示与徽章悬浮说明里的“下游同时等待多个子入口”同样以 ws.downstreamJoin 为准');
  // 审查修复回归：curveGap = group 有两种截然不同的成因，解释层必须分开陈述（引擎 curveGapDetail 给出只读事实）
  var nF = X.weightedNote(fresh, false), nFe = X.weightedNote(fresh, true);
  ok(moved.curveGapDetail === 'sub-regroup' && gBC.curveGapDetail === 'sub-regroup' && gAB.curveGapDetail === 'sub-regroup' && fresh.curveGapDetail === 'new-shock' && same.curveGapDetail === '' && w4.curveGapDetail === '' && riskUp.curveGapDetail === '' && E.shockGroups(E.compile({ nodes: G5('G', 'G')[0] })).every(function (g) { return g.name !== 'G'; }) && E.shockGroups(E.compile({ nodes: G5('G', 'G')[1] })).some(function (g) { return g.name === 'G' && g.members.length === 2; }), '引擎 curveGapDetail（只读事实）：子入口改派分组 → sub-regroup；fresh 反例里所有入口都在 G 组、分组标签没变，术前 G 组不构成冲击组、术后才有 2 个成员 → new-shock；非分组缺口为空串');
  ok(/拆分形成了拆分前不存在的同组冲击/.test(nF) && !/与原入口不一致/.test(nF) && !/换了故障分组/.test(nF) && /折叠定理不适用，最坏底线未获证明/.test(nF) && /降至/.test(nF) && !/同时等待多个子入口/.test(nF) && clean(nF), '审查修复（fresh · 中文反向断言）：同组新增冲击反例写明“拆分形成了拆分前不存在的同组冲击”，不再错误地说子入口与原入口分组不一致');
  ok(/creates a common-cause shock group that did not exist before/.test(nFe) && !/no longer shares the original entry’s fault group/.test(nFe) && !/changed its fault group/.test(nFe) && /the folding theorem does not apply/.test(nFe) && /drops: /.test(nFe) && !/wait on several sub-entries/.test(nFe) && clean(nFe) && !/[\u4e00-\u9fff]/.test(nFe), '审查修复（fresh · 英文反向断言）：英文同样区分新增冲击组与分组重派');
  ok(/子入口的故障分组与原入口不一致/.test(nM) && !/拆分前不存在的同组冲击/.test(nM) && /a sub-entry no longer shares the original entry’s fault group/.test(nMe) && !/did not exist before/.test(nMe), '审查修复（moved · 中英文反向断言）：真正的分组重派仍写“子入口的故障分组与原入口不一致”，不写新增冲击组');
  var nodeRg = WS([N('a', [], { group: 'A' }), N('b', [], { group: 'A' }), N('u', ['a', 'b'], TG), N('v', ['u'], TG)], [N('a', [], { group: 'A' }), N('b', [], { group: 'B' }), N('i', ['a'], TG), N('j', ['b'], TG), N('v', ['i', 'j'], TG)], 'u', ['i', 'j'], { correlated: true });
  var noDetail = JSON.parse(JSON.stringify(fresh)); delete noDetail.curveGapDetail;
  ok(nodeRg.curveGap === 'group' && nodeRg.curveGapDetail === 'node-regroup' && /有保留节点的故障分组与拆分前不一致/.test(X.weightedNote(nodeRg, false)) && /a retained node’s fault group differs from before the split/.test(X.weightedNote(nodeRg, true)) && /拆分改变了同组冲击的波及范围（有节点换了故障分组，或形成了拆分前没有的冲击组）/.test(X.weightedNote(noDetail, false)) && /a node changed its fault group, or a shock group that did not exist before the split was formed/.test(X.weightedNote(noDetail, true)) && !/与原入口不一致/.test(X.weightedNote(noDetail, false)), '分组缺口的第三种成因（其余保留节点换组 → node-regroup）单独陈述；缺少 curveGapDetail 的旧数据退回覆盖两种成因的准确说法，不臆断是哪一种');

  // 审查修复回归：英文（lang: 'acad'）纯文本报告——三种保权状态逐一核验定性、保权底线、均值分层、结构成本与异常文本
  var repEn = function (r) { return X.buildPlainReport(r.c, r.ev, r.sg, r.dg, { name: 'WS split', domain: 'logic', lang: 'acad' }); };
  // 节点展示名是数据（例如引擎给备用节点生成的「c（Plan B 备用）」），在英文报告里一律放在半角引号内原样引用；引号之外的报告文字必须是纯英文
  var cleanEn = function (t) { return clean(t) && !/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(t.replace(/"[^"\n]*"/g, '""')) && !/null|Infinity|<[a-z\/]/.test(t); };
  var optOf = function (rep, title) { var at = rep.indexOf(title), end = rep.indexOf('\n\n', at); return at < 0 ? '' : rep.slice(at, end < 0 ? rep.length : end); };
  var eT = repEn(rT), eRr = repEn(rR), eO = repEn(rO), oT = optOf(eT, 'Entry Decoupling by Group ['), oR = optOf(eRr, 'Entry Decoupling by Group ['), oO = optOf(eO, 'Entry Decoupling by Group [');
  var SECT = ['Logic Structure Analysis Report: "WS split"', '1. Overview', '2. Top 3 high-risk nodes', '3. Single-fault floor', '4. Top 3 recommended restructurings (ranking preference: Expected Survival E[Y])', '5. Scope and limits', 'Logic Auditor'];
  ok([eT, eRr, eO].every(function (t) { return cleanEn(t) && SECT.every(function (h) { return t.indexOf(h) >= 0; }) && /- Conclusion: /.test(t) && /W\(1\), worst-case retention after one fault: \d+\/\d+ \(/.test(t) && /E\[Y\], average retention under random faults: ≈ [\d.]+%/.test(t); }), 'buildPlainReport（lang: acad）：三份英文报告五个小节、结论与落款齐全，除半角引号内原样引用的节点名外不含任何中文或全角字符，不含 undefined / NaN / null / [object');
  ok(/^Entry Decoupling by Group \[Weight-preserving reliability certified \(adds structure\)\]/.test(oT) && /W_wt\(1\) goes from 0% to 25%; by the folding theorem \(Research Notes XXV\) W_wt\(k\) cannot decrease for any budget k/.test(oT) && /the entry has no downstream consumer, so E_wt\[Y\] is non-decreasing by linearity of expectation \(exact: 81\.5% → 87\.8%\)/.test(oT) && /it adds 1 entry node\(s\), so it is not a lossless improvement\./.test(oT) && /\n  Cost: \+1 node\(s\), \+0 edge\(s\) to prepare and maintain\./.test(oT) && !/Trade-off/.test(oT.split('\n')[0]) && !/drops/.test(oT), '英文报告（certified）：定性、保权底线（W_wt(1) 0% → 25% + 折叠定理）、均值分层（终端线性性 + 精确值）、结构成本（+1 node）逐项准确');
  ok(/^Entry Decoupling by Group \[Trade-off \(W_wt\(k\) no worse, E_wt\[Y\] drops\)\]/.test(oR) && /by the folding theorem \(Research Notes XXV\) W_wt\(k\) cannot decrease for any budget k; but downstream nodes now wait on several sub-entries at once, and /.test(oR) && oR.indexOf('E_wt[Y] by exact rational enumeration drops: ' + pc6(eR.before) + ' → ' + pc6(eR.after)) > 0 && /a trade-off: the weight-preserving floor is certified, the weight-preserving average verifiably drops/.test(oR) && /\n  Cost: \+\d+ node\(s\), \+\d+ edge\(s\)/.test(oR) && !/linearity/.test(oR) && !/not yet verified/.test(oR), '英文报告（curve_only_ey_refuted）：底线获折叠定理证明、下游合取导致保权均值精确下降（' + pc6(eR.before) + ' → ' + pc6(eR.after) + '），不提线性性');
  ok(/^Entry Decoupling by Group \[Trade-off \(W_wt\(k\) certified, E_wt\[Y\] open\)\]/.test(oO) && /by the folding theorem \(Research Notes XXV\) W_wt\(k\) cannot decrease for any budget k; E_wt\[Y\] is not yet verified \(the entry has downstream consumers, so linearity does not apply, and the graph exceeds the exact enumeration budget\)/.test(oO) && /a trade-off: the weight-preserving floor is certified, the weight-preserving average is not yet verified\./.test(oO) && /\n  Cost: \+\d+ node\(s\)/.test(oO) && !/drops/.test(oO) && !/exact rational enumeration/.test(oO), '英文报告（curve_only_ey_open）：底线获证、均值待核验并说明原因，不给出任何均值数字结论');
  var enAll = 0, enBad = 0;
  P.forEach(function (pr) { pr.views.forEach(function (v) { ['code', 'logic', 'workflow'].forEach(function (dom) { var g = S.parseDSL(v.dsl).graph, c = E.compile(g), ev = E.evaluate(c, {}), sg = E.surgeries(c, ev, 'linear', 1, { domain: dom, strict: true }), t = X.buildPlainReport(c, ev, sg, E.diagnose(ev, sg), { name: 'P', domain: dom, mode: 'floor', lang: 'acad' }); enAll++; if (!clean(t) || !SECT.slice(1, 4).every(function (h) { return t.indexOf(h) >= 0; }) || /[一二三四五]、|方案 \d|结论：|改动效果|当前问题|额外成本|注意：/.test(t)) enBad++; }); }); });
  var enNull = X.buildPlainReport(rT.c, rT.ev, null, null, { lang: 'acad' }), zhStill = X.buildPlainReport(rT.c, rT.ev, rT.sg, rT.dg, { name: '保权拆分', domain: 'logic' });
  ok(enAll > 0 && enBad === 0 && /Untitled graph/.test(enNull) && /still being computed/.test(enNull) && cleanEn(enNull) && /一、图谱概况/.test(zhStill) && /【保权可靠性获证（需新增结构）】/.test(zhStill) && zhStill === X.buildPlainReport(rT.c, rT.ev, rT.sg, rT.dg, { name: '保权拆分', domain: 'logic', lang: 'plain' }) && /lang: S\.lang \}\);/.test(rd('app.js').slice(rd('app.js').indexOf('function copyReport'))), '英文报告：全部内置案例 × 三档场景共 ' + enAll + ' 份都能生成，报告骨架（小节标题 / 方案 / 结论）没有残留中文；手术单未算完时如实说明；不传 lang 时中文报告逐字不变；界面复制报告时跟随当前语言');
  var mkD = function (o) { var d = { dominated: false, bounded: false, unresolved: 0, inadmissibleOpen: 0, searchBounded: false, capped: false, partial: false, bounds: { candidates: 4, capDropped: 0 } }; Object.keys(o).forEach(function (k) { d[k] = o[k]; }); return d; };
  var clE = function (d, ctx) { ctx = ctx || {}; ctx.lang = 'acad'; return X.conclusionLines(d, ctx).join('\n'); };
  var gp = { kind: 'unhub', strictLossless: true }, tp6 = { kind: 'backup', strictLossless: false };
  ok(/no strict-contract diagnosis was obtained/.test(clE(null)) && /a proven lossless improvement exists/.test(clE(mkD({ dominated: true }), { shown: [gp, tp6], surg: { list: [gp, tp6] } })) && /Only the 1 marked \[Lossless improvement\] \(option 1\) are strictly proven; the other 1 are not/.test(clE(mkD({ dominated: true }), { shown: [gp, tp6], surg: { list: [gp, tp6] } })) && /None of them is marked \[Lossless improvement\].*rank outside the top 1: 1 in total \(Remove the Relay Hub/.test(clE(mkD({ dominated: true }), { shown: [tp6], surg: { list: [tp6], offList: [gp] } })) && /this conclusion is incomplete: 2 candidate\(s\) are neither proven lossless nor refuted/.test(clE(mkD({ bounded: true, unresolved: 2 }))) && /neither "no lossless improvement exists" nor/.test(clE(mkD({ bounded: true, unresolved: 2 }))) && /all 4 candidate\(s\) actually evaluated are settled, and none of them is a lossless improvement/.test(clE(mkD({}))) && /does not rule out other lossless changes/.test(clE(mkD({}))) && [clE(null), clE(mkD({ dominated: true, partial: true, capped: true }), { shown: [], surg: {} }), clE(mkD({ bounded: true, inadmissibleOpen: 1 })), clE(mkD({}))].every(cleanEn), 'conclusionLines（lang: acad）：四种结论状态的英文写法与中文版逐条对应——只有标注 [Lossless improvement] 的方案算获证，结论不完整时两头都不下断言');
  var reps = [[rT, '保权可靠性获证（需新增结构）'], [rR, '权衡方案（保权底线不降，但均值下降）'], [rO, '权衡方案（保权底线获证，均值待核验）']].map(function (t) { var rep = X.buildPlainReport(t[0].c, t[0].ev, t[0].sg, t[0].dg, { name: '保权拆分', domain: 'logic' }); return clean(rep) && rep.indexOf('【' + t[1] + '】') > 0 && /按保权口径（把原入口的权重均分给/.test(rep); });
  ok(reps.every(Boolean), 'buildPlainReport：三种保权状态的方案在纯文本报告里带正确的定性与保权对照结论，不含 undefined / NaN / 已停用的旧说法');

  // 界面：默认严格证明口径 + 徽章
  var app6 = rd('app.js'), html6 = rd('index.html'), readme6 = rd('README.md');
  var sInit = app6.slice(app6.indexOf('var S = {'), app6.indexOf('function L(plain, acad)'));
  ok(/\bstrict: true\b/.test(sInit) && /strict: S\.domain === 'workflow' \|\| !!S\.strict/.test(app6) && /function setStrict/.test(app6) && /id="strictToggle"' \+ \(S\.strict \? ' checked' : ''\)/.test(app6) && /data-strict="0"/.test(app6) && /data-strict="1"/.test(app6) && /function legacyNote/.test(app6) && /旧口径命中（未获严格证明）/.test(app6), 'app.js：初始状态 S.strict === true（三档场景默认走严格证明口径）；手术单开关与偏好分析里的切换按钮保留，v1.3 兼容分支的代码与文案完整保留');
  ok(/默认按严格数学标准核验，每条结论都带证明或明确边界/.test(app6) && /关闭可对比旧版 v1\.3 宽松口径/.test(app6) && !/未开启：本场景默认沿用 v1\.3 的判定/.test(app6) && !/你手动打开的/.test(app6), 'app.js：开关说明改为平实说法，不再把 v1.3 口径描述成默认');
  ok(/保权可靠性获证 · 需新增 \+' \+ n \+ ' 个入口/.test(app6) && /Weight-Preserving Certified · \+' \+ n \+ ' nodes/.test(app6) && /保权底线不降 · 下游拉低均值/.test(app6) && /W_wt\(k\) Certified · E_wt\[Y\] Drops/.test(app6) && /保权底线获证 · 均值待核验/.test(app6) && /W_wt\(k\) Certified · E_wt\[Y\] Open/.test(app6), 'app.js：三种保权徽章的中英文文案逐字符合需求单');
  var wb = app6.slice(app6.indexOf('function weightedBadge'), app6.indexOf('function weightedHint'));
  ok(wb.length > 200 && !/badge green/.test(wb) && /p\.contract === 'strict' && !p\.strictLossless \? p\.weightedSplit : null/.test(app6) && /ws\.status !== 'unproven'/.test(app6) && /p\.strictLossless \? '<span class="badge green">' \+ \(p\.kind === 'cycle' && S\.domain !== 'code' \? L\('结构上无损，请先确认这条依赖能去掉'/.test(app6) && /: weightedBadge\(p\) \? weightedBadge\(p\) :/.test(app6), 'app.js：保权徽章只在严格口径下出现、排在绿色无损徽章之后且自身绝不是绿色；unproven 沿用原有徽章');
  ok(/\(p\.contract === 'strict' && p\.certStatus === 'open'\) \? '<span class="badge soft"[^>]*>' \+ L\('尚未获证（待核验）', 'Unresolved \(Not Yet Proven\)'\)/.test(app6), 'app.js（v1.5 遗留小问题）：严格口径下 certStatus === open 且无精确证伪的候选，卡片顶部显示柔和灰色的「尚未获证（待核验）」，不再显示橙色「权衡方案」');
  ok(/function weightedHint/.test(app6) && /X\.weightedNote\(ws, S\.lang === 'acad'\)/.test(app6) && /var w = weightedHint\(p\), core = proofHintCore\(p\);/.test(app6) && /return w \+ core;/.test(app6) && /等权口径（每个目标各算一份）的对照：/.test(app6) && /为什么不发绿色“无损优化”：它要新增 ' \+ n \+ ' 个入口节点/.test(app6) && /下游节点原来只等一个入口，现在要同时等多个子入口/.test(app6) && /Why no green lossless badge/.test(app6), 'app.js proofHint：拆分类手术补充保权证明说明（引用第 XXV 册折叠定理的结论句 + 为什么不发绿色「无损优化」+ 下游合取对均值的影响），中英文俱全');
  ok(/XVI–XXV 册/.test(html6) && !/XVI–XXIV/.test(html6) && /保权/.test(html6) && /v1\.6/.test(html6) && /以可靠性理论和故障树分析为基础，具体推导见配套研究笔记第 XVI–XXV 册/.test(readme6) && !/XVI–XXIV/.test(readme6) && /#+ v1\.6 更新/.test(readme6) && /weightedSplit/.test(readme6) && /折叠定理/.test(readme6) && /curve_only_ey_refuted/.test(readme6), 'README 与「? 介绍」弹窗：理论出处采用可靠性理论与故障树分析 + 配套研究笔记第 XVI–XXV 册，补充第 XXV 册保权入口拆分说明与 v1.6 变更记录');
  ok(OLD6.every(function (w) { return app6.indexOf(w) < 0 && html6.indexOf(w) < 0 && readme6.indexOf(w) < 0; }) && (!fs6.existsSync(path6.join(__dirname, 'meta.json')) || /亲手抽积木看连坐塌方/.test(rd('meta.json'))), '平实词表：v1.6 新增文案没有带回任何已停用的旧说法；presets.js（及存在时的 meta.json）未改动');
})();

console.log('Agent 插件 · agent-cli.js（CLI + MCP Server）、SKILL.md 与 v1.6.1 收口');
(function () {
  var fsA = require('fs'), pathA = require('path'), osA = require('os');
  var CLI = require('./agent-cli.js'), X = require('./explainer.js');
  var selfAudit = CLI.auditCodebase(__dirname, { domain: 'code' });
  ok(selfAudit && selfAudit.contract === 'strict' && selfAudit.metrics.nodes >= 4 && selfAudit.metrics.sccCount === 0 && selfAudit.losslessSurgeries.length === 0 && selfAudit.metrics.targetIds.indexOf('selftest.js') < 0 && selfAudit.scanStats.excludedTests >= 1 && typeof selfAudit.plainReport === 'string' && selfAudit.plainReport.length > 50 && JSON.stringify(selfAudit).length > 200, 'agent-cli.js auditCodebase：扫描 005-logic-auditor 本体默认略去 selftest.js（不把测试文件当业务目标），返回严格口径 JSON（0 循环、0 无损手术）');
  var withTests = CLI.auditCodebase(__dirname, { domain: 'code', includeTests: true });
  ok(withTests.scanStats.excludedTests === 0 && withTests.metrics.nodes > selfAudit.metrics.nodes, 'agent-cli.js：includeTests = true 时正常包含测试文件');
  ok(S.isTestFile('selftest.js') && S.isTestFile('src/Architecture211Test.java') && S.isTestFile('tests/foo.py') && S.isTestFile('a.spec.ts') && !S.isTestFile('app.js') && !S.isTestFile('src/main/JournalMod.java'), 'scanner.js isTestFile：准确识别 JS/TS/Py/Java/Rust 常见测试目录与测试文件名，不误杀生产代码');
  var onlyTests = S.buildCodeGraph([{ path: 'tests/a_test.js', text: "require('./b_test');" }, { path: 'tests/b_test.js', text: 'module.exports = 1;' }], { excludeTests: true });
  ok(onlyTests.stats.excludedTests === 0 && onlyTests.graph.nodes.length === 2, 'scanner.js buildCodeGraph：目录下全是测试文件时安全回退保留，不返回空图');
  ok(/^0 循环依赖 ｜ 最高风险节点：/.test(selfAudit.summary) && /单点底线 /.test(selfAudit.summary), 'explainer.js summarizeGraph（code 场景）：总览优先展示循环依赖与最高风险节点，再给目标数与单点底线');
  var cycAudit = CLI.auditDSL('A <- B\nB <- A\nT <- A [target]', { domain: 'code', name: 'loop-test' });
  var cycEn = CLI.auditDSL('A <- B\nB <- A\nT <- A [target]', { domain: 'code', name: 'loop-test', lang: 'acad' });
  ok(cycAudit.metrics.sccCount === 1 && cycAudit.losslessSurgeries.length >= 1 && cycAudit.losslessSurgeries[0].strictLossless === true && cycAudit.diagnosis.dominated === true && /^含 1 处循环依赖 ｜ /.test(cycAudit.summary) && /^1 feedback cycle\(s\) \| /.test(cycEn.summary), 'agent-cli.js auditDSL：循环图准确检出 sccCount = 1 与 strictLossless 无损切口，中英文 code 总览均把循环数放在最前');
  var negAudit = CLI.auditCodebase(__dirname, { domain: 'code', maxNodes: -5, maxFiles: 0 });
  ok(negAudit.scanStats.maxNodes === 80 && negAudit.metrics.nodes === selfAudit.metrics.nodes, 'agent-cli.js：非法非正 maxNodes / maxFiles 自动回退默认值，不静默裁切节点');
  var tmpD = fsA.mkdtempSync(pathA.join(osA.tmpdir(), 'la-cli-'));
  var cmp, cmpSplit;
  try {
    var f1 = pathA.join(tmpD, 'before.dsl'), f2 = pathA.join(tmpD, 'after.dsl'), f3 = pathA.join(tmpD, 'split.dsl');
    fsA.writeFileSync(f1, 'A <- B\nB <- A\nT <- A [target]\n');
    fsA.writeFileSync(f2, 'A\nB <- A\nT <- A [target]\n');
    fsA.writeFileSync(f3, 'A\nV [target]\nU1 <- A [target]\nU2 <- A [target]\n');
    var f0 = pathA.join(tmpD, 'pre_split.dsl');
    fsA.writeFileSync(f0, 'A\nV [target]\nU <- A [target]\n');
    cmp = CLI.compareAudits(f1, f2, { domain: 'code' });
    cmpSplit = CLI.compareAudits(f0, f3, { domain: 'code' });
  } finally {
    fsA.rmSync(tmpD, { recursive: true, force: true });
  }
  ok(cmp.status === 'improved' && cmp.targetsChanged === false && cmp.delta.sccCount === -1 && cmp.delta.losslessCount < 0, 'agent-cli.js compareAudits：改前有环 → 改后无环准确判为 improved');
  ok(cmpSplit.targetsChanged === true && cmpSplit.delta.targets === 1 && cmpSplit.status === 'inconclusive' && cmpSplit.caveats.length >= 1, 'agent-cli.js compareAudits：目标集变化时不把等权分母漂移（1/2 → 1/3）误判为退步，如实标记 targetsChanged 与 inconclusive');
  var rInit = CLI.handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  var rList = CLI.handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  var rCall = CLI.handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'audit_dsl', arguments: { dsl: 'A <- B\nB <- A\nT <- A [target]', domain: 'code' } } });
  var rBad = CLI.handleRpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  var rBadReq = CLI.handleRpc({ jsonrpc: '2.0', id: 5 });
  var rNotif = CLI.handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
  var rNotif2 = CLI.handleRpc({ jsonrpc: '2.0', method: 'notifications/roots/list_changed' });
  var callPayload = rCall && rCall.result && rCall.result.content && JSON.parse(rCall.result.content[0].text);
  ok(rInit.result.serverInfo.name === 'logic-auditor' && rList.result.tools.length === 4 && rList.result.tools.some(function (t) { return t.name === 'observe_dependencies'; }) && callPayload && callPayload.losslessSurgeries.length >= 1 && rBad.result.isError === true && rBadReq.error.code === -32600 && rNotif === null && rNotif2 === null, 'agent-cli.js MCP handleRpc：initialize / tools/list(4) / tools/call / 未知工具 isError / 任意无 id 通知不响应 / 非法请求 -32600 全协议链路通过');
  var skillTxt = fsA.readFileSync(pathA.join(__dirname, 'SKILL.md'), 'utf8');
  var readmeTxt = fsA.readFileSync(pathA.join(__dirname, 'README.md'), 'utf8');
  var changelogTxt = fsA.readFileSync(pathA.join(__dirname, 'CHANGELOG.md'), 'utf8');
  var htmlTxt = fsA.readFileSync(pathA.join(__dirname, 'index.html'), 'utf8');
  var expTxt = fsA.readFileSync(pathA.join(__dirname, 'explainer.js'), 'utf8');
  ok(/^---\nname: logic-auditor\n/.test(skillTxt) && /agent-cli\.js/.test(skillTxt) && changelogTxt.length > 5000 && Buffer.byteLength(readmeTxt, 'utf8') < 16384 && /CHANGELOG\.md/.test(readmeTxt), 'SKILL.md 规范齐全，README.md 精简至 16KB 以内并将详细历史拆入 CHANGELOG.md');
  ok(!/作者原创的?数学原理|author's original mathematics/.test(readmeTxt + htmlTxt + expTxt), '公开表述收口：README / index.html / explainer.js 不再笼统宣称“作者原创数学原理”，统一表述为可靠性理论与故障树分析基础 + 研究笔记具体推导');
  ok(S.isTestFile('test.js') && S.isTestFile('tests.py') && S.isTestFile('pkg/conftest.py') && S.isTestFile('a_tests.py') && S.isTestFile('FooTests.java') && !S.isTestFile('Contest.java') && !S.isTestFile('Latest.java') && !S.isTestFile('testing.py'), 'scanner.js isTestFile（补充模式）：准确识别 test.js / tests.py / conftest.py / *_tests.* / FooTests.java，同时不误杀 Contest.java / Latest.java / testing.py');
  ok(/Rust 支持单 crate 与 workspace 跨 crate 引用解析/.test(readmeTxt), 'README.md 如实说明 Rust 扫描器支持单 crate 与 workspace 跨 crate 引用解析并标注静态扫描边界');
  // 严格证明口径回归：非终端目标在解环后出度变 0 时，绝不允许凭空从 attackable 名单消失（白捡免疫）
  var atkDsl = '# domain: workflow\n草稿 <- 模板, 成品 [or]\n成品 <- 草稿, 审批 [target]';
  [true, false].forEach(function (stMode) {
    var ac = load(atkDsl), aev = E.evaluate(ac), asg = E.surgeries(ac, aev, 'floor', 1, { strict: stMode });
    var cutOr = asg.evaluated.filter(function (p) { return p.kind === 'cycle' && p.cuts[0].from === '成品' && p.cuts[0].to === '草稿'; })[0];
    var cutAnd = asg.evaluated.filter(function (p) { return p.kind === 'cycle' && p.cuts[0].from === '草稿' && p.cuts[0].to === '成品'; })[0];
    ok(!!cutOr && cutOr.strictLossless === false && cutOr.proof === '' && cutOr.certStatus === 'refuted' && cutOr.certGap === 'expected' && cutOr.eyExact && cutOr.eyExact.before === 0.729 && cutOr.eyExact.after === 0.6561 && cutOr.eyExact.cmp === -1, '严格口径防白捡免疫（strict=' + stMode + '）：剪断 成品→草稿（OR 入边）后锁定可打击名单，精确 E[Y] 0.729 → 0.6561 严格证伪，绝不误发无损证书');
    ok(!!cutAnd && cutAnd.strictLossless === true && cutAnd.proof === 'monotone' && cutAnd.certStatus === 'certified', '严格口径防白捡免疫（strict=' + stMode + '）：同一张图剪断 草稿→成品（AND 入边）仍正常获 monotone 无损证明');
  });
  var splitAtkDsl = 'a1 [group:G1]\na2 [group:G1]\nb1 [group:G2]\nE <- a1, a2, b1 [target]\nD <- E [group:G1] [target]';
  [true, false].forEach(function (stMode) {
    var sc = load(splitAtkDsl), sev = E.evaluate(sc), ssg = E.surgeries(sc, sev, 'floor', 1, { domain: 'logic', strict: stMode });
    var sp = ssg.evaluated.filter(function (p) { return p.kind === 'split'; })[0];
    ok(!!sp && sp.weightedSplit && sp.weightedSplit.eyExact && sp.weightedSplit.eyExact.before === 0.6561 && sp.weightedSplit.eyExact.after === 0.74925 && sp.eyExact && sp.eyExact.after === 0.756, '严格口径防白捡免疫（split 子入口继承，strict=' + stMode + '）：非终端入口 E 拆出无下游子入口 E@G2 时仍继承 E 的可打击资格，保权 E_wt[Y] = 0.74925、等权 E[Y] = 0.756，不凭空白捡 0% 自身失效率');
  });
})();

console.log('v1.7 · Rust 跨 crate 依赖解析、mod 声明分离与报告榜外计数对齐');
(function () {
  var fs7 = require('fs'), path7 = require('path'), os7 = require('os');
  var CLI7 = require('./agent-cli.js'), X7 = require('./explainer.js');
  var depMap = function (g) { var m = {}; g.nodes.forEach(function (n) { m[n.id] = n.deps.slice().sort(); }); return m; };

  // 1. Rust workspace 跨 crate 解析（Cargo.toml [package]/[lib] + 目录名兜底 + 第三方忽略 + Cargo.toml 不进节点表）
  var wsRes = S.buildCodeGraph([
    { path: 'crates/demo-gpio/Cargo.toml', text: '[package]\nname = "demo-gpio"\nversion = "0.1.0"\n' },
    { path: 'crates/demo-gpio/src/lib.rs', text: 'pub mod pin;\npub mod port;\npub use port::GpioError;\n' },
    { path: 'crates/demo-gpio/src/pin.rs', text: 'pub struct Pin;\n' },
    { path: 'crates/demo-gpio/src/port.rs', text: 'pub enum GpioError { Busy }\n' },
    { path: 'crates/hal-core/Cargo.toml', text: '[package]\nname = "hal-core-pkg"\n[lib]\nname = "custom_hal"\n' },
    { path: 'crates/hal-core/src/lib.rs', text: 'pub trait Hal {}\n' },
    { path: 'crates/no-toml-util/src/lib.rs', text: 'pub fn helper() {}\n' },
    { path: 'crates/demo-app/Cargo.toml', text: '[package]\nname = "demo-app"\n' },
    { path: 'crates/demo-app/src/main.rs', text: 'use std::fmt;\nuse serde::Serialize;\nuse demo_gpio::pin::Pin;\nuse demo_gpio::GpioError;\nuse ::custom_hal::*;\nextern crate no_toml_util;\nfn main() {}\n' }
  ]);
  var dm1 = depMap(wsRes.graph);
  ok(wsRes.stats.langs.rs === 6 && Object.keys(wsRes.stats.langs).join(',') === 'rs' && wsRes.stats.files === 6 && !wsRes.graph.nodes.some(function (n) { return /Cargo\.toml/.test(n.id); }), 'v1.7 Rust 跨 crate：Cargo.toml 仅用于包名索引，绝不进入节点表与 stats.langs');
  ok(dm1['demo-app/src/main.rs'] && dm1['demo-app/src/main.rs'].indexOf('demo-gpio/src/pin.rs') >= 0 && dm1['demo-app/src/main.rs'].indexOf('demo-gpio/src/lib.rs') >= 0 && dm1['demo-app/src/main.rs'].indexOf('hal-core/src/lib.rs') >= 0 && dm1['demo-app/src/main.rs'].indexOf('no-toml-util/src/lib.rs') >= 0 && dm1['demo-gpio/src/lib.rs'].indexOf('demo-gpio/src/port.rs') >= 0 && dm1['demo-gpio/src/lib.rs'].indexOf('demo-gpio/src/pin.rs') < 0, 'v1.7 Rust 跨 crate：准确解析 Cargo.toml [package]/[lib] 名称、无 Cargo.toml 目录名兜底、直连子模块 pin.rs 与顶层符号回退 lib.rs -> port.rs，纯 pub mod pin 不连冗余边，第三方 std/serde 静默跳过');

  // 2. agent-cli.js 目录扫描自动读取 Cargo.toml 并产出跨 crate 依赖
  var tmpR = fs7.mkdtempSync(path7.join(os7.tmpdir(), 'la-rs-'));
  var cliRs;
  try {
    fs7.mkdirSync(path7.join(tmpR, 'crates', 'pkg-a', 'src'), { recursive: true });
    fs7.mkdirSync(path7.join(tmpR, 'crates', 'pkg-b', 'src'), { recursive: true });
    fs7.writeFileSync(path7.join(tmpR, 'crates', 'pkg-a', 'Cargo.toml'), '[package]\nname = "pkg-a"\n[lib]\nname = "alpha_lib"\n');
    fs7.writeFileSync(path7.join(tmpR, 'crates', 'pkg-a', 'src', 'lib.rs'), 'pub fn a() {}\n');
    fs7.writeFileSync(path7.join(tmpR, 'crates', 'pkg-b', 'Cargo.toml'), '[package]\nname = "pkg-b"\n');
    fs7.writeFileSync(path7.join(tmpR, 'crates', 'pkg-b', 'src', 'main.rs'), 'use alpha_lib::a;\nfn main() { a(); }\n');
    cliRs = CLI7.auditCodebase(tmpR, { domain: 'code' });
  } finally {
    fs7.rmSync(tmpR, { recursive: true, force: true });
  }
  ok(cliRs && cliRs.metrics.nodes === 2 && cliRs.metrics.edges === 1 && cliRs.metrics.sccCount === 0 && cliRs.metrics.targetIds.indexOf('pkg-b/src/main.rs') >= 0, 'v1.7 agent-cli.js：自动采集磁盘上的 Cargo.toml 识别自定义 [lib] name = "alpha_lib" 并连通跨 crate 边');

  // 3. pub mod 声明 vs 真实依赖（stm32 假环消除 + 嵌套块注释 + 原始字符串 + 同行/属性 mod + 真实调用边）
  var stm = S.buildCodeGraph([
    { path: 'src/stm32/mod.rs', text: 'pub mod f1;\npub trait Hal {}\n' },
    { path: 'src/stm32/f1.rs', text: 'use super::Hal;\npub struct F1;\n' }
  ]);
  var stmC = E.compile(stm.graph), dmStm = depMap(stm.graph);
  ok(stmC.cyclic.length === 0 && dmStm['f1.rs'].join(',') === 'mod.rs' && dmStm['mod.rs'].length === 0, 'v1.7 Rust mod 分离：stm32/mod.rs 纯 pub mod f1 + f1.rs use super::Hal 只生成单向边 f1.rs -> mod.rs，0 假环');

  var nestedCmt = S.buildCodeGraph([
    { path: 'src/lib.rs', text: 'mod x;\n/* outer /* inner */ x::run(); */\nconst S: &str = r#"x::run();"#;\npub trait T {}\n' },
    { path: 'src/x.rs', text: 'use super::T;\npub fn run() {}\n' }
  ]);
  var ncC = E.compile(nestedCmt.graph), dmNc = depMap(nestedCmt.graph);
  ok(ncC.cyclic.length === 0 && dmNc['x.rs'].join(',') === 'lib.rs' && dmNc['lib.rs'].length === 0, 'v1.7 Rust 词法清理：嵌套块注释 /* /* */ */ 与原始字符串 r#"..."# 中的 x::run() 不产生虚假依赖或假环');

  var sameLine = S.buildCodeGraph([
    { path: 'crates/b/Cargo.toml', text: '[package]\nname = "b"\n' },
    { path: 'crates/b/src/lib.rs', text: 'pub struct RemoteB;\n' },
    { path: 'crates/app/src/main.rs', text: '#[cfg(unix)] mod cfg; mod a; mod b; use b::Foo; fn main() { cfg::run(); }\n' },
    { path: 'crates/app/src/cfg.rs', text: 'pub fn run() {}\n' },
    { path: 'crates/app/src/a.rs', text: 'pub fn unused() {}\n' },
    { path: 'crates/app/src/b.rs', text: 'pub struct Foo;\n' }
  ]);
  var dmSl = depMap(sameLine.graph);
  ok(dmSl['main.rs'] && dmSl['main.rs'].indexOf('cfg.rs') >= 0 && dmSl['main.rs'].indexOf('b.rs') >= 0 && dmSl['main.rs'].indexOf('a.rs') < 0 && !dmSl['b/src/lib.rs'] && sameLine.graph.nodes.length === 3, 'v1.7 Rust 同行与属性 mod 声明：准确识别 #[cfg(unix)] mod cfg; mod a; mod b;，保留 cfg::run() 与本地 use b::Foo 边，不误连同名远端 crate b，不给纯声明 a 建边');

  // 4. src/lib.rs 与 src/main.rs 并存时的父模块归属（super:: 指向声明它的入口）
  var dualRoot = S.buildCodeGraph([
    { path: 'src/lib.rs', text: 'pub fn lib_api() {}\n' },
    { path: 'src/main.rs', text: 'mod cfg;\npub struct Config;\nfn main() { cfg::run(); }\n' },
    { path: 'src/cfg.rs', text: 'use super::Config;\npub fn run() {}\n' }
  ]);
  var drC = E.compile(dualRoot.graph), dmDr = depMap(dualRoot.graph);
  ok(drC.cyclic.length === 1 && dmDr['main.rs'].join(',') === 'cfg.rs' && dmDr['cfg.rs'].join(',') === 'main.rs' && !dmDr['lib.rs'], 'v1.7 Rust lib/main 并存：cfg.rs 由 main.rs 声明 mod cfg 时，use super::Config 精确归属 main.rs（检出 main<->cfg 真环），绝不误连独立的 lib.rs');

  // 5. 真实 5 文件 Rust 循环依赖 100% 检出（模拟多模块 GPIO crate）
  var gpio = S.buildCodeGraph([
    { path: 'src/lib.rs', text: 'pub mod family;\npub mod pin;\npub mod port;\npub mod board;\npub mod config;\n' },
    { path: 'src/family.rs', text: 'use super::port::GpioError;\npub struct Family;\n' },
    { path: 'src/pin.rs', text: 'use super::family::Family;\npub struct Pin;\n' },
    { path: 'src/port.rs', text: 'use super::pin::Pin;\npub enum GpioError { E }\n' },
    { path: 'src/board.rs', text: 'use super::port::GpioError;\nuse super::config::Cfg;\n' },
    { path: 'src/config.rs', text: 'use super::board::Board;\n' }
  ]);
  var gpioC = E.compile(gpio.graph);
  ok(gpioC.cyclic.length >= 1 && gpioC.inCycle[gpioC.idx['family.rs']] && gpioC.inCycle[gpioC.idx['pin.rs']] && gpioC.inCycle[gpioC.idx['port.rs']] && !gpioC.idx['lib.rs'], 'v1.7 Rust 真环回归：真实互相 use super:: 的多文件循环 100% 检出，且纯 pub mod 列表的 lib.rs 不制造假边');

  // 6. provenNote / provenNoteEn 与 surg.offList 对齐（备选无损解环切口单独说明，不误报榜外独立卡片数）
  var c2 = E.compile(S.parseDSL('A <- B\nB <- C\nC <- D\nD <- A\nT <- A [target]').graph), ev2 = E.evaluate(c2);
  var sg2 = E.surgeries(c2, ev2, 'floor', 1, { domain: 'code', strict: true }), dg2 = E.diagnose(ev2, sg2);
  var repCn = X7.buildPlainReport(c2, ev2, sg2, dg2, { name: 'cycle-offlist', domain: 'code' });
  var repEn = X7.buildPlainReport(c2, ev2, sg2, dg2, { name: 'cycle-offlist', domain: 'code', lang: 'acad' });
  ok(sg2.offList.length === 0 && sg2.list.length === 3 && sg2.evaluated.filter(function (p) { return p.strictLossless && p.kind === 'cycle'; }).length === 4 && !/名之外，共 \d+ 个/.test(repCn) && /另有 1 个备选无损解环切口/.test(repCn) && !/rank outside the top/.test(repEn) && /1 alternate lossless cycle cut\(s\)/.test(repEn), 'v1.7 provenNote 对齐：4 边环榜上 3 条、offList 为空时，中英文报告不再误报“排在前 N 名之外”，而是客观附注 1 个备选无损解环切口');

  // 7. 审查修复回归：内联 mod tests / mod inner 的 super:: 层级、转义字符 '\'' 词法边界与子模块 crate:: 遮蔽
  var inlineTest = S.buildCodeGraph([
    { path: 'src/lib.rs', text: 'pub mod foo;\npub use foo::Foo;\npub struct Top;\n' },
    { path: 'src/foo.rs', text: 'pub struct Foo;\nmod inner { use super::Foo; }\n#[cfg(test)]\nmod tests {\n  use super::*;\n  #[test] fn t() { let _ = Foo; }\n}\n' }
  ]);
  var itC = E.compile(inlineTest.graph), dmIt = depMap(inlineTest.graph);
  ok(itC.cyclic.length === 0 && dmIt['lib.rs'].join(',') === 'foo.rs' && dmIt['foo.rs'].length === 0, 'v1.7 审查修复：#[cfg(test)] mod tests { use super::*; } 与内联 mod inner { use super::Foo; } 不再把 foo.rs 误连回 lib.rs 制造假环');

  var inlineUp = S.buildCodeGraph([
    { path: 'src/lib.rs', text: 'pub mod foo;\npub struct Top;\n' },
    { path: 'src/foo.rs', text: 'mod inner { use super::super::Top; }\n' }
  ]);
  var dmIu = depMap(inlineUp.graph);
  ok(dmIu['foo.rs'] && dmIu['foo.rs'].join(',') === 'lib.rs', 'v1.7 审查修复：内联 mod inner { use super::super::Top; } 正确爬出 1 层文件父级连到 lib.rs');

  var escQuote = S.buildCodeGraph([
    { path: 'src/lib.rs', text: "mod a;\nfn f() { let _ = ['\\'', '\"']; let _ = \"a::boom();\"; }\n" },
    { path: 'src/a.rs', text: 'use super::f;\n' }
  ]);
  var eqC = E.compile(escQuote.graph), dmEq = depMap(escQuote.graph);
  ok(eqC.cyclic.length === 0 && dmEq['a.rs'].join(',') === 'lib.rs' && dmEq['lib.rs'].length === 0, 'v1.7 审查修复：字符字面量 \'\\\'\' 转义不再导致后续字符串 "a::boom();" 错位成活代码');

  var shadowCrate = S.buildCodeGraph([
    { path: 'src/lib.rs', text: 'pub mod pin;\npub mod sub;\n' },
    { path: 'src/pin.rs', text: 'pub fn foo() {}\n' },
    { path: 'src/sub/mod.rs', text: 'mod pin;\nuse crate::pin::foo;\npub fn run() { crate::pin::foo(); }\n' },
    { path: 'src/sub/pin.rs', text: 'pub fn local() {}\n' }
  ]);
  var dmSc = depMap(shadowCrate.graph);
  ok(dmSc['sub/mod.rs'] && dmSc['sub/mod.rs'].join(',') === 'pin.rs', 'v1.7 审查修复：非根文件 src/sub/mod.rs 中调用 crate::pin::foo() 不再误连子模块 src/sub/pin.rs');
})();

console.log('v1.8 · 过滤 TS 纯类型导入、代码符号搬家（extract）与单点底线客观说明');
(function () {
  var fs8 = require('fs'), path8 = require('path'), os8 = require('os');
  var CLI8 = require('./agent-cli.js'), X8 = require('./explainer.js');
  var depMap = function (g) { var m = {}; g.nodes.forEach(function (n) { m[n.id] = n.deps.slice().sort(); }); return m; };
  var impMap = function (g) { var m = {}; g.nodes.forEach(function (n) { m[n.id] = n.imports || null; }); return m; };

  // 1. TS 纯类型导入过滤（默认忽略；混合导入只记真实值；includeTypeImports=true 可保留）
  var tsFiles = [
    { path: 'src/index.ts', text: "import type { Store } from './store';\nimport { type SubA, type SubB } from './subs';\nexport type { Meta } from './meta';\nimport { type Opt, run } from './core';\nrun();\n" },
    { path: 'src/store.ts', text: 'export interface Store { id: string; }\n' },
    { path: 'src/subs.ts', text: 'export type SubA = number; export type SubB = string;\n' },
    { path: 'src/meta.ts', text: 'export interface Meta {}\n' },
    { path: 'src/core.ts', text: 'export type Opt = boolean; export function run() {}\n' }
  ];
  var tsDef = S.buildCodeGraph(tsFiles), dmTs = depMap(tsDef.graph), imTs = impMap(tsDef.graph);
  ok(tsDef.graph.nodes.length === 2 && dmTs['index.ts'].join(',') === 'core.ts' && imTs['index.ts'] && imTs['index.ts']['core.ts'].join(',') === 'run', 'v1.8 TS import type 过滤：默认跳过 import type / export type / 纯 type 具名项，混合导入保留边且 imports 仅记录真实值 run');
  var tsInc = S.buildCodeGraph(tsFiles, { includeTypeImports: true }), dmTsInc = depMap(tsInc.graph);
  ok(tsInc.graph.nodes.length === 5 && dmTsInc['index.ts'].length === 4, 'v1.8 TS includeTypeImports = true：显式开启时保留全部类型导入边');

  // 2. TS 符号搬家复现（ws.ts 的 stderrLogger 拖累轻量入口 index.ts，同时共用 config.ts 导致 W(1) = 0%）
  var mcpFiles = [
    { path: 'src/config.ts', text: 'export const CFG = 1;\n' },
    { path: 'src/ws.ts', text: "import { CFG } from './config';\nexport function startWs() { return CFG; }\nexport function stopWs() {}\nexport function broadcast() {}\nexport function stderrLogger(m: string) { console.error(m); }\n" },
    { path: 'src/client.ts', text: "import { stderrLogger } from './ws';\nimport { CFG } from './config';\nexport function send() { stderrLogger(String(CFG)); }\n" },
    { path: 'src/index.ts', text: "import { send } from './client';\nimport { CFG } from './config';\nsend(); console.log(CFG);\n" },
    { path: 'src/broker.ts', text: "import { startWs, stopWs, broadcast } from './ws';\nimport { CFG } from './config';\nstartWs(); stopWs(); broadcast(); console.log(CFG);\n" }
  ];
  var mcpG = S.buildCodeGraph(mcpFiles).graph;
  var mcpC = E.compile(mcpG), mcpEv = E.evaluate(mcpC);
  var mcpSg = E.surgeries(mcpC, mcpEv, 'floor', 1, { domain: 'code', strict: true });
  var mcpDg = E.diagnose(mcpEv, mcpSg);
  var extWs = mcpSg.evaluated.filter(function (p) { return p.kind === 'extract' && p.node === 'ws.ts' && p.symbols.join(',') === 'stderrLogger'; })[0];
  ok(!!extWs && extWs.callers.join(',') === 'client.ts' && extWs.assumedIndependent === true && extWs.hostBlastBefore === 2 && extWs.hostBlastAfter === 1 && extWs.decoupledTargets.join(',') === 'index.ts', 'v1.8 TS 符号搬家：检出 ws.ts 的 stderrLogger（callers = client.ts），术后 ws.ts 爆炸半径由 2/2 降至 1/2，index.ts 不再受牵连');
  ok(!mcpSg.evaluated.some(function (p) { return p.kind === 'extract' && (p.node === 'config.ts' || p.node === 'client.ts'); }) && mcpSg.list[0] === extWs, 'v1.8 防伪搬家（空壳孤儿过滤）：绝不对全部调用方共用同一符号的 config.ts / 单调用方 client.ts 产出伪搬家，ws.ts::stderrLogger 排第 1');
  ok(extWs.dNodes === 1 && extWs.costNoWorse === false && extWs.strictLossless === false && extWs.lossless === false && extWs.certStatus === 'refuted' && extWs.certGap === 'cost', 'v1.8 严格成本纪律：符号搬家新增 1 个文件（dNodes = +1），绝不颁发绿色无损标签（certStatus = refuted / cost）');
  var exCn = X8.explainSurgery(mcpC, mcpEv, extWs, { domain: 'code' }), exEn = X8.explainSurgery(mcpC, mcpEv, extWs, { domain: 'code', lang: 'acad' });
  var repMcpCn = X8.buildPlainReport(mcpC, mcpEv, mcpSg, mcpDg, { name: 'mcp-demo', domain: 'code' });
  var repMcpEn = X8.buildPlainReport(mcpC, mcpEv, mcpSg, mcpDg, { name: 'mcp-demo', domain: 'code', lang: 'acad' });
  ok(exCn.title === '把 ws.ts 的 stderrLogger 单独拆出' && exCn.verdict === '权衡方案（需新增文件）' && exCn.steps.length === 3 && /不依赖/.test(exCn.impact) && /需要新增 1 个独立文件/.test(exCn.costNote) && !/undefined|NaN|有得有失/.test(JSON.stringify(exCn) + repMcpCn), 'v1.8 explainer 中文：符号搬家标题、定性、三步清单、效果前提与成本说明齐全，零禁用旧词');
  ok(exEn.title === 'Extract stderrLogger from ws.ts' && exEn.verdict === 'Trade-off (adds 1 file)' && exEn.steps.length === 3 && /do not depend/.test(exEn.impact) && !/[\u4e00-\u9fff]/.test(JSON.stringify(exEn) + repMcpEn), 'v1.8 explainer 英文：符号搬家与报告零中文残留、零 undefined/NaN');
  ok(/全部 2 个入口都共用底层文件「config\.ts」.*单点底线为 0% 属常见结构/.test(repMcpCn) && /Note on W\(1\) = 0%: all 2 entries share the foundation file "config\.ts"/.test(repMcpEn), 'v1.8 W(1)=0% 客观说明：代码场景多入口共用底层文件时，中英文报告均客观说明属常见结构');

  // 3. Rust 多调用方符号搬家复现（family/board/config 均只借用 port.rs 的 GpioError）
  var rsExtFiles = [
    { path: 'src/lib.rs', text: 'pub mod family;\npub mod pin;\npub mod port;\npub mod board;\npub mod config;\n' },
    { path: 'src/family.rs', text: 'use super::port::GpioError;\npub struct Family;\n' },
    { path: 'src/pin.rs', text: 'use super::family::Family;\npub struct Pin;\n' },
    { path: 'src/port.rs', text: 'use super::pin::Pin;\npub struct Port(pub Pin);\npub enum GpioError { E }\n' },
    { path: 'src/board.rs', text: 'use super::port::GpioError;\nuse super::config::Cfg;\n' },
    { path: 'src/config.rs', text: 'use super::port::GpioError;\nuse super::board::Board;\n' }
  ];
  var rsExtG = S.buildCodeGraph(rsExtFiles).graph, rsExtC = E.compile(rsExtG), rsExtEv = E.evaluate(rsExtC);
  var rsExtSg = E.surgeries(rsExtC, rsExtEv, 'floor', 1, { domain: 'code', strict: true });
  var extGpio = rsExtSg.evaluated.filter(function (p) { return p.kind === 'extract' && p.node === 'port.rs' && p.symbols.join(',') === 'GpioError'; })[0];
  ok(!!extGpio && extGpio.callers.join(',') === 'board.rs,config.rs,family.rs' && extGpio.cycNodesAfter < extGpio.cycNodesBefore && extGpio.strictLossless === false, 'v1.8 Rust 多调用方符号搬家：合并 board.rs / config.rs / family.rs 对 port.rs::GpioError 的借用，术后循环节点数严格减少且不误发无损标');

  // 4. 非具名导入保守不误报（import * as / 混合命名空间导入 / Python from ... import *）
  var wildG = S.buildCodeGraph([
    { path: 'src/ws.ts', text: 'export function a() {}\nexport function b() {}\n' },
    { path: 'src/c1.ts', text: "import * as ws from './ws';\nws.a();\n" },
    { path: 'src/c2.ts', text: "import { a } from './ws';\nimport * as wsAll from './ws';\na(); wsAll.b();\n" },
    { path: 'src/app.ts', text: "import './c1'; import './c2';\n" }
  ]).graph;
  var wildC = E.compile(wildG), wildSg = E.surgeries(wildC, E.evaluate(wildC), 'floor', 1, { domain: 'code', strict: true });
  ok(!wildSg.evaluated.some(function (p) { return p.kind === 'extract' && p.node === 'ws.ts'; }), 'v1.8 保守原则：命名空间导入或混合整包导入时绝不生成 extract 候选');

  // 5. Python 具名导入提取 + agent-cli.js JSON 透出 extract 字段 + 3 文件纯根共享无伪搬家
  var pyExt = S.buildCodeGraph([
    { path: 'pkg/helper.py', text: 'def tiny(): pass\n' },
    { path: 'pkg/a.py', text: 'from .helper import tiny\n' },
    { path: 'pkg/b.py', text: 'from .helper import *\n' }
  ]);
  var imPy = impMap(pyExt.graph);
  ok(imPy['a.py'] && imPy['a.py']['helper.py'].join(',') === 'tiny' && !imPy['b.py'], 'v1.8 Python 边级符号采集：from .helper import tiny 记录具名符号，from .helper import * 保守不记录');

  var rootOnlyG = S.buildCodeGraph([
    { path: 'src/host.ts', text: 'export const X = 1;\n' },
    { path: 'src/a.ts', text: "import { X } from './host'; console.log(X);\n" },
    { path: 'src/b.ts', text: "import { X } from './host'; console.log(X);\n" }
  ]).graph;
  var rootOnlyC = E.compile(rootOnlyG), rootOnlySg = E.surgeries(rootOnlyC, E.evaluate(rootOnlyC), 'floor', 1, { domain: 'code', strict: true });
  ok(!rootOnlySg.evaluated.some(function (p) { return p.kind === 'extract'; }), 'v1.8 审查修复：3 文件 host.ts <- a.ts, b.ts（全体调用方共用唯一符号）不产生空壳孤儿 extract 手术');

  var tmpTs = fs8.mkdtempSync(path8.join(os8.tmpdir(), 'la-ext-'));
  var cliExt;
  try {
    fs8.mkdirSync(path8.join(tmpTs, 'src'), { recursive: true });
    mcpFiles.forEach(function (f) { fs8.writeFileSync(path8.join(tmpTs, f.path), f.text); });
    cliExt = CLI8.auditCodebase(tmpTs, { domain: 'code' });
  } finally {
    fs8.rmSync(tmpTs, { recursive: true, force: true });
  }
  var cliExtItem = cliExt && cliExt.otherSurgeries.filter(function (x) { return x.kind === 'extract' && x.node === 'ws.ts' && x.symbols.join(',') === 'stderrLogger'; })[0];
  ok(!!cliExtItem && cliExtItem.callers.join(',') === 'client.ts' && cliExtItem.assumedIndependent === true && cliExtItem.decoupledTargets.join(',') === 'index.ts' && JSON.stringify(cliExt).length > 100, 'v1.8 agent-cli.js：auditCodebase JSON 完整透出 extract 的 symbols / callers / assumedIndependent / decoupledTargets');
})();

console.log('v1.8.1 · Cargo [[bin]]、符号搬家同文件依赖与前置过滤、Rust 正文全限定路径');
(function () {
  var fs9 = require('fs'), path9 = require('path');
  var depMap = function (g) { var m = {}; g.nodes.forEach(function (n) { m[n.id] = n.deps.slice().sort(); }); return m; };

  // 1. Cargo.toml [[bin]] 数组表头不覆盖 [package] name，且二进制入口与无 use 限定路径调用完整入图
  var binRes = S.buildCodeGraph([
    { path: 'crates/demo-router/Cargo.toml', text: '[package]\nname = "demo-router"\nversion = "0.1.0"\n\n[[bin]]\nname = "demo-tool"\npath = "src/bin/demo-router.rs"\n\n[[bin]]\nname = "demo-daemon"\npath = "src/bin/daemon.rs"\n' },
    { path: 'crates/demo-router/src/lib.rs', text: 'pub mod tui;\npub mod cfg;\npub fn boot() {}\n' },
    { path: 'crates/demo-router/src/tui.rs', text: 'pub struct State;\npub fn run() {}\n' },
    { path: 'crates/demo-router/src/cfg.rs', text: 'pub fn load() -> u32 { 1 }\n' },
    { path: 'crates/demo-router/src/bin/demo-router.rs', text: 'fn helper(_s:demo_router::tui::State) {}\nfn main() { demo_router::tui::run(); ::demo_router::boot(); }\n' },
    { path: 'crates/demo-router/src/bin/daemon.rs', text: 'use demo_router::cfg::load;\nfn main() { let _ = load(); }\n#[cfg(test)]\nmod tests {\n  fn t() { demo_router::tui::run(); }\n}\n' }
  ]);
  var dmBin = depMap(binRes.graph), cBin = E.compile(binRes.graph);
  var tBin = cBin.targets.map(function (i) { return cBin.g.nodes[i].id; }).sort();
  ok(dmBin['bin/demo-router.rs'] && dmBin['bin/demo-router.rs'].indexOf('tui.rs') >= 0 && dmBin['bin/demo-router.rs'].indexOf('lib.rs') >= 0 && dmBin['bin/daemon.rs'] && dmBin['bin/daemon.rs'].join(',') === 'cfg.rs' && tBin.join(',') === 'bin/daemon.rs,bin/demo-router.rs', 'v1.8.1 Cargo [[bin]] + Rust 正文限定路径：[[bin]] 不覆盖 [package] name，demo-router.rs 通过正文 demo_router::tui::run() 与 ::demo_router::boot() 准确连通，#[cfg(test)] 内调用不误连');

  // 1b. 正文 super:: / crate:: 无 use 调用与内联 mod 深度隔离
  var bodyRel = S.buildCodeGraph([
    { path: 'src/lib.rs', text: 'pub mod a;\npub mod b;\npub fn top() {}\n' },
    { path: 'src/a.rs', text: 'pub fn call_b() { super::b::work(); crate::top(); }\nmod inner { fn local() {} fn run() { super::call_b(); } }\n' },
    { path: 'src/b.rs', text: 'pub fn work() {}\n' }
  ]);
  var dmBr = depMap(bodyRel.graph), cBr = E.compile(bodyRel.graph);
  ok(cBr.cyclic.length === 0 && dmBr['a.rs'] && dmBr['a.rs'].join(',') === 'b.rs,lib.rs' && dmBr['b.rs'].length === 0 && dmBr['lib.rs'].length === 0, 'v1.8.1 Rust 正文 super:: / crate:: 无 use 解析：a.rs 准确连通 b.rs 与 lib.rs，内联 mod inner 的 super:: 不制造假环');

  // 2. 同文件符号依赖检查（TS 服务端模块：startWs 调用同文件 stderrLogger & attachEventTransport，被筛掉；独立的 stderrLogger 排第一）
  var tsSrvFiles = [
    { path: 'src/config.ts', text: 'export const CFG = { url: "ws://local" };\n' },
    { path: 'src/ws.ts', text: "import { CFG } from './config';\nfunction attachEventTransport(u: string) { return u; }\nexport function stderrLogger(m: string): void { console.error(m); }\nexport async function startWs(): Promise<{ ok: boolean }> { attachEventTransport(CFG.url); stderrLogger('go'); return { ok: true }; }\nexport function inlineObjRet(): { ok: boolean } { attachEventTransport('x'); return { ok: true }; }\nexport function stopWs() {}\n" },
    { path: 'src/client.ts', text: "import { stderrLogger } from './ws';\nimport { CFG } from './config';\nexport function send() { stderrLogger(CFG.url); }\n" },
    { path: 'src/index.ts', text: "import { send } from './client';\nimport { CFG } from './config';\nsend(); console.log(CFG);\n" },
    { path: 'src/broker.ts', text: "import { startWs } from './ws';\nimport { CFG } from './config';\nstartWs(); console.log(CFG);\n" },
    { path: 'src/admin.ts', text: "import { inlineObjRet } from './ws';\nimport { CFG } from './config';\ninlineObjRet(); console.log(CFG);\n" }
  ];
  var tsSrvG = S.buildCodeGraph(tsSrvFiles).graph;
  var tsSrvC = E.compile(tsSrvG), tsSrvSg = E.surgeries(tsSrvC, E.evaluate(tsSrvC), 'floor', 1, { domain: 'code', strict: true });
  var tsSrvExts = tsSrvSg.evaluated.filter(function (p) { return p.kind === 'extract' && p.node === 'ws.ts'; });
  ok(tsSrvExts.length === 1 && tsSrvExts[0].symbols.join(',') === 'stderrLogger' && tsSrvSg.list[0] === tsSrvExts[0] && !tsSrvSg.evaluated.some(function (p) { return p.kind === 'extract' && (p.symbols.indexOf('startWs') >= 0 || p.symbols.indexOf('inlineObjRet') >= 0); }), 'v1.8.1 TS 同文件依赖检查：startWs 与带内联对象返回类型的 inlineObjRet 均引用同文件符号而被筛掉，独立符号 stderrLogger 稳居第 1');

  // 2b. 双符号自包含组（helperA 调用 helperB）：单独搬 helperA 被拒，但 { helperA, helperB } 一起搬放行
  var pairFiles = [
    { path: 'src/core.ts', text: 'export function helperB(x: number) { return x + 1; }\nexport function helperA(x: number) { return helperB(x) * 2; }\nexport function mainWork() { return 0; }\n' },
    { path: 'src/cSolo.ts', text: "import { helperA } from './core';\nexport const v1 = helperA(1);\n" },
    { path: 'src/cPair.ts', text: "import { helperA, helperB } from './core';\nexport const v2 = helperA(1) + helperB(2);\n" },
    { path: 'src/cMain.ts', text: "import { mainWork } from './core';\nexport const v3 = mainWork();\n" }
  ];
  var pairG = S.buildCodeGraph(pairFiles).graph, pairC = E.compile(pairG);
  var pairSg = E.surgeries(pairC, E.evaluate(pairC), 'floor', 1, { domain: 'code', strict: true });
  ok(!pairSg.evaluated.some(function (p) { return p.kind === 'extract' && p.symbols.join(',') === 'helperA'; }) && pairSg.evaluated.some(function (p) { return p.kind === 'extract' && p.symbols.join(',') === 'helperA,helperB'; }), 'v1.8.1 双符号自包含组：单搬依赖 helperB 的 helperA 被拒绝，而成对搬走 { helperA, helperB } 允许通过');

  // 2c. Rust impl 同文件依赖 + packet/mod.rs 保留 pub mod 公开面 + 环内跨文件依赖 symExt 不误报解环
  var rsSelfFiles = [
    { path: 'src/packet/mod.rs', text: 'pub mod header;\npub mod payload;\nuse super::peer::PeerCtx;\npub struct Router;\nimpl Router { pub fn route(&self) { local_helper(); } }\nfn local_helper() {}\npub fn uses_peer(_p: PeerCtx) {}\npub fn decode_packet_id(b: &[u8]) -> u16 { b[0] as u16 }\n' },
    { path: 'src/packet/header.rs', text: 'use super::decode_packet_id;\npub fn h() -> u16 { decode_packet_id(&[1]) }\n' },
    { path: 'src/packet/payload.rs', text: 'use super::decode_packet_id;\npub fn p() -> u16 { decode_packet_id(&[2]) }\n' },
    { path: 'src/peer.rs', text: 'use crate::packet::{Router, uses_peer, decode_packet_id};\npub struct PeerCtx;\npub fn go() { let _ = decode_packet_id(&[0]); }\n' },
    { path: 'src/peer_router.rs', text: 'use crate::packet::Router;\nuse crate::peer::PeerCtx;\npub fn pr(_r: Router, _p: PeerCtx) {}\n' },
    { path: 'src/peer_ctx_call.rs', text: 'use crate::packet::uses_peer;\nuse crate::peer::PeerCtx;\npub fn pc(p: PeerCtx) { uses_peer(p); }\n' }
  ];
  var rsSelfG = S.buildCodeGraph(rsSelfFiles).graph, rsSelfC = E.compile(rsSelfG);
  var rsSelfSg = E.surgeries(rsSelfC, E.evaluate(rsSelfC), 'floor', 1, { domain: 'code', strict: true });
  var decExt = rsSelfSg.evaluated.filter(function (p) { return p.kind === 'extract' && p.node === 'packet/mod.rs' && p.symbols.join(',') === 'decode_packet_id'; })[0];
  ok(!!decExt && !rsSelfSg.evaluated.some(function (p) { return p.kind === 'extract' && p.node === 'packet/mod.rs' && p.symbols.join(',') === 'Router'; }), 'v1.8.1 Rust impl 自依赖与 packet/mod.rs：impl Router 调用 local_helper 被拒，独立的 decode_packet_id 正常推荐且不因 mod.rs 只有一个 pub fn 被误判搬空');

  // 2d. Python 同文件依赖检查
  var pySelfG = S.buildCodeGraph([
    { path: 'pkg/util.py', text: 'def _inner():\n    return 1\ndef coupled():\n    return _inner()\ndef pure():\n    return 42\ndef other():\n    return 9\n' },
    { path: 'pkg/a.py', text: 'from .util import coupled\nx = coupled()\n' },
    { path: 'pkg/b.py', text: 'from .util import pure\ny = pure()\n' },
    { path: 'pkg/c.py', text: 'from .util import other\nz = other()\n' }
  ]).graph;
  var pySelfC = E.compile(pySelfG), pySelfSg = E.surgeries(pySelfC, E.evaluate(pySelfC), 'floor', 1, { domain: 'code', strict: true });
  ok(!pySelfSg.evaluated.some(function (p) { return p.kind === 'extract' && p.symbols.join(',') === 'coupled'; }) && pySelfSg.evaluated.some(function (p) { return p.kind === 'extract' && p.symbols.join(',') === 'pure'; }), 'v1.8.1 Python 同文件依赖检查：调用 _inner 的 coupled 被拒，独立的 pure 放行');

  // 3. 先筛“把整个文件搬空”假搬家再取前 8（10 个单符号整文件假搬家排在前面，也不得挤掉真正的 port.rs::GpioError）
  var capFiles = [
    { path: 'src/lib.rs', text: 'pub mod port;\npub mod pin;\npub mod family;\npub mod board;\n' }
  ];
  for (var fi = 0; fi < 10; fi++) {
    var nxt = (fi + 1) % 10;
    capFiles.push({ path: 'src/a_fake' + fi + '.rs', text: 'use super::a_fake' + nxt + '::Fake' + nxt + ';\npub struct Fake' + fi + ';\n' });
  }
  capFiles.push({ path: 'src/z_sink.rs', text: 'use super::a_fake0::Fake0;\nfn main() {}\n' });
  capFiles.push({ path: 'src/z_sink2.rs', text: 'use super::a_fake0::Fake0;\nfn main() {}\n' });
  capFiles.push({ path: 'src/z_sink3.rs', text: 'use super::a_fake0::Fake0;\nfn main() {}\n' });
  capFiles.push({ path: 'src/family.rs', text: 'use super::port::GpioError;\npub struct Family;\n' });
  capFiles.push({ path: 'src/pin.rs', text: 'use super::family::Family;\npub struct Pin;\n' });
  capFiles.push({ path: 'src/port.rs', text: 'use super::pin::Pin;\npub struct Port(pub Pin);\npub enum GpioError { E }\n' });
  capFiles.push({ path: 'src/board.rs', text: 'use super::port::GpioError;\n' });
  var capG = S.buildCodeGraph(capFiles).graph, capC = E.compile(capG);
  var capSg = E.surgeries(capC, E.evaluate(capC), 'floor', 1, { domain: 'code', strict: true });
  var capExts = capSg.evaluated.filter(function (p) { return p.kind === 'extract'; });
  ok(capExts.some(function (p) { return p.node === 'port.rs' && p.symbols.join(',') === 'GpioError'; }) && !capExts.some(function (p) { return /^a_fake\d+\.rs$/.test(p.node); }), 'v1.8.1 先筛再取前 8：10 个“搬空整个文件”的单符号假候选在截断前全部被筛掉，不占名额，真正的 port.rs::GpioError 顺利上榜');

  // 4. 文档与 AGPL-3.0 LICENSE 检查
  var licTxt = fs9.readFileSync(path9.join(__dirname, 'LICENSE'), 'utf8');
  var rm9 = fs9.readFileSync(path9.join(__dirname, 'README.md'), 'utf8');
  var cl9 = fs9.readFileSync(path9.join(__dirname, 'CHANGELOG.md'), 'utf8');
  var pf9 = fs9.readFileSync(path9.join(__dirname, 'PROOFS.md'), 'utf8');
  ok(/GNU AFFERO GENERAL PUBLIC LICENSE/.test(licTxt) && /扫代码 \/ GitHub（实验功能）/.test(rm9) && /符号搬家/.test(rm9) && /PROOFS\.md/.test(rm9) && Buffer.byteLength(rm9, 'utf8') < 16384 && /单调改接定理/.test(pf9) && /保权折叠定理/.test(pf9) && /## v1\.7 更新/.test(cl9) && /## v1\.8 更新/.test(cl9) && /## v1\.8\.1 更新/.test(cl9), 'v1.8.1+ 文档与开源协议：AGPL-3.0 LICENSE 与 PROOFS.md 齐全，README 标注实验功能并说明符号搬家（< 16KB），CHANGELOG 完整记录 v1.7–v1.9.1');

  // 5. 独立审查回归：TS 泛型与函数类型标注、无分号 ASI type/export *、字符串联合类型与拼接、return /regex/、class 泛型约束、export { local as alias }、Rust #[cfg(test)] fn
  var tsEdgeG = S.buildCodeGraph([
    { path: 'src/host.ts', text: 'function secretHelper(x: number) { return /a"b/.test(String(x)) ? 1 : 0 }\ntype MyAlias = string\ntype Kind = "a" | "b"\nexport function afterUnion() { return secretHelper(3) }\nconst msg = "hi" + "there"\nexport function afterStrConst() { return secretHelper(4) }\nexport type * from "./ext"\nexport const handler: (x: number) => number = (x) => secretHelper(x)\nexport const m: Map<string, number> = secretHelper(1) as any\nexport class Box<T extends { id: string }> { run(x: T) { return secretHelper(x.id.length) } }\nfunction localFn() { return secretHelper(2) }\nexport { localFn as api }\nexport function cleanFn() { return 42 }\n' },
    { path: 'src/c1.ts', text: "import { handler } from './host'; export const a = handler(1);\n" },
    { path: 'src/c2.ts', text: "import { m } from './host'; export const b = m;\n" },
    { path: 'src/c3.ts', text: "import { Box } from './host'; export const c = new Box();\n" },
    { path: 'src/c4.ts', text: "import { api } from './host'; export const d = api();\n" },
    { path: 'src/c5.ts', text: "import { cleanFn } from './host'; export const e = cleanFn();\n" },
    { path: 'src/c6.ts', text: "import { afterUnion } from './host'; export const f = afterUnion();\n" },
    { path: 'src/c7.ts', text: "import { afterStrConst } from './host'; export const g = afterStrConst();\n" }
  ]).graph;
  var hostNode = tsEdgeG.nodes.filter(function (n) { return n.id === 'host.ts'; })[0];
  var tsEdgeC = E.compile(tsEdgeG), tsEdgeSg = E.surgeries(tsEdgeC, E.evaluate(tsEdgeC), 'floor', 1, { domain: 'code', strict: true });
  var tsEdgeExts = tsEdgeSg.evaluated.filter(function (p) { return p.kind === 'extract' && p.node === 'host.ts'; });
  ok(hostNode && hostNode.symInfo && hostNode.symInfo.pubNames.indexOf('number') < 0 && hostNode.symInfo.symDeps && hostNode.symInfo.symDeps.handler && hostNode.symInfo.symDeps.m && hostNode.symInfo.symDeps.Box && hostNode.symInfo.symDeps.api && hostNode.symInfo.symDeps.afterUnion && hostNode.symInfo.symDeps.afterStrConst && !hostNode.symInfo.symDeps.cleanFn && tsEdgeExts.length === 1 && tsEdgeExts[0].symbols.join(',') === 'cleanFn', 'v1.8.1 审查修复（TS 词法与语法）：return /a"b/、无分号 ASI 字符串联合类型/拼接/export type *、const => 与 Map<K, V> 类型标注、class<T extends {}> 泛型约束、export { localFn as api } 均准确检出自依赖，仅独立 cleanFn 获推');

  var cfgTestFn = S.buildCodeGraph([
    { path: 'src/lib.rs', text: 'pub mod a;\npub mod b;\n' },
    { path: 'src/a.rs', text: 'pub fn prod() {}\n#[cfg(test)]\nfn test_only() { crate::b::real_fn(); }\n#[cfg(test)]\nconst TEST_X: u32 = crate::b::VAL;\n' },
    { path: 'src/b.rs', text: 'pub const VAL: u32 = 1;\npub fn real_fn() {}\n' },
    { path: 'src/main.rs', text: 'use crate::a::prod;\nfn main() { prod(); }\n' }
  ]);
  var dmCfgFn = depMap(cfgTestFn.graph);
  ok(dmCfgFn['main.rs'] && dmCfgFn['main.rs'].join(',') === 'a.rs' && dmCfgFn['a.rs'].length === 0 && !dmCfgFn['b.rs'], 'v1.8.1 审查修复（Rust #[cfg(test)] fn / const）：测试函数体与测试常量中的 crate::b::real_fn() 绝不泄漏为生产依赖边');
})();

console.log('v1.9 · Python AST 对齐扫描与流程/论证剪循环收口');
(function () {
  var fs10 = require('fs'), path10 = require('path');
  var X10 = require('./explainer.js'), CLI10 = require('./agent-cli.js');
  var depMap = function (g) { var m = {}; g.nodes.forEach(function (n) { m[n.id] = n.deps.slice().sort(); }); return m; };

  // 1. Python if TYPE_CHECKING: / typing.TYPE_CHECKING / t.TYPE_CHECKING 忽略（保留 else / not / includeTypeImports）
  var pyTcFiles = [
    { path: 'src/requests/__init__.py', text: 'from .api import get\n' },
    { path: 'src/requests/api.py', text: 'from __future__ import annotations\nimport typing as t\nfrom .models import Response\nif t.TYPE_CHECKING:\n    from .auth import AuthBase\n    from .sessions import Session\nelse:\n    from .utils import helper\ndef get(): return Response(), helper()\n' },
    { path: 'src/requests/models.py', text: 'from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    from .api import get\nif not TYPE_CHECKING:\n    from .utils import helper\nclass Response: pass\n' },
    { path: 'src/requests/auth.py', text: 'from .models import Response\nclass AuthBase: pass\n' },
    { path: 'src/requests/sessions.py', text: 'from .auth import AuthBase\nclass Session: pass\n' },
    { path: 'src/requests/utils.py', text: 'def helper(): return 1\n' }
  ];
  var tcOff = S.buildCodeGraph(pyTcFiles), tcOn = S.buildCodeGraph(pyTcFiles, { includeTypeImports: true });
  var dmOff = depMap(tcOff.graph), dmOn = depMap(tcOn.graph);
  ok(E.compile(tcOff.graph).cyclic.length === 0 && dmOff['api.py'].join(',') === 'models.py,utils.py' && dmOff['models.py'].join(',') === 'utils.py' && E.compile(tcOn.graph).cyclic.length === 1 && dmOn['models.py'].indexOf('api.py') >= 0 && dmOn['api.py'].indexOf('auth.py') >= 0, 'v1.9 Python TYPE_CHECKING：默认跳过 if TYPE_CHECKING / if t.TYPE_CHECKING 块（保留 else 与 if not TYPE_CHECKING），requests 风格假环归零；includeTypeImports = true 可显式保留');

  // 2. Python 绝对导入仅从最外层包目录起算（不撞标准库 json / typing / http）
  var pyStdFiles = [
    { path: 'src/flask/__init__.py', text: 'import json\nimport typing\nfrom http import HTTPStatus\nfrom .app import Flask\n' },
    { path: 'src/flask/app.py', text: 'import json\nimport typing as t\nfrom flask.typing import RouteCallable\nfrom . import json as flask_json\nclass Flask: pass\n' },
    { path: 'src/flask/json/__init__.py', text: 'def dumps(x): return str(x)\n' },
    { path: 'src/flask/typing.py', text: 'RouteCallable = object\n' },
    { path: 'src/flask/lexers/__init__.py', text: '' },
    { path: 'src/flask/lexers/http.py', text: 'class HttpLexer: pass\n' }
  ];
  var stdG = S.buildCodeGraph(pyStdFiles).graph, dmStd = depMap(stdG);
  ok(dmStd['__init__.py'].join(',') === 'app.py' && dmStd['app.py'].join(',') === 'json/__init__.py,typing.py' && !dmStd['lexers/http.py'], 'v1.9 Python 最外层包绝对导入：import json / import typing / from http 不误连项目内 json/__init__.py、typing.py、lexers/http.py，真实全路径 flask.typing 正常连通');

  // 3. Python from . import X（X 非子模块时连到本包 __init__.py）
  var pyRelFiles = [
    { path: 'pkg/__init__.py', text: 'VERSION = "1.0"\n' },
    { path: 'pkg/sub.py', text: 'def sub_fn(): return 1\n' },
    { path: 'pkg/consumer.py', text: 'from . import VERSION, sub\n' }
  ];
  var relG = S.buildCodeGraph(pyRelFiles).graph, dmRel = depMap(relG);
  var conNode = relG.nodes.filter(function (n) { return n.id === 'consumer.py'; })[0];
  ok(dmRel['consumer.py'] && dmRel['consumer.py'].join(',') === '__init__.py,sub.py' && conNode && conNode.imports && conNode.imports['__init__.py'].join(',') === 'VERSION', 'v1.9 Python from . import X：非子模块符号 VERSION 准确连到本包 __init__.py 并记录具名导入，子模块 sub 仍直连 sub.py');

  // 4. Python 三引号文档字符串示例代码不误识为导入
  var pyDocFiles = [
    { path: 'pkg/__init__.py', text: '"""Example:\nfrom pkg.secret import boom\nimport pkg.other\n"""\n\'\'\'\nfrom . import secret\n\'\'\'\nfrom .real import ok_fn\n' },
    { path: 'pkg/real.py', text: 'def ok_fn(): return 1\n' },
    { path: 'pkg/secret.py', text: 'def boom(): return 0\n' },
    { path: 'pkg/other.py', text: 'X = 1\n' }
  ];
  var docG = S.buildCodeGraph(pyDocFiles).graph, dmDoc = depMap(docG);
  ok(dmDoc['__init__.py'] && dmDoc['__init__.py'].join(',') === 'real.py' && !dmDoc['secret.py'] && !dmDoc['other.py'], 'v1.9 Python 三引号字符串剥离：docstring 里的示例 import / from 绝不产生虚假依赖边');

  // 5. 流程与论证剪循环：标签改为「结构上无损，请先确认这条依赖能去掉」，同步去除「建议优先处理」
  var wfCycC = E.compile(S.parseDSL('# domain: workflow\n粗剪 <- 拍摄, 审片意见\n审片意见 <- 粗剪\n发布 <- 粗剪, 审片意见 [target]\n拍摄').graph);
  var wfCycEv = E.evaluate(wfCycC), wfCycSg = E.surgeries(wfCycC, wfCycEv, 'floor', 1, { domain: 'workflow', strict: true }), wfCycDg = E.diagnose(wfCycEv, wfCycSg);
  var wfCycP = wfCycSg.list.filter(function (p) { return p.kind === 'cycle'; })[0];
  var wfRep = X10.buildPlainReport(wfCycC, wfCycEv, wfCycSg, wfCycDg, { name: '流程环', domain: 'workflow' });
  var codeCycSg = E.surgeries(wfCycC, wfCycEv, 'floor', 1, { domain: 'code', strict: true });
  var codeCycP = codeCycSg.list.filter(function (p) { return p.kind === 'cycle'; })[0];
  var app10 = fs10.readFileSync(path10.join(__dirname, 'app.js'), 'utf8');
  var exp10 = fs10.readFileSync(path10.join(__dirname, 'explainer.js'), 'utf8');
  var html10 = fs10.readFileSync(path10.join(__dirname, 'index.html'), 'utf8');
  var rm10 = fs10.readFileSync(path10.join(__dirname, 'README.md'), 'utf8');
  ok(wfCycP && wfCycP.strictLossless && X10.verdictOf(wfCycP, { domain: 'workflow' }) === '结构上无损，请先确认这条依赖能去掉' && X10.verdictOf(wfCycP, { domain: 'logic' }) === '结构上无损，请先确认这条依赖能去掉' && X10.verdictOf(codeCycP, { domain: 'code' }) === '无损优化' && /【结构上无损，请先确认这条依赖能去掉】/.test(wfRep) && !/建议优先处理/.test(wfRep + app10 + exp10 + html10) && !/address it first/.test(exp10) && /结构上无损，请先确认这条依赖能去掉/.test(rm10), 'v1.9 标签与结论：流程与论证剪循环定性为「结构上无损，请先确认这条依赖能去掉」（代码场景仍为「无损优化」），全站报告与界面（含 index.html）不再出现「建议优先处理」');

  // 6. 同一个循环的多种剪法并列可选（altCuts + swapCycleCut），不默认推荐第一种，且不重复成多张方案卡
  var wfCycEx = X10.explainSurgery(wfCycC, wfCycEv, wfCycP, { domain: 'workflow' });
  var cut0Before = JSON.stringify(wfCycP.cuts), alt0 = wfCycP.altCuts && wfCycP.altCuts[0];
  var evalSnap = JSON.stringify(wfCycSg.evaluated.map(function (q) { return q.cuts; }));
  var swRes = E.swapCycleCut(wfCycSg, wfCycSg.list.indexOf(wfCycP), 0);
  var swBack = swRes && E.swapCycleCut(wfCycSg, swRes.index, 0);
  var noDup = wfCycSg.list.filter(function (q, idx, arr) { return arr.indexOf(q) === idx; }).length === wfCycSg.list.length;
  var wfCardN = (wfRep.match(/\n方案 \d+：/g) || []).length;
  var wfCycHeadN = (wfRep.match(/\n方案 \d+：解除返工循环/g) || []).length;
  ok(wfCycP.altCuts && wfCycP.altCuts.length === 1 && /并列列出，不默认推荐其中某一种/.test(wfCycEx.steps[0]) && /剪法 1【结构上无损】：/.test(wfCycEx.steps[1]) && /剪法 2【结构上无损】：/.test(wfCycEx.steps[2]) && wfCycHeadN === 1 && wfCardN === 2 && swRes && swRes.swapped && swRes.cand === alt0 && swBack && swBack.cand === wfCycP && JSON.stringify(wfCycP.cuts) === cut0Before && noDup && JSON.stringify(wfCycSg.evaluated.map(function (q) { return q.cuts; })) === evalSnap && JSON.stringify(wfCycSg.list).length > 100 && /cycleAltsHtml/.test(app10) && /data-cycle-cut/.test(app10) && /function surgCardNo/.test(app10) && /surgCardNo\(i\)/.test(app10), 'v1.9 并列剪法：2 边环的两种剪法并列展示在单张解环方案内且自带状态标签（报告仅 1 张解环卡 + 1 张备用卡，预览横幅编号同步折叠后序号），swapCycleCut 往返切换无重复、不改 evaluated、可正常 JSON 序列化');

  // 7. 论证场景剪循环：优先建议「给这条理由另找独立证据」，不建议删掉理由
  var lgC = E.compile(S.parseDSL('政策合理 <- 公众支持, 空气改善 [target]\n公众支持 <- 空气改善, 媒体报道\n媒体报道 <- 公众支持\n空气改善').graph);
  var lgEv = E.evaluate(lgC), lgSg = E.surgeries(lgC, lgEv, 'floor', 1, { domain: 'logic', strict: true }), lgDg = E.diagnose(lgEv, lgSg);
  var lgP = lgSg.list.filter(function (p) { return p.kind === 'cycle'; })[0];
  var lgEx = X10.explainSurgery(lgC, lgEv, lgP, { domain: 'logic' });
  var lgExEn = X10.explainSurgery(lgC, lgEv, lgP, { domain: 'logic', lang: 'acad' });
  var lgRep = X10.buildPlainReport(lgC, lgEv, lgSg, lgDg, { name: '辩论循环', domain: 'logic' });
  var lgCli = CLI10.auditDSL('政策合理 <- 公众支持, 空气改善 [target]\n公众支持 <- 空气改善, 媒体报道\n媒体报道 <- 公众支持\n空气改善', { domain: 'logic' });
  ok(lgP && /另找独立证据/.test(lgEx.title) && /不要直接删掉理由/.test(lgEx.steps[0]) && /另找不依赖本循环内论点的独立证据/.test(lgEx.steps[1]) && /并列列出，不默认推荐其中某一种/.test(lgEx.steps[0]) && /方式 1【结构上无损】：/.test(lgEx.steps[1]) && /方式 2【结构上无损】：/.test(lgEx.steps[2]) && /independent evidence/.test(lgExEn.steps.join(' ')) && /rather than deleting it/.test(lgExEn.steps[0]) && /另找独立证据/.test(lgRep) && !/把双方共用的部分抽成独立模块/.test(lgRep) && lgCli.losslessSurgeries.some(function (x) { return x.kind === 'cycle' && Array.isArray(x.altCuts) && x.altCuts.length >= 1; }), 'v1.9 论证剪循环：标题、中英文行动清单、纯文本报告与 CLI 均优先建议另找独立证据（不建议删掉理由），并列展示所有打破方式与状态标签');

  // ---------- v1.9.1 回归测试 ----------
  console.log('v1.9.1 · 包外脚本导入、代码场景缩环搬家专区与三处体验修复');

  // 1. Python 非包目录同目录脚本导入 vs 包内/嵌套命名空间子包标准库隔离 & 防自环
  var pyNonPkg = [
    { path: 'tests/test_apps/helloworld/wsgi.py', text: 'from hello import app\n' },
    { path: 'tests/test_apps/helloworld/hello.py', text: 'app = 1\n' },
    { path: 'docs/contributors/generate.py', text: 'from fetch import run\n' },
    { path: 'docs/contributors/fetch.py', text: 'def run(): pass\n' },
    { path: 'docs/contributors/json.py', text: 'import json\nfrom fetch import run\n' },
    { path: 'pkg/__init__.py', text: '' },
    { path: 'pkg/a.py', text: 'import json\nfrom . import helper\n' },
    { path: 'pkg/json.py', text: 'X = 1\n' },
    { path: 'pkg/helper.py', text: 'Y = 2\n' },
    { path: 'pkg/ns/a.py', text: 'import json\nimport typing\nfrom pkg.helper import Y\n' },
    { path: 'pkg/ns/json.py', text: 'Z = 3\n' },
    { path: 'pkg/ns/typing.py', text: 'T = 4\n' }
  ];
  var npG = S.buildCodeGraph(pyNonPkg, { excludeTests: false }).graph, dmNp = depMap(npG);
  ok(dmNp['tests/test_apps/helloworld/wsgi.py'] && dmNp['tests/test_apps/helloworld/wsgi.py'].indexOf('tests/test_apps/helloworld/hello.py') >= 0
    && dmNp['docs/contributors/generate.py'] && dmNp['docs/contributors/generate.py'].indexOf('docs/contributors/fetch.py') >= 0
    && dmNp['docs/contributors/json.py'] && dmNp['docs/contributors/json.py'].join(',') === 'docs/contributors/fetch.py'
    && dmNp['pkg/a.py'] && dmNp['pkg/a.py'].indexOf('pkg/helper.py') >= 0 && dmNp['pkg/a.py'].indexOf('pkg/json.py') < 0
    && dmNp['pkg/ns/a.py'] && dmNp['pkg/ns/a.py'].join(',') === 'pkg/helper.py',
    'v1.9.1 Python 包外脚本回退：无 __init__.py 目录的 wsgi.py->hello.py 与 generate.py->fetch.py 正常连通、同名脚本 json.py 不自环，包内及嵌套命名空间子包 pkg/ns/a.py 仍不误撞同名 json.py / typing.py');

  // 2. 代码场景单列「还有这些搬家能让循环变小」+ 具体循环规模文案 + 图副本合并重算
  var ceFiles = [
    // 循环 1（2 文件环）：c1_a <-> c1_b，c1_b 只从 c1_a 借用纯函数 helperOne（搬走后消掉一个 2 个文件的循环）
    { path: 'src/c1_a.ts', text: 'import { runB } from "./c1_b";\nexport function helperOne() { return 1; }\nexport function mainA() { return runB(); }\n' },
    { path: 'src/c1_b.ts', text: 'import { helperOne } from "./c1_a";\nexport function runB() { return helperOne() + 1; }\n' },
    // 循环 2（4 文件环）：p0 -> p1 -> p2 -> p3 -> p0，外加 2 条可搬符号：
    //   p0 借用 p1 的 pureId（使 p0 脱离环，4 文件环缩到 3 个，同时 p1<-p2<-p3<-p1 仍成 3 文件环）
    //   p2 借用 p3 的 pureFmt（与上一条合并时进一步缩小/消掉环，验证合并重算不等于单条简单相加）
    { path: 'src/p0.ts', text: 'import { pureId } from "./p1";\nexport function use0() { return pureId(); }\n' },
    { path: 'src/p1.ts', text: 'import { use2 } from "./p2";\nimport { use0 } from "./p0";\nexport function pureId() { return "id"; }\nexport function use1() { return use2() + use0(); }\n' },
    { path: 'src/p2.ts', text: 'import { use3 } from "./p3";\nimport { pureFmt } from "./p3";\nexport function use2() { return use3() + pureFmt(); }\n' },
    { path: 'src/p3.ts', text: 'import { use1 } from "./p1";\nimport { use0 } from "./p0";\nexport function pureFmt() { return "fmt"; }\nexport function use3() { return use1() + use0(); }\n' },
    // 另一条可缩环的搬家（循环 3：3 文件环 q0 -> q1 -> q2 -> q0，q0 只借用 q1 的 tinyConst，消掉 3 文件环）
    { path: 'src/q0.ts', text: 'import { tinyConst } from "./q1";\nexport function qRun0() { return tinyConst; }\n' },
    { path: 'src/q1.ts', text: 'import { qRun2 } from "./q2";\nexport const tinyConst = 42;\nexport function qRun1() { return qRun2(); }\n' },
    { path: 'src/q2.ts', text: 'import { qRun0 } from "./q0";\nexport function qRun2() { return qRun0(); }\n' },
    // 入口依赖三个循环
    { path: 'src/entry.ts', text: 'import { mainA } from "./c1_a";\nimport { use1 } from "./p1";\nimport { qRun1 } from "./q1";\nexport function boot() { return [mainA(), use1(), qRun1()]; }\n' }
  ];
  var ceBuilt = S.buildCodeGraph(ceFiles);
  var ceC = E.compile(ceBuilt.graph);
  var ceEv = E.evaluate(ceC);
  var ceSg = E.surgeries(ceC, ceEv, 'linear', 1, { domain: 'code', strict: true });
  var ceDg = E.diagnose(ceEv, ceSg);
  var ceView = E.surgeryView(ceSg);
  var ceRep = X10.buildPlainReport(ceC, ceEv, ceSg, ceDg, { name: '多环搬家', domain: 'code' });
  var ceRepEn = X10.buildPlainReport(ceC, ceEv, ceSg, ceDg, { name: 'MultiCycle', domain: 'code', lang: 'acad' });
  var os10 = require('os'), ceTmp = fs10.mkdtempSync(path10.join(os10.tmpdir(), 'la-ce-')), ceCli;
  try {
    ceFiles.forEach(function (f) {
      var fp = path10.join(ceTmp, f.path);
      fs10.mkdirSync(path10.dirname(fp), { recursive: true });
      fs10.writeFileSync(fp, f.text, 'utf8');
    });
    ceCli = CLI10.auditCodebase(ceTmp, { name: '多环搬家', domain: 'code' });
  } finally {
    fs10.rmSync(ceTmp, { recursive: true, force: true });
  }
  var ceSummaries = (ceSg.cycleExtracts || []).map(function (p) { return X10.extractCycleSummary(p, false); });
  var ceSummariesEn = (ceSg.cycleExtracts || []).map(function (p) { return X10.extractCycleSummary(p, true); });
  var ceViewNoDup = ceView.every(function (p, idx) { return ceView.indexOf(p) === idx; });
  var offAllLossless = (ceSg.offList || []).every(function (p) { return p.lossless; });
  var hasElim = ceSummaries.some(function (s) { return /消掉一个 \d+ 个文件的循环/.test(s); });
  var hasShrink = ceSummaries.some(function (s) { return /把 \d+ 个文件的循环缩到 \d+ 个/.test(s); });
  var hasElimEn = ceSummariesEn.some(function (s) { return /eliminates a \d+-file cycle/.test(s); });
  var hasShrinkEn = ceSummariesEn.some(function (s) { return /shrinks a \d+-file cycle to \d+/.test(s); });
  var ceComb = ceSg.cycleExtractsCombined;
  // 独立验证合并重算：不等于单条降幅简单相加（若无重叠也可能相等，但必严格等于同一副本重算结果）
  var ceSingleBest = Math.min.apply(null, (ceSg.cycleExtracts || []).map(function (p) { return p.cycNodesAfter; }));
  ok(ceSg.cycleExtracts && ceSg.cycleExtracts.length >= 3
    && ceViewNoDup && offAllLossless
    && ceSg.cycleExtracts.every(function (p) { return ceView.indexOf(p) >= 0; })
    && hasElim && hasShrink && hasElimEn && hasShrinkEn
    && ceComb && ceComb.count === ceSg.cycleExtracts.length && ceComb.cycNodesBefore === ceEv.metrics.cycNodes && ceComb.cycNodesAfter < ceSingleBest
    && /还有这些搬家能让循环变小/.test(ceRep) && /按图副本合并重算/.test(ceRep)
    && /More symbol extractions that shrink cycles/.test(ceRepEn) && /recomputed on one merged graph copy/.test(ceRepEn)
    && ceCli.cycleExtracts.length === ceSg.cycleExtracts.length
    && ceCli.cycleExtracts.every(function (x) { return typeof x.cycleSummary === 'string' && x.cycleSummary.length > 0 && x.hostSccBefore >= 2; })
    && ceCli.cycleExtractsCombined && ceCli.cycleExtractsCombined.cycNodesAfter === ceComb.cycNodesAfter
    && /id="cycleExtHead"/.test(app10) && /class="ce-total"/.test(app10) && /extractCycleSummary/.test(app10),
    'v1.9.1 缩环搬家专区：单列全部能缩环的符号搬家（不占 Top 3、不污染 offList）、中英文准确区分「消掉 N 文件循环」与「把 N 文件循环缩到 M 个」，合并总效果按图副本重算并同步接入报告 / UI / CLI');

  // 3. 三处体验修复：混合环逐条状态标签 + CLI 非代码折叠 + provenNote 总数表述
  var mixC = E.compile(S.parseDSL('# domain: workflow\n成品 <- 审稿, 备用 [or]\n审稿 <- 成品\n发布 <- 成品 [target]\n备用').graph);
  var mixEv = E.evaluate(mixC), mixSg = E.surgeries(mixC, mixEv, 'linear', 1, { domain: 'workflow', strict: true });
  var mixP = mixSg.list.filter(function (p) { return p.kind === 'cycle'; })[0];
  var mixEx = X10.explainSurgery(mixC, mixEv, mixP, { domain: 'workflow' });
  var mixExEn = X10.explainSurgery(mixC, mixEv, mixP, { domain: 'workflow', lang: 'acad' });
  var mixSteps = mixEx.steps.join('\n'), mixStepsEn = mixExEn.steps.join('\n');
  var lgCycCountCli = lgCli.losslessSurgeries.filter(function (x) { return x.kind === 'cycle'; }).length;
  var wfCycCli = CLI10.auditDSL('# domain: workflow\n粗剪 <- 拍摄, 审片意见\n审片意见 <- 粗剪\n发布 <- 粗剪, 审片意见 [target]\n拍摄', { domain: 'workflow' });
  var wfCycCountCli = wfCycCli.losslessSurgeries.filter(function (x) { return x.kind === 'cycle'; }).length;
  var lgRepEn = X10.buildPlainReport(lgC, lgEv, lgSg, lgDg, { name: 'Circular Debate', domain: 'logic', lang: 'acad' });
  ok(mixP && mixP.altCuts && mixP.altCuts.length >= 1
    && /【结构上无损】/.test(mixSteps) && /【权衡方案】/.test(mixSteps)
    && /\[Structurally lossless\]/.test(mixStepsEn) && /\[Trade-off\]/.test(mixStepsEn)
    && lgCycCountCli === 1 && wfCycCountCli === 1
    && /该循环共有 2 种结构上无损的剪法，已并列在解环方案中供选择/.test(lgRep) && !/其余 1 种/.test(lgRep)
    && /All 2 structurally lossless cut\(s\) for this cycle are listed side by side/.test(lgRepEn)
    && Buffer.byteLength(rm10, 'utf8') < 16384 && /主包内边集与 Python/.test(rm10),
    'v1.9.1 体验三修复：混合环并列剪法逐条自带「结构上无损/权衡方案」标签，CLI 非代码场景折叠同环重复剪法（仅 1 张解环卡），provenNote 写清共有 N 种剪法不再写「其余」，README < 16KB 且 AST 表述实事求是');

  // 4. 公开前 3 项收口检查：README DSL 示例照抄无误 + CLI/网页报告截断提示 + agent-cli 版本号对齐
  var dslBlockMatch = rm10.match(/```text\n([\s\S]*?)```/);
  var rmDslParsed = dslBlockMatch ? S.parseDSL(dslBlockMatch[1]) : null;
  var rmNodeMap = {};
  if (rmDslParsed) rmDslParsed.graph.nodes.forEach(function (n) { rmNodeMap[n.id] = n; });
  var trTmp = fs10.mkdtempSync(path10.join(os10.tmpdir(), 'la-trunc-')), trCn, trEn;
  try {
    fs10.writeFileSync(path10.join(trTmp, 'base.js'), 'export const B = 1;\n', 'utf8');
    ['m1.js', 'm2.js', 'm3.js', 'm4.js', 'm5.js'].forEach(function (fn) {
      fs10.writeFileSync(path10.join(trTmp, fn), 'import { B } from "./base";\nexport const v = B;\n', 'utf8');
    });
    trCn = CLI10.auditCodebase(trTmp, { maxNodes: 3, domain: 'code' });
    trEn = CLI10.auditCodebase(trTmp, { maxNodes: 3, domain: 'code', lang: 'acad' });
  } finally {
    fs10.rmSync(trTmp, { recursive: true, force: true });
  }
  var mcpDescs = CLI10.MCP_TOOLS.map(function (t) { return t.description; }).join('\n');
  ok(rmDslParsed && rmDslParsed.errors.length === 0 && rmDslParsed.graph.domain === 'workflow'
    && rmNodeMap['结论'] && rmNodeMap['结论'].gate === 'and'
    && rmNodeMap['结论2'] && rmNodeMap['结论2'].gate === 'or'
    && trCn.scanStats.truncated === true && /扫描范围说明：.*6 个有内部依赖的文件.*3 个.*--max-nodes 1000/.test(trCn.plainReport)
    && trEn.scanStats.truncated === true && /Scope \/ truncation note:.*6 linked files.*3 core files.*--max-nodes 1000/.test(trEn.plainReport)
    && CLI10.PKG_VERSION === '1.11.1' && trCn.version === CLI10.PKG_VERSION && /v1\.11\.1/.test(mcpDescs) && !/v1\.6/.test(mcpDescs)
    && /scanNote: truncNote, lang: S\.lang \}\);/.test(app10),
    'v1.9.1 公开前收口：README DSL 示例照抄可准确解析为 workflow（AND/OR 节点不撞名），CLI 中英文报告与网页复制报告均在截断时写明只分析了核心子图及 --max-nodes 用法，agent-cli 版本与 MCP 描述同步升级至 1.11.1');
})();

// v1.10.1–v1.11.1 — single-fault localization, suspect soft-focus, and Compose/Actions YAML auto-extraction
(function () {
  var O = require('./observe.js');
  var graph = load('结果 <- 主, 备 [or] [target]'), result = O.analyze(graph);
  var matches = O.match(graph, result, [{ id: '结果', ok: true }]);
  var bp = O.budgetPlan(graph, result, 1);
  ok(result.status === 'exact' && result.upper === 2 && result.after.unique === 3
    && result.stepwise.max === 2 && result.stepwise.avg === 1
    && bp.status === 'exact' && bp.probes.length === 1 && bp.after.largest === 2
    && matches.matches.length === 3 && matches.matches.includes(null) && matches.next,
    'v1.10.1 单点定位：逐步排查最多/平均次数、预算内只装 1 个探针与补两点全区分全部通过');
  var comp = S.parseConfigYAML('services:\n  db:\n    image: pg\n  api:\n    depends_on:\n      - db\n  web:\n    depends_on: [api]\n', 'docker-compose.yml');
  var gha = S.parseConfigYAML('name: Build\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: |\n          needs: bogus\n  ship:\n    needs: test\n', '.github/workflows/ci.yml');
  var compC = E.compile(comp.graph), compRes = O.analyze(compC), susp = O.match(compC, compRes, [], { suspect: ['api'] });
  ok(comp && comp.kind === 'docker-compose' && comp.stats.nodes === 3 && comp.stats.edges === 2 && comp.stats.warnings.length === 0
    && gha && gha.kind === 'github-actions' && gha.stats.nodes === 2 && gha.stats.edges === 1 && gha.stats.warnings.length === 0
    && susp.status === 'exact' && susp.matches.length === 4 && susp.prioritized.length === 2 && susp.next && susp.next.focus === true,
    'v1.11.0 部署/CI 配置自动抽图与疑似软聚焦：Docker Compose / GitHub Actions YAML 准确提取且跳过块标量，suspect 不做硬排除并优先二分高嫌疑分支');
  var anchored = S.parseConfigYAML('x-base: &base\n  depends_on:\n    - kafka\nservices:\n  kafka:\n    image: kafka\n  web:\n    <<: *base\n', 'docker-compose.yml');
  var CLI11 = require('./agent-cli.js');
  var compAud = CLI11.auditDSL('services:\n  db:\n    image: pg\n  api:\n    depends_on: [db]\n  web:\n    depends_on: [api]\n', { name: 'docker-compose.yml' });
  ok(anchored && anchored.stats.unexpanded.merges === 1 && anchored.stats.warnings.length === 1
    && /docker compose config > full\.yml/.test(anchored.stats.warnings[0])
    && /宕机、磁盘满、网络中断/.test(compAud.plainReport) && !/请假、离职/.test(compAud.plainReport),
    'v1.11.1 锚点复用告警与基础设施文案：<<: *anchor 明确提示 docker compose config > full.yml，Compose 备份建议改用宕机/磁盘满/网络中断措辞');
})();

console.log(fails ? '\n有 ' + fails + ' 项未通过' : '\n全部通过');
process.exit(fails ? 1 : 0);
