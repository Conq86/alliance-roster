/* POW's independent planner. Numeric source attribution travels with reference.json. */
(() => {
  'use strict';
  const KEY = 'pow713.planner.v1';
  const resources = { badges: 'Badges', electricity: 'Electricity', zent: 'Zent', wood: 'Wood', food: 'Food', steel: 'Steel', blueprints: 'Blueprints', wrenches: 'Wrenches', tokens: 'Vehicle tokens', heroXP: 'Hero EXP', alloy: 'Enhancement alloy' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = n => Number(n).toLocaleString('en', {maximumFractionDigits: 0});
  const title = s => s.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const clone = o => JSON.parse(JSON.stringify(o));
  const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fresh = () => ({version: 2, squads: emptySquads(), current: {}, inventory: {}, plans: [{id: uid(), name: 'My next upgrades', targets: {}}], selected: null});
  let data, loading, entries = [], byKey = new Map(), store, root, section = 'research', tree = null, query = '', changedOnly = false, message = '', storageProblem = '', undo;
  let mountId = 0, heroData, art, mode = 'progress', faction = '', rosterOnly = false, tableView = false, hideMax = false, zoom = 1, selectedSquad = 0, battleMode = 'field';
  const emptySquads = () => ({field: Array.from({length:4},()=>({slots:Array(5).fill(null),type:'shooters',tier:1})),arena:Array.from({length:4},()=>({slots:Array(5).fill(null),type:'shooters',tier:1})),other:Array.from({length:4},()=>({slots:Array(5).fill(null),type:'shooters',tier:1}))});
  const value = key => mode === 'progress' ? current(key) : target(key);
  const heroKey = (id, field='level') => `h:${id}:${field}`;
  const hero = id => heroData.heroes.find(h=>h.id===id);
  const imagePath = path => art['/images/'+path]?.path;
  const picture = (path, cls='') => imagePath(path) ? `<img class="${cls}" src="${imagePath(path)}" alt="" loading="lazy" decoding="async">` : '<span class="p-placeholder" aria-hidden="true">✦</span>';
  const heroPic = id => picture(`heroes/${id}/icon.avif`);
  const heroLevel = id => value(heroKey(id));
  const troopSize = id => heroData.levels[heroLevel(id)-1]?.troops || 0;
  const squads = () => (mode === 'plan' ? plan().squads || store.squads : store.squads)[battleMode];
  function editableSquadsRoot(){if(!plan().squads)plan().squads=clone(store.squads);return plan().squads;}
  function editableSquads() { if(mode==='plan' && !plan().squads)plan().squads=clone(store.squads); return squads(); }
  function changeLevel(key, level) {
    const e=byKey.get(key); if(!e)return;
    checkpoint(); const min=mode==='plan'?current(key):0;
    (mode==='progress'?store.current:plan().targets)[key]=Math.max(min,Math.min(e.max,level));
    if(key.startsWith('h:') && key.endsWith(':level')) {
      const id=key.split(':')[1],side=mode==='progress'?store.current:plan().targets;
      if(value(key)>0 && !value(heroKey(id,'skill1')))side[heroKey(id,'skill1')]=1;
      if(value(key)===0){
        const sets=mode==='progress'?[store.squads,...store.plans.filter(p=>!p.targets[key]).map(p=>p.squads).filter(Boolean)]:[editableSquadsRoot()];
        for(const set of sets)for(const list of Object.values(set))for(const q of list)q.slots=q.slots.map(v=>v===id?null:v);
      }
    }
    save(); message=''; render();
  }
  function readSquads(raw) {
    if(raw===undefined)return emptySquads();
    if(!raw || typeof raw!=='object')throw Error('Invalid squads.');
    const out=emptySquads();
    for(const field of ['field','arena','other']) {
      const seen=new Set(); if(!Array.isArray(raw[field])||raw[field].length!==4)throw Error('Four squads required.');
      out[field]=raw[field].map(q=>{
        if(!q||!Array.isArray(q.slots)||q.slots.length!==5||!['shooters','assaulters','riders'].includes(q.type)||!Number.isInteger(q.tier)||q.tier<1||q.tier>10)throw Error('Invalid squad.');
        for(const id of q.slots)if(id!==null){if(!hero(id)||seen.has(id))throw Error('Unknown or repeated squad hero.');seen.add(id);}
        return {slots:[...q.slots],type:q.type,tier:q.tier};
      });
    } return out;
  }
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
    const duplicates={formation:4,hospital:2,residence:6,farmhouse:4,lumberyard:4,'steel-plant':5,warehouse:3,'wind-turbine':4,'smelting-plant':4,'training-ground':4};
    for(const [id,count] of Object.entries(duplicates)) {
      const b=data.buildings.find(b=>b.id===id);
      for(let i=2;i<=count;i++)entries.push({key:`b:${id}:${i}`,kind:'buildings',name:`${title(id)} ${i}`,max:b.maxLevel,raw:b,copy:i});
    }
    for(const h of heroData.heroes) {
      const fields={level:175,stars:5,exclusive:100,skill1:30,skill2:30,skill3:30,skill4:30};
      for(const slot of ['weapon','helmet','armor','boots']){fields[slot]=100;fields[slot+'Promotion']=30;}
      for(const [field,max] of Object.entries(fields))entries.push({key:heroKey(h.id,field),kind:'heroes',name:`${h.name} ${field.replace(/([A-Z])/g,' $1').replace(/skill(\d)/,'skill $1').toLowerCase()}`,max,raw:h,field});
    }
    byKey = new Map(entries.map(e => [e.key, e]));
  }
  function validate(raw) {
    if (!raw || ![1,2].includes(raw.version) || !Array.isArray(raw.plans) || raw.plans.length < 1 || raw.plans.length > 30) throw Error('This is not a POW Planner backup (1–30 plans required).');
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
    const out = {version: 2, squads: readSquads(raw.squads), current: levels(raw.current), inventory: {}, plans: [], selected: null};
    const ids = new Set();
    for (const p of raw.plans) {
      if (!p || typeof p.id !== 'string' || !/^[\w-]{1,80}$/.test(p.id) || ids.has(p.id) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80) throw Error('Invalid or duplicate plan.');
      ids.add(p.id); out.plans.push({id: p.id, name: p.name.trim(), targets: levels(p.targets), ...(p.squads ? {squads:readSquads(p.squads)} : {})});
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
    } else if(e.kind === 'heroes') {
      if(e.field==='level')for(let lv=Math.max(from,1)+1;lv<=to;lv++)add(c,'heroXP',heroData.levels[lv-1]?.xp);
      else if(['weapon','helmet','armor','boots'].includes(e.field))for(let lv=from;lv<to;lv++)add(c,'alloy',heroData.gear.enhancement.alloyCosts[lv]);
      else if(!(e.field==='skill1' && from===0 && to===1))c.missing.add('hero upgrade materials');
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
  function stepper(e) {
    const lv=value(e.key),min=mode==='plan'?current(e.key):0;
    return `<div class="p-stepper"><button data-p-step="${esc(e.key)}" data-delta="-1" aria-label="Lower ${esc(e.name)}" ${lv<=min?'disabled':''}>−</button><input type="number" inputmode="numeric" min="${min}" max="${e.max}" step="1" value="${lv}" data-level="${esc(e.key)}" data-side="${mode==='progress'?'current':'target'}" aria-label="${esc(e.name.endsWith('level')?e.name:e.name+' level')}"><button data-p-step="${esc(e.key)}" data-delta="1" aria-label="Raise ${esc(e.name)}" ${lv>=e.max?'disabled':''}>+</button><small>/ ${e.max}</small></div>`;
  }
  const treeArt = id => `research/_trees/${id==='age-of-steel'?'steel-age':id}.avif`;
  function entryArt(e) {
    if(e.kind==='buildings')return `buildings/${e.raw.id==='headquarters'?'headquarters/lv-1':e.raw.id==='formation'?'formation-'+(e.copy||1):e.raw.id}.avif`;
    if(e.kind==='research') {
      const aliases={'attack-special-training':'atk-spec-1','attack-special-training-2':'atk-spec-1','strength-training':'str-train-1','strength-training-2':'str-train-1','resource-gathering':'../alliance-recognition/fast-production','resource-gathering-2':'../alliance-recognition/fast-production'};
      let path=`research/${e.group}/${aliases[e.raw.id]||e.raw.id}.avif`;
      path=path.replace('hero-training/../','');return imagePath(path)?path:treeArt(e.group);
    }
    return 'heroes/_items/power-core.avif';
  }
  function filtered() {
    return entries.filter(e=>e.kind===section && (section!=='research'||e.group===tree) && e.name.toLowerCase().includes(query.toLowerCase()) && (!changedOnly||target(e.key)>current(e.key)) && (!hideMax||value(e.key)<e.max));
  }
  function researchCatalogue() {
    const order=['new-home','shelter-building','elite-troops','hero-training','hq-management','military-strategies','siege-to-seize','peace-shield','rapid-growth','field','army-building','alliance-recognition','fully-armed-alliance','unit-special-training','rider-training','assaulter-training','shooter-training','age-of-steel','tactical-master'];
    return `<div class="p-catalog">${order.map(id=>data.research.find(t=>t.id===id)).filter(t=>t.name.toLowerCase().includes(query.toLowerCase())).map(t=>{
      const list=entries.filter(e=>e.group===t.id),max=list.reduce((s,e)=>s+e.max,0),done=list.reduce((s,e)=>s+value(e.key),0),badges=list.reduce((s,e)=>s+(costs(e,value(e.key),e.max).amounts.badges||0),0);
      return `<button class="p-tree-tile" data-tree="${t.id}">${picture(treeArt(t.id))}<h3>${esc(t.name)}</h3><span>${fmt(badges)} badges remaining</span><progress value="${done}" max="${max}"></progress><small>${done} / ${max} levels · ${Math.round(done/max*100)}%</small></button>`;
    }).join('')}</div><p class="p-note">Army Expansion and Leader’s Will: verified cost tables are still missing.</p>`;
  }
  function researchTree() {
    const t=data.research.find(t=>t.id===tree),list=entries.filter(e=>e.group===tree),position=new Map(),depth=new Map();
    function rank(e,seen=new Set()) {if(depth.has(e.key))return depth.get(e.key);if(seen.has(e.key))return 0;seen.add(e.key);const d=Math.max(0,...e.raw.parents.map(id=>{const p=byKey.get(`r:${tree}:${id}`);return p?rank(p,new Set(seen))+1:0;}));depth.set(e.key,d);return d;}
    list.forEach(e=>rank(e));const rows=Array.from({length:Math.max(...depth.values())+1},()=>[]);list.forEach(e=>rows[depth.get(e.key)].push(e));
    const width=Math.max(320,...rows.map(row=>row.length*168+24)),height=rows.length*176+20;
    rows.forEach((row,y)=>row.forEach((e,x)=>position.set(e.key,{x:(width-row.length*168)/2+x*168+14,y:y*176+16})));
    let edges='';for(const e of list)for(const id of e.raw.parents){const a=position.get(`r:${tree}:${id}`),b=position.get(e.key);if(a&&b)edges+=`<path d="M${a.x+70},${a.y+136} V${a.y+154} H${b.x+70} V${b.y}"/>`;}
    const gates={'hero-training':['Laboratory level 8'],'alliance-recognition':['Laboratory level 10','New Home 50%'],'fully-armed-alliance':['Laboratory level 10','New Home 50%']};
    return `<div class="p-tools"><button data-action="trees">← All research</button><h2>${esc(t.name)}</h2><button data-action="table" aria-pressed="${tableView}">${tableView?'Tree view':'Table view'}</button></div><p class="p-note">Unlock: ${esc((gates[tree]||t.unlockRequirements).join(' · ')||'No requirement supplied')}. Tap a node for levels, costs and effects.</p>${tableView?`<div class="p-table"><table><thead><tr><th>Research</th><th>${mode==='progress'?'Progress':'Plan'}</th><th>Remaining badges</th></tr></thead><tbody>${filtered().map(e=>`<tr><th><button data-detail="${e.key}">${esc(e.name)}</button></th><td>${stepper(e)}</td><td>${fmt(costs(e,value(e.key),e.max).amounts.badges||0)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="p-tools"><button data-zoom="-0.15" aria-label="Zoom out">−</button><span>${Math.round(zoom*100)}%</span><button data-zoom="0.15" aria-label="Zoom in">+</button><button data-action="fit">Fit width</button></div><div class="p-stage" tabindex="0" aria-label="Scrollable research tree"><div style="width:${width*zoom}px;height:${height*zoom}px;margin:auto"><div class="p-graph" data-width="${width}" style="width:${width}px;height:${height}px;transform:scale(${zoom});transform-origin:top left"><svg width="${width}" height="${height}" aria-hidden="true">${edges}</svg>${list.map(e=>{const p=position.get(e.key),lv=value(e.key);return `<button class="p-node ${lv===e.max?'complete':''} ${target(e.key)>current(e.key)?'planned':''}" data-detail="${e.key}" style="left:${p.x}px;top:${p.y}px" ${query&&!e.name.toLowerCase().includes(query.toLowerCase())?'data-dim="true"':''}>${picture(entryArt(e))}<strong>${esc(e.name)}</strong><span>${lv} / ${e.max}${lv===e.max?' ✓':''}</span><small>${fmt(costs(e,lv,e.max).amounts.badges||0)} badges</small></button>`;}).join('')}</div></div></div>`}<div class="p-tools"><button data-action="tree-clear">Clear tree</button><button data-action="tree-complete">Complete tree</button></div>`;
  }
  function buildings() {
    const groups={'Headquarters':['headquarters'],'Faction buildings':['toxic-garden','dawn-tower','order-hall'],'Formations':['formation'],'Troop camps':['shooter-camp','assaulter-camp','rider-camp'],'Laboratories':['laboratory','lab-no-2'],'Military':['rally-square','hospital','emergency-center','radar','restaurant','reservist-camp']};
    const assigned=new Set(Object.values(groups).flat());groups.Shelter=data.buildings.map(b=>b.id).filter(id=>!assigned.has(id));
    return Object.entries(groups).map(([name,ids])=>{const list=filtered().filter(e=>ids.includes(e.raw.id)).sort((a,b)=>ids.indexOf(a.raw.id)-ids.indexOf(b.raw.id)||(a.copy||1)-(b.copy||1));return !list.length?'':`<h2 class="p-group-title">${name}</h2><div class="p-building-grid">${list.map(e=>`<article class="p-building">${picture(entryArt(e))}<div><h3>${esc(e.name)}</h3>${stepper(e)}<button class="p-text-button" data-detail="${e.key}">Details</button>${target(e.key)>current(e.key)?`<small class="p-plan-tag">${current(e.key)} → ${target(e.key)}</small>`:''}</div></article>`).join('')}</div>`;}).join('');
  }
  function heroTile(h,picker) {
    const lv=heroLevel(h.id),stars=value(heroKey(h.id,'stars'));
    return `<button class="p-hero ${h.rarity} ${lv?'':'inactive'}" ${picker?`data-pick="${h.id}"`:`data-hero="${h.id}"`} aria-label="${esc(h.name)}${lv?`, level ${lv}`:', not activated'}">${heroPic(h.id)}<strong>${esc(h.name)}</strong><small>${lv?`Lv.${lv} · ${'★'.repeat(stars)||'0★'}`:'Activate'}${h.season?` · S${h.season}`:''}</small></button>`;
  }
  function heroes() {
    const list=heroData.heroes.filter(h=>(!faction||h.faction===faction)&&(!rosterOnly||heroLevel(h.id))&&h.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>(heroLevel(b.id)>0)-(heroLevel(a.id)>0)||a.name.localeCompare(b.name));
    return `<div class="p-tools"><label>Faction <select data-faction><option value="">All factions</option>${['blood-rose','wings-of-dawn','guard-of-order'].map(id=>`<option value="${id}" ${faction===id?'selected':''}>${title(id)}</option>`).join('')}</select></label><label><input type="checkbox" data-roster ${rosterOnly?'checked':''}> Activated only</label><span>${heroData.heroes.filter(h=>heroLevel(h.id)).length} / 36 activated</span></div><div class="p-roster">${list.map(h=>heroTile(h)).join('')||'<p>No heroes match.</p>'}</div>`;
  }
  function squadView() {
    const q=squads()[selectedSquad],members=q.slots.map(hero).filter(Boolean),counts={};members.forEach(h=>counts[h.faction]=(counts[h.faction]||0)+1);
    return `<div class="p-subtabs">${['field','arena','other'].map(m=>`<button data-battle="${m}" aria-pressed="${battleMode===m}">${title(m)}</button>`).join('')}</div><div class="p-subtabs">${squads().map((q,i)=>`<button data-squad="${i}" aria-pressed="${selectedSquad===i}">Squad ${i+1} · ${q.slots.filter(Boolean).length}/5</button>`).join('')}</div><article class="p-squad"><div class="p-tools"><h2>Squad ${selectedSquad+1}</h2><button data-action="squad-clear">Clear squad</button></div><div class="p-slots">${q.slots.map((id,i)=>`<div class="p-slot"><button data-slot="${i}" aria-label="Squad slot ${i+1}${id?': '+esc(hero(id).name):': add hero'}">${id?heroPic(id):'<span class="p-slot-plus">+</span>'}<strong>${id?esc(hero(id).name):'Add hero'}</strong><small>${id?'Lv.'+heroLevel(id):'Slot '+(i+1)}</small></button>${id?`<button class="p-text-button" data-hero="${id}">Edit</button><button class="p-text-button" data-remove="${i}" aria-label="Remove ${esc(hero(id).name)}">Remove</button>`:''}</div>`).join('')}</div><div class="p-stat"><span><strong>${fmt(members.reduce((s,h)=>s+troopSize(h.id),0))}</strong> base hero troop capacity</span><span>${Object.entries(counts).map(([id,n])=>`${title(id)} ${n}/5`).join(' · ')||'Choose heroes to build your squad'}</span></div><div class="p-tools"><label>Troop type<select data-squad-field="type">${['shooters','assaulters','riders'].map(type=>`<option ${q.type===type?'selected':''}>${type}</option>`).join('')}</select></label><label>Troop tier<select data-squad-field="tier">${Array.from({length:10},(_,i)=>`<option value="${i+1}" ${q.tier===i+1?'selected':''}>Tier ${i+1}</option>`).join('')}</select></label></div>${selectedSquad===3?'<p class="p-note">Squad 4 requires the in-game Apoca Aid pass.</p>':''}<p class="p-note">Each hero can occupy one slot across the four ${battleMode} squads. Selecting an assigned hero moves them here. Level changes are shared with Heroes. Combat power and faction bonus formulas are not yet verified; no estimated combat score is shown.</p></article>`;
  }
  function rows() {
    if(section==='research')return tree?researchTree():researchCatalogue();
    if(section==='buildings')return buildings();
    if(section==='heroes')return heroes();
    if(section==='squads')return squadView();
    if(section==='plans')return `<div class="planner-summary">${summary()}</div>`;
    return `<div class="p-tools"><button data-section="vehicle" aria-pressed="${section==='vehicle'}">Vehicle level</button><button data-section="mods" aria-pressed="${section==='mods'}">Modifications</button></div><p class="p-note">${section==='vehicle'?'Blueprint cost is verified only for level 0 → 1 (45). Other ranges show reference power only.':'Modifications must be completed in order. Check vehicle level requirements in Details.'}</p><div class="p-building-grid">${filtered().map(e=>`<article class="p-building">${picture(entryArt(e))}<div><h3>${esc(e.name)}</h3>${stepper(e)}<button data-detail="${esc(e.key)}">Details</button></div></article>`).join('')}</div>`;
  }
  function closeDrawer() {root.querySelector('.p-drawer')?.close();}
  function drawer(html) {
    closeDrawer();const d=document.createElement('dialog');d.className='p-drawer';d.setAttribute('aria-label','Planner details');d.innerHTML=`<div class="p-drawer-top"><span>${mode==='progress'?'Editing progress':'Editing plan'}</span><button data-close aria-label="Close details">✕</button></div>${html}`;root.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
  }
  function detail(key) {
    const e=byKey.get(key);if(!e)return;
    const lv=value(key),req=requirements(e,lv),from=mode==='plan'?current(key):lv;
    drawer(`<div class="p-detail-head">${picture(entryArt(e))}<div><h2>${esc(e.name)}</h2>${stepper(e)}<p>${esc(costText(costs(e,from,mode==='plan'?lv:e.max)))}</p></div></div>${e.kind==='research'&&e.raw.stats?.length?`<p>${e.raw.stats.map(s=>`${esc(s.label)}: ${esc(s.values[lv-1]??0)}${s.format==='percent'?'%':''}`).join(' · ')}</p>`:''}${req.length?`<p class="p-note">Prerequisites: ${req.map(r=>`${esc(byKey.get(r.key)?.name||r.key)} ${r.level}${r.conservative?' (conservative maximum)':''}`).join(' · ')}</p>`:''}<div class="p-tools"><button data-set="${key}" data-value="${e.max}">Complete</button><button data-set="${key}" data-value="0">${mode==='plan'?'Reset to progress':'Clear'}</button></div><div class="p-table"><table><thead><tr><th>Level</th><th>Cost for this level</th><th>Set ${mode==='plan'?'target':'progress'}</th></tr></thead><tbody>${Array.from({length:e.max},(_,i)=>i+1).map(n=>`<tr ${n===lv?'class="selected"':''}><th>${n}${n<=lv?' ✓':''}</th><td>${esc(costText(costs(e,n-1,n)))}</td><td><button data-set="${key}" data-value="${n}" ${mode==='plan'&&n<current(key)?'disabled':''}>${n===lv?'Selected':'Set '+n}</button></td></tr>`).join('')}</tbody></table></div>`);
  }
  function heroDetail(id) {
    const h=hero(id),lv=heroLevel(id);if(!h)return;
    const field=(name,key)=>`<div><h3>${name}</h3>${stepper(byKey.get(heroKey(id,key)))}</div>`;
    drawer(`<div class="p-detail-head">${heroPic(id)}<div><h2>${esc(h.name)}</h2><p>${title(h.faction)} · ${title(h.rarity)}${h.season?' · Season '+h.season:''}</p><strong>${lv?'Level '+lv:'Not activated'}</strong><p>${fmt(troopSize(id))} base troop capacity</p></div></div>${!lv?`<button class="btn primary" data-activate="${id}">Activate ${esc(h.name)}</button>`:`<div class="p-detail-grid">${field('Level','level')}${field('Stars','stars')}</div><p class="p-note">${mode==='plan'?`Planned EXP: ${fmt(costs(byKey.get(heroKey(id)),current(heroKey(id)),lv).amounts.heroXP||0)}`:`EXP to next level: ${lv<175?fmt(heroData.levels[lv]?.xp||0):'Max level'}`} · HQ requirement: ${heroData.levels[lv-1]?.hq||'—'}</p><h3>Skills</h3><div class="p-detail-grid">${[1,2,3,4].map(n=>{const locked=(n===2&&lv<5)||(n===3&&lv<30)||(n===4&&value(heroKey(id,'stars'))<4);return `<div><h4>Skill ${n}</h4>${locked?`<small>Unlocks at ${n===2?'level 5':n===3?'level 30':'4 stars'}</small>`:stepper(byKey.get(heroKey(id,'skill'+n)))}</div>`;}).join('')}</div><h3>Equipment</h3><div class="p-detail-grid">${['weapon','helmet','armor','boots'].map(slot=>`<div class="p-equipment">${picture('heroes/_equipment/slot-'+slot+'.avif')}<h4>${title(slot)}</h4><small>Enhancement</small>${stepper(byKey.get(heroKey(id,slot)))}<small>Promotion step</small>${stepper(byKey.get(heroKey(id,slot+'Promotion')))}</div>`).join('')}</div>${field('Exclusive weapon level','exclusive')}<p class="p-note">Equipment enhancement alloy and level EXP are included in plan totals. Skill, star, promotion and exclusive costs are not verified. Hero combat stats and outfits are not yet included.</p><button data-deactivate="${id}">${mode==='plan'?'Reset planned level':'Deactivate hero'}</button>`}`);
  }
  function pickHero(slot) {
    drawer(`<h2>Choose hero · slot ${slot+1}</h2><p>Assigned heroes will move from their previous slot.</p><div class="p-roster" data-pick-slot="${slot}">${heroData.heroes.filter(h=>heroLevel(h.id)).map(h=>heroTile(h,true)).join('')||'<p>No activated heroes yet. Open Heroes and activate your roster first.</p>'}</div>`);
  }
  function summary() {
    const c = total(), missing = missingRequirements(), squadChanged=!!plan().squads && JSON.stringify(plan().squads)!==JSON.stringify(store.squads);
    return `<button class="link-button" data-action="upgrades">↑ Back to upgrades</button><h2>Your plan</h2><p>${c.count} planned upgrades${squadChanged?' · squad changes':''} · base costs</p>${c.missing.size?`<p class="planner-notice">Incomplete budget: ${[...c.missing].map(k=>resources[k]||k).join(', ')} costs are unavailable.</p>`:''}${Object.entries(resources).filter(([k]) => c.amounts[k] || c.missing.has(k)).map(([k,label]) => {
      const unknown = c.missing.has(k), have = store.inventory[k], amount = c.amounts[k] || 0;
      return `<div class="planner-total"><span>${label}</span><strong>${unknown ? 'Incomplete' : fmt(amount)}</strong></div><p class="planner-muted">${unknown ? 'A cost is unavailable; inventory shortfall cannot be calculated.' : have === undefined ? 'Inventory unknown' : `Need ${fmt(Math.max(0,amount-have))} more · have ${fmt(have)}`}</p>`;
    }).join('') || '<p class="planner-muted">Set target levels to see the resources you need.</p>'}<div class="planner-total"><span>Base work time</span><strong>${c.missing.has('time') ? 'Incomplete' : duration(c.time)}</strong></div><p class="planner-muted">Summed research and building time, before bonuses. Not elapsed completion time.</p><div class="planner-total"><span>Reference power gain</span><strong>+${fmt(c.power)}</strong></div><p class="planner-muted">Buildings and vehicle only. Not total player or squad power.</p>${missing.length ? `<div class="planner-notice">${missing.length} prerequisite targets need attention.<ul>${missing.slice(0,6).map(r => `<li>${esc(byKey.get(r.key)?.name || r.key)}: level ${r.level}</li>`).join('')}</ul><button class="btn" data-action="requirements">Include prerequisites</button><p>Research parents are budgeted at maximum because exact thresholds are missing. Check tree unlock gates separately.</p></div>` : ''}<details><summary>Resource inventory</summary><p class="planner-muted">Blank means unknown; 0 means none. Shared by all your plans.</p><div class="planner-inventory">${Object.entries(resources).map(([k,label]) => `<label class="planner-field">${label}<input type="number" inputmode="numeric" min="0" max="1000000000000000" step="1" placeholder="Unknown" value="${store.inventory[k] ?? ''}" data-inventory="${k}"></label>`).join('')}</div></details><p><button class="btn primary" data-action="apply" ${c.count || squadChanged ? '' : 'disabled'}>Apply plan to Progress</button></p><p class="planner-muted">Apply after completing upgrades in-game. Inventory is kept unchanged.</p>`;
  }
  function render() {
    if(!root?.isConnected)return;
    root.innerHTML=`<div class="planner-back"><button class="link-button" data-go="resources">← Alliance resources</button></div><div class="p-top"><div><div class="eyebrow">POW 713</div><h1>Last Z Planner</h1></div><div class="p-mode" role="group" aria-label="Editing mode"><button data-mode="progress" aria-pressed="${mode==='progress'}">Progress</button><button data-mode="plan" aria-pressed="${mode==='plan'}">Plan</button></div><label>Saved plan<select data-action="select">${store.plans.map(p=>`<option value="${esc(p.id)}" ${p.id===plan().id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label></div><div class="p-tabs" role="group" aria-label="Planner sections">${[['research','Research'],['buildings','Buildings'],['heroes','Heroes'],['squads','Squads'],['vehicle','Vehicle'],['plans','Plans & items']].map(([k,label])=>`<button data-section="${k}" aria-pressed="${section===k||(k==='vehicle'&&section==='mods')}">${label}</button>`).join('')}</div><div role="status" aria-live="polite">${message?`<p class="planner-notice">${esc(message)}</p>`:''}${storageProblem?`<p class="planner-notice">${esc(storageProblem)}</p>`:''}</div><div class="p-tools p-workbar"><span>${mode==='progress'?'Recording completed upgrades':'Planning future upgrades'}</span><button data-action="undo" ${undo?'':'disabled'}>Undo / redo</button>${section!=='plans'?'<button data-section="plans">Plan totals →</button>':''}</div>${!['squads','plans'].includes(section)?`<div class="p-tools"><input aria-label="Search planner" type="search" data-search value="${esc(query)}" placeholder="Search ${section==='mods'?'modifications':section}">${['buildings','mods'].includes(section)?`<label><input type="checkbox" data-hide-max ${hideMax?'checked':''}> Hide maxed</label>`:''}</div>`:''}<section class="planner-main" aria-label="${title(section)}"><div data-rows>${rows()}</div></section><details class="p-footer"><summary>Saved plans, backups & data sources</summary><p>Progress is shared across plans. Plan changes stay separate until applied. Saved on this device; export a backup to transfer between desktop and phone.</p><div class="p-tools"><button data-action="new">New plan</button><button data-action="rename">Rename plan</button><button data-action="delete" ${store.plans.length<2?'disabled':''}>Delete plan</button><button data-action="export">Export backup</button><button data-action="import">Import backup</button><input type="file" data-import accept="application/json,.json" aria-label="Import planner backup" hidden></div><p>Independent POW implementation. Workflow and game artwork observed at <a href="https://lastz.stresswar.com/" target="_blank" rel="noopener">StressWar</a>; numerical tables from <a href="https://lastztools.xd3v3lop3rx.dev/" target="_blank" rel="noopener">Last Z Tools</a> (Wild Hoggs / in-game sources). Snapshot ${esc(data.captured_date)}.</p><p>Coverage: 19 research trees, 32 building types with duplicate buildings, 36 heroes, four squads per battle mode, 300 vehicle modifications. Research cost tables for Army Expansion and Leader’s Will, outfits, decorations, season bonuses and exact hero/squad combat simulation remain unavailable. Base costs stop at building level 35 and hero level 175. Modification wrench totals differ from the reference (70,700 vs 71,310). Check in-game costs before spending.</p></details>`;
    const tabs=root.querySelector('.p-tabs'),active=tabs.querySelector('[aria-pressed="true"]');if(active)tabs.scrollLeft=active.offsetLeft-tabs.offsetLeft-(tabs.clientWidth-active.offsetWidth)/2;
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
    const special=event.target.closest('[data-mode],[data-tree],[data-detail],[data-p-step],[data-set],[data-zoom],[data-hero],[data-close],[data-activate],[data-deactivate],[data-battle],[data-squad],[data-slot],[data-pick],[data-remove]');
    if(special && root.contains(special)) {
      const d=special.dataset;
      if(d.close!==undefined){closeDrawer();return;}
      if(d.mode){mode=d.mode;message='';render();return;}
      if(d.tree){tree=d.tree;query='';zoom=1;render();return;}
      if(d.detail){detail(d.detail);return;}
      if(d.hero){heroDetail(d.hero);return;}
      if(d.activate){changeLevel(heroKey(d.activate),1);heroDetail(d.activate);return;}
      if(d.deactivate){changeLevel(heroKey(d.deactivate),0);heroDetail(d.deactivate);return;}
      if(d.pStep||d.set) {
        const key=d.pStep||d.set,wasDrawer=!!special.closest('.p-drawer'),scroll=root.querySelector('.p-drawer')?.scrollTop||0;
        changeLevel(key,d.pStep?value(key)+Number(d.delta):Number(d.value));
        if(wasDrawer){if(key.startsWith('h:'))heroDetail(key.split(':')[1]);else detail(key);root.querySelector('.p-drawer').scrollTop=scroll;}if(d.pStep){[...root.querySelectorAll('[data-p-step]')].find(b=>b.dataset.pStep===key&&b.dataset.delta===d.delta)?.focus({preventScroll:true});}return;
      }
      if(d.zoom){zoom=Math.max(.3,Math.min(1.75,zoom+Number(d.zoom)));render();return;}
      if(d.battle){battleMode=d.battle;render();return;}
      if(d.squad!==undefined){selectedSquad=Number(d.squad);render();return;}
      if(d.slot!==undefined){pickHero(Number(d.slot));return;}
      if(d.pick){const slot=Number(special.closest('[data-pick-slot]').dataset.pickSlot);checkpoint();const qs=editableSquads();for(const q of qs)q.slots=q.slots.map(id=>id===d.pick?null:id);qs[selectedSquad].slots[slot]=d.pick;save();render();return;}
      if(d.remove!==undefined){checkpoint();editableSquads()[selectedSquad].slots[Number(d.remove)]=null;save();render();return;}
    }
    const b = event.target.closest('[data-section],[data-action]'); if (!b || !root.contains(b)) return;
    if (b.dataset.section) { section = b.dataset.section; query = ''; message=''; render(); return; }
    const action = b.dataset.action;
    if (action === 'totals') { section='plans';render(); return; }
    if (action === 'upgrades') { section='research';render();return; }
    if(action==='trees'){tree=null;query='';render();return;}
    if(action==='table'){tableView=!tableView;render();return;}
    if(action==='fit'){zoom=Math.max(.3,Math.min(1.5,root.querySelector('.p-stage').clientWidth/Number(root.querySelector('.p-graph').dataset.width)));render();return;}
    if(action==='tree-clear'||action==='tree-complete'){
      checkpoint();for(const e of entries.filter(e=>e.group===tree))(mode==='progress'?store.current:plan().targets)[e.key]=action==='tree-complete'?e.max:mode==='plan'?current(e.key):0;save();render();return;
    }
    if(action==='squad-clear'){checkpoint();editableSquads()[selectedSquad].slots.fill(null);save();render();return;}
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
      if (!await ask('Apply this plan’s upgrade targets and squads to Progress? This affects every plan. Inventory will not be deducted.')) return;
      checkpoint(); for(const e of entries)store.current[e.key]=target(e.key); if(plan().squads)store.squads=clone(plan().squads); message='Progress and planned squads updated. Inventory unchanged.';
    } else return;
    save(); render();
  }
  async function onChange(event) {
    const input=event.target;
    if (input.dataset.level) {
      const e=byKey.get(input.dataset.level), value=Number(input.value), side=input.dataset.side;
      const min=side==='target'?current(e.key):0;
      if (input.value==='' || !Number.isInteger(value) || value<min || value>e.max) { input.setCustomValidity(`Enter a whole level between ${min} and ${e.max}.`);input.reportValidity();return; }
      const wasDrawer=!!input.closest('.p-drawer'),scroll=root.querySelector('.p-drawer')?.scrollTop||0;input.setCustomValidity('');changeLevel(e.key,value);if(wasDrawer){if(e.key.startsWith('h:'))heroDetail(e.key.split(':')[1]);else detail(e.key);root.querySelector('.p-drawer').scrollTop=scroll;}
    } else if(input.hasAttribute('data-faction')){faction=input.value;render();}
    else if(input.hasAttribute('data-roster')){rosterOnly=input.checked;render();}
    else if(input.hasAttribute('data-hide-max')){hideMax=input.checked;render();}
    else if(input.dataset.squadField){checkpoint();editableSquads()[selectedSquad][input.dataset.squadField]=input.dataset.squadField==='tier'?Number(input.value):input.value;save();render();}
    else if (input.dataset.inventory) {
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
        if(!data){if(!loading)loading=Promise.all(['reference','heroes','art'].map(name=>fetch(`data/planner/${name}.json?v=20261211-3`).then(r=>{if(!r.ok)throw Error('Data unavailable');return r.json();}))).finally(()=>{loading=null;});[data,heroData,art]=await loading;catalogue();}
        if(ticket!==mountId || !el.isConnected)return;
        load();render();el.addEventListener('click',onClick);el.addEventListener('change',onChange);
        el.addEventListener('input',e=>{if(e.target.hasAttribute('data-search')){query=e.target.value;el.querySelector('[data-rows]').innerHTML=rows();}});
      }catch(_){if(ticket===mountId && el.isConnected)el.innerHTML='<p>The planner data could not load. Check your connection and reopen Planner.</p><button class="btn" data-go="resources">Back to Resources</button>';}
    }
  };
})();
