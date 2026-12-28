// Node.js 18+. Exercise real stdin, files, code scanning and MCP dispatch.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const CLI = require('./agent-cli.js');
const observe = CLI.observeDependencies;
const dsl = '发布 <- 主站, 镜像 [or] [target]\n';

function cli(args, input = '', status = 0) {
  const p = spawnSync(process.execPath,[require.resolve('./agent-cli.js'),...args],
    {input,encoding:'utf8',timeout:15000});
  assert.ifError(p.error);
  assert.equal(p.status,status,p.stderr);
  if (status) {
    assert.equal(p.stdout,'');
    return p.stderr;
  }
  assert.equal(p.stderr,'');
  return p.stdout;
}
const request = args => ({jsonrpc:'2.0', id:9, method:'tools/call',
  params:{name:'observe_dependencies', arguments:args}});

// Discovery of the tool should not even load the probe planner.
const spec = CLI.handleRpc({id:1,method:'tools/list'}).result.tools.find(t=>t.name==='observe_dependencies');
assert.equal(spec.annotations.readOnlyHint,true);
assert.equal(require.cache[require.resolve('./observe.js')],undefined);
const audit = CLI.auditDSL(dsl);
assert.equal(audit.recommended,undefined);
assert.equal(require.cache[require.resolve('./observe.js')],undefined);
const plan = JSON.parse(cli(['observe','-','--json'],dsl));
assert.equal(plan.status,'exact');
assert.deepEqual(plan.before.hidden,['主站','镜像']);
assert.deepEqual(plan.before.groups,[[null,'主站','镜像']]);
assert.equal(plan.after.unique,3);
assert.equal(plan.upper,2);
assert.equal(plan.match,undefined);

const opts = {dsl,pinned:['主站'],readings:[{id:'发布',ok:true}]};
const pinned = JSON.parse(cli(['observe','-','--pin','主站','--ok','发布'],dsl));
assert.deepEqual(pinned,observe(opts));
assert.deepEqual(pinned.recommended,['镜像']);
assert.deepEqual(pinned.match.matches,[null,'主站','镜像']);
assert.equal(pinned.match.next.id,'主站');
const all = JSON.parse(cli(['observe','-','--pin','主站','--pin=镜像','--ok=发布','--down','主站'],dsl));
assert.equal(all.upper,0);
assert.deepEqual(all.match.matches,['主站']);
assert.equal(all.match.next,null);
assert.match(cli(['observe','-','--ok','主站','--down','主站'],dsl,1),/readings/);
assert.match(cli(['observe','-','--pin','发布'],dsl,1),/pin/);
assert.match(cli(['observe','-','--pin','--json'],dsl,1),/pin/);
assert.match(cli(['observe','-','--report','--down','发布','--down','主站'],dsl),/复核/);
const eng = cli(['observe','-','--lang','acad','--report','--ok','发布'],dsl);
assert.match(eng,/Minimum additions: 2/);
assert.match(eng,/Next check/);
const unknown = observe({dsl:'T <- A [target]\nA <- B\nB <- A',lang:'acad'});
assert.deepEqual(unknown.after.groups,[['A','B']]);
assert.match(unknown.plainReport,/indistinguishable/);
const patch = observe({dsl:'B ~> A\nT <- A, B [or] [target]'});
assert.deepEqual(patch.excluded.dormant,['A']);
assert.deepEqual(patch.current.hidden,['B']);
const large = Array.from({length:251},(_,i)=>'x'+i).join('\n');
assert.equal(observe({dsl:large}).status,'unsupported');

const tricky = 'x3\nx6\nx0 <- x3, x6 [or]\nx1 <- x5, x6\nx2 <- x0 [or]\nx4 <- x2, x3, x7\nx5 <- x9\nx7 <- x1 [or]\nx8 <- x2, x3, x6\nx9 <- x2, x4, x5, x7 [target]';
const limited = JSON.parse(cli(['observe','-','--budget','0'],tricky));
const exact = observe({dsl:tricky});
assert.equal(exact.status,'exact');
assert(limited.lower<=exact.upper && limited.upper>=exact.upper);
if (limited.status==='bounded') {
  assert.match(limited.plainReport,/范围/);
  assert.doesNotMatch(limited.plainReport,/最少/);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'la-probes-'));
