/* Logic Auditor · fixed probes for single-fault diagnosis.
 * The readout is availability only. "removed" and "dead" MUST look identical.
 * Given targets + pinned probes, cover the pairs still distinguishable by some
 * additional probe. Equal complete rows remain explicitly indistinguishable.
 */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.LAEngine;
  const MAX_N = 250, MAX_BUDGET = 5000000, DEFAULT_BUDGET = 1000000;

  // Faults include real terminal targets. This is not the protected-target
  // attack universe of W(k). Dormant rules still participate in propagation.
  function inspect(c) {
    if (!E || !c || !c.g || !Array.isArray(c.g.nodes) || c.N !== c.g.nodes.length ||
        !Array.isArray(c.targets) || !Array.isArray(c.dormantList) || !c.isTarget || !c.dormant)
      return { status:'unsupported', reason:'input' };
    if (c.N > MAX_N) return { status:'unsupported', reason:'size' };
    if (!c.T) return { status:'unsupported', reason:'targets' };
    const faults = [], candidates = [], excluded = { virtual:[], dormant:[] };
    let overrides = 0;
    c.g.nodes.forEach((n,i) => {
      if (n.virtual) excluded.virtual.push(n.id);
      if (c.dormant[i]) excluded.dormant.push(n.id);
      if (!n.virtual && !c.dormant[i]) {
        faults.push(n.id);
        if (!c.isTarget[i]) candidates.push(n.id);
      }
      overrides += n.overrides.length;
    });
    // Bound repeated override passes separately from the search budget.
    const d = c.dormantList.length;
    if (d && (faults.length+1)*(d+1)*(d+1)*(c.N+c.E+overrides+1) > 30000000)
      return { status:'unsupported', reason:'override-cost' };
    return { status:'ready', targets:c.targets.map(i => c.g.nodes[i].id), faults, candidates, excluded };
  }

  // Keep engine scratch buffers on a private view; do not perturb a live graph.
  function privateView(c) {
    return Object.assign({}, c, { awake:new Uint8Array(c.N), locked:new Uint8Array(c.N) });
  }
  function readout(c, fault, ids) {
    const meta = inspect(c);
    if (meta.status !== 'ready' || !Array.isArray(ids) ||
        (fault !== null && !meta.faults.includes(fault))) return null;
    const permitted = new Set(meta.targets.concat(meta.candidates));
    for (const id of ids) if (!permitted.has(id)) return null;
    const state = E.simulate(privateView(c),fault === null ? [] : [fault]).status;
    return ids.map(id => state[id] === 'ok');
  }

  function partition(rows, columns) {
    const groups = new Map();
    for (const row of rows) {
      let key = '';
      for (const i of columns) key += row.bits[i];
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    return Array.from(groups.values());
  }

  function summary(parts) {
    let hidden = [], unique = 0, largest = 0, ambiguousPairs = 0;
    const groups = [];
    for (const part of parts) {
      const m = part.length;
      largest = Math.max(largest,m);
      ambiguousPairs += m*(m-1)/2;
      if (m === 1) {
        if (part[0].id !== null) unique++;
      } else {
        const ids = part.map(r => r.id);
        if (ids[0] === null) hidden = ids.slice(1);
        groups.push(ids);
      }
    }
    groups.sort((a,b) => b.length-a.length);
    return { classes:parts.length, unique, hidden, groups, largest, ambiguousPairs };
  }

  function solve(parts, optional, offset, budget) {
    const n = optional.length;
    let pairs = [];
    let info = 0;
    // Each row here represents one distinct complete signature. Within a
    // current class of m such rows, at least ceil(log2 m) new bits are needed.
    const diff = new Uint8Array(n);
    for (const block of parts) {
      info = Math.max(info,Math.ceil(Math.log2(block.length)));
      for (let i=0; i<block.length; ++i) for (let j=0; j<i; ++j) {
        const a=block[j], b=block[i];
        let k=0;
        for (let x=0; x<n; ++x)
          if (a.bits[offset+x] !== b.bits[offset+x]) diff[k++]=x;
        pairs.push({a,b,options:diff.slice(0,k)});
      }
    }
    pairs.sort((p,q) => p.options.length-q.options.length);
    let work=0, stopped=false;
    // A packing of disjoint difference sets is a lower bound. So is the
    // number of uncovered pairs divided by the maximum gain of one bit.
    function bounds(todo) {
      const used = new Uint8Array(n), gain = new Uint32Array(n);
      let packing = 0, top = 0;
      for (const pair of todo) {
        const list = pair.options;
        let disjoint = true;
        for (let j=0;j<list.length;++j) {
          const x = list[j];
          if (used[x]) disjoint=false;
          gain[x]++;
        }
        if (disjoint) {
          packing++;
          for (let j=0;j<list.length;++j) used[list[j]]=1;
        }
      }
      for (let x=0;x<n;++x) if (gain[x]>gain[top]) top=x;
      return { gain, top, lower:todo.length ? Math.max(packing,Math.ceil(todo.length/gain[top])) : 0 };
    }
    // Singleton differences force the corresponding probe in every cover.
    // Strip those probes and all pairs they distinguish before searching.
    const forced=new Map();
    for (const p of pairs) {
      if (p.options.length>1) break;
      const x=p.options[0];
      if (!forced.has(x)) forced.set(x,p);
    }
    if (forced.size) pairs=pairs.filter(p => !p.options.some(x=>forced.has(x)));
    const initial=bounds(pairs), lower=Math.max(info-forced.size,initial.lower);
    // Greedy cover. Decrement gains only once per newly covered pair.
    const gain=initial.gain.slice(), picked=new Uint8Array(n);
    let uncovered=pairs, best=[];
    while (uncovered.length) {
      let top=0;
      for (let x=0;x<n;x++) if (gain[x]>gain[top]) top=x;
      best.push(top);
      uncovered=uncovered.filter(p => {
        if (p.a.bits[offset+top]===p.b.bits[offset+top]) return true;
        for (const y of p.options) gain[y]--;
        return false;
      });
    }
    const allHit = p => p.options.some(x => picked[x]);
    function pruneRedundant() {
      picked.fill(0);
      for (const x of best) picked[x]=1;
      for (let i=best.length-1;i>=0;--i) {
        const x=best[i];
        picked[x]=0;
        if (pairs.every(allHit)) best.splice(i,1);
        else picked[x]=1;
      }
    }
    pruneRedundant();

    // Any completion must choose a column in the shortest remaining
    // difference set. On interruption retain the root lower bound.
    const path=[];
    function branch(todo) {
      if (!todo.length) {
        if (path.length < best.length) best=path.slice();
        return;
      }
      if (path.length+1>=best.length || best.length===lower) return;
      for (const p of todo) {
        if (work+p.options.length>budget) { stopped=true; return; }
        work+=p.options.length;
      }
      const b=bounds(todo);
      if (path.length+b.lower>=best.length) return;
      const choices=Array.from(todo[0].options).sort((x,y)=>b.gain[y]-b.gain[x]);
      for (const x of choices) {
        if (stopped || best.length===lower || path.length+b.lower>=best.length) break;
        path.push(x);
        branch(todo.filter(p => p.a.bits[offset+x]===p.b.bits[offset+x]));
        path.pop();
      }
    }
    if (best.length>lower) branch(pairs);
    // A partial search may have found a better but not yet minimal solution.
    pruneRedundant();
    const selected=Array.from(forced.keys()).concat(best);
    const witnesses = selected.map(x => {
      picked[x]=0;
      const p=forced.get(x)||pairs.find(e=>!allHit(e));
      picked[x]=1;
      return { id:optional[x], a:p.a.id, b:p.b.id, aOk:!!p.a.bits[offset+x], bOk:!!p.b.bits[offset+x],
        forced:p.options.length===1 };
    });
    const exact = !stopped || lower===best.length;
    return { status:exact?'exact':'bounded', reason:exact?'':'budget', used:work,
      recommended:selected.map(x=>optional[x]), lower:exact?selected.length:lower+forced.size, upper:selected.length, witnesses };
  }

  // The diagnostic matcher must use exactly the same counterfactual rows
  // as the view that produced the report. Do not serialize or expose them.
  const sessions=new WeakMap();
  function graphKey(c) {
    return JSON.stringify([c.targets,c.g.nodes.map(n=>[n.id,n.gate,n.deps,n.overrides,n.virtual,n.target])]);
  }
  function match(c,result,readings,options) {
    const session=sessions.get(result);
    if (!session || session.graph!==c || graphKey(c)!==session.key)
      return { status:'unsupported', reason:'stale' };
    const { rows, ids, offset }=session;
    const invalid={status:'unsupported',reason:'readings'};
    if (!Array.isArray(readings) || readings.length>ids.length) return invalid;
    if (options!==undefined && options!==null && (typeof options!=='object' || Array.isArray(options)))
      return invalid;
    const seen=new Set();
    let remaining=rows;
    for (const r of readings) {
      if (!r || typeof r!=='object' || typeof r.ok!=='boolean') return invalid;
      const j=ids.indexOf(r.id);
      if (j<0 || seen.has(j)) return invalid;
      seen.add(j);
      remaining=remaining.filter(row=>!!row.bits[j]===r.ok);
    }
    const suspectList=options && options.suspect!==undefined ? options.suspect : [];
    if (!Array.isArray(suspectList) || suspectList.length>ids.length) return invalid;
    const suspectCols=[], suspectSeen=new Set();
    for (const id of suspectList) {
      if (typeof id!=='string') return invalid;
      const j=ids.indexOf(id);
      if (j<0 || seen.has(j) || suspectSeen.has(j)) return invalid;
      suspectSeen.add(j);
      suspectCols.push(j);
    }
    function selectOn(subset,lo,hi) {
      if (subset.length<=1) return null;
      let next=null, worst=subset.length;
      for (let j=lo;j<hi;j++) {
        if (seen.has(j)) continue;
        let yes=0;
        for (const row of subset) yes+=row.bits[j];
        const no=subset.length-yes, size=Math.max(yes,no);
        if (size<worst) {
          worst=size;
          next={col:j,id:ids[j],yes,no,pinned:j<offset};
        }
      }
      return next;
    }
    function pickNext(subset) {
      return selectOn(subset,0,offset)||selectOn(subset,offset,ids.length);
    }
    if (!suspectCols.length) {
      // Minimize the worst remaining count for this one step, preferring
      // existing measurements. This does not claim a globally optimal tree.
      const picked=pickNext(remaining);
      const next=picked ? {id:picked.id,yes:picked.yes,no:picked.no,pinned:picked.pinned} : null;
      return { status:'exact', matches:remaining.map(row=>row.id), next };
    }
    // Suspect/degraded nodes never hard-eliminate scenarios; they rank
    // compatible scenarios by how many suspect nodes each fault explains,
    // and focus next-probe bisection on the highest-explaining tier first.
    const scored=remaining.map(row => {
      let hits=0;
      for (const j of suspectCols) if (!row.bits[j]) hits++;
      return { row, hits };
    });
    let maxHits=0;
    for (const s of scored) if (s.hits>maxHits) maxHits=s.hits;
    const prioritized=scored.filter(s=>s.hits>0).sort((a,b)=>b.hits-a.hits);
    const otherMatches=scored.filter(s=>s.hits===0).map(s=>s.row.id);
    const topRows=maxHits>0 ? scored.filter(s=>s.hits===maxHits).map(s=>s.row) : [];
    const prioRows=prioritized.map(s=>s.row);
    let focusPick=null, focused=false;
    if (topRows.length>=2) { focusPick=pickNext(topRows); focused=!!focusPick; }
    if (!focusPick && prioRows.length>=2) { focusPick=pickNext(prioRows); focused=!!focusPick; }
    const picked=focusPick || pickNext(remaining);
    let next=null;
    if (picked) {
      let allYes=0;
      for (const row of remaining) allYes+=row.bits[picked.col];
      const allNo=remaining.length-allYes;
      next={id:picked.id,yes:allYes,no:allNo,pinned:picked.pinned};
      if (focused) {
        next.focus=true;
        next.focusYes=picked.yes;
        next.focusNo=picked.no;
      }
    }
    return {
      status:'exact',
      matches:remaining.map(row=>row.id),
      suspect:suspectCols.map(j=>ids[j]),
      prioritized:prioritized.map(s=>({id:s.row.id,explained:s.hits,total:suspectCols.length})),
      otherMatches,
      next
    };
  }

  // Simulate the exact one-step minimax policy of match() starting from
  // activeCols (targets + pinned) and querying optionalCols on demand.
  function stepwiseStats(rows, activeCols, optionalCols) {
    let maxSteps = 0, faultSteps = 0, faultCount = 0;
    const used = new Uint8Array(optionalCols.length);
    function walk(subset, depth) {
      let bestIdx = -1, worst = subset.length;
      if (subset.length > 1) {
        for (let i = 0; i < optionalCols.length; i++) {
          if (used[i]) continue;
          const col = optionalCols[i];
          let yes = 0;
          for (let r = 0; r < subset.length; r++) yes += subset[r].bits[col];
          const no = subset.length - yes, size = yes > no ? yes : no;
          if (size < worst) { worst = size; bestIdx = i; }
        }
      }
      if (bestIdx < 0) {
        for (let r = 0; r < subset.length; r++) {
          if (subset[r].id !== null) {
            faultCount++;
            faultSteps += depth;
            if (depth > maxSteps) maxSteps = depth;
          }
        }
        return;
      }
      const col = optionalCols[bestIdx], yesRows = [], noRows = [];
      for (let r = 0; r < subset.length; r++) {
        if (subset[r].bits[col]) yesRows.push(subset[r]); else noRows.push(subset[r]);
      }
      used[bestIdx] = 1;
      walk(yesRows, depth + 1);
      walk(noRows, depth + 1);
      used[bestIdx] = 0;
    }
    for (const block of partition(rows, activeCols)) walk(block, 0);
    return {
      max: maxSteps,
      avg: faultCount ? Number((faultSteps / faultCount).toFixed(4)) : 0,
      totalFaults: faultCount,
      policy: 'minimax-1step'
    };
  }

  function betterPartition(a, b) {
    if (!b) return true;
    if (a.largest !== b.largest) return a.largest < b.largest;
    if (a.ambiguousPairs !== b.ambiguousPairs) return a.ambiguousPairs < b.ambiguousPairs;
    if (a.unique !== b.unique) return a.unique > b.unique;
    if (a.hidden.length !== b.hidden.length) return a.hidden.length < b.hidden.length;
    return false;
  }

  // Pick the most cost-effective subset of k additional probes minimizing the
  // largest ambiguous group first, then ambiguous pairs, unique faults, hidden.
  function budgetPlan(c, result, k) {
    const session = sessions.get(result);
    if (!session || session.graph !== c || graphKey(c) !== session.key)
      return { status: 'unsupported', reason: 'stale' };
    if (!Number.isInteger(k) || k < 0) return { status: 'unsupported', reason: 'input' };
    const { rows, ids, offset } = session;
    const active = ids.map((_, i) => i).slice(0, offset);
    const optionalCols = ids.map((_, i) => i).slice(offset);
    const cap = Math.min(k, result.upper);
    if (cap === 0) {
      return {
        status: 'exact', k: 0, requested: k, probes: [],
        before: result.current, after: result.current,
        stepwiseBefore: result.stepwise, stepwiseAfter: result.stepwise
      };
    }
    if (k >= result.upper) {
      const recCols = result.recommended.map(id => ids.indexOf(id));
      const remCols = optionalCols.filter(j => !recCols.includes(j));
      return {
        status: result.status === 'exact' ? 'exact' : 'heuristic',
        k: result.upper, requested: k, probes: result.recommended.slice(),
        before: result.current, after: result.after,
        stepwiseBefore: result.stepwise,
        stepwiseAfter: stepwiseStats(rows, active.concat(recCols), remCols)
      };
    }
    const m = optionalCols.length;
    const evalCols = cols => summary(partition(rows, active.concat(cols)));
    let bestCols = null, bestSum = null, exact = false;
    if (cap === 1) {
      exact = true;
      for (let i = 0; i < m; i++) {
        const cols = [optionalCols[i]], s = evalCols(cols);
        if (betterPartition(s, bestSum)) { bestSum = s; bestCols = cols; }
      }
    } else if (cap === 2 && m <= 60) {
      exact = true;
      for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
        const cols = [optionalCols[i], optionalCols[j]], s = evalCols(cols);
        if (betterPartition(s, bestSum)) { bestSum = s; bestCols = cols; }
      }
    } else if (cap === 3 && m <= 25) {
      exact = true;
      for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) for (let t = j + 1; t < m; t++) {
        const cols = [optionalCols[i], optionalCols[j], optionalCols[t]], s = evalCols(cols);
        if (betterPartition(s, bestSum)) { bestSum = s; bestCols = cols; }
      }
    } else {
      const chosen = [], chosenSet = new Set();
      while (chosen.length < cap) {
        let pickCol = -1, pickSum = null;
        for (const col of optionalCols) {
          if (chosenSet.has(col)) continue;
          const s = evalCols(chosen.concat(col));
          if (betterPartition(s, pickSum)) { pickSum = s; pickCol = col; }
        }
        chosen.push(pickCol); chosenSet.add(pickCol); bestSum = pickSum;
      }
      bestCols = chosen;
      for (let pass = 0; pass < 3; pass++) {
        let improved = false;
        for (let idx = 0; idx < bestCols.length; idx++) {
          const oldCol = bestCols[idx];
          for (const cand of optionalCols) {
            if (chosenSet.has(cand)) continue;
            const trial = bestCols.slice(); trial[idx] = cand;
            const s = evalCols(trial);
            if (betterPartition(s, bestSum)) {
              chosenSet.delete(oldCol); chosenSet.add(cand);
              bestCols = trial; bestSum = s; improved = true; break;
            }
          }
          if (improved) break;
        }
        if (!improved) break;
      }
    }
    const pickedSet = new Set(bestCols);
    const remCols = optionalCols.filter(j => !pickedSet.has(j));
    return {
      status: exact ? 'exact' : 'heuristic',
      k: bestCols.length, requested: k,
      probes: bestCols.map(j => ids[j]),
      before: result.current, after: bestSum,
      stepwiseBefore: result.stepwise,
      stepwiseAfter: stepwiseStats(rows, active.concat(bestCols), remCols)
    };
  }

  function analyze(c, options={}) {
    const meta=inspect(c);
    if (meta.status!=='ready') return meta;
    if (!options || typeof options!=='object' || Array.isArray(options))
      return {status:'unsupported',reason:'input'};
    const { pinned:requested=[], budget=DEFAULT_BUDGET }=options;
    if (!Number.isInteger(budget) || budget<0 || budget>MAX_BUDGET)
      return {status:'unsupported',reason:'input'};
    if (!Array.isArray(requested) || requested.length>MAX_N)
      return {status:'unsupported',reason:'pinned'};
    const selected=new Set(requested);
    for (const id of selected) if (!meta.candidates.includes(id))
      return {status:'unsupported',reason:'pinned'};
    const pinned=meta.candidates.filter(id=>selected.has(id));
    const optional=meta.candidates.filter(id=>!selected.has(id));
    const ids=meta.targets.concat(pinned,optional), offset=meta.targets.length+pinned.length;
    const graph=privateView(c), paradox=new Set();
    const rows=[null,...meta.faults].map(id => {
      const state=E.simulate(graph,id===null?[]:[id]).status;
      for (const j of graph.dormantList) if (graph.locked[j]) paradox.add(graph.g.nodes[j].id);
      return { id, bits:Uint8Array.from(ids,x=>Number(state[x]==='ok')) };
    });
    const all=ids.map((_,i)=>i), active=all.slice(0,offset), optionalCols=all.slice(offset);
    const complete=partition(rows,all);
    const blocks=partition(complete.map(p=>p[0]),active);
    const plan=solve(blocks,optional,offset,budget);
    const before=summary(partition(rows,all.slice(0,meta.targets.length)));
    const current=summary(partition(rows,active));
    const after=summary(partition(rows,active.concat(plan.recommended.map(x=>ids.indexOf(x)))));
    if (after.classes!==complete.length) throw new Error('Incomplete observation cover');
    const stepwise=stepwiseStats(rows,active,optionalCols);
    const result={...meta,...plan,budget,pinned,before,current,after,stepwise,paradox:Array.from(paradox)};
    sessions.set(result,{graph:c,key:graphKey(c),rows,ids,offset});
    return result;
  }
  const api = { inspect, readout, analyze, match, budgetPlan, MAX_N, MAX_BUDGET, DEFAULT_BUDGET };
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else root.LAObserve=api;
})(typeof window!=='undefined'?window:globalThis);
