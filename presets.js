/* 逻辑审查器 · 六个跨界案例与彩蛋
 * 每个标本都用与用户完全相同的 DSL 写成（可在「文本 DSL」通道里直接改）。
 * 彩蛋只调用 app 暴露的真实操作（抽积木 / 载入变体 / 反事实模拟），数字全部现场算出。
 */
(function (root) {
  'use strict';

  /* ============ 1. 《几何原本》卷一：48 个命题 + 5 条公设 + 公理 ============ */
  var ELEMENTS = [
    '# 欧几里得《几何原本》卷一 · 全部 48 个命题的主要引用关系（据 Heath / Joyce 评注整理，略去细碎的公理引用）',
    '# 每个命题都是要保住的目标；公设与公理是根前提。',
    '公设1 [note:任意两点可连一直线]',
    '公设2 [note:线段可任意延长]',
    '公设3 [note:任意圆心与半径可作圆]',
    '公设4 [note:凡直角都相等]',
    '公设5 [risk:high] [note:平行公设：同旁内角和小于两直角，则两线在该侧相交]',
    '公理·叠合 [note:公共概念：彼此重合的量相等（I.4 的叠合法）]',
    'I.1 <- 公设1, 公设3 [target] [note:作等边三角形]',
    'I.2 <- I.1, 公设1, 公设2, 公设3 [target] [note:过一点作等长线段]',
    'I.3 <- I.2, 公设3 [target] [note:从长线段截取短线段]',
    'I.4 <- 公理·叠合 [target] [note:边角边 SAS 全等]',
    'I.5 <- I.3, I.4, 公设1, 公设2 [target] [note:等腰三角形底角相等（驴桥定理）]',
    'I.6 <- I.3, I.4 [target] [note:等角对等边]',
    'I.7 <- I.5 [target] [note:同底同侧不能有两个不同的等长顶点]',
    'I.8 <- I.7 [target] [note:边边边 SSS 全等]',
    'I.9 <- I.1, I.3, I.8 [target] [note:平分已知角]',
    'I.10 <- I.1, I.4, I.9 [target] [note:平分已知线段]',
    'I.11 <- I.1, I.3, I.8 [target] [note:过线上一点作垂线]',
    'I.12 <- I.8, I.10, 公设3 [target] [note:过线外一点作垂线]',
    'I.13 <- I.11 [target] [note:邻补角之和等于两直角]',
    'I.14 <- I.13, 公设4 [target] [note:邻角和为两直角则共线]',
    'I.15 <- I.13, 公设4 [target] [note:对顶角相等]',
    'I.16 <- I.3, I.4, I.10, I.15, 公设2 [target] [note:外角大于任一内对角]',
    'I.17 <- I.13, I.16 [target] [note:三角形任两角之和小于两直角]',
    'I.18 <- I.3, I.5, I.16 [target] [note:大边对大角]',
    'I.19 <- I.5, I.18 [target] [note:大角对大边]',
    'I.20 <- I.3, I.5, I.19 [target] [note:三角形两边之和大于第三边]',
    'I.21 <- I.16, I.20 [target] [note:内部三角形两边更短、夹角更大]',
    'I.22 <- I.3, I.20 [target] [note:用三条线段作三角形]',
    'I.23 <- I.8, I.22 [target] [note:作一角等于已知角]',
    'I.24 <- I.3, I.4, I.5, I.19, I.23 [target] [note:铰链定理]',
    'I.25 <- I.4, I.24 [target] [note:铰链定理之逆]',
    'I.26 <- I.3, I.4, I.16 [target] [note:角边角 ASA / 角角边 AAS 全等]',
    'I.27 <- I.16 [target] [note:内错角相等则两线平行]',
    'I.28 <- I.13, I.15, I.27 [target] [note:同位角相等则两线平行]',
    'I.29 <- I.13, I.15, 公设5 [target] [note:平行线的内错角相等——第五公设首次登场]',
    'I.30 <- I.29 [target] [note:平行于同一直线的两线互相平行]',
    'I.31 <- I.23, I.27 [target] [note:过线外一点作平行线（不需要第五公设）]',
    'I.32 <- I.13, I.29, I.31 [target] [note:三角形内角和等于两直角]',
    'I.33 <- I.4, I.27, I.29 [target] [note:连接等长平行线段端点]',
    'I.34 <- I.4, I.26, I.29 [target] [note:平行四边形对边对角相等]',
    'I.35 <- I.4, I.29, I.34 [target] [note:同底同高平行四边形等积]',
    'I.36 <- I.33, I.34, I.35 [target] [note:等底同高平行四边形等积]',
    'I.37 <- I.31, I.34, I.35 [target] [note:同底同高三角形等积]',
    'I.38 <- I.31, I.34, I.36 [target] [note:等底同高三角形等积]',
    'I.39 <- I.31, I.37 [target] [note:同底等积三角形同高]',
    'I.40 <- I.31, I.38 [target] [note:等底等积三角形同高]',
    'I.41 <- I.34, I.37 [target] [note:平行四边形是同底同高三角形的两倍]',
    'I.42 <- I.10, I.23, I.31, I.38, I.41 [target] [note:作与三角形等积的平行四边形]',
    'I.43 <- I.34 [target] [note:对角线两侧的补形等积]',
    'I.44 <- I.15, I.29, I.31, I.42, I.43 [target] [note:在已知线段上贴合平行四边形]',
    'I.45 <- I.14, I.29, I.30, I.33, I.34, I.42, I.44 [target] [note:作与任意直线形等积的平行四边形]',
    'I.46 <- I.3, I.11, I.29, I.31, I.34 [target] [note:在线段上作正方形]',
    'I.47 <- I.4, I.14, I.31, I.41, I.46 [target] [note:勾股定理]',
    'I.48 <- I.3, I.8, I.11, I.47 [target] [note:勾股定理之逆]'
  ].join('\n');

  function pct(x) { return (x * 100).toFixed(1) + '%'; }

  var elementsEggs = [
    {
      label: '🧱 抽掉第五公设',
      tip: '看欧几里得把平行公设拖到 I.29 才用，替后人隔离出了多少「中性几何」',
      run: function (api) {
        var r = api.pull(['公设5']);
        // 反事实对照：如果开篇 I.1 就用上第五公设
        var early = api.simOn(ELEMENTS.replace('I.1 <- 公设1, 公设3', 'I.1 <- 公设1, 公设3, 公设5'), ['公设5']);
        var rows = ['公设1', '公设2', '公设3', '公设4', '公设5'].map(function (p) {
          var s = api.simOn(null, [p]);
          return '<tr><td>' + p + '</td><td class="num">' + s.keptTargets.length + ' / ' + s.T + '</td><td class="num">' + pct(1 - s.lostFrac) + '</td></tr>';
        }).join('');
        api.card({
          tone: 'cyan',
          title: '中性几何保住了 ' + r.keptTargets.length + ' / ' + r.T + ' = ' + pct(1 - r.lostFrac),
          html: '<p>青色仍亮着的就是<b>不依赖平行公设</b>的命题：I.1–I.28 与 I.31。红色边界从 <b>I.29</b> 开始——那是第五公设第一次被引用的地方。</p>' +
            '<p class="cmp"><span>实际写法（拖到 I.29）</span><b>' + pct(1 - r.lostFrac) + '</b><span>反事实（I.1 就用上）</span><b class="bad">' + pct(1 - early.lostFrac) + '</b></p>' +
            '<table class="mini"><tr><th>单独抽掉</th><th>幸存命题</th><th>保留率</th></tr>' + rows + '</table>' +
            '<p class="dim">正因为这道防火墙，两千年后改掉第五公设得到的非欧几何，可以原封不动继承这 ' + r.keptTargets.length + ' 个命题。</p>'
        });
      }
    },
    {
      label: '📐 勾股定理的地基',
      tip: '高亮 I.47 的最致命单点',
      run: function (api) {
        var r = api.pull(['I.4']);
        api.card({
          tone: 'amber', title: '抽掉 I.4（边角边）：震碎 ' + r.lostTargets.length + ' / ' + r.T + ' 个命题',
          html: '<p>I.4 只靠一条「叠合公理」立足，却是全卷最繁忙的承重墙之一。对比一下：第五公设只带走 ' + api.simOn(null, ['公设5']).lostTargets.length + ' 个。</p><p class="dim">「用得多」与「用得晚」是两种完全不同的结构风险。</p>'
        });
      }
    }
  ];

  /* ============ 2. 怀尔斯《费马大定理》21 节点 + 巴塞尔问题 4 证法 ============ */
  var WILES_1993 = [
    '# 怀尔斯证明费马大定理 · 宏观依赖图（21 节点，1993 年剑桥讲座版）',
    'Frey曲线 [note:假设费马方程有解 a^p+b^p=c^p，构造半稳定椭圆曲线 y²=x(x−a^p)(x+b^p)（Frey 1984）]',
    'Ribet定理 [note:ε 猜想（Serre 提出，Ribet 1986 证明）：水平降低]',
    'Langlands–Tunnell [note:二面体 / 四面体 / 八面体型 2 维表示的模性]',
    'Mazur形变理论 [note:Galois 表示的泛形变环（Mazur 1989）]',
    'Mazur同源定理 [note:有理椭圆曲线挠点 / 同源的分类]',
    'Hecke代数T [note:Hida 与 Ribet 等人的 Hecke 代数与同余理论]',
    'Galois上同调对偶 [note:Poitou–Tate 对偶与 Selmer 群计算框架]',
    'Kolyvagin–Flach欧拉系 [risk:high] [note:1993 版用来给 Selmer 群定上界的工具——缺口所在]',
    'mod3表示是模的 <- Langlands–Tunnell [note:E 的 3 挠点给出的剩余表示来自模形式]',
    '3-5切换 <- mod3表示是模的, Mazur同源定理 [note:mod 3 可约时借一条辅助曲线换到 mod 5]',
    '剩余表示模性 <- mod3表示是模的, 3-5切换',
    '泛形变环R <- Mazur形变理论',
    'R到T的满射 <- 泛形变环R, Hecke代数T',
    '数值判别准则 <- R到T的满射, Galois上同调对偶 [note:R=T 当且仅当 Selmer 群的阶不超过同余模的阶]',
    'Selmer群上界 <- Kolyvagin–Flach欧拉系, Galois上同调对偶',
    '最小情形R=T <- 数值判别准则, Selmer群上界',
    '非最小情形归纳 <- 最小情形R=T, 数值判别准则',
    '模性提升定理 <- 非最小情形归纳',
    '半稳定椭圆曲线皆模 <- 模性提升定理, 剩余表示模性 [target]',
    'Frey曲线非模 <- Frey曲线, Ribet定理',
    '费马大定理 <- 半稳定椭圆曲线皆模, Frey曲线非模, Frey曲线 [target]'
  ].join('\n');

  var WILES_1994 = WILES_1993
    .replace('1993 年剑桥讲座版', '1994 年修补版：Taylor–Wiles 原位热替换')
    .replace("Kolyvagin–Flach欧拉系 [risk:high] [note:1993 版用来给 Selmer 群定上界的工具——缺口所在]\n", '')
    .replace('Selmer群上界 <- Kolyvagin–Flach欧拉系, Galois上同调对偶',
      'Taylor–Wiles拼补法 <- Hecke代数T, Galois上同调对偶 [note:1994-09-19 的灵感：加辅助素数层层拼补，证明 T 是完全交]\nSelmer群上界 <- Taylor–Wiles拼补法, Galois上同调对偶');

  var BASEL = [
    '# 巴塞尔问题 1 + 1/4 + 1/9 + … = π²/6 的四种证法：同一个结论，四条互相独立的路',
    'ζ(2)=π²/6 <- 欧拉乘积证法, 傅里叶证法, 二重积分证法, 柯西初等证法 [or] [target]',
    '复分析·Weierstrass分解 [risk:high] [group:高等分析] [note:整函数按零点分解成无穷乘积]',
    '傅里叶分析·L²理论 [risk:high] [group:高等分析] [note:平方可积函数的正交展开]',
    '积分理论·逐项积分 [risk:high] [group:高等分析] [note:单调 / 控制收敛，允许积分与求和交换]',
    'sin的无穷乘积 <- 复分析·Weierstrass分解 [note:sin x = x∏(1 − x²/n²π²)]',
    '幂级数比较系数 [note:把乘积展开后与泰勒级数的 x³ 系数对比]',
    '欧拉乘积证法 <- sin的无穷乘积, 幂级数比较系数 [note:欧拉 1735]',
    'Parseval恒等式 <- 傅里叶分析·L²理论',
    '傅里叶证法 <- Parseval恒等式 [note:对 f(x)=x 用 Parseval]',
    '几何级数展开 [note:1/(1−xy) = Σ (xy)^n]',
    '重积分换元 <- 积分理论·逐项积分',
    '二重积分证法 <- 几何级数展开, 重积分换元 [note:Apostol 1983：∬ dxdy/(1−xy)]',
    '棣莫弗公式 [note:(cos θ + i sin θ)^n]',
    '韦达定理 [note:根与系数的关系]',
    '夹逼不等式 [note:sin x < x < tan x]',
    '柯西初等证法 <- 棣莫弗公式, 韦达定理, 夹逼不等式 [note:柯西 1821，《分析教程》注记 VIII]'
  ].join('\n');

  var KF = 'Kolyvagin–Flach欧拉系';
  var wilesEggs = [
    {
      label: '💥 1993：抽掉 Kolyvagin–Flach',
      tip: '重演 1993 年秋天审稿人 Nick Katz 发现的那个缺口',
      run: function (api) {
        if (!api.has(KF)) api.load(WILES_1993, { quiet: true });
        var r = api.pull([KF]);
        api.card({
          tone: 'red', title: '塌方 ' + r.deadNodes + ' / ' + r.activeNodes + ' = ' + pct(r.nodeFrac) + '，完好 ' + pct(1 - r.nodeFrac),
          html: '<p>欧拉系方法给不出想要的 Selmer 群上界，连坐链条：<b>Selmer 群上界 → 最小情形 R=T → 非最小情形归纳 → 模性提升定理 → 半稳定曲线皆模 → 费马大定理</b>。</p>' +
            '<p>但请看仍然亮着的 ' + (r.activeNodes - r.deadNodes) + ' 个节点：形变环、Hecke 代数、数值判别准则、3–5 切换……<b>三分之二的建筑毫发无损</b>，所以只需要换掉一根梁。</p>' +
            '<p class="dim">现在点右边的「1994 热替换」。</p>'
        });
      }
    },
    {
      label: '🔧 1994：热替换 Taylor–Wiles',
      tip: '把坏掉的那一块原位换成 Taylor–Wiles 拼补法',
      run: function (api) {
        var before = api.simOn(WILES_1993, [KF]);
        api.load(WILES_1994, { quiet: true, flash: ['Taylor–Wiles拼补法'] });
        var after = api.simOn(null, []);
        api.chime();
        api.card({
          tone: 'green', title: '原位热替换成功：' + pct(1 - before.nodeFrac) + ' → ' + pct(1 - after.nodeFrac) + ' 完好',
          html: '<p>新节点 <b>Taylor–Wiles 拼补法</b> 只接在两个<b>本来就完好</b>的旧模块上（Hecke 代数 T、Galois 上同调对偶），下游 6 个节点一行都不用改就全部复活。</p>' +
            '<p class="dim">结构视角下，这正是 1993 版「可修」的原因：缺口是一个低扇入、接口清晰的叶子部件，而不是地基。节点数仍是 21。</p>'
        });
      }
    },
    {
      label: '∑ 切到巴塞尔问题 4 证法',
      tip: '同一结论的四条独立证明路线（OR 汇聚）',
      run: function (api) { api.view(1); }
    }
  ];
  var ADV = ['复分析·Weierstrass分解', '傅里叶分析·L²理论', '积分理论·逐项积分'];
  var baselEggs = [
    {
      label: '🚫 关闭全部高等分析工具',
      tip: '一次抽掉复分析、傅里叶分析、积分理论三件重武器',
      run: function (api) {
        var r = api.pull(ADV);
        var proofs = ['欧拉乘积证法', '傅里叶证法', '二重积分证法', '柯西初等证法'];
        var alive = proofs.filter(function (p) { return r.status[p] === 'ok'; });
        api.card({
          tone: 'cyan', title: '4 条证法倒了 ' + (4 - alive.length) + ' 条，结论依然成立',
          html: '<p>幸存的只有 <b>' + alive.join('、') + '</b>——它只用棣莫弗公式、韦达定理和 sin x &lt; x &lt; tan x 三件中学工具。</p>' +
            '<p>ζ(2)=π²/6 是一个真正的 <b>OR 门</b>：四路上游互不同源，所以三刀下去仍保住 ' + r.keptTargets.length + ' / ' + r.T + ' 个目标。</p>' +
            '<p class="dim">对比「代码 / 电路」标本里的假双保险——那里的两路其实同源。</p>'
        });
      }
    },
    {
      label: '🎯 再补一刀试试',
      tip: '在关闭高等分析的基础上，再抽掉夹逼不等式',
      run: function (api) {
        var r = api.pull(ADV.concat(['夹逼不等式']));
        api.card({ tone: 'red', title: '第 4 刀落在「夹逼不等式」：结论' + (r.lostTargets.length ? '终于倒下' : '仍然幸存'), html: '<p>四路各有一个互不相同的命门，对手至少要 4 刀才能震碎结论——这就是抗灾曲线上 W(3) 仍为 100% 而 W(4) 归零的含义。去「体检仪表盘」拖动 k 滑块验证。</p>' });
      }
    },
    { label: '↩ 回到费马大定理', tip: '返回怀尔斯证明的宏观图', run: function (api) { api.view(0); } }
  ];

  /* ============ 3. 《美国宪法》26 节点分仓网 ============ */
  var CONSTITUTION = [
    '# 《美国宪法》核心条文 · 功能依赖图（26 节点）',
    '# 边的含义：「这一条要运转，离不开哪一条」。修正案一经批准即独立生效，不再回头依赖第五条。',
    '# A ~> B 表示非单调补丁：A 覆盖 / 废止 B（B 平时休眠；A 一旦被撤回，B 就复活）。',
    '第一条·国会 [note:立法权、征税权、宣战权]',
    '第二条·总统 [note:行政权、否决权、任命权]',
    '第三条·司法 [note:联邦法院与终身法官]',
    '第四条·州际关系 [note:充分信任与尊重、引渡、新州加入] [target]',
    '第五条·修宪程序 [note:国会 2/3 提出 + 3/4 州批准] [target]',
    '第六条·最高条款 [note:宪法与联邦法律为全国最高法]',
    '第七条·批准生效 [note:九州批准即生效] [target]',
    '司法审查 <- 第三条·司法, 第六条·最高条款 [target] [note:Marbury v. Madison 1803]',
    '弹劾与否决制衡 <- 第一条·国会, 第二条·总统 [target] [note:否决、推翻否决、弹劾]',
    '第1修正案·言论宗教 [target] [group:权利法案]',
    '第2修正案·持枪 [target] [group:权利法案]',
    '第4修正案·搜查扣押 [target] [group:权利法案]',
    '第5修正案·正当程序 [target] [group:权利法案]',
    '第6修正案·公正审判 <- 第三条·司法 [target] [group:权利法案] [note:陪审团审判需要法院存在]',
    '第8修正案·禁止酷刑 [target] [group:权利法案]',
    '第10修正案·州保留权力 [target] [group:权利法案]',
    '第13修正案·废除奴隶制 [target] [group:重建修正案]',
    '第14修正案·平等保护 [target] [group:重建修正案]',
    '第15修正案·投票权不分种族 [target] [group:重建修正案]',
    '并入原则 <- 第14修正案·平等保护, 司法审查 [target] [note:经第 14 修正案把权利法案适用到各州]',
    '第16修正案·所得税 <- 第一条·国会 [target]',
    '第19修正案·女性选举权 [target]',
    '第22修正案·总统任期 <- 第二条·总统 [target]',
    '第21修正案·废除禁酒 [target]',
    '第18修正案·禁酒令 [note:1919 批准，1933 被第 21 修正案废除]',
    '五分之三条款 [note:原第一条第二款的人口折算，被第 14 修正案第二款取代]',
    '第21修正案·废除禁酒 ~> 第18修正案·禁酒令',
    '第14修正案·平等保护 ~> 五分之三条款'
  ].join('\n');

  var constitutionEggs = [
    {
      label: '⚡ 最狠的单条冲击',
      tip: '让引擎找出最致命的那一条并抽掉它',
      run: function (api) {
        var w = api.worst(1), r = api.pull(w.set);
        api.card({
          tone: 'cyan', title: '最坏情况仍保住 ' + r.keptTargets.length + ' / ' + r.T + ' = ' + pct(1 - r.lostFrac),
          html: '<p>引擎穷举了全部单条冲击，最致命的是 <b>' + w.set.join('、') + '</b>，也只带走 ' + r.lostTargets.length + ' 项。</p>' +
            '<p>原因一眼可见：图只有 3 层深，修正案彼此几乎不互相引用——<b>扁平分仓</b>。代价是没有复用：每项权利都要单独写、单独批准。</p>' +
            '<p class="dim">对比《三体》标本：那里一个设定能带走 92.3%。</p>'
        });
      }
    },
    {
      label: '🍺 撤回第 21 修正案',
      tip: '非单调补丁：废除者被撤回，被废除者复活',
      run: function (api) {
        var r = api.pull(['第21修正案·废除禁酒']);
        api.card({
          tone: 'amber', title: r.revived.length ? '禁酒令复活了' : '没有条文复活',
          html: '<p>普通依赖是单调的：抽掉前提，结论只会更少。但<b>修法补丁</b>是非单调的——第 21 修正案的全部功能就是让第 18 修正案失效，把它抽掉，琥珀色的 <b>' + (r.revived.join('、') || '—') + '</b> 反而重新生效。</p>' +
            '<p class="dim">所以体检时休眠条文不计入目标，也不参与 W(k)；它们用虚线单独标出。再试试抽掉第 14 修正案。</p>'
        });
      }
    }
  ];

  /* ============ 4. 《三体》三部曲 22 节点防吃书图 ============ */
  var THREEBODY = [
    '# 《三体》三部曲 · 世界观设定 → 核心剧情（22 节点：9 条设定 + 13 段剧情）',
    '# 剧情是目标；设定被改（吃书）时，看哪些剧情站不住。',
    '三体问题无解 [group:设定] [note:三颗恒星的运动不可预测，乱纪元与恒纪元无规律交替]',
    '太阳增益镜面 [risk:high] [group:设定] [note:太阳的能量镜面可以把电波放大上亿倍]',
    '光速上限 [risk:high] [group:设定] [note:任何物体与信息都无法超越光速]',
    '宇宙社会学公理 [group:设定] [note:生存是文明第一需要；文明不断增长但宇宙物质总量不变]',
    '智子技术 [group:设定] [note:把质子二维展开蚀刻成智能计算机]',
    '降维武器 [group:设定] [note:维度可以被当作武器：二向箔]',
    '人类思维不透明 [group:设定] [note:人类会隐瞒与欺骗，三体人思维透明]',
    '红岸基地 [group:设定] [note:文革时期的地外文明探测工程]',
    '黑暗森林法则 <- 宇宙社会学公理, 光速上限 [group:设定] [note:猜疑链 + 技术爆炸；距离与光速让沟通永远来不及]',
    '三体文明两百次轮回 <- 三体问题无解 [target] [note:三体游戏里的文明反复毁灭与重生]',
    '叶文洁向宇宙发出信号 <- 太阳增益镜面, 红岸基地 [target]',
    '三体舰队远征地球 <- 叶文洁向宇宙发出信号, 三体问题无解 [target] [note:收到信号 + 母星不可久居]',
    '智子锁死地球科学 <- 三体舰队远征地球, 智子技术, 光速上限 [target] [note:舰队要飞四百年，必须先冻结人类的科技]',
    '面壁计划 <- 智子锁死地球科学, 人类思维不透明 [target] [note:智子无处不在，只有大脑里的计划是安全的]',
    '罗辑悟出黑暗森林 <- 叶文洁向宇宙发出信号, 黑暗森林法则 [target] [note:叶文洁把宇宙社会学公理交给了罗辑]',
    '咒语验证·恒星187J3X1 <- 罗辑悟出黑暗森林, 太阳增益镜面 [target] [note:借太阳向宇宙广播一颗恒星的坐标]',
    '水滴全歼联合舰队 <- 智子锁死地球科学 [target] [note:被锁死两百年的人类舰队不堪一击]',
    '黑暗森林威慑建立 <- 咒语验证·恒星187J3X1, 水滴全歼联合舰队 [target]',
    '威慑失效与引力波广播 <- 黑暗森林威慑建立 [target] [note:执剑人交接，万有引力号启动广播]',
    '阶梯计划与云天明童话 <- 三体舰队远征地球, 光速上限 [target] [note:只送得动一颗大脑；童话里藏着曲率驱动的秘密]',
    '二向箔打击太阳系 <- 威慑失效与引力波广播, 降维武器, 黑暗森林法则 [target]',
    '光速飞船逃离与黑域 <- 二向箔打击太阳系, 阶梯计划与云天明童话, 光速上限 [target] [note:曲率驱动飞船与降低光速的安全声明]'
  ].join('\n');

  function tbEgg(label, node, quip) {
    return {
      label: label, tip: '假如作者吃书，改掉「' + node + '」这条设定',
      run: function (api) {
        var r = api.pull([node]);
        api.card({
          tone: 'red', title: '震碎 ' + r.lostTargets.length + ' / ' + r.T + ' = ' + pct(r.lostFrac) + ' 的核心剧情',
          html: '<p>' + quip + '</p><p>幸存剧情：<b>' + (r.keptTargets.join('、') || '无') + '</b>。</p>' +
            '<p class="dim">长篇科幻的结构偏好和《几何原本》相反：极高的复用（少数设定撑起全部剧情）换来了戏剧张力，也换来了单点命门。</p>'
        });
      }
    };
  }
  var threebodyEggs = [
    tbEgg('☀️ 抽掉「太阳增益镜面」', '太阳增益镜面', '没有能把电波放大上亿倍的太阳，叶文洁的信号出不了太阳系：没有回信、没有远征、没有智子，罗辑也无法用咒语验证黑暗森林。整个三部曲只剩下三体人自己的乱纪元。'),
    tbEgg('🚀 抽掉「光速上限」', '光速上限', '如果可以超光速：舰队不必飞四百年，就不需要智子锁死科学；文明之间来得及沟通，猜疑链断裂，黑暗森林法则不成立；曲率驱动也不再稀奇。'),
    {
      label: '🛟 两条命门都保住时',
      tip: '排除两条最危险的设定后，剩下的最坏单点是谁',
      run: function (api) {
        api.reset();
        var b = api.blast().filter(function (x) { return x.id !== '太阳增益镜面' && x.id !== '光速上限'; })[0];
        var r = api.pull([b.id]);
        api.card({ tone: 'amber', title: '第三命门：' + b.id + '（震碎 ' + pct(r.lostFrac) + '）', html: '<p>即使两大设定稳如泰山，<b>' + b.id + '</b> 仍能带走 ' + r.lostTargets.length + ' 段剧情。这类「剧情本身充当后续剧情的前提」的节点，是连载作品最容易吃书的地方。</p>' });
      }
    }
  ];

  /* ============ 5. 代码 / 门级电路混合示范标本 ============ */
  var MIXED = [
    '# 代码 / 门级电路混合示范（专门埋了三种结构病，去「手术单」标签逐个预览）',
    '# 病 1 · 循环依赖：auth.js → session.js → user.js → auth.js',
    '# 病 2 · 入口大锅饭：main.js 把所有业务模块静态全量 import，一损俱损',
    '# 病 3 · 假双保险：两个 OR 门看似双路，实则两路同源',
    '',
    '# —— 代码半区 ——',
    'cache.js [group:登录]',
    'userStore.js [group:登录] [note:用户库]',
    'auth.js <- session.js [group:登录]',
    'session.js <- cache.js, user.js [group:登录]',
    'user.js <- userStore.js, auth.js [group:登录] [note:为了一个权限常量反向 import 了 auth.js]',
    'warehouse.js [group:报表] [note:数仓连接]',
    'report.js <- warehouse.js [group:报表]',
    'payGateway.js [risk:high] [group:账单] [note:第三方支付网关]',
    'billing.js <- payGateway.js [group:账单]',
    'main.js <- auth.js, report.js, billing.js [note:启动入口：静态全量 import 三个互不相干的业务]',
    '页面·登录 <- main.js [target] [group:登录]',
    '页面·报表 <- main.js [target] [group:报表]',
    '页面·账单 <- main.js [target] [group:账单]',
    '',
    '# —— 门级 / 运维半区 ——',
    '主电源 [risk:high]',
    '稳压器 <- 主电源',
    '供电A路 <- 主电源',
    '供电B路 <- 稳压器',
    '看门狗供电 <- 供电A路, 供电B路 [or] [note:OR 门：两路任一有电即可]',
    '复位电路 <- 看门狗供电 [target]',
    'logger.js',
    'metrics.js <- logger.js',
    '探针A <- logger.js',
    '探针B <- metrics.js',
    '健康检查 <- 探针A, 探针B [or] [target] [note:OR 门：任一探针存活即报健康]'
  ].join('\n');

  var mixedEggs = [
    {
      label: '🔁 触发循环死锁',
      tip: '抽掉环上的任意一块，看整个环如何互相拖下水',
      run: function (api) {
        var r = api.pull(['cache.js']);
        api.card({
          tone: 'red', title: '只坏了一个缓存，三个页面全灭（震碎 ' + pct(r.lostFrac) + ' 的目标）',
          html: '<p>cache.js 只被 session.js 直接使用，但 session → auth → user → session 是一个<b>环</b>（红色脉冲），环上一损俱损；再加上 main.js 把 auth.js 和毫不相干的报表、账单绑在一起，三个页面全灭。</p><p class="dim">去右侧「手术单」打开「预览手术效果」，看解环 + 拆仓之后同一刀还能砍倒多少。</p>'
        });
      }
    },
    {
      label: '🪤 戳穿假双保险',
      tip: '抽掉两路「冗余」背后的共同来源',
      run: function (api) {
        var r = api.pull(['主电源', 'logger.js']);
        api.card({
          tone: 'amber', title: '两个 OR 门，两刀全灭',
          html: '<p><b>看门狗供电</b>有 A、B 两路，可 B 路的稳压器也接在同一个主电源上；<b>健康检查</b>有两个探针，可它们都靠 logger.js。画成图以后，双路在上游汇成了同一个<b>支配点</b>。</p><p>花了两份钱，只买到一份保险。' + (r.lostTargets.length === r.T ? '此刻全部 ' + r.T + ' 个目标都已倒下。' : '') + '</p>'
        });
      }
    },
    {
      label: '🩺 直接看手术单',
      tip: '打开手术单标签并预览收益最高的一台手术',
      run: function (api) { api.reset(); api.openSurgery(0); }
    }
  ];

  /* ============ 6. 跨时区协作与发版流程（domain: workflow，v1.4） ============ */
  // 一个制作人 + 程序在同一时区、服主带着玩家在另一个时区、代码与服务器在云端的小团队。
  var WF_BEFORE = [
    '# domain: workflow',
    '# 跨时区协作与发版流程 · 优化前（事事经制作人人工传话 + PR 后才人工编译的返工环）',
    '# 读法：「B <- A」= B 要等 A。三个分组 = 三拨会一起下线的人和工具。',
    '制作人 [group:制作人时区] [risk:high] [note:唯一懂全局、唯一有发版权限的人；和服主差 8 小时，他睡觉时没人能拍板]',
    '程序 [group:制作人时区] [note:写代码的人，和制作人同一时区]',
    '服主 [group:服主时区] [note:管正式服、带玩家实测]',
    '玩家群反馈 [group:服主时区] [note:玩家在群里报的 Bug 和建议]',
    '服务器崩溃日志 [group:云端自动化] [note:正式服自动吐出的报错记录]',
    '代码仓库 [group:云端自动化] [note:Git 托管平台]',
    '制作人人工传话 <- 制作人, 玩家群反馈, 服务器崩溃日志 [group:制作人时区] [note:传话筒：反馈和日志都先发给制作人，再由他一条条转述给程序和服主]',
    '代码改动 <- 程序, 制作人人工传话, 打回返工 [group:制作人时区] [via:制作人人工传话=玩家群反馈|服务器崩溃日志] [note:程序真正要的只是反馈和日志原文；还得等上一轮打回意见]',
    '打回返工 <- PR后人工编译 [note:编译报错才打回，改完重新排队等下一次编译]',
    'PR后人工编译 <- 代码改动, 代码仓库, 制作人 [group:制作人时区] [note:提了 PR 之后，才由制作人在自己电脑上手动编译验证]',
    '手动打包发版 <- 代码改动, PR后人工编译, 制作人 [group:制作人时区] [note:打包脚本和上传权限都只在制作人手里]',
    '临时规避方案 <- 服主, 制作人人工传话 [group:服主时区] [via:制作人人工传话=服务器崩溃日志] [note:线上出事时，服主要等制作人转述日志结论才知道怎么先顶住]',
    '新版本发布 <- 手动打包发版 [target]',
    '线上故障止血 <- 临时规避方案 [target]',
    '玩家反馈有回音 <- 制作人人工传话, 服主 [target] [via:制作人人工传话=玩家群反馈] [note:服主等制作人回话后才能在群里答复玩家]'
  ].join('\n');

  var WF_AFTER = [
    '# domain: workflow',
    '# 跨时区协作与发版流程 · 优化后（24h 自动热修 + PR 自动编译 + 一键发版）',
    '# 同一支团队、同样三个目标：传话筒取消了，返工环前置成自动校验，关键岗位都有人或机器代班。',
    '制作人 [group:制作人时区] [note:只做决策与验收，不再当传话筒]',
    '程序 [group:制作人时区]',
    '服主 [group:服主时区]',
    '玩家群反馈 [group:服主时区]',
    '服务器崩溃日志 [group:云端自动化] [note:正式服自动上报，谁都能直接看]',
    '代码仓库 [group:云端自动化]',
    'CI流水线 [group:云端自动化] [note:云端自动编译 / 打包 / 部署]',
    '反馈自动建单 <- 玩家群反馈 [group:云端自动化] [note:玩家在群里 @机器人 就自动建单并回执，不用再等谁来回话]',
    '待办清单 <- 反馈自动建单, 服务器崩溃日志 [or] [note:工单和崩溃日志任一来源都能直接进待办]',
    '代码改动 <- 程序, 待办清单 [group:制作人时区]',
    'PR自动编译 <- 代码改动, 代码仓库, CI流水线 [group:云端自动化] [note:一提 PR 就自动编译，报错当场可见，不再排队等人、也不再来回打回]',
    '发版放行 <- 制作人, 服主 [or] [note:两个时区任一人点头即可，谁醒着谁放行]',
    '一键发版 <- 代码改动, PR自动编译, 发版放行, CI流水线 [group:云端自动化] [note:打 tag 自动打包上传，发版权限存在云端而不是某个人的电脑里]',
    '24h自动热修 <- 服务器崩溃日志, CI流水线 [group:云端自动化] [note:崩溃特征命中已知问题时自动回滚 / 打热修补丁]',
    '服主手动规避 <- 服主 [group:服主时区] [note:自动热修没接住时，服主照值班手册先顶住]',
    '新版本发布 <- 一键发版 [target]',
    '线上故障止血 <- 24h自动热修, 服主手动规避 [or] [target]',
    '玩家反馈有回音 <- 反馈自动建单 [target]'
  ].join('\n');

  var WF_TZ = ['制作人', '程序', '制作人人工传话', '代码改动', 'PR后人工编译', '手动打包发版'];
  function wfCompare(api) {
    var a = api.stats(WF_BEFORE), b = api.stats(WF_AFTER);
    function row(name, x, y, lowerBetter) { var good = lowerBetter ? y.v < x.v : y.v > x.v; return '<tr><td>' + name + '</td><td class="num">' + x.t + '</td><td class="num"><b class="' + (good ? 'up' : '') + '">' + y.t + '</b></td></tr>'; }
    function w(st, k) { var p = st.points[Math.min(k, st.points.length - 1)]; return { v: p.w, t: p.surv + ' / ' + st.T + ' = ' + pct(p.w) }; }
    function n(v) { return { v: v, t: String(v) }; }
    function f(v) { return { v: v, t: pct(v) }; }
    return '<table class="mini"><tr><th>真实重算</th><th>优化前</th><th>优化后</th></tr>' +
      row('返工环（死结）个数', n(a.cycles), n(b.cycles), true) +
      row('最倒霉掉 1 块还剩 W(1)', w(a, 1), w(b, 1)) +
      row('最倒霉掉 2 块还剩 W(2)', w(a, 2), w(b, 2)) +
      row('最惨一块连累多少', f(a.maxBlast), f(b.maxBlast), true) +
      row('平时平均保住（各自出事）', f(a.expected), f(b.expected)) +
      row('平时平均保住（同组一起出事）', f(a.expectedCorr), f(b.expectedCorr)) +
      '</table>';
  }
  var wfBeforeEggs = [
    {
      label: '😴 假如制作人离线 / 睡觉',
      tip: '抽掉「制作人」一个人，看哪些环节跟着全挂',
      run: function (api) {
        var r = api.pull(['制作人']);
        api.card({
          tone: 'red', title: '制作人一睡觉：' + r.lostTargets.length + ' / ' + r.T + ' 个目标停摆，连坐 ' + (r.deadNodes - 1) + ' 个环节',
          html: '<p>他只是去睡了个觉，可<b>传话、编译、打包、发版</b>都只有他能做：程序拿不到反馈原文，服主等不到日志结论，连在群里回玩家一句话都要等他醒。</p>' +
            '<p>幸存目标：<b>' + (r.keptTargets.join('、') || '无') + '</b>。</p>' +
            '<p class="dim">去右侧「手术单」看三台真实重算的手术：打破返工死结、取消传话筒中转、给关键单点加兜底。或者直接点下面的「切到优化后」。</p>'
        });
      }
    },
    {
      label: '🌙 触发跨时区休眠冲击',
      tip: '同一时区的人会一起下线：把「制作人时区」整组同时抽掉',
      run: function (api) {
        var r = api.pull(WF_TZ.filter(function (id) { return api.has(id); }));
        var st = api.stats(null);
        api.card({
          tone: 'amber', title: '整个制作人时区入夜：' + r.lostTargets.length + ' / ' + r.T + ' 个目标停摆',
          html: '<p>同一时区的人不是各自独立出事的——天一黑，<b>制作人和程序一起下线</b>，这叫共因失效。把每个人当成“各自有 10% 的概率不在”来算，会严重高估这条流程的可靠性。</p>' +
            '<p class="cmp"><span>各自出事时平均保住</span><b>' + pct(st.expected) + '</b><span>同组一起出事时平均保住</span><b class="bad">' + pct(st.expectedCorr) + '</b></p>' +
            '<p class="dim">去右侧「结构透露的心思」，勾上「模拟同组一起出事（相关冲击）」，手术单会按这个更贴近现实的口径重新排序。</p>'
        });
      }
    },
    {
      label: '🚀 切到「优化后」对比',
      tip: '24h 自动热修 + PR 自动编译 + 一键发版：同样三个目标，曲线差多少',
      run: function (api) {
        api.view(1);
        api.card({ tone: 'green', title: '优化后：同一支团队，同样三个目标', html: wfCompare(api) + '<p class="dim">表里每个数字都是引擎对两张图现场算出来的。点任意节点再抽一次试试，比如还是抽「制作人」。</p>' });
      }
    }
  ];
  var wfAfterEggs = [
    {
      label: '😴 再让制作人睡一觉',
      tip: '同一刀，在优化后的流程里还能砍倒多少',
      run: function (api) {
        var before = api.simOn(WF_BEFORE, ['制作人']), r = api.pull(['制作人']);
        api.card({
          tone: 'green', title: '制作人照样去睡：停摆 ' + before.lostTargets.length + ' / ' + before.T + ' → ' + r.lostTargets.length + ' / ' + r.T,
          html: '<p>发版放行改成了<b>两个时区任一人点头</b>，编译和打包交给云端流水线，反馈和日志谁都能直接看——制作人从“每一步都卡在他手上”变成了“只做决策与验收”。</p>' +
            '<p class="dim">他仍然重要，只是不再是单点。</p>'
        });
      }
    },
    {
      label: '☁️ 云端自动化整组宕机',
      tip: '优化后的新风险：把「云端自动化」整组同时抽掉',
      run: function (api) {
        var ids = ['服务器崩溃日志', '代码仓库', 'CI流水线', '反馈自动建单', 'PR自动编译', '一键发版', '24h自动热修'].filter(function (id) { return api.has(id); });
        var r = api.pull(ids);
        api.card({
          tone: 'amber', title: '云平台整体故障：' + r.lostTargets.length + ' / ' + r.T + ' 个目标停摆',
          html: '<p>自动化不是免费的午餐：把人工环节搬上云之后，<b>云平台成了新的共因</b>。发版和反馈回执一起停了。</p>' +
            '<p>但 <b>' + (r.keptTargets.join('、') || '没有任何目标') + '</b> 还在——因为它是一个真双保险：自动热修倒了，还有另一个时区的服主照值班手册手动顶住。</p>' +
            '<p class="dim">兜底要放在不同的时区 / 不同的工具上才算数。</p>'
        });
      }
    },
    {
      label: '📊 优化前后一键对比',
      tip: '把两张图各算一遍：环数、W(k)、连坐半径、平均保住',
      run: function (api) { api.reset(); api.card({ tone: 'cyan', title: '优化前 vs 优化后（现场重算）', html: wfCompare(api) + '<p class="dim">W(k) 的完整曲线在右侧「体检」页；切回「优化前」可以逐台预览把它改造成现在这样的手术。</p>' }); }
    },
    { label: '↩ 回到「优化前」', tip: '回到人工传话 + 返工环的版本', run: function (api) { api.view(0); } }
  ];

  var PRESETS = [
    { id: 'elements', cat: 'math', tag: '48 命题 · 抽掉第五公设', icon: '📐', name: '几何原本', full: '欧几里得《几何原本》卷一', blurb: '48 个命题、5 条公设。欧几里得把最可疑的第五公设一直拖到第 29 个命题才用——结构上的先见之明。', views: [{ name: '卷一全图', dsl: ELEMENTS, eggs: elementsEggs }] },
    { id: 'wiles', cat: 'math', tag: '21 节点 · 含巴塞尔问题 4 证法视图', icon: '🧮', name: '费马大定理', full: '怀尔斯证明 · 巴塞尔问题', blurb: '1993 年的证明有个缺口，却在一年后被原位修好；巴塞尔问题则展示同一结论的四条独立证法。', views: [{ name: '怀尔斯 21 节点', dsl: WILES_1993, eggs: wilesEggs }, { name: '巴塞尔 4 证法', dsl: BASEL, eggs: baselEggs }] },
    { id: 'constitution', cat: 'rules', tag: '26 条 · 分仓抗灾与后法废前法', icon: '⚖️', name: '美国宪法', full: '《美国宪法》核心条文', blurb: '扁平、低深度、几乎不复用：单条冲击伤不到筋骨。还带两处「后法废前法」的非单调补丁。', views: [{ name: '26 节点分仓网', dsl: CONSTITUTION, eggs: constitutionEggs }] },
    { id: 'threebody', cat: 'rules', tag: '22 节点 · 哪条设定一改全书散架', icon: '🌌', name: '三体', full: '《三体》三部曲防吃书图', blurb: '9 条设定撑起 13 段核心剧情。哪条设定一改，整部小说就散架？', views: [{ name: '22 节点设定网', dsl: THREEBODY, eggs: threebodyEggs }] },
    { id: 'mixed', cat: 'eng', tag: '24 节点 · 死结、大锅饭、假双保险', icon: '🧩', name: '代码 / 电路', full: '代码 / 门级电路混合示范', blurb: '故意埋了循环依赖、入口大锅饭、假双保险三种病，专门用来试手术单。', views: [{ name: '24 节点示范', dsl: MIXED, eggs: mixedEggs }] },
    { id: 'workflow', cat: 'eng', domain: 'workflow', tag: '协作流程 · 测单点与时差冲击', icon: '🌏', name: '跨时区协作', full: '跨时区协作与发版流程', blurb: '制作人和程序在一个时区，服主带玩家在另一个时区，代码和服务器在云端。事事经制作人传话、提了 PR 才人工编译——看看他一睡觉会停摆多少，再一键对比优化后的流程。', views: [{ name: '优化前（人工传话 + 返工环）', dsl: WF_BEFORE, eggs: wfBeforeEggs }, { name: '优化后（24h 自动热修 + PR 自动编译 + 一键发版）', dsl: WF_AFTER, eggs: wfAfterEggs }] }
  ];
  // 案例库下拉面板的分组
  PRESETS.categories = [
    { id: 'math', icon: '📐', name: '数学证明' },
    { id: 'rules', icon: '⚖️', name: '制度与叙事' },
    { id: 'eng', icon: '💻', name: '工程与协作' }
  ];

  root.LAPresets = PRESETS;
  if (typeof module !== 'undefined' && module.exports) module.exports = PRESETS;
})(typeof window !== 'undefined' ? window : globalThis);
