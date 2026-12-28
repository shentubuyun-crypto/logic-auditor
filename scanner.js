/* 逻辑审查器 · 输入通道
 * 1) 文本 DSL 解析 / 导出   2) 本地与 GitHub 代码依赖提取（JS/TS、Python、Java、Rust）
 * 3) AI 提图提示词与 BYOK 长文直提（密钥只进 sessionStorage）
 * 网络请求只发生在 scanGitHub() 与 byokExtract() 被用户点击触发时。
 */
(function (root) {
  'use strict';

  /* ================= DSL ================= */
  var ARROW = /<-|←|<—|⇐/;
  function stripComment(line) {
    var m = line.match(/(^|\s)(#|\/\/)/);
    return m ? line.slice(0, m.index) : line;
  }
  var DOMAIN_RE = /^\s*#\s*domain\s*[:：]\s*(code|logic|workflow)\s*$/i;
  function parseDSL(text) {
    var lines = String(text || '').replace(/\r/g, '').split('\n');
    var nodes = [], map = Object.create(null), errors = [], gateLine = Object.create(null), domain = '';
    function get(name) {
      if (!map[name]) { map[name] = { id: name, label: name, gate: 'and', deps: [], target: false, risk: '', group: '', note: '', overrides: [], virtual: false, via: null }; nodes.push(map[name]); }
      return map[name];
    }
    lines.forEach(function (raw, li) {
      var dm = raw.match(DOMAIN_RE); if (dm) { domain = dm[1].toLowerCase(); return; } // 场景指令：# domain: workflow
      var ln = li + 1, line = stripComment(raw), tags = [], bad = false;
      line = line.replace(/[\[【]([^\]】]*)[\]】]/g, function (_, t) { tags.push(t.trim()); return ' '; }).trim();
      if (!line) { if (tags.length) errors.push({ line: ln, msg: '标签前面缺少节点名' }); return; }
      if (/[\[\]【】]/.test(line)) { errors.push({ line: ln, msg: '方括号没有成对闭合' }); return; }
      var lhs, rhs = [], ov = line.indexOf('~>');
      if (ov >= 0) {
        var a = line.slice(0, ov).trim(), b = line.slice(ov + 2).trim();
        if (!a || !b) { errors.push({ line: ln, msg: '「A ~> B」两侧都需要节点名（A 覆盖 B）' }); return; }
        if (a === b) { errors.push({ line: ln, msg: '节点不能覆盖自己' }); return; }
        get(b); var na = get(a); if (na.overrides.indexOf(b) < 0) na.overrides.push(b);
        lhs = a;
      } else {
        var m = line.match(ARROW);
        if (m) {
          lhs = line.slice(0, m.index).trim();
          var r = line.slice(m.index + m[0].length);
          if (ARROW.test(r)) { errors.push({ line: ln, msg: '一行只能有一个「<-」' }); return; }
          if (!lhs) { errors.push({ line: ln, msg: '「<-」左边缺少结论' }); return; }
          if (/[,，、]/.test(lhs)) { errors.push({ line: ln, msg: '「<-」左边只能有一个结论（多个结论请分行写）' }); return; }
          rhs = r.split(/[,，、;；]/).map(function (s) { return s.trim(); });
          if (rhs.length === 1 && !rhs[0]) { errors.push({ line: ln, msg: '「<-」右边缺少前提' }); return; }
          if (rhs.some(function (s) { return !s; })) { errors.push({ line: ln, msg: '前提列表里有空项（多了一个逗号？）' }); rhs = rhs.filter(Boolean); }
        } else {
          if (/<|->|→/.test(line)) { errors.push({ line: ln, msg: '看不懂的箭头：依赖请写成「结论 <- 前提1, 前提2」' }); return; }
          lhs = line;
          if (/[,，]/.test(lhs)) { errors.push({ line: ln, msg: '单独声明节点时一行只写一个名字' }); return; }
        }
        var n = get(lhs);
        rhs.forEach(function (d) { get(d); if (n.deps.indexOf(d) < 0) n.deps.push(d); });
      }
      var node = get(lhs);
      tags.forEach(function (t) {
        var k = t.toLowerCase(), kv = t.match(/^([a-zA-Z\u4e00-\u9fa5]+)\s*[:：]\s*(.*)$/);
        if (k === 'target' || k === '目标') node.target = true;
        else if (k === 'or' || k === '或') { if (gateLine[lhs] && node.gate !== 'or') errors.push({ line: ln, msg: '「' + lhs + '」在第 ' + gateLine[lhs] + ' 行已声明为 AND' }); node.gate = 'or'; gateLine[lhs] = ln; }
        else if (k === 'and' || k === '与') { if (gateLine[lhs] && node.gate === 'or') errors.push({ line: ln, msg: '「' + lhs + '」在第 ' + gateLine[lhs] + ' 行已声明为 OR' }); else gateLine[lhs] = ln; }
        else if (k === 'wire' || k === '接线') node.virtual = true;
        else if (kv && /^(risk|风险)$/i.test(kv[1])) {
          var v = kv[2].toLowerCase(), mapR = { high: 'high', mid: 'mid', medium: 'mid', low: 'low', '高': 'high', '中': 'mid', '低': 'low' };
          if (mapR.hasOwnProperty(v)) node.risk = mapR[v]; else { errors.push({ line: ln, msg: 'risk 只能是 high / mid / low' }); bad = true; }
        }
        else if (kv && /^(group|分组|组)$/i.test(kv[1])) { if (kv[2]) node.group = kv[2].trim(); else errors.push({ line: ln, msg: 'group 后面要写分组名' }); }
        else if (kv && /^(note|注|说明)$/i.test(kv[1])) node.note = kv[2].trim();
        else if (kv && /^via$/i.test(kv[1])) { // [via:枢纽=子模块1|子模块2]：经由打包枢纽实际只用到这些子模块
          var eq = kv[2].indexOf('='), hub = eq > 0 ? kv[2].slice(0, eq).trim() : '', subs = eq > 0 ? kv[2].slice(eq + 1).split('|').map(function (x) { return x.trim(); }).filter(Boolean) : [];
          if (hub && subs.length) { node.via = node.via || Object.create(null); node.via[hub] = subs; } else errors.push({ line: ln, msg: 'via 的写法是 [via:枢纽=子模块1|子模块2]' });
        }
        else errors.push({ line: ln, msg: '不认识的标签 [' + t + ']（可用：target、or、risk:high、group:名字、note:说明）' });
      });
    });
    var graph = { nodes: nodes };
    if (domain) graph.domain = domain;
    return { graph: graph, errors: errors, lineCount: lines.length };
  }

  function toDSL(g, title) {
    var out = [];
    if (title) out.push('# ' + title);
    if (g.domain === 'workflow') out.push('# domain: workflow');
    function tags(n) {
      var t = '';
      if (n.gate === 'or' && n.deps.length) t += ' [or]';
      if (n.target) t += ' [target]';
      if (n.virtual) t += ' [wire]';
      if (n.risk) t += ' [risk:' + n.risk + ']';
      if (n.group) t += ' [group:' + n.group + ']';
      if (n.note) t += ' [note:' + n.note.replace(/[\[\]\n]/g, ' ') + ']';
      if (n.via) Object.keys(n.via).forEach(function (h) { if (n.via[h] && n.via[h].length) t += ' [via:' + h + '=' + n.via[h].join('|') + ']'; });
      return t;
    }
    g.nodes.forEach(function (n) { if (!n.deps.length) out.push(n.id + tags(n)); });
    g.nodes.forEach(function (n) { if (n.deps.length) out.push(n.id + ' <- ' + n.deps.join(', ') + tags(n)); });
    g.nodes.forEach(function (n) { (n.overrides || []).forEach(function (o) { out.push(n.id + ' ~> ' + o); }); });
    return out.join('\n');
  }

  /* ================= 代码依赖提取 ================= */
  var EXT_LANG = { js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js', py: 'py', java: 'java', rs: 'rs' };
  var SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|target|vendor|venv|\.venv|__pycache__|\.next|\.nuxt|coverage|\.idea|\.vscode|site-packages|bower_components)(\/|$)/;
  function langOf(path) {
    var m = path.match(/\.([A-Za-z0-9]+)$/);
    if (!m) return null;
    if (/\.min\.js$|\.d\.ts$/.test(path)) return null;
    return EXT_LANG[m[1].toLowerCase()] || null;
  }
  var TEST_PATH = /(^|\/)(__tests__|tests?|specs?|e2e|fixtures?)\//i;
  var TEST_FILE = /(^|\/)(tests?\.[^/.]+|conftest\.py|test_[^/]+|[^/]+_tests?\.[^/.]+|[^/]+\.(test|spec)\.[^/.]+|selftest[^/]*\.js)$/i;
  var JAVA_TEST_FILE = /(^|\/)[^/]*Tests?\.java$/;
  function isTestFile(p) { var s = String(p || '').replace(/\\/g, '/'); return TEST_PATH.test(s) || TEST_FILE.test(s) || JAVA_TEST_FILE.test(s); }
  function isManifest(p) { return /(^|\/)Cargo\.toml$/.test(String(p || '').replace(/\\/g, '/')); }
  function wanted(path, opts) { return !SKIP_DIR.test(path) && !!langOf(path) && !(opts && opts.excludeTests && isTestFile(path)); }
  function wantedOrManifest(path, opts) { return !SKIP_DIR.test(path) && (isManifest(path) || wanted(path, opts)); }
  function dirOf(p) { var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); }
  function join(dir, rel) {
    var parts = (dir ? dir.split('/') : []).concat(rel.split('/')), out = [];
    for (var i = 0; i < parts.length; i++) { var s = parts[i]; if (!s || s === '.') continue; if (s === '..') { if (!out.length) return null; out.pop(); } else out.push(s); }
    return out.join('/');
  }
  function stripC(text) { return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1'); }

  var JS_EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];
  // —— Barrel 用量分析与具名导入提取：谁实际取用了哪些名字 ——
  function clauseNames(s, includeType) { // "{ a, b as c, type d }" 的内容 → 源名字列表
    var out = [];
    s.split(',').forEach(function (raw) {
      var x = raw.trim();
      if (!x) return;
      if (!includeType && /^type\s+/.test(x)) return;
      x = x.replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
      if (/^[\w$]+$/.test(x)) out.push(x);
    });
    return out;
  }
  // [{ spec, names }]：names 为 null 表示「整包都要 / 说不清」；默认忽略 TS 纯类型导入（opts.includeTypeImports = true 可保留）
  function jsImportsDetailed(text, opts) {
    var incType = !!(opts && opts.includeTypeImports);
    text = stripC(text);
    var out = [], m, re;
    re = /\bimport\s+(type\s+)?([\w$*\s{},]+?)\s+from\s+['"]([^'"\n]+)['"]/g;
    while ((m = re.exec(text))) {
      if (!incType && m[1]) continue;
      var cl = m[2], names = null;
      if (cl.indexOf('*') < 0) {
        var br = cl.match(/\{([^}]*)\}/), head = cl.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
        var brNames = br ? clauseNames(br[1], incType) : [];
        if (!incType && !head && br && !brNames.length) continue;
        names = [];
        if (head) names.push('default');
        names = names.concat(brNames);
      }
      out.push({ spec: m[3], names: names });
    }
    re = /\bimport\s+['"]([^'"\n]+)['"]/g; while ((m = re.exec(text))) out.push({ spec: m[1], names: null });
    re = /\bexport\s+(type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"\n]+)['"]/g;
    while ((m = re.exec(text))) {
      if (!incType && m[1]) continue;
      var exNames = clauseNames(m[2], incType);
      if (!incType && !exNames.length) continue;
      out.push({ spec: m[3], names: exNames });
    }
    re = /\bexport\s+(type\s+)?\*(?:\s+as\s+[\w$]+)?\s*from\s*['"]([^'"\n]+)['"]/g;
    while ((m = re.exec(text))) { if (!incType && m[1]) continue; out.push({ spec: m[2], names: null }); }
    re = /\b(?:require|import)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g; while ((m = re.exec(text))) out.push({ spec: m[1], names: null });
    return out;
  }
  function jsSpecs(text, opts) {
    return jsImportsDetailed(text, opts).map(function (im) { return im.spec; });
  }
  function jsOwnExports(text) { // 文件自己定义并导出的名字；star = 还有 export * 说不清
    text = stripC(text);
    var names = Object.create(null), m, star = false, re;
    re = /\bexport\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*?|class|const|let|var|type|interface|enum|namespace)\s+([\w$]+)/g; while ((m = re.exec(text))) names[m[1]] = 1;
    if (/\bexport\s+default\b/.test(text)) names['default'] = 1;
    re = /\bexport\s+(?:type\s+)?\{([^}]*)\}/g; while ((m = re.exec(text))) m[1].split(',').forEach(function (x) { var a = x.trim().replace(/^type\s+/, '').split(/\s+as\s+/); var nm = (a[1] || a[0] || '').trim(); if (nm) names[nm] = 1; });
    if (/\bexport\s+\*\s+from\b/.test(text)) star = true;
    return { names: names, star: star };
  }
  // 转发表：导出名 → 来源文件；stars = export * 的来源文件
  function jsBarrelMap(path, text, has, opts) {
    var incType = !!(opts && opts.includeTypeImports);
    text = stripC(text);
    var map = Object.create(null), stars = [], unknownStar = false, bind = Object.create(null), m, re, n = 0;
    function pairs(s) {
      var out = [];
      s.split(',').forEach(function (raw) {
        var x = raw.trim();
        if (!x || (!incType && /^type\s+/.test(x))) return;
        var a = x.replace(/^type\s+/, '').split(/\s+as\s+/);
        var k0 = (a[0] || '').trim(), k1 = (a[1] || a[0] || '').trim();
        if (k0 && k1) out.push([k0, k1]);
      });
      return out;
    }
    re = /\bexport\s+(type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"\n]+)['"]/g;
    while ((m = re.exec(text))) {
      if (!incType && m[1]) continue;
      var ps = pairs(m[2]); if (!ps.length) continue;
      var f = resolveJs(path, m[3], has);
      ps.forEach(function (a) { map[a[1]] = f || false; }); n++;
    }
    re = /\bexport\s+(type\s+)?\*\s+as\s+([\w$]+)\s+from\s*['"]([^'"\n]+)['"]/g;
    while ((m = re.exec(text))) { if (!incType && m[1]) continue; map[m[2]] = resolveJs(path, m[3], has) || false; n++; }
    re = /\bexport\s+(type\s+)?\*\s*from\s*['"]([^'"\n]+)['"]/g;
    while ((m = re.exec(text))) { if (!incType && m[1]) continue; var f2 = resolveJs(path, m[2], has); if (f2) stars.push(f2); else unknownStar = true; n++; }
    // import x from './x'; export { x }
    re = /\bimport\s+(type\s+)?([\w$\s{},]+?)\s+from\s*['"]([^'"\n]+)['"]/g;
    while ((m = re.exec(text))) {
      if (!incType && m[1]) continue;
      var f3 = resolveJs(path, m[3], has); if (!f3) continue;
      var br = m[2].match(/\{([^}]*)\}/), head = m[2].replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
      if (head) bind[head] = f3;
      if (br) pairs(br[1]).forEach(function (a) { bind[a[1]] = f3; });
    }
    re = /\bexport\s+(type\s+)?\{([^}]*)\}(?!\s*from)/g;
    while ((m = re.exec(text))) { if (!incType && m[1]) continue; pairs(m[2]).forEach(function (a) { if (bind[a[0]] && !(a[1] in map)) { map[a[1]] = bind[a[0]]; n++; } }); }
    return n ? { map: map, stars: stars, unknownStar: unknownStar } : null;
  }

  function resolveJs(from, spec, has) {
    var base;
    if (spec[0] === '.') base = join(dirOf(from), spec);
    else if (/^[@~]\//.test(spec)) { // 常见别名 @/ → src/
      var rest = spec.slice(2), i = from.indexOf('src/');
      base = (i >= 0 ? from.slice(0, i) + 'src/' : 'src/') + rest;
    } else return null;
    if (base == null) return null;
    base = base.replace(/[?#].*$/, '');
    var cands = [base], noext = base.replace(/\.(js|jsx|mjs|cjs)$/, '');
    JS_EXT.forEach(function (e) { cands.push(base + e); });
    if (noext !== base) JS_EXT.forEach(function (e) { cands.push(noext + e); });
    JS_EXT.forEach(function (e) { cands.push(base + '/index' + e); });
    for (var k = 0; k < cands.length; k++) if (has[cands[k]]) return cands[k];
    return null;
  }

  function stripPy(text) {
    var s = String(text || ''), n = s.length, out = [], i = 0;
    while (i < n) {
      var ch = s[i];
      if (ch === '#') {
        while (i < n && s[i] !== '\n') { out.push(' '); i++; }
        continue;
      }
      if (ch === '\'' || ch === '"') {
        var triple = s[i + 1] === ch && s[i + 2] === ch;
        var q = ch;
        if (triple) {
          out.push(' ', ' ', ' '); i += 3;
          while (i < n) {
            if (s[i] === '\\' && i + 1 < n) { out.push(' ', s[i + 1] === '\n' ? '\n' : ' '); i += 2; continue; }
            if (s[i] === q && s[i + 1] === q && s[i + 2] === q) { out.push(' ', ' ', ' '); i += 3; break; }
            out.push(s[i] === '\n' ? '\n' : ' '); i++;
          }
        } else {
          out.push(' '); i++;
          while (i < n) {
            if (s[i] === '\\' && i + 1 < n) { out.push(' ', s[i + 1] === '\n' ? '\n' : ' '); i += 2; continue; }
            var doneP = s[i] === q || s[i] === '\n';
            out.push(s[i] === '\n' ? '\n' : ' '); i++;
            if (doneP) break;
          }
        }
        continue;
      }
      out.push(ch); i++;
    }
    return out.join('');
  }
  function pyLogicalLines(text, opts) {
    var incType = !!(opts && opts.includeTypeImports);
    var clean = stripPy(text);
    var rawLines = clean.split(/\r?\n/), logical = [], cur = '', curIndent = '', depth = 0;
    function indentCols(s) {
      var col = 0;
      for (var k = 0; k < s.length; k++) {
        if (s[k] === ' ') col++;
        else if (s[k] === '\t') col += 4 - (col % 4);
        else break;
      }
      return col;
    }
    for (var li = 0; li < rawLines.length; li++) {
      var ln = rawLines[li];
      if (!cur) {
        if (!ln.trim()) continue;
        curIndent = ln.match(/^[ \t]*/)[0];
        cur = ln;
      } else {
        cur += ' ' + ln.trim();
      }
      for (var ci = 0; ci < ln.length; ci++) {
        var c = ln[ci];
        if (c === '(' || c === '[' || c === '{') depth++;
        else if ((c === ')' || c === ']' || c === '}') && depth > 0) depth--;
      }
      var contSlash = /\\[ \t]*$/.test(ln);
      if (contSlash) cur = cur.replace(/\\[ \t]*$/, ' ');
      if (depth === 0 && !contSlash) {
        logical.push({ indent: indentCols(curIndent), text: cur });
        cur = ''; curIndent = '';
      }
    }
    if (cur) logical.push({ indent: indentCols(curIndent), text: cur });
    if (incType) return logical.map(function (x) { return x.text; });
    // 跳过 `if TYPE_CHECKING:` / `if typing.TYPE_CHECKING:` / `if t.TYPE_CHECKING:`（含 `and ...` 条件，不含 `not` / `or`）块内导入
    function isTypeCheckGuard(line) {
      var m = line.match(/^[ \t]*(?:if|elif)\s+([^:\n]+):/);
      if (!m) return false;
      var cond = m[1];
      if (!/(?:^|[^\w.])(?:[A-Za-z_]\w*\.)*TYPE_CHECKING\b/.test(cond)) return false;
      if (/\bor\b/.test(cond) || /\bnot\s*\(/.test(cond) || /\bnot\s+(?:[A-Za-z_]\w*\.)*TYPE_CHECKING\b/.test(cond)) return false;
      return true;
    }
    var kept = [], skipIndent = -1;
    for (var j = 0; j < logical.length; j++) {
      var item = logical[j];
      if (skipIndent >= 0) {
        if (item.indent > skipIndent) continue;
        skipIndent = -1;
      }
      if (isTypeCheckGuard(item.text)) {
        skipIndent = item.indent;
        continue;
      }
      kept.push(item.text);
    }
    return kept;
  }
  function pyImports(text, opts) {
    var out = [], lines = pyLogicalLines(text, opts);
    lines.forEach(function (line) {
      line.split(';').forEach(function (stmt) {
        var m1 = stmt.match(/^[ \t]*import[ \t]+(.+)$/);
        if (m1) {
          m1[1].split(',').forEach(function (s) {
            var ap = s.trim().split(/\s+as\s+/), n = (ap[0] || '').trim(), loc = (ap[1] || n.split('.')[0] || '').trim();
            if (/^[\w.]+$/.test(n)) out.push({ level: 0, mod: n, names: [], aliases: [{ orig: n, loc: loc }], star: false });
          });
          return;
        }
        var m2 = stmt.match(/^[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(.+)$/);
        if (m2) {
          var rhs = m2[3].replace(/[()]/g, ' ');
          var star = /(?:^|,)\s*\*\s*(?:,|$)/.test(rhs);
          var names = [], aliases = [];
          rhs.split(',').forEach(function (s) {
            var ap = s.trim().split(/\s+as\s+/), orig = (ap[0] || '').trim(), loc = (ap[1] || orig).trim();
            if (/^\w+$/.test(orig)) { names.push(orig); aliases.push({ orig: orig, loc: /^\w+$/.test(loc) ? loc : orig }); }
          });
          out.push({ level: m2[1].length, mod: m2[2], star: star, names: names, aliases: aliases });
        }
      });
    });
    return out;
  }
  function buildPyIndex(paths, has) {
    var idx = Object.create(null), pyPaths = paths.filter(function (p) { return /\.py$/.test(p); });
    if (!pyPaths.length) return idx;
    var hasMap = has || Object.create(null);
    if (!has) paths.forEach(function (p) { hasMap[p] = true; });
    var dirHasPy = Object.create(null), dirHasSetup = Object.create(null);
    pyPaths.forEach(function (p) {
      var d = dirOf(p), base = p.slice(p.lastIndexOf('/') + 1);
      dirHasPy[d] = 1;
      if (base === 'setup.py' || base === 'conftest.py' || base === 'noxfile.py' || base === 'fabfile.py') dirHasSetup[d] = 1;
    });
    var common = dirOf(pyPaths[0]).split('/').filter(Boolean);
    pyPaths.forEach(function (p) {
      var d = dirOf(p).split('/').filter(Boolean), k = 0;
      while (k < common.length && k < d.length && common[k] === d[k]) k++;
      common = common.slice(0, k);
    });
    var commonDir = common.join('/');
    var SRC_ROOT_RE = /^(?:src|lib|python|packages)$/;
    function addKey(key, p) {
      if (!key) return;
      var arr = idx[key] = idx[key] || [];
      if (arr.indexOf(p) < 0) arr.push(p);
    }
    function relKey(p, rootDir) {
      var rel = rootDir ? (p.indexOf(rootDir + '/') === 0 ? p.slice(rootDir.length + 1) : '') : p;
      if (!rel) return '';
      return rel.replace(/\.py$/, '').replace(/\/__init__$/, '').replace(/\//g, '.');
    }
    pyPaths.forEach(function (p) {
      var d = dirOf(p), topPkg = null, cur = d;
      while (cur && hasMap[cur + '/__init__.py']) {
        topPkg = cur;
        var par = dirOf(cur);
        if (par === cur) break;
        cur = par;
      }
      if (topPkg == null && hasMap['__init__.py'] && d === '') topPkg = '';
      if (topPkg != null) {
        // 绝对导入只从最外层包目录起算（如 src/flask/typing.py -> flask.typing），绝不索引内部后缀（避免 json/typing/http 撞标准库）
        var impRoot = topPkg ? dirOf(topPkg) : '';
        addKey(relKey(p, impRoot), p);
        // 兼容 PEP 420 命名空间父目录（如 py/app/core/__init__.py 且 py/app 无 __init__.py 但同级有业务 .py 文件）
        if (impRoot) {
          var impBase = impRoot.slice(impRoot.lastIndexOf('/') + 1), impPar = dirOf(impRoot);
          if (impPar && /^[A-Za-z_]\w*$/.test(impBase) && !SRC_ROOT_RE.test(impBase) && dirHasPy[impRoot] && !dirHasSetup[impRoot]) {
            addKey(relKey(p, impPar), p);
          }
        }
        return;
      }
      var root2 = '';
      if (d === '') root2 = '';
      else if (SRC_ROOT_RE.test(d.split('/')[0])) root2 = d.split('/')[0];
      else if (commonDir && p.indexOf(commonDir + '/') === 0) {
        var cBase = commonDir.slice(commonDir.lastIndexOf('/') + 1), cPar = dirOf(commonDir);
        if (cPar && /^[A-Za-z_]\w*$/.test(cBase) && !SRC_ROOT_RE.test(cBase) && !dirHasSetup[commonDir]) root2 = cPar;
        else root2 = commonDir;
      }
      addKey(relKey(p, root2), p);
    });
    return idx;
  }
  function pickNearest(from, cands) {
    if (!cands || !cands.length) return null;
    if (cands.length === 1) return cands[0];
    var fp = from.split('/'), best = null, bs = -1;
    cands.forEach(function (c) { var cp = c.split('/'), s = 0; while (s < fp.length && s < cp.length && fp[s] === cp[s]) s++; if (s > bs || (s === bs && c.length < best.length)) { bs = s; best = c; } });
    return best;
  }
  function resolvePyDetailed(from, imp, has, idx) {
    var res = [];
    function tryPath(base) { if (has[base + '.py']) return base + '.py'; if (has[base + '/__init__.py']) return base + '/__init__.py'; return null; }
    if (imp.level > 0) {
      var dir = dirOf(from);
      for (var i = 1; i < imp.level; i++) {
        if (!dir) return [];
        dir = dirOf(dir);
      }
      var base = imp.mod ? (dir ? dir + '/' : '') + imp.mod.replace(/\./g, '/') : dir;
      var hitAny = false, symNames = [];
      imp.names.forEach(function (n) {
        var r = tryPath((base ? base + '/' : '') + n);
        if (r) { res.push({ path: r, syms: null }); hitAny = true; }
        else symNames.push(n);
      });
      if (!hitAny || symNames.length) {
        var r0 = imp.mod ? tryPath(base) : (has[(base ? base + '/' : '') + '__init__.py'] ? (base ? base + '/' : '') + '__init__.py' : null);
        if (r0) res.push({ path: r0, syms: !imp.star && symNames.length ? symNames : null });
      }
    } else {
      var any = false, symNames2 = [];
      imp.names.forEach(function (n) {
        var r = pickNearest(from, idx[imp.mod + '.' + n]);
        if (r) { res.push({ path: r, syms: null }); any = true; }
        else symNames2.push(n);
      });
      if (!any || symNames2.length) {
        var parts = imp.mod.split('.');
        for (var k = parts.length; k >= 1; k--) {
          var r2 = pickNearest(from, idx[parts.slice(0, k).join('.')]);
          if (r2) { res.push({ path: r2, syms: !imp.star && k === parts.length && symNames2.length ? symNames2 : null }); break; }
          if (imp.names.length) break;
        }
      }
      // 包外独立脚本（所在目录及祖先目录均无 __init__.py）按 sys.path[0] 回退查找同目录模块，不影响包内及嵌套命名空间子包对标准库的隔离
      if (!res.length && imp.mod) {
        var fromDir = dirOf(from);
        var inPkg = !!has['__init__.py'];
        if (!inPkg && fromDir) {
          var segs = fromDir.split('/'), acc = '';
          for (var si = 0; si < segs.length; si++) {
            acc = acc ? acc + '/' + segs[si] : segs[si];
            if (has[acc + '/__init__.py']) { inPkg = true; break; }
          }
        }
        if (!inPkg) {
          var sibBase = (fromDir ? fromDir + '/' : '') + imp.mod.replace(/\./g, '/');
          var anySib = false, symSib = [];
          imp.names.forEach(function (n) {
            var rs = tryPath(sibBase + '/' + n);
            if (rs && rs !== from) { res.push({ path: rs, syms: null }); anySib = true; }
            else symSib.push(n);
          });
          if (!anySib || symSib.length) {
            var partsSib = imp.mod.split('.');
            for (var ks = partsSib.length; ks >= 1; ks--) {
              var rs2 = tryPath((fromDir ? fromDir + '/' : '') + partsSib.slice(0, ks).join('/'));
              if (rs2 && rs2 !== from) { res.push({ path: rs2, syms: !imp.star && ks === partsSib.length && symSib.length ? symSib : null }); break; }
              if (imp.names.length) break;
            }
          }
        }
      }
    }
    return res;
  }

  function javaInfo(text) {
    text = stripC(text);
    var pk = text.match(/^\s*package\s+([\w.]+)\s*;/m), imps = [], m, re = /^\s*import\s+(?:static\s+)?([\w.]+)(\.\*)?\s*;/gm;
    while ((m = re.exec(text))) imps.push({ name: m[1], star: !!m[2] });
    return { pkg: pk ? pk[1] : '', imports: imps, body: text };
  }

  // Rust 词法清理：支持嵌套块注释 /* /* */ */、行注释 //、普通字符串与原始字符串 r#"..."#、字符字面量（保留生命周期 'a 与换行）
  function stripRust(text) {
    var s = String(text || ''), n = s.length, out = [], i = 0;
    while (i < n) {
      var ch = s[i], nx = s[i + 1];
      if (ch === '/' && nx === '/') {
        out.push(' ', ' '); i += 2;
        while (i < n && s[i] !== '\n') { out.push(' '); i++; }
        continue;
      }
      if (ch === '/' && nx === '*') {
        var depth = 1; out.push(' ', ' '); i += 2;
        while (i < n && depth > 0) {
          if (s[i] === '/' && s[i + 1] === '*') { depth++; out.push(' ', ' '); i += 2; }
          else if (s[i] === '*' && s[i + 1] === '/') { depth--; out.push(' ', ' '); i += 2; }
          else { out.push(s[i] === '\n' ? '\n' : ' '); i++; }
        }
        continue;
      }
      // 原始字符串：r"..." / r#"..."# / br#"..."# / cr#"..."#
      var rawOff = -1;
      if (ch === 'r' && (i === 0 || !/[A-Za-z0-9_]/.test(s[i - 1]))) rawOff = i;
      else if ((ch === 'b' || ch === 'c') && nx === 'r' && (i === 0 || !/[A-Za-z0-9_]/.test(s[i - 1]))) rawOff = i + 1;
      if (rawOff >= 0) {
        var j = rawOff + 1, hashes = 0;
        while (j < n && s[j] === '#') { hashes++; j++; }
        if (j < n && s[j] === '"') {
          while (i <= j) { out.push(' '); i++; }
          while (i < n) {
            if (s[i] === '"') {
              var k = 0;
              while (k < hashes && s[i + 1 + k] === '#') k++;
              if (k === hashes) {
                for (var q = 0; q <= hashes; q++) { out.push(' '); i++; }
                break;
              }
            }
            out.push(s[i] === '\n' ? '\n' : ' '); i++;
          }
          continue;
        }
      }
      // 普通字符串："..."（含 b"..." / c"..." 前缀不影响引号匹配）
      if (ch === '"') {
        out.push(' '); i++;
        while (i < n) {
          if (s[i] === '\\' && i + 1 < n) { out.push(' ', s[i + 1] === '\n' ? '\n' : ' '); i += 2; continue; }
          var doneStr = s[i] === '"';
          out.push(s[i] === '\n' ? '\n' : ' '); i++;
          if (doneStr) break;
        }
        continue;
      }
      // 字符字面量：'x' / '\'' / '\n' / '\x7f' / '\u{...}'（区分生命周期 'a）
      if (ch === '\'') {
        if (nx === '\\') {
          var ce = i + 3;
          while (ce < n && s[ce] !== '\'' && s[ce] !== '\n' && ce - i < 16) ce++;
          if (ce < n && s[ce] === '\'') {
            while (i <= ce) { out.push(' '); i++; }
            continue;
          }
        } else if (i + 2 < n && nx !== '\'' && nx !== '\n' && s[i + 2] === '\'') {
          out.push(' ', ' ', ' '); i += 3; continue;
        }
      }
      out.push(ch); i++;
    }
    return out.join('');
  }
  function rustUses(text) {
    var clean = stripRust(text);
    var mods = [], modSet = Object.create(null), uses = [], bodyPaths = [], bodyChars = [];
    function expand(prefix, s, depth) {
      s = s.trim();
      if (!s) return;
      var b = s.indexOf('{');
      if (b < 0) {
        var ap = s.split(/\s+as\s+/), raw = ap[0].trim(), alias = ap[1] ? ap[1].trim() : '';
        if (raw === 'self') {
          var base = prefix.replace(/::\s*$/, '').trim();
          if (base) uses.push({ path: base, depth: depth, alias: alias });
          return;
        }
        uses.push({ path: (prefix + raw).trim(), depth: depth, alias: alias });
        return;
      }
      var head = s.slice(0, b), d = 0, cur = '', inner = s.slice(b + 1, s.lastIndexOf('}'));
      for (var i = 0; i < inner.length; i++) {
        var ch = inner[i];
        if (ch === '{') d++; if (ch === '}') d--;
        if (ch === ',' && d === 0) { if (cur.trim()) expand(prefix + head, cur, depth); cur = ''; } else cur += ch;
      }
      if (cur.trim()) expand(prefix + head, cur, depth);
    }
    // 单遍扫描跟踪花括号层级与内联 `mod foo { ... }` 嵌套深度，并略过 `#[cfg(test)] mod ... { ... }` 测试块，
    // 防止 `mod tests { use super::*; }` 把父文件误连成环；同时提取正文里的限定路径调用（如 `demo_router::tui::run()`）。
    var n = clean.length, i = 0, braceDepth = 0, modStack = [], pendingCfgTest = false;
    function isWord(c) { return c && /[A-Za-z0-9_]/.test(c); }
    function skipWs(pos) { while (pos < n && /\s/.test(clean[pos])) pos++; return pos; }
    function skipBalanced(pos, openCh, closeCh) {
      var d = 1; pos++;
      while (pos < n && d > 0) {
        if (clean[pos] === openCh) d++;
        else if (clean[pos] === closeCh) d--;
        pos++;
      }
      return pos;
    }
    while (i < n) {
      var ch = clean[i];
      if (ch === '#' && clean[i + 1] === '[') {
        var attrEnd = skipBalanced(i + 1, '[', ']');
        var attrTxt = clean.slice(i, attrEnd).replace(/\s+/g, '');
        if (/^#\[cfg\([^)]*\btest\b[^)]*\)\]$/.test(attrTxt)) pendingCfgTest = true;
        bodyChars.push(' '); i = attrEnd; continue;
      }
      if (ch === '{') {
        if (pendingCfgTest) { pendingCfgTest = false; bodyChars.push(' '); i = skipBalanced(i, '{', '}'); continue; }
        braceDepth++; bodyChars.push(ch); i++; continue;
      }
      if (ch === '}') {
        if (modStack.length && modStack[modStack.length - 1] === braceDepth) modStack.pop();
        if (braceDepth > 0) braceDepth--;
        bodyChars.push(ch); pendingCfgTest = false; i++; continue;
      }
      if (ch === ';') { pendingCfgTest = false; bodyChars.push(ch); i++; continue; }
      if (ch === ',' && pendingCfgTest && braceDepth > modStack.length) { pendingCfgTest = false; bodyChars.push(ch); i++; continue; }
      var prev = i > 0 ? clean[i - 1] : '';
      var prev2 = i > 1 ? clean[i - 2] : '';
      var afterDoubleColon = prev === ':' && prev2 === ':';
      // 检查 `mod <ident>;` 或内联 `mod <ident> {`
      if (ch === 'm' && clean.slice(i, i + 3) === 'mod' && !isWord(prev) && prev !== '.' && !afterDoubleColon && !isWord(clean[i + 3])) {
        var p1 = skipWs(i + 3), p2 = p1;
        while (p2 < n && isWord(clean[p2])) p2++;
        var mname = clean.slice(p1, p2), p3 = skipWs(p2);
        if (mname && /^[A-Za-z_]\w*$/.test(mname)) {
          if (clean[p3] === ';') {
            if (!pendingCfgTest && modStack.length === 0 && !modSet[mname]) { modSet[mname] = 1; mods.push(mname); }
            pendingCfgTest = false; bodyChars.push(' '); i = p3 + 1; continue;
          }
          if (clean[p3] === '{') {
            if (pendingCfgTest) {
              pendingCfgTest = false;
              bodyChars.push(' ');
              i = skipBalanced(p3, '{', '}');
              continue;
            }
            braceDepth++;
            modStack.push(braceDepth);
            pendingCfgTest = false;
            bodyChars.push('{');
            i = p3 + 1;
            continue;
          }
        }
      }
      // 检查 `use ...;`
      if (ch === 'u' && clean.slice(i, i + 3) === 'use' && !isWord(prev) && prev !== '.' && !afterDoubleColon && !isWord(clean[i + 3])) {
        var uSemi = clean.indexOf(';', i + 3);
        if (uSemi > i + 3) {
          if (!pendingCfgTest) expand('', clean.slice(i + 3, uSemi).replace(/\s+/g, ' '), modStack.length);
          pendingCfgTest = false; bodyChars.push(' '); i = uSemi + 1; continue;
        }
      }
      // 检查 `extern crate <name>;`
      if (ch === 'e' && clean.slice(i, i + 6) === 'extern' && !isWord(prev) && prev !== '.' && !afterDoubleColon && !isWord(clean[i + 6])) {
        var restExt = clean.slice(i);
        var em = restExt.match(/^extern\s+crate\s+([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?\s*;/);
        if (em) {
          if (!pendingCfgTest) uses.push({ path: em[1], depth: modStack.length, alias: em[2] || '' });
          pendingCfgTest = false; bodyChars.push(' '); i += em[0].length; continue;
        }
      }
      if (ch === 'p' && clean.slice(i, i + 3) === 'pub' && !isWord(prev) && !isWord(clean[i + 3])) {
        var pp = skipWs(i + 3);
        if (clean[pp] === '(') pp = skipBalanced(pp, '(', ')');
        bodyChars.push(' '); i = pp; continue;
      }
      // 检查正文里的限定路径（如 `demo_router::tui::run()`、`::custom_hal::init()`、`crate::cfg::load()`、`super::port::GpioError`）
      var isLeadPath = ch === ':' && clean[i + 1] === ':' && !isWord(prev) && prev !== '.' && prev !== ':' && prev !== '>' && prev !== ')' && prev !== ']';
      var isIdentPath = /[A-Za-z_]/.test(ch) && !isWord(prev) && prev !== '.' && !afterDoubleColon;
      if (!pendingCfgTest && (isLeadPath || isIdentPath)) {
        var pCur = isLeadPath ? skipWs(i + 2) : i;
        if (pCur < n && /[A-Za-z_]/.test(clean[pCur])) {
          var segsP = [], segEnd = pCur;
          for (;;) {
            var sStart = pCur;
            while (pCur < n && isWord(clean[pCur])) pCur++;
            if (pCur === sStart) break;
            segsP.push(clean.slice(sStart, pCur));
            segEnd = pCur;
            var wsAfter = skipWs(pCur);
            if (clean[wsAfter] === ':' && clean[wsAfter + 1] === ':') {
              var nextStart = skipWs(wsAfter + 2);
              if (nextStart < n && /[A-Za-z_]/.test(clean[nextStart])) {
                pCur = nextStart;
                continue;
              }
            }
            break;
          }
          if (segsP.length >= 2) {
            bodyPaths.push({ path: segsP.join('::'), depth: modStack.length, leading: isLeadPath });
            for (var bi = i; bi < segEnd; bi++) bodyChars.push(clean[bi]);
            i = segEnd;
            continue;
          }
          if (!isLeadPath && segEnd > i) {
            for (var bi2 = i; bi2 < segEnd; bi2++) bodyChars.push(clean[bi2]);
            i = segEnd;
            continue;
          }
        }
      }
      bodyChars.push(pendingCfgTest ? ' ' : ch); i++;
    }
    return { mods: mods, modSet: modSet, uses: uses, bodyPaths: bodyPaths, body: bodyChars.join(''), clean: clean };
  }
  function parseCargoToml(text) {
    var sec = '', pkgName = '', libName = '', libPath = '', binPaths = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      // 去掉引号外注释
      var s = '', inQ = '';
      for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (inQ) { if (ch === '\\' && inQ === '"') { s += ch + (line[i + 1] || ''); i++; continue; } if (ch === inQ) inQ = ''; s += ch; }
        else { if (ch === '"' || ch === '\'') { inQ = ch; s += ch; } else if (ch === '#') break; else s += ch; }
      }
      s = s.trim();
      if (!s) return;
      // 兼容单括号表头 [package]/[lib] 与双括号数组表头 [[bin]]/[[example]]/[[test]]，避免 [[bin]] 误留在 [package] 段内覆盖包名
      var sm = s.match(/^(\[\[?)([^\[\]]+)(\]\]?)$/);
      if (sm && sm[1].length === sm[3].length) {
        sec = (sm[1].length === 2 ? '[[' : '') + sm[2].trim();
        return;
      }
      var kv = s.match(/^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]+)"|'([^']+)')/);
      if (!kv) return;
      var k = kv[1], v = (kv[2] != null ? kv[2] : kv[3]).trim();
      if (sec === 'package' && k === 'name') pkgName = v;
      else if (sec === 'lib' && k === 'name') libName = v;
      else if (sec === 'lib' && k === 'path') libPath = v;
      else if (sec === '[[bin' && k === 'path' && v) binPaths.push(v);
    });
    var rawName = libName || pkgName;
    var ident = rawName ? rawName.replace(/-/g, '_') : '';
    return { name: /^[A-Za-z_]\w*$/.test(ident) ? ident : '', libPath: libPath, binPaths: binPaths };
  }
  function rustModDir(path, binRoots) { // 该文件的子模块所在目录
    var base = path.replace(/\.rs$/, ''), name = base.slice(base.lastIndexOf('/') + 1);
    return (name === 'mod' || name === 'lib' || name === 'main' || (binRoots && binRoots[path])) ? dirOf(path) : base;
  }
  function rustCrateRoot(path) { var i = path.lastIndexOf('src/'); return i >= 0 ? path.slice(0, i + 3) : dirOf(path); }
  function resolveRustMatch(dir, segs, has) {
    for (var k = segs.length; k >= 1; k--) {
      var b = (dir ? dir + '/' : '') + segs.slice(0, k).join('/');
      if (has[b + '.rs']) return { path: b + '.rs', matched: k };
      if (has[b + '/mod.rs']) return { path: b + '/mod.rs', matched: k };
    }
    return null;
  }
  function resolveRustPath(dir, segs, has) {
    var m = resolveRustMatch(dir, segs, has);
    return m ? m.path : null;
  }
  function buildRustCrates(paths, cargoFiles, has) {
    var byName = Object.create(null), bySrcDir = Object.create(null), binRoots = Object.create(null);
    function reg(name, info) {
      if (!name || (!info.libFile && !info.mainFile)) return;
      bySrcDir[info.srcDir] = info;
      var list = byName[name] = byName[name] || [];
      if (!list.some(function (x) { return x.srcDir === info.srcDir && x.libFile === info.libFile && x.mainFile === info.mainFile; })) list.push(info);
    }
    (cargoFiles || []).forEach(function (cf) {
      var cdir = dirOf(cf.path), parsed = parseCargoToml(cf.text);
      (parsed.binPaths || []).forEach(function (bp) {
        var resolved = join(cdir, bp);
        if (resolved && has[resolved]) binRoots[resolved] = 1;
      });
      var customLib = parsed.libPath ? join(cdir, parsed.libPath) : null;
      if (customLib && !has[customLib]) customLib = null;
      var srcDir = customLib ? dirOf(customLib) : (cdir ? cdir + '/src' : 'src');
      var libFile = customLib || (has[srcDir + '/lib.rs'] ? srcDir + '/lib.rs' : null);
      var mainFile = has[srcDir + '/main.rs'] ? srcDir + '/main.rs' : null;
      var fallback = cdir ? cdir.slice(cdir.lastIndexOf('/') + 1).replace(/-/g, '_') : '';
      var cname = parsed.name || (/^[A-Za-z_]\w*$/.test(fallback) ? fallback : '');
      if (cname && (libFile || mainFile)) reg(cname, { name: cname, srcDir: srcDir, libFile: libFile, mainFile: mainFile, crateDir: cdir });
    });
    // 无 Cargo.toml 时的目录名兜底：对 <dir>/src/lib.rs 或 <dir>/src/main.rs 用 <dir> 末级目录推导包名
    paths.forEach(function (p) {
      var m = p.match(/^(?:(.+)\/)?src\/(lib|main)\.rs$/);
      if (!m) return;
      var cdir = m[1] || '', srcDir = cdir ? cdir + '/src' : 'src';
      if (bySrcDir[srcDir]) return;
      var libFile = has[srcDir + '/lib.rs'] ? srcDir + '/lib.rs' : null;
      var mainFile = has[srcDir + '/main.rs'] ? srcDir + '/main.rs' : null;
      var raw = cdir ? cdir.slice(cdir.lastIndexOf('/') + 1).replace(/-/g, '_') : '';
      if (/^[A-Za-z_]\w*$/.test(raw)) reg(raw, { name: raw, srcDir: srcDir, libFile: libFile, mainFile: mainFile, crateDir: cdir });
    });
    return { byName: byName, binRoots: binRoots };
  }

  /* ---------- v1.8.1：同文件符号依赖与公开面分析（用于过滤伪“符号搬家”） ---------- */
  // JS/TS 词法清理：剥离注释、单/双引号字符串、正则字面量与模板字面量静态段（保留 `${...}` 内部表达式与换行）
  function stripJs(text) {
    var s = String(text || ''), n = s.length, out = [], i = 0, braceDepth = 0, tplStack = [], lastSig = '', lastWord = '';
    var REGEX_KW = /^(?:return|case|throw|in|of|typeof|void|delete|yield|await|else|do|new)$/;
    function canRegex() { return !lastSig || /[=(:,[!&|?{};\n+\-*~^%<>]/.test(lastSig) || (lastSig === 'w' && REGEX_KW.test(lastWord)); }
    while (i < n) {
      var ch = s[i], nx = s[i + 1];
      if (ch === '/' && nx === '/') {
        out.push(' ', ' '); i += 2;
        while (i < n && s[i] !== '\n') { out.push(' '); i++; }
        continue;
      }
      if (ch === '/' && nx === '*') {
        out.push(' ', ' '); i += 2;
        while (i < n && !(s[i] === '*' && s[i + 1] === '/')) { out.push(s[i] === '\n' ? '\n' : ' '); i++; }
        if (i + 1 < n) { out.push(' ', ' '); i += 2; }
        continue;
      }
      if (ch === '\'' || ch === '"') {
        var q = ch; out.push(' '); i++;
        while (i < n) {
          if (s[i] === '\\' && i + 1 < n) { out.push(' ', s[i + 1] === '\n' ? '\n' : ' '); i += 2; continue; }
          var doneQ = s[i] === q;
          out.push(doneQ ? '0' : (s[i] === '\n' ? '\n' : ' ')); i++;
          if (doneQ) break;
        }
        lastSig = 's'; lastWord = ''; continue;
      }
      if (ch === '`') {
        out.push(' '); i++;
        while (i < n) {
          if (s[i] === '\\' && i + 1 < n) { out.push(' ', s[i + 1] === '\n' ? '\n' : ' '); i += 2; continue; }
          if (s[i] === '$' && s[i + 1] === '{') {
            braceDepth++; tplStack.push(braceDepth);
            out.push(' ', '('); i += 2; lastSig = '('; lastWord = ''; break;
          }
          if (s[i] === '`') { out.push('0'); i++; lastSig = 's'; lastWord = ''; break; }
          out.push(s[i] === '\n' ? '\n' : ' '); i++;
        }
        continue;
      }
      if (ch === '}' && tplStack.length && tplStack[tplStack.length - 1] === braceDepth) {
        tplStack.pop(); braceDepth--; out.push(')'); i++;
        // 继续扫描模板字面量余下静态段
        while (i < n) {
          if (s[i] === '\\' && i + 1 < n) { out.push(' ', s[i + 1] === '\n' ? '\n' : ' '); i += 2; continue; }
          if (s[i] === '$' && s[i + 1] === '{') {
            braceDepth++; tplStack.push(braceDepth);
            out.push(' ', '('); i += 2; lastSig = '('; lastWord = ''; break;
          }
          if (s[i] === '`') { out.push('0'); i++; lastSig = 's'; lastWord = ''; break; }
          out.push(s[i] === '\n' ? '\n' : ' '); i++;
        }
        continue;
      }
      // 简单正则字面量：支持标点与前缀关键字（如 `return /a"b/`），避免正则内的引号扰乱后续扫描
      if (ch === '/' && nx !== '/' && nx !== '*' && canRegex()) {
        var rj = i + 1, inCls = false, okRe = false;
        while (rj < n && s[rj] !== '\n') {
          if (s[rj] === '\\' && rj + 1 < n) { rj += 2; continue; }
          if (s[rj] === '[') inCls = true;
          else if (s[rj] === ']') inCls = false;
          else if (s[rj] === '/' && !inCls) { okRe = true; rj++; break; }
          rj++;
        }
        if (okRe) {
          while (rj < n && /[a-z]/i.test(s[rj])) rj++;
          while (i < rj - 1) { out.push(' '); i++; }
          out.push('0'); i++;
          lastSig = 'r'; lastWord = ''; continue;
        }
      }
      if (/[A-Za-z_$]/.test(ch)) {
        var ws = i;
        while (i < n && /[\w$]/.test(s[i])) { out.push(s[i]); i++; }
        lastWord = lastSig === '.' ? '' : s.slice(ws, i);
        lastSig = 'w'; continue;
      }
      if (ch === '{') braceDepth++;
      else if (ch === '}' && braceDepth > 0) braceDepth--;
      if (!/[ \t\r]/.test(ch)) { lastSig = ch; lastWord = ''; }
      out.push(ch); i++;
    }
    return out.join('');
  }
  function skipBal(s, pos, openCh, closeCh) {
    var n = s.length, d = 1; pos++;
    while (pos < n && d > 0) {
      if (s[pos] === openCh) d++;
      else if (s[pos] === closeCh) d--;
      pos++;
    }
    return pos;
  }
  function analyzeJsFile(text) {
    var clean = stripJs(text), n = clean.length, i = 0;
    var defs = Object.create(null), pubNames = Object.create(null), aliasOf = Object.create(null), aliasPairs = [], hasStar = false;
    function isW(c) { return c && /[\w$]/.test(c); }
    function skipWs(p) { while (p < n && /\s/.test(clean[p])) p++; return p; }
    function readIdent(p) {
      var st = p;
      if (p < n && /[A-Za-z_$]/.test(clean[p])) { while (p < n && isW(clean[p])) p++; }
      return { name: clean.slice(st, p), end: p };
    }
    function addDef(name, body) {
      if (!name || !/^[A-Za-z_$][\w$]*$/.test(name)) return;
      defs[name] = (defs[name] ? defs[name] + '\n' : '') + body;
    }
    var STMT_KW = /^(?:export|import|function|class|const|let|var|async|type|interface|enum|namespace|declare|abstract|if|for|while|switch|try|return|throw)\b/;
    function skipTypeOnlyStmt(p) {
      var bd = 0, pd = 0, kd = 0, ad = 0, lastTok = '', lastArrow = false;
      while (p < n) {
        var c = clean[p];
        if (c === '{') { bd++; lastTok = '{'; lastArrow = false; p++; continue; }
        if (c === '}') {
          if (bd > 0) bd--;
          lastTok = '}'; lastArrow = false;
          if (bd === 0 && pd === 0 && kd === 0 && ad === 0) {
            var nxB = skipWs(p + 1);
            if (clean[nxB] !== '|' && clean[nxB] !== '&' && clean[nxB] !== '[') return p + 1;
          }
          p++; continue;
        }
        if (c === '(') { pd++; lastTok = '('; lastArrow = false; p++; continue; }
        if (c === ')') { if (pd > 0) pd--; lastTok = ')'; lastArrow = false; p++; continue; }
        if (c === '[') { kd++; lastTok = '['; lastArrow = false; p++; continue; }
        if (c === ']') { if (kd > 0) kd--; lastTok = ']'; lastArrow = false; p++; continue; }
        if (c === '<') { ad++; lastTok = '<'; lastArrow = false; p++; continue; }
        if (c === '>') {
          lastArrow = p > 0 && clean[p - 1] === '=';
          if (!lastArrow && ad > 0) ad--;
          lastTok = '>'; p++; continue;
        }
        if (bd === 0 && pd === 0 && kd === 0 && ad === 0) {
          if (c === ';') return p + 1;
          if (c === '\n') {
            var nx = skipWs(p + 1);
            var contPrev = /[=|&,(\[{<:]/.test(lastTok) || lastArrow;
            if (!contPrev && (nx >= n || STMT_KW.test(clean.slice(nx)))) return p;
          }
        }
        if (!/[ \t\r\n]/.test(c)) { lastTok = c; lastArrow = false; }
        p++;
      }
      return p;
    }
    function scanInitEnd(p) {
      var bd = 0, pd = 0, kd = 0, lastTok = '';
      while (p < n) {
        var c = clean[p];
        if (c === '{') { bd++; lastTok = '{'; p++; continue; }
        if (c === '}') { if (bd > 0) bd--; lastTok = '}'; p++; continue; }
        if (c === '(') { pd++; lastTok = '('; p++; continue; }
        if (c === ')') { if (pd > 0) pd--; lastTok = ')'; p++; continue; }
        if (c === '[') { kd++; lastTok = '['; p++; continue; }
        if (c === ']') { if (kd > 0) kd--; lastTok = ']'; p++; continue; }
        if (bd === 0 && pd === 0 && kd === 0) {
          if (c === ';' || c === ',') return { end: p, sep: c };
          if (c === '\n') {
            var nx = skipWs(p + 1);
            var contPrev = /[=+\-*/?:&|,.(\[{>]/.test(lastTok);
            if (!contPrev && (nx >= n || STMT_KW.test(clean.slice(nx)))) return { end: p, sep: '\n' };
          }
        }
        if (!/[ \t\r\n]/.test(c)) lastTok = c;
        p++;
      }
      return { end: p, sep: '' };
    }
    var braceDepth = 0, parenDepth = 0, brackDepth = 0;
    while (i < n) {
      var ch = clean[i];
      if (ch === '{') { braceDepth++; i++; continue; }
      if (ch === '}') { if (braceDepth > 0) braceDepth--; i++; continue; }
      if (ch === '(') { parenDepth++; i++; continue; }
      if (ch === ')') { if (parenDepth > 0) parenDepth--; i++; continue; }
      if (ch === '[') { brackDepth++; i++; continue; }
      if (ch === ']') { if (brackDepth > 0) brackDepth--; i++; continue; }
      if (braceDepth > 0 || parenDepth > 0 || brackDepth > 0 || !/[A-Za-z_$]/.test(ch)) { i++; continue; }
      var prev = i > 0 ? clean[i - 1] : '';
      if (isW(prev) || prev === '.') { i++; continue; }
      var w = readIdent(i), kw = w.name, p = skipWs(w.end), isExp = false, isDef = false, isDecl = false;
      if (kw === 'export') {
        isExp = true;
        if (clean[p] === '*') { hasStar = true; i = skipTypeOnlyStmt(p); continue; }
        if (clean[p] === '{') {
          var ce = skipBal(clean, p, '{', '}');
          var afterCe = skipWs(ce), isFromReexp = /^from\b/.test(clean.slice(afterCe));
          clean.slice(p + 1, ce - 1).split(',').forEach(function (raw) {
            var x = raw.trim(); if (!x || /^type\s+/.test(x)) return;
            var a = x.split(/\s+as\s+/), orig = (a[0] || '').trim(), nm = (a[1] || a[0] || '').trim();
            if (/^[A-Za-z_$][\w$]*$/.test(nm)) {
              pubNames[nm] = 1;
              if (!isFromReexp && orig && orig !== nm && /^[A-Za-z_$][\w$]*$/.test(orig)) aliasPairs.push([orig, nm]);
            }
          });
          i = isFromReexp ? skipTypeOnlyStmt(afterCe) : ce; continue;
        }
        w = readIdent(p); kw = w.name; p = skipWs(w.end);
        if (kw === 'default') {
          isDef = true; pubNames['default'] = 1;
          w = readIdent(p); kw = w.name; p = skipWs(w.end);
        }
      }
      if (kw === 'declare') { isDecl = true; w = readIdent(p); kw = w.name; p = skipWs(w.end); }
      if (kw === 'abstract' || kw === 'async') { w = readIdent(p); kw = w.name; p = skipWs(w.end); }
      if (kw === 'type' || kw === 'interface') {
        if (isExp && clean[p] === '{') {
          var tce = skipBal(clean, p, '{', '}');
          var tAfter = skipWs(tce);
          i = /^from\b/.test(clean.slice(tAfter)) ? skipTypeOnlyStmt(tAfter) : tce;
          continue;
        }
        i = skipTypeOnlyStmt(p); continue;
      }
      if (kw === 'function') {
        if (clean[p] === '*') p = skipWs(p + 1);
        var fn = readIdent(p);
        var bodyStart = fn.end;
        // 找到函数体 `{`（跳过参数与返回类型注释里的括号）或分号 `;`（重载签名）
        var fp = bodyStart, pd2 = 0, kd2 = 0, ad2 = 0;
        while (fp < n) {
          var fc = clean[fp];
          if (fc === '(') pd2++; else if (fc === ')') { if (pd2 > 0) pd2--; }
          else if (fc === '[') kd2++; else if (fc === ']') { if (kd2 > 0) kd2--; }
          else if (fc === '<') ad2++; else if (fc === '>' && clean[fp - 1] !== '=') { if (ad2 > 0) ad2--; }
          else if (pd2 === 0 && kd2 === 0 && ad2 === 0 && (fc === '{' || fc === ';')) break;
          fp++;
        }
        var fnEnd = fp < n && clean[fp] === '{' ? skipBal(clean, fp, '{', '}') : Math.min(fp + 1, n);
        // 处理 TS 内联对象返回类型，如 `function f(): { ok: boolean } | null { body }`
        while (fp < n && clean[fp] === '{') {
          var afterB = skipWs(fnEnd);
          if (clean[afterB] === '{') { fp = afterB; fnEnd = skipBal(clean, fp, '{', '}'); continue; }
          if (clean[afterB] === '|' || clean[afterB] === '&' || clean[afterB] === '[') {
            var rp = afterB, rpd = 0, rkd = 0, rad = 0;
            while (rp < n) {
              var rc = clean[rp];
              if (rc === '(') rpd++; else if (rc === ')') { if (rpd > 0) rpd--; }
              else if (rc === '[') rkd++; else if (rc === ']') { if (rkd > 0) rkd--; }
              else if (rc === '<') rad++; else if (rc === '>' && clean[rp - 1] !== '=') { if (rad > 0) rad--; }
              else if (rpd === 0 && rkd === 0 && rad === 0 && (rc === '{' || rc === ';')) break;
              rp++;
            }
            if (rp < n && clean[rp] === '{') { fp = rp; fnEnd = skipBal(clean, fp, '{', '}'); continue; }
          }
          break;
        }
        if (!isDecl && fn.name && fp < n && clean[fp] === '{') {
          addDef(fn.name, clean.slice(bodyStart, fnEnd));
          if (isExp) pubNames[fn.name] = 1;
        } else if (isExp && fn.name && !isDecl) pubNames[fn.name] = 1;
        i = fnEnd; continue;
      }
      if (kw === 'class' || kw === 'enum' || kw === 'namespace') {
        var cn = readIdent(p), cStart = cn.end, cp = cStart, cpd = 0, ckd = 0, cad = 0;
        while (cp < n) {
          var cc = clean[cp];
          if (cc === '(') cpd++; else if (cc === ')') { if (cpd > 0) cpd--; }
          else if (cc === '[') ckd++; else if (cc === ']') { if (ckd > 0) ckd--; }
          else if (cc === '<') cad++; else if (cc === '>' && clean[cp - 1] !== '=') { if (cad > 0) cad--; }
          else if (cpd === 0 && ckd === 0 && cad === 0 && (cc === '{' || cc === ';')) break;
          cp++;
        }
        var cEnd = cp < n && clean[cp] === '{' ? skipBal(clean, cp, '{', '}') : Math.min(cp + 1, n);
        if (!isDecl && cn.name && cp < n && clean[cp] === '{') {
          addDef(cn.name, clean.slice(cStart, cEnd));
          if (isExp) pubNames[cn.name] = 1;
        }
        i = cEnd; continue;
      }
      if (kw === 'const' || kw === 'let' || kw === 'var') {
        var vp = p;
        for (;;) {
          vp = skipWs(vp);
          if (vp >= n) break;
          var varNames = [];
          if (clean[vp] === '{' || clean[vp] === '[') {
            var closeC = clean[vp] === '{' ? '}' : ']';
            var deEnd = skipBal(clean, vp, clean[vp], closeC);
            var innerD = clean.slice(vp + 1, deEnd - 1);
            innerD.split(',').forEach(function (part) {
              var a = part.split('=')[0].split(':'), nm = (a[a.length - 1] || '').replace(/^\.\.\./, '').trim();
              if (/^[A-Za-z_$][\w$]*$/.test(nm)) varNames.push(nm);
            });
            vp = skipWs(deEnd);
          } else {
            var vn = readIdent(vp);
            if (!vn.name) break;
            varNames.push(vn.name);
            vp = skipWs(vn.end);
          }
          // 跳过可选类型标注 `: Type`（兼容函数类型 `=>` 与泛型 `<K, V>`），直到 `=`、`,`、`;`
          var td = 0, tp2 = 0, tk2 = 0, tad = 0;
          if (clean[vp] === ':' || clean[vp] === '!') {
            vp++;
            while (vp < n) {
              var tc = clean[vp];
              if (tc === '{') td++; else if (tc === '}') { if (td > 0) td--; }
              else if (tc === '(') tp2++; else if (tc === ')') { if (tp2 > 0) tp2--; }
              else if (tc === '[') tk2++; else if (tc === ']') { if (tk2 > 0) tk2--; }
              else if (tc === '<') tad++; else if (tc === '>' && clean[vp - 1] !== '=') { if (tad > 0) tad--; }
              else if (td === 0 && tp2 === 0 && tk2 === 0 && tad === 0 && ((tc === '=' && clean[vp + 1] !== '>') || tc === ';' || tc === ',')) break;
              vp++;
            }
          }
          if (clean[vp] === '=' && clean[vp + 1] !== '>') {
            var initStart = vp + 1;
            var resEnd = scanInitEnd(initStart);
            var initBody = clean.slice(initStart, resEnd.end);
            if (!isDecl) varNames.forEach(function (nm) { addDef(nm, initBody); if (isExp) pubNames[nm] = 1; });
            vp = resEnd.end;
            if (resEnd.sep === ',') { vp++; continue; }
            if (resEnd.sep === ';') vp++;
            break;
          } else {
            if (!isDecl) varNames.forEach(function (nm) { addDef(nm, ''); if (isExp) pubNames[nm] = 1; });
            if (clean[vp] === ',') { vp++; continue; }
            if (clean[vp] === ';') vp++;
            break;
          }
        }
        i = Math.max(vp, w.end); continue;
      }
      if (isDef) { i = Math.max(p, w.end); continue; }
      i = w.end;
    }
    aliasPairs.forEach(function (pr) {
      if (pr[0] in defs && !(pr[1] in defs)) { defs[pr[1]] = defs[pr[0]]; aliasOf[pr[1]] = pr[0]; }
    });
    return { defs: defs, pubNames: pubNames, hasStar: hasStar, aliasOf: aliasOf };
  }
  function analyzeRustFile(clean) {
    var n = clean.length, i = 0, braceDepth = 0, pendingCfgTest = false, isPub = false, isMacroExp = false, pubUseIdx = 0;
    var defs = Object.create(null), implBodies = Object.create(null), pubNames = Object.create(null);
    function isW(c) { return c && /[A-Za-z0-9_]/.test(c); }
    function skipWs(p) { while (p < n && /\s/.test(clean[p])) p++; return p; }
    function readIdent(p) {
      var st = p;
      if (p < n && /[A-Za-z_]/.test(clean[p])) { while (p < n && isW(clean[p])) p++; }
      return { name: clean.slice(st, p), end: p };
    }
    function addDef(name, body) {
      if (!name || !/^[A-Za-z_]\w*$/.test(name)) return;
      defs[name] = (defs[name] ? defs[name] + '\n' : '') + body;
    }
    function skipItemEnd(p) {
      var ad = 0, pd = 0, kd = 0;
      while (p < n) {
        var c = clean[p];
        if (c === '<') ad++; else if (c === '>' && clean[p - 1] !== '=') { if (ad > 0) ad--; }
        else if (c === '(') pd++; else if (c === ')') { if (pd > 0) pd--; }
        else if (c === '[') kd++; else if (c === ']') { if (kd > 0) kd--; }
        else if (pd === 0 && kd === 0 && c === '{') return { end: skipBal(clean, p, '{', '}'), brace: p };
        else if (ad === 0 && pd === 0 && kd === 0 && c === ';') return { end: p + 1, brace: -1 };
        p++;
      }
      return { end: p, brace: -1 };
    }
    function extractImplTarget(hdr) {
      // 去掉 `impl<...>` 的泛型头与 `where ...` 尾部
      var s = hdr.trim(), p = 0;
      if (s[0] === '<') p = skipBal(s, 0, '<', '>');
      s = s.slice(p);
      var wm = s.search(/\bwhere\b/);
      if (wm >= 0) s = s.slice(0, wm);
      // 在尖括号深度 0 处找 ` for `
      var ad = 0, pd = 0, forIdx = -1;
      for (var k = 0; k < s.length; k++) {
        if (s[k] === '<') ad++; else if (s[k] === '>') { if (ad > 0) ad--; }
        else if (s[k] === '(') pd++; else if (s[k] === ')') { if (pd > 0) pd--; }
        else if (ad === 0 && pd === 0 && s.slice(k, k + 3) === 'for' && (k === 0 || !isW(s[k - 1])) && !isW(s[k + 3])) { forIdx = k; break; }
      }
      var target = (forIdx >= 0 ? s.slice(forIdx + 3) : s).trim();
      // 取目标类型的末级标识符（去掉引用 `&'a mut` 与泛型 `<...>`）
      var lt = target.indexOf('<');
      if (lt >= 0) target = target.slice(0, lt);
      var m = target.match(/([A-Za-z_]\w*)\s*$/);
      return m ? m[1] : '';
    }
    while (i < n) {
      var ch = clean[i];
      if (ch === '#' && clean[i + 1] === '[') {
        var ae = skipBal(clean, i + 1, '[', ']');
        var at = clean.slice(i, ae).replace(/\s+/g, '');
        if (/^#\[cfg\([^)]*\btest\b[^)]*\)\]$/.test(at)) pendingCfgTest = true;
        if (/^#\[macro_export\]$/.test(at)) isMacroExp = true;
        i = ae; continue;
      }
      if (ch === '{') { braceDepth++; pendingCfgTest = false; isPub = false; isMacroExp = false; i++; continue; }
      if (ch === '}') { if (braceDepth > 0) braceDepth--; pendingCfgTest = false; isPub = false; isMacroExp = false; i++; continue; }
      if (ch === ';') { pendingCfgTest = false; isPub = false; isMacroExp = false; i++; continue; }
      if (braceDepth > 0 || !/[A-Za-z_]/.test(ch)) { i++; continue; }
      var prev = i > 0 ? clean[i - 1] : '';
      if (isW(prev) || prev === '.' || prev === ':') { i++; continue; }
      var w = readIdent(i), kw = w.name, p = skipWs(w.end);
      if (kw === 'pub') {
        isPub = true;
        if (clean[p] === '(') p = skipBal(clean, p, '(', ')');
        i = p; continue;
      }
      if (kw === 'async' || kw === 'unsafe' || kw === 'default') { i = p; continue; }
      if (kw === 'extern') {
        if (clean.slice(p, p + 5) === 'crate' && !isW(clean[p + 5])) {
          var es = clean.indexOf(';', p); i = es >= 0 ? es + 1 : p + 5;
          pendingCfgTest = false; isPub = false; continue;
        }
        i = p; continue;
      }
      if (kw === 'mod') {
        var mn = readIdent(p), mp = skipWs(mn.end);
        if (clean[mp] === ';') {
          if (isPub && !pendingCfgTest && mn.name) pubNames['mod:' + mn.name] = 1;
          i = mp + 1;
        } else if (clean[mp] === '{') {
          i = skipBal(clean, mp, '{', '}');
          if (isPub && !pendingCfgTest && mn.name) pubNames['mod:' + mn.name] = 1;
        } else i = mn.end;
        pendingCfgTest = false; isPub = false; isMacroExp = false; continue;
      }
      if (kw === 'use') {
        var us = clean.indexOf(';', p);
        if (isPub && !pendingCfgTest) pubNames['use:' + (pubUseIdx++)] = 1;
        i = us >= 0 ? us + 1 : p;
        pendingCfgTest = false; isPub = false; isMacroExp = false; continue;
      }
      if (kw === 'fn' || kw === 'struct' || kw === 'enum' || kw === 'union' || kw === 'trait' || kw === 'type' || kw === 'static' || kw === 'const') {
        // `const fn` / `const unsafe fn` 是修饰符，继续读后面的 `fn`
        if (kw === 'const') {
          var nw = readIdent(p);
          if (nw.name === 'fn' || nw.name === 'unsafe') { i = p; continue; }
        }
        var nm = readIdent(p), st = skipItemEnd(nm.end);
        if (!pendingCfgTest && nm.name) {
          addDef(nm.name, clean.slice(nm.end, st.end));
          if (isPub) pubNames[nm.name] = 1;
        }
        i = st.end; pendingCfgTest = false; isPub = false; isMacroExp = false; continue;
      }
      if (kw === 'macro_rules' && clean[p] === '!') {
        var mnm = readIdent(skipWs(p + 1)), mp2 = skipWs(mnm.end);
        var oc = clean[mp2], cc = oc === '{' ? '}' : oc === '(' ? ')' : oc === '[' ? ']' : '';
        var mend = cc ? skipBal(clean, mp2, oc, cc) : mp2;
        if (!pendingCfgTest && mnm.name) {
          addDef(mnm.name, clean.slice(mnm.end, mend));
          if (isMacroExp || isPub) pubNames[mnm.name] = 1;
        }
        i = mend; pendingCfgTest = false; isPub = false; isMacroExp = false; continue;
      }
      if (kw === 'impl') {
        var stI = skipItemEnd(p);
        if (!pendingCfgTest && stI.brace >= 0) {
          var targetT = extractImplTarget(clean.slice(p, stI.brace));
          if (targetT) implBodies[targetT] = (implBodies[targetT] ? implBodies[targetT] + '\n' : '') + clean.slice(p, stI.end);
        }
        i = stI.end; pendingCfgTest = false; isPub = false; isMacroExp = false; continue;
      }
      pendingCfgTest = false; isPub = false; isMacroExp = false;
      i = w.end;
    }
    Object.keys(implBodies).forEach(function (t) {
      if (t in defs) defs[t] += '\n' + implBodies[t];
    });
    return { defs: defs, pubNames: pubNames, hasStar: false };
  }
  function analyzePyFile(text) {
    var clean = stripPy(text), lines = clean.split(/\r?\n/);
    var defs = Object.create(null), pubNames = Object.create(null);
    function addDef(name, body) {
      if (!name || !/^[A-Za-z_]\w*$/.test(name)) return;
      defs[name] = (defs[name] ? defs[name] + '\n' : '') + body;
      if (name[0] !== '_') pubNames[name] = 1;
    }
    var i = 0, L = lines.length;
    while (i < L) {
      var line = lines[i];
      if (!line.trim() || /^[ \t]/.test(line) || line[0] === '@') { i++; continue; }
      var dm = line.match(/^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)\b(.*)$/);
      if (dm) {
        var body = [dm[2] || ''], j = i + 1;
        while (j < L) {
          var lj = lines[j];
          if (lj.trim() && !/^[ \t]/.test(lj)) break;
          body.push(lj); j++;
        }
        addDef(dm[1], body.join('\n'));
        i = j; continue;
      }
      var am = line.match(/^([A-Za-z_]\w*)\s*(?::[^=\n]+)?=(?!=)(.*)$/);
      if (am) {
        var rhs = [am[2] || ''], d = 0, j2 = i;
        var countD = function (s) { for (var k = 0; k < s.length; k++) { if ('([{'.indexOf(s[k]) >= 0) d++; else if (')]}'.indexOf(s[k]) >= 0 && d > 0) d--; } };
        countD(am[2] || '');
        while ((d > 0 || /\\\s*$/.test(lines[j2])) && j2 + 1 < L) { j2++; rhs.push(lines[j2]); countD(lines[j2]); }
        addDef(am[1], rhs.join('\n'));
        i = j2 + 1; continue;
      }
      i++;
    }
    return { defs: defs, pubNames: pubNames, hasStar: false };
  }
  function jsLocalBinds(path, text, has, opts) {
    var incType = !!(opts && opts.includeTypeImports);
    text = stripC(text);
    var binds = Object.create(null), m, re;
    re = /\bimport\s+(type\s+)?([\w$*\s{},]+?)\s+from\s+['"]([^'"\n]+)['"]/g;
    while ((m = re.exec(text))) {
      if (!incType && m[1]) continue;
      var t = resolveJs(path, m[3], has);
      if (!t || t === path) continue;
      var cl = m[2], nsM = cl.match(/\*\s+as\s+([\w$]+)/);
      if (nsM) binds[nsM[1]] = { path: t, ns: true };
      var br = cl.match(/\{([^}]*)\}/);
      var head = cl.replace(/\{[^}]*\}/, '').replace(/\*\s+as\s+[\w$]+/, '').replace(/,/g, ' ').trim();
      if (head && /^[\w$]+$/.test(head)) binds[head] = { path: t, ns: false };
      if (br) br[1].split(',').forEach(function (raw) {
        var x = raw.trim();
        if (!x || (!incType && /^type\s+/.test(x))) return;
        var a = x.replace(/^type\s+/, '').split(/\s+as\s+/), loc = (a[1] || a[0] || '').trim();
        if (/^[\w$]+$/.test(loc)) binds[loc] = { path: t, ns: false };
      });
    }
    return binds;
  }
  function pyLocalBinds(path, text, has, pyIdx, opts) {
    var binds = Object.create(null);
    pyImports(text, opts).forEach(function (imp) {
      var aliases = imp.aliases || [];
      if (imp.level === 0 && !imp.names.length && !imp.star) {
        var loc0 = aliases.length ? aliases[0].loc : (imp.mod.split('.')[0] || '');
        if (!/^\w+$/.test(loc0)) return;
        var h0 = resolvePyDetailed(path, imp, has, pyIdx);
        if (h0.length === 1 && h0[0].path !== path) binds[loc0] = { path: h0[0].path, ns: true };
        return;
      }
      aliases.forEach(function (al) {
        if (!/^\w+$/.test(al.orig) || !/^\w+$/.test(al.loc)) return;
        var h1 = resolvePyDetailed(path, { level: imp.level, mod: imp.mod, names: [al.orig], star: false }, has, pyIdx);
        if (h1.length === 1 && h1[0].path !== path) binds[al.loc] = { path: h1[0].path, ns: !h1[0].syms };
      });
    });
    return binds;
  }
  function scanBodyRefs(lang, body, selfName, defSet, localBinds, aliasOrig) {
    var same = Object.create(null), ext = Object.create(null);
    var s = String(body || ''), n = s.length, re = lang === 'js' ? /[A-Za-z_$][\w$]*/g : /[A-Za-z_]\w*/g, m;
    while ((m = re.exec(s))) {
      var name = m[0], st = m.index, en = st + name.length;
      if (name === selfName || (aliasOrig && name === aliasOrig)) continue;
      if (!(name in defSet) && !(localBinds && name in localBinds)) continue;
      var immPrev = st > 0 ? s[st - 1] : '';
      if (immPrev === '.') continue;
      var pi = st - 1; while (pi >= 0 && /\s/.test(s[pi])) pi--;
      var prevCh = pi >= 0 ? s[pi] : '';
      var ni = en; while (ni < n && /\s/.test(s[ni])) ni++;
      var nextCh = ni < n ? s[ni] : '', next2 = ni + 1 < n ? s[ni + 1] : '';
      if (lang === 'rs') {
        if (prevCh === ':' && pi > 0 && s[pi - 1] === ':') {
          // 仅保留 `self::ident`，其余 `other::ident` 属于外部路径成员而非同文件顶层符号
          var beforeCol = s.slice(Math.max(0, pi - 12), pi - 1);
          if (!/\bself\s*$/.test(beforeCol)) continue;
        }
        // Rust 中 `ident:`（单冒号，非 `::`）恒为字段名、参数名或标签，而非对顶层符号的引用
        if (nextCh === ':' && next2 !== ':') continue;
      } else if (lang === 'js') {
        if (nextCh === ':' && next2 !== ':' && (!prevCh || /[{,(;]/.test(prevCh))) continue;
        if (nextCh === '?' && next2 === ':' && (!prevCh || /[{,(;]/.test(prevCh))) continue;
      } else if (lang === 'py') {
        if (nextCh === '=' && next2 !== '=' && (prevCh === '(' || prevCh === ',')) continue;
      }
      if (name in defSet) same[name] = 1;
      else if (localBinds && localBinds[name]) {
        var b = localBinds[name];
        if (b.ns) {
          var isNsUse = lang === 'rs' ? (nextCh === ':' && next2 === ':') : (nextCh === '.');
          if (!isNsUse) continue;
        }
        ext[b.path] = 1;
      }
    }
    return { same: Object.keys(same).sort(), ext: Object.keys(ext).sort() };
  }

  // files: [{path, text}] → { graph, stats }
  function buildCodeGraph(files, opts) {
    opts = opts || {};
    var maxNodes = opts.maxNodes || 80, has = Object.create(null), edges = Object.create(null), langs = Object.create(null);
    var rawFiles = (files || []).filter(function (f) { return f && f.path; }).map(function (f) {
      return { path: String(f.path).replace(/\\/g, '/').replace(/^\.?\//, ''), text: f.text };
    });
    var cargoFiles = rawFiles.filter(function (f) { return isManifest(f.path); });
    files = rawFiles.filter(function (f) { return !!langOf(f.path); });
    var excludedTests = 0;
    if (opts.excludeTests) {
      var prod = files.filter(function (f) { return !isTestFile(f.path); });
      if (prod.length) { excludedTests = files.length - prod.length; files = prod; }
    }
    files.forEach(function (f) { has[f.path] = true; });
    var paths = Object.keys(has), pyIdx = buildPyIndex(paths, has);
    var rustCrateInfo = buildRustCrates(paths, cargoFiles, has);
    var rustCrates = rustCrateInfo.byName, rustBinRoots = rustCrateInfo.binRoots;
    // Rust 预扫描：收集每个文件的 mod 声明与反查表 declaredBy[child] = [parent...]，用于精确判定 lib.rs / main.rs 并存时的父模块归属
    var rustMeta = Object.create(null), rustDeclaredBy = Object.create(null), rustLocalBinds = Object.create(null);
    files.forEach(function (f) {
      if (langOf(f.path) !== 'rs') return;
      try {
        var ru = rustUses(f.text);
        rustMeta[f.path] = ru;
        var md = rustModDir(f.path, rustBinRoots);
        ru.mods.forEach(function (mname) {
          var child = resolveRustPath(md, [mname], has);
          if (child && child !== f.path) {
            var arr = rustDeclaredBy[child] = rustDeclaredBy[child] || [];
            if (arr.indexOf(f.path) < 0) arr.push(f.path);
          }
        });
      } catch (e) { /* 单个文件解析失败不影响整体 */ }
    });
    function rustParentsOf(p) {
      var decl = rustDeclaredBy[p];
      if (decl && decl.length) return decl;
      var d = dirOf(p), name = p.slice(p.lastIndexOf('/') + 1);
      if (name === 'lib.rs' || name === 'main.rs' || rustBinRoots[p]) return [];
      var pd = name === 'mod.rs' ? dirOf(d) : d;
      if (has[pd + '/mod.rs']) return [pd + '/mod.rs'];
      if (pd && has[pd + '.rs']) return [pd + '.rs'];
      if (has[(pd ? pd + '/' : '') + 'lib.rs']) return [(pd ? pd + '/' : '') + 'lib.rs'];
      if (has[(pd ? pd + '/' : '') + 'main.rs']) return [(pd ? pd + '/' : '') + 'main.rs'];
      return [];
    }
    function rustCrateEntryOf(p) {
      // 沿声明链回溯该文件实际归属的 crate 根文件（区分 src/lib.rs、src/main.rs 与 [[bin]] 入口）
      var seen = Object.create(null), cur = [p];
      while (cur.length) {
        var x = cur.shift();
        if (seen[x]) continue;
        seen[x] = 1;
        if (/(^|\/)(lib|main)\.rs$/.test(x) || rustBinRoots[x]) return x;
        var ps = rustDeclaredBy[x];
        if (ps && ps.length) ps.forEach(function (pp) { if (!seen[pp]) cur.push(pp); });
      }
      var cr = rustCrateRoot(p);
      if (has[(cr ? cr + '/' : '') + 'lib.rs']) return (cr ? cr + '/' : '') + 'lib.rs';
      if (has[(cr ? cr + '/' : '') + 'main.rs']) return (cr ? cr + '/' : '') + 'main.rs';
      return null;
    }
    function pickRustCrate(from, cands) {
      if (!cands || !cands.length) return null;
      if (cands.length === 1) return cands[0];
      var best = pickNearest(from, cands.map(function (c) { return c.libFile || c.mainFile; }));
      for (var i = 0; i < cands.length; i++) if ((cands[i].libFile || cands[i].mainFile) === best) return cands[i];
      return cands[0];
    }
    // Java：全限定名 → 文件
    var javaFqn = Object.create(null), javaPkg = Object.create(null), javaMeta = Object.create(null);
    files.forEach(function (f) {
      if (langOf(f.path) !== 'java') return;
      var info = javaInfo(f.text), cls = f.path.slice(f.path.lastIndexOf('/') + 1).replace(/\.java$/, '');
      javaMeta[f.path] = info;
      javaFqn[(info.pkg ? info.pkg + '.' : '') + cls] = f.path;
      (javaPkg[info.pkg] = javaPkg[info.pkg] || []).push({ cls: cls, path: f.path });
    });
    function add(a, b) { if (!b || a === b || !has[b]) return; (edges[a] = edges[a] || Object.create(null))[b] = 1; }
    // Barrel 用量：viaRaw[消费者][枢纽] = { 子模块: 1 } 或 false（整包都要 / 说不清）
    // 边级具名导入：impRaw[消费者][目标] = { 符号名: 1 } 或 false（存在通配符 / 整包 / 默认导入 / 隐式调用，保守不猜）
    var textOf = Object.create(null), barrelCache = Object.create(null), ownCache = Object.create(null), viaRaw = Object.create(null), impRaw = Object.create(null);
    files.forEach(function (f) { textOf[f.path] = f.text; });
    function barrelOf(p) { if (!(p in barrelCache)) { try { barrelCache[p] = jsBarrelMap(p, textOf[p] || '', has, opts); } catch (e) { barrelCache[p] = null; } } return barrelCache[p]; }
    function ownOf(p) { if (!(p in ownCache)) ownCache[p] = jsOwnExports(textOf[p] || ''); return ownCache[p]; }
    function noteImport(a, b, names) {
      if (!b || a === b || !has[b]) return;
      var slot = impRaw[a] = impRaw[a] || Object.create(null);
      if (slot[b] === false) return;
      if (!Array.isArray(names) || !names.length) { slot[b] = false; return; }
      for (var ni = 0; ni < names.length; ni++) {
        var nm = names[ni];
        if (!nm || nm === 'default' || nm === '*' || nm === 'self') { slot[b] = false; return; }
      }
      var map = slot[b] || (slot[b] = Object.create(null));
      for (var nj = 0; nj < names.length; nj++) map[names[nj]] = 1;
    }
    function noteVia(a, hub, names) {
      var bm = barrelOf(hub); if (!bm) return;
      var slot = viaRaw[a] = viaRaw[a] || Object.create(null);
      if (slot[hub] === false) return;
      var got = Object.create(null), ok = !!names && names.length > 0;
      (names || []).forEach(function (nm) {
        if (!ok) return;
        if (nm in bm.map) { if (bm.map[nm]) got[bm.map[nm]] = 1; else ok = false; return; }
        var hits = bm.stars.filter(function (sf) { return ownOf(sf).names[nm]; });
        if (hits.length) hits.forEach(function (sf) { got[sf] = 1; });
        else ok = false; // 名字来自枢纽自身代码或说不清的 export *：保守处理
      });
      if (!ok) { slot[hub] = false; return; }
      slot[hub] = slot[hub] || Object.create(null);
      Object.keys(got).forEach(function (k) { slot[hub][k] = 1; });
    }
    function resolveRustPathObj(fromPath, ru, uObj, isBody, onHit) {
      var u = typeof uObj === 'string' ? uObj : uObj.path;
      var inDepth = typeof uObj === 'string' ? 0 : (uObj.depth || 0);
      var isLeading = typeof uObj === 'string' ? /^::/.test(u.trim()) : !!uObj.leading;
      var alias = typeof uObj === 'string' ? '' : (uObj.alias || '');
      var isWild = /(?:^|::)\s*\*$/.test(u);
      var segs = u.split('::').map(function (s) { return s.trim(); }).filter(function (s) { return s && s !== '*'; });
      if (!segs.length) return;
      var md = rustModDir(fromPath, rustBinRoots), cr = rustCrateRoot(fromPath);
      var head = segs[0], origLast = segs[segs.length - 1];
      var emit = function (target, sym, isModImport) {
        if (!target || target === fromPath || !has[target]) return;
        onHit(target, sym, isWild, alias || origLast, isModImport);
      };
      if (!isLeading && head === 'crate') {
        segs.shift();
        var mc = segs.length ? resolveRustMatch(cr, segs, has) : null;
        if (mc) emit(mc.path, mc.matched < segs.length ? segs[mc.matched] : null, mc.matched >= segs.length);
        else if (segs.length) emit(rustCrateEntryOf(fromPath), segs[0], false);
      } else if (!isLeading && head === 'self') {
        segs.shift();
        if (segs.length && inDepth === 0 && (!isBody || ru.modSet[segs[0]])) {
          var ms = resolveRustMatch(md, segs, has);
          if (ms) emit(ms.path, ms.matched < segs.length ? segs[ms.matched] : null, ms.matched >= segs.length);
        }
      } else if (!isLeading && head === 'super') {
        var ups = 0;
        while (segs[0] === 'super') { ups++; segs.shift(); }
        var fileUps = ups - inDepth;
        if (fileUps <= 0) {
          // 内联 `mod inner { use super::... }` 指向当前文件自身或本文件声明的兄弟子模块，不跨到父文件
          if (fileUps === 0 && segs.length && ru.modSet[segs[0]]) {
            var mi = resolveRustMatch(md, segs, has);
            if (mi) emit(mi.path, mi.matched < segs.length ? segs[mi.matched] : null, mi.matched >= segs.length);
          }
          return;
        }
        var owners = [fromPath];
        for (var ui = 0; ui < fileUps; ui++) {
          var nxt = [];
          owners.forEach(function (o) { rustParentsOf(o).forEach(function (pp) { if (nxt.indexOf(pp) < 0) nxt.push(pp); }); });
          owners = nxt;
        }
        owners.forEach(function (own) {
          var mo = segs.length ? resolveRustMatch(rustModDir(own, rustBinRoots), segs, has) : null;
          if (mo) emit(mo.path, mo.matched < segs.length ? segs[mo.matched] : null, mo.matched >= segs.length);
          else if (segs.length || !isBody) emit(own, segs.length ? segs[0] : null, !segs.length);
        });
      } else if (!isLeading && inDepth === 0 && ru.modSet[head]) {
        // 本文件通过 `mod x;` 声明的本地子模块（如 `mod f1; use f1::Foo;`、`pub use port::GpioError;` 或正文调用 `cfg::run()`）
        var ml = resolveRustMatch(md, segs, has);
        if (ml) emit(ml.path, ml.matched < segs.length ? segs[ml.matched] : null, ml.matched >= segs.length);
      } else {
        // 跨 crate 引用（含 workspace 其他包、自身 bin 引用自身 lib、或正文中直接写 `demo_router::tui::run()`）
        var crateInfo = pickRustCrate(fromPath, rustCrates[head]);
        if (!crateInfo) return;
        segs.shift();
        var mx = segs.length ? resolveRustMatch(crateInfo.srcDir, segs, has) : null;
        if (mx) emit(mx.path, mx.matched < segs.length ? segs[mx.matched] : null, mx.matched >= segs.length);
        else if (segs.length || !isBody) emit(crateInfo.libFile || crateInfo.mainFile, segs.length ? segs[0] : null, !segs.length);
      }
    }
    files.forEach(function (f) {
      var lang = langOf(f.path); langs[lang] = (langs[lang] || 0) + 1;
      try {
        if (lang === 'js') {
          jsImportsDetailed(f.text, opts).forEach(function (im) {
            var t = resolveJs(f.path, im.spec, has);
            if (!t || t === f.path) return;
            add(f.path, t);
            noteVia(f.path, t, im.names);
            noteImport(f.path, t, im.names);
          });
        }
        else if (lang === 'py') pyImports(f.text, opts).forEach(function (imp) {
          resolvePyDetailed(f.path, imp, has, pyIdx).forEach(function (hit) {
            add(f.path, hit.path);
            noteImport(f.path, hit.path, hit.syms);
          });
        });
        else if (lang === 'java') {
          var info = javaMeta[f.path];
          info.imports.forEach(function (im) {
            if (im.star) (javaPkg[im.name] || []).slice(0, 40).forEach(function (c) { if (new RegExp('\\b' + c.cls + '\\b').test(info.body)) add(f.path, c.path); });
            else { var t = javaFqn[im.name] || javaFqn[im.name.replace(/\.\w+$/, '')]; add(f.path, t); }
          });
          // 同包类不需要 import：按类名出现判断
          (javaPkg[info.pkg] || []).forEach(function (c) { if (c.path !== f.path && c.cls.length > 2 && new RegExp('\\b' + c.cls + '\\b').test(info.body)) add(f.path, c.path); });
        } else if (lang === 'rs') {
          var ru = rustMeta[f.path] || rustUses(f.text);
          var bindsRs = rustLocalBinds[f.path] = Object.create(null);
          var onUseHit = function (target, sym, wild, locName, isModImp) {
            add(f.path, target);
            noteImport(f.path, target, !wild && sym ? [sym] : null);
            if (!wild && locName && locName !== '_' && locName !== 'self' && locName !== 'super' && locName !== 'crate') {
              bindsRs[locName] = { path: target, ns: !!isModImp };
            }
          };
          var onBodyHit = function (target, sym, wild) {
            add(f.path, target);
            noteImport(f.path, target, !wild && sym ? [sym] : null);
          };
          ru.uses.forEach(function (uObj) { resolveRustPathObj(f.path, ru, uObj, false, onUseHit); });
          (ru.bodyPaths || []).forEach(function (bObj) { resolveRustPathObj(f.path, ru, bObj, true, onBodyHit); });
        }
      } catch (e) { /* 单个文件解析失败不影响整体 */ }
    });
    // 度数统计；丢掉没有任何内部依赖关系的孤立文件
    var deg = Object.create(null), indeg = Object.create(null);
    Object.keys(edges).forEach(function (a) { Object.keys(edges[a]).forEach(function (b) { deg[a] = (deg[a] || 0) + 1; deg[b] = (deg[b] || 0) + 2; indeg[b] = (indeg[b] || 0) + 1; }); });
    var linked = paths.filter(function (p) { return deg[p]; });
    var keep = linked.slice(), truncated = false;
    if (keep.length > maxNodes) {
      truncated = true;
      keep.sort(function (a, b) { return deg[b] - deg[a] || a.localeCompare(b); });
      keep = keep.slice(0, maxNodes);
    }
    var keepSet = Object.create(null); keep.forEach(function (p) { keepSet[p] = 1; });
    keep.sort();
    // 公共前缀与分组（去掉公共前缀后的第一级目录）
    var prefix = keep.length ? dirOf(keep[0]).split('/') : [];
    keep.forEach(function (p) { var d = dirOf(p).split('/'), i = 0; while (i < prefix.length && i < d.length && prefix[i] === d[i]) i++; prefix = prefix.slice(0, i); });
    var pre = prefix.filter(Boolean).join('/'); if (pre) pre += '/';
    var short = Object.create(null), count = Object.create(null);
    keep.forEach(function (p) { var b = p.slice(p.lastIndexOf('/') + 1); count[b] = (count[b] || 0) + 1; });
    keep.forEach(function (p) { var b = p.slice(p.lastIndexOf('/') + 1); if (count[b] > 1) { var d = dirOf(p); b = (d ? d.slice(d.lastIndexOf('/') + 1) + '/' : '') + b; } short[p] = b; });
    // v1.8.1：只对实际有具名导入调用方的宿主文件做同文件符号依赖与公开面分析（供 extract 筛掉假搬家）
    var hostQueried = Object.create(null);
    keep.forEach(function (caller) {
      var ir = impRaw[caller]; if (!ir) return;
      Object.keys(ir).forEach(function (host) {
        if (!ir[host] || !keepSet[host] || !(edges[caller] || {})[host]) return;
        var syms = Object.keys(ir[host]);
        if (syms.length < 1 || syms.length > 2) return;
        var qs = hostQueried[host] = hostQueried[host] || Object.create(null);
        syms.forEach(function (sn) { qs[sn] = 1; });
      });
    });
    var symInfoOf = Object.create(null);
    Object.keys(hostQueried).forEach(function (p) {
      var lang = langOf(p);
      if (lang !== 'js' && lang !== 'rs' && lang !== 'py') return;
      try {
        var text = textOf[p] || '', parsed = null, lBinds = null;
        if (lang === 'js') { parsed = analyzeJsFile(text); lBinds = jsLocalBinds(p, text, has, opts); }
        else if (lang === 'rs') { var ru = rustMeta[p] || rustUses(text); parsed = analyzeRustFile(ru.clean != null ? ru.clean : stripRust(text)); lBinds = rustLocalBinds[p] || null; }
        else if (lang === 'py') { parsed = analyzePyFile(text); lBinds = pyLocalBinds(p, text, has, pyIdx, opts); }
        if (!parsed) return;
        var symDeps = Object.create(null), symExt = Object.create(null);
        var hasDeps = false, hasExt = false;
        Object.keys(hostQueried[p]).forEach(function (sn) {
          if (!(sn in parsed.defs)) return;
          var refs = scanBodyRefs(lang, parsed.defs[sn], sn, parsed.defs, lBinds, parsed.aliasOf && parsed.aliasOf[sn]);
          if (lang === 'rs') {
            // Rust 符号定义体里可能直接写 `crate::...` / `super::...` / `<crate>::...`（无 `use`）
            var ruHost = rustMeta[p] || rustUses(text);
            var bodyRu = rustUses(parsed.defs[sn]);
            var extraExt = Object.create(null);
            refs.ext.forEach(function (ep) { extraExt[ep] = 1; });
            (bodyRu.bodyPaths || []).forEach(function (bp) {
              resolveRustPathObj(p, ruHost, bp, true, function (t) { extraExt[t] = 1; });
            });
            refs.ext = Object.keys(extraExt).sort();
          }
          if (refs.same.length) { symDeps[sn] = refs.same; hasDeps = true; }
          var keptExt = refs.ext.filter(function (ep) { return ep !== p && keepSet[ep] && (edges[p] || {})[ep]; }).map(function (ep) { return ep.slice(pre.length); });
          if (keptExt.length) { symExt[sn] = keptExt.sort(); hasExt = true; }
        });
        var pubList = Object.keys(parsed.pubNames).sort();
        if (pubList.length || parsed.hasStar || hasDeps || hasExt) {
          symInfoOf[p] = {
            pubNames: pubList,
            hasStar: !!parsed.hasStar,
            symDeps: hasDeps ? symDeps : null,
            symExt: hasExt ? symExt : null
          };
        }
      } catch (e) { /* 单文件符号分析失败时保持宽容，不影响建图 */ }
    });
    var nEdges = 0;
    var nodes = keep.map(function (p) {
      var rel = p.slice(pre.length), seg = rel.split('/');
      var deps = Object.keys(edges[p] || {}).filter(function (d) { return keepSet[d]; }).map(function (d) { return d.slice(pre.length); });
      nEdges += deps.length;
      var via = null, vr = viaRaw[p];
      if (vr) Object.keys(vr).forEach(function (h) {
        if (!vr[h] || !keepSet[h] || !(edges[p] || {})[h]) return;
        var subs = Object.keys(vr[h]).filter(function (x) { return keepSet[x] && x !== p && (edges[h] || {})[x]; }).map(function (x) { return x.slice(pre.length); });
        if (subs.length) { via = via || Object.create(null); via[h.slice(pre.length)] = subs.sort(); }
      });
      var impObj = null, ir = impRaw[p];
      if (ir) Object.keys(ir).forEach(function (t) {
        if (!ir[t] || !keepSet[t] || !(edges[p] || {})[t]) return;
        var syms = Object.keys(ir[t]).sort();
        if (syms.length) { impObj = impObj || Object.create(null); impObj[t.slice(pre.length)] = syms; }
      });
      var node = { id: rel, label: short[p], gate: 'and', deps: deps, group: seg.length > 1 ? seg[0] : '', note: p + (indeg[p] ? ' · 被 ' + indeg[p] + ' 个文件引用' : ' · 无人引用（入口 / 终端）'), via: via };
      if (impObj) node.imports = impObj;
      if (symInfoOf[p]) node.symInfo = symInfoOf[p];
      return node;
    });
    return { graph: { domain: 'code', nodes: nodes }, stats: { files: files.length, excludedTests: excludedTests, linked: linked.length, kept: keep.length, edges: nEdges, truncated: truncated, isolated: paths.length - linked.length, langs: langs, maxNodes: maxNodes } };
  }

  /* ================= 目标口径（Target Scope） ================= */
  // v1.2：按「二级目录」粒度归桶（monorepo 里 crates/demo-gpio、src/tools 才是真正的业务单元）。
  //   a/b/c.rs → 'a/b'；a/c.rs（直接位于一级目录下）→ 'a'；根目录下的文件 → ''
  function scopeDir(id) {
    var seg = String(id == null ? '' : id).split('/');
    return seg.length >= 3 ? seg[0] + '/' + seg[1] : seg.length === 2 ? seg[0] : '';
  }
  // 图里出现过的目录桶及文件数，按文件数从多到少排序
  function listDirs(graph) {
    var cnt = Object.create(null), order = [];
    ((graph && graph.nodes) || []).forEach(function (n) { var d = scopeDir(n.id); if (!(d in cnt)) { cnt[d] = 0; order.push(d); } cnt[d]++; });
    return order.sort(function (a, b) { return cnt[b] - cnt[a] || a.localeCompare(b); }).map(function (d) { return { dir: d, count: cnt[d] }; });
  }
  // scope: { mode: 'entry' | 'dirs' | 'all', dirs: ['src/tools', ...] }，也接受 applyTargetScope(graph, 'dirs', [...])。
  // 原地改写每个节点的 target 标记并返回图。
  //   entry：全部清空 → 引擎自动把「没人引用的终端文件」当目标；
  //   dirs ：所选目录下的文件都是要保住的目标（一个都没选时退回 entry）。
  //          所选项是 listDirs 列出的桶 → 精确命中该桶（'src' 只含直属文件，不吞并 'src/tools'）；
  //          否则按路径前缀（以 '/' 为界）匹配：'crates' 命中 crates/ 下全部，'crates/demo' 不会误中 'crates/demo-gpio'；
  //   all  ：全模块平等保护。
  function applyTargetScope(graph, scope, dirList) {
    if (typeof scope === 'string') scope = { mode: scope, dirs: dirList };
    scope = scope || {};
    var mode = scope.mode === 'all' || scope.mode === 'dirs' ? scope.mode : 'entry', nodes = (graph && graph.nodes) || [];
    var buckets = Object.create(null), exact = Object.create(null), prefixes = [];
    nodes.forEach(function (n) { buckets[scopeDir(n.id)] = 1; });
    (Array.isArray(scope.dirs) ? scope.dirs : []).forEach(function (d) {
      d = String(d == null ? '' : d).replace(/\/+$/, '');
      if (buckets[d]) exact[d] = 1; else if (d) prefixes.push(d + '/');
    });
    nodes.forEach(function (n) {
      if (mode !== 'dirs') { n.target = mode === 'all'; return; }
      var id = String(n.id);
      n.target = !!exact[scopeDir(id)] || prefixes.some(function (pre) { return id.lastIndexOf(pre, 0) === 0; });
    });
    return graph;
  }

  /* ================= 本地文件夹 ================= */
  function readFileText(file) {
    return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(String(r.result || '')); }; r.onerror = function () { res(''); }; r.readAsText(file); });
  }
  // list: [{path, file}]
  function scanLocal(list, onProgress) {
    var picked = list.filter(function (x) { return wantedOrManifest(x.path) && x.file.size < 400000; }).slice(0, 2500), out = [], i = 0;
    function step() {
      var batch = picked.slice(i, i + 40);
      if (!batch.length) return Promise.resolve();
      return Promise.all(batch.map(function (x) { return readFileText(x.file).then(function (t) { out.push({ path: x.path, text: t }); }); })).then(function () { i += batch.length; if (onProgress) onProgress(i, picked.length); return step(); });
    }
    return step().then(function () { return { files: out, seen: list.length, picked: picked.length }; });
  }
  function entriesFromDrop(dt) {
    var items = [].slice.call(dt.items || []).map(function (it) { return it.webkitGetAsEntry ? it.webkitGetAsEntry() : null; }).filter(Boolean);
    if (!items.length) return Promise.resolve([].slice.call(dt.files || []).map(function (f) { return { path: f.webkitRelativePath || f.name, file: f }; }));
    var out = [];
    function walk(entry, path) {
      if (out.length > 20000 || SKIP_DIR.test(path)) return Promise.resolve();
      if (entry.isFile) return new Promise(function (res) { if (!langOf(path) && !isManifest(path)) return res(); entry.file(function (f) { out.push({ path: path, file: f }); res(); }, function () { res(); }); });
      if (!entry.isDirectory) return Promise.resolve();
      var rd = entry.createReader();
      return new Promise(function (res) {
        var all = [];
        (function more() { rd.readEntries(function (es) { if (!es.length) return res(all); all = all.concat([].slice.call(es)); more(); }, function () { res(all); }); })();
      }).then(function (es) { return es.reduce(function (p, e) { return p.then(function () { return walk(e, path + '/' + e.name); }); }, Promise.resolve()); });
    }
    return items.reduce(function (p, e) { return p.then(function () { return walk(e, e.name); }); }, Promise.resolve()).then(function () { return out; });
  }

  /* ================= GitHub 公开仓库 ================= */
  function parseRepo(input) {
    var s = String(input || '').trim().replace(/\.git$/, '').replace(/\/+$/, '');
    var m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+))?)?/i);
    if (m) return { owner: m[1], repo: m[2], branch: m[3] || '', dir: m[4] || '' };
    m = s.match(/^([\w.-]+)\/([\w.-]+)$/);
    if (m) return { owner: m[1], repo: m[2], branch: '', dir: '' };
    return null;
  }
  function ScanError(kind, msg) { var e = new Error(msg); e.kind = kind; return e; }
  function ghJson(url) {
    return fetch(url, { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) {
      if (r.ok) return r.json();
      var remain = r.headers.get('x-ratelimit-remaining'), reset = r.headers.get('x-ratelimit-reset');
      if (r.status === 429 || (r.status === 403 && remain === '0') || r.status === 403) {
        var when = reset ? new Date(+reset * 1000).toLocaleTimeString() : '稍后';
        throw ScanError('rate', 'GitHub 接口限流（HTTP ' + r.status + '）：匿名访问每小时 60 次。预计 ' + when + ' 恢复；也可以把仓库下载到本地，用「本地文件夹」离线扫描。');
      }
      if (r.status === 404) throw ScanError('notfound', '找不到这个仓库、分支或目录（HTTP 404）。请确认它是公开仓库，且 owner/repo 与分支名拼写正确。');
      throw ScanError('http', 'GitHub 返回 HTTP ' + r.status + '，请稍后重试。');
    }, function () { throw ScanError('network', '网络请求失败：可能离线、被防火墙拦截或跨域受限。本地文件夹扫描不需要网络。'); });
  }
  function scanGitHub(spec, onProgress) {
    var api = 'https://api.github.com/repos/' + encodeURIComponent(spec.owner) + '/' + encodeURIComponent(spec.repo);
    var prog = onProgress || function () {}, branch = spec.branch, dir = (spec.dir || '').replace(/^\/+|\/+$/g, '');
    prog({ stage: 'meta', text: '读取仓库信息…' });
    var p = branch ? Promise.resolve(branch) : ghJson(api).then(function (j) { return j.default_branch || 'main'; });
    return p.then(function (br) {
      branch = br;
      prog({ stage: 'tree', text: '拉取目录树（' + br + '）…' });
      return ghJson(api + '/git/trees/' + encodeURIComponent(br) + '?recursive=1');
    }).then(function (tree) {
      var all = (tree.tree || []).filter(function (t) { return t.type === 'blob' && wanted(t.path) && (!dir || t.path.indexOf(dir + '/') === 0) && (t.size || 0) < 300000; });
      if (!all.length) throw ScanError('empty', '在 ' + (dir || '仓库') + ' 里没有找到 JS/TS、Python、Java 或 Rust 源文件。');
      var manifests = (tree.tree || []).filter(function (t) { return t.type === 'blob' && !SKIP_DIR.test(t.path) && isManifest(t.path) && (!dir || t.path.indexOf(dir + '/') === 0) && (t.size || 0) < 100000; }).slice(0, 60);
      var CAP = 240, capped = all.length > CAP;
      // 超出上限时优先保留路径浅的非测试文件
      all.sort(function (a, b) {
        var ta = /(^|\/)(tests?|__tests__|spec|examples?|docs?|benchmarks?)\//i.test(a.path) ? 1 : 0, tb = /(^|\/)(tests?|__tests__|spec|examples?|docs?|benchmarks?)\//i.test(b.path) ? 1 : 0;
        return ta - tb || a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path);
      });
      var pick = manifests.concat(all.slice(0, CAP)), files = [], done = 0, failed = 0, i = 0;
      var raw = 'https://raw.githubusercontent.com/' + spec.owner + '/' + spec.repo + '/' + encodeURIComponent(branch) + '/';
      function worker() {
        if (i >= pick.length) return Promise.resolve();
        var t = pick[i++];
        return fetch(raw + t.path.split('/').map(encodeURIComponent).join('/')).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
          .then(function (txt) { files.push({ path: t.path, text: txt }); }, function () { failed++; })
          .then(function () { done++; prog({ stage: 'files', done: done, total: pick.length, text: '下载源码 ' + done + ' / ' + pick.length }); return worker(); });
      }
      var ws = []; for (var k = 0; k < 8; k++) ws.push(worker());
      return Promise.all(ws).then(function () {
        if (!files.length) throw ScanError('network', '目录树拿到了，但源码文件全部下载失败（raw.githubusercontent.com 不可达？）。');
        return { files: files, branch: branch, dir: dir, totalSource: all.length, fetched: files.length, failed: failed, capped: capped, treeTruncated: !!tree.truncated };
      });
    });
  }

  /* ================= AI 提图提示词 & BYOK ================= */
  var PROMPT = [
    '你是一名「逻辑结构抽取员」。请把我随后给出的文本（团队协作流程 / SOP / 小说设定 / 辩论立论 / 法律条文 / 证明 / 技术方案均可）转写成下面这种依赖图 DSL，供结构分析工具使用。',
    '',
    '【DSL 语法】',
    '1. 每行一条：`结论 <- 前提1, 前提2`，表示「结论」成立 / 运转需要这些前提。',
    '2. 默认是 AND（缺任何一个前提，结论就不成立）。如果这些前提是互相独立的多条理由 / 多条备用路线、任意一条就够，在行尾加 `[or]`。',
    '3. 最终要捍卫的结论、核心剧情、关键功能，在行尾加 `[target]`。',
    '4. 可选标签：`[risk:high]`（争议大 / 容易被推翻的前提）、`[group:分组名]`（所属章节 / 阵营 / 模块）、`[note:一句话说明]`。',
    '5. 如果 A 的作用是废止 / 覆盖 B（例如新法废旧法），另起一行写 `A ~> B`。',
    '6. 不需要任何前提的根节点可以单独占一行；`#` 开头是注释。',
    '',
    '【要求】',
    '- 节点名用原文里的短语，控制在 2–12 个字，同一事物全程只用同一个名字；名字里不要出现逗号、方括号和箭头。',
    '- 只写文本中明确存在或强烈蕴含的依赖，不要脑补，也不要评价对错。',
    '- 规模控制在 15–40 个节点：抓主干，合并细枝末节。',
    '- 特别留意：循环论证（A 靠 B、B 又靠 A，照实写出来）、多条理由其实出自同一个来源的情况（把共同来源单独写成一个节点）。',
    '- 只输出 DSL 本身，放在一个代码块里，不要任何解释。',
    '',
    '【如果文本是工作流 / SOP / 团队协作流程】',
    '- 第一行单独写 `# domain: workflow`。节点 = 人或岗位、工具或系统、环节或产出物。',
    '- 「谁等谁」：B 要等 A 做完 / 等 A 给信息 / 等 A 审批才能动，写 `B <- A`；一个环节同时要等好几样，全部列在右边。',
    '- 「返工循环」：打回重做、来回确认、互相等对方先给结果，照实写成环（如 `改稿 <- 审核意见`、`审核意见 <- 改稿`），不要为了好看拆掉。',
    '- 「备用方案」：有人代班、任一人签字即可、自动化与人工二选一，在该环节行尾加 `[or]`，右边列出各条备用通道。',
    '- 「同时区 / 同部门 / 同一工具平台」：会一起下线、一起出故障的人和系统标同一个 `[group:分组名]`（如 `[group:北京时区]`、`[group:云端自动化]`）。',
    '- 只有一个人会做 / 只有一个人有权限的环节，把那个人标 `[risk:high]`；凡事都要经某人转述的，把「某人人工传话」单独写成一个节点。',
    '- 最终交付物（上线、发版、结案、回款等）标 `[target]`。',
    '',
    '【示例 1 · 论证】',
    '```',
    '# 辩题：应当推行四天工作制',
    '应当推行四天工作制 <- 生产率不下降, 员工福祉提升 [target]',
    '生产率不下降 <- 冰岛试点数据, 英国试点数据 [or]',
    '冰岛试点数据 <- 试点可外推 [risk:high]',
    '英国试点数据 <- 试点可外推',
    '员工福祉提升 <- 休息时间增加',
    '```',
    '',
    '【示例 2 · 工作流】',
    '```',
    '# domain: workflow',
    '# 合同审批与盖章流程',
    '法务 [group:总部] [risk:high]',
    '合同初稿 <- 销售, 客户需求, 法务修改意见',
    '法务修改意见 <- 合同初稿, 法务',
    '审批通过 <- 部门经理, 代理审批人 [or]',
    '盖章归档 <- 合同初稿, 审批通过, 印章管理员 [target]',
    '```',
    '',
    '【待转写文本】',
    '（把你的文本贴在这里）'
  ].join('\n');

  function cleanAIOutput(text) {
    var s = String(text || ''), blocks = [], m, re = /```[a-zA-Z]*\n([\s\S]*?)```/g;
    while ((m = re.exec(s))) blocks.push(m[1]);
    if (blocks.length) s = blocks.sort(function (a, b) { return b.length - a.length; })[0];
    return s.trim();
  }
  var SS_KEY = 'logic-auditor.byok';
  function byokLoad() { try { return JSON.parse(sessionStorage.getItem(SS_KEY) || '{}'); } catch (e) { return {}; } }
  function byokSave(cfg) { try { sessionStorage.setItem(SS_KEY, JSON.stringify(cfg)); } catch (e) { /* 隐私模式下忽略 */ } }
  function byokClear() { try { sessionStorage.removeItem(SS_KEY); } catch (e) { /* ignore */ } }
  function byokExtract(cfg, longText) {
    var base = String(cfg.base || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) return Promise.reject(ScanError('config', 'Base URL 需要以 http:// 或 https:// 开头，例如 https://api.openai.com/v1'));
    if (!cfg.key) return Promise.reject(ScanError('config', '请填写 API Key（只保存在本标签页的 sessionStorage，关闭即清除）。'));
    if (!cfg.model) return Promise.reject(ScanError('config', '请填写模型名。'));
    var url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
    var sys = PROMPT.split('【待转写文本】')[0].trim();
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key },
      body: JSON.stringify({ model: cfg.model, temperature: 0.2, messages: [{ role: 'system', content: sys }, { role: 'user', content: '【待转写文本】\n' + longText }] })
    }).then(function (r) {
      return r.text().then(function (body) {
        var j = null; try { j = JSON.parse(body); } catch (e) { /* 非 JSON */ }
        if (!r.ok) {
          var detail = j && j.error ? (j.error.message || j.error.type || '') : body.slice(0, 160);
          if (r.status === 401 || r.status === 403) throw ScanError('auth', '鉴权失败（HTTP ' + r.status + '）：请检查 API Key 与 Base URL。' + detail);
          if (r.status === 429) throw ScanError('rate', '服务端限流或额度不足（HTTP 429）。' + detail);
          throw ScanError('http', '接口返回 HTTP ' + r.status + '。' + detail);
        }
        var content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (Array.isArray(content)) content = content.map(function (c) { return c.text || ''; }).join('');
        if (!content) throw ScanError('format', '接口返回成功，但不是 OpenAI 兼容的 chat.completions 格式。');
        return cleanAIOutput(content);
      });
    }, function () { throw ScanError('network', '请求没有发出去：可能离线，或该服务不允许浏览器跨域直连（CORS）。可以改用「复制提示词」手动走一遍。'); });
  }

  /* ================= 部署 / CI 配置文件解析（Docker Compose & GitHub Actions） ================= */
  function stripYamlComment(line) {
    var sq = false, dq = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === "'" && !dq) { sq = !sq; continue; }
      if (ch === '"' && !sq) {
        if (i === 0 || line[i - 1] !== '\\') dq = !dq;
        continue;
      }
      if (ch === '#' && !sq && !dq && (i === 0 || /\s/.test(line[i - 1]))) {
        return line.slice(0, i);
      }
    }
    return line;
  }
  function unquoteYaml(s) {
    s = String(s || '').trim();
    if (s.length >= 2 && ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'"))) {
      return s.slice(1, -1).trim();
    }
    return s;
  }
  function parseYamlFlowList(raw) {
    var inner = String(raw || '').trim();
    if (inner[0] === '[') inner = inner.slice(1);
    if (inner[inner.length - 1] === ']') inner = inner.slice(0, -1);
    var out = [], cur = '', sq = false, dq = false;
    for (var i = 0; i < inner.length; i++) {
      var ch = inner[i];
      if (ch === "'" && !dq) { sq = !sq; cur += ch; continue; }
      if (ch === '"' && !sq && (i === 0 || inner[i - 1] !== '\\')) { dq = !dq; cur += ch; continue; }
      if (ch === ',' && !sq && !dq) {
        var v = unquoteYaml(cur); if (v) out.push(v); cur = ''; continue;
      }
      cur += ch;
    }
    var last = unquoteYaml(cur); if (last) out.push(last);
    return out;
  }
  function parseYamlFlowMap(raw) {
    var s = String(raw || '').trim();
    if (s[0] !== '{' || s[s.length - 1] !== '}') return null;
    var inner = s.slice(1, -1), entries = [], cur = '', depth = 0, sq = false, dq = false;
    for (var i = 0; i < inner.length; i++) {
      var ch = inner[i];
      if (ch === "'" && !dq) { sq = !sq; cur += ch; continue; }
      if (ch === '"' && !sq && (i === 0 || inner[i - 1] !== '\\')) { dq = !dq; cur += ch; continue; }
      if (!sq && !dq) {
        if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') depth--;
        else if (ch === ',' && depth === 0) { entries.push(cur); cur = ''; continue; }
      }
      cur += ch;
    }
    if (cur.trim()) entries.push(cur);
    var out = Object.create(null);
    entries.forEach(function (e) {
      var m = e.match(/^\s*([^:#][^:]*?)\s*:\s*([\s\S]*)$/);
      if (m) out[unquoteYaml(m[1])] = m[2].trim();
    });
    return out;
  }
  function yamlIndent(line) {
    var i = 0, col = 0;
    while (i < line.length && (line[i] === ' ' || line[i] === '\t')) { col += line[i] === '\t' ? 2 : 1; i++; }
    return col;
  }
  function isYamlBlockScalar(val) {
    return /^[|>][+-]?\d*[+-]?$/.test(String(val || '').trim());
  }
  function isYamlAnchorOnly(val) {
    return /^&[\w.-]+$/.test(String(val || '').trim());
  }
  function isYamlAlias(val) {
    return /^\*[\w.-]+$/.test(String(val || '').trim());
  }
  function looksLikeConfigYAML(text, filename) {
    var s = String(text || '').replace(/^\uFEFF/, '');
    if (!s.trim()) return null;
    var fn = String(filename || '').replace(/\\/g, '/').toLowerCase();
    var hasServices = /(?:^|\n)services\s*:\s*(?:#.*)?(?:\n|$)/.test(s);
    var hasJobs = /(?:^|\n)jobs\s*:\s*(?:#.*)?(?:\n|$)/.test(s);
    if (hasServices && (/(^|\/)(docker-)?compose[^/]*\.ya?ml$/.test(fn) || /(?:^|\n)[ \t]+[\w.-]+\s*:\s*(?:\{[^\n]*(?:image|build|depends_on|networks)|(?:#.*)?\n[ \t]+(?:image|build|depends_on|ports|volumes|command|environment|networks|links|restart)\s*:)/.test(s))) {
      return 'docker-compose';
    }
    if (hasJobs && (/(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(fn) || /(?:^|\n)(?:on|["']on["']|name)\s*:/.test(s) || /(?:^|\n)[ \t]+[\w.-]+\s*:\s*(?:\{[^\n]*(?:runs-on|uses|steps|needs)|(?:#.*)?\n[ \t]+(?:runs-on|uses|steps|needs)\s*:)/.test(s))) {
      return 'github-actions';
    }
    if (hasServices && /\.ya?ml$/.test(fn)) return 'docker-compose';
    if (hasJobs && /\.ya?ml$/.test(fn)) return 'github-actions';
    return null;
  }
  function parseConfigYAML(text, filename) {
    var rawText = String(text || '').replace(/^\uFEFF/, '').replace(/\r/g, '');
    var kind = looksLikeConfigYAML(rawText, filename);
    if (!kind) return null;
    var rawLines = rawText.split('\n');
    // 预处理：跳过空行、注释行与多行块标量（| / >），保留实际缩进
    var lines = [], skipBlockIndent = -1;
    for (var li = 0; li < rawLines.length; li++) {
      var rline = rawLines[li];
      if (!rline.trim() || /^\s*#/.test(rline)) continue;
      var ind = yamlIndent(rline);
      if (skipBlockIndent >= 0) {
        if (ind > skipBlockIndent) continue;
        skipBlockIndent = -1;
      }
      var cleaned = stripYamlComment(rline).replace(/\s+$/, '');
      if (!cleaned.trim()) continue;
      var trimmed = cleaned.trim();
      var kvCheck = trimmed.match(/^([^:#][^:]*?)\s*:\s*(.*)$/);
      if (kvCheck && isYamlBlockScalar(kvCheck[2])) {
        skipBlockIndent = ind;
      }
      lines.push({ indent: ind, text: trimmed });
    }

    var nodes = [], map = Object.create(null);
    function ensureNode(id) {
      if (!map[id]) {
        map[id] = { id: id, label: id, gate: 'and', deps: [], target: false, risk: '', group: '', note: '', overrides: [], virtual: false, via: null };
        nodes.push(map[id]);
      }
      return map[id];
    }
    function addDep(fromId, depId) {
      depId = unquoteYaml(depId);
      if (!fromId || !depId || fromId === depId || depId === '<<' || isYamlAlias(depId) || isYamlAnchorOnly(depId)) return;
      ensureNode(depId);
      var nd = ensureNode(fromId);
      if (nd.deps.indexOf(depId) < 0) nd.deps.push(depId);
    }
    function readFlowList(startIdx, firstVal) {
      var buf = firstVal, idx = startIdx;
      while (buf.indexOf(']') < 0 && idx + 1 < lines.length) {
        idx++;
        buf += ' ' + lines[idx].text;
      }
      return { items: parseYamlFlowList(buf), endIdx: idx };
    }
    function readFlowMap(startIdx, firstVal) {
      var buf = firstVal, idx = startIdx;
      function balance(s) {
        var d = 0, sq = false, dq = false;
        for (var k = 0; k < s.length; k++) {
          var c = s[k];
          if (c === "'" && !dq) sq = !sq;
          else if (c === '"' && !sq && (k === 0 || s[k - 1] !== '\\')) dq = !dq;
          else if (!sq && !dq) { if (c === '{') d++; else if (c === '}') d--; }
        }
        return d;
      }
      while (balance(buf) > 0 && idx + 1 < lines.length) {
        idx++;
        buf += ' ' + lines[idx].text;
      }
      return { map: parseYamlFlowMap(buf), endIdx: idx };
    }

    function isSeqOrChild(nextLine, parentIndent) {
      return !!nextLine && (nextLine.indent > parentIndent || (nextLine.indent === parentIndent && nextLine.text.indexOf('- ') === 0));
    }

    var title = '';
    var unexp = { merges: 0, aliases: 0, extends: 0, includes: 0 };
    function noteFlowUnexp(obj) {
      if (!obj) return;
      Object.keys(obj).forEach(function (k) {
        if (k === '<<') unexp.merges++;
        else if (k === 'extends') unexp.extends++;
        var v = obj[k];
        if (typeof v === 'string') {
          if (isYamlAlias(v)) unexp.aliases++;
          else if (v[0] === '[') parseYamlFlowList(v).forEach(function (x) { if (isYamlAlias(x)) unexp.aliases++; });
          else if (v[0] === '{') noteFlowUnexp(parseYamlFlowMap(v));
        }
      });
    }
    if (kind === 'docker-compose') {
      var svcNets = Object.create(null), netCounts = Object.create(null);
      var defined = Object.create(null), optionalEdge = Object.create(null);
      var addSvcNet = function (svc, net) {
        net = unquoteYaml(net);
        if (net === '<<') { unexp.merges++; return; }
        if (isYamlAlias(net)) { unexp.aliases++; return; }
        if (!net || isYamlAnchorOnly(net)) return;
        svcNets[svc] = svcNets[svc] || [];
        if (svcNets[svc].indexOf(net) < 0) {
          svcNets[svc].push(net);
          netCounts[net] = (netCounts[net] || 0) + 1;
        }
      };
      var addDepTracked = function (svc, dep) {
        var clean = unquoteYaml(dep);
        if (clean === '<<') { unexp.merges++; return; }
        if (isYamlAlias(clean)) { unexp.aliases++; return; }
        addDep(svc, clean);
      };
      var inServices = false, svcIndent = -1, curSvc = '', propIndent = -1;
      for (var i = 0; i < lines.length; i++) {
        var L = lines[i], ind = L.indent, txt = L.text;
        if (ind === 0) {
          var topM = txt.match(/^([^:#][^:]*?)\s*:\s*(.*)$/);
          var topKey = topM ? unquoteYaml(topM[1]) : '';
          if (topKey === 'name' && topM[2]) title = unquoteYaml(topM[2]);
          if (topKey === 'include') unexp.includes++;
          inServices = (topKey === 'services');
          svcIndent = -1; curSvc = ''; propIndent = -1;
          continue;
        }
        if (!inServices) continue;
        if (svcIndent < 0) svcIndent = ind;
        if (ind === svcIndent) {
          var sm = txt.match(/^([^:#\-][^:]*?)\s*:\s*(.*)$/);
          if (!sm) { curSvc = ''; continue; }
          var sname = unquoteYaml(sm[1]);
          if (sname === '<<') { unexp.merges++; curSvc = ''; continue; }
          if (!sname || sname.indexOf('x-') === 0) { curSvc = ''; continue; }
          curSvc = sname; propIndent = -1;
          ensureNode(curSvc); defined[curSvc] = true;
          svcNets[curSvc] = svcNets[curSvc] || [];
          var svcVal = sm[2] ? sm[2].trim() : '';
          if (isYamlAlias(svcVal)) unexp.aliases++;
          var inlineSvc = svcVal && svcVal[0] === '{' ? parseYamlFlowMap(svcVal) : null;
          if (inlineSvc) {
            noteFlowUnexp(inlineSvc);
            ['depends_on', 'links', 'volumes_from'].forEach(function (dk) {
              var dv = inlineSvc[dk]; if (!dv) return;
              var stripA = function (x) { x = unquoteYaml(x); return (dk !== 'depends_on' && x.indexOf(':') > 0) ? x.split(':')[0].trim() : x; };
              if (dv[0] === '[') parseYamlFlowList(dv).forEach(function (x) { addDep(curSvc, stripA(x)); });
              else if (dv[0] === '{') {
                var dm2 = parseYamlFlowMap(dv);
                if (dm2) Object.keys(dm2).forEach(function (k) {
                  addDep(curSvc, k);
                  if (dk === 'depends_on' && dm2[k] && dm2[k][0] === '{') {
                    var subI = parseYamlFlowMap(dm2[k]);
                    if (subI && /^false$/i.test(unquoteYaml(subI.required || ''))) optionalEdge[curSvc + '\0' + unquoteYaml(k)] = true;
                  }
                });
              }
              else addDep(curSvc, stripA(dv));
            });
            if (inlineSvc.network_mode) {
              var nm2 = unquoteYaml(inlineSvc.network_mode).match(/^service:(.+)$/);
              if (nm2) addDep(curSvc, nm2[1].trim());
            }
            if (inlineSvc.networks) {
              var nv = inlineSvc.networks;
              if (nv[0] === '[') parseYamlFlowList(nv).forEach(function (x) { addSvcNet(curSvc, x); });
              else if (nv[0] === '{') { var nm3 = parseYamlFlowMap(nv); if (nm3) Object.keys(nm3).forEach(function (k) { addSvcNet(curSvc, k); }); }
              else addSvcNet(curSvc, nv);
            }
          }
          continue;
        }
        if (!curSvc || ind < svcIndent) continue;
        if (propIndent < 0) propIndent = ind;
        if (ind !== propIndent) continue;
        var pm = txt.match(/^([^:#\-][^:]*?)\s*:\s*(.*)$/);
        if (!pm) continue;
        var pkey = unquoteYaml(pm[1]), pval = pm[2].trim();
        if (pkey === '<<') {
          unexp.merges++;
          continue;
        }
        if (pkey === 'extends') {
          unexp.extends++;
          continue;
        }
        if (pkey === 'depends_on' || pkey === 'links' || pkey === 'volumes_from') {
          var stripAlias = function (rawItem) {
            var clean = unquoteYaml(rawItem);
            if ((pkey === 'links' || pkey === 'volumes_from') && clean.indexOf(':') > 0) clean = clean.split(':')[0].trim();
            return clean;
          };
          if (pval && pval[0] === '[') {
            var fl = readFlowList(i, pval); i = fl.endIdx;
            fl.items.forEach(function (item) { addDepTracked(curSvc, stripAlias(item)); });
          } else if (pval && pval[0] === '{') {
            var fm = readFlowMap(i, pval); i = fm.endIdx;
            if (fm.map) {
              noteFlowUnexp(fm.map);
              Object.keys(fm.map).forEach(function (depK) {
                var cleanDepK = stripAlias(depK);
                addDep(curSvc, cleanDepK);
                if (pkey === 'depends_on' && fm.map[depK] && fm.map[depK][0] === '{') {
                  var subM = parseYamlFlowMap(fm.map[depK]);
                  if (subM && /^false$/i.test(unquoteYaml(subM.required || ''))) {
                    optionalEdge[curSvc + '\0' + cleanDepK] = true;
                  }
                  if (subM && subM.condition) {
                    var ndF = ensureNode(curSvc), tagF = depK + ' (' + unquoteYaml(subM.condition) + ')';
                    ndF.note = ndF.note ? (ndF.note.indexOf(tagF) < 0 ? ndF.note + ', ' + tagF : ndF.note) : 'depends_on: ' + tagF;
                  }
                }
              });
            }
          } else if (pval && !isYamlBlockScalar(pval) && !isYamlAnchorOnly(pval)) {
            addDepTracked(curSvc, stripAlias(pval));
          } else {
            var childIndent = -1, curDep = '';
            while (isSeqOrChild(lines[i + 1], propIndent)) {
              i++;
              var cL = lines[i];
              if (childIndent < 0) childIndent = cL.indent;
              if (cL.text.indexOf('- ') === 0) {
                addDepTracked(curSvc, stripAlias(cL.text.slice(2)));
              } else if (cL.indent === childIndent) {
                var dm = cL.text.match(/^([^:#\-][^:]*?)\s*:\s*(.*)$/);
                if (dm) {
                  curDep = unquoteYaml(dm[1]);
                  if (curDep === '<<') unexp.merges++;
                  else if (curDep) {
                    addDepTracked(curSvc, curDep);
                    var dInline = dm[2] ? dm[2].trim() : '';
                    if (pkey === 'depends_on' && dInline[0] === '{') {
                      var subD = parseYamlFlowMap(dInline);
                      if (subD && /^false$/i.test(unquoteYaml(subD.required || ''))) optionalEdge[curSvc + '\0' + curDep] = true;
                    }
                  }
                }
              } else if (pkey === 'depends_on' && curDep) {
                if (/^required\s*:\s*false\b/i.test(cL.text)) optionalEdge[curSvc + '\0' + curDep] = true;
                var cm = cL.text.match(/^condition\s*:\s*(.+)$/);
                if (cm) {
                  var cond = unquoteYaml(cm[1]), nd = ensureNode(curSvc);
                  var tag = curDep + ' (' + cond + ')';
                  nd.note = nd.note ? (nd.note.indexOf(tag) < 0 ? nd.note + ', ' + tag : nd.note) : 'depends_on: ' + tag;
                }
              }
            }
          }
        } else if (pkey === 'network_mode') {
          if (isYamlAlias(pval)) unexp.aliases++;
          var nm = unquoteYaml(pval).match(/^service:(.+)$/);
          if (nm) addDep(curSvc, nm[1].trim());
        } else if (pkey === 'networks') {
          if (pval && pval[0] === '[') {
            var nfl = readFlowList(i, pval); i = nfl.endIdx;
            nfl.items.forEach(function (x) { addSvcNet(curSvc, x); });
          } else if (pval && pval[0] === '{') {
            var nfm = readFlowMap(i, pval); i = nfm.endIdx;
            if (nfm.map) {
              noteFlowUnexp(nfm.map);
              Object.keys(nfm.map).forEach(function (k) { if (k !== '<<') addSvcNet(curSvc, k); });
            }
          } else if (pval && !isYamlBlockScalar(pval) && !isYamlAnchorOnly(pval)) {
            addSvcNet(curSvc, pval);
          } else {
            var nIndent = -1;
            while (isSeqOrChild(lines[i + 1], propIndent)) {
              i++;
              var nL = lines[i];
              if (nIndent < 0) nIndent = nL.indent;
              if (nL.text.indexOf('- ') === 0) addSvcNet(curSvc, nL.text.slice(2));
              else if (nL.indent === nIndent) {
                var nkm = nL.text.match(/^([^:#\-][^:]*?)\s*:\s*(.*)$/);
                if (nkm) addSvcNet(curSvc, nkm[1]);
              }
            }
          }
        }
      }
      // 过滤未在 services 中启用、且仅以 required: false 引用的可选依赖（如 Dify 多数据库配置）
      var keptTarget = Object.create(null);
      nodes.forEach(function (nd) {
        nd.deps = nd.deps.filter(function (d) {
          var keep = defined[d] || !optionalEdge[nd.id + '\0' + d];
          if (keep) keptTarget[d] = true;
          return keep;
        });
      });
      nodes = nodes.filter(function (nd) { return defined[nd.id] || keptTarget[nd.id]; });
      // 优先把多个服务共用的网络标为 group（支持同组共因冲击模拟）
      nodes.forEach(function (nd) {
        var nets = svcNets[nd.id] || [];
        var shared = nets.filter(function (x) { return netCounts[x] >= 2; });
        var pick = shared.length ? shared[0] : (nets.length && nets[0] !== 'default' ? nets[0] : '');
        if (pick) nd.group = 'net:' + pick;
      });
    } else if (kind === 'github-actions') {
      var addJobDep = function (job, dep) {
        var clean = unquoteYaml(dep);
        if (clean === '<<') { unexp.merges++; return; }
        if (isYamlAlias(clean)) { unexp.aliases++; return; }
        addDep(job, clean);
      };
      var inJobs = false, jobIndent = -1, curJob = '', jPropIndent = -1;
      for (var j = 0; j < lines.length; j++) {
        var J = lines[j], jInd = J.indent, jTxt = J.text;
        if (jInd === 0) {
          var jtM = jTxt.match(/^([^:#][^:]*?)\s*:\s*(.*)$/);
          if (jtM && unquoteYaml(jtM[1]) === 'name' && jtM[2]) title = unquoteYaml(jtM[2]);
          inJobs = !!(jtM && unquoteYaml(jtM[1]) === 'jobs');
          jobIndent = -1; curJob = ''; jPropIndent = -1;
          continue;
        }
        if (!inJobs) continue;
        if (jobIndent < 0) jobIndent = jInd;
        if (jInd === jobIndent) {
          var jm = jTxt.match(/^([^:#\-][^:]*?)\s*:\s*(.*)$/);
          if (!jm) { curJob = ''; continue; }
          var jid = unquoteYaml(jm[1]);
          if (jid === '<<') { unexp.merges++; curJob = ''; continue; }
          if (!jid) { curJob = ''; continue; }
          curJob = jid; jPropIndent = -1;
          ensureNode(curJob);
          var jobVal = jm[2] ? jm[2].trim() : '';
          if (isYamlAlias(jobVal)) unexp.aliases++;
          var inlineJob = jobVal && jobVal[0] === '{' ? parseYamlFlowMap(jobVal) : null;
          if (inlineJob) {
            noteFlowUnexp(inlineJob);
            if (inlineJob.name) {
              var cn2 = unquoteYaml(inlineJob.name);
              if (cn2 && cn2.indexOf('${{') < 0) ensureNode(curJob).label = cn2;
            }
            if (inlineJob.needs) {
              var jn2 = inlineJob.needs;
              if (jn2[0] === '[') parseYamlFlowList(jn2).forEach(function (dep) { addDep(curJob, dep); });
              else addDep(curJob, unquoteYaml(jn2));
            }
            if (inlineJob['runs-on']) {
              var rn2 = inlineJob['runs-on'];
              var rr2 = rn2[0] === '[' ? parseYamlFlowList(rn2).join('/') : unquoteYaml(rn2);
              if (rr2 && rr2.indexOf('${{') < 0) ensureNode(curJob).group = rr2;
            }
            if (inlineJob['if'] && /\b(always|failure)\s*\(/.test(inlineJob['if'])) {
              ensureNode(curJob).note = 'if: ' + unquoteYaml(inlineJob['if']).slice(0, 80);
            }
          }
          continue;
        }
        if (!curJob || jInd < jobIndent) continue;
        if (jPropIndent < 0) jPropIndent = jInd;
        if (jInd !== jPropIndent) continue;
        var jpm = jTxt.match(/^([^:#\-][^:]*?)\s*:\s*(.*)$/);
        if (!jpm) continue;
        var jpKey = unquoteYaml(jpm[1]), jpVal = jpm[2].trim();
        if (jpKey === '<<') { unexp.merges++; continue; }
        if (jpKey === 'name' && jpVal && !isYamlBlockScalar(jpVal) && !isYamlAnchorOnly(jpVal)) {
          var cleanName = unquoteYaml(jpVal);
          if (cleanName && cleanName.indexOf('${{') < 0) ensureNode(curJob).label = cleanName;
        } else if (jpKey === 'needs') {
          if (jpVal && jpVal[0] === '[') {
            var jfl = readFlowList(j, jpVal); j = jfl.endIdx;
            jfl.items.forEach(function (dep) { addJobDep(curJob, dep); });
          } else if (jpVal && !isYamlBlockScalar(jpVal) && !isYamlAnchorOnly(jpVal)) {
            addJobDep(curJob, jpVal);
          } else {
            while (isSeqOrChild(lines[j + 1], jPropIndent)) {
              j++;
              var jl = lines[j];
              if (jl.text.indexOf('- ') === 0) addJobDep(curJob, jl.text.slice(2));
            }
          }
        } else if (jpKey === 'runs-on') {
          var runner = '';
          if (jpVal && jpVal[0] === '[') {
            var rfl = readFlowList(j, jpVal); j = rfl.endIdx;
            runner = rfl.items.join('/');
          } else if (jpVal && !isYamlBlockScalar(jpVal) && !isYamlAnchorOnly(jpVal)) {
            if (isYamlAlias(jpVal)) unexp.aliases++;
            runner = unquoteYaml(jpVal);
          } else {
            var rItems = [];
            while (isSeqOrChild(lines[j + 1], jPropIndent)) {
              j++;
              if (lines[j].text.indexOf('- ') === 0) rItems.push(unquoteYaml(lines[j].text.slice(2)));
            }
            runner = rItems.join('/');
          }
          if (runner && runner.indexOf('${{') < 0 && !isYamlAlias(runner)) ensureNode(curJob).group = runner;
        } else if (jpKey === 'if' && jpVal && /\b(always|failure)\s*\(/.test(jpVal)) {
          ensureNode(curJob).note = 'if: ' + unquoteYaml(jpVal).slice(0, 80);
        }
      }
    }

    if (!nodes.length) return null;
    var edges = nodes.reduce(function (s, nd) { return s + nd.deps.length; }, 0);
    var totalUnexp = unexp.merges + unexp.aliases + unexp.extends + unexp.includes;
    var warnings = [], warningsEn = [];
    if (totalUnexp > 0) {
      var partsCn = [], partsEn = [];
      if (unexp.merges) { partsCn.push('<<: 锚点合并 ' + unexp.merges + ' 处'); partsEn.push(unexp.merges + ' YAML merge key(s) (<<:)'); }
      if (unexp.aliases) { partsCn.push('*alias 别名引用 ' + unexp.aliases + ' 处'); partsEn.push(unexp.aliases + ' YAML alias(es) (*name)'); }
      if (unexp.extends) { partsCn.push('extends 继承 ' + unexp.extends + ' 处'); partsEn.push(unexp.extends + ' extends directive(s)'); }
      if (unexp.includes) { partsCn.push('include 外部引入 ' + unexp.includes + ' 处'); partsEn.push(unexp.includes + ' include directive(s)'); }
      if (kind === 'docker-compose') {
        warnings.push('检测到未展开的模板复用（' + partsCn.join('、') + '），部分依赖可能没读到，结果不完整。建议先运行 docker compose config > full.yml，再导入 full.yml。');
        warningsEn.push('Detected unexpanded YAML reuse (' + partsEn.join(', ') + '); some dependencies may be missing and the result may be incomplete. Run `docker compose config > full.yml` first and import `full.yml`.');
      } else {
        warnings.push('检测到未展开的 YAML 锚点复用（' + partsCn.join('、') + '），部分依赖可能没读到，结果不完整；建议先展开模板后再导入。');
        warningsEn.push('Detected unexpanded YAML reuse (' + partsEn.join(', ') + '); some dependencies may be missing and the result may be incomplete. Expand YAML anchors before importing.');
      }
    }
    var baseName = String(filename || '').replace(/\\/g, '/').split('/').pop().replace(/\.ya?ml$/i, '');
    return {
      kind: kind,
      title: title || baseName || (kind === 'docker-compose' ? 'Docker Compose' : 'GitHub Actions'),
      graph: { nodes: nodes, domain: 'workflow' },
      stats: { kind: kind, nodes: nodes.length, edges: edges, unexpanded: unexp, warnings: warnings, warningsEn: warningsEn }
    };
  }

  var API = {
    parseDSL: parseDSL, toDSL: toDSL, buildCodeGraph: buildCodeGraph, scanLocal: scanLocal, entriesFromDrop: entriesFromDrop,
    parseRepo: parseRepo, scanGitHub: scanGitHub, PROMPT: PROMPT, cleanAIOutput: cleanAIOutput,
    byokLoad: byokLoad, byokSave: byokSave, byokClear: byokClear, byokExtract: byokExtract, langOf: langOf, wanted: wanted, isTestFile: isTestFile, isManifest: isManifest,
    listDirs: listDirs, scopeDir: scopeDir, applyTargetScope: applyTargetScope,
    looksLikeConfigYAML: looksLikeConfigYAML, parseConfigYAML: parseConfigYAML
  };
  root.LAScanner = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
