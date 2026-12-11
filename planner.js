/* POW's independent planner. Numeric source attribution travels with reference.json. */
(() => {
  'use strict';
  const KEY = 'pow713.planner.v1';
  const resources = { badges: 'Badges', electricity: 'Electricity', zent: 'Zent', wood: 'Wood', food: 'Food', steel: 'Steel', blueprints: 'Blueprints', wrenches: 'Wrenches', tokens: 'Vehicle tokens' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = n => Number(n).toLocaleString('en', {maximumFractionDigits: 0});
  const title = s => s.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const clone = o => JSON.parse(JSON.stringify(o));
  const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fresh = () => ({version: 1, current: {}, inventory: {}, plans: [{id: uid(), name: 'My next upgrades', targets: {}}], selected: null});
  let data, loading, entries = [], byKey = new Map(), store, root, section = 'research', tree = 'hero-training', query = '', changedOnly = false, message = '', storageProblem = '', undo;
  let mountId = 0;
  const current = key => store.current[key] || 0;
  const plan = () => store.plans.find(p => p.id === store.selected) || store.plans[0];
  const target = key => Math.max(current(key), plan().targets[key] || 0);
  const duration = s => s ? `${fmt(Math.floor(s / 86400))}d ${Math.floor(s % 86400 / 3600)}h ${Math.floor(s % 3600 / 60)}m ${Math.floor(s % 60)}s` : '0s';
  function catalogue() {
    entries = [];
    for (const t of data.research) for (const n of t.nodes) entries.push({key: `r:${t.id}:${n.id}`, kind: 'research', group: t.id, name: n.name, max: n.maxLevel, raw: n, tree: t});
    for (const b of data.buildings) entries.push({key: `b:${b.id}`, kind: 'buildings', name: title(b.id), max: b.maxLevel, raw: b});
    entries.push({key: 'v:level', kind: 'vehicle', name: 'Vehicle level', max: data.vehicle_levels.maxLevel, raw: data.vehicle_levels});
    for (const n of data.vehicle_modifications.nodes) entries.push({key: `m:${n.node}`, kind: 'mods', name: `${n.order}. ${n.name}`, max: n.maxLevel, raw: n});
    byKey = new Map(entries.map(e => [e.key, e]));
  }
  function validate(raw) {
    if (!raw || raw.version !== 1 || !Array.isArray(raw.plans) || raw.plans.length < 1 || raw.plans.length > 30) throw Error('This is not a POW Planner backup (1–30 plans required).');
    const levels = obj => {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error('Invalid progress data.');
      const out = {};
      for (const [key, value] of Object.entries(obj)) {
        const e = byKey.get(key);
        if (!e || !Number.isInteger(value) || value < 0 || value > e.max) throw Error('Unknown item or invalid level in backup.');
        out[key] = value;
      }
      return out;
    };
    const out = {version: 1, current: levels(raw.current), inventory: {}, plans: [], selected: null};
    const ids = new Set();
    for (const p of raw.plans) {
      if (!p || typeof p.id !== 'string' || !/^[\w-]{1,80}$/.test(p.id) || ids.has(p.id) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80) throw Error('Invalid or duplicate plan.');
      ids.add(p.id); out.plans.push({id: p.id, name: p.name.trim(), targets: levels(p.targets)});
    }
    if (!raw.inventory || typeof raw.inventory !== 'object' || Array.isArray(raw.inventory)) throw Error('Invalid inventory.');
    for (const [key, value] of Object.entries(raw.inventory)) {
      if (!Object.hasOwn(resources, key) || !Number.isSafeInteger(value) || value < 0 || value > 1e15) throw Error('Invalid inventory amount.');
      out.inventory[key] = value;
    }
    out.selected = ids.has(raw.selected) ? raw.selected : out.plans[0].id;
    return out;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(store)); storageProblem = ''; }
    catch (_) { storageProblem = 'Device storage is unavailable or full. Changes are kept for this session; export a backup before closing.'; }
  }
  function load() {
    if (store) return;
    store = fresh(); store.selected = store.plans[0].id;
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) store = validate(JSON.parse(saved));
    } catch (_) { storageProblem = 'Saved data could not be loaded. Your existing save has not been overwritten. Export this session before leaving.'; }
  }
  function checkpoint() { undo = clone(store); }
  function emptyCost() { return {amounts: {}, missing: new Set(), time: 0, power: 0}; }
  function add(cost, key, value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) cost.missing.add(key);
    else if (key === 'time') cost.time += value;
    else cost.amounts[key] = (cost.amounts[key] || 0) + value;
  }
  function costs(e, from, to) {
    const c = emptyCost(), n = e.raw;
    if (to <= from) return c;
    if (e.kind === 'research') {
      for (let i = from; i < to; i++) {
        for (const [field, key] of [['badgeCost','badges'],['researchTime','time'],['electricity','electricity'],['zent','zent']]) add(c, key, n[field]?.[i]);
      }
    } else if (e.kind === 'buildings') {
      for (let lv = from + 1; lv <= to; lv++) {
        const row = n.costs.find(r => r.level === lv);
        for (const key of ['wood','food','steel','zent','time']) add(c, key, row?.[key]);
      }
      const start = from ? n.costs.find(r => r.level === from)?.power : 0;
      const end = n.costs.find(r => r.level === to)?.power;
      if (typeof start === 'number' && typeof end === 'number') c.power = end - start;
    } else if (e.kind === 'mods') {
      const diff = to - from;
      if (n.currency === 'token') add(c, 'tokens', diff);
      else { add(c, 'blueprints', diff * n.perLevelBlueprint); add(c, 'wrenches', diff * n.perLevelWrench); }
      c.power = diff * n.powerPerLevel;
    } else {
      // Only the first complete upgrade cost has been independently observed.
      // Do not sum the source's ambiguous costPerLevel or cumulativeCost fields.
      if (from === 0 && to === 1) add(c, 'blueprints', 45);
      else c.missing.add('blueprints');
      c.power = (n.levels[to]?.power || 0) - (n.levels[from]?.power || 0);
    }
    return c;
  }
  function total() {
    const out = emptyCost(); out.count = 0;
    for (const e of entries) {
      const a = current(e.key), b = target(e.key);
      if (b === a) continue;
      out.count++;
      const c = costs(e, a, b);
      for (const [key, value] of Object.entries(c.amounts)) add(out, key, value);
      c.missing.forEach(k => out.missing.add(k)); out.time += c.time; out.power += c.power;
    }
    return out;
  }
  function costText(c) {
    const parts = Object.entries(c.amounts).filter(([,v]) => v > 0).map(([k,v]) => `${fmt(v)} ${resources[k]}`);
    if (c.time) parts.push(duration(c.time));
    if (c.power) parts.push(`+${fmt(c.power)} reference power`);
    if (c.missing.size) parts.push(`Unavailable: ${[...c.missing].map(k => resources[k] || k).join(', ')}`);
    return parts.join(' · ') || 'No upgrade selected';
  }
  function requirements(e, lv) {
    const req = [];
    if (!lv) return req;
    if (e.kind === 'research') {
      for (const id of e.raw.parents) {
        const p = byKey.get(`r:${e.group}:${id}`);
        if (p) req.push({key: p.key, level: p.max, conservative: true});
      }
    } else if (e.kind === 'buildings') {
      for (const row of e.raw.costs.filter(r => r.level > current(e.key) && r.level <= lv)) for (const r of row.requires || []) req.push({key: `b:${r.id}`, level: r.level});
    } else if (e.kind === 'mods') {
      const previous = data.vehicle_modifications.nodes.find(n => n.order === e.raw.order - 1);
      if (previous) req.push({key: `m:${previous.node}`, level: previous.maxLevel});
      if (e.raw.needCarLevel) req.push({key: 'v:level', level: e.raw.needCarLevel});
    }
    return req;
  }
  function missingRequirements() {
    const out = new Map();
    for (const e of entries) if (target(e.key) > current(e.key)) for (const r of requirements(e, target(e.key))) if (target(r.key) < r.level) out.set(r.key, {...r, level: Math.max(r.level, out.get(r.key)?.level || 0)});
    return [...out.values()];
  }
  function includeRequirements() {
    checkpoint();
    const raise = (key, lv, visited) => {
      const e = byKey.get(key); if (!e || visited.has(key)) return;
      visited.add(key); plan().targets[key] = Math.max(target(key), Math.min(e.max, lv));
      for (const r of requirements(e, target(key))) raise(r.key, r.level, visited);
      visited.delete(key);
    };
    for (const e of entries) if (target(e.key) > current(e.key)) raise(e.key, target(e.key), new Set());
    save(); message = 'Prerequisites added to this plan. Research parents use their maximum level as a conservative budget; tree unlock gates still need checking.'; render();
  }
  function levelInput(e, side, value) {
    const min = side === 'target' ? current(e.key) : 0;
    return `<label class="planner-field">${side === 'current' ? 'Current' : 'Target'}<input type="number" inputmode="numeric" min="${min}" max="${e.max}" step="1" value="${value}" data-level="${esc(e.key)}" data-side="${side}" aria-label="${esc(e.name)} ${side} level"></label>`;
  }
  function card(e) {
    const a = current(e.key), b = target(e.key), n = e.raw;
    let note = '';
    if (e.kind === 'research') {
      const parents = n.parents.map(id => byKey.get(`r:${e.group}:${id}`)?.name || id);
      if (parents.length) note += `<p class="planner-muted">Parents: ${esc(parents.join(', '))}. Required levels are not supplied.</p>`;
      if (b && n.stats?.length) note += `<p class="planner-muted">${n.stats.map(s => `${esc(s.label)}: ${esc(s.values[b-1] ?? '?')}${s.format === 'percent' ? '%' : ''}`).join(' · ')}</p>`;
    } else if (e.kind === 'buildings') {
      const row = n.costs.find(r => r.level === b);
      if (row?.requiredBuildings) note = `<p class="planner-muted">At target: ${esc(row.requiredBuildings)}</p>`;
    } else if (e.kind === 'mods') note = `<p class="planner-muted">Node ${n.order} · vehicle level ${n.needCarLevel}+ · complete previous node first</p>`;
    else note = '<p class="planner-notice">Blueprint total is verified only for level 0 → 1 (45). Other level ranges show power gains, but their blueprint cost is unavailable. Partial EXP is not included.</p>';
    return `<article class="planner-card"><h3>${esc(e.name)}</h3><span class="planner-count">Maximum ${e.max}</span><div class="planner-levels">${levelInput(e,'current',a)}${levelInput(e,'target',b)}</div>${note}<p class="planner-cost">${esc(costText(costs(e,a,b)))}</p></article>`;
  }
  function filtered() {
    return entries.filter(e => e.kind === section && (section !== 'research' || e.group === tree) && e.name.toLowerCase().includes(query.toLowerCase()) && (!changedOnly || target(e.key) > current(e.key)));
  }
  function rows() {
    const list = filtered();
    return `<div class="planner-count">${list.length} items</div><div class="planner-grid">${list.map(card).join('') || '<p>No items match. Clear the search or turn off Planned only.</p>'}</div>`;
  }
  function summary() {
    const c = total(), missing = missingRequirements();
    return `<button class="link-button" data-action="upgrades">↑ Back to upgrades</button><h2>Your plan</h2><p>${c.count} planned upgrades · base costs</p>${Object.entries(resources).filter(([k]) => c.amounts[k] || c.missing.has(k)).map(([k,label]) => {
      const unknown = c.missing.has(k), have = store.inventory[k], amount = c.amounts[k] || 0;
      return `<div class="planner-total"><span>${label}</span><strong>${unknown ? 'Incomplete' : fmt(amount)}</strong></div><p class="planner-muted">${unknown ? 'A cost is unavailable; inventory shortfall cannot be calculated.' : have === undefined ? 'Inventory unknown' : `Need ${fmt(Math.max(0,amount-have))} more · have ${fmt(have)}`}</p>`;
    }).join('') || '<p class="planner-muted">Set target levels to see the resources you need.</p>'}<div class="planner-total"><span>Base work time</span><strong>${c.missing.has('time') ? 'Incomplete' : duration(c.time)}</strong></div><p class="planner-muted">Summed research and building time, before bonuses. Not elapsed completion time.</p><div class="planner-total"><span>Reference power gain</span><strong>+${fmt(c.power)}</strong></div><p class="planner-muted">Buildings and vehicle only. Not total player or squad power.</p>${missing.length ? `<div class="planner-notice">${missing.length} prerequisite targets need attention.<ul>${missing.slice(0,6).map(r => `<li>${esc(byKey.get(r.key)?.name || r.key)}: level ${r.level}</li>`).join('')}</ul><button class="btn" data-action="requirements">Include prerequisites</button><p>Research parents are budgeted at maximum because exact thresholds are missing. Check tree unlock gates separately.</p></div>` : ''}<details><summary>Resource inventory</summary><p class="planner-muted">Blank means unknown; 0 means none. Shared by all your plans.</p><div class="planner-inventory">${Object.entries(resources).map(([k,label]) => `<label class="planner-field">${label}<input type="number" inputmode="numeric" min="0" max="1000000000000000" step="1" placeholder="Unknown" value="${store.inventory[k] ?? ''}" data-inventory="${k}"></label>`).join('')}</div></details><p><button class="btn primary" data-action="apply" ${c.count ? '' : 'disabled'}>Apply targets to Current</button></p><p class="planner-muted">Apply after completing upgrades in-game. Inventory is kept unchanged.</p>`;
  }
  function render() {
    if (!root?.isConnected) return;
    const t = data.research.find(t => t.id === tree);
    const gates = {'hero-training':['Laboratory level 8'], 'alliance-recognition':['Laboratory level 10', 'New Home 50%'], 'fully-armed-alliance':['Laboratory level 10', 'New Home 50%']};
    root.innerHTML = `<div class="planner-back"><button class="link-button" data-go="resources">← Resources</button></div><div class="eyebrow">POW · Knowledge & planning</div><h1 class="heading">Plan your next move.</h1><p class="subhead">Your progress today. A plan for tomorrow.</p><div class="planner-toolbar"><label class="planner-field">Saved plan<select data-action="select">${store.plans.map(p => `<option value="${esc(p.id)}" ${p.id === plan().id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label><div class="planner-actions"><button class="btn" data-action="new">New plan</button><button class="btn" data-action="rename">Rename</button><button class="btn planner-danger" data-action="delete" ${store.plans.length < 2 ? 'disabled' : ''}>Delete</button><button class="btn" data-action="undo" ${undo ? '' : 'disabled'}>Undo</button></div></div><p class="planner-muted">Current is shared across all plans. Targets belong to the selected plan. Saved on this device; export to move between phone and desktop.</p><div role="status" aria-live="polite">${message ? `<p class="planner-notice">${esc(message)}</p>` : ''}${storageProblem ? `<p class="planner-notice">${esc(storageProblem)}</p>` : ''}</div><div class="planner-tabs" role="group" aria-label="Planner sections">${[['research','Research'],['buildings','Buildings'],['vehicle','Vehicle level'],['mods','Modifications']].map(([k,label]) => `<button class="chip" data-section="${k}" aria-pressed="${section===k}">${label}</button>`).join('')}</div><p class="planner-actions"><button class="btn" data-action="totals">View plan totals ↓</button></p><div class="planner-layout"><section class="planner-main" aria-label="Progress and targets">${section === 'research' ? `<label class="planner-field">Research tree<select data-action="tree">${data.research.map(t => `<option value="${t.id}" ${tree === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label><p class="planner-muted">Tree unlock gates: ${esc((gates[tree] || t.unlockRequirements).join(' · ') || 'Not supplied')}. Gates are reminders, not included in totals.</p>` : section === 'buildings' ? '<p class="planner-muted">One building of each type. Extra copies are not included. Cost tables currently stop at level 35.</p>' : ''}<div class="planner-toolbar"><label class="planner-field planner-search">Find an upgrade<input type="search" data-search value="${esc(query)}" placeholder="Search this section"></label><label><input type="checkbox" data-action="changed" ${changedOnly ? 'checked' : ''}> Planned only</label></div><div data-rows>${rows()}</div></section><aside class="planner-summary panel" aria-label="Plan totals">${summary()}</aside></div><section class="panel"><div class="planner-actions"><button class="btn" data-action="export">Export backup</button><button class="btn" data-action="import">Import backup</button><input type="file" data-import accept="application/json,.json" aria-label="Import planner backup" hidden></div><details><summary>Data coverage & sources</summary><p>19 research trees, 379 research nodes, 32 building types and 300 vehicle modification nodes. Snapshot: ${esc(data.captured_date)}. Base costs only; bonuses, extra buildings, heroes, seasons and squad simulation are not included.</p><p>Army Expansion and Leader’s Will are missing. Modification data totals 70,700 wrenches; the reference planner shows 71,310. State/version differences are unresolved. Compare costs with your game before spending.</p><p>Workflow reference: <a href="https://lastz.stresswar.com/" target="_blank" rel="noopener">StressWar</a>. Numeric tables: <a href="https://lastztools.xd3v3lop3rx.dev/" target="_blank" rel="noopener">Last Z Tools</a>, which credits <a href="https://wild-hoggs.com/" target="_blank" rel="noopener">Wild Hoggs</a> and in-game sources. This is an independent POW implementation.</p></details></section>`;
  }
  function exportBackup() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(store,null,2)], {type:'application/json'}));
    const a = document.createElement('a'); a.href = url; a.download = `pow-planner-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function ask(text, initial) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'planner-dialog';
      dialog.setAttribute('aria-labelledby', 'plannerDialogTitle');
      dialog.innerHTML = `<form method="dialog"><h2 id="plannerDialogTitle">${esc(text)}</h2>${initial !== undefined ? `<label class="planner-field">Plan name<input name="name" maxlength="80" required value="${esc(initial)}" autocomplete="off"></label>` : ''}<div class="planner-actions"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn primary" type="submit">${initial !== undefined ? 'Save plan' : 'Confirm'}</button></div></form>`;
      root.append(dialog);
      let answer = null;
      dialog.querySelector('form').addEventListener('submit', e => { e.preventDefault(); answer = initial !== undefined ? dialog.querySelector('input').value.trim() : true; if(initial !== undefined && !answer)return;dialog.close(); });
      dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => { dialog.remove(); resolve(answer); }, {once:true});
      dialog.showModal();
    });
  }
  async function onClick(event) {
    const b = event.target.closest('[data-section],[data-action]'); if (!b || !root.contains(b)) return;
    if (b.dataset.section) { section = b.dataset.section; query = ''; render(); return; }
    const action = b.dataset.action;
    if (action === 'totals') { root.querySelector('.planner-summary').scrollIntoView({block:'start'}); return; }
    if (action === 'upgrades') { root.querySelector('.planner-main').scrollIntoView({block:'start'}); return; }
    if (action === 'export') return exportBackup();
    if (action === 'import') { root.querySelector('[data-import]').click(); return; }
    if (action === 'requirements') return includeRequirements();
    if (action === 'undo' && undo) { const old=clone(store); store=undo; undo=old; save(); message='Previous edit restored. Undo again to redo.'; render(); return; }
    if (action === 'new') {
      if (store.plans.length >= 30) { message='Export a backup and delete a plan before adding more (30 maximum).'; render(); return; }
      const name = await ask('Name your new plan', 'My next upgrades'); if (!name?.trim()) return;
      checkpoint(); const p={id:uid(),name:name.trim().slice(0,80),targets:{}}; store.plans.push(p); store.selected=p.id; message='New plan created from your current progress.';
    } else if (action === 'rename') {
      const name=await ask('Rename plan',plan().name); if (!name?.trim()) return;
      checkpoint(); plan().name=name.trim().slice(0,80); message='Plan renamed.';
    } else if (action === 'delete') {
      if (store.plans.length < 2 || !await ask(`Delete “${plan().name}”? Current progress stays unchanged.`)) return;
      checkpoint(); store.plans=store.plans.filter(p=>p.id!==plan().id); store.selected=store.plans[0].id; message='Plan deleted.';
    } else if (action === 'apply') {
      if (!await ask('Mark all selected plan targets as completed in Current? This affects every plan. Inventory will not be deducted.')) return;
      checkpoint(); for(const e of entries)store.current[e.key]=target(e.key); message='Current progress updated. Inventory unchanged.';
    } else return;
    save(); render();
  }
  async function onChange(event) {
    const input=event.target;
    if (input.dataset.level) {
      const e=byKey.get(input.dataset.level), value=Number(input.value), side=input.dataset.side;
      const min=side==='target'?current(e.key):0;
      if (input.value==='' || !Number.isInteger(value) || value<min || value>e.max) { input.setCustomValidity(`Enter a whole level between ${min} and ${e.max}.`);input.reportValidity();return; }
      input.setCustomValidity('');checkpoint(); if(side==='current')store.current[e.key]=value;else plan().targets[e.key]=value;message='Progress saved.';save();render();
    } else if (input.dataset.inventory) {
      const value=Number(input.value); if(input.value!=='' && (!Number.isSafeInteger(value)||value<0||value>1e15)){input.setCustomValidity('Enter a nonnegative whole amount.');input.reportValidity();return;}
      input.setCustomValidity('');checkpoint();if(input.value==='')delete store.inventory[input.dataset.inventory];else store.inventory[input.dataset.inventory]=value;save();render();
    } else if (input.dataset.action==='select') {store.selected=input.value;message='';save();render();}
    else if (input.dataset.action==='tree') {tree=input.value;query='';render();}
    else if (input.dataset.action==='changed') {changedOnly=input.checked;render();}
    else if (input.hasAttribute('data-import') && input.files[0]) {
      const file=input.files[0];try {
        if(file.size>2000000)throw Error('Backup must be smaller than 2 MB.');
        const restored=validate(JSON.parse(await file.text()));
        if(!await ask('Replace progress, plans and inventory on this device with this backup? Export first if you want to keep the existing data.'))return;
        checkpoint();store=restored;save();message='Backup imported.';render();
      }catch(e){message=`Import stopped: ${e.message}`;render();}
    }
  }
  window.POWPlanner = {
    async mount(el) {
      root=el; const ticket=++mountId; document.title='POW Planner | POW 713';
      root.classList.add('pow-planner');root.innerHTML='<p role="status">Loading your planner…</p>';
      try {
        if(!data){if(!loading)loading=fetch('data/planner/reference.json').then(r=>{if(!r.ok)throw Error('Data unavailable');return r.json();}).finally(()=>{loading=null;});data=await loading;catalogue();}
        if(ticket!==mountId || !el.isConnected)return;
        load();render();el.addEventListener('click',onClick);el.addEventListener('change',onChange);
        el.addEventListener('input',e=>{if(e.target.hasAttribute('data-search')){query=e.target.value;el.querySelector('[data-rows]').innerHTML=rows();}});
      }catch(_){if(ticket===mountId && el.isConnected)el.innerHTML='<p>The planner data could not load. Check your connection and reopen Planner.</p><button class="btn" data-go="resources">Back to Resources</button>';}
    }
  };
})();
