/* Run with node observe.test.js. The oracle below independently enumerates
 * probe subsets and compares whole readout partitions, without a pair cover. */
'use strict';
const assert=require('node:assert/strict');
const E=require('./engine.js'), S=require('./scanner.js'), P=require('./presets.js');
const O=require('./observe.js');
const graph=nodes=>E.compile({nodes});
let checks=0, exhaustive=0;

function test(c,pinned=[],brute=true) {
  const saved=JSON.stringify(c);
  const r=O.analyze(c,{pinned});
  assert.equal(JSON.stringify(c),saved,'query changed the compiled graph');
  assert.equal(r.status,'exact');
  assert.equal(r.lower,r.upper);
  assert.equal(r.recommended.length,r.upper);
  assert.equal(new Set(r.recommended).size,r.upper);
  const real=c.g.nodes.filter((n,i)=>!n.virtual&&!c.dormant[i]).map(n=>n.id);
  const targets=c.targets.map(i=>c.g.nodes[i].id);
  const extra=real.filter(id=>!targets.includes(id));
  assert.deepEqual(r.faults,real);
  assert.deepEqual(r.targets,targets);
  assert.deepEqual(r.candidates,extra);
  assert.deepEqual(r.pinned,extra.filter(id=>pinned.includes(id)));
  const universe=[null,...real];
  const cases=universe.map(id=>E.simulate(c,id===null?[]:[id]).status);
  const available=(i,id)=>cases[i][id]==='ok';
  const all=targets.concat(extra), paid=targets.concat(r.pinned);
  const options=extra.filter(id=>!pinned.includes(id));
  assert(r.recommended.every(id=>options.includes(id)));
  const plan=paid.concat(r.recommended);
  function key(i,ids) { return ids.map(id=>Number(available(i,id))).join(''); }
  const groups=ids=>{
    const g=new Map();
    for (let i=0;i<universe.length;i++) {
      const k=key(i,ids);
      if (!g.has(k)) g.set(k,[]);
      g.get(k).push(universe[i]);
    }
    return Array.from(g.values());
  };
  for (const [ids,q] of [[targets,r.before],[paid,r.current],[plan,r.after]]) {
    const set=groups(ids);
    assert.equal(q.classes,set.length);
    assert.deepEqual(q.hidden,set[0].slice(1));
    assert.equal(q.unique,set.filter(x=>x.length===1&&x[0]!==null).length);
    assert.equal(q.largest,Math.max(...set.map(x=>x.length)));
    assert.equal(q.ambiguousPairs,set.reduce((n,a)=>n+a.length*(a.length-1)/2,0));
    assert.deepEqual(q.groups,set.filter(x=>x.length>1).sort((a,b)=>b.length-a.length));
  }
  assert.deepEqual(groups(plan),groups(all));
  for (const [i,w] of r.witnesses.entries()) {
    assert.equal(w.id,r.recommended[i]);
    const a=universe.indexOf(w.a), b=universe.indexOf(w.b);
    assert(a>=0&&b>=0);
    const differing=ids=>ids.filter(id=>available(a,id)!==available(b,id));
    assert.deepEqual(differing(plan),[w.id]);
    assert.equal(w.forced,differing(all).length===1);
    assert.equal(available(a,w.id),w.aOk);
    assert.equal(available(b,w.id),w.bOk);
  }
  if (brute) {
    assert(options.length<=10);
    const required=groups(all).length;
    let opt=Infinity;
    for (let mask=0;mask<1<<options.length;mask++) {
      const ids=options.filter((_,j)=>mask&(1<<j));
      if (ids.length<opt&&groups(paid.concat(ids)).length===required) opt=ids.length;
    }
    assert.equal(r.upper,opt);
    const limited=O.analyze(c,{pinned,budget:0});
    assert(limited.lower<=opt&&opt<=limited.upper);
    assert.deepEqual(groups(paid.concat(limited.recommended)),groups(all));
    exhaustive++;
  }
  for (const [i,id] of universe.entries()) {
    assert.deepEqual(O.readout(c,id,all),all.map(x=>available(i,x)));
    const seen=[];
    // Simulate a full interactive diagnosis, checking each suggestion.
    for (let step=0;step<=all.length;step++) {
      const q=O.match(c,r,seen);
      const still=universe.filter((_,j)=>seen.every(s=>available(j,s.id)===s.ok));
      assert.equal(q.status,'exact');
      assert.deepEqual(q.matches,still);
      const k=ids=>ids.map(x=>{
        const yes=still.filter(t=>available(universe.indexOf(t),x)).length;
        return {id:x,yes,no:still.length-yes,pinned:paid.includes(x)};
      }).filter(p=>p.yes&&p.no)
        .sort((a,b)=>Math.abs(a.yes-a.no)-Math.abs(b.yes-b.no));
      assert.deepEqual(q.next,k(paid)[0]||k(options)[0]||null);
      if (!q.next) { assert.deepEqual(still,groups(all).find(g=>g.includes(id)));break; }
      assert(!seen.some(x=>x.id===q.next.id));
      seen.push({id:q.next.id,ok:available(i,q.next.id)});
    }
  }
  checks++;
  return r;
}