try {
  const file = path.join(tmp,'图谱.dsl');
  fs.writeFileSync(file,dsl);
  const fromFile = JSON.parse(cli(['observe',file]));
  assert.deepEqual(fromFile.after,plan.after);
  assert.deepEqual(JSON.parse(CLI.handleRpc(request({path:file})).result.content[0].text),fromFile);
  fs.writeFileSync(path.join(tmp,'base.js'),'export const value = 1;\n');
  for (let i=0;i<4;i++) fs.writeFileSync(path.join(tmp,'caller'+i+'.js'),'import {value} from "./base";\nexport const x=value;\n');
  const dir = JSON.parse(cli(['observe',tmp,'--max-nodes','3']));
  assert(dir.scanStats.truncated);
  assert.match(dir.plainReport,/子图/);
  assert.equal(dir.scanStats.kept,3);
  assert.equal(observe({path:tmp,scope:'all'}).upper,0);
  assert.deepEqual(fs.readFileSync(file,'utf8'),dsl);
} finally {
  fs.rmSync(tmp,{recursive:true,force:true});
}

const payload = cli(['--mcp'],JSON.stringify(request(opts))+'\n');
assert.deepEqual(JSON.parse(JSON.parse(payload).result.content[0].text),pinned);
const top1 = JSON.parse(cli(['observe','-','--top-k','1'],dsl));
assert.equal(top1.stepwise.max,2);
assert.equal(top1.budgetPlan.status,'exact');
assert.equal(top1.budgetPlan.k,1);
assert.equal(top1.budgetPlan.probes.length,1);
assert.match(top1.plainReport,/逐步排查：最多 2 次/);
assert.match(top1.plainReport,/预算方案（只装 1 个/);
assert.deepEqual(JSON.parse(CLI.handleRpc(request({dsl,topK:1})).result.content[0].text),top1);

// v1.11.0: Docker Compose & GitHub Actions YAML auto-extraction + --suspect / MCP suspect
const composeYaml = [
  'name: demo-stack',
  'services:',
  '  db:',
  '    image: postgres:16',
  '    networks: [data]',
  '  cache:',
  '    image: redis:7',
  '    networks:',
  '    - data',
  '  api:',
  '    image: my/api',
  '    depends_on:',
  '      db:',
  '        condition: service_healthy',
  '      cache:',
  '        condition: service_started',
  '    networks: [data, web]',
  '  gateway:',
  '    image: nginx',
  '    depends_on:',
  '    - api',
  '    networks: [web]'
].join('\n');
const compObs = JSON.parse(cli(['observe','-','--suspect','api','--top-k','1'], composeYaml));
assert.equal(compObs.sourceFormat, 'docker-compose');
assert.equal(compObs.name, 'demo-stack');
assert.deepEqual(compObs.targets, ['gateway']);
assert.deepEqual(compObs.match.suspect, ['api']);
assert.equal(compObs.match.matches.length, 5); // zero hard elimination
assert.deepEqual(compObs.match.prioritized.map(x=>x.id).sort(), ['api','cache','db']);
assert.match(compObs.plainReport, /优先排查（能解释疑似点）/);
assert.deepEqual(JSON.parse(CLI.handleRpc(request({dsl:composeYaml,suspect:['api'],topK:1})).result.content[0].text), compObs);
const compAudit = JSON.parse(cli(['dsl','-'], composeYaml));
assert.equal(compAudit.sourceFormat, 'docker-compose');
assert.equal(compAudit.domain, 'workflow');
assert.equal(compAudit.metrics.nodes, 4);
assert.equal(compAudit.metrics.edges, 3);

const ghaYaml = [
  'name: CI Pipeline',
  'on: [push]',
  'jobs:',
  '  lint:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - run: |',
  '          # fake YAML inside run block must be ignored',
  '          services:',
  '          needs: fake_job',
  '  build:',
  '    name: Build App',
  '    runs-on: ubuntu-latest',
  '    needs: lint',
  '    steps:',
  '      - run: echo ok',
  '  deploy:',
  '    runs-on: self-hosted',
  '    needs:',
  '    - lint',
  '    - build',
  '    if: always()',
  '    steps:',
  '      - run: echo ship'
].join('\n');
const ghaObs = JSON.parse(cli(['observe','-'], ghaYaml));
assert.equal(ghaObs.sourceFormat, 'github-actions');
assert.equal(ghaObs.name, 'CI Pipeline');
assert.deepEqual(ghaObs.targets, ['deploy']);
assert.equal(ghaObs.faults.length, 3);
assert(!ghaObs.faults.includes('fake_job'));

const inlineCompose = 'services:\n  db: { image: pg, networks: [net1] }\n  api: { image: app, depends_on: [db], networks: [net1] }\n';
const inlineObs = JSON.parse(cli(['observe','-'], inlineCompose));
assert.equal(inlineObs.sourceFormat, 'docker-compose');
assert.deepEqual(inlineObs.targets, ['api']);
assert.equal(inlineObs.faults.length, 2);

// Regression tests for reviewer-caught YAML edge cases: tabs, property-level flow maps, anchors/aliases, empty maps
const tabAndFlowCompose = [
  'services:',
  '\tdb:',
  '\t\timage: pg',
  '\t\tnetworks: { backend: {} }',
  '\tcache:',
  '\t\timage: redis',
  '\t\tdepends_on: {}',
  '\t\tnetworks: { backend: {} }',
  '\tapi:',
  '\t\tdepends_on: { db: { condition: service_healthy }, cache: {} }',
  '\t\tnetworks: { frontend: {}, backend: {} }',
  '\tworker:',
  '\t\tdepends_on: &base_deps',
  '\t\t\t- db',
  '\tjob:',
  '\t\tdepends_on: *base_deps'
].join('\n');
const SC = require('./scanner.js');
const tabFlowParsed = SC.parseConfigYAML(tabAndFlowCompose);
assert.equal(tabFlowParsed.kind, 'docker-compose');
assert.equal(tabFlowParsed.graph.nodes.length, 5);
assert(!tabFlowParsed.graph.nodes.some(n => /[{}:&*]/.test(n.id)), 'YAML flow map / anchor / alias leaked into node IDs');
const apiNode = tabFlowParsed.graph.nodes.find(n => n.id === 'api');
assert.deepEqual(apiNode.deps.slice().sort(), ['cache', 'db']);
const workerNode = tabFlowParsed.graph.nodes.find(n => n.id === 'worker');
assert.deepEqual(workerNode.deps, ['db']);
const tabFlowAudit = JSON.parse(cli(['dsl','-'], tabAndFlowCompose));
assert.equal(tabFlowAudit.sourceFormat, 'docker-compose');
assert.equal(tabFlowAudit.metrics.nodes, 5);
assert.equal(tabFlowAudit.metrics.edges, 3);
assert(Array.isArray(tabFlowAudit.warnings) && tabFlowAudit.warnings.length === 1, 'alias *base_deps must emit YAML reuse warning');
assert.match(tabFlowAudit.warnings[0], /docker compose config > full\.yml/);
assert.match(tabFlowAudit.plainReport, /docker compose config > full\.yml/);