// All 120 topologically ordered four-node DAGs (unary gates counted once).
let dags=0;
function dag(nodes) {
  const i=nodes.length;
  if (i===4) {
    const c=graph(nodes);
    test(c);
    test(c,['0','0']);
    dags++;
    return;
  }
  for (let k=0;k<1<<i;k++) {
    const deps=nodes.filter((_,j)=>k&(1<<j)).map(n=>n.id);
    for (const gate of deps.length<2?['and']:['and','or'])
      dag(nodes.concat({id:String(i),deps,gate,target:i===3}));
  }
}
dag([]);
assert.equal(dags,120);

// Reproducible cyclic, virtual, disconnected, multi-target and override cases.
let seed=20261228;
function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
for (let t=0;t<240;t++) {
  const ids=['__proto__','constructor','', 'A|B', '甲','乙','X','Y','other'].slice(0,3+t%7);
  const c=graph(ids.map((id,i)=>({
    id, deps:ids.filter(x=>x!==id&&rand()<0.29), gate:rand()<.5?'or':'and',
    target:!i||rand()<.18, virtual:i>0&&rand()<.14,
    overrides:ids.filter(x=>x!==id&&x!=='__proto__'&&rand()<0.035)
  })));
  const p=O.inspect(c).candidates.filter(()=>rand()<0.27);
  test(c,p);
}

// Three coupled causes remain indistinguishable even with every allowed bit.
const cycle=graph([{id:'a',deps:['b']},{id:'b',deps:['a']},{id:'c',target:true,deps:['a']}]);
const cr=test(cycle);
assert.deepEqual(cr.after.groups,[['a','b']]);
assert.equal(cr.after.unique,1);
const pair=graph([{id:'a'},{id:'b'},{id:'or',target:true,gate:'or',deps:['a','b']}]);
const pr=test(pair);
assert.deepEqual(pr.before.hidden,['a','b']);
assert.equal(pr.upper,2);
assert(pr.witnesses.every(w=>w.forced));
assert.deepEqual(O.match(pair,pr,[{id:'a',ok:false},{id:'b',ok:false}]),{status:'exact',matches:[],next:null});
assert.equal(O.match(pair,pr,[{id:'a',ok:false},{id:'a',ok:false}]).reason,'readings');
assert.equal(O.match(pair,pr,[{id:'fake',ok:false}]).reason,'readings');
assert.equal(O.match(pair,pr,[{id:'a',ok:0}]).reason,'readings');
assert.equal(O.match(pair,{...pr},[]).reason,'stale');
assert.equal(O.match(cycle,pr,[]).reason,'stale');
assert.equal(O.readout(pair,'ghost',['a']),null);
assert.equal(O.readout(pair,null,['ghost']),null);
const paradox=graph([{id:'a',deps:['b'],overrides:['b']},{id:'b'},{id:'t',target:true,deps:['a']}]);
assert.deepEqual(test(paradox).paradox,['b']);
assert.equal(O.readout(paradox,'b',['a']),null);
assert.equal(O.readout(paradox,'a',['b']),null);
assert.equal(test(graph([{id:'virtual',target:true,virtual:true}])).faults.length,0);
assert.equal(O.analyze(null).reason,'input');
assert.equal(O.analyze(pair,{budget:-1}).reason,'input');
assert.equal(O.analyze(pair,{budget:O.MAX_BUDGET+1}).reason,'input');
assert.equal(O.analyze(pair,{pinned:['or']}).reason,'pinned');
assert.equal(O.analyze(pair,{pinned:['unknown']}).reason,'pinned');
assert.equal(O.analyze(pair,{pinned:'a'}).reason,'pinned');
assert.equal(O.analyze(graph([])).reason,'targets');
const many=Array.from({length:251},(_,i)=>String(i));
assert.equal(O.analyze(graph(many.map(id=>({id})))).reason,'size');
assert.equal(O.analyze(graph(many.slice(0,200).map((id,i)=>({id,target:i===0,
  overrides:i===0?many.slice(1,150):[]})))).reason,'override-cost');

// A genuine branch-and-bound gap: the initial packing bound is not enough.
const roots=['a','b','c','d','e'];
const hard=graph(roots.map(id=>({id})).concat({id:'v',target:true,virtual:true,deps:roots}));
const h=O.analyze(hard,{budget:0});
assert.deepEqual([h.status,h.reason,h.lower,h.upper],['bounded','budget',3,4]);
assert.equal(test(hard).lower,4);

// A second gap in which the exact solver must improve the greedy cover.
// Every root failure knocks out v (so also all t_*). Probe failures by
// themselves have distinct signatures t_*. Extra bits must split five roots.
const probes=[14,10,12,16].map((mask,j)=>({id:'d'+j,deps:roots.filter((_,i)=>mask&(1<<i))}));
const better=graph(roots.map(id=>({id})).concat(probes,
  {id:'v',target:true,virtual:true,deps:roots},
  probes.map(p=>({id:'t_'+p.id,target:true,virtual:true,deps:['v',p.id]}))));
const greedy=O.analyze(better,{budget:0});
assert.deepEqual([greedy.status,greedy.lower,greedy.upper],['bounded',3,4]);
assert.equal(test(better).upper,3);
for (let budget=1;budget<100;budget++) {
  const r=O.analyze(better,{budget});
  assert(r.used<=budget&&r.lower<=3&&r.upper>=3);
  assert.equal(r.status==='exact',r.upper===3);
}

// Regression samples on the packaged presets. All use the actual parser.
let samples=0;
for (const preset of P) for (const [i,v] of preset.views.entries()) {
  const c=E.compile(S.parseDSL(v.dsl).graph);
  const q=test(c,[],O.inspect(c).candidates.length<=10);
  if (preset.id==='workflow' && i===1) {
    assert.deepEqual([q.before.hidden.length,q.before.unique,q.after.unique,q.upper],[5,1,18,14]);
    assert.equal(q.stepwise.max,4);
    assert(Math.abs(q.stepwise.avg-16/6)<1e-3);
    const b1=O.budgetPlan(c,q,1), b2=O.budgetPlan(c,q,2), b3=O.budgetPlan(c,q,3);
    assert.equal(b1.status,'exact'); assert.equal(b1.after.largest,6); assert.equal(b1.stepwiseAfter.max,3);
    assert.equal(b2.status,'exact'); assert.equal(b2.after.largest,5); assert.equal(b2.stepwiseAfter.max,3);
    assert.equal(b3.status,'exact'); assert.equal(b3.after.largest,4); assert.equal(b3.stepwiseAfter.max,2);
    assert.equal(O.budgetPlan(c,q,0).probes.length,0);
    assert.equal(O.budgetPlan(c,q,99).k,14);
    assert.equal(O.budgetPlan(c,q,-1).status,'unsupported');
    const d=O.match(c,q,q.targets.map(id=>({id,ok:true})));
    assert.deepEqual(d.next,{id:'24h自动热修',yes:4,no:2,pinned:false});
  }
  if (preset.id==='mixed') assert.deepEqual(q.after.groups,[['auth.js','session.js','user.js']]);
  samples++;
}
assert.equal(samples,8);

// v1.11.0: suspect / degraded soft-focus never hard-eliminates and bisects top suspects first.
{
  const chain=E.compile(S.parseDSL('web <- api [target]\napi <- db\nmetrics <- db [target]').graph);
  const plan=O.analyze(chain,{pinned:['api']});
  const m=O.match(chain,plan,[],{suspect:['api']});
  assert.equal(m.status,'exact');
  assert.equal(m.matches.length,5); // null + 4 faults, none hard-eliminated
  assert.deepEqual(m.prioritized.map(x=>x.id).sort(),['api','db']);
  assert.deepEqual(m.otherMatches.slice().sort(),['metrics','web',null].sort());
  assert.equal(m.next.focus,true);
  assert.equal(m.next.id,'metrics'); // pinned target splits db vs api (1/1) before unpinned db
  assert.equal(O.match(chain,plan,[{id:'api',ok:true}],{suspect:['api']}).status,'unsupported');
  assert.equal(O.match(chain,plan,[],{suspect:['api','api']}).status,'unsupported');
  assert.equal(O.match(chain,plan,[],{suspect:['nonexistent']}).status,'unsupported');
}
console.log('PASS observe:',checks,'graphs / pin sets,',exhaustive,'subset searches,',samples,'preset views');