// Regression: Sentry-style <<: *defaults merge warning + CLI/MCP propagation
const sentryStyle = [
  'x-sentry-defaults: &sentry_defaults',
  '  depends_on:',
  '    - kafka',
  'services:',
  '  kafka:',
  '    image: kafka',
  '  web:',
  '    <<: *sentry_defaults',
  '  worker:',
  '    extends: web'
].join('\n');
const sentryObs = JSON.parse(cli(['observe','-'], sentryStyle));
assert.equal(sentryObs.sourceFormat, 'docker-compose');
assert(Array.isArray(sentryObs.warnings) && sentryObs.warnings.length === 1);
assert.match(sentryObs.plainReport, /docker compose config > full\.yml/);
const sentryObsEn = JSON.parse(cli(['observe','-','--lang','acad'], sentryStyle));
assert.match(sentryObsEn.plainReport, /docker compose config > full\.yml/);

// Regression: --ok entry --suspect upstream yields empty prioritized + actionable hint, while --suspect entry --suspect upstream ranks upstream first
const okEntrySuspect = JSON.parse(cli(['observe','-','--ok','gateway','--suspect','api'], composeYaml));
assert.deepEqual(okEntrySuspect.match.matches, [null]);
assert.equal(okEntrySuspect.match.prioritized.length, 0);
assert.match(okEntrySuspect.plainReport, /改用 --suspect/);
const okEntrySuspectEn = JSON.parse(cli(['observe','-','--ok','gateway','--suspect','api','--lang','acad'], composeYaml));
assert.match(okEntrySuspectEn.plainReport, /--suspect instead of --ok/);
const bothSuspect = JSON.parse(cli(['observe','-','--suspect','gateway','--suspect','api'], composeYaml));
assert(bothSuspect.match.prioritized.length >= 3);
assert.equal(bothSuspect.match.prioritized[0].explained, 2);

// Regression: Dify-style depends_on required: false for unenabled optional services (block + flow map)
const difyStyle = [
  'services:',
  '  db:',
  '    image: postgres',
  '  redis:',
  '    image: redis',
  '  api:',
  '    depends_on:',
  '      db:',
  '        condition: service_healthy',
  '      redis:',
  '        condition: service_started',
  '        required: false',
  '      weaviate:',
  '        condition: service_started',
  '        required: false',
  '      qdrant: { condition: service_started, required: false }',
  '  worker:',
  '    depends_on: { db: {}, milvus: { required: false } }'
].join('\n');
const difyParsed = SC.parseConfigYAML(difyStyle, 'docker-compose.yml');
assert.deepEqual(difyParsed.graph.nodes.map(n => n.id).sort(), ['api', 'db', 'redis', 'worker']);
assert.deepEqual(difyParsed.graph.nodes.find(n => n.id === 'api').deps.slice().sort(), ['db', 'redis']);
assert.deepEqual(difyParsed.graph.nodes.find(n => n.id === 'worker').deps, ['db']);
assert.equal(difyParsed.stats.edges, 3);

// Verify Web UI YAML paste detection & auto-convert
const appJs = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
assert(/!\s*\/<-|←|<—|⇐|~>\/\.test\(raw\)\s*&&\s*SC\.looksLikeConfigYAML/.test(appJs),
  'app.js onDslInput must detect pasted YAML without requiring DSL parse errors');
assert(/yp\.stats\.edges\s*>\s*0\s*\|\|\s*yp\.graph\.nodes\.length\s*>=\s*2/.test(appJs),
  'app.js onDslInput must auto-convert pasted multi-node/edge YAML immediately');

for (const args of [{},{dsl,path:'.'},{dsl,budget:-1},{dsl,budget:5000001},{dsl,topK:-1},{dsl,topK:251},{dsl,pinned:['x']},
    {dsl,pinned:'主站'},{dsl,suspect:['x']},{dsl,readings:[{id:'主站',ok:true}],suspect:['主站']},
    {dsl:'A <- B\nbroken <- '},{dsl,readings:[{id:'主站',ok:1}]}]) {
  assert.equal(CLI.handleRpc(request(args)).result.isError,true);
}
console.log('PASS CLI + MCP single-fault observation');
