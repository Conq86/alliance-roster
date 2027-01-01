/* POW's independent planner. Numeric source attribution travels with reference.json. */
(() => {
  'use strict';
  const KEY = 'pow713.planner.v1';
  const Core = window.POWPlannerCore;
  const resources = { badges: 'Badges', electricity: 'Electricity', zent: 'Zent', wood: 'Wood', food: 'Food', steel: 'Steel', blueprints: 'Blueprints', wrenches: 'Wrenches', tokens: 'Vehicle tokens', heroXP: 'Hero EXP', alloy: 'Enhancement alloy' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = n => Number(n).toLocaleString('en', {maximumFractionDigits: 0});
  const title = s => s.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const clone = o => JSON.parse(JSON.stringify(o));
  const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fresh = () => ({version: 3, settings: {}, squads: emptySquads(), current: {}, inventory: {}, plans: [{id: uid(), name: 'My next upgrades', targets: {}}], selected: null});
  let data, loading, entries = [], byKey = new Map(), store, root, section = 'research', tree = null, query = '', changedOnly = false, message = '', storageProblem = '', loadNote = '', oldSave = '', freshStart = false, undo, lastText, syncNote = '';
  let combatData, extras, engine, allianceTechFile = null;
  let mountId = 0, heroData, art, mode = 'progress', faction = '', rosterOnly = false, tableView = false, hideMax = false, zoom = 1, selectedSquad = 0, battleMode = 'field';
  let heroSeen = null;
  let people = null, pickQuery = '';
  const emptySquads = () => ({field: Array.from({length:4},()=>({slots:Array(5).fill(null),type:'shooters',tier:1})),arena:Array.from({length:4},()=>({slots:Array(5).fill(null),type:'shooters',tier:1})),other:Array.from({length:4},()=>({slots:Array(5).fill(null),type:'shooters',tier:1}))});
  const value = key => mode === 'progress' ? current(key) : target(key);
  const heroKey = (id, field='level') => `h:${id}:${field}`;
  const hero = id => heroData.heroes.find(h=>h.id===id);
  const imagePath = path => art['/images/'+path]?.path;
  const picture = (path, cls='', eager=false) => imagePath(path) ? `<img class="${cls}" src="${imagePath(path)}" alt="" ${eager?'loading="eager" fetchpriority="high"':'loading="lazy"'} decoding="async">` : '<span class="p-placeholder" aria-hidden="true">✦</span>';
  const heroPic = (id, eager=false) => picture(`heroes/${id}/icon.avif`, '', eager);
  const heroLevel = id => value(heroKey(id));
  const troopSize = id => {
    const raw=combatData.heroes.find(h=>h.key===id);
    return raw ? combatData.levels[raw.rarity-1][heroLevel(id)-1]?.[2] ?? 0 : 0;
  };
  const squads = () => (mode === 'plan' ? plan().squads || store.squads : store.squads)[battleMode];
  function editableSquadsRoot(){if(!plan().squads)plan().squads=clone(store.squads);return plan().squads;}
  function editableSquads() { if(mode==='plan' && !plan().squads)plan().squads=clone(store.squads); return squads(); }
  function capFor(e){
    if(e.kind==='plugins'){const chip=combatData.chips[value(`cfg:chip:${e.squad}:${e.slot}`)-1];return chip?chip.lv.length-1:0;}
    if(e.kind!=='heroes')return e.max;const id=e.raw.id,f=e.field;
    if(f.startsWith('skill'))return Math.min(e.max,combatData.heroGates.skillCapByRank[(value(heroKey(id,'rank'))||1)-1]);
    /* Enhancement keeps what was typed, up to the item's highest possible max, so entering it before promotion
       loses nothing. The engine and the card count only what the promotion allows. */
    if(['weapon','helmet','armor','boots'].includes(f))return Core.gearMax(combatData.heroGates.gearCap,value(heroKey(id,f+'Quality')));
    return e.max;
  }
  /* The highest value the limits entered right now allow, for the Max button, with the reason when that is
     below the absolute max. Max never lowers a value: the button is off once the value reaches it. */
  function maxFor(e){
    const cap=capFor(e),out=(to,why='',hint='')=>({to:Math.max(0,Math.min(cap,to)),why:to<e.max?why:'',hint});
    if(e.kind!=='heroes')return out(cap);
    const id=e.raw.id,f=e.field,g=combatData.heroGates,rank=value(heroKey(id,'rank'))||1,hq=value('b:headquarters');
    if(f==='level'){
      if(!hq)return out(cap,'','Enter your HQ level under Buildings and Max will stop where your HQ allows.');
      const top=g.heroLevelHq.reduce((n,need,i)=>need<=hq?i+1:n,0);
      return out(top,`HQ ${hq} allows hero level ${top}.`);
    }
    if(f.startsWith('skill'))return out(cap,`Your stars allow skill level ${cap}.`);
    if(f==='rank'){
      const raw=combatData.heroes.find(h=>h.key===id);
      return raw.maxRank>26&&rank<27?out(26,'Awakening is its own step. Mark the hero awakened first.'):out(cap);
    }
    const slot=['weapon','helmet','armor','boots'].find(s=>f===s||f===s+'Promotion'||f===s+'Mythic');
    if(slot){
      const i=['weapon','helmet','armor','boots'].indexOf(slot),q=value(heroKey(id,slot+'Quality')),item=combatData.equip.find(x=>x.slot===i+1&&x.quality===q);
      if(!item)return out(0,'Choose an item first.');
      const gv={level:value(heroKey(id,slot)),promote:value(heroKey(id,slot+'Promotion')),mythic:value(heroKey(id,slot+'Mythic'))},st=Core.gearState(item,g.gearCap,gv);
      if(f===slot)return out(st.maxEnhance,`Your promotion allows enhancement ${st.maxEnhance}.`);
      if(f===slot+'Promotion')return st.promote===0&&st.level<g.gearCap.promoteNeedsEnhance?out(0):out(cap); /* the card already warns why */
      let m=0;while(m<g.gearCap.mythicNeeds.length&&st.level>=g.gearCap.mythicNeeds[m][0]&&st.promote>=g.gearCap.mythicNeeds[m][1])m++;
      const need=g.gearCap.mythicNeeds[m];
      return out(m,need&&m>st.mythic?`Mythic +${m+1} needs enhancement ${need[0]} and ${Core.gearStars(need[1]).stars} promotion stars.`:''); /* the card states the next step */
    }
    if(f==='exclusive'){
      /* The card already says it needs 3 hero stars and HQ 12. */
      if(rank<g.exGate.rank||(hq&&hq<g.exGate.hq))return out(0);
    }
    return out(cap);
  }
  /* Max sits in the shared steppers, so every hero section gets the same button. */
  function maxButton(e,lv){
    if(e.kind!=='heroes')return '';
    return `<button class="p-max" data-p-max="${esc(e.key)}" aria-label="Set ${esc(e.name)} to the highest allowed" ${lv>=maxFor(e).to?'disabled':''}>Max</button>`;
  }
  function maxNote(e){
    if(e.kind!=='heroes')return '';const m=maxFor(e),t=m.why||m.hint;
    return t?`<small class="p-max-why">${esc(t)}</small>`:'';
  }
  function changeLevel(key, level) {
    const e=byKey.get(key); if(!e)return;
    if(key.startsWith('mastery:')&&level>value(key)){
      const primary=value('cfg:mastery-tree')===2?'combat':'support',all=entries.filter(e=>e.key.startsWith('mastery:')),spent=all.reduce((s,e)=>s+value(e.key),0),treeSpent=all.filter(x=>x.group===e.group).reduce((s,e)=>s+value(e.key),0),cap=value('cfg:mastery-level'),secondary=value('mastery:'+(primary==='support'?'S':'C')+'11-1')*5;
      if(!value('cfg:mastery-tree')||cap<e.tier||(e.group==='combat'&&cap<30)||treeSpent<Math.max(e.raw.needPoints||0,Math.floor(e.tier/10)*5)||spent+level-value(key)>cap||(e.group!==primary&&treeSpent+level-value(key)>secondary)){message='This mastery needs an eligible level, specialization and enough unspent points. Cognitive Boost unlocks points in the other path.';render();return;}
    }
    checkpoint();
    if(key.startsWith('cfg:card:')&&level>0){const side=mode==='plan'?plan().targets:store.current;for(const e of entries.filter(e=>e.key.startsWith('cfg:card:')))if(e.key!==key&&value(e.key)===level)side[e.key]=0;}
    const min=mode==='plan'&&!key.startsWith('cfg:')&&!(key.startsWith('plugin:')&&target('cfg:chip:'+key.slice(7))!==current('cfg:chip:'+key.slice(7)))?current(key):0;
    if(key.startsWith('cfg:chip:')&&level!==value(key))(mode==='plan'?plan().targets:store.current)['plugin:'+key.slice(9)]=0;
    if(key.startsWith('part:')&&mode==='progress'&&level!==value(key))delete store.current['cfg:partexp:'+key.slice(5)];
    (mode==='progress'?store.current:plan().targets)[key]=Math.max(min,Math.min(capFor(e),level));
    if(key.startsWith('h:') && key.endsWith(':level')) {
      const id=key.split(':')[1],side=mode==='progress'?store.current:plan().targets;
      if(value(key)>0 && !value(heroKey(id,'skill1')))side[heroKey(id,'skill1')]=1;
      if(value(key)===0){
        const sets=mode==='progress'?[store.squads,...store.plans.filter(p=>!p.targets[key]).map(p=>p.squads).filter(Boolean)]:[editableSquadsRoot()];
        for(const set of sets)for(const list of Object.values(set))for(const q of list)q.slots=q.slots.map(v=>v===id?null:v);
      }
    }
    if(key.startsWith('h:')){const id=key.split(':')[1],side=mode==='progress'?store.current:plan().targets,raw=combatData.heroes.find(h=>h.key===id);if(value(heroKey(id))>0){side[heroKey(id,'rank')]=Math.max(1,value(heroKey(id,'rank')));raw.skills.forEach((sk,i)=>{if(value(heroKey(id))>=sk.level&&value(heroKey(id,'rank'))>=sk.unlock&&!value(heroKey(id,'skill'+(i+1))))side[heroKey(id,'skill'+(i+1))]=1;});}}
    if(key.startsWith('h:'))tidyHero(key.split(':')[1]);
    save(); message=''; render();
  }
  /* Keep a hero's parts consistent after any change: enhancement within the max that the item and its
     promotion allow, no promotion or mythic on items below D5, skills within the rank's skill cap. */
  function tidyHero(id){
    const side=mode==='progress'?store.current:plan().targets,floor=k=>mode==='plan'?current(k):0,fit=(k,v)=>{const n=Math.max(floor(k),v);if(value(k)!==n)side[k]=n;};
    for(const slot of ['weapon','helmet','armor','boots']){
      const q=value(heroKey(id,slot+'Quality'));
      if(q!==5){fit(heroKey(id,slot+'Promotion'),0);fit(heroKey(id,slot+'Mythic'),0);}
      if(!q)fit(heroKey(id,slot),0);
      fit(heroKey(id,slot),Math.min(value(heroKey(id,slot)),capFor(byKey.get(heroKey(id,slot)))));
    }
    for(const i of [1,2,3,4]){const k=heroKey(id,'skill'+i),e=byKey.get(k);if(e)fit(k,Math.min(value(k),capFor(e)));}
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
  const target = key => key.startsWith('cfg:') ? (plan().targets[key] ?? current(key)) : key.startsWith('plugin:')&&target('cfg:chip:'+key.slice(7))!==current('cfg:chip:'+key.slice(7)) ? (plan().targets[key]||0) : Math.max(current(key), plan().targets[key] || 0);
  const duration = Core.formatDuration;
  const SETTINGS = {refTimers:[0,1],researchSpeed:[0,10000],constructionSpeed:[0,10000],seasonSpeed:[0,10000],freeResearch:[0,10000],freeConstruction:[0,10000],badgeDiscount:[0,100],researchDiscount:[0,100],constructionDiscount:[0,100],researchQueues:[1,3],constructionQueues:[1,4],vehicleRank:[0,7],vehicleSuper:[0,52]};
  const setting = key => store?.settings?.[key] ?? ({researchQueues: current('b:lab-no-2') ? 2 : 1, constructionQueues: 1}[key] ?? 0);
  const timerKind = e => e.kind === 'research' ? 'research' : (e.kind === 'buildings' || (e.kind === 'seasons' && e.group === 'season')) ? 'construction' : null;
  const miaSkill = () => current(heroKey('mia')) ? current(heroKey('mia', 'skill' + ((extras.vehicle.upgrade.expert?.skill ?? 2) + 1))) : 0;
  const vehicleOptions = () => ({rank: setting('vehicleRank'), mia: Core.miaBonus(extras.vehicle.upgrade.expert, miaSkill()), superUpgrades: setting('vehicleSuper') * ((extras.vehicle.upgrade.ranks.find(r => r.super)?.super?.upgrades) || 0)});
  const itemKey=id=>({'hero-exp':'heroXP','enhancement-alloy':'alloy',Wood:'wood',Food:'food',Steel:'steel',Zent:'zent',Electricity:'electricity',Badge:'badges'}[id]||id.toLowerCase().replace(/ /g,'-'));
  function combatState(read=value) {
    const a={building:{},research:{},vehicle:{level:read('v:level'),mods:{},chips:[]},levels:{},decor:{},season:read('cfg:season'),mastery:{},owned:{}};
    for(const e of entries){const lv=read(e.key);if(e.kind==='research')a.research[e.raw.referenceId]=lv;else if(e.kind==='buildings')a.building[e.raw.id==='formation'?'formation-'+(e.copy||1):e.raw.id]=lv;else if(e.group==='season')a.building[e.raw.id]=lv;else if(e.kind==='account'){if(e.group==='decor')a.decor[e.key.slice(2)]=lv;else(a.levels[e.group]||={})[e.raw.id]=lv;}}
    const special=data.vehicle_modifications.nodes.filter(n=>n.currency!=='blueprint');special.forEach((n,i)=>{if(combatData.vehicle.mods[i])a.vehicle.mods[combatData.vehicle.mods[i].id]=read('m:'+n.node);});a.vehicle.blueprints=data.vehicle_modifications.nodes.filter(n=>n.currency==='blueprint').reduce((n,m)=>n+read('m:'+m.node),0);
    for(const e of entries.filter(e=>e.key.startsWith('mastery:')))a.mastery[e.raw.id]=read(e.key);
    a.moonlit=Array.from({length:4},(_,q)=>Array.from({length:3},(_,slot)=>combatData.moonlit[read(`cfg:card:${q}:${slot}`)-1]?.id||''));
    a.vehicle.chips=Array.from({length:4},(_,q)=>({items:Array.from({length:4},(_,slot)=>{const c=combatData.chips[read(`cfg:chip:${q}:${slot}`)-1],lv=c?.lv[Math.min(read(`plugin:${q}:${slot}`),(c?.lv.length||1)-1)]||[0,0];return {id:c?.id||'',rank:lv[0],grade:lv[1]};})}));
    for(const raw of combatData.heroes){const id=raw.key,get=f=>read(heroKey(id,f));if(!get('level'))continue;
      a.owned[id]={heroId:id,level:get('level'),rank:get('rank')||1,skills:[1,2,3,4].map(i=>get('skill'+i)||1),gear:['weapon','helmet','armor','boots'].map((slot,i)=>{const q=get(slot+'Quality'),e=combatData.equip.find(e=>e.slot===i+1&&e.quality===q);return {id:e?combatData.keys.equip[e.id]:'',level:get(slot),promote:get(slot+'Promotion'),mythic:get(slot+'Mythic')};}),ex:{star:get('exclusive'),bt:get('breakthrough')},intensify:get('honor'),outfits:raw.outfits.filter(o=>!o.default&&get('outfit-'+o.key)).map(o=>o.key)};
    }return a;
  }
  const gateCache = new Map();
  function treeGates(t){if(!gateCache.has(t.id))gateCache.set(t.id,(t.unlockRequirements||[]).map(g=>Core.parseGate(g,data.research)));return gateCache.get(t.id);}
  function treeProgress(id,read=value){const list=entries.filter(e=>e.kind==='research'&&e.group===id);return Core.treePercent(list.reduce((s,e)=>s+read(e.key),0),list.reduce((s,e)=>s+e.max,0));}
  function gateCheck(t,read=value){return Core.gateStatus(treeGates(t),{building:id=>read('b:'+id),treePercent:id=>treeProgress(id,read)});}
  const gateText=g=>`<span class="p-gate ${g.met===false?'no':'yes'}">${g.met===false?'🔒':'✓'} ${esc(g.label)}</span>`;
  function planCard(){const c=total();return `<button class="p-plan-card" data-section="plans"><small>${esc(plan().name)}</small><strong>${c.count?`${fmt(c.count)} upgrade${c.count===1?'':'s'}`:'No upgrades planned'}</strong><span>${c.count?`${duration(c.time)} work`:mode==='plan'?'Raise levels to add them here':'Switch to Plan to add targets'} →</span></button>`;}
  function ribbon(){
    if(section==='plans')return '';
    const cell=(label,big,small)=>`<div><small>${label}</small><strong>${big}</strong><span>${small}</span></div>`;
    let cells='';
    if(section==='research'){
      const list=entries.filter(e=>e.kind==='research'&&(!tree||e.group===tree)),c=emptyCost();let max=0,done=0;
      for(const e of list){const next=costs(e,value(e.key),e.max);c.amounts.badges=(c.amounts.badges||0)+(next.amounts.badges||0);c.time+=next.time;max+=e.max;done+=value(e.key);}
      const have=store.inventory.badges;
      cells=cell(`${tree?'This tree':'All research'} · badges left`,fmt(c.amounts.badges||0),have===undefined?'Add your badges in Plans to see the gap':`${fmt(Math.max(0,(c.amounts.badges||0)-have))} still to collect`)+cell('Research time left',duration(c.time),`${fmt(done)} / ${fmt(max)} levels · ${Math.round(done/max*100)}%`);
    }else if(section==='vehicle'){
      const lv=current('v:level'),run=Core.vehicleUpgrade(extras.vehicle.upgrade,{from:lv,...vehicleOptions()}),mods=entries.filter(e=>e.kind==='mods'),w=mods.reduce((s,e)=>s+(costs(e,current(e.key),e.max).amounts.wrenches||0),0);
      cells=cell('Blueprints to level 350',fmt(run.blueprints),`From level ${lv} · ${extras.vehicle.upgrade.ranks[setting('vehicleRank')]?.name||'Intern'}`)+cell('Wrenches left on mods',fmt(w),`${mods.filter(e=>current(e.key)>=e.max).length} / ${mods.length} mods complete`);
    }else if(section==='buildings'){
      const list=entries.filter(e=>e.kind==='buildings');let time=0,done=0,max=0;for(const e of list){time+=costs(e,current(e.key),e.max).time;done+=current(e.key);max+=e.max;}
      cells=cell('HQ level',fmt(current('b:headquarters')),`Laboratory ${current('b:laboratory')} · Lab No.2 ${current('b:lab-no-2')||'not built'}`)+cell('Build time to max all',duration(time),`${fmt(done)} / ${fmt(max)} levels`);
    }
    return `<div class="p-totals-ribbon">${cells}${planCard()}</div>`;
  }
  function timerSettings(){const field=([key,label,hint])=>{const [min,max]=SETTINGS[key];return `<label>${label}<input type="number" inputmode="decimal" data-timer="${key}" min="${min}" max="${max}" step="${key.endsWith('Queues')?1:'any'}" value="${setting(key)}">${hint?`<small>${hint}</small>`:''}</label>`;};
    return `<details class="p-timer-settings" data-keep="timers"><summary>Speed, free timers, queues & cost reductions</summary><p>Enter your combined bonuses from the game. Bonuses apply to every level separately, the same way the game does it.</p><label>Refugee bonuses <select data-timer="refTimers"><option value="0">Included in my game totals</option><option value="1" ${setting('refTimers')?'selected':''}>Add Villa and Bookstore to my entries</option></select></label><h4>Research</h4><div class="p-detail-grid">${[['researchSpeed','Research speed %'],['freeResearch','Free research minutes'],['researchQueues','Research queues','2 once Lab No.2 is built'],['badgeDiscount','Badge cost reduction %'],['researchDiscount','Research resource reduction %']].map(field).join('')}</div><h4>Construction</h4><div class="p-detail-grid">${[['constructionSpeed','Construction speed %'],['seasonSpeed','Extra season building speed %'],['freeConstruction','Free construction minutes'],['constructionQueues','Construction queues'],['constructionDiscount','Construction resource reduction %']].map(field).join('')}</div><button class="btn primary" data-action="timers-save">Apply settings</button></details>`;}

  // Alliance Tech: the game's Combat tab order (Rider, Shooter, Assaulter in each row) and POW's shared levels.
  function allianceOrder(){
    const rows=extras.alliance?.rows||[],at=new Map();rows.forEach((r,i)=>r.ids.forEach((id,j)=>at.set(id,{i,j,label:r.label})));
    return {order:e=>{const p=at.get(e.raw.id);return p?p.i*10+p.j:999;},label:e=>at.get(e.raw.id)?.label||''};
  }
  // POW's levels: the collector's alliance tech file when it is listed and checked, else the saved ones in extras.json.
  const powTech=()=>Core.allianceLevels(extras.alliance,allianceTechFile,'P0W');
  const allianceDay=()=>new Date((powTech().asOf||'')+'T12:00:00').toLocaleDateString('en',{month:'short',day:'numeric'});
  function allianceIntro(){
    const a=extras.alliance;if(!a)return '';
    const day=allianceDay(),fromGame=powTech().source==='game';
    return `<div class="p-alliance-intro"><p class="p-note">Alliance Tech adds troop ATK and DEF to squad power for the troop type each squad uses. It does not change hero power, the same as the game's hero power screen. Speed, tent, Develop and Dominator techs are not counted, because the game data has no numbers for them yet.</p><button class="btn" data-action="alliance-pow">Use POW's levels (${esc(day)}${fromGame?', read from the game':''})</button></div>`;
  }
  function accountView(){
    const seasonNames={0:'Pre-season',1:'S1 · Clash of Thrones',3:'S2 · Everfrost Era',4:'S3 · Dinosaur Origin',5:'S4 · Moonlit Elegy'},season=value('cfg:season');
    let html=section==='seasons'?`<div class="p-tools"><label>Server 713 season<select data-level="cfg:season" data-side="${mode==='plan'?'target':'current'}">${Object.entries(seasonNames).map(([id,label])=>`<option value="${id}" ${season===Number(id)?'selected':''}>${label}</option>`).join('')}</select></label></div><p class="p-note">Season building bonuses apply to field squads for the selected season. Arena and truck calculations exclude them. Season progress stays saved when you switch seasons.</p>`:timerSettings();
    if(section==='seasons'){const spent=entries.filter(e=>e.key.startsWith('mastery:')).reduce((s,e)=>s+value(e.key),0);html+=`<div class="p-mastery-header p-tools"><label>Mastery level${stepper(byKey.get('cfg:mastery-level'))}</label><label>Specialization<select data-level="cfg:mastery-tree" data-side="${mode==='plan'?'target':'current'}">${[[0,'Choose path'],[1,'Support'],[2,'Combat (level 30+)']].map(([n,label])=>`<option value="${n}" ${value('cfg:mastery-tree')===n?'selected':''}>${label}</option>`).join('')}</select></label><strong>${Math.max(0,value('cfg:mastery-level')-spent)} points left · ${spent} spent</strong></div>`;}
    const list=entries.filter(e=>e.kind===section&&e.name.toLowerCase().includes(query.toLowerCase())&&(!hideMax||value(e.key)<e.max));
    const groups=section==='seasons'?['season','support','combat']:combatData.sources.map(s=>s.key).filter(k=>!['formation','season'].includes(k)).concat('decor');
    for(const group of groups){const items=list.filter(e=>e.group===group&&(!e.raw.season||section!=='seasons'||e.raw.season===season));if(!items.length)continue;
      const ally=group==='alliance'?allianceOrder():null;if(ally)items.sort((x,y)=>ally.order(x)-ally.order(y));
      html+=`<details class="p-bonus-group" data-keep="bonus:${esc(group)}" ${group==='season'||group==='alliance'?'open':''}><summary>${esc(combatData.sources.find(s=>s.key===group)?.name||({support:'Support mastery',combat:'Combat mastery',decor:'Decorations'}[group]))} <span>${items.filter(e=>value(e.key)).length} / ${items.length}</span></summary>${ally?allianceIntro():''}<div class="p-building-grid">${items.map(e=>`<article class="p-building p-bonus"><div><h3>${esc(e.name)}</h3>${e.tier?`<small>Mastery level ${e.tier}</small>`:''}${ally?`<small>${esc(ally.label(e))}</small>`:''}${stepper(e)}<p>${e.raw.description?esc(e.raw.description.replace(/###|% when/g,m=>m==='###'?(e.raw.values[value(e.key)-1]||'0'):m)):Object.entries(e.raw.fx||{}).map(([id,values])=>`${esc(combatData.effectNames[id]?.[0]||id)} +${values[value(e.key)-1]||0}${combatData.effectNames[id]?.[1]?'%':''}`).join(' · ')}</p>${group==='season'?`<button data-detail="${e.key}">Upgrade costs & timers</button><small>${duration(costs(e,value(e.key),e.max).time)} to max</small>`:''}</div></article>`).join('')}</div></details>`;
    }return html;
  }
  function catalogue() {
    entries = [];
    for (const t of data.research) for (const n of t.nodes) entries.push({key: `r:${t.id}:${n.id}`, kind: 'research', group: t.id, name: n.name, max: n.maxLevel, raw: n, tree: t});
    for (const b of data.buildings) entries.push({key: `b:${b.id}`, kind: 'buildings', name: title(b.id), max: b.maxLevel, raw: b});
    entries.push({key: 'v:level', kind: 'vehicle', name: 'Vehicle level', max: data.vehicle_levels.maxLevel, raw: data.vehicle_levels});
    for (const n of data.vehicle_modifications.nodes) entries.push({key: `m:${n.node}`, kind: 'mods', name: `${n.order}. ${n.name}`, max: n.maxLevel, raw: n});
    PARTS.forEach((p,i)=>entries.push({key:`part:${i}`,kind:'parts',name:`${p.name}`,max:extras.vehicle.upgrade.parts.pool.length+1,raw:p,slot:i},{key:`cfg:partexp:${i}`,kind:'settings',name:`${p.name} EXP`,max:Math.max(...extras.vehicle.upgrade.parts.pool),raw:{}}));
    for(const [id,count] of Object.entries(Core.BUILDING_COPIES)) {
      const b=data.buildings.find(b=>b.id===id);
      for(let i=2;i<=count;i++)entries.push({key:`b:${id}:${i}`,kind:'buildings',name:`${title(id)} ${i}`,max:b.maxLevel,raw:b,copy:i});
    }
    for(const h of heroData.heroes) {
      const raw=combatData.heroes.find(x=>x.key===h.id);
      const fields={level:175,rank:raw.maxRank,exclusive:raw.ex.star?.length||0,breakthrough:raw.ex.bt?.length||0,honor:500};
      raw.skills.forEach((sk,i)=>fields['skill'+(i+1)]=Math.max(...sk.variants.map(v=>v[1].length)));
      for(const slot of ['weapon','helmet','armor','boots']){fields[slot]=100;fields[slot+'Promotion']=30;fields[slot+'Quality']=5;fields[slot+'Mythic']=6;}
      for(const o of raw.outfits.filter(o=>!o.default))fields['outfit-'+o.key]=1;
      for(const [field,max] of Object.entries(fields))entries.push({key:heroKey(h.id,field),kind:'heroes',name:`${h.name} ${field.replace(/([A-Z])/g,' $1').replace(/skill(\d)/,'skill $1').toLowerCase()}`,max,raw:h,field});
    }
    for(let q=0;q<4;q++){for(let slot=0;slot<4;slot++)entries.push({key:`cfg:chip:${q}:${slot}`,kind:'settings',name:`Squad ${q+1} plugin ${slot+1}`,max:combatData.chips.length,raw:{}},{key:`plugin:${q}:${slot}`,kind:'plugins',name:`Plugin ${slot+1} upgrade`,max:80,raw:{},squad:q,slot});for(let slot=0;slot<3;slot++)entries.push({key:`cfg:card:${q}:${slot}`,kind:'settings',name:`Squad ${q+1} card ${slot+1}`,max:combatData.moonlit.length,raw:{}});}
    entries.push({key:'cfg:mastery-level',kind:'settings',name:'Season mastery level',max:999,raw:{}},{key:'cfg:mastery-tree',kind:'settings',name:'Specialization',max:2,raw:{}});
    entries.push({key:'cfg:season',kind:'settings',name:'Current season',max:5,raw:{}});
    for(const src of combatData.sources.filter(s=>s.key!=='formation'))for(const it of src.items)entries.push({key:`a:${src.key}:${it.id}`,kind:src.key==='season'?'seasons':'account',group:src.key,name:it.name,max:it.max,raw:it});
    const seasonItems=new Set(combatData.sources.find(s=>s.key==='season').items.map(i=>i.id));for(const [id,rows] of Object.entries(combatData.buildingSteps))if(id.startsWith('season-')&&!seasonItems.has(id))entries.push({key:`a:season:${id}`,kind:'seasons',group:'season',name:title(id.split('/')[1]),max:rows.length,raw:{id,name:title(id.split('/')[1]),season:Number(id[7])+1}});
    for(const it of combatData.decor)entries.push({key:`d:${combatData.keys.decor[it.id]}`,kind:'account',group:'decor',name:it.name,max:it.max,raw:it});
    for(const [tree,t] of Object.entries(extras.mastery))for(const tier of t.tiers)for(const n of tier.nodes)entries.push({key:`mastery:${n.id}`,kind:'seasons',group:tree,name:n.name,max:n.maxPoints,raw:n,tier:tier.level});
    for(const p of PARTS)resources['part-'+p.id]=`Lv.1 ${p.name} modules`;resources['plugin-exp']='Tactical Plugin EXP';resources['common-plugin-material']='Common plugin materials';resources['advanced-plugin-material']='Advanced plugin materials';for(const c of combatData.chips)resources['plugin-copy-'+c.id]=c.name+' copies';
    for(const e of refBuildings()){
      const role=extras.refugees.roles[e.raw.id];
      for(let i=0;i<4;i++)entries.push({key:refKey(e.key,i),kind:'settings',name:e.name+' '+role.job+' '+(i+1),max:54,raw:{},refBuilding:e.key});
    }
    for(const g of ['C','A','S'])resources['ref-'+g]=grades[g]+' refugee fragments';
    byKey = new Map(entries.map(e => [e.key, e]));
  }
  // Strict for nothing but the file's shape. With a report, an entry this version can't use is left out
  // (or pulled back into range) and counted, instead of throwing the whole save away.
  function validate(raw, report) {
    const loose=!!report, bad=msg=>{if(!loose)throw Error(msg);report.skipped++;};
    if (!raw || typeof raw!=='object' || ![1,2,3].includes(raw.version)) throw Error('This is not a POW Planner backup.');
    if (!Array.isArray(raw.plans) || raw.plans.length < 1 || raw.plans.length > 30) {if(!loose)throw Error('This is not a POW Planner backup (1–30 plans required).');report.skipped++;}
    const levels = obj => {
      if(raw.version<3&&obj&&typeof obj==='object'){obj={...obj};for(const key of Object.keys(obj)){if(key.endsWith(':stars')){obj[key.replace(/:stars$/,':rank')]=obj[key]*5+1;delete obj[key];}else if(key.endsWith(':skill4'))obj[key]=Math.min(1,obj[key]);else if(key.endsWith(':exclusive'))obj[key]=Math.min(byKey.get(key)?.max||0,obj[key]);}}
      let out = {};
      if (loose) { const r=Core.cleanLevels(obj,key=>byKey.get(key)?.max); report.skipped+=r.dropped+r.clamped; out=r.out; }
      else {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error('Invalid progress data.');
        for (const [key, value] of Object.entries(obj)) {
          const e = byKey.get(key);
          if (!e || !Number.isInteger(value) || value < 0 || value > e.max) throw Error('Unknown item or invalid level in backup.');
          out[key] = value;
        }
      }
      if(raw.version<3)for(const rawHero of combatData.heroes)for(const slot of ['weapon','helmet','armor','boots'])if(out[heroKey(rawHero.key,slot)]||out[heroKey(rawHero.key,slot+'Promotion')])out[heroKey(rawHero.key,slot+'Quality')]=5;
      for(const rawHero of combatData.heroes){const id=rawHero.key,lv=out[heroKey(id)]||0;if(lv){out[heroKey(id,'rank')]=Math.max(1,out[heroKey(id,'rank')]||0);rawHero.skills.forEach((sk,i)=>{if(lv>=sk.level&&out[heroKey(id,'rank')]>=sk.unlock)out[heroKey(id,'skill'+(i+1))]||=1;});}}
      return out;
    };
    const squads = value => {try{return readSquads(value);}catch(e){if(!loose)throw e;report.skipped++;return undefined;}};
    const out = {version: 3, settings: {}, squads: squads(raw.squads)||emptySquads(), current: levels(raw.current), inventory: {}, plans: [], selected: null};
    for(const [key,[min,max]] of Object.entries(SETTINGS)){const v=raw.settings?.[key];if(v===undefined)continue;if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max){bad('Invalid planner setting.');continue;}out.settings[key]=v;}
    const ids = new Set();
    for (const p of (Array.isArray(raw.plans)?raw.plans:[]).slice(0,30)) {
      if (!p || typeof p.id !== 'string' || !/^[\w-]{1,80}$/.test(p.id) || ids.has(p.id) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80) {bad('Invalid or duplicate plan.');continue;}
      const ps=p.squads?squads(p.squads):undefined;
      ids.add(p.id); out.plans.push({id: p.id, name: p.name.trim(), targets: levels(p.targets), ...(ps ? {squads:ps} : {})});
    }
    if(!out.plans.length)out.plans=fresh().plans;
    if (!raw.inventory || typeof raw.inventory !== 'object' || Array.isArray(raw.inventory)) bad('Invalid inventory.');
    else for (const [key, value] of Object.entries(raw.inventory)) {
      if (!Object.hasOwn(resources, key) || !Number.isSafeInteger(value) || value < 0 || value > 1e15) {bad('Invalid inventory amount.');continue;}
      out.inventory[key] = value;
    }
    out.selected = ids.has(raw.selected) ? raw.selected : out.plans[0].id;
    const pl = raw.player;
    if (pl && typeof pl === 'object' && typeof pl.uid === 'string' && /^\d{1,24}$/.test(pl.uid) && typeof pl.name === 'string' && pl.name.length <= 60 && typeof pl.alliance === 'string' && /^[a-z0-9][a-z0-9_-]{0,30}$/.test(pl.alliance))
      out.player = {uid: pl.uid, name: pl.name, alliance: pl.alliance};
    return out;
  }
  let persistAsked = false;
  // Who you are is kept once for the whole site (me-core.js, shared with My Player, HQ and Canyon Clash).
  // The planner keeps a copy in its own save only so a backup carries it; the site's link always wins.
  function syncMe() {
    if (!window.POWMe || !store) return;
    const me = window.POWMe.get();
    if (me) store.player = {uid: me.uid, name: me.name, alliance: me.alliance}; else delete store.player;
  }
  /* Saving. Every open copy of the planner on this device (the POW app, browser tabs) shares one save.
     lastText is the save as this copy last read or wrote it. If another copy has saved since, this copy is
     out of date: writing its whole store would wipe the other copy's work (Dec 15: KelGris kept Research
     but lost Buildings, Heroes, Squads and Vehicle). So it loads the newer save instead and says so. */
  const RESTORE = KEY + '.restore', RESTORE_MAX = 5, RESTORE_GAP = 30 * 60e3;
  function readSaved() { try { return localStorage.getItem(KEY); } catch (_) { return undefined; } }
  function outOfDate() { const now = readSaved(); return lastText !== undefined && now !== undefined && now !== null && now !== lastText; }
  function adoptNewer(note) {
    // This page's own copy becomes a restore point if it held more than the save it gives way to.
    const mine = store ? JSON.stringify(store) : null;
    store = null; undo = null; load(); syncNote = note;
    if (mine && levelCount(mine) - levelCount(lastText || '') >= 5) keepRestorePoint(mine, lastText || '', 'other');
  }
  function save() {
    freshStart = false; syncMe();
    if (outOfDate()) { adoptNewer('Your last change was not saved: this page was out of date, so it loaded the newer progress saved in another window or the app. Make that change again.'); return false; }
    const text = JSON.stringify(store), prev = readSaved();
    if (prev && prev !== text) keepRestorePoint(prev, text);
    try { localStorage.setItem(KEY, text); if (localStorage.getItem(KEY) !== text) throw Error('not kept'); lastText = text; storageProblem = ''; syncNote = ''; }
    catch (_) { storageProblem = 'This browser is not saving your changes (private mode, an in-app browser or full storage). They last until you close this page. Export a backup, or use the POW app.'; return false; }
    // Ask the browser to keep this site's data instead of clearing it to free space. Installed apps get this by default.
    if (!persistAsked && navigator.storage?.persist) { persistAsked = true; navigator.storage.persisted().then(yes => yes || navigator.storage.persist()).catch(() => {}); }
    return true;
  }
  // Restore points: the last few saves before they were replaced, one every 30 minutes at most, plus one
  // whenever a save would drop five or more levels at once (Undo, Apply, Import, Clear). Kept on this device.
  function levelCount(text) { try { const r = JSON.parse(text); return [r.current, ...(r.plans || []).map(p => p.targets)].reduce((n, o) => n + Object.values(o || {}).filter(v => v > 0).length, 0); } catch (_) { return 0; } }
  function restorePoints() { try { const r = JSON.parse(localStorage.getItem(RESTORE) || '[]'); return Array.isArray(r) ? r.filter(p => p && typeof p.text === 'string' && typeof p.at === 'number') : []; } catch (_) { return []; } }
  function keepRestorePoint(prev, next, force) {
    const list = restorePoints(), last = list[0], had = levelCount(prev);
    if (!had || (!force && last && Date.now() - last.at < RESTORE_GAP && had - levelCount(next) < 5)) return;
    if (last && last.text === prev) return;
    list.unshift({at: Date.now(), levels: had, text: prev, ...(force ? {other: force === 'other'} : {})});
    for (let n = Math.min(list.length, RESTORE_MAX); n > 0; n--) { try { localStorage.setItem(RESTORE, JSON.stringify(list.slice(0, n))); return; } catch (_) {} }
  }
  function restoreFrom(at) {
    const p = restorePoints().find(x => x.at === at); if (!p) return;
    let restored; try { restored = validate(JSON.parse(p.text), {skipped: 0}); } catch (_) { message = 'That restore point could not be read.'; render(); return; }
    keepRestorePoint(JSON.stringify(store), p.text, true); checkpoint(); store = restored; if (!store.plans.some(x => x.id === store.selected)) store.selected = store.plans[0].id;
    if (save()) message = `Restored the save from ${new Date(p.at).toLocaleString()}. Undo puts back what you had.`;
    render();
  }
  // If another window or the app replaced this page's work with a save holding far fewer levels, say so
  // where it can't be missed. Drops made on this page (deleting a plan, Undo) were seen, so they don't count.
  function lossHint() {
    const p = restorePoints()[0]; if (!p || !p.other || Date.now() - p.at > 3 * 864e5) return '';
    let seen = 0; try { seen = Number(localStorage.getItem(RESTORE + '.seen')) || 0; } catch (_) {}
    const now = levelCount(JSON.stringify(store)), gap = (p.levels || 0) - now;
    if (seen === p.at || gap < 10) return '';
    return `<p class="planner-notice">Your save has ${fmt(gap)} fewer levels than it had on ${esc(new Date(p.at).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}))}. <button class="link-button" data-action="restore" data-at="${p.at}">Restore that save</button> <button class="link-button" data-action="restore-keep" data-at="${p.at}">Keep what I have</button></p>`;
  }
  function restoreList() {
    const list = restorePoints(); if (!list.length) return '';
    return `<div class="p-restore"><h3>Restore points on this device</h3><p>The planner keeps your last ${RESTORE_MAX} saves from before big changes, at most one every 30 minutes. Use one if progress went missing.</p><ul>${list.map(p => `<li><span>${esc(new Date(p.at).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}))} · ${fmt(p.levels || 0)} levels set</span><button class="btn" data-action="restore" data-at="${p.at}">Restore</button></li>`).join('')}</ul></div>`;
  }
  // Another window or the app saved: take its save, so this page never writes an old copy over it.
  function syncFromOthers(note) {
    if (!store || !root || !root.isConnected || !outOfDate()) return;
    adoptNewer(note); render();
  }
  // A copy of the old save stays on this device before anything replaces it. The first copy is kept,
  // because it is the one that still holds the member's real progress.
  function keepCopy(suffix, text) {
    try { if (!localStorage.getItem(KEY + suffix)) localStorage.setItem(KEY + suffix, text); return true; } catch (_) { return false; }
  }
  function load() {
    if (store) return;
    store = fresh(); store.selected = store.plans[0].id;
    let saved = null;
    try { saved = localStorage.getItem(KEY); lastText = saved; }
    catch (_) { storageProblem = 'This browser is blocking saved data (private mode or an in-app browser). Changes last until you close this page. Export a backup, or use the POW app.'; return; }
    if (!saved) { freshStart = true; return; }
    let raw;
    try { raw = JSON.parse(saved); } catch (_) { raw = null; }
    const report = {skipped: 0};
    try {
      if (raw && raw.version < 3) keepCopy('.before-v3', saved);
      store = validate(raw, report);
    } catch (_) {
      oldSave = keepCopy('.unreadable', saved) ? '.unreadable' : '';
      loadNote = 'Your saved planner could not be read, so it started empty. ' + (oldSave ? 'A copy of the old save is kept on this device.' : 'Export a backup before you leave.');
      return;
    }
    if (report.skipped) {
      oldSave = keepCopy('.backup', saved) ? '.backup' : '';
      loadNote = `Your progress loaded. ${report.skipped} old ${report.skipped === 1 ? 'entry was' : 'entries were'} out of range for this version and ${report.skipped === 1 ? 'was' : 'were'} fixed or left out.` + (oldSave ? ' A copy of the old save is kept on this device.' : '');
      save();
    }
  }
  function downloadOldSave() {
    let text = null; try { text = localStorage.getItem(KEY + oldSave); } catch (_) {}
    if (!text) return;
    const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
    const a = document.createElement('a'); a.href = url; a.download = `pow-planner-old-save-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function checkpoint() { undo = clone(store); }
  function emptyCost() { return {amounts: {}, missing: new Set(), time: 0, baseTime:0, power: 0, timeBy: {research: 0, construction: 0}, jobs: {research: [], construction: []}}; }
  function add(cost, key, value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) cost.missing.add(key);
    else if (key === 'time') {
      cost.baseTime+=value;
      const research=cost.timerKind==='research',kind=research?'research':'construction';
      const [boost,seconds]=cost.refTimer||[0,0];
      const speed=setting(kind+'Speed')+boost+(cost.timerKind==='seasons'?setting('seasonSpeed'):0);
      const minutes=setting(research?'freeResearch':'freeConstruction')+seconds/60;
      const t=Core.adjustTime(value,speed,minutes);
      cost.time+=t;cost.timeBy[kind]+=t;
    }
    else cost.amounts[key] = (cost.amounts[key] || 0) + (cost.cuts?.[key] ? Core.reduce(value, cost.cuts[key]) : value);
  }
  function costs(e, from, to) {
    const c = emptyCost(), n = e.raw;c.timerKind=e.kind;
    if(setting('refTimers')&&timerKind(e)&&to>from){
      const id=e.kind==='research'?'bookstore':'villa';
      c.refTimer=refTotals(extras.refugees.roles[id],crew('b:'+id,target));
    }
    const cut=e.kind==='research'?setting('researchDiscount'):e.kind==='buildings'?setting('constructionDiscount'):0;
    c.cuts={badges:setting('badgeDiscount'),...(cut?{wood:cut,food:cut,steel:cut,electricity:cut,zent:cut}:{})};
    if(e.kind==='plugins'&&target(`cfg:chip:${e.squad}:${e.slot}`)!==current(`cfg:chip:${e.squad}:${e.slot}`))from=0;
    if(e.refBuilding){
      for(const [g,n] of Object.entries(refFees(from,to)))add(c,'ref-'+g,n);
      return c;
    }
    if(e.kind==='settings'&&e.key.startsWith('cfg:chip:')&&to!==from){const chip=combatData.chips[to-1];if(chip)add(c,'plugin-copy-'+chip.id,1);return c;}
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
      const raw=combatData.heroes.find(h=>h.key===n.id),f=e.field;
      const pairs=(rows,start,end)=>{for(let i=start;i<end;i++){if(!rows?.[i]){c.missing.add('upgrade materials');continue;}for(const [id,amount] of rows[i])add(c,itemKey(id),amount);}};
      if(f==='level'){if(!from)pairs(raw.cost.unlock,0,1);pairs(combatData.costs.level,Math.max(1,from)-1,to-1);}
      else if(f==='rank')pairs(raw.cost.rank,Math.max(1,from)-1,to-1);
      else if(f==='exclusive'||f==='breakthrough')pairs(raw.cost[f==='exclusive'?'ex':'bt'],from,to);
      else if(f==='honor')for(let i=from;i<to;i++)add(c,raw.cost.unlock[0][0][0],combatData.costs.intensify[i]);
      else if(f.startsWith('skill'))pairs(combatData.costs.skill[raw.rarity],Math.max(1,from)-1,to-1);
      else if(f.startsWith('outfit-')||f.endsWith('Quality')){if(to>from)c.missing.add('acquisition price');}
      else if(f.endsWith('Promotion'))pairs(combatData.costs.promote,from,to);
      else if(f.endsWith('Mythic'))pairs(combatData.costs.mythic,from,to);
      else if(['weapon','helmet','armor','boots'].includes(f))pairs(combatData.costs.enhance[value(heroKey(n.id,f+'Quality'))||5],from,to);
    } else if(e.kind==='seasons'&&e.group==='season') {
      for(let i=from;i<to;i++){const row=combatData.buildingSteps[n.id]?.[i];if(!row){c.missing.add('season materials');continue;}for(const [id,amount] of row.cost)add(c,itemKey(id),amount);add(c,'time',row.time||0);}
    } else if(e.kind==='account'||e.kind==='seasons') {
      if(e.group!=='support'&&e.group!=='combat')c.missing.add('acquisition price');
    } else if(e.kind==='plugins'){const chip=combatData.chips[value(`cfg:chip:${e.squad}:${e.slot}`)-1];if(chip)for(let i=from;i<to;i++){const row=extras.vehicle.plugins.steps[chip.quality-1]?.[i];if(!row){c.missing.add('plugin upgrade');continue;}add(c,'plugin-exp',row[0]);add(c,'plugin-copy-'+chip.id,row[1]);if(row[2])add(c,(extras.vehicle.plugins.material[chip.quality-1]||'common')+'-plugin-material',row[2]);}
    } else if(e.kind==='parts'){const r=Core.partCost(extras.vehicle.upgrade.parts,from,to,from===current(e.key)?current('cfg:partexp:'+e.slot):0);add(c,'part-'+n.id,r.parts);
    } else if(e.kind==='vehicle') {
      const run=Core.vehicleUpgrade(extras.vehicle.upgrade,{from,to,...vehicleOptions()});add(c,'blueprints',run.blueprints);c.upgrades=run.upgrades;
      c.power=(n.levels[to]?.power||0)-(n.levels[from]?.power||0);
    }
    delete c.cuts;
    return c;
  }
  // Simulate each next step against the selected plan. Never write a trial into the save.
  let advisorSort='gain', advisorResource='', affordableOnly=false, choices=[];
  function upgradeChoices(){
    const q=squads()[selectedSquad],field=battleMode==='field',line=['shooters','assaulters','riders'].indexOf(q.type)+1;
    const score=a=>engine.squad(q.slots.map(id=>a.owned[id]).filter(Boolean),a,field?selectedSquad+1:1,line,q.tier,field).power;
    const levels=new Map(entries.map(e=>[e.key,value(e.key)]));
    const read=k=>levels.get(k)||0,base=combatState(read),before=score(base),out=[];
    if(!q.slots.some(id=>base.owned[id]))return out;
    const tech=new Set(combatData.research.map(r=>r.id));
    for(const e of entries){
      const from=value(e.key),to=from+1;
      if(to>e.max)continue;
      switch(e.kind){
        case 'heroes':{
          const id=e.raw.id,h=base.owned[id],f=e.field;
          if(!h||f.includes('Quality')||f.startsWith('outfit-')||to>maxFor(e).to)continue;
          if(!q.slots.includes(id)&&!['honor','rank','skill4','breakthrough','exclusive'].includes(f))continue;
          if(f==='level'&&!value('b:headquarters'))continue;
          if(f.startsWith('skill')){
            const sk=combatData.heroes.find(r=>r.key===id).skills[Number(f.slice(-1))-1];
            if(!from||h.level<sk.level||h.rank<sk.unlock)continue;
          }
          if(f==='honor'&&h.rank<26)continue;
          if((f==='exclusive'||f==='breakthrough')&&!from)continue; // Release dates vary by server.
          if(f==='breakthrough'&&h.ex.star<combatData.heroGates.breakthrough[id]?.exLevelByRow[from])continue;
          if(/(Promotion|Mythic)$/.test(f)&&value(heroKey(id,f.replace(/(Promotion|Mythic)$/,'Quality')))!==5)continue;
          break;
        }
        case 'research':if(!tech.has(e.raw.referenceId)||gateCheck(e.tree).some(g=>!g.met))continue;break;
        case 'buildings':case 'mods':case 'vehicle':break;
        case 'plugins':if(to>capFor(e))continue;break;
        case 'seasons':if(e.group!=='season'||!value('cfg:season')||e.raw.season!==value('cfg:season'))continue;break;
        default:continue;
      }
      if(requirements(e,to).some(r=>value(r.key)<r.level))continue;
      // Cumulative difference accounts for plan-wide super upgrades and replaced plugins.
      const start=current(e.key),prior=costs(e,start,from),next=costs(e,start,to);
      if(next.missing.size||prior.missing.size)continue;
      const price=Object.entries(next.amounts).map(([k,n])=>[k,n-(prior.amounts[k]||0)]).filter(([,n])=>n>0);
      if(!price.length||price.some(([k])=>!resources[k]))continue;
      const gain=score(combatState(k=>k===e.key?to:read(k)))-before;
      if(gain>0)out.push({e,from,to,gain,price});
    }
    return out;
  }

  function advisor(note='',refresh=true){
    if(refresh)choices=upgradeChoices();
    const budget=total(),keys=[...new Set(choices.flatMap(r=>r.price.map(([k])=>k)))].sort((a,b)=>resources[a].localeCompare(resources[b]));
    if(!keys.includes(advisorResource))advisorResource=keys[0]||'';
    const shortage=(k,n)=>store.inventory[k]===undefined||budget.missing.size?null:Math.max(0,n+(budget.amounts[k]||0)-store.inventory[k]);
    const units=r=>r.price.find(([k])=>k===advisorResource)?.[1];
    const rank=r=>advisorSort==='gain'?r.gain:advisorSort==='cheap'?-units(r):r.gain/units(r);
    const best=choices.filter(r=>(advisorSort==='gain'||units(r))&&(!affordableOnly||r.price.every(([k,n])=>shortage(k,n)===0)))
      .sort((a,b)=>rank(b)-rank(a)||b.gain-a.gain||a.e.key.localeCompare(b.e.key)).slice(0,3);
    const option=(v,label,on)=>`<option value="${esc(v)}" ${on?'selected':''}>${esc(label)}</option>`;
    const cards=best.map((r,i)=>{
      const {e,gain,from,to,price}=r;
      const label=e.kind==='plugins'?'Squad '+(e.squad+1)+' · '+chipLabel(combatData.chips[value('cfg:chip:'+e.squad+':'+e.slot)-1].name):e.name;
      const display=n=>{
        if(e.field==='rank'){
          const h=Core.heroStars(n);
          return h.awakened?h.redStars+' red ★ '+h.redPieces+'/5':h.stars+'★ '+h.pieces+'/5';
        }
        if(e.field?.endsWith('Promotion')){
          const g=Core.gearStars(n);
          return g.stars+'★ '+g.pieces+'/6';
        }
        return n;
      };
      const costs=price.map(([k,n])=>{
        const need=shortage(k,n);
        return `<div class="planner-total"><span>${esc(resources[k])}</span><strong>${fmt(n)} <small>${need===null?'· unknown balance':need?'· short '+fmt(need):'· covered'}</small></strong></div>`;
      }).join('');
      const open=e.kind==='heroes'?`data-hero="${esc(e.raw.id)}"`:`data-detail="${esc(e.key)}"`;
      return `<article class="p-card"><small>${i?'Alternative '+i:'Top pick'} · ${esc(title(e.kind))}</small>
        <h3>${esc(label)} · ${display(from)} → ${display(to)}</h3><strong class="p-gain">+${fmt(gain)} squad power</strong>
        ${advisorSort==='value'?`<p>${Number(rank(r).toPrecision(4))} power per ${esc(resources[advisorResource])}</p>`:''}
        ${costs}<div class="p-tools"><button class="btn primary" data-advice="add" data-key="${esc(e.key)}">Add to Plan</button><button ${open}>Open upgrade</button></div></article>`;
    }).join('');
    drawer(`<div class="p-advisor"><h2>Next upgrade</h2><p>Plan · ${esc(plan().name)} · ${esc(title(battleMode))}</p>
      <div class="p-detail-grid"><label>Squad<select data-rank="squad">${squads().map((q,i)=>option(i,'Squad '+(i+1)+' · '+q.slots.filter(Boolean).length+'/5',i===selectedSquad)).join('')}</select></label>
      <label>Goal<select data-rank="goal">${[['gain','Biggest power gain'],['cheap','Cheapest in material'],['value','Best gain per material']].map(([v,l])=>option(v,l,v===advisorSort)).join('')}</select></label>
      ${advisorSort!=='gain'&&keys.length?`<label>Material<select data-rank="resource">${keys.map(k=>option(k,resources[k],k===advisorResource)).join('')}</select></label>`:''}</div>
      <div class="p-tools"><label><input type="checkbox" data-rank="only" ${affordableOnly?'checked':''}> Affordable now</label><button data-advice="inventory">Edit inventory</button></div>
      <p class="p-note">One step from this plan. Planned costs are reserved. Unknown balances are excluded by Affordable now. ${advisorSort==='gain'?'':'Only upgrades using the chosen material compete. Other costs still apply.'}</p>
      ${budget.missing.size?'<p class="planner-notice">Some plan costs are missing. Affordability is unknown.</p>':''}
      <div role="status">${note?`<p class="planner-notice">${esc(note)}</p>`:''}</div>
      ${cards||(!squads()[selectedSquad].slots.some(Boolean)?'<p>Assign heroes to this squad first.</p><button data-advice="squads">Open squads</button>':affordableOnly?'<p>No confirmed affordable upgrades. Edit inventory or turn off Affordable now.</p>':'<p>No priced power gains found. Check your HQ, heroes, gear and prerequisites.</p>')}
      <p class="p-note">Estimated from your squad and recorded levels. Checks heroes, equipped gear, research, buildings, vehicle and equipped plugins. Skips missing costs and zero immediate gains. Enter fragments by hero. Server unlocks and future milestones may vary.</p></div>`,'advisor');
  }

  function total() {
    const out = emptyCost(); out.count = 0;
    for (const e of entries) {
      const a = current(e.key), b = target(e.key);
      if (b === a&&!(e.kind==='plugins'&&b>0&&target(`cfg:chip:${e.squad}:${e.slot}`)!==current(`cfg:chip:${e.squad}:${e.slot}`))) continue;
      out.count++;
      const c = costs(e, a, b);
      for (const [key, value] of Object.entries(c.amounts)) add(out, key, value);
      c.missing.forEach(k => out.missing.add(k)); out.time += c.time; out.baseTime+=c.baseTime;out.power += c.power;
      for(const kind of ['research','construction']){out.timeBy[kind]+=c.timeBy[kind];if(c.timeBy[kind])out.jobs[kind].push(c.timeBy[kind]);}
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
      for (const r of e.raw.requires || []) {
        const p = byKey.get(`r:${e.group}:${r.id}`);
        if (p) req.push({key: p.key, level:r.level});
      }
      for(const gate of treeGates(e.tree))if(gate.type==='building')req.push({key:'b:'+gate.building,level:gate.level});
    } else if(e.kind==='seasons'&&e.group==='season'){
      for(const row of (combatData.buildingSteps[e.raw.id]||[]).slice(current(e.key),lv))for(const [id,level] of row.needs||[])req.push({key:id.startsWith('season-')?'a:season:'+id:'b:'+(id==='formation-1'?'formation':id),level});
    } else if (e.kind === 'buildings') {
      for (const row of e.raw.costs.filter(r => r.level > current(e.key) && r.level <= lv)) for (const r of row.requires || []) req.push({key: `b:${r.id}`, level: r.level});
    } else if (e.kind === 'mods') {
      const previous = data.vehicle_modifications.nodes[data.vehicle_modifications.nodes.findIndex(n=>n.node===e.raw.node)-1];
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
    save(); message = 'Exact prerequisite levels added to this plan. Tree unlock requirements are shown above each tree.'; render();
  }
  function stepper(e) {
    const lv=value(e.key),cap=capFor(e),min=mode==='plan'?current(e.key):0,mx=maxButton(e,lv);
    /* p-has-max lets the row wrap so Max drops below on a narrow card instead of spilling out or squeezing the number. */
    return `<div class="p-stepper${mx?' p-has-max':''}"><button data-p-step="${esc(e.key)}" data-delta="-1" aria-label="Lower ${esc(e.name)}" ${lv<=min?'disabled':''}>−</button><input type="number" inputmode="numeric" min="${min}" max="${cap}" step="1" value="${lv}" data-level="${esc(e.key)}" data-side="${mode==='progress'?'current':'target'}" aria-label="${esc(e.name.endsWith('level')?e.name:e.name+' level')}"><button data-p-step="${esc(e.key)}" data-delta="1" aria-label="Raise ${esc(e.name)}" ${lv>=cap?'disabled':''}>+</button><small>/ ${cap}</small>${mx}</div>${maxNote(e)}`;
  }
  const treeArt = id => `research/trees/${id==='age-of-steel'?'steel-age':id}.avif`;
  function entryArt(e) {
    if(e.kind==='buildings')return `buildings/${e.raw.id==='headquarters'?'headquarters/lv-1':e.raw.id==='formation'?'formation-'+(e.copy||1):e.raw.id}.avif`;
    if(e.kind==='research') {
      const aliases={'attack-special-training':'atk-spec-1','attack-special-training-2':'atk-spec-1','strength-training':'str-train-1','strength-training-2':'str-train-1','resource-gathering':'../alliance-recognition/fast-production','resource-gathering-2':'../alliance-recognition/fast-production'};
      let path=e.raw.icon?.replace('/images/','')||`research/${e.group}/${aliases[e.raw.id]||e.raw.id}.avif`;
      path=path.replace('hero-training/../','');return imagePath(path)?path:treeArt(e.group);
    }
    return 'heroes/items/power-core.avif';
  }
  function filtered() {
    return entries.filter(e=>e.kind===section && (section!=='research'||e.group===tree) && e.name.toLowerCase().includes(query.toLowerCase()) && (!changedOnly||target(e.key)>current(e.key)) && (!hideMax||value(e.key)<e.max));
  }
  function researchCatalogue() {
    const order=['new-home','shelter-building','elite-troops','hero-training','hq-management','military-strategies','siege-to-seize','peace-shield','rapid-growth','field','army-building','alliance-recognition','fully-armed-alliance','unit-special-training','army-expansion','rider-training','assaulter-training','shooter-training','age-of-steel','tactical-master','leaders-will'];
    const link=Imp&&mode==='progress'&&!query?`<div class="p-group-row p-shot-row"><button class="p-shot-open" data-action="shot-open" data-kind="research">Read screenshots</button></div>`:'';
    return `${link}<div class="p-catalog">${order.map(id=>data.research.find(t=>t.id===id)).filter(t=>t.name.toLowerCase().includes(query.toLowerCase())).map(t=>{
      const list=entries.filter(e=>e.group===t.id),max=list.reduce((s,e)=>s+e.max,0),done=list.reduce((s,e)=>s+value(e.key),0),left=list.map(e=>costs(e,value(e.key),e.max)),badges=left.reduce((s,c)=>s+(c.amounts.badges||0),0),time=left.reduce((s,c)=>s+c.time,0),usesBadges=list.some(e=>e.raw.badgeCost?.some(Boolean)),gates=gateCheck(t),locked=gates.some(g=>g.met===false)&&!done,pct=Math.floor(done*100/max);
      return `<button class="p-tree-tile ${locked?'locked':''} ${done>=max?'complete':''}" data-tree="${t.id}" aria-label="${esc(t.name)}, ${pct}% complete${locked?', locked':''}">${picture(treeArt(t.id))}<div class="p-tree-body"><h3>${esc(t.name)}</h3><div class="p-tree-meta">${done>=max?'<span>Complete ✓</span>':`<span>${usesBadges?`${fmt(badges)} badges left`:'No badges needed'}</span><span>${duration(time)} left</span>`}</div><div class="p-bar" aria-hidden="true"><i style="width:${pct}%"></i></div><small>${fmt(done)} / ${fmt(max)} levels · ${pct}%</small>${locked?`<div class="p-gates">${gates.filter(g=>g.met===false).map(gateText).join('')}</div>`:''}</div></button>`;
    }).join('')}</div>`;
  }
  function researchTree() {
    const t=data.research.find(t=>t.id===tree),list=entries.filter(e=>e.group===tree),position=new Map(),depth=new Map();
    function rank(e,seen=new Set()) {if(depth.has(e.key))return depth.get(e.key);if(seen.has(e.key))return 0;seen.add(e.key);const d=Math.max(0,...e.raw.parents.map(id=>{const p=byKey.get(`r:${tree}:${id}`);return p?rank(p,new Set(seen))+1:0;}));depth.set(e.key,d);return d;}
    list.forEach(e=>rank(e));const rows=Array.from({length:Math.max(...depth.values())+1},()=>[]);list.forEach(e=>rows[depth.get(e.key)].push(e));
    const xs=[...new Set(list.map(e=>e.raw.position.x))].sort((a,b)=>a-b),ys=[...new Set(list.map(e=>e.raw.position.y))].sort((a,b)=>a-b);
    const width=Math.max(320,xs.length*168+24),height=ys.length*176+20;list.forEach(e=>position.set(e.key,{x:xs.indexOf(e.raw.position.x)*168+14,y:ys.indexOf(e.raw.position.y)*176+16}));
    let edges='';for(const e of list)for(const id of e.raw.parents){const a=position.get(`r:${tree}:${id}`),b=position.get(e.key);if(a&&b)edges+=`<path d="M${a.x+70},${a.y+136} V${a.y+154} H${b.x+70} V${b.y}"/>`;}
    return `<div class="p-tools"><button data-action="trees">← All research</button><h2>${esc(t.name)}</h2><button data-action="table" aria-pressed="${tableView}">${tableView?'Tree view':'Table view'}</button></div><div class="p-gates p-note"><span>Unlock needs</span>${gateCheck(t).map(gateText).join('')||'<span>Nothing</span>'}<span class="planner-muted">Tap a research for levels, costs and effects.</span></div>${tableView?`<div class="p-table"><table><thead><tr><th>Research</th><th>${mode==='progress'?'Progress':'Plan'}</th><th>Remaining badges</th></tr></thead><tbody>${filtered().map(e=>`<tr><th><button data-detail="${e.key}">${esc(e.name)}</button></th><td>${stepper(e)}</td><td>${fmt(costs(e,value(e.key),e.max).amounts.badges||0)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="p-tools"><button data-zoom="-0.15" aria-label="Zoom out">−</button><span>${Math.round(zoom*100)}%</span><button data-zoom="0.15" aria-label="Zoom in">+</button><button data-action="fit">Fit width</button></div><div class="p-stage" tabindex="0" aria-label="Scrollable research tree"><div style="width:${width*zoom}px;height:${height*zoom}px;margin:auto"><div class="p-graph" data-width="${width}" style="width:${width}px;height:${height}px;transform:scale(${zoom});transform-origin:top left"><svg width="${width}" height="${height}" aria-hidden="true">${edges}</svg>${list.map(e=>{const p=position.get(e.key),lv=value(e.key);return `<button class="p-node ${lv===e.max?'complete':''} ${target(e.key)>current(e.key)?'planned':''}" data-detail="${e.key}" style="left:${p.x}px;top:${p.y}px" ${query&&!e.name.toLowerCase().includes(query.toLowerCase())?'data-dim="true"':''}>${picture(entryArt(e))}<strong>${esc(e.name)}</strong><span>${lv} / ${e.max}${lv===e.max?' ✓':''}</span><small>${fmt(costs(e,lv,e.max).amounts.badges||0)} badges</small></button>`;}).join('')}</div></div></div>`}<div class="p-tools"><button class="planner-danger" data-action="tree-clear">Clear tree</button><button data-action="tree-complete">Complete tree</button></div>`;
  }
  // A slot is a single plan choice. C/B are fixed, A/S each have 0–25 promotion pieces.
  const grades={C:'Green',B:'Blue',A:'Purple',S:'Orange'};
  const gradeStart={C:1,B:2,A:3,S:29};
  function placement(code){
    const grade=code>=29?'S':code>=3?'A':code===2?'B':code===1?'C':'';
    return {grade,step:grade?code-gradeStart[grade]:0};
  }
  const refKey=(building,i)=>'cfg:ref:'+building+':'+i;
  const refBuildings=()=>entries.filter(e=>e.kind==='buildings'&&extras.refugees.roles[e.raw.id]);
  const crew=(key,read=value)=>Array.from({length:4},(_,i)=>read(refKey(key,i)));
  function refFees(from,to){
    const a=placement(from),b=placement(to),fees={};
    for(let i=a.grade===b.grade?a.step:0;i<b.step;i++){
      const [own,green]=extras.refugees.costs[Math.floor(i/5)];
      fees[b.grade]=(fees[b.grade]||0)+own;
      fees.C=(fees.C||0)+green;
    }
    return fees;
  }
  function refTotals(role,codes){
    return role.lines.map((_,i)=>codes.reduce((sum,code)=>{
      const {grade,step}=placement(code),table=role.grades[grade]?.[i];
      return sum+(table?.[step]??table?.[0]??0);
    },0));
  }
  function refStat(role,totals){
    return role.lines.map(([name,unit],i)=>esc(name)+' +'+totals[i].toLocaleString('en',{maximumFractionDigits:2})+(unit==='n'?'':unit)).join(' · ');
  }
  function refLabel(code){
    const {grade,step}=placement(code);
    return grade?grades[grade]+(gradeStart[grade]>=3?' '+Math.floor(step/5)+'★'+(step%5?' '+step%5+'/5':''):''):'Empty';
  }
  function refSlot(e,role,code,i,picking){
    const key=refKey(e.key,i),{grade,step}=placement(code),start=gradeStart[grade],name='Slot '+(i+1);
    const planned=mode==='plan'&&code!==current(key);
    const delta=planned?`<small class="p-plan-tag">${refLabel(current(key))} → ${refLabel(code)}</small>`:'';
    if(picking===key){
      const choices=Object.keys(role.grades).reverse().map(g=>`<button data-ref-choice="${key}" data-grade="${g}" aria-pressed="${grade===g}">
        <b>${g}</b><span>${grades[g]} ${esc(role.job)}<small>${refStat(role,refTotals(role,[gradeStart[g]]))}</small></span></button>`).join('');
      return `<article class="p-ref-pick"><header><strong>${name}</strong><button data-ref-open="${e.key}">Cancel</button></header>${choices}</article>`;
    }
    if(!code)return `<button class="p-ref-add" data-ref-pick="${key}"><small>${name}</small><b aria-hidden="true">+</b>Add ${esc(role.job)}${delta}</button>`;
    const price=to=>Object.entries(refFees(code,to)).map(([g,n])=>fmt(n)+' '+grades[g].toLowerCase()).join(' + ');
    const stars=start>=3?`<div><small>${Math.floor(step/5)} of 5 stars · ${step===25?'Max':step%5+' of 5 pieces'}</small>
      ${pieceRow(key,step,5,{offset:start,name:'refugee star'})}${pieceStep(key,'refugee')}</div>
      ${step<25?`<small>Next piece · ${price(code+1)} fragments<br>Next star · ${price(start+5*(Math.floor(step/5)+1))} fragments</small>`:''}`:'<small>This grade cannot star up.</small>';
    return `<article data-grade="${grade}"><header><strong>${name} · ${grades[grade]}</strong><button data-ref-pick="${key}">Change</button></header>
      <strong>${esc(role.job)}</strong><small>${refStat(role,refTotals(role,[code]))}</small>${stars}${delta}
      <button class="p-text-button" data-ref-choice="${key}" data-grade="">Remove</button></article>`;
  }
  function refugeeEditor(key,picking=''){
    const e=byKey.get(key),role=extras.refugees.roles[e.raw.id],codes=crew(key);
    const planned=mode==='plan'&&codes.some((c,i)=>c!==current(refKey(key,i)));
    const fees={};
    if(planned)codes.forEach((c,i)=>{for(const [g,n] of Object.entries(refFees(current(refKey(key,i)),c)))fees[g]=(fees[g]||0)+n;});
    const cost=Object.entries(fees).map(([g,n])=>fmt(n)+' '+grades[g].toLowerCase()).join(' + ');
    drawer(`<section class="p-ref"><div class="p-detail-head">${picture(entryArt(e))}<div><h2>${esc(e.name)}</h2><strong>Refugees · ${codes.filter(Boolean).length}/4</strong></div></div>
      <div class="p-ref-total">${planned?`<small>Current · ${refStat(role,refTotals(role,crew(key,current)))}</small>`:''}
      <strong>${mode==='plan'?'Planned':'Current'} · ${refStat(role,refTotals(role,codes))}</strong>
      ${cost?`<span>Plan cost · ${cost} fragments</span>`:''}</div>
      <div class="p-ref-slots">${codes.map((c,i)=>refSlot(e,role,c,i,picking)).join('')}</div>
      ${Imp&&mode==='progress'?`<div class="p-group-row p-shot-row"><button class="p-shot-open" data-action="shot-open" data-kind="refugees">Read screenshots</button></div>`:''}
      <details class="p-note"><summary>How the bonuses are counted</summary>
      <p>These estimates use the full skill values in Last Z PC build 1.250.735, including partial pieces. The star description can show a smaller bonus. It is not added again.</p>
      ${e.raw.id==='military-center'?'<p>Officers raise the base unit cap. An orange Officer starts at +250 and reaches +1,250 at five stars. The five-star description shows +500.</p>':''}
      ${e.raw.id==='alliance-center'?'<p>Five-star help duration is +450s for orange and +288s for purple in the skill table. The star descriptions show +225s and +140s. Base help time is excluded.</p>':''}
      <p>Replacement costs start at zero stars and exclude recruitment. Fragment estimates use community data.</p>
      <p><a href="guides/refugees.html" target="_blank" rel="noopener">Refugee field guide</a> · <a href="guides/refugee-steps.csv" download>Promotion data (CSV)</a></p></details></section>`,'ref:'+key);
  }
  function setRefugee(key,code){
    const slot=byKey.get(key);
    if(!slot?.refBuilding||!Number.isInteger(code)||code<0||code>slot.max)return;
    changeLevel(key,code);
    refugeeEditor(slot.refBuilding);
  }
  function refLink(e){
    const role=extras.refugees.roles[e.raw.id];
    if(!role)return '';
    const n=crew(e.key).filter(Boolean).length;
    return `<button class="p-ref-open" data-ref-open="${e.key}">Refugees · ${n}/4</button>`;
  }
  function buildings() {
    const groups={'Headquarters':['headquarters'],'Faction buildings':['toxic-garden','dawn-tower','order-hall'],'Formations':['formation'],'Troop camps':['shooter-camp','assaulter-camp','rider-camp'],'Laboratories':['laboratory','lab-no-2'],'Military':['rally-square','hospital','emergency-center','radar','restaurant','reservist-camp']};
    const assigned=new Set(Object.values(groups).flat());groups.Shelter=data.buildings.map(b=>b.id).filter(id=>!assigned.has(id));
    // One small button beside the first heading; the explanation lives in the import sheet itself.
    let first=true;const shotBtn=()=>{if(!first||!Imp||query)return '';first=false;return `<button class="p-shot-open" data-action="shot-open" data-kind="buildings">Read screenshots</button>`;};
    return Object.entries(groups).map(([name,ids])=>{const list=filtered().filter(e=>ids.includes(e.raw.id)).sort((a,b)=>ids.indexOf(a.raw.id)-ids.indexOf(b.raw.id)||(a.copy||1)-(b.copy||1));return !list.length?'':`<div class="p-group-row"><h2 class="p-group-title">${name}</h2>${shotBtn()}</div><div class="p-building-grid">${list.map(e=>`<article class="p-building">${picture(entryArt(e))}<div><h3>${esc(e.name)}</h3>${stepper(e)}<button class="p-text-button" data-detail="${e.key}">Details</button>${refLink(e)}${target(e.key)>current(e.key)?`<small class="p-plan-tag">${current(e.key)} → ${target(e.key)}</small>`:''}</div></article>`).join('')}</div>`;}).join('');
  }
  function heroTile(h,picker,power=0,eager=false) {
    const lv=heroLevel(h.id),hs=Core.heroStars(value(heroKey(h.id,'rank'))||1),stars=hs.awakened?`${hs.redStars} red ★`:`${hs.stars}★`;
    return `<button class="p-hero ${h.rarity} ${lv?'':'inactive'}" ${picker?`data-pick="${h.id}"`:`data-hero="${h.id}"`} aria-label="${esc(h.name)}${lv?`, level ${lv}, ${hs.awakened?hs.redStars+' red stars':hs.stars+' stars'}${power?', power '+fmt(power):''}`:', not activated'}">${heroPic(h.id,eager)}<strong>${esc(h.name)}</strong><small>${lv?`Lv.${lv} · ${stars}`:'Activate'}${h.season?` · S${h.season}`:''}</small>${power?`<span class="p-hero-power">${fmt(power)}</span>`:''}</button>`;
  }
  function heroes() {
    const a=combatState(),acc=engine.account(a),powers=Object.fromEntries(Object.keys(a.owned).map(id=>[id,engine.hero(a.owned[id],a,acc)?.power||0]));
    const list=heroData.heroes.filter(h=>(!faction||h.faction===faction)&&(!rosterOnly||heroLevel(h.id))&&h.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>(heroLevel(b.id)>0)-(heroLevel(a.id)>0)||a.name.localeCompare(b.name));
    return `<div class="p-tools"><label>Faction <select data-faction><option value="">All factions</option>${['blood-rose','wings-of-dawn','guard-of-order'].map(id=>`<option value="${id}" ${faction===id?'selected':''}>${title(id)}</option>`).join('')}</select></label><label><input type="checkbox" data-roster ${rosterOnly?'checked':''}> Activated only</label><span>${heroData.heroes.filter(h=>heroLevel(h.id)).length} / 36 activated</span>${Imp&&mode==='progress'?`<button class="p-shot-open" data-action="shot-open" data-kind="heroes">Read screenshots</button>`:''}</div><div class="p-roster">${list.map((h,i)=>heroTile(h,false,powers[h.id],i<12)).join('')||'<p>No heroes match.</p>'}</div>`;
  }
  function squadEquipment(){
    const q=selectedSquad,side=mode==='plan'?'target':'current';
    return `<details class="p-bonus-group" data-keep="plugins:${q}"><summary>Tactical Plugins · Squad ${q+1}</summary><div class="p-detail-grid">${[0,1,2,3].map(slot=>{const id=value(`cfg:chip:${q}:${slot}`),chip=combatData.chips[id-1],level=value(`plugin:${q}:${slot}`),row=chip?.lv[Math.min(level,chip.lv.length-1)];return `<div><label>${esc(combatData.chipSlots[slot+1])}<select data-level="cfg:chip:${q}:${slot}" data-side="${side}"><option value="0">None</option>${combatData.chips.map((c,i)=>({c,i})).filter(({c})=>c.slot===slot+1).map(({c,i})=>`<option value="${i+1}" ${id===i+1?'selected':''}>${esc(chipLabel(c.name))}</option>`).join('')}</select></label>${chip&&chip.lv.length>1?pluginStarUp(byKey.get(`plugin:${q}:${slot}`),chip):''}</div>`;}).join('')}</div><p class="p-note">Four orange (Ultra) plugins, of any faction, turn on Plugin Resonance at the lowest star. Every squad's resonance adds to every hero. Upgrades are included in plan totals.</p></details>${value('cfg:season')===5?`<details class="p-bonus-group" data-keep="moonlit:${q}"><summary>Moonlit equipped cards · Squad ${q+1}</summary><div class="p-detail-grid">${[0,1,2].map(slot=>`<label>Card ${slot+1}<select data-level="cfg:card:${q}:${slot}" data-side="${side}"><option value="0">None</option>${combatData.moonlit.map((c,i)=>`<option value="${i+1}" ${value(`cfg:card:${q}:${slot}`)===i+1?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label>`).join('')}</div><p class="p-note">Three equipped cards per squad. Selecting an assigned card moves it here. These bonuses apply in Moonlit field combat.</p></details>`:''}`;
  }
  function squadView() {
    const q=squads()[selectedSquad],members=q.slots.map(hero).filter(Boolean),counts={};members.forEach(h=>counts[h.faction]=(counts[h.faction]||0)+1);
    const a=combatState(),number=battleMode==='field'?selectedSquad+1:1,line=['shooters','assaulters','riders'].indexOf(q.type)+1;
    const result=engine.squad(q.slots.filter(Boolean).map(id=>a.owned[id]).filter(Boolean),a,number,line,q.tier,battleMode==='field');
    const base=combatState(current),oldQ=store.squads[battleMode][selectedSquad],before=engine.squad(oldQ.slots.filter(Boolean).map(id=>base.owned[id]).filter(Boolean),base,number,['shooters','assaulters','riders'].indexOf(oldQ.type)+1,oldQ.tier,battleMode==='field');
    const allPower=squads().reduce((sum,q,i)=>sum+engine.squad(q.slots.filter(Boolean).map(id=>a.owned[id]).filter(Boolean),a,battleMode==='field'?i+1:1,['shooters','assaulters','riders'].indexOf(q.type)+1,q.tier,battleMode==='field').power,0);
    return `<div class="p-subtabs">${['field','arena','other'].map(m=>`<button data-battle="${m}" aria-pressed="${battleMode===m}">${title(m)}</button>`).join('')}</div><div class="p-subtabs">${squads().map((q,i)=>`<button data-squad="${i}" aria-pressed="${selectedSquad===i}">Squad ${i+1} · ${q.slots.filter(Boolean).length}/5</button>`).join('')}</div><article class="p-squad"><div class="p-combat-summary"><div><small>Squad power</small><strong>${fmt(result.power)}</strong>${mode==='plan'?`<span>${result.power>=before.power?'+':''}${fmt(result.power-before.power)} from progress</span>`:''}</div><div><small>Troop capacity</small><strong>${fmt(result.troops)}</strong></div><div><small>Faction bonus</small><strong>+${result.camp}%</strong></div><div><small>All ${battleMode} squads</small><strong>${fmt(allPower)}</strong></div></div><div class="p-tools"><h2>Squad ${selectedSquad+1}</h2><button class="planner-danger" data-action="squad-clear">Clear squad</button>${Imp&&mode==='progress'&&battleMode==='field'?'<button class="p-shot-open" data-action="shot-open" data-kind="squads">Read screenshots</button>':''}</div><div class="p-slots">${q.slots.map((id,i)=>`<div class="p-slot"><button data-slot="${i}" aria-label="Squad slot ${i+1}${id?': '+esc(hero(id).name):': add hero'}">${id?heroPic(id):'<span class="p-slot-plus">+</span>'}<strong>${id?esc(hero(id).name):'Add hero'}</strong><small>${id?'Lv.'+heroLevel(id):'Slot '+(i+1)}</small></button>${id?`<button class="p-text-button" data-hero="${id}">Edit</button><button class="p-text-button" data-remove="${i}" aria-label="Remove ${esc(hero(id).name)}">Remove</button>`:''}</div>`).join('')}</div><div class="p-stat"><span><strong>${fmt(members.reduce((s,h)=>s+troopSize(h.id),0))}</strong> base hero troop capacity</span><span>${Object.entries(counts).map(([id,n])=>`${title(id)} ${n}/5`).join(' · ')||'Choose heroes to build your squad'}</span></div><div class="p-tools"><label>Troop type<select data-squad-field="type">${['shooters','assaulters','riders'].map(type=>`<option value="${type}" ${q.type===type?'selected':''}>${title(type)}</option>`).join('')}</select></label><label>Troop tier<select data-squad-field="tier">${Array.from({length:10},(_,i)=>`<option value="${i+1}" ${q.tier===i+1?'selected':''}>Tier ${i+1}</option>`).join('')}</select></label></div>${selectedSquad===3?'<p class="p-note">Squad 4 requires the in-game Apoca Aid pass.</p>':''}<p class="p-note">Each hero can occupy one slot across the four ${battleMode} squads. Selecting an assigned hero moves them here. Level changes are shared with Heroes. Power includes the selected heroes, equipment, outfits, research, faction buildings and enabled account bonuses. Season bonuses apply in Field. This is a power comparison, not a battle win prediction.</p>${squadEquipment()}<details data-keep="breakdown"><summary>Calculation breakdown</summary>${Object.entries(result.factors).map(([k,v])=>`<div class="planner-total"><span>${({atk:"Troop ATK",def:"Troop DEF",hp:"Troop HP",dmg:"Damage",skill:"Skills",camp:"Faction"}[k])}</span><strong>${Number(v).toLocaleString("en",{maximumFractionDigits:2})}%</strong></div>`).join('')}</details></article>`;
  }
  function rows() {
    if(section==='research')return tree?researchTree():researchCatalogue();
    if(section==='buildings')return buildings();
    if(section==='heroes')return heroes();
    if(section==='squads')return squadView();
    if(section==='seasons'||section==='account')return accountView();
    if(section==='plans')return `<div class="planner-summary">${summary()}</div>`;
    return vehicleView();
  }
  /* Vehicle: the game's four screens (Upgrade, Modify, Exterior Module, Tactical Plugin) with our own
     drawings. Every number on these screens comes from the planner data; where a value is not confirmed,
     the screen says so. */
  const VTABS=[['upgrade','Upgrade','up'],['modify','Modify','gear'],['parts','Exterior Module','wrench'],['plugins','Tactical Plugin','chip']];
  const PARTS=[{id:'tactical-radar',name:'Tactical Radar',icon:'radar'},{id:'solar-cell',name:'Solar Cell',icon:'solar'},{id:'hubcap',name:'Hubcap',icon:'hubcap'},{id:'nitro-booster',name:'Nitro Booster',icon:'nitro'},{id:'hybrid-armor',name:'Hybrid Armor',icon:'armor'},{id:'mounted-cannon',name:'Mounted Cannon',icon:'cannon'}];
  const FORMS=['Cheetah Armored Vehicle','Hercules','Destroyer','Destroyer-EX'];
  const FACTIONS={1:['blood-rose','Blood Rose'],2:['wings-of-dawn','Wings of Dawn'],3:['guard-of-order','Guard of Order']};
  const ROMAN=['I','II','III','IV'];
  const PLUGIN_ICON={1:'dome',2:'missile',3:'dish',4:'shield'};
  let vtab='upgrade',selectedMod=null,selectedPart=0,formation=0;
  const ICONS={
    up:'<path d="M12 4l7 7h-4v8H9v-8H5z"/>',
    gear:'<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/><circle cx="12" cy="12" r="6.5"/>',
    wrench:'<path d="M14.5 3.5a5 5 0 0 0-4.8 6.6L3.5 16.3l4.2 4.2 6.2-6.2a5 5 0 0 0 6.6-4.8l-3 3-3.3-.9-.9-3.3z"/>',
    chip:'<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9h3.5M2.5 15h3.5M18 9h3.5M18 15h3.5M10.5 9.5l-1 3h2.5l-1 3"/>',
    weapon:'<path d="M2.5 9.5h13l2-1.5h4v3.5h-3l-1.5 1.5H12l-1 4H7.5l1-4H4.5z"/><path d="M5 9.5V8"/>',
    bumper:'<path d="M2.5 9h19l-1.5 6.5h-16z"/><path d="M7 9v6.5M12 9v6.5M17 9v6.5"/>',
    trunk:'<path d="M4 9h16v10H4zM4 9l2.5-4h11L20 9"/><path d="M10 13h4"/>',
    tire:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3v5.5M12 15.5V21M3 12h5.5M15.5 12H21"/>',
    special:'<path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
    token:'<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8M12 8v8"/>',
    radar:'<rect x="3.5" y="3.5" width="17" height="13" rx="2"/><circle cx="12" cy="10" r="4"/><path d="M12 10l3-2.5M8 20.5h8M12 16.5v4"/>',
    solar:'<path d="M5 4h14l2 10H3z"/><path d="M4 9h16M9.5 4l-1 10M14.5 4l1 10M12 14v4M8 20h8"/>',
    hubcap:'<circle cx="12" cy="12" r="9"/><path d="M12 7l4.3 2.5v5L12 17l-4.3-2.5v-5z"/><path d="M12 3v4M12 17v4M4.2 7.5l3.5 2M16.3 14.5l3.5 2M4.2 16.5l3.5-2M16.3 9.5l3.5-2"/>',
    nitro:'<rect x="6.5" y="6" width="11" height="15" rx="3"/><path d="M9.5 6V3.5h5V6M12.5 9.5l-2.5 4h3l-2.5 4"/>',
    armor:'<path d="M3 6.5l9-3.5 9 3.5v5c0 5-4 8.5-9 10-5-1.5-9-5-9-10z"/><path d="M3 11h18M12 3v18.5"/>',
    cannon:'<path d="M5 20.5h14l-2-6H7z"/><rect x="8" y="9.5" width="8" height="5" rx="1.5"/><path d="M15.5 11h6M15.5 13h6"/>',
    dome:'<path d="M3 17.5a9 9 0 0 1 18 0z"/><path d="M7.5 17.5l1.5-5 3-2.5 3 2.5 1.5 5M9 12.5H5.2M15 12.5h3.8M12 10V8.5"/><path d="M2 20.5h20"/>',
    missile:'<path d="M18.5 3.5l2 2-11 11-3.5 1.5 1.5-3.5zM14.5 5.5l4 4M6 15l-3 1 2 2 1-3M17 3l4 4"/>',
    dish:'<path d="M4.5 6.5a9 9 0 0 0 12.7 12.7z"/><path d="M11 13l5-5M16 8l1.8-1.8M9 21h8l-2-5"/>',
    shield:'<rect x="5" y="2.5" width="14" height="19" rx="3"/><path d="M8.5 6.5h7v3h-7z"/>',
    lock:'<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    check:'<path d="M4.5 12.5l5 5 10-11"/>',
    blueprint:'<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9h18M8 4v16M11 13h7M11 16h5"/>',
    rank:'<path d="M5 20.5h14M6.5 16.5h11M8 12.5h8M9.5 8.5h5M11 4.5h2"/>'
  };
  const vic=(name,cls='')=>`<svg class="p-vic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]||ICONS.special}</svg>`;
  /* Our own side-view vehicle drawing. */
  function tankArt(cls=''){
    return `<svg class="p-tank ${cls}" viewBox="0 0 320 150" aria-hidden="true"><ellipse class="shadow" cx="160" cy="138" rx="140" ry="9"/><rect class="track" x="22" y="94" width="262" height="40" rx="20"/>${[50,92,134,176,218,258].map(x=>`<circle class="wheel" cx="${x}" cy="114" r="13"/><circle class="hub" cx="${x}" cy="114" r="4"/>`).join('')}<path class="hull" d="M14 96l22-28h238l30 28z"/><path class="plate" d="M60 74h190l12 14H48z"/><path class="turret" d="M104 68l10-26h92l14 26z"/><rect class="barrel" x="214" y="47" width="98" height="9" rx="3"/><rect class="barrel" x="214" y="59" width="84" height="7" rx="3"/><rect class="hatch" x="132" y="33" width="34" height="10" rx="3"/><path class="lamp" d="M268 80h18v8h-14z"/></svg>`;
  }
  const isSpecial=n=>n.currency!=='blueprint';
  const modNodes=()=>data.vehicle_modifications.nodes;
  const modIcon=n=>n.currency==='token'?'token':n.type===1?'special':({2:'weapon',3:'bumper',4:'trunk',5:'tire'}[n.type]||'special');
  const modCombat=n=>{const i=modNodes().filter(isSpecial).indexOf(n);return i>=0?combatData.vehicle.mods[i]:null;};
  // Plugin names in the data space their numeral unevenly ("EM ShieldⅠ- Blood Rose"); show them one way.
  function chipLabel(name){return String(name).replace(/\s*([ⅠⅡⅢⅣ])\s*-\s*/,' $1 - ');}
  const effLabel=(id,v)=>{const [name,pct]=combatData.effectNames[id]||['Effect',0];return `${esc(name)}`;};
  const effValue=(id,v)=>{const pct=(combatData.effectNames[id]||[])[1];return `${Number(v||0).toLocaleString('en',{maximumFractionDigits:2})}${pct?'%':''}`;};
  function vehicleForm(read=value){let name='';for(const n of modNodes())if(FORMS.includes(n.name)&&read('m:'+n.node)>=n.maxLevel)name=n.name;return name;}
  /* Vehicle power as the game adds it up: vehicle level, modifications, the six exterior modules and the
     Tactical Plugins in all four formations. exact is false where a module's third stat sits
     between known values (see planner-core.js). */
  const MODS=()=>extras.vehicle.modules;
  // EXP only counts at the level it was earned at. A read that carries its own now (read.now) is checked against that.
  function partPct(i,read=value){const k='part:'+i,lv=read(k),now=read.now||current;return lv&&lv===now(k)?Core.partState(extras.vehicle.upgrade.parts,lv,now('cfg:partexp:'+i)).pct:0;}
  function partStats(i,read=value){return Core.moduleStats(MODS(),MODS().parts[PARTS[i].id].kind,read('part:'+i),partPct(i,read));}
  // Power of plugin c at upgrade step i (an index into c.lv), as the game shows it.
  function chipPowerAt(c,i){const row=c.lv[i]||[0,0],flat=Object.keys(c.fx||{}).find(id=>!(combatData.effectNames[id]||[])[1]);return Core.pluginPower(extras.vehicle.pluginPower,c.quality,row[0],row[1],flat?c.fx[flat][Math.min(i,c.fx[flat].length-1)]:0);}
  function chipPower(f,slot,read=value){const c=combatData.chips[read(`cfg:chip:${f}:${slot}`)-1];if(!c)return null;return chipPowerAt(c,Math.min(read(`plugin:${f}:${slot}`),c.lv.length-1));}
  function vehicleParts(read=value){
    const level=data.vehicle_levels.levels[read('v:level')]?.power||0;let mods=0,modules=0,plugins=0,exact=true;
    for(const n of modNodes())mods+=read('m:'+n.node)*n.powerPerLevel;
    PARTS.forEach((_,i)=>{const s=partStats(i,read);modules+=s.power;if(!s.thirdExact)exact=false;});
    for(let f=0;f<4;f++)for(let slot=0;slot<4;slot++){const p=chipPower(f,slot,read);if(p){plugins+=p.power;if(!p.exact)exact=false;}}
    return {level,mods,modules,plugins,exact,total:level+mods+modules+plugins};
  }
  function vehiclePower(read=value){return vehicleParts(read).total;}
  function vehicleAdds(read=value){try{return engine.account(combatState(read)).vehicle||[0,0];}catch(_){return [0,0];}}
  function vehHead(){
    const up=extras.vehicle.upgrade,rank=setting('vehicleRank'),vp=vehicleParts(),power=vp.total,adds=vehicleAdds(),form=vehicleForm();
    const diff=mode==='plan'?power-vehiclePower(current):0,addDiff=mode==='plan'?adds[0]-vehicleAdds(current)[0]:0;
    return `<div class="p-veh-head"><label class="p-veh-rank"><span class="p-rank-badge" aria-hidden="true">${Array.from({length:up.ranks.length},(_,i)=>`<i class="${i<=rank?'on':''}"></i>`).reverse().join('')}</span><span><small>Modifier rank</small><select data-setting="vehicleRank" aria-label="Modifier rank">${up.ranks.map((x,i)=>`<option value="${i}" ${i===rank?'selected':''}>${esc(x.name)}</option>`).join('')}</select></span></label>
      <div class="p-veh-power"><small>${form?esc(form):'Your vehicle'}</small><strong>${vp.exact?'':'~'}${fmt(power)}</strong>${diff?`<span><b class="up">+${fmt(diff)} from plan</b></span>`:''}<dl class="p-veh-split">${[['Level',vp.level],['Modifications',vp.mods],['Modules',vp.modules],['Plugins',vp.plugins]].map(([n,v])=>`<div><dt>${n}</dt><dd>${fmt(v)}</dd></div>`).join('')}</dl></div>
      <div class="p-veh-adds"><small>Adds to every hero</small><strong>ATK +${fmt(adds[0])}</strong><strong>DEF +${fmt(adds[1])}</strong>${addDiff?`<span class="up">+${fmt(addDiff)} from plan</span>`:''}</div></div>
      <nav class="p-veh-tabs" aria-label="Vehicle screens">${VTABS.map(([k,label,icon])=>`<button data-vtab="${k}" aria-pressed="${vtab===k}">${vic(icon)}<span>${label}</span></button>`).join('')}</nav>`;
  }
  function vehicleView(){
    const body=vtab==='modify'?modifyView():vtab==='parts'?partsView():vtab==='plugins'?pluginsView():upgradeView();
    const link=Imp&&mode==='progress'&&vtab!=='plugins'?`<div class="p-group-row p-shot-row"><button class="p-shot-open" data-action="shot-open" data-kind="vehicle">Read screenshots</button></div>`:'';
    return `<div class="p-veh">${vehHead()}${link}${body}<p class="p-note p-veh-foot">Vehicle power adds up the vehicle level, modifications, all six exterior modules and the Tactical Plugins in all four formations. A ~ means a module sits at a point in its EXP bar we haven't checked against the game yet, so the number may be a little off.</p></div>`;
  }
  function upgradeView(){
    const up=extras.vehicle.upgrade,rank=setting('vehicleRank'),r=up.ranks[rank]||up.ranks[0],mia=Core.miaBonus(up.expert,miaSkill()),superRank=up.ranks.findIndex(x=>x.super),sup=up.ranks[superRank]?.super;
    const e=byKey.get('v:level'),lv=value('v:level'),max=e.max,next=Core.vehicleNext(up,{level:lv,rank,mia}),stat=combatData.vehicle.levels;
    const now=stat[lv]||[0,0],nxt=stat[lv+1],pw=data.vehicle_levels.levels;
    const preview=rank>=superRank&&superRank>=0?Core.vehicleUpgrade(up,{from:lv,rank,mia,superUpgrades:sup.upgrades,maxUpgrades:sup.upgrades}):null,plain=preview?Core.vehicleUpgrade(up,{from:lv,rank,mia,maxUpgrades:sup.upgrades}):null;
    const planned=mode==='plan'&&target('v:level')>current('v:level')?costs(e,current('v:level'),target('v:level')):null;
    return `<div class="p-veh-stage">${tankArt()}<div class="p-veh-level"><span class="p-lv-tag">Lv.${lv}</span><div class="p-bar" role="img" aria-label="Level ${lv} of ${max}"><i style="width:${(lv/max*100).toFixed(1)}%"></i></div><small>${lv} / ${max}</small></div></div>
      <div class="p-veh-cards">
        <article class="p-veh-card"><h3>Vehicle level</h3>${stepper(e)}${planned?`<p class="p-plan-tag">${current('v:level')} → ${target('v:level')}: ${fmt(planned.amounts.blueprints||0)} blueprints · ${fmt(planned.upgrades||0)} upgrades</p>`:''}<button class="p-text-button" data-detail="v:level">Cost of every level</button></article>
        <article class="p-veh-card"><h3>${next.max?'Max level':`Next level · Lv.${lv+1}`}</h3>${next.max?'<p>Your vehicle is at the top level.</p>':`<table class="p-now-next"><tbody><tr><th>${vic('weapon')} ATK</th><td>${fmt(now[0])}</td><td class="up">→ ${fmt(nxt[0])}</td></tr><tr><th>${vic('armor')} DEF</th><td>${fmt(now[1])}</td><td class="up">→ ${fmt(nxt[1])}</td></tr><tr><th>Power</th><td>${fmt(pw[lv]?.power||0)}</td><td class="up">+${fmt((pw[lv+1]?.power||0)-(pw[lv]?.power||0))}</td></tr></tbody></table>`}</article>
        ${next.max?'':`<article class="p-veh-card p-veh-cost"><h3>Upgrade cost</h3><div class="p-cost-big">${vic('blueprint')}<strong>${fmt(next.perUpgrade)}</strong><span>blueprints a press</span></div><p>${fmt(next.upgrades)} presses reach Lv.${lv+1}: <strong>${fmt(next.blueprints)}</strong> blueprints.</p><small>Each press adds ${next.expPer.toLocaleString('en')} EXP (${fmt(next.levelExp)} EXP a level here). ${esc(r.name)}: −${r.blueprint||0}% blueprints, +${r.expBonus||0}% EXP.</small></article>`}
        <article class="p-veh-card"><h3>EXP bonuses</h3><div class="p-mia"><span>Mia · Expert Modifier</span><strong>+${mia}% EXP</strong><small>${miaSkill()?`Skill level ${miaSkill()} from your Heroes progress`:'Set Mia and her third skill in Heroes to add this'}</small></div><label class="p-veh-field">Super Upgrades in plan<input type="number" inputmode="numeric" min="0" max="52" data-setting="vehicleSuper" value="${setting('vehicleSuper')}" ${rank<superRank?'disabled':''}><small>${rank<superRank?`Unlocks at ${esc(up.ranks[superRank]?.name||'Expert')}`:`Each one: ${sup.upgrades} upgrades at +${sup.expBonus}% EXP`}</small></label></article>
      </div>
      ${preview?`<div class="p-table"><table><caption>Your next Super Upgrade from level ${lv}</caption><thead><tr><th></th><th>Reaches level</th><th>Blueprints</th></tr></thead><tbody><tr><th>With Super Upgrade</th><td>${preview.level}</td><td>${fmt(preview.blueprints)}</td></tr><tr><th>Same ${sup.upgrades} upgrades without it</th><td>${plain.level}</td><td>${fmt(plain.blueprints)}</td></tr></tbody></table></div>`:''}
      <p class="p-note">Matches the game: at Lv.184 with Master Modifier, ATK and DEF go 7,080 → 7,200 and a press costs 4.4K blueprints. Leftover EXP carries into the next level. Advanced Mod License critical hits are random, so they are not counted.</p>`;
  }
  function modifyView(){
    const nodes=modNodes(),chain=Core.modChain(nodes,n=>value('m:'+n.node),value('v:level'));
    if(selectedMod===null||!nodes.some(n=>n.node===selectedMod))selectedMod=nodes[Math.max(0,chain.current<0?nodes.length-1:chain.current)].node;
    const idx=nodes.findIndex(n=>n.node===selectedMod),n=nodes[idx],key='m:'+n.node,e=byKey.get(key),lv=value(key),mod=modCombat(n),vlv=value('v:level');
    const done=nodes.filter(x=>value('m:'+x.node)>=x.maxLevel).length;
    const jumps=nodes.filter(x=>FORMS.includes(x.name));
    const chainHtml=nodes.map((x,i)=>{const st=chain.states[i],l=value('m:'+x.node);return `<button class="p-mod-node ${st}${x.node===selectedMod?' selected':''}${isSpecial(x)?' big':''}" data-vmod="${x.node}" aria-label="${esc(x.name)}, ${l} of ${x.maxLevel}${st==='locked'?', locked':''}" aria-current="${x.node===selectedMod}">${st==='done'?vic('check','tick'):''}${st==='locked'?vic('lock','lock'):''}${vic(modIcon(x),'kind')}<b>${l}/${x.maxLevel}</b></button>`;}).join('');
    // Stats: special modifications add All Heroes' ATK/DEF per phase plus effect rewards; blueprint ones step the Troop DMG table.
    let stats='';
    if(mod){const a=mod.v?.[lv-1]||[0,0],b=mod.v?.[Math.min(lv,n.maxLevel-1)]||a;stats=[['All Heroes\' ATK',0],['All Heroes\' DEF',1]].filter(([,i])=>(mod.v||[]).some(r=>r[i])).map(([label,i])=>`<tr><th>${label}</th><td>${fmt(a[i])}</td><td class="up">${lv<n.maxLevel?'→ '+fmt(b[i]):'max'}</td></tr>`).join('');}
    else if(n.currency==='blueprint'){const count=nodes.filter(x=>x.currency==='blueprint'&&value('m:'+x.node)>=x.maxLevel).length,mine=lv>=n.maxLevel;stats=Object.entries(combatData.vehicle.blueprint).map(([id,v])=>`<tr><th>${effLabel(id)}</th><td>${effValue(id,v[count-(mine?1:0)])}</td><td class="up">${mine?'done':'→ '+effValue(id,v[count+1])}</td></tr>`).join('');}
    const rewards=mod?Core.phaseRewards(mod.st,lv):[];
    const skill=combatData.carSkills.find(s=>mod&&s[0]===mod.id);
    const next=lv<n.maxLevel?costs(e,lv,lv+1):null,rest=lv<n.maxLevel?costs(e,lv,n.maxLevel):null;
    const need=n.needCarLevel||0,blocked=need>vlv;
    const segs=Array.from({length:n.maxLevel},(_,i)=>`<i class="${i<current(key)?'on':i<lv?'plan':''}"></i>`).join('');
    return `<div class="p-mod-top"><span>${done} / ${nodes.length} modifications finished</span><div class="p-mod-jumps">${jumps.map(x=>`<button data-vmod="${x.node}" ${x.node===selectedMod?'aria-pressed="true"':''}>${esc(x.name)}</button>`).join('')}${chain.current>=0?`<button data-vmod="${nodes[chain.current].node}" class="p-mod-now">Next to do</button>`:''}</div></div>
      <div class="p-mod-chain" data-mod-chain>${chainHtml}</div>
      <article class="p-mod-detail ${isSpecial(n)?'special':''}">
        <header><div class="p-mod-icon">${vic(modIcon(n))}</div><div><h3>${esc(n.name)} <span>(${lv}/${n.maxLevel})</span></h3><small>Step ${idx+1} of ${nodes.length} · ${n.currency==='token'?'vehicle token':n.currency==='wrench'?'wrenches':'blueprints'}</small></div><span class="p-mod-req ${blocked?'no':'ok'}">Lv.${need}</span></header>
        ${blocked?`<p class="p-mod-warn">${vic('lock')} Needs vehicle Lv.${need}. Yours is Lv.${vlv}.</p>`:''}
        ${FORMS.includes(n.name)?`<p class="p-mod-desc">Finishing every phase changes your vehicle into <strong>${esc(n.name)}</strong>.</p>`:''}
        <div class="p-phase-bar" role="img" aria-label="${lv} of ${n.maxLevel} phases">${segs}</div>
        <div class="p-mod-controls">${stepper(e)}<button data-set="${key}" data-value="${n.maxLevel}">Complete</button>${idx>0?`<button data-action="mods-upto" data-node="${n.node}">Mark all before this as done</button>`:''}</div>
        ${stats?`<table class="p-now-next"><tbody>${stats}</tbody></table>`:''}
        ${rewards.length?`<ul class="p-rewards">${rewards.map(r=>`<li class="${r.done?'done':''}">${r.done?vic('check'):vic('lock')}<span>Phase ${r.phase}: ${effLabel(r.id)}</span><b>+${effValue(r.id,r.gain)}</b></li>`).join('')}</ul>`:''}
        ${skill||FORMS.includes(n.name)?`<div class="p-unlock ${lv>=n.maxLevel?'done':''}">${lv>=n.maxLevel?vic('check'):vic('lock')}<span><strong>${esc(n.name)}</strong>${lv>=n.maxLevel?'Unlocked.':` Finish all ${n.maxLevel} phase${n.maxLevel>1?'s':''} to unlock ${skill?'its vehicle skill':'it'}.`}</span></div>`:''}
        <div class="p-mod-cost">${next?`<div><small>Next phase</small><strong>${esc(costText(next))}</strong></div><div><small>To finish this one</small><strong>${esc(costText(rest))}</strong></div>`:'<div><small>Done</small><strong>All phases finished</strong></div>'}</div>
      </article>
      <p class="p-note">Phase prices match the game's Modify button (Destroyer: 149 wrenches a phase). Modifications unlock in order, and each needs the vehicle level shown.</p>`;
  }
  function partsView(){
    const parts=extras.vehicle.upgrade.parts,i=selectedPart,p=PARTS[i],key='part:'+i,e=byKey.get(key),lv=value(key),expKey='cfg:partexp:'+i;
    const s=Core.partState(parts,lv,current(expKey)),slot=j=>{const l=value('part:'+j);return `<button class="p-part-slot ${j===i?'selected':''} ${l?'':'empty'}" data-vpart="${j}" aria-label="${PARTS[j].name}, level ${l}">${vic(PARTS[j].icon)}<b>Lv.${l}</b><small>${PARTS[j].name}</small></button>`;};
    const have=lv===current(key)?current(expKey):0,toNext=lv<s.max?Core.partCost(parts,lv,lv+1,have):null,toMax=Core.partCost(parts,lv,s.max,have);
    const planned=mode==='plan'&&target(key)>current(key)?costs(e,current(key),target(key)):null;
    const mk=MODS().parts[p.id],ms=partStats(i),nx=lv<s.max?Core.moduleStats(MODS(),mk.kind,lv+1,0):null,atk=mk.kind==='atk';
    const pc=n=>`+${Number(n).toLocaleString('en',{maximumFractionDigits:2})}%`,third=atk?'Troop DMG':'Troop HP';
    const rows=[[mk.slot,ms.slot,nx?.slot],[atk?'Troop ATK':'Troop DEF',ms.main,nx?.main],[third,ms.third,nx?.third]].map(([n,a,b])=>a||b?[n,pc(a),nx?pc(b):'',b>a]:null);
    const short=ms.thirdExact||!nx?0:Math.round((nx.third-ms.third)*(atk?MODS().powerPer.atk:MODS().powerPer.def)/5);
    return `<div class="p-parts-stage"><div class="p-parts-col">${[0,2,4].map(slot).join('')}</div><div class="p-parts-tank">${tankArt()}</div><div class="p-parts-col">${[1,3,5].map(slot).join('')}</div></div>
      <article class="p-part-detail"><header><div class="p-mod-icon">${vic(p.icon)}</div><div><h3>${esc(p.name)}</h3><small>Lv.${lv} of ${s.max}</small></div><div class="p-gear-power"><small>Power</small><strong>${fmt(ms.power)}</strong></div>${stepper(e)}</header>
        ${s.barOpen?`<div class="p-milestones"><div class="p-ms-marks">${[25,50,75,100].map(m=>`<span class="${s.pct>=m?'on':''}" style="left:${m}%">${m}%</span>`).join('')}</div><div class="p-ms-bar"><i style="width:${s.pct}%"></i><b>${s.pct}%</b></div></div>
        <div class="p-part-exp"><span>EXP</span>${mode==='progress'?`<input type="number" inputmode="numeric" min="0" max="${s.need-1}" step="1" value="${s.exp}" data-level="${expKey}" data-side="current" aria-label="${esc(p.name)} EXP in this level">`:`<strong>${fmt(s.exp)}</strong>`}<span>/ ${fmt(s.need)}</span></div>`:lv>=s.max?'<p class="p-mod-desc">This module is at the top level.</p>':`<p class="p-mod-desc">The EXP bar opens at Lv.8. Until then, three modules of one level merge into one of the next level.</p>`}
        <div class="p-mod-cost">${toNext?`<div><small>To Lv.${lv+1}</small><strong>${fmt(toNext.exp)} EXP · ${fmt(toNext.parts)} Lv.1 module${toNext.parts===1?'':'s'}</strong></div>`:''}${lv<s.max?`<div><small>To Lv.${s.max}</small><strong>${fmt(toMax.exp)} EXP · ${fmt(toMax.parts)} Lv.1 modules</strong></div>`:''}${planned?`<div><small>Your plan: Lv.${current(key)} → ${target(key)}</small><strong>${esc(costText(planned))}</strong></div>`:''}</div>
        <div class="p-gear-row"><h5>Stats</h5>${nx?`<span>Now → Lv.${lv+1}</span>`:''}</div>${statTable(rows,!!nx)||'<small>No stats until Lv.1.</small>'}
        ${short?`<p class="p-unconfirmed">${vic('lock')} The ${third} step at this point in the bar isn't checked against the game yet (only Lv.8 up to the 50% mark is), so power here may be off by up to ${fmt(short)}.</p>`:''}
      </article>
      <p class="p-note">Checked against the game on all six modules at Lv.8: power and all three stats match the popup exactly. Inside the bar the first two stats grow with the bar percent, and the third stat steps up at each 25% mark. A Lv.2 module is worth 3 Lv.1 modules and each level after that triples, so costs are counted in Lv.1 modules of the same slot. Matches the game: Lv.8 needs 21,870 EXP for Lv.9.</p>`;
  }
  function pluginsView(){
    const q=formation,chipOf=slot=>combatData.chips[value(`cfg:chip:${q}:${slot}`)-1],rowOf=(chip,slot)=>chip?.lv[Math.min(value(`plugin:${q}:${slot}`),chip.lv.length-1)]||[0,0];
    const setOf=(f,read=value)=>Core.formationSet([0,1,2,3].map(slot=>{const c=combatData.chips[read(`cfg:chip:${f}:${slot}`)-1];return c?{type:c.type,quality:c.quality,rank:(c.lv[Math.min(read(`plugin:${f}:${slot}`),c.lv.length-1)]||[0])[0]}:null;}));
    const stars=(n,max=5)=>`<span class="p-stars" aria-label="${n} star${n===1?'':'s'}">${Array.from({length:Math.max(max,n)},(_,k)=>`<i class="${k<n?'on':''}">★</i>`).join('')}</span>`;
    const formPower=[0,1,2,3].reduce((t,slot)=>t+(chipPower(q,slot)?.power||0),0);
    const set=setOf(q),fac=FACTIONS[set.type],bonus=set.active?Object.values(combatData.vehicle.chips)[0]:null,nowB=bonus?.[set.level]||[0,0],nextB=bonus?.[set.level+1],allB=[0,1,2,3].reduce((t,f)=>{const s=setOf(f);return t+(s.active?(Object.values(combatData.vehicle.chips)[0][s.level]||[0])[0]:0);},0);
    const card=slot=>{const chip=chipOf(slot),row=rowOf(chip,slot),f=chip?FACTIONS[chip.type]:null,level=value(`plugin:${q}:${slot}`),pe=byKey.get(`plugin:${q}:${slot}`),pw=chipPower(q,slot);
      const fx=chip?Object.entries(chip.fx||{}).map(([id,v])=>`<tr><th>${effLabel(id)}</th><td>${effValue(id,v[Math.min(level,v.length-1)])}</td><td class="up">${level<v.length-1?'→ '+effValue(id,v[level+1]):'max'}</td></tr>`).join(''):'';
      const step=chip&&level<chip.lv.length-1?costs(pe,level,level+1):null;
      return `<article class="p-plugin p-plugin-${slot+1} ${f?'f-'+f[0]:'none'}"><div class="p-plugin-icon">${vic(PLUGIN_ICON[slot+1])}${f?`<span class="p-fac-dot" title="${f[1]}"></span>`:''}</div><div class="p-plugin-body"><label>${esc(combatData.chipSlots[slot+1])}<select data-level="cfg:chip:${q}:${slot}" data-side="${mode==='plan'?'target':'current'}"><option value="0">None</option>${combatData.chips.map((c,i)=>({c,i})).filter(({c})=>c.slot===slot+1).map(({c,i})=>`<option value="${i+1}" ${value(`cfg:chip:${q}:${slot}`)===i+1?'selected':''}>${esc(chipLabel(c.name))}</option>`).join('')}</select></label>${chip?`<strong class="p-plugin-power">Power ${fmt(pw.power)}${pw.exact?'':'+'}</strong>${chip.lv.length>1?pluginStarUp(pe,chip):'<small>No Star-Up for this plugin</small>'}${fx?`<table class="p-now-next"><tbody>${fx}</tbody></table>`:''}${step?`<small class="p-step-cost">Next step: ${esc(costText(step))}</small>`:''}`:'<small>Empty slot</small>'}</div></article>`;};
    return `<div class="p-formations" role="group" aria-label="Formation">${[0,1,2,3].map(f=>{const s=setOf(f);return `<button class="p-formation ${FACTIONS[s.type]?'f-'+FACTIONS[s.type][0]:''}" data-formation="${f}" aria-pressed="${f===q}"><span class="p-hex">${ROMAN[f]}</span>${stars(s.level)}<small>Squad ${f+1}</small></button>`;}).join('')}</div>
      <div class="p-form-head ${fac?'f-'+fac[0]:''}"><div class="p-fac-badge">${vic('chip')}</div><div><strong>${set.active?`Plugin Resonance ${stars(set.level)}`:'No Plugin Resonance'}</strong><small>${set.active?`Level ${set.level} (lowest star) · adds ATK +${fmt(nowB[0])} and DEF +${fmt(nowB[1])} to every hero${nextB?`. Next star: +${fmt(nextB[0])}`:''}`:'Four orange (Ultra) plugins in this squad, of any faction, turn it on. Its level is the lowest star among them.'} Every squad's resonance adds up: all squads give +${fmt(allB)} ATK and DEF now.</small></div></div>
      <div class="p-form-power"><span>Plugin power in Formation ${ROMAN[q]}</span><strong>${fmt(formPower)}</strong>${Imp?`<button class="p-shot-open" data-action="shot-open" data-kind="plugins">Read screenshots</button>`:''}</div>
      <div class="p-plugin-board"><span class="p-board-mark" aria-hidden="true">${ROMAN[q]}</span>${[0,1,3,2].map(card).join('')}</div>
      <p class="p-note">Plugin power matches the game at every star and Star-Up step. Set the stars, then tap the Star-Up Progress dots the way the game shows them. Formation ${ROMAN[q]} is Squad ${q+1}. These are the same plugins as on the Squads page, so changes show in squad power and plan totals. Every squad's Plugin Resonance adds to the vehicle ATK and DEF.</p>`;
  }
  function fitTree(){const st=root.querySelector('.p-stage'),g=root.querySelector('.p-graph');if(!st||!g||!st.clientWidth)return;const z=Math.max(.6,Math.min(1,(st.clientWidth-16)/Number(g.dataset.width)));if(z<.99){zoom=Math.round(z*100)/100;render();}}
  /* Keeping the user's place. Every edit redraws the planner from its saved state, which used to throw away
     where the user was: open sections snapped shut, scroll boxes (research tree, tabs, tables)
     went back to the start, the focused button vanished and the page height shrank, so on phones the page
     jumped toward the top. Before each redraw we note the page scroll, every scroll box, the open sections
     and the focused control, and put them all back straight after. The details drawer is no longer rebuilt
     on an edit: its contents are swapped in place, so it keeps its own scroll and stays open. */
  const SCROLLERS=['.p-stage','.p-tabs','.p-table','.p-mod-chain'],openState=new Map();
  const viewSig=()=>[section,tree,tableView,vtab,selectedSquad,formation,battleMode,mode].join('|');
  const attrValue=v=>String(v).replace(/["\\]/g,'\\$&');
  function controlKey(el){
    if(!el||!root||el===document.body||!root.contains(el))return null;
    let attrs=[...el.attributes].filter(a=>a.name.startsWith('data-'));
    if(!attrs.length)attrs=[...el.attributes].filter(a=>a.name==='aria-label');
    return attrs.length?el.tagName.toLowerCase()+attrs.map(a=>`[${a.name}="${attrValue(a.value)}"]`).join(''):null;
  }
  function scrollBoxes(scope){const out=[];for(const sel of SCROLLERS)scope.querySelectorAll(sel).forEach((el,i)=>out.push([sel+'#'+i,el]));return out;}
  function notePlace(scope){return {sig:viewSig(),x:window.scrollX,y:window.scrollY,boxes:new Map(scrollBoxes(scope).map(([k,el])=>[k,[el.scrollLeft,el.scrollTop]])),focus:controlKey(document.activeElement)};}
  function applyOpen(scope){scope.querySelectorAll('details[data-keep]').forEach(d=>{if(openState.has(d.dataset.keep))d.open=openState.get(d.dataset.keep);});}
  function restorePlace(scope,place,page){
    applyOpen(scope);
    const same=place.sig===viewSig();
    for(const [k,el] of scrollBoxes(scope)){const b=place.boxes.get(k);if(b&&(same||k.startsWith('.p-tabs#'))){el.scrollLeft=b[0];el.scrollTop=b[1];}}
    if(page&&(window.scrollY!==place.y||window.scrollX!==place.x)){try{window.scrollTo({left:place.x,top:place.y,behavior:'instant'});}catch(_){}}
    if(place.focus){const el=scope.querySelector(place.focus);if(el&&!el.disabled)el.focus({preventScroll:true});}
  }
  /* Optional screenshot import (planner-import.js). The player picks screenshots of the game's Building
     List or of Tactical Plugin Stats popups. They are read on this device (Tesseract OCR, vendored, loaded
     only here), and every value is shown for review: anything that didn't read cleanly starts unticked or
     is left out with the reason, so nothing is guessed. Saving takes a restore point first, so Undo works. */
  const Imp=window.POWPlannerImport;
  let shot=null,ocr=null,digitT=null,researchT=null;
  function loadScript(src){return new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>no(Error('load'));document.head.append(s);});}
  async function ocrWorker(){
    if(ocr)return ocr;
    const base=new URL('vendor/tesseract/',location.href).href;
    if(!window.Tesseract)await loadScript(base+'tesseract.min.js?v=5.1.1');
    ocr=await window.Tesseract.createWorker('eng',1,{workerPath:base+'worker.min.js',corePath:base+'tesseract-core-lstm.wasm.js',langPath:base.replace(/\/$/,''),gzip:true,workerBlobURL:false});
    return ocr;
  }
  async function ocrText(img,psm){
    const w=await ocrWorker(),c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    c.getContext('2d').putImageData(new ImageData(img.data,img.width,img.height),0,0);
    await w.setParameters({tessedit_pageseg_mode:psm});
    return (await w.recognize(c)).data.text||'';
  }
  // The same read with each line's box, for popups where position tells "now" from "next".
  async function ocrLines(img,psm){
    const w=await ocrWorker(),c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    c.getContext('2d').putImageData(new ImageData(img.data,img.width,img.height),0,0);
    await w.setParameters({tessedit_pageseg_mode:psm});
    return ((await w.recognize(c)).data.lines||[]).map(l=>({t:(l.text||'').trim(),b:[l.bbox.x0,l.bbox.y0,l.bbox.x1,l.bbox.y1]})).filter(l=>l.t);
  }
  // One line of only the characters given, as for the "+N" Mythic mark on a gear tile.
  async function ocrOnly(img,chars,psm='7'){
    const w=await ocrWorker();await w.setParameters({tessedit_char_whitelist:chars});
    try{return await ocrText(img,psm);}finally{await w.setParameters({tessedit_char_whitelist:''});}
  }
  // The same reader, shared with other pages that read screenshots (participation.js), so the site loads it one way.
  window.POWOcr={worker:ocrWorker,lines:ocrLines,fileImage:file=>fileImage(file)};
  async function fileImage(file){
    let src;
    try{src=await createImageBitmap(file);}catch(_){src=await new Promise((ok,no)=>{const im=new Image(),u=URL.createObjectURL(file);im.onload=()=>{URL.revokeObjectURL(u);ok(im);};im.onerror=()=>{URL.revokeObjectURL(u);no(Error('image'));};im.src=u;});}
    const c=document.createElement('canvas');c.width=src.width;c.height=src.height;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(src,0,0);src.close?.();
    const d=x.getImageData(0,0,c.width,c.height);return {width:d.width,height:d.height,data:d.data};
  }
  function shotStatus(text){if(shot)shot.status=text;const el=root.querySelector('[data-shot-status]');if(el)el.textContent=text;}
  async function readBuildingShots(files){
    if(!digitT){const r=await fetch('data/planner/import-digits.json?v=20261215-i1');if(!r.ok)throw Error('data');digitT=Imp.loadTemplates(await r.json());}
    const names=Imp.buildingNames(data.buildings),shots=[],bad=[];
    for(const [n,file] of files.entries()){
      shotStatus(`Reading screenshot ${n+1} of ${files.length}…`);
      let img;try{img=await fileImage(file);}catch(_){bad.push(n+1);continue;}
      const grid=Imp.findGrid(img);if(!grid.slots.length){bad.push(n+1);continue;}
      const slots=[];
      for(const sl of grid.slots){
        const ts=Imp.slotTiles(img,grid,sl);if(!ts){slots.push(null);continue;}
        const row=[];
        for(const t of ts){
          const lv=Imp.readLevel(img,t,digitT);
          // A digit the templates weren't sure of counts only when the OCR reads the same number.
          if(lv.level&&!lv.sure){const m=(await ocrText(Imp.levelImage(img,t),'7')).match(/(\d{1,2})\D*$/);if(m&&+m[1]===lv.level)lv.sure=true;}
          const nm=Imp.matchName((await ocrText(Imp.nameImage(img,t),'6')).trim(),names);
          row.push({col:t.col,shot:n+1,id:nm?.id||'',copy:nm?.copy,...lv});
        }
        slots.push(row);
      }
      shots.push({name:n+1,tab:Imp.whichTab(img,grid.slots[0].va),grid,gray:Imp.grayOf(img),slots});
    }
    const joined=Imp.joinShots(shots),tiles=[],flags=[...joined.flags];
    for(const [tab,list] of Object.entries(joined.lists)){tiles.push(...list);flags.push(...Imp.orderFlags(list));}
    const a=Imp.assign(tiles,data.buildings,Core.BUILDING_COPIES,current);flags.push(...a.flags);
    const doubt=new Set(flags.filter(f=>f.type==='unsure'||f.type==='order').map(f=>f.tile));
    const rows=Object.entries(a.values).filter(([k])=>byKey.has(k)).map(([key,to])=>({key,to,from:current(key),doubt:doubt.has(a.tiles[key])?(a.tiles[key].conflict?'Two screenshots disagree on this one.':'The level was hard to read.'):''}));
    const seen=new Set(tiles.map(t=>t.id)),missing=data.buildings.filter(b=>!seen.has(b.id)).map(b=>title(b.id));
    return {kind:'buildings',rows,flags:flags.filter(f=>f.type!=='unsure'&&f.type!=='order'),bad,missing,tabs:Object.keys(joined.lists).filter(Boolean),count:tiles.length,files:files.length};
  }
  async function readPluginShots(files,f){
    const reads=[],bad=[];
    for(const [n,file] of files.entries()){
      shotStatus(`Reading screenshot ${n+1} of ${files.length}…`);
      let img;try{img=await fileImage(file);}catch(_){bad.push(n+1);continue;}
      // Two popups show a plugin: Star-Up (what tapping a plugin opens) and Stats. Star-Up's grey print says which.
      const m=Imp.popupMasks(img),powerAt=(c,s,g,i)=>chipPowerAt(c,i).power,dark=await ocrLines(m.dark,'11');
      const white=await ocrLines(m.white,'11'),green=await ocrLines(m.green,'11');
      const r=Imp.isStarUp(dark)?Imp.readStarUp({width:img.width,dark,white,green},combatData.chips,powerAt,combatData.effectNames)
        :Imp.readPlugin({white:white.map(l=>l.t),green:green.map(l=>l.t)},combatData.chips,powerAt);
      reads.push({...r,shot:n+1});
    }
    const a=Imp.assignPlugins(f,reads),rows=[];
    for(let slot=0;slot<4;slot++){
      const ck=`cfg:chip:${f}:${slot}`,pk=`plugin:${f}:${slot}`;if(!(ck in a.values))continue;
      const r=reads.find(x=>!x.flag&&x.slot===slot);
      rows.push({key:ck,key2:pk,to:a.values[ck],to2:a.values[pk],from:current(ck),from2:current(pk),read:r,doubt:false});
    }
    return {kind:'plugins',formation:f,rows,reads,flags:a.flags,bad,files:files.length};
  }
  // Hero screen and its power popup: the popup's lines are exact, and the hero screen shows the gear tiles the popup covers.
  async function readHeroShots(files){
    const reads=[],bad=[];
    for(const [n,file] of files.entries()){
      shotStatus(`Reading screenshot ${n+1} of ${files.length}…`);
      let img;try{img=await fileImage(file);}catch(_){bad.push(n+1);continue;}
      // Small screenshots are scaled up to the width the readers know, so their print reads as well.
      if(img.width<1000)img=Imp.scaleImage(img,1054/img.width);
      const m=Imp.popupMasks(img),nameImg=Imp.heroNameImage(img),name=(await ocrText(nameImg,'7')).trim(),nameY=nameImg.nameTop!=null?(nameImg.nameTop+nameImg.nameBottom)/2:null;
      const dark=await ocrLines(m.dark,'11'),white=await ocrLines(m.white,'11');
      const pl=Imp.heroPowerLines(dark),pop=Object.values(pl.lines).filter(v=>v!=null).length>=2,st=Imp.heroScreenStats(white,img.width);
      const gear=Imp.heroGear(white,img.width,img.height,pop?pl.top:Infinity,{nameY,powerY:st?st.box[1]:null}),plus=[];
      // A Mythic "+N" counts only when two different cut-offs read the same digit.
      for(const g of gear){if(!g||g.covered){plus.push(null);continue;}const x=Imp.plusDigit(await ocrOnly(Imp.gearPlusImage(img,g.box,false),'+0123456')),y=Imp.plusDigit(await ocrOnly(Imp.gearPlusImage(img,g.box,true),'+0123456'));plus.push(x!=null&&x===y?x:null);}
      // Without the popup, the level bar under the power is read too.
      const level=!pop&&st?await ocrText(Imp.heroLevelImage(img,st.box),'7'):'';
      // The power under the hero, read again on its own with digits only.
      const pw=st&&Imp.heroPowerImage(img,st.box),power=pw?await ocrOnly(pw,'0123456789,'):st?null:undefined;
      const r=Imp.readHeroShot({width:img.width,height:img.height,name,nameY,dark,white,plus,level,power},combatData.heroes,img);
      if(r.flag){bad.push(n+1);continue;}
      reads.push({...r,shot:n+1});
    }
    return heroResult(Imp.joinUnnamed(reads),bad,files.length);
  }
  // Works the hero reads out against the planner. Reads with no hero (the name didn't read) wait for the player to name them.
  function heroResult(reads,bad,files){
    const a=combatState(),acc=engine.account(a),linesOf=h=>engine.hero(h,a,acc)?.lines||{};
    const gearIds=[1,2,3,4].map(s=>Object.fromEntries(combatData.equip.filter(e=>e.slot===s).map(e=>[e.quality,combatData.keys.equip[e.id]])));
    const by={},heroes=[];for(const r of reads)if(r.hero)(by[r.hero]||=[]).push(r);
    for(const [id,list] of Object.entries(by)){
      const raw=combatData.heroes.find(h=>h.key===id),shots=list.map(r=>r.shot),picked=list.some(r=>r.picked),m=Imp.mergeHeroReads(list);
      if(m.flag){heroes.push({id,shots,picked,flags:[{type:m.flag}],values:{},set:{}});continue;}
      const s=m.lines?Imp.solveHero(m,raw,gearIds,combatData.heroGates.gearCap,linesOf):Imp.solveHeroScreen(m,raw,gearIds,combatData.heroGates.gearCap,h=>engine.hero(h,a,acc)||{power:0},a.owned[id]||null);
      const set=Object.fromEntries(Object.entries(s.values).filter(([k,v])=>byKey.has(k)&&current(k)!==v));
      const read=k=>k in s.values&&byKey.has(k)?s.values[k]:current(k),b=combatState(read),now=b.owned[id]&&engine.hero(b.owned[id],b,engine.account(b));
      // Lines that come from the account, not the hero: when they differ, the planner's account settings are off.
      const mine=now?.lines||{},account=['structure','techs','vehicle'].filter(k=>m.lines&&m.lines[k]!=null&&Math.round(mine[k]||0)!==m.lines[k]).map(k=>({k,game:m.lines[k],planner:Math.round(mine[k]||0)}));
      heroes.push({id,shots,picked,flags:s.flags,values:s.values,set,total:m.total??m.screen?.power,screen:!m.lines,after:Math.round(now?.power||0),before:Math.round(a.owned[id]&&engine.hero(a.owned[id],a,acc)?.power||0),account});
    }
    // A hero picked by the player whose numbers fit no setting is not saved ticked.
    const rows=heroes.filter(h=>Object.keys(h.set).length).map(h=>({key:'hero:'+h.id,set:h.set,hero:h,doubt:h.flags.some(f=>f.type==='hero-total'||f.type==='hero-gear-fixed')||(h.picked&&h.after!==h.total)}));
    const unnamed=reads.filter(r=>!r.hero).map(r=>r.shot);
    return {kind:'heroes',heroes,rows,flags:[],bad,files,reads,unnamed};
  }
  // The player names a hero screenshot whose name didn't read; the reads are worked out again with it.
  function pickShotHero(n,id){
    const r=shot?.result;if(!r||r.kind!=='heroes'||!combatData.heroes.some(h=>h.key===id))return;
    const reads=r.reads.map(x=>x.shot===n?{...x,hero:id,picked:true}:x);
    shot.result=heroResult(reads,r.bad,r.files);
  }
  // Techs overview and tree screens. The overview marks whole trees MAX; a tree screen sets each node it shows.
  async function readResearchShots(files){
    if(!digitT){const r=await fetch('data/planner/import-digits.json?v=20261215-i1');if(!r.ok)throw Error('data');digitT=Imp.loadTemplates(await r.json());}
    // Research labels use their own font; its digits are added to the Building List ones.
    if(!researchT){const r=await fetch('data/planner/research-digits.json?v=20261216-r1');if(!r.ok)throw Error('data');researchT=digitT.concat(Imp.loadTemplates(await r.json()));}
    const trees=data.research,names=trees.map(t=>({id:t.id,name:t.name})),bad=[],flags=[],seen={},status={},from={};
    const read=async(img,w,ink,chars)=>{
      if(ink!=='white'){const a=Imp.researchLabel(await ocrOnly(Imp.wordImage(img,w,Imp.RESEARCH_INK[ink]),chars)),b=Imp.researchLabel(await ocrOnly(Imp.wordImage(img,w,Imp.strictInk[ink]),chars));return a&&b&&a.max&&b.max?a:null;}
      const texts=[];for(const k of ['RESEARCH_INK','strictInk'])for(const psm of ['7','8','13'])texts.push(await ocrOnly(Imp.wordImage(img,w,Imp[k].white),chars,psm));
      return Imp.confirmLabel(texts,Imp.labelGlyphs(img,w,Imp.RESEARCH_INK.white,researchT));
    };
    for(const [n,file] of files.entries()){
      shotStatus(`Reading screenshot ${n+1} of ${files.length}…`);
      let img;try{img=await fileImage(file);}catch(_){bad.push(n+1);continue;}
      const hit=Imp.matchName((await ocrText(Imp.treeTitleImage(img),'7')).trim(),names),labels=[];
      for(const [ink,chars] of hit?[['green','MAX'],['white','0123456789/']]:[['yellow','MAX'],['white','0123456789%']])
        for(const w of Imp.colorWords(img,Imp.RESEARCH_INK[ink])){const v=await read(img,w,ink,chars);if(v)labels.push({x:(w.x0+w.x1)/2,y:(w.y0+w.y1)/2,box:w,value:v});}
      if(hit){
        const t=trees.find(x=>x.id===hit.id),r=Imp.placeTreeShot(labels.filter(l=>l.value.max||l.value.of),t,img.width);
        if(r.flag){flags.push({type:r.flag,shot:n+1,tree:t.id});continue;}
        const got=seen[t.id]||={};
        for(const [node,lv] of Object.entries(r.values)){if(node in got&&got[node]!==lv)got[node]=NaN;else got[node]=lv;}
        (from[t.id]||=[]).push(n+1);
      }else{
        const tiles=[];
        for(const l of labels.filter(l=>l.value.max||l.value.pct!=null).sort((a,b)=>Math.abs(a.y-b.y)<40*img.width/1054?a.x-b.x:a.y-b.y)){
          const texts=[];for(const im of Imp.overviewNameImages(img,l.box))texts.push((await ocrText(im,'6')).replace(/\s+/g,' '));
          tiles.push({texts,value:l.value});
        }
        if(!tiles.length){bad.push(n+1);continue;}
        const ids=Imp.assignTrees(tiles,trees);let unnamed=0;
        tiles.forEach((t,i)=>{const id=ids[i];if(!id){unnamed++;return;}if(id in status&&JSON.stringify(status[id])!==JSON.stringify(t.value))status[id]={differ:true};else status[id]=t.value;});
        if(unnamed)flags.push({type:'tree-unnamed',shot:n+1,count:unnamed});
      }
    }
    const rows=[],checks=[];
    for(const t of trees){
      const list=entries.filter(e=>e.kind==='research'&&e.group===t.id),got=seen[t.id]||{},st=status[t.id],set={};
      if(st?.differ){flags.push({type:'tree-differ',tree:t.id});continue;}
      for(const e of list){
        const node=e.raw.id;let lv=got[node];
        if(Number.isNaN(lv)){flags.push({type:'node-differ',tree:t.id,node:e.name});continue;}
        if(st?.max){if(lv!=null&&lv!==e.max){flags.push({type:'max-differ',tree:t.id,node:e.name});continue;}lv=e.max;}
        if(lv!=null&&lv!==current(e.key))set[e.key]=lv;
      }
      if(!Object.keys(set).length&&!st&&!from[t.id])continue;
      const after=k=>k in set?set[k]:current(k),pct=list.length?Math.floor(list.reduce((s,e)=>s+after(e.key),0)*100/list.reduce((s,e)=>s+e.max,0)):0;
      const row={key:'tree:'+t.id,set,tree:t,shots:from[t.id]||[],game:st?.max?100:st?.pct,pct,doubt:st?.pct!=null&&pct!==st.pct};
      if(Object.keys(set).length)rows.push(row);else checks.push(row);
    }
    return {kind:'research',rows,checks,flags,bad,files:files.length};
  }
  // Edit Troops screens: the Heroes tab (hero badges, the troops popup) and the Soldier tab (troop type and tier).
  // Heroes are matched by their portrait against the planner's own hero icons.
  let faceIcons=null;
  async function squadIcons(){
    if(faceIcons)return faceIcons;
    const out={};
    await Promise.all(heroData.heroes.map(async h=>{const src=imagePath(`heroes/${h.id}/icon.avif`);if(!src)return;try{const r=await fetch(src);if(r.ok)out[h.id]=Imp.iconGray(await fileImage(await r.blob()));}catch(_){}}));
    if(Object.keys(out).length<heroData.heroes.length/2)throw Error('icons');
    return faceIcons=out;
  }
  const SQUAD_TYPES=['shooters','assaulters','riders'];
  async function readSquadShots(files){
    const icons=await squadIcons(),digits='0123456789',reads=[],bad=[];
    const arms=Object.entries(combatData.squad.arms).map(([id,a])=>({id,tier:a[0],line:a[1],name:a[5]})).filter(a=>a.name);
    for(const [n,file] of files.entries()){
      shotStatus(`Reading screenshot ${n+1} of ${files.length}…`);
      let img;try{img=await fileImage(file);}catch(_){bad.push(n+1);continue;}
      const tab=Imp.squadTab(img);if(!tab.tab){bad.push(n+1);continue;}
      const h=Imp.squadHeaderImages(img);
      const r={shot:n+1,tab:tab.tab,squad:Imp.squadDigit(await ocrOnly(h.squad,digits,'10')),power:Imp.squadPower(await ocrOnly(h.power,digits+',')),troops:Imp.squadTroops(await ocrOnly(h.troops,digits+',/')),tiles:[],rows:null,capacity:null};
      const cards=Imp.lightCards(img,tab.y);
      if(tab.tab==='heroes'){
        const tiles=Imp.squadTiles(img,tab.y);
        for(const [i,t] of tiles.entries()){
          shotStatus(`Reading screenshot ${n+1} of ${files.length}: hero ${i+1} of ${tiles.length}…`);
          let badge=0;
          if(t.badged){const [c,l]=Imp.badgeImages(img,t);badge=Imp.badgeDigit([await ocrOnly(c,digits,'10'),await ocrOnly(c,digits,'8'),await ocrOnly(l,digits,'8')]);}
          const face=Imp.faceBottom(img,t)<tab.y?Imp.matchFace(Imp.squadFace(img,t),icons):{id:null};
          r.tiles.push({badge,hero:face.id,ticked:Imp.isTicked(img,t)});
          await new Promise(ok=>setTimeout(ok));
        }
        for(const c of cards){const cap=Imp.capacityLines((await ocrLines(Imp.cardImage(img,c),'6')).map(l=>l.t));if(cap)r.capacity=cap;}
      }else{
        r.rows=[];
        for(const c of cards)for(const l of await ocrLines(Imp.cardImage(img,c),'6')){const row=Imp.troopRow(l.t,arms);if(row)r.rows.push({...row,count:Imp.troopCount(l.t,await ocrOnly(Imp.cardNumberImage(img,c,l),digits))});}
        if(!r.rows.length)r.rows=null;
      }
      if(!r.squad&&!r.tiles.length){bad.push(n+1);continue;}
      reads.push(r);
    }
    const m=Imp.mergeSquadReads(reads),field=store.squads.field,a=combatState(),rows=[];
    const power=(q,n)=>engine.squad(q.slots.filter(Boolean).map(id=>a.owned[id]).filter(Boolean),a,n,SQUAD_TYPES.indexOf(q.type)+1,q.tier,true);
    for(const s of m.squads){
      const q=field[s.n-1],set={};
      if(s.lineup&&[...s.lineup].sort().join()!==q.slots.filter(Boolean).sort().join())set.slots=[...s.lineup,...Array(5-s.lineup.length).fill(null)];
      if(s.type&&s.type!==q.type)set.type=s.type;
      if(s.tier&&s.tier!==q.tier)set.tier=s.tier;
      const after={...q,...set},now=power(q,s.n),then=power(after,s.n);
      Object.assign(s,{before:now.power,after:then.power,plannerTroops:then.troops,missing:after.slots.filter(id=>id&&!a.owned[id])});
      if(Object.keys(set).length)rows.push({key:'squad:'+s.n,set,squad:s,doubt:false});
    }
    return {kind:'squads',squads:m.squads,rows,flags:m.flags,bad,files:files.length};
  }
  // Vehicle Upgrade screen, the Modify screen it opens on, and the Exterior Module popups.
  function vehicleReadOptions(){
    const special=modNodes().filter(isSpecial);
    return {forms:FORMS,levels:combatData.vehicle.levels,maxLevel:data.vehicle_levels.maxLevel,ranks:extras.vehicle.upgrade.ranks.map(r=>r.name),
      parts:PARTS.map(p=>({...p,...MODS().parts[p.id]})),mods:MODS(),pool:extras.vehicle.upgrade.parts.pool,moduleStats:Core.moduleStats,
      nodes:special.map((n,i)=>({...n,...(combatData.vehicle.mods[i]||{}),name:n.name,node:n.node,max:n.maxLevel})).filter(n=>n.v),
      phaseRewards:Core.phaseRewards,effectNames:combatData.effectNames};
  }
  async function readVehicleShots(files){
    const o=vehicleReadOptions(),reads=[],bad=[],flags=[];
    for(const [n,file] of files.entries()){
      shotStatus(`Reading screenshot ${n+1} of ${files.length}…`);
      let img;try{img=await fileImage(file);}catch(_){bad.push(n+1);continue;}
      const im=Imp.vehicleImages(img),main=(await ocrLines(im.main,'6')).map(l=>l.t),kind=Imp.vehicleShotKind(main);
      let r;
      if(kind==='upgrade')r=Imp.readVehicleUpgrade(main,(await ocrLines(im.rank,'6')).map(l=>l.t),await ocrText(im.level,'7'),o);
      else if(kind==='modify')r=Imp.readModify(main,Imp.modBar(img),o);
      else if(kind==='module')r=Imp.readModule(main,o);
      else{bad.push(n+1);continue;}
      reads.push({...r,shot:n+1});flags.push(...r.flags.map(f=>({...f,shot:n+1})));
    }
    const m=Imp.mergeVehicleReads(reads,{...o,nodes:modNodes()});flags.push(...m.flags);
    const set={...m.values},over=k=>k in set?set[k]:current(k);over.now=over;
    const rows=[],changed=keys=>Object.fromEntries(keys.filter(k=>set[k]!==current(k)).map(k=>[k,set[k]]));
    const lv=changed(['v:level']);if(Object.keys(lv).length)rows.push({key:'vehicle:level',set:lv,label:`Vehicle level ${current('v:level')} → ${lv['v:level']}`});
    if(m.settings.vehicleRank!=null&&m.settings.vehicleRank!==setting('vehicleRank'))rows.push({key:'vehicle:rank',set:{},settings:{vehicleRank:m.settings.vehicleRank},label:`Modifier rank ${extras.vehicle.upgrade.ranks[setting('vehicleRank')]?.name} → ${extras.vehicle.upgrade.ranks[m.settings.vehicleRank].name}`});
    const mk=changed(Object.keys(set).filter(k=>k.startsWith('m:')));
    if(Object.keys(mk).length){const at=reads.find(r=>r.kind==='modify'&&r.node!=null),node=modNodes().find(x=>x.node===at?.node);rows.push({key:'vehicle:mods',set:mk,label:`Modifications: ${Object.keys(mk).length} to change${node?`, up to ${node.order}. ${node.name} at ${set['m:'+node.node]} of ${node.maxLevel}`:''}`});}
    const modules=PARTS.map((p,i)=>{
      const r=reads.find(x=>x.kind==='module'&&x.id===p.id&&x.level!=null),s=changed(['part:'+i,'cfg:partexp:'+i]);
      const after=partStats(i,over).power,before=partStats(i).power;
      if(Object.keys(s).length)rows.push({key:'vehicle:part:'+i,set:s,label:`${p.name}: Lv.${current('part:'+i)}, ${fmt(current('cfg:partexp:'+i))} EXP → Lv.${set['part:'+i]}, ${fmt(set['cfg:partexp:'+i])} EXP`});
      return r?{name:p.name,game:r.power,after,before}:null;
    }).filter(Boolean);
    const now=vehicleParts(),then=vehicleParts(over);
    return {kind:'vehicle',rows,flags,bad,files:files.length,power:m.power,modules,now,then,read:reads.length};
  }
  // Refugee List screens and a refugee's own popup. Only refugees with the house badge work in a building.
  async function readRefugeeShots(files){
    const roles=extras.refugees.roles,jobs=Object.entries(roles).map(([id,r])=>({id,name:r.job})),reads=[],bad=[];
    for(const [n,file] of files.entries()){
      shotStatus(`Reading screenshot ${n+1} of ${files.length}…`);
      let img;try{img=await fileImage(file);}catch(_){bad.push(n+1);continue;}
      if(Imp.isRefugeeList(img)){
        const cards=Imp.refugeeCards(img),out=[];if(!cards.length){bad.push(n+1);continue;}
        for(const [i,c] of cards.entries()){
          const r=Imp.refugeeCard(img,c);
          if(r.badge){shotStatus(`Reading screenshot ${n+1} of ${files.length}: refugee ${i+1} of ${cards.length}…`);const im=Imp.refugeeCardImages(img,c);r.name=((await ocrText(im.name,'7')).match(/[A-Za-z][A-Za-z'-]+/)||[])[0]||null;r.building=Imp.refugeeJob(await ocrText(im.job,'7'),jobs);}
          out.push(r);
        }
        reads.push({kind:'list',shot:n+1,cards:out,whole:Imp.refugeeListWhole(img,cards)});
      }else{
        const im=Imp.refugeePopupImages(img);
        const r=Imp.readRefugeePopup({name:await ocrText(im.name,'7'),job:await ocrText(im.job,'7'),stat:await ocrOnly(im.stat,'0123456789.+%,'),building:await ocrText(im.building,'6'),grade:Imp.refugeePopupGrade(img)},roles);
        if(!r.building){bad.push(n+1);continue;}
        reads.push({...r,shot:n+1});
      }
    }
    const copies={};
    for(const e of refBuildings()){if(current(e.key)>0)(copies[e.raw.id]||=[]).push(e.key);}
    const m=Imp.mergeRefugeeReads(reads,roles,{copies,slotKey:refKey}),rows=[];
    for(const j of m.jobs){
      const keys=Object.keys(m.values).filter(k=>(copies[j.building]||[]).some(b=>k.startsWith(refKey(b,''))));
      const set=Object.fromEntries(keys.filter(k=>m.values[k]!==current(k)).map(k=>[k,m.values[k]]));
      const total=list=>refStat(roles[j.building],refTotals(roles[j.building],list));
      Object.assign(j,{now:total((copies[j.building]||[]).flatMap(b=>crew(b,current))),then:j.set?total(keys.map(k=>m.values[k])):null,copiesN:(copies[j.building]||[]).length});
      if(j.set&&Object.keys(set).length)rows.push({key:'ref:'+j.building,set,job:j});
    }
    return {kind:'refugees',jobs:m.jobs,rows,flags:m.flags.filter(f=>f.type!=='ref-part'&&f.type!=='ref-half'),bad,files:files.length,popups:reads.filter(r=>r.kind==='popup'),all:m.flags};
  }
  async function runShotImport(files){
    shot={...shot,busy:true,result:null,error:''};drawer(shotView(),'shot-import');
    try{shot.result=shot.kind==='plugins'?await readPluginShots(files,shot.formation):shot.kind==='squads'?await readSquadShots(files):shot.kind==='vehicle'?await readVehicleShots(files):shot.kind==='refugees'?await readRefugeeShots(files):shot.kind==='heroes'?await readHeroShots(files):shot.kind==='research'?await readResearchShots(files):await readBuildingShots(files);}
    catch(_){shot.error='The screenshot reader could not start. Check your connection and try again: it downloads about 7 MB the first time.';}
    finally{shot.busy=false;if(ocr){ocr.terminate().catch(()=>{});ocr=null;}}
    if(root.querySelector(':scope>dialog.p-drawer[data-item="shot-import"]'))drawer(shotView(),'shot-import');
  }
  const pluginName=i=>chipLabel(combatData.chips[i-1]?.name||'None');
  const shotReadText={
    name:'no plugin name or Star-Up Progress read, so it doesn\'t look like a plugin popup.',
    starup:'no Star-Up Progress read, so it was left out.',
    label:'the stat names didn\'t read clearly, so it was left out.',
    power:'the power didn\'t read clearly, so it was left out.',
    stats:'the power and stats don\'t match one star and grade of any plugin, so it was left out.',
    kind:'couldn\'t tell which of the four plugins it is from the skill text, so it was left out.',
    next:'the power after the next star-up didn\'t read, and without it two levels fit, so it was left out.',
    unsure:'more than one plugin fits everything on it, so it was left out.'};
  const plugStep=(c,i)=>{const row=c?.lv[i]||[0,0];return `${row[0]}★ ${row[1]}/8`;};
  const heroLineName={structure:'Structure',techs:'Techs',vehicle:'Mod Vehicle Bonus'};
  const heroWhat={level:'Level',star:'Star',skill:'Skill',gear:'Equipment',exclusive:'Exclusive',honor:'Hall of Honor',outfit:'outfit'};
  function heroFlagText(fl,name){
    const t=fl.type.replace(/^hero-/,'');
    if(t==='popup')return `No power popup for ${name}, so nothing was taken. Tap the hero's power and screenshot the popup that opens.`;
    if(t==='differ')return `Two popups for ${name} show different numbers, maybe because one is older, so nothing was taken.`;
    if(t==='total')return `${name}'s popup lines don't add up to the power shown, so a number was misread. Untick unless the rest looks right.`;
    if(t==='gear-fixed')return `One of ${name}'s gear tiles read differently from what the Equipment line allows, so the gear was worked out from the power alone. It starts unticked: check the gear before saving.`;
    if(t==='gear-read')return `A gear level on ${name} didn't read, so that tile was left as it is.`;
    if(t==='level-read')return `${name}'s level didn't read, so it was left as it is.`;
    if(t==='screen-gear'){const which=fl.tiles.map(i=>['weapon','helmet','armor','boots'][i]).join(', ');return fl.found>1?`The hero screen shows ${name}'s gear levels and Mythic, but the ${which} could have more than one promotion. Add the power popup (tap the power) to settle it.`:`The hero screen shows ${name}'s gear levels and Mythic, but no promotion for the ${which} brings the planner to the game's power, so ${name}'s stars, skills or other settings differ from the game. Those promotions were left as they are; add the power popup (tap the power) to settle them.`;}
    if(t==='exclusive'&&fl.found>1)return `Different exclusive weapon star and breakthrough mixes give ${name} the same power, so set those by hand.`;
    if(t==='gear'&&fl.found>1)return `More than one gear setup gives ${name}'s Equipment line, so the gear was left as it is. Adding a screenshot of the hero screen, where every gear tile shows, settles it.`;
    const w=heroWhat[t]||t;
    return fl.found>1?`More than one setting gives ${name}'s ${w} line, so it was left as it is.`:`No setting in the planner gives ${name}'s ${w} line, so it was left as it is. Check it in the game.`;
  }
  function squadFlagText(fl,q){
    const n=`Squad ${q.n}`;
    switch(fl.type){
      case 'squad-face':return `Only ${fl.found} of ${n}'s 5 heroes read clearly (the others were ticked, covered or cut off), so its heroes were left as they are. Another squad's screenshot, where they have no tick, reads them.`;
      case 'squad-partial':return `Only ${fl.found} of ${n}'s 5 heroes show on your screenshots, so its heroes were left as they are. The game doesn't always list a squad's heroes together, so the rest are further down: on another squad's Edit Troops screen, scroll the hero list down until they show, and add that screenshot.`;
      case 'squad-lineup-differ':return `Screenshots show ${n} with different heroes, maybe because one is older, so its heroes were left as they are.`;
      case 'squad-power-differ':return `Two screenshots of ${n} show different power, maybe because one is older.`;
      case 'squad-rows-differ':return `Two Soldier screenshots of ${n} show different troops, so troop type and tier were left as they are.`;
      case 'squad-mixed':return `${n} has more than one kind of troop. The planner counts one type and tier per squad, so ${q.type?'only the type was set, and ':''}${q.type?'its':'type and tier were left as they are, and its'} power won't match the game exactly.`;
      default:return '';
    }
  }
  const treeName=id=>data.research.find(t=>t.id===id)?.name||title(id);
  function shotFlagText(fl,r){
    const where=t=>`screenshot ${t.shot}`,name=t=>t.id?title(t.id):'A building';
    switch(fl.type){
      case 'name':return `A building on ${where(fl.tile)} couldn't be named, so it was left out.`;
      case 'level':return `${name(fl.tile)} on ${where(fl.tile)} shows no level (it may be upgrading), so it was left out.`;
      case 'range':return `${name(fl.tile)} on ${where(fl.tile)} read as a level that can't exist, so it was left out.`;
      case 'copies':return `Counted ${fl.found} ${title(fl.id)} tiles across your screenshots, more than the ${fl.count} the game allows, so they were left as they are. Usually two screenshots didn't line up: overlap each one by a full row and try again.`;
      case 'differ':return `${title(fl.id)} shows as level ${fl.levels.join(' and level ')} on different screenshots, so it was left as it is. Check it in the game and set it by hand.`;
      case 'gap':return `Some ${fl.tab==='military'?'Military':'Shelter'} screenshots don't share a row with the others, so a page may be missing. Scroll a little less between screenshots.`;
      case 'align':return `Screenshot ${fl.shot} matched more than one place in the list. Check the buildings on it.`;
      case 'disagree':return `Screenshots ${fl.with} and ${fl.shot} show the same row differently, maybe because one is older. Those buildings start unticked.`;
      case 'tab':return `Screenshot ${fl.shot}: couldn't tell whether it shows Shelter or Military. Its rows were still read.`;
      case 'tree-empty':return `Screenshot ${fl.shot} shows ${treeName(fl.tree)} but no levels read on it, so it was left out.`;
      case 'tree-rows':case 'tree-fit':return `Screenshot ${fl.shot}: the levels read on ${treeName(fl.tree)} don't fit the tree's rows, so it was left out. A level may have misread; try it again.`;
      case 'tree-place':return `Screenshot ${fl.shot}: ${fl.found} places in ${treeName(fl.tree)} look the same, so it couldn't be placed. Include a row with a number such as 7/10.`;
      case 'tree-unnamed':return `Screenshot ${fl.shot}: ${fl.count} tree name${fl.count>1?'s':''} didn't read clearly, so ${fl.count>1?'those trees were':'that tree was'} left as ${fl.count>1?'they are':'it is'}.`;
      case 'tree-differ':return `${treeName(fl.tree)} shows differently on two overview screenshots, so it was left as it is.`;
      case 'node-differ':return `${fl.node} in ${treeName(fl.tree)} reads differently on two screenshots, so it was left as it is.`;
      case 'max-differ':return `${treeName(fl.tree)} is MAX on the overview but ${fl.node} reads lower on its tree screen, so that node was left as it is.`;
      case 'squad-tick':return `Screenshot ${fl.shot}: a ticked hero shows another squad's number, so check that screenshot.`;
      case 'squad-hero-differ':return `${hero(fl.hero)?.name||title(fl.hero)} shows in different squads on different screenshots, maybe because one is older, so those squads' heroes were left as they are.`;
      case 'slot':return `Two screenshots show a ${combatData.chipSlots[fl.slot+1]} for this formation, so neither was used.`;
      case 'ref-unread':return `Screenshot ${fl.shot}: ${fl.name||'a working refugee'}'s job didn't read, so that refugee was left out.`;
      case 'ref-too-many':return `Read ${fl.count} working ${title(fl.building)} refugees but the planner has room for ${fl.slots}. Check how many ${title(fl.building)} buildings you have under Buildings.`;
      case 'ref-popup-differ':return `${fl.name}'s popup and list card show different stars, maybe because one is older, so that job was left as it is.`;
      case 'ref-job':return `A refugee popup's job didn't read, so it was left out.`;
      case 'ref-step':case 'ref-step-many':return `A refugee popup's bonus doesn't fit one star step, so it was left out. Try the screenshot again.`;
      case 'vehicle-level':return `Screenshot ${fl.shot}: the vehicle level didn't read, or its ATK and DEF don't fit the level shown, so the level was left as it is.`;
      case 'vehicle-rank':return `Screenshot ${fl.shot}: the modifier rank under the badge didn't read clearly, so it was left as it is.`;
      case 'modify-none':return `Screenshot ${fl.shot}: the phase bar, hero stat and rewards don't fit any modification together, so modifications were left as they are.`;
      case 'modify-many':return `Screenshot ${fl.shot}: what shows fits more than one modification, so modifications were left as they are.`;
      case 'modify-later':return `The Modify screenshot shows a finished modification, so it may not be the one you're working on now. Earlier ones were set; later ones were left as they are. Screenshot the one Modify opens on to set the rest.`;
      case 'modify-differ':return `Two Modify screenshots show the same modification at different phases, maybe because one is older, so modifications were left as they are.`;
      case 'vehicle-differ':return `Two Upgrade screenshots disagree on the ${fl.key==='rank'?'modifier rank':'vehicle level'}, so it was left as it is.`;
      case 'vehicle-form':return `The Upgrade screen shows ${fl.form}, but the modifications read make it ${fl.made||'the starting form'}. Check the Modify screenshot.`;
      case 'module-name':return `Screenshot ${fl.shot}: the module's name and its stats point to different modules, so it was left out.`;
      case 'module-many':return `Screenshot ${fl.shot}: the module's power and stats fit more than one level, so it was left as it is.`;
      case 'module-fit':return `Screenshot ${fl.shot}: the module's power and stats don't fit any level and EXP, so it was left as it is. A number may have misread; try it again.`;
      case 'module-differ':return `Two screenshots show the same module differently, maybe because one is older, so it was left as it is.`;
      default:return '';
    }
  }
  function shotView(){
    const s=shot,head=s.kind==='plugins'?'Plugins from screenshots':s.kind==='squads'?'Squads from screenshots':s.kind==='vehicle'?'Vehicle from screenshots':s.kind==='refugees'?'Refugees from screenshots':s.kind==='heroes'?'Heroes from screenshots':s.kind==='research'?'Research from screenshots':'Buildings from screenshots';
    if(s.busy)return `<h2>${head}</h2><p data-shot-status aria-live="polite">${esc(s.status||'Starting the reader…')}</p><p class="p-note">Everything is read on this device. The first time, the reader downloads about 7 MB.</p>`;
    if(s.error)return `<h2>${head}</h2><p class="p-note warn">${esc(s.error)}</p><button class="btn" data-action="shot-again">Try again</button>`;
    if(!s.result){
      const pick=`<label class="btn primary p-shot-pick">Choose screenshots<input type="file" accept="image/*" multiple data-shot-files hidden></label>`;
      if(s.kind==='plugins')return `<h2>${head}</h2><ol class="p-shot-steps"><li>In the game, open the vehicle's Tactical Plugin screen and pick a formation.</li><li>Tap each of its 4 plugins and screenshot the popup that opens (Star-Up or Stats both work).</li><li>Choose the same formation here, then pick those 4 screenshots.</li></ol>
        <label class="p-shot-form">Formation <select data-shot-formation>${[0,1,2,3].map(f=>`<option value="${f}" ${f===s.formation?'selected':''}>Formation ${ROMAN[f]}</option>`).join('')}</select></label>${pick}
        <p class="p-note">The choice here decides which formation they go to. A plugin is only taken when everything the popup shows (power, stats, next star-up and skill) fits one plugin at one exact star and grade.</p>`;
      if(s.kind==='research')return `<h2>${head}</h2><ol class="p-shot-steps"><li>In the game, open Techs and screenshot the list of trees. Trees marked MAX are set from that alone.</li><li>For a tree that isn't MAX, open it and screenshot it from top to bottom. Each screenshot should show part of the last one.</li><li>Pick all of them here, in any order.</li></ol>${pick}
        <p class="p-note">A level is only taken when its row and its number fit the tree exactly. The tree's percent in the game is checked against the planner.</p>`;
      if(s.kind==='squads')return `<h2>${head}</h2><ol class="p-shot-steps"><li>In the game, open a squad's Edit Troops screen. On the Heroes tab, screenshot the hero list.</li><li>Do the same for each squad. Ticked heroes are hard to read, so each squad is read from another squad's screenshot.</li><li>A squad's heroes aren't always listed together. If one has fewer than 5 showing, scroll the list down on another squad's screen and screenshot the rest too.</li><li>Switch to the Soldier tab and screenshot it for each squad. That sets troop type and tier.</li><li>Pick all of them here, in any order.</li></ol>${pick}
        <p class="p-note">Heroes are matched by portrait, and a squad's lineup is only taken when every hero in it matched clearly. Squad power in the game is checked against the planner.</p>`;
      if(s.kind==='refugees')return `<h2>${head}</h2><ol class="p-shot-steps"><li>In the game, open the Refugee List. Tap a building below the list to show its refugees only, and screenshot it. Scroll and screenshot again if they don't all fit.</li><li>Do the same for each building you want to set.</li><li>A refugee with a half star has pieces toward the next star. Tap them and screenshot the popup, which gives the exact step.</li><li>Pick all of them here, in any order.</li></ol>${pick}
        <p class="p-note">Only refugees with the house badge are working. A building's refugees are only set when all of them are read exactly and the list is complete. The game doesn't show which copy of a building a refugee works in, so the best go into the first copies.</p>`;
      if(s.kind==='vehicle')return `<h2>${head}</h2><ol class="p-shot-steps"><li>In the game, open the vehicle and screenshot the Upgrade screen.</li><li>Open Modify and screenshot the modification it opens on, the one you're working on now.</li><li>Open Exterior Module, tap each module and screenshot the popup that opens.</li><li>Pick all of them here, in any order.</li></ol>${pick}
        <p class="p-note">A value is only taken when it fits the game exactly: the level by its ATK and DEF, a modification by its phase bar and rewards, a module by its power and stats. Plugins are read on the Tactical Plugin tab.</p>`;
      if(s.kind==='heroes')return `<h2>${head}</h2><ol class="p-shot-steps"><li>In the game, open a hero and screenshot the hero screen.</li><li>Tap the hero's power and screenshot the popup that opens.</li><li>Do the same for any other heroes, then pick all the screenshots here, in any order.</li></ol>${pick}
        <p class="p-note">The popup's power lines are exact, so a value is only taken when one setting gives that line. Anything that fits more than one way is listed and left as it is.</p>`;
      return `<h2>${head}</h2><ol class="p-shot-steps"><li>In the game, open Building List.</li><li>On Shelter, screenshot the first page, scroll, and screenshot again until you reach the end. Each page should show part of the last one.</li><li>Do the same on Military.</li><li>Pick all of them here, in any order.</li></ol>${pick}
        <p class="p-note">Screenshots are read on this device and never uploaded. You'll see every change before anything is saved.</p>`;
    }
    const r=s.result,warn=r.flags.map(fl=>shotFlagText(fl,r)).filter(Boolean);
    if(r.bad.length)warn.unshift(`Screenshot${r.bad.length>1?'s':''} ${r.bad.join(', ')} didn't look like ${r.kind==='plugins'?'a plugin popup':r.kind==='squads'?'an Edit Troops screen':r.kind==='vehicle'?'a vehicle Upgrade, Modify or Exterior Module screen':r.kind==='refugees'?'the Refugee List or a refugee popup':r.kind==='heroes'?'a hero screen (no hero name, gear or power read)':r.kind==='research'?'Techs or a research tree':'the Building List'}, so ${r.bad.length>1?'they were':'it was'} skipped.`);
    const list=warn.length?`<ul class="p-shot-flags">${warn.map(w=>`<li>${esc(w)}</li>`).join('')}</ul>`:'';
    const changed=r.rows.filter(x=>x.set||x.to!==x.from||(x.key2&&x.to2!==x.from2));
    let body;
    if(r.kind==='research'){
      const line=x=>{const n=Object.keys(x.set).length,check=x.game!=null?` Game ${x.game}%, planner ${x.pct}%${x.pct===x.game?', a match':''}${n?' after saving':''}.`:'';return `${esc(x.tree.name)}${n?`: ${n} level${n>1?'s':''} to change`:''}.${check}${x.doubt?` <small>${n?'The percent doesn\'t match, so this tree starts unticked. ':''}Screenshot the whole tree to set its nodes.</small>`:''}`;};
      body=`<p>Read ${r.rows.length+r.checks.length} research tree${r.rows.length+r.checks.length===1?'':'s'} from ${r.files} screenshot${r.files>1?'s':''}.</p>${list}
        ${r.rows.length?`<ul class="p-shot-reads">${r.rows.map(x=>`<li class="${x.doubt?'doubt':''}"><input type="checkbox" data-shot-row="${esc(x.key)}" ${x.doubt?'':'checked'} aria-label="Save ${esc(x.tree.name)}"> ${line(x)}</li>`).join('')}</ul>`:''}
        ${r.checks.filter(x=>x.doubt).map(x=>`<p class="p-note warn">${esc(x.tree.name)}: game ${x.game}%, planner ${x.pct}%. Screenshot the whole tree to set its nodes.</p>`).join('')}
        ${r.checks.some(x=>!x.doubt)?`<p class="p-note">Already match the game: ${esc(r.checks.filter(x=>!x.doubt).map(x=>x.tree.name).join(', '))}.</p>`:''}`;
    }else if(r.kind==='squads'){
      const names=ids=>ids.map(id=>hero(id)?.name||title(id)),items=r.squads.map(q=>{
        const row=r.rows.find(x=>x.squad===q),notes=q.flags.map(f=>squadFlagText(f,q)).filter(Boolean);
        if(q.missing.length){const n=names(q.missing);notes.push(`${n.join(', ')} ${n.length>1?"aren't":"isn't"} set up in Heroes yet, so the planner leaves ${n.length>1?'them':n[0]} out of squad power.`);}
        if(q.counted===false)notes.push(`The troop counts on the Soldier tab don't add up to the ${fmt(q.troops.now)} shown, so check that screenshot.`);
        const lineup=q.lineup?names(q.lineup).join(', '):'';
        const troops=q.type?`${title(q.type)}${q.tier?`, tier ${q.tier}`:''}`:'';
        const check=q.power!=null?` Power in the game ${fmt(q.power)}, planner ${q.after===q.power?`<strong>${fmt(q.after)}, a match</strong>`:fmt(q.after)}${q.after!==q.before?` after saving (${fmt(q.before)} now)`:''}.`:'';
        const cap=q.troops?` Troop capacity in the game ${fmt(q.troops.cap)}, planner ${q.plannerTroops===q.troops.cap?`${fmt(q.plannerTroops)}, a match`:fmt(q.plannerTroops)}.`:'';
        const changes=row?Object.keys(row.set).map(k=>k==='slots'?'heroes':k==='type'?'troop type':'tier').join(', '):'';
        return `<li>${row?`<input type="checkbox" data-shot-row="${esc(row.key)}" checked aria-label="Save Squad ${q.n}"> `:''}<strong>Squad ${q.n}</strong>${lineup?`: ${esc(lineup)}`:''}${troops?`. ${esc(troops)}`:''}.${check}${cap} <small>${row?`To change: ${changes}.`:'Already matches the planner.'}</small>${notes.length?`<ul class="p-shot-flags">${notes.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`:''}</li>`;
      }).join('');
      body=`<p>Read ${r.squads.length} squad${r.squads.length===1?'':'s'} from ${r.files} screenshot${r.files>1?'s':''}.</p>${list}<ul class="p-shot-reads">${items}</ul>`;
    }else if(r.kind==='refugees'){
      const items=r.jobs.map(j=>{
        const row=r.rows.find(x=>x.job===j),notes=[];
        const half=r.all.filter(f=>f.type==='ref-half'&&f.building===j.building).map(f=>f.name||'A refugee');
        if(half.length)notes.push(`${half.join(', ')} ${half.length>1?'show':'shows'} a half star, so the pieces aren't known. Tap ${half.length>1?'each':'them'} in the game and screenshot the popup.`);
        if(!half.length&&j.unsure.length)notes.push(`${j.unsure.join(', ')}: the stars didn't read clearly.`);
        if(!j.set&&!j.unsure.length&&j.count<=j.slots)notes.push(`Read ${j.count} working, and your ${title(j.building)}${j.copiesN>1?` buildings hold`:' holds'} ${j.slots}. Show that building's list from top to bottom so none are missed.`);
        const what=j.set?`${j.codes.length} working: ${[...j.codes].sort((a,b)=>b-a).map(refLabel).join(', ')}`:`${j.count} working read`;
        return `<li>${row?`<input type="checkbox" data-shot-row="${esc(row.key)}" checked aria-label="Save ${esc(j.job)}"> `:''}<strong>${esc(j.job)}</strong> (${esc(title(j.building))}): ${esc(what)}.${j.set?` <small>${row?`${esc(j.now)} now → ${esc(j.then)}`:'Already matches the planner.'}</small>`:''}${notes.length?`<ul class="p-shot-flags">${notes.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`:''}</li>`;
      }).join('');
      const pops=r.popups.filter(p=>p.code!=null).map(p=>`${p.name||'A refugee'} (${p.job}): ${refLabel(p.code)}`).join(', ');
      body=`<p>Read ${r.jobs.reduce((n,j)=>n+j.count,0)} working refugee${r.jobs.reduce((n,j)=>n+j.count,0)===1?'':'s'} from ${r.files} screenshot${r.files>1?'s':''}.</p>${list}<ul class="p-shot-reads">${items}</ul>${pops?`<p class="p-note">From popups: ${esc(pops)}.</p>`:''}`;
    }else if(r.kind==='vehicle'){
      const match=(a,b)=>a===b?`<strong>${fmt(b)}, a match</strong>`:fmt(b);
      const mods=r.modules.map(x=>`<li>${esc(x.name)}: power in the game ${fmt(x.game)}, planner ${match(x.game,x.after)}${x.after!==x.before?` after saving (${fmt(x.before)} now)`:''}.</li>`).join('');
      const check=r.power!=null?`<p class="p-shot-power">Vehicle power in the game ${fmt(r.power)}, planner ${r.then.exact?'':'~'}${match(r.power,r.then.total)}${r.then.total!==r.now.total?` after saving (${fmt(r.now.total)} now)`:''}.${r.then.total!==r.power?` Plugins aren't on these screenshots and add ${fmt(r.then.plugins)} here, so check them on the Tactical Plugin tab.`:''}</p>`:'';
      body=`<p>Read ${r.read} vehicle screen${r.read===1?'':'s'} from ${r.files} screenshot${r.files>1?'s':''}.</p>${list}
        ${r.rows.length?`<ul class="p-shot-reads">${r.rows.map(x=>`<li><input type="checkbox" data-shot-row="${esc(x.key)}" checked aria-label="Save ${esc(x.label)}"> ${esc(x.label)}</li>`).join('')}</ul>`:'<p>Everything read already matches the planner.</p>'}
        ${mods?`<ul class="p-shot-reads">${mods}</ul>`:''}${check}`;
    }else if(r.kind==='heroes'){
      const items=r.heroes.map(h=>{
        const name=hero(h.id)?.name||title(h.id),row=r.rows.find(x=>x.hero===h),notes=h.flags.map(f=>heroFlagText(f,name)).filter(Boolean);
        // The hero screen alone gives the level and gear; the rest of the hero shows only in the power popup.
        if(h.screen&&h.after!==h.total&&!h.flags.some(f=>f.type==='hero-screen-gear'))notes.push(`Only the hero screen was read, so ${name}'s level and gear were taken. Stars, skills, exclusive weapon and Hall of Honor show in the power popup (tap the power), so add it to match the game.`);
        if(h.picked)notes.push(h.after===h.total?`You named ${name} on a screenshot, and the game's power matches, so the read fits.`:`You named ${name} on a screenshot. The power doesn't match yet, so it starts unticked: check it's the right hero.`);
        for(const x of h.account||[])notes.push(`${name}'s popup shows ${heroLineName[x.k]} ${fmt(x.game)}; the planner gives ${fmt(x.planner)} from your account settings, so those settings are off, not ${name}.`);
        const check=h.total!=null?` Power in the game ${fmt(h.total)}, planner ${h.after===h.total?`<strong>${fmt(h.after)}, a match</strong>`:fmt(h.after)}${h.after!==h.before?` after saving (${fmt(h.before)} now)`:''}.`:'';
        const changes=row?Object.entries(row.set).map(([k,v])=>`${esc(byKey.get(k).name.slice(name.length+1))} ${fmt(current(k))} → ${fmt(v)}`).join(', '):'';
        return `<li class="${row?.doubt?'doubt':''}">${row?`<input type="checkbox" data-shot-row="${esc(row.key)}" ${row.doubt?'':'checked'} aria-label="Save ${esc(name)}"> `:''}<strong>${esc(name)}</strong> (screenshot ${h.shots.join(', ')}).${check} ${row?`<small>${changes}</small>`:h.flags.some(f=>f.type==='hero-popup'||f.type==='hero-differ')?'':'<small>Already matches the planner.</small>'}${notes.length?`<ul class="p-shot-flags">${notes.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`:''}</li>`;
      }).join('');
      // Hero screens whose name didn't read: the player says which hero each one is.
      const choices=combatData.heroes.map(h=>({id:h.key,name:hero(h.key)?.name||title(h.key)})).sort((x,y)=>x.name.localeCompare(y.name));
      const ask=(r.unnamed||[]).map(n=>`<li class="doubt">Screenshot ${n} is a hero screen, but the hero's name didn't read. Which hero is it? <span class="p-shot-form"><select data-shot-hero="${n}" aria-label="Hero on screenshot ${n}"><option value="">Pick the hero</option>${choices.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select> <button class="p-shot-open" data-action="shot-hero-pick" data-shot="${n}">Read it as this hero</button></span></li>`).join('');
      body=`<p>Read ${r.heroes.length} hero${r.heroes.length===1?'':'es'} from ${r.files} screenshot${r.files>1?'s':''}.</p>${list}${ask?`<ul class="p-shot-reads">${ask}</ul>`:''}<ul class="p-shot-reads">${items}</ul>`;
    }else if(r.kind==='plugins'){
      const pops=r.reads.map(x=>x.flag?`<li class="warn">Screenshot ${x.shot}: ${esc(shotReadText[x.flag]||shotReadText.stats)}</li>`:`<li>Screenshot ${x.shot}: ${esc(pluginName(x.chip+1))}, ${plugStep(combatData.chips[x.chip],x.level)}, power ${fmt(x.power)}${x.checked?', stats match':''}</li>`).join('');
      body=`<p>Formation ${ROMAN[r.formation]}: read ${r.rows.length} of 4 plugins.</p><ul class="p-shot-reads">${pops}</ul>${list}
        ${changed.length?`<table class="p-shot-table"><thead><tr><th></th><th>Slot</th><th>Now</th><th>From screenshots</th></tr></thead><tbody>${changed.map(x=>{const c0=combatData.chips[x.from-1],c1=combatData.chips[x.to-1];return `<tr><td><input type="checkbox" data-shot-row="${esc(x.key)}" checked aria-label="Save ${esc(combatData.chipSlots[Number(x.key.split(':')[3])+1])}"></td><td>${esc(combatData.chipSlots[Number(x.key.split(':')[3])+1])}</td><td>${c0?esc(pluginName(x.from))+' '+plugStep(c0,x.from2):'None'}</td><td>${esc(pluginName(x.to))} ${plugStep(c1,x.to2)}</td></tr>`;}).join('')}</tbody></table>`:'<p>Everything read already matches the planner.</p>'}`;
    }else{
      body=`<p>Read ${r.count} buildings from ${r.files} screenshot${r.files>1?'s':''}${r.tabs.length?` (${r.tabs.map(t=>t==='military'?'Military':'Shelter').join(' and ')})`:''}. ${r.rows.length-changed.length} already match the planner.</p>${list}
        ${changed.length?`<table class="p-shot-table"><thead><tr><th></th><th>Building</th><th>Now</th><th>Read</th></tr></thead><tbody>${changed.map(x=>`<tr class="${x.doubt?'doubt':''}"><td><input type="checkbox" data-shot-row="${esc(x.key)}" ${x.doubt?'':'checked'} aria-label="Save ${esc(byKey.get(x.key).name)}"></td><td>${esc(byKey.get(x.key).name)}${x.doubt?`<small>${esc(x.doubt)} Check it in the game before ticking.</small>`:''}</td><td>${x.from}</td><td>${x.to}</td></tr>`).join('')}</tbody></table>`:'<p>Every building read already matches the planner.</p>'}
        ${r.missing.length?`<p class="p-note">Not on these screenshots, so left as they are: ${esc(r.missing.join(', '))}.</p>`:''}`;
    }
    let power='';
    if(r.kind==='buildings'||r.kind==='plugins'){
    const me=people&&store.player&&people.find(p=>p.uid===store.player.uid),game=me?.profile?.powerBreakdown;
    const part=r.kind==='plugins'?'vehicle':'building',over=k=>{const x=changed.find(x=>x.key===k||x.key2===k);return x?(x.key===k?x.to:x.to2):current(k);};
    const before=plannerPower()[part],after=plannerPower(over)[part],gv=game?Number(game[part])||0:0;
    power=`<p class="p-shot-power">${part==='vehicle'?'Vehicle':'Building'} power in the planner: ${fmt(before)}${after!==before?` → <strong>${fmt(after)}</strong> with every change ticked`:''}.${gv?` Your game profile from ${esc(readDay(me.profile.collectedAt))} says ${fmt(gv)}.`:''}${part==='building'&&gv&&after<gv?' Season buildings aren\'t on the Building List; add them under Seasons.':''}</p>`;
    }
    return `<h2>${head}</h2>${body}${power}<div class="p-shot-actions">${changed.length?`<button class="btn primary" data-action="shot-apply">Save ticked changes</button>`:''}<button class="btn" data-action="shot-again">Pick other screenshots</button></div>`;
  }
  function applyShots(){
    const r=shot?.result;if(!r)return;
    const keys=new Set([...root.querySelectorAll('[data-shot-row]:checked')].map(x=>x.dataset.shotRow));
    const rows=r.rows.filter(x=>keys.has(x.key));if(!rows.length){closeDrawer();return;}
    checkpoint();
    if(r.kind==='squads'){
      const field=store.squads.field;
      for(const x of rows){const q=field[Number(x.key.split(':')[1])-1];if(x.set.slots){for(const o of field)if(o!==q)o.slots=o.slots.map(id=>x.set.slots.includes(id)?null:id);q.slots=x.set.slots.slice();}if(x.set.type)q.type=x.set.type;if(x.set.tier)q.tier=x.set.tier;}
    }else for(const x of rows){if(x.set){Object.assign(store.current,x.set);if(x.settings)Object.assign(store.settings,x.settings);continue;}store.current[x.key]=x.to;if(x.key2)store.current[x.key2]=x.to2;}
    if(save())message=r.kind==='refugees'?`Saved refugees for ${rows.length} job${rows.length>1?'s':''} from your screenshots. Undo puts back what you had.`:r.kind==='vehicle'?`Saved ${rows.length} vehicle change${rows.length>1?'s':''} from your screenshots. Undo puts back what you had.`:r.kind==='squads'?`Saved ${rows.length} squad${rows.length>1?'s':''} from your screenshots. Undo puts back what you had.`:r.kind==='research'?`Saved ${rows.length} research tree${rows.length>1?'s':''} from your screenshots. Undo puts back what you had.`:r.kind==='heroes'?`Saved ${rows.length} hero${rows.length>1?'es':''} from your screenshots. Undo puts back what you had.`:r.kind==='plugins'?`Saved ${rows.length} plugin${rows.length>1?'s':''} for Formation ${ROMAN[r.formation]} from your screenshots. Undo puts back what you had.`:`Saved ${rows.length} building level${rows.length>1?'s':''} from your screenshots. Undo puts back what you had.`;
    shot=null;closeDrawer();render();
  }
  function closeDrawer() {root.querySelector('.p-drawer')?.close();}
  function drawer(html,item='') {
    const inner=`<div class="p-drawer-top"><span>${mode==='progress'?'Editing progress':'Editing plan'}</span><button data-close aria-label="Close details">✕</button></div>${html}`;
    const open=root.querySelector(':scope>dialog.p-drawer[open]');
    if(open&&open.dataset.item===item){const place=notePlace(open),top=open.scrollTop;open.innerHTML=inner;open.scrollTop=top;restorePlace(open,place,false);return;}
    const opener=controlKey(document.activeElement);
    closeDrawer();const d=document.createElement('dialog');d.className='p-drawer';d.dataset.item=item;d.setAttribute('aria-label','Planner details');d.innerHTML=inner;root.append(d);
    // On close, hand focus back to the same tile in the redrawn page without scrolling to it.
    d.addEventListener('close',()=>{d.remove();const back=opener&&root.querySelector(':scope>[data-view] '+opener);if(back)back.focus({preventScroll:true});},{once:true});d.showModal();
  }
  function detail(key) {
    const e=byKey.get(key);if(!e)return;
    const lv=value(key),req=requirements(e,lv),from=mode==='plan'?current(key):lv;
    drawer(`<div class="p-detail-head">${picture(entryArt(e))}<div><h2>${esc(e.name)}</h2>${stepper(e)}<p>${esc(costText(costs(e,from,mode==='plan'?lv:e.max)))}</p></div></div>${e.kind==='research'&&e.raw.stats?.length?`<p>${e.raw.stats.map(s=>`${esc(s.label)}: ${esc(s.values[lv-1]??0)}${s.format==='percent'?'%':''}`).join(' · ')}</p>`:''}${req.length?`<p class="p-note">Prerequisites: ${req.map(r=>`${esc(byKey.get(r.key)?.name||r.key)} ${r.level}${r.conservative?' (conservative maximum)':''}`).join(' · ')}</p>`:''}<div class="p-tools"><button data-set="${key}" data-value="${e.max}">Complete</button><button data-set="${key}" data-value="0">${mode==='plan'?'Reset to progress':'Clear'}</button></div><div class="p-table"><table><thead><tr><th>Level</th><th>Cost for this level</th><th>Set ${mode==='plan'?'target':'progress'}</th></tr></thead><tbody>${Array.from({length:e.max},(_,i)=>i+1).map(n=>`<tr ${n===lv?'class="selected"':''}><th>${n}${n<=lv?' ✓':''}</th><td>${esc(costText(costs(e,n-1,n)))}</td><td><button data-set="${key}" data-value="${n}" ${mode==='plan'&&n<current(key)?'disabled':''}>${n===lv?'Selected':'Set '+n}</button></td></tr>`).join('')}</tbody></table></div>`,key);
  }
  /* Star pieces drawn as our own SVG: a 5-point star cut into 5 pieces (hero stars), a pentagon cut into
     5 pieces (exclusive weapon Star Up) or a hexagon cut into 6 pieces (equipment promotion). */
  function shape(kind,filled,tone=''){
    const c=22,pt=(a,r)=>`${(c+r*Math.cos(a*Math.PI/180)).toFixed(2)} ${(c+r*Math.sin(a*Math.PI/180)).toFixed(2)}`;let paths='';
    if(kind==='star'){for(let k=0;k<5;k++){const a=-90+k*72;paths+=`<path class="${k<filled?'on':''}" d="M${c} ${c}L${pt(a-36,8.6)}L${pt(a,21)}L${pt(a+36,8.6)}Z"/>`;}}
    else if(kind==='pent'){for(let k=0;k<5;k++){const a=-90+k*72;paths+=`<path class="${k<filled?'on':''}" d="M${c} ${c}L${pt(a,20.5)}L${pt(a+72,20.5)}Z"/>`;}}
    else for(let k=0;k<6;k++){const a=-90+k*60;paths+=`<path class="${k<filled?'on':''}" d="M${c} ${c}L${pt(a,20)}L${pt(a+60,20)}Z"/>`;}
    return `<svg class="p-shape ${kind} ${tone}" viewBox="0 0 44 44" aria-hidden="true">${paths}</svg>`;
  }
  /* A row of 5 stars for one counter. steps = pieces done; offset = stored value at 0 pieces. */
  function pieceRow(key,steps,per,{kind='star',tone='',offset=0,name='star'}={}){
    const stars=Math.floor(steps/per),bits=steps%per;
    return `<div class="p-pieces" role="group" aria-label="${esc(title(name))}s">${[0,1,2,3,4].map(i=>{const fill=i<stars?per:i===stars?bits:0,full=(i+1)*per,to=steps===full?i*per:full;return `<button class="p-piece-btn" data-set="${esc(key)}" data-value="${offset+to}" aria-label="${steps===full?`Set to ${i} ${name}${i===1?'':'s'}`:`Set to ${i+1} full ${name}${i?'s':''}`}">${shape(kind,fill,tone)}</button>`;}).join('')}</div>`;
  }
  /* Tactical Plugin Star-Up, read like the game: stars, then Star-Up Progress X/8 toward the next star.
     The stored level is unchanged (stars x 8 + progress = the row in chip.lv), so old saves read the same. */
  function pluginStarUp(e,chip){
    const key=e.key,lv=Math.min(value(key),chip.lv.length-1),[st,pr]=chip.lv[lv]||[0,0],cap=chip.lv.length-1,top=chip.lv[cap][0];
    const min=mode==='plan'&&target(`cfg:chip:${e.squad}:${e.slot}`)===current(`cfg:chip:${e.squad}:${e.slot}`)?current(key):0;
    const at=(s,g)=>{if(s>=top)return cap;const i=chip.lv.findIndex(r=>r[0]===s&&r[1]===g);return i<0?cap:i;};
    const btn=(to,cls,label,inner)=>`<button class="${cls}" data-set="${esc(key)}" data-value="${to}" aria-label="${esc(label)}" ${to<min?'disabled':''}>${inner}</button>`;
    const starBtns=Array.from({length:top},(_,k)=>{const n=k+1,to=n===st?at(n-1,pr):at(n,n>=top?0:pr);return btn(to,`p-plug-star${n<=st?' on':''}${n>5?' high':''}`,n===st?`Set to ${n-1} stars`:`Set to ${n} star${n===1?'':'s'}`,'★');}).join('');
    const track=st>=top?'':`<div class="p-plug-track" role="group" aria-label="Star-Up Progress">${Array.from({length:8},(_,k)=>{const n=k+1,last=n===8,to=last?at(st+1,0):n===pr?at(st,n-1):at(st,n);return btn(to,`p-plug-node${last?' end':''}${n<=pr?' on':''}`,last?`Star up to ${st+1} stars`:n===pr?`Set progress to ${n-1} of 8`:`Set progress to ${n} of 8`,'<i></i>');}).join('')}</div>`;
    return `<div class="p-plug-ctl"><div class="p-plug-stars${top>5?' ten':''}" role="group" aria-label="Stars, ${st} of ${top}">${starBtns}</div><div class="p-plug-progress"><span>${st>=top?'Max stars':`Star-Up Progress <b>${pr}/8</b>`}</span></div>${track}<div class="p-piece-step"><button data-p-step="${esc(key)}" data-delta="-1" ${lv<=min?'disabled':''} aria-label="Back one Star-Up step">− step</button><button data-p-step="${esc(key)}" data-delta="1" ${lv>=cap?'disabled':''} aria-label="Forward one Star-Up step">+ step</button></div></div>`;
  }
  function pieceStep(key,label){
    const e=byKey.get(key),lv=value(key),base=e.refBuilding?gradeStart[placement(lv).grade]:0;
    const min=base||(mode==='plan'?current(key):0),cap=base?base+25:capFor(e);
    return `<div class="p-piece-step"><button data-p-step="${esc(key)}" data-delta="-1" ${lv<=Math.max(min,key.endsWith(':rank')?1:0)?'disabled':''} aria-label="Remove one ${esc(label)} piece">− piece</button><button data-p-step="${esc(key)}" data-delta="1" ${lv>=cap?'disabled':''} aria-label="Add one ${esc(label)} piece">+ piece</button>${base?`<button class="p-max" data-set="${key}" data-value="${cap}" ${lv===cap?'disabled':''}>Max</button>`:maxButton(e,lv)}</div>${maxNote(e)}`;
  }
  const STAT_NAMES=['Hero ATK','Hero DEF','Hero ATK %','Hero DEF %','Troop capacity','Troop capacity %'];
  const statText=(n,i)=>i===2||i===3||i===5?`+${n.toFixed(1)}%`:`+${fmt(Math.round(n))}`;
  /* rows: [name, now, next] as text; a next value is shown with an arrow, green when it goes up. */
  function statTable(rows,withNext){
    rows=rows.filter(Boolean);if(!rows.length)return '';
    return `<table class="p-gear-stats"><tbody>${rows.map(([n,a,b,up])=>`<tr><th>${esc(n)}</th><td>${a}</td>${withNext?`<td class="${up?'up':''}">${b?'→ '+b:''}</td>`:''}</tr>`).join('')}</tbody></table>`;
  }
  function statRows(now,next){return now.map((n,i)=>{const m=next?next[i]:n;return n||m?[STAT_NAMES[i],statText(n,i),next?statText(m,i):'',m>n]:null;});}
  function fxRows(now,next){return now.map((f,i)=>{const m=next?next[i].value:f.value;return f.value||m?[combatData.effectNames[f.id]?.[0]||'Bonus',`+${f.value.toFixed(1)}%`,next?`+${m.toFixed(1)}%`:'',m>f.value]:null;});}
  const starsWord=n=>`${n} promotion star${n===1?'':'s'}`;
  /* Said when the typed enhancement is above what the promotion allows, so the power gap is never a mystery. */
  function clampText(entered,st,unlock){
    const need=unlock?`${starsWord(Core.gearStars(unlock.promote).stars)}${Core.gearStars(unlock.promote).pieces?` and ${Core.gearStars(unlock.promote).pieces} pieces`:''}${unlock.mythic>st.mythic?` and mythic +${unlock.mythic}`:''}`:'';
    return `You entered ${entered}. The game stops at ${st.maxEnhance} until ${need||'more promotion'}, so power counts ${st.level} for now. Set the promotion stars to match the game.`;
  }
  function gearCard(id,slot,i){
    const qKey=heroKey(id,slot+'Quality'),q=value(qKey),items=combatData.equip.filter(e=>e.slot===i+1).sort((a,b)=>b.quality-a.quality),item=items.find(e=>e.quality===q),cap=combatData.heroGates.gearCap;
    const side=mode==='plan'?'target':'current',pick=`<select data-level="${qKey}" data-side="${side}" aria-label="${title(slot)} item">${[`<option value="0" ${!q?'selected':''} ${mode==='plan'&&current(qKey)>0?'disabled':''}>Nothing equipped</option>`,...items.map(e=>`<option value="${e.quality}" ${q===e.quality?'selected':''} ${mode==='plan'&&e.quality<current(qKey)?'disabled':''}>${esc(e.name.replace('-',' '))}</option>`)].join('')}</select>`;
    if(!item)return `<article class="p-gear p-gear-none"><header>${picture('heroes/equipment/slot-'+slot+'.avif')}<div><h4>${title(slot)}</h4>${pick}</div></header></article>`;
    const lvKey=heroKey(id,slot),prKey=heroKey(id,slot+'Promotion'),myKey=heroKey(id,slot+'Mythic'),g={level:value(lvKey),promote:value(prKey),mythic:value(myKey)},st=Core.gearState(item,cap,g),promotable=q===5;
    const next=promotable&&st.promote<30?Core.gearState(item,cap,{...g,promote:st.promote+1}):null;
    const raise=promotable?cap.promoteBonus.findIndex((b,p)=>p>st.promote&&b>cap.promoteBonus[st.promote]):-1;
    const promoCost=next?costText(costs(byKey.get(prKey),st.promote,st.promote+1)):'',enCost=st.level<st.maxEnhance?costText(costs(byKey.get(lvKey),st.level,st.level+1)):'';
    const needs=promotable&&st.mythic<6?cap.mythicNeeds[st.mythic]:null;const unlock=st.clamped?Core.gearUnlock(cap,q,g.level,st.promote,st.mythic):null;
    return `<article class="p-gear q${q}"><header>${picture('heroes/equipment/slot-'+slot+'.avif')}<div><h4>${title(slot)}</h4>${pick}</div><div class="p-gear-power"><small>Item power</small><strong>${fmt(Math.floor(st.power))}</strong></div></header>
      ${promotable?`<section><div class="p-gear-row"><h5>Promotion</h5><span>${Core.gearStars(st.promote).stars} of 5 stars · ${st.promote%6} of 6 pieces</span></div>${pieceRow(prKey,st.promote,6,{kind:'hex',name:'promotion star'})}${pieceStep(prKey,'promotion')}${st.level<cap.promoteNeedsEnhance&&st.promote<30?`<small class="p-warn">The game opens promotion at enhancement ${cap.promoteNeedsEnhance}.</small>`:''}</section>`:''}
      <section><div class="p-gear-row"><h5>Enhancement</h5><span>${st.clamped?`Counts as ${st.level} of ${st.maxEnhance} max`:`Level ${st.level} of ${st.maxEnhance} max`}</span></div>${stepper(byKey.get(lvKey))}${st.clamped?`<small class="p-warn">${clampText(g.level,st,unlock)}</small>`:''}<small>${promotable?(raise>0?`Max enhancement rises to ${st.maxEnhance+cap.promoteBonus[raise]-cap.promoteBonus[st.promote]} at ${starsWord(Core.gearStars(raise).stars)}.`:'Promotion is at its highest max enhancement.'):`D${q} items stop at enhancement ${st.maxEnhance}. Only D5 items can be promoted.`}</small></section>
      ${promotable?`<section><div class="p-gear-row"><h5>Mythic</h5><span>${st.mythic?`+${st.mythic} · enhancement stats +${item.my[st.mythic-1]}%`:'Not started'}</span></div>${stepper(byKey.get(myKey))}${needs?`<small>Next mythic level needs enhancement ${needs[0]} and ${starsWord(Core.gearStars(needs[1]).stars)}${st.level>=needs[0]&&st.promote>=needs[1]?'. You have both':''}.</small>`:''}</section>`:''}
      ${promotable?`<section><div class="p-gear-row"><h5>Promotion stats</h5>${next?'<span>Now → next piece</span>':''}</div>${statTable([['Max enhancement',String(st.maxEnhance),next&&next.maxEnhance>st.maxEnhance?String(next.maxEnhance):'',next&&next.maxEnhance>st.maxEnhance],...statRows(st.promo,next?.promo),...fxRows(st.effects,next?.effects)],!!next)}</section>`:''}
      <section><div class="p-gear-row"><h5>${promotable?'Enhancement stats':'Item stats'}</h5></div>${statTable(statRows(st.enhance),false)||'<small>No stats at this level.</small>'}</section>
      ${promoCost||enCost?`<section class="p-gear-cost">${promoCost?`<div><span>Next promotion piece</span><strong>${esc(promoCost)}</strong></div>`:''}${enCost?`<div><span>Next enhancement level</span><strong>${esc(enCost)}</strong></div>`:''}</section>`:''}
    </article>`;
  }
  /* Exclusive weapon, laid out like the game's screen: 5 pentagon stars of 5 pieces, item power, hero stats
     now and after the next piece, and the Star Up price in the hero's own shards or universal shards. */
  function exclusiveCard(id,raw){
    const key=heroKey(id,'exclusive'),st=Core.exclusiveState(raw.ex,value(key)),nx=st.next;
    const frag=Object.values(combatData.items).find(v=>v.hero===id&&v.kind==='weapon-fragment'),own=frag?.name||'Hero Exclusive Fragment',weapon=own.replace(/ Fragment$/,'');
    const uni=combatData.items[frag?.universal||'exclusive-fragment']?.name||'Universal Exclusive Equipment Fragment',plural=n=>n===1?'':'s';
    const step=nx?Core.exclusiveShards(raw.cost.ex,st.steps,st.steps+1):0,toMax=Core.exclusiveShards(raw.cost.ex,st.steps,st.max);
    const from=mode==='plan'?current(key):st.steps,planned=st.steps>from?Core.exclusiveShards(raw.cost.ex,from,st.steps):0;
    const pct=v=>`+${Number(v).toLocaleString('en',{maximumFractionDigits:1,minimumFractionDigits:1})}%`;
    const rows=st.steps||nx?[['Hero ATK',`+${fmt(st.atk)}`,nx?`+${fmt(nx.atk)}`:'',nx&&nx.atk>st.atk],['Hero DEF',`+${fmt(st.def)}`,nx?`+${fmt(nx.def)}`:'',nx&&nx.def>st.def],...st.extra.map((x,k)=>{const m=nx?nx.extra[k].value:x.value;return [combatData.effectNames[x.id]?.[0]||'Troop bonus',pct(x.value),nx?pct(m):'',m>x.value];})]:[];
    return `<article class="p-gear p-excl"><header><div class="p-excl-mark">${shape('pent',5)}</div><div><h4>${esc(weapon)}</h4><small>${esc(hero(id).name)}'s exclusive weapon</small></div><div class="p-gear-power"><small>Item power</small><strong>${fmt(st.power)}</strong></div></header>
      <section><div class="p-gear-row"><h5>Star Up</h5><span>${st.stars} of 5 stars · ${st.pieces} of 5 pieces</span></div>${pieceRow(key,st.steps,5,{kind:'pent',name:'weapon star'})}${pieceStep(key,'weapon star')}${st.steps?'':'<small>The first piece unlocks the weapon. It needs 3 hero stars (rank 11) and HQ 12, and opens on the game’s release schedule.</small>'}</section>
      ${rows.length?`<section><div class="p-gear-row"><h5>Stats</h5>${nx?'<span>Now → next piece</span>':''}</div>${statTable(rows,!!nx)}</section>`:''}
      <section class="p-gear-cost p-excl-cost">${nx?`<div><span>Next piece: one Star Up</span><strong>${fmt(step)} ${esc(own)}${plural(step)}</strong><em>or</em><strong>${fmt(step)} ${esc(uni)}${plural(step)}</strong></div><div><span>To 5 full stars</span><strong>${fmt(toMax)} shard${plural(toMax)} in total</strong></div>`:'<div><span>Star Up</span><strong>All 5 stars complete</strong></div>'}${planned?`<div><span>Your plan: ${from} → ${st.steps} pieces</span><strong>${fmt(planned)} shard${plural(planned)}</strong></div>`:''}</section>
      <small>Each Star Up costs the same number of shards either way, so the totals count ${esc(weapon)} shards and universal shards together. Plan totals list them as ${esc(own)}s.</small>
    </article>`;
  }
  /* Same words and order as the game's hero power (i) panel, so each line can be checked against it. */
  const POWER_LINES={level:'Level Power',star:'Star Power',skill:'Skill Power',equip:'Equipment Power',vehicle:'Mod Vehicle Bonus',structure:'Structure',techs:'Techs',hoh:'Hall of Honor',exclusive:'Exclusive Equipment',outfit:'Outfits'};
  // The game counts the vehicle, the faction building, research and the player's other heroes in every hero's numbers.
  function gearLevelNote(gear){
    const minimum=combatData.heroGates.gearCap.promoteNeedsEnhance;
    const low=gear.flatMap((g,i)=>g.promote && g.level<minimum ? [['Weapon','Helmet','Armor','Boots'][i]+' (Lv. '+g.level+')'] : []);
    return low.length?`<p class="p-warn">Check enhancement levels for ${low.join(', ')}. Promotion requires level ${minimum}. Equipment Power uses the levels shown here.</p>`:'';
  }
  function heroAccountNote(raw,stats){
    const building=title(combatData.buildings[raw.camp]?.id||'');
    const missing=[['vehicle','Vehicle','Vehicle'],['structure','buildings',building||'Faction building'],['techs','research','Research']].filter(([k])=>!(stats.lines[k]>0));
    return `${missing.length?`<div class="p-card p-missing"><h4>Not entered yet: ${missing.map(m=>esc(m[2])).join(', ')}</h4><small>The game adds these to every hero's power and stats, so the planner shows less until they are filled in.</small><div class="p-tools">${missing.map(([,sec,label])=>`<button data-section="${sec}">Go to ${esc(label)}</button>`).join('')}</div></div>`:''}
      <p class="p-note">Enter Hall of Honor levels for all activated heroes. Their flat ATK and DEF bonuses apply across factions. Only this hero’s own Honor power appears above. Guard of Order decorations can raise troop capacity without changing Hero Power.</p>`;
  }
  function heroDetail(id) {
    const h=hero(id),lv=heroLevel(id);if(!h)return;
    const raw=combatData.heroes.find(h=>h.key===id),rank=value(heroKey(id,'rank'))||1,a=combatState(),stats=lv?engine.hero(a.owned[id],a):null;
    const field=(name,key,note='')=>`<div class="p-card"><h4>${esc(name)}</h4>${stepper(byKey.get(heroKey(id,key)))}${note?`<small>${note}</small>`:''}</div>`;
    let delta=0,compare='';
    if(stats&&mode==='progress'&&heroSeen?.id===id)delta=stats.power-heroSeen.power;
    heroSeen=stats?{id,power:stats.power}:null;
    if(stats&&mode==='plan'){const b=combatState(current),before=b.owned[id]?engine.hero(b.owned[id],b).power:0;if(stats.power!==before)compare=`<span class="p-delta ${stats.power>before?'up':'down'}">${stats.power>before?'+':''}${fmt(stats.power-before)} vs progress</span>`;}
    const hs=Core.heroStars(rank),awakenable=raw.maxRank>26,rankKey=heroKey(id,'rank');
    const starText=hs.awakened?`Awakened · ${hs.redStars} of 5 red stars · ${hs.redPieces} of 5 pieces`:`${hs.stars} of 5 stars · ${hs.pieces} of 5 pieces`;
    const rankCost=rank<raw.maxRank?costText(costs(byKey.get(rankKey),rank,rank+1)):'';
    const levelCost=lv<175?costText(costs(byKey.get(heroKey(id)),lv,lv+1)):'';
    const lines=stats?Object.keys(POWER_LINES).map(k=>[k,stats.lines[k]||0]).filter(([k,v])=>k!=='outfit'||v>0):[],top=Math.max(1,...lines.map(([,v])=>v));
    const powerPanel=stats?`<div class="p-power"><div class="p-power-main"><small>Hero power</small><strong>${fmt(stats.power)}</strong>${delta?`<span class="p-delta ${delta>0?'up':'down'}">${delta>0?'+':''}${fmt(delta)}</span>`:''}${compare}</div><dl><div><dt>Hero ATK</dt><dd>${fmt(Math.round(stats.atk))}</dd></div><div><dt>Hero DEF</dt><dd>${fmt(Math.round(stats.def))}</dd></div><div><dt>Troop capacity</dt><dd>${fmt(Math.floor(stats.troops))}</dd></div></dl></div>`:'';
    drawer(`<div class="p-detail-head p-hero-head">${heroPic(id)}<div><h2>${esc(h.name)}</h2><p>${title(h.faction)} · ${title(h.rarity)}${h.season?` · Season ${h.season}`:''}</p>${lv?`<div class="p-head-stars">${shape('star',5)}<strong>${hs.awakened?`Awakened +${hs.redStars}`:`${hs.stars}`}</strong><span>Lv.${lv}</span></div>`:'<strong>Not activated</strong>'}</div></div>${powerPanel}${!lv?`<button class="btn primary" data-activate="${id}">Activate ${esc(h.name)}</button>`:`
      <h3>Level and stars</h3>
      <div class="p-detail-grid">
        <div class="p-card"><h4>Level</h4>${stepper(byKey.get(heroKey(id)))}<small>${levelCost?`Next level: ${esc(levelCost)} · needs HQ ${combatData.heroGates.heroLevelHq[lv]}`:'Max level'}</small><small>The game shows the hero level under the power number (Lv.160, say). The Lv. on each gear piece is its enhancement.</small></div>
        <div class="p-card p-star-card"><div class="p-gear-row"><h4>Stars</h4><span>${starText}</span></div>${pieceRow(rankKey,Math.min(25,rank-1),5,{offset:1})}${awakenable&&rank>=26?`<div class="p-awaken"><small>Awakening</small>${pieceRow(rankKey,Math.max(0,rank-27),5,{tone:'red',offset:27,name:'red star'})}${rank===26?`<button class="p-text-button" data-set="${rankKey}" data-value="27">Mark awakened</button>`:''}</div>`:''}${pieceStep(rankKey,'star')}<small>${rankCost?`Next piece: ${esc(rankCost)}`:'All stars complete'}. Each star has 5 pieces, like the game's Star Up screen. Tap a star to fill it.</small></div>
      </div>
      <h3>Skills</h3>
      <div class="p-detail-grid">${raw.skills.map((sk,i)=>{const locked=lv<sk.level||rank<sk.unlock,k=heroKey(id,'skill'+(i+1)),capNow=capFor(byKey.get(k));return `<div class="p-card ${locked?'locked':''}"><h4>${esc(sk.name)}</h4>${locked?`<small>🔒 Unlocks at hero level ${sk.level}${sk.unlock>1?` and ${Core.heroStars(sk.unlock).stars} stars`:''}</small>`:`${stepper(byKey.get(k))}${capNow>=byKey.get(k).max?`<small>Your stars allow skill level ${capNow}.</small>`:''}<small>Stars set how high a skill can go. Hero level only unlocks it.</small>`}</div>`;}).join('')}</div>
      <h3>Equipment</h3>
      <div class="p-gear-grid">${['weapon','helmet','armor','boots'].map((slot,i)=>gearCard(id,slot,i)).join('')}</div>
      <p class="p-note">Item power, max enhancement, promotion stats and promotion costs match the game's Promote screen (checked against a D5 Submachine Gun at enhancement 65, +1 mythic, 3 promotion stars).</p>
      ${raw.ex.star?.length||raw.ex.bt?.length?`<h3>Exclusive weapon</h3>${raw.ex.star?.length?exclusiveCard(id,raw):''}${raw.ex.bt?.length?`<div class="p-detail-grid">${field('Exclusive breakthrough','breakthrough')}</div>`:''}`:''}
      <h3>Hall of Honor and outfits</h3>
      <div class="p-detail-grid">${field('Hall of Honor','honor')}</div>
      <div class="p-outfits">${raw.outfits.filter(o=>!o.default).map(o=>`<label><input type="checkbox" data-outfit="${heroKey(id,'outfit-'+o.key)}" ${value(heroKey(id,'outfit-'+o.key))?'checked':''} ${mode==='plan'&&current(heroKey(id,'outfit-'+o.key))?'disabled':''}><span><strong>${esc(o.name)}</strong><small>Owned bonus: +${o.atk} ATK · +${o.def} DEF</small></span></label>`).join('')||'<p class="planner-muted">No extra outfit for this hero yet.</p>'}</div>
      <h3>Where the power comes from</h3>
      <p class="p-note">Same lines, in the same order, as the game's hero power panel (tap the i next to the power). If a line differs, check that part here.</p>
      <div class="p-power-lines">${lines.map(([k,v])=>`<div><span>${esc(POWER_LINES[k]||title(k))}</span><i style="width:${Math.max(2,Math.round(v/top*100))}%"></i><strong>${fmt(Math.round(v))}</strong></div>`).join('')}</div>
      ${gearLevelNote(a.owned[id].gear)}
      ${heroAccountNote(raw,stats)}
      <button data-deactivate="${id}">${mode==='plan'?'Reset planned level':'Deactivate hero'}</button>`}`,'h:'+id);
  }
  function pickHero(slot) {
    drawer(`<h2>Choose hero · slot ${slot+1}</h2><p>Assigned heroes will move from their previous slot.</p><div class="p-roster" data-pick-slot="${slot}">${heroData.heroes.filter(h=>heroLevel(h.id)).map((h,i)=>heroTile(h,true,0,i<12)).join('')||'<p>No activated heroes yet. Open Heroes and activate your roster first.</p>'}</div>`,'pick:'+slot);
  }
  function gateProblems(){
    const out=[];for(const t of data.research){const planned=entries.some(e=>e.group===t.id&&target(e.key)>current(e.key));if(!planned)continue;for(const g of gateCheck(t,target))if(g.met===false&&g.type==='tree')out.push(`${t.name} needs ${g.label}. This plan reaches ${g.have}%.`);}
    return out.length?`<div class="planner-notice">Research unlock gates not met by this plan:<ul>${out.slice(0,8).map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:'';
  }
  function summary() {
    const c = total(), missing = missingRequirements(), squadChanged=!!plan().squads && JSON.stringify(plan().squads)!==JSON.stringify(store.squads);
    return `<button class="link-button" data-action="upgrades">↑ Back to upgrades</button><h2>Your plan</h2>${timerSettings()}<p>${c.count} planned upgrades${squadChanged?' · squad changes':''} · your bonuses applied</p>${c.missing.size?`<p class="planner-notice">Incomplete budget: ${[...c.missing].map(k=>resources[k]||k).join(', ')} costs are unavailable.</p>`:''}${Object.entries(resources).filter(([k]) => c.amounts[k] || c.missing.has(k)).map(([k,label]) => {
      const unknown = c.missing.has(k), have = store.inventory[k], amount = c.amounts[k] || 0;
      return `<div class="planner-total"><span>${label}</span><strong>${unknown ? 'Incomplete' : fmt(amount)}</strong></div><p class="planner-muted">${unknown ? 'A cost is unavailable; inventory shortfall cannot be calculated.' : have === undefined ? 'Inventory unknown' : `Need ${fmt(Math.max(0,amount-have))} more · have ${fmt(have)}`}</p>`;
    }).join('') || '<p class="planner-muted">Set target levels to see the resources you need.</p>'}${['research','construction'].filter(k=>c.timeBy[k]).map(k=>{const q=setting(k+'Queues');return `<div class="planner-total"><span>${title(k)} work</span><strong>${duration(c.timeBy[k])}</strong></div><p class="planner-muted">About ${duration(Core.queueFinish(c.jobs[k],q))} on the calendar with ${q} queue${q>1?'s':''}, if queues never sit empty. Change queues and speed in the settings above.</p>`;}).join('')||(c.count?'<p class="planner-muted">No timers in this plan.</p>':'')}<div class="planner-total"><span>Reference power gain</span><strong>+${fmt(c.power)}</strong></div><p class="planner-muted">Buildings and vehicle only. Not total player or squad power.</p>${gateProblems()}${missing.length ? `<div class="planner-notice">${missing.length} prerequisite targets need attention.<ul>${missing.slice(0,6).map(r => `<li>${esc(byKey.get(r.key)?.name || r.key)}: level ${r.level}</li>`).join('')}</ul><button class="btn" data-action="requirements">Include prerequisites</button><p>Adds parent research levels plus the Laboratory and HQ levels each tree needs. Tree percentage gates are listed above.</p></div>` : ''}<details data-keep="inventory"><summary>Resource inventory</summary><p class="planner-muted">Blank means unknown; 0 means none. Shared by all your plans.</p><div class="planner-inventory">${Object.entries(resources).filter(([k])=>['badges','electricity','zent','wood','food','steel','blueprints','wrenches','heroXP','alloy'].includes(k)||k in store.inventory||c.amounts[k]).map(([k,label]) => `<label class="planner-field">${label}<input type="number" inputmode="numeric" min="0" max="1000000000000000" step="1" placeholder="Unknown" value="${store.inventory[k] ?? ''}" data-inventory="${k}"></label>`).join('')}</div></details><p><button class="btn primary" data-action="apply" ${c.count || squadChanged ? '' : 'disabled'}>Apply plan to Progress</button></p><p class="planner-muted">Apply after completing upgrades in-game. Inventory is kept unchanged.</p>`;
  }
  function render() {
    if(!root?.isConnected)return;
    syncMe();
    let view=root.querySelector(':scope>[data-view]');const place=view?notePlace(view):null;
    if(!view){root.innerHTML='<div data-view></div>';view=root.firstChild;}
    const tabList=[['research','Research'],['buildings','Buildings'],['heroes','Heroes'],['squads','Squads'],['vehicle','Vehicle'],['seasons','Seasons'],['account','Bonuses'],['plans','Plan totals']];
    view.innerHTML=`<header class="p-head"><div class="p-brand"><button class="link-button p-backlink" data-go="resources">← Alliance resources</button><h1>Last Z Planner <span>POW 713</span></h1></div><div class="p-head-controls"><div class="p-mode" role="group" aria-label="Editing mode"><button data-mode="progress" aria-pressed="${mode==='progress'}">Progress</button><button data-mode="plan" aria-pressed="${mode==='plan'}">Plan</button></div><label class="p-plan-select"><span>Plan</span><select data-action="select" aria-label="Saved plan">${store.plans.map(p=>`<option value="${esc(p.id)}" ${p.id===plan().id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label><button class="p-icon-button" data-action="undo" ${undo?'':'disabled'} aria-label="Undo or redo the last change" title="Undo / redo">↶</button></div></header><div class="p-tabs" role="navigation" aria-label="Planner sections">${tabList.map(([k,label])=>`<button data-section="${k}" aria-pressed="${section===k||(k==='vehicle'&&section==='mods')}">${label}</button>`).join('')}</div><div class="p-upgrade-row"><button class="btn primary" data-advice="start" title="Compare upgrades in your selected plan">Next upgrade</button><p class="p-modeline ${mode}">${mode==='progress'?'<strong>Progress</strong> Record what you have finished in the game.':'<strong>Plan</strong> Set the levels you want next. Totals show in Plan totals.'}</p></div><div role="status" aria-live="polite">${message?`<p class="planner-notice">${esc(message)}</p>`:''}${storageProblem?`<p class="planner-notice">${esc(storageProblem)}</p>`:''}${syncNote?`<p class="planner-notice">${esc(syncNote)}</p>`:''}${lossHint()}${loadNote?`<p class="planner-notice">${esc(loadNote)} ${oldSave?'<button class="link-button" data-action="oldsave">Download the old save</button>':''} <button class="link-button" data-action="dismiss-note">OK</button></p>`:''}</div>${appStrip()}${profilePanel()}${powerCheckPanel()}${!['squads','plans','vehicle'].includes(section)?`<div class="p-tools p-search">${`<input aria-label="Search planner" type="search" data-search value="${esc(query)}" placeholder="Search ${section==='mods'?'modifications':section==='account'?'bonuses':section}">${['buildings','mods'].includes(section)?`<label><input type="checkbox" data-hide-max ${hideMax?'checked':''}> Hide maxed</label>`:''}`}</div>`:''}${ribbon()}<section class="planner-main" aria-label="${title(section)}"><div data-rows>${rows()}</div></section><details class="p-footer" data-keep="footer"><summary>Saved plans, backups & data sources</summary><p>Progress is shared across plans. Plan changes stay separate until applied. Saved on this device; export a backup to transfer between desktop and phone.</p><div class="p-tools"><button data-action="new">New plan</button><button data-action="rename">Rename plan</button><button class="planner-danger" data-action="delete" ${store.plans.length<2?'disabled':''}>Delete plan</button><button data-action="export">Export backup</button><button data-action="import">Import backup</button><input type="file" data-import accept="application/json,.json" aria-label="Import planner backup" hidden></div>${restoreList()}<p>Independent POW implementation with its own code and design. Research, building and vehicle tables come from <a href="https://lastztools.xd3v3lop3rx.dev/" target="_blank" rel="noopener">Last Z Tools</a> (Wild Hoggs / in-game sources). Hero, combat, season and vehicle-rank numbers and the game artwork were read from the public <a href="https://lastz.stresswar.com/" target="_blank" rel="noopener">StressWar</a> planner. Snapshot ${esc(data.captured_date)}. Sources are listed in data/planner/SOURCES.md.</p><p>Coverage: 21 research trees with unlock gates, buildings, 36 heroes with ranks, skills, outfits and equipment, squad power, vehicle levels with modifier rank, Mia and Super Upgrade, modifications, Tactical Plugins, Moonlit cards, season buildings and mastery, account bonuses and decorations. Squad numbers are power comparisons, not battle predictions. Shop and outfit prices vary, so they are left out of budgets.</p></details>`;
    if(place)restorePlace(view,place,true);
    const tabs=root.querySelector('.p-tabs'),active=tabs.querySelector('[aria-pressed="true"]');if(active)tabs.scrollLeft=active.offsetLeft-tabs.offsetLeft-(tabs.clientWidth-active.offsetWidth)/2;
    const chain=root.querySelector('[data-mod-chain]'),node=chain?.querySelector('.selected');if(node)chain.scrollLeft=node.offsetLeft-chain.offsetLeft-(chain.clientWidth-node.offsetWidth)/2;
  }
  /* Start from your game profile. The alliance's daily read has every member's HQ level and nothing else
     the planner tracks, so picking yourself fills HQ; the Laboratory level, which opens research trees, is
     asked for next. A linked player is offered the newer HQ when a later read shows one. */
  const PICK_KEY = 'pow713.profilestart.hidden';
  function loadPeople(){
    const dir=window.AllianceDirectory; if(!dir||!dir.alliances||!dir.raw)return Promise.resolve([]);
    return dir.alliances().then(list=>Promise.all(list.map(a=>dir.raw(a.key).then(r=>{const d=r.roster&&r.roster.data;
      return d&&Array.isArray(d.members)?d.members.filter(m=>m&&typeof m.uid==='string'&&typeof m.name==='string').map(m=>({uid:m.uid,name:m.name,hq:Number.isInteger(m.hq)?m.hq:null,key:a.key,label:a.label,at:d.collectedAt,profile:m.profile&&m.profile.powerBreakdown?{collectedAt:m.profile.collectedAt,powerBreakdown:m.profile.powerBreakdown}:null})):[];}).catch(()=>[])))).then(l=>l.flat()).catch(()=>[]);
  }
  const readDay = at => at ? new Date(at).toLocaleDateString('en',{month:'short',day:'numeric'}) : 'latest';
  function pickResults(){
    const q=pickQuery.trim().toLowerCase(); if(q.length<2)return '<p class="planner-muted">Type at least 2 letters of your name.</p>';
    const hits=people.filter(p=>p.name.toLowerCase().includes(q)).slice(0,6);
    return hits.length?`<div class="p-profile-hits">${hits.map(p=>`<button data-profile-pick="${esc(p.key)}|${esc(p.uid)}"><strong dir="auto">${esc(p.name)}</strong><small>${esc(p.label)} · HQ ${p.hq??'unknown'}</small></button>`).join('')}</div>`:'<p class="planner-muted">No member with that name in the latest read. Names change in game, so try part of it.</p>';
  }
  function profilePanel(){
    if(mode!=='progress'||!people||!people.length)return '';
    const hq=current('b:headquarters'), me=store.player&&people.find(p=>p.uid===store.player.uid);
    if(store.player){
      if(me&&me.hq&&me.hq>hq)return `<div class="p-profile" role="note"><p><strong dir="auto">${esc(me.name)}</strong> is HQ ${me.hq} in the ${esc(readDay(me.at))} read. This planner has HQ ${hq}.</p><div class="p-appstrip-actions"><button class="btn primary" data-action="profile-hq">Update to HQ ${me.hq}</button></div></div>`;
      if(hq&&!current('b:laboratory')){const lab=byKey.get('b:laboratory');return `<div class="p-profile" role="note"><p><strong>One more number opens your research.</strong> Research trees unlock by Laboratory level, which the daily read can't see. Enter yours from the game.</p><label class="planner-field">Laboratory level<input type="number" inputmode="numeric" min="1" max="${lab?lab.max:40}" step="1" data-level="b:laboratory" value=""></label></div>`;}
      return '';
    }
    let hidden=false; try{hidden=!!localStorage.getItem(PICK_KEY);}catch(_){}
    if(hq||hidden)return '';
    return `<div class="p-profile" role="note"><p><strong>Start from your game profile.</strong> Pick your name and your HQ level is filled in from the alliance's daily read. Then add your Laboratory level to open your research trees.</p><input type="search" data-profile-search aria-label="Your name in game" placeholder="Your name in game" autocomplete="off" value="${esc(pickQuery)}"><div data-profile-results>${pickResults()}</div><button class="link-button" data-action="profile-skip">I'll fill it in myself</button></div>`;
  }
  /* Your planner next to your own game profile, part by part, from the alliance's profile reads. Always
     your recorded progress, never plan targets, because the game only knows what you have finished. */
  function plannerPower(read=current){
    const base=Core.sectionPower(data,combatData,read),a=combatState(read),acc=engine.account(a);
    const hero=Object.values(a.owned).reduce((t,o)=>t+(engine.hero(o,a,acc)?.power||0),0),vp=vehicleParts(read);
    return {...base,hero,vehicle:vp.total,vehicleExact:vp.exact};
  }
  function powerFacts(read=current){
    const buildings=entries.filter(e=>e.kind==='buildings');
    return {season:read('cfg:season'),seasonBuildings:entries.filter(e=>e.key.startsWith('a:season:')&&read(e.key)>0).length,
      zeroBuildings:buildings.filter(e=>!read(e.key)).map(e=>e.name),
      emptyTrees:data.research.filter(t=>t.nodes.every(n=>!read(`r:${t.id}:${n.id}`))).length,
      heroes:combatData.heroes.filter(h=>read(heroKey(h.key))>0).length,
      pluginSlots:[0,1,2,3].map(q=>[0,1,2,3].filter(slot=>read(`cfg:chip:${q}:${slot}`)>0).length),
      modulesAtZero:PARTS.filter((_,i)=>!read('part:'+i)).length};
  }
  function powerCheckPanel(){
    if(mode!=='progress'||!people||!store.player)return '';
    const me=people.find(p=>p.uid===store.player.uid);if(!me||!me.profile)return '';
    const mine=plannerPower(),check=Core.powerCheck(mine,me.profile,powerFacts());if(!check)return '';
    const day=readDay(check.at),sign=n=>(n>0?'+':'')+fmt(n);
    const head=check.short?`${check.short} of 4 parts below your game power`:'Planner matches your game power';
    const row=r=>{const tag={match:'Matches',short:`${fmt(-r.gap)} short`,empty:'Nothing entered',above:`${sign(r.gap)} above`}[r.status];
      return `<button class="p-check-row ${r.status}" data-section="${r.section}"><span class="p-check-name">${esc(r.label)}</span><span class="p-check-nums"><small>Planner</small>${r.part==='vehicle'&&!mine.vehicleExact?'~':''}${fmt(r.planner)}</span><span class="p-check-nums"><small>Game</small>${fmt(r.game)}</span><strong class="p-check-tag">${tag}</strong>${r.hints.length?`<span class="p-check-hint">${r.hints.map(esc).join(' ')}</span>`:r.status==='above'?`<span class="p-check-hint">Higher than the ${esc(day)} read. That is expected if you upgraded since then. If not, an entry here is set too high.</span>`:r.status==='short'?'<span class="p-check-hint">Something in this section is lower here than in the game. Open it and compare.</span>':''}</button>`;};
    return `<details class="p-check" data-keep="powercheck"><summary><strong>Check against the game</strong><span>${esc(head)}</span></summary>
      <p class="p-note">Your game numbers are from the ${esc(day)} profile read${check.days!==null?` (${check.days===0?'today':check.days===1?'1 day ago':check.days+' days ago'})`:''}. Building, research, hero and vehicle power never drop, so a planner number below the game means something is missing here, however old the read is.${check.old?' This read is over a week old, so recent upgrades will show as above.':''}</p>
      <div class="p-check-rows">${check.rows.map(row).join('')}</div>
      ${check.army!==null?`<p class="p-note">Army ${fmt(check.army)} in the game. The planner does not track troops, so there is nothing to compare.</p>`:''}</details>`;
  }
  function pickProfile(key, uid){
    const p=people&&people.find(x=>x.key===key&&x.uid===uid), e=byKey.get('b:headquarters'); if(!p||!e)return;
    checkpoint(); if(window.POWMe)window.POWMe.set({uid:p.uid,name:p.name,alliance:p.key}); else store.player={uid:p.uid,name:p.name,alliance:p.key};
    if(p.hq)store.current['b:headquarters']=Math.max(current('b:headquarters'),Math.min(e.max,p.hq));
    save(); section='buildings'; tree=null;
    message=p.hq?`HQ ${p.hq} filled in for ${p.name} from the ${readDay(p.at)} read. Enter your Laboratory level next.`:`Linked to ${p.name}. The latest read has no HQ level, so enter it under Buildings.`;
    render(); root.scrollIntoView({block:'start'});
  }

  // Members who use the site in a browser lose progress when the browser clears it (iPhone Safari after a
  // week unused, in-app browsers from chat links, private mode). The installed app keeps it.
  const STRIP_KEY = 'pow713.appstrip.hidden';
  const MOVE_KEY = 'pow713.appmove.hidden';
  function moveOverNote() {
    // The installed iPhone app keeps its own saves, separate from Safari, so a first launch starts empty.
    let hidden = false; try { hidden = !!localStorage.getItem(MOVE_KEY); } catch (_) {}
    if (!freshStart || hidden || storageProblem) return '';
    return `<div class="p-appstrip" role="note"><p><strong>Welcome to the POW app.</strong> Used the planner in a browser before? Open it there, tap Export backup, then import that file here. Everything you add in the app saves on this device.</p><div class="p-appstrip-actions"><button class="btn primary" data-action="import">Import backup</button><button class="link-button" data-action="hide-movenote">Start fresh</button></div></div>`;
  }
  function appStrip() {
    const A = window.POWApp; if (!A) return '';
    if (A.installed()) return moveOverNote();
    let hidden = 0; try { hidden = Number(localStorage.getItem(STRIP_KEY)) || 0; } catch (_) {}
    const inApp = A.inApp(); if (!inApp && Date.now() - hidden < 7 * 864e5) return '';
    return `<div class="p-appstrip${inApp?' warn':''}" role="note"><p>${inApp?'<strong>This in-app browser may not keep your progress.</strong> Open the site in Chrome or Safari, or get the POW app.':'<strong>Your progress is saved in this browser only.</strong> Browsers can clear it. Get the POW app or export a backup to keep it safe.'}</p><div class="p-appstrip-actions"><button class="btn primary" data-appinstall>Get the app</button><button class="btn" data-action="export">Export backup</button>${inApp?'':'<button class="link-button" data-action="hide-appstrip" aria-label="Hide this for a week">Not now</button>'}</div></div>`;
  }
  // A number typed into a box only saves on "change" (Enter or tapping away). Closing or switching away
  // from the app first would drop it, so send that change ourselves before the page is hidden.
  let flushBound = false;
  function flushTyping() {
    const a = document.activeElement;
    if (!root || !a || !root.contains(a) || !a.matches('input[data-level],input[data-inventory],input[data-setting]')) return;
    if (a.value !== a.defaultValue) a.dispatchEvent(new Event('change', {bubbles: true}));
  }
  function exportBackup() {
    const name = `pow-planner-${new Date().toISOString().slice(0,10)}.json`, text = JSON.stringify(store,null,2);
    const download = () => {
      const url = URL.createObjectURL(new Blob([text], {type:'application/json'}));
      const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    // iPhone/iPad home-screen apps handle file downloads poorly; the share sheet offers Save to Files instead.
    const A = window.POWApp, file = typeof File === 'function' ? new File([text], name, {type:'application/json'}) : null;
    if (A && A.ios && A.ios() && A.installed() && file && navigator.canShare?.({files:[file]})) {
      navigator.share({files:[file], title:'POW Planner backup'}).catch(e => { if (e?.name !== 'AbortError') download(); });
      return;
    }
    download();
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
    const button=event.target.closest('[data-advice]');
    if(button){
      const action=button.dataset.advice;
      if(action==='start'){mode='plan';render();return advisor();}
      if(action==='squads'){closeDrawer();section='squads';render();return;}
      if(action==='inventory'){
        const keys=new Set(['wood','food','steel','electricity','zent','badges','power-core','forging-stone','heroXP','alloy','blueprints','wrenches',...choices.flatMap(r=>r.price.map(([k])=>k)),...Object.keys(total().amounts)]);
        drawer(`<h2>Resource inventory</h2><p>Enter what you own before planned spending. Blank means unknown. Quantities are shared across plans.</p>
          <div class="planner-inventory">${[...keys].filter(k=>resources[k]).map(k=>`<label class="planner-field">${esc(resources[k])}<input type="number" inputmode="numeric" step="1" min="0" max="1000000000000000" placeholder="Unknown" data-balance="${esc(k)}" value="${store.inventory[k]??''}"></label>`).join('')}</div>
          <div class="p-tools"><button class="btn primary" data-advice="save">Save and rank</button><button data-advice="back">Cancel</button></div>`,'balances');return;
      }
      if(action==='back')return advisor('',false);
      if(action==='save'){
        const inventory={...store.inventory};
        for(const input of button.closest('dialog').querySelectorAll('[data-balance]')){
          if(!input.reportValidity())return;
          if(input.value==='')delete inventory[input.dataset.balance];
          else inventory[input.dataset.balance]=Number(input.value);
        }
        checkpoint();store.inventory=inventory;save();render();return advisor('Inventory updated.',false);
      }
      if(action==='add'){
        const r=choices.find(r=>r.e.key===button.dataset.key);
        if(!r||mode!=='plan'||value(r.e.key)!==r.from)return advisor();
        changeLevel(r.e.key,r.to);
        advisor('Added '+r.e.name+' to '+plan().name+'. Showing the next step.');
        root.querySelector('dialog[open]').scrollTop=0;return;
      }
    }

    const ref=event.target.closest('[data-ref-open],[data-ref-pick],[data-ref-choice]');
    if(ref){
      const {refOpen,refPick,refChoice,grade}=ref.dataset;
      if(refOpen)return refugeeEditor(refOpen);
      if(refPick)return refugeeEditor(byKey.get(refPick).refBuilding,refPick);
      const original=current(refChoice);
      if(placement(value(refChoice)).grade===grade)return refugeeEditor(byKey.get(refChoice).refBuilding);
      const restore=mode==='plan'&&placement(original).grade===grade;
      return setRefugee(refChoice,restore?original:gradeStart[grade]||0);
    }
    const special=event.target.closest('[data-mode],[data-tree],[data-detail],[data-p-step],[data-p-max],[data-set],[data-zoom],[data-hero],[data-close],[data-activate],[data-deactivate],[data-battle],[data-squad],[data-slot],[data-pick],[data-remove],[data-vtab],[data-vmod],[data-vpart],[data-formation]');
    if(special && root.contains(special)) {
      const d=special.dataset;
      if(d.close!==undefined){closeDrawer();return;}
      if(d.mode){mode=d.mode;message='';render();return;}
      if(d.tree){tree=d.tree;query='';zoom=1;render();fitTree();root.scrollIntoView({block:'start'});return;}
      if(d.detail){detail(d.detail);return;}
      if(d.hero){heroSeen=null;heroDetail(d.hero);return;}
      if(d.activate){changeLevel(heroKey(d.activate),1);heroDetail(d.activate);return;}
      if(d.deactivate){changeLevel(heroKey(d.deactivate),0);heroDetail(d.deactivate);return;}
      if(d.pStep||d.set||d.pMax) {
        const key=d.pStep||d.set||d.pMax,wasDrawer=!!special.closest('.p-drawer');
        const next=d.pMax?Math.max(value(key),maxFor(byKey.get(key)).to):d.pStep?value(key)+Number(d.delta):Number(d.value);
        if(byKey.get(key)?.refBuilding)return setRefugee(key,next);
        changeLevel(key,next);
        if(wasDrawer){if(key.startsWith('h:'))heroDetail(key.split(':')[1]);else detail(key);}return;
      }
      if(d.vtab){vtab=d.vtab;render();return;}
      if(d.vmod){selectedMod=Number(d.vmod);render();return;}
      if(d.vpart!==undefined){selectedPart=Number(d.vpart);render();return;}
      if(d.formation!==undefined){formation=Number(d.formation);render();return;}
      if(d.zoom){zoom=Math.max(.3,Math.min(1.75,zoom+Number(d.zoom)));render();return;}
      if(d.battle){battleMode=d.battle;render();return;}
      if(d.squad!==undefined){selectedSquad=Number(d.squad);render();return;}
      if(d.slot!==undefined){pickHero(Number(d.slot));return;}
      if(d.pick){const slot=Number(special.closest('[data-pick-slot]').dataset.pickSlot);checkpoint();const qs=editableSquads();for(const q of qs)q.slots=q.slots.map(id=>id===d.pick?null:id);qs[selectedSquad].slots[slot]=d.pick;save();render();return;}
      if(d.remove!==undefined){checkpoint();editableSquads()[selectedSquad].slots[Number(d.remove)]=null;save();render();return;}
    }
    const pick = event.target.closest('[data-profile-pick]');
    if (pick && root.contains(pick)) { const [k, u] = pick.dataset.profilePick.split('|'); pickProfile(k, u); return; }
    const b = event.target.closest('[data-section],[data-action]'); if (!b || !root.contains(b)) return;
    if (b.dataset.section) { closeDrawer(); if(b.dataset.section==='research'&&section==='research')tree=null; section = b.dataset.section; if(section==='mods'){section='vehicle';vtab='modify';} query = ''; message=''; render();root.scrollIntoView({block:'start'}); return; }
    const action = b.dataset.action;
    if(action==='timers-save'){const inputs=[...root.querySelectorAll('[data-timer]')];for(const input of inputs)if(!input.reportValidity())return;checkpoint();for(const input of inputs)store.settings[input.dataset.timer]=Number(input.value);save();message='Timer and resource bonuses applied.';render();return;}
    if (action === 'totals') { section='plans';render(); return; }
    if (action === 'upgrades') { section='research';render();return; }
    if(action==='trees'){tree=null;query='';render();return;}
    if(action==='table'){tableView=!tableView;render();return;}
    if(action==='fit'){zoom=Math.max(.3,Math.min(1.5,root.querySelector('.p-stage').clientWidth/Number(root.querySelector('.p-graph').dataset.width)));render();return;}
    if(action==='tree-clear'||action==='tree-complete'){
      checkpoint();for(const e of entries.filter(e=>e.group===tree))(mode==='progress'?store.current:plan().targets)[e.key]=action==='tree-complete'?e.max:mode==='plan'?current(e.key):0;save();render();return;
    }
    if(action==='mods-upto'){const nodes=data.vehicle_modifications.nodes,stop=nodes.findIndex(n=>n.node===Number(b.dataset.node));checkpoint();const side=mode==='progress'?store.current:plan().targets;for(const n of nodes.slice(0,stop))side['m:'+n.node]=n.maxLevel;if(value('v:level')<nodes[stop].needCarLevel)message=`Earlier modifications marked done. ${nodes[stop].name} needs vehicle Lv.${nodes[stop].needCarLevel}.`;save();render();return;}
    if(action==='alliance-pow'){const pow=powTech().levels;checkpoint();const side=mode==='progress'?store.current:plan().targets;let n=0;for(const [id,lv] of Object.entries(pow)){const key='a:alliance:'+id;if(!byKey.has(key))continue;side[key]=mode==='plan'?Math.max(current(key),target(key),lv):lv;n++;}message=`Alliance Tech set to POW's levels from ${allianceDay()} (${n} techs).`;save();render();return;}
    if(action==='squad-clear'){checkpoint();editableSquads()[selectedSquad].slots.fill(null);save();render();return;}
    if (action === 'export') return exportBackup();
    if (action === 'restore-keep') { try { localStorage.setItem(RESTORE + '.seen', b.dataset.at); } catch (_) {} render(); return; }
    if (action === 'restore') { const at=Number(b.dataset.at); if (!await ask('Load this restore point? What you have now becomes a restore point too, and Undo puts it back.')) return; restoreFrom(at); return; }
    if (action === 'oldsave') return downloadOldSave();
    if (action === 'dismiss-note') { loadNote = ''; render(); return; }
    if (action === 'hide-movenote') { try { localStorage.setItem(MOVE_KEY, String(Date.now())); } catch (_) {} freshStart = false; render(); return; }
    if (action === 'profile-skip') { try { localStorage.setItem(PICK_KEY, String(Date.now())); } catch (_) {} render(); return; }
    if (action === 'profile-hq') { const me = people && store.player && people.find(p => p.uid === store.player.uid), e = byKey.get('b:headquarters'); if (me && me.hq && e) { checkpoint(); store.current['b:headquarters'] = Math.min(e.max, me.hq); save(); message = `HQ ${me.hq} saved from the ${readDay(me.at)} read.`; render(); } return; }
    if (action === 'hide-appstrip') { try { localStorage.setItem(STRIP_KEY, String(Date.now())); } catch (_) {} render(); return; }
    if (action === 'import') { root.querySelector('[data-import]').click(); return; }
    if (action === 'shot-open') { shot={kind:['plugins','heroes','research','squads','vehicle','refugees'].includes(b.dataset.kind)?b.dataset.kind:'buildings',formation:formation||0,result:null,busy:false,error:''}; drawer(shotView(),'shot-import'); return; }
    if (action === 'shot-again') { if(shot){shot.result=null;shot.error='';drawer(shotView(),'shot-import');} return; }
    if (action === 'shot-hero-pick') { const n=Number(b.dataset.shot),id=root.querySelector(`[data-shot-hero="${n}"]`)?.value;if(shot&&id){pickShotHero(n,id);drawer(shotView(),'shot-import');} return; }
    if (action === 'shot-apply') return applyShots();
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
      checkpoint(); const next=Object.fromEntries(entries.map(e=>[e.key,target(e.key)]));store.current=next; if(plan().squads)store.squads=clone(plan().squads); message='Progress and planned squads updated. Inventory unchanged.';
    } else return;
    save(); render();
  }
  async function onChange(event) {
    const input=event.target;
    if(input.matches('[data-shot-files]')){const files=[...input.files];if(files.length&&shot&&!shot.busy)runShotImport(files);return;}
    if(input.matches('[data-shot-formation]')){if(shot)shot.formation=Number(input.value);return;}
    if(input.dataset.rank){
      const field=input.dataset.rank;
      if(field==='squad'){selectedSquad=Number(input.value);render();}
      if(field==='goal')advisorSort=input.value;
      if(field==='resource')advisorResource=input.value;
      if(field==='only')affordableOnly=input.checked;
      return advisor('',field==='squad');
    }
    if(input.dataset.timer)return;
    if(input.dataset.setting){const key=input.dataset.setting,[min,max]=SETTINGS[key]||[],v=Number(input.value);if(!(key in SETTINGS)||input.value===''||!Number.isInteger(v)||v<min||v>max){input.setCustomValidity(`Enter a whole number from ${min} to ${max}.`);input.reportValidity();return;}input.setCustomValidity('');checkpoint();store.settings[key]=v;save();render();return;}
    if(input.dataset.outfit){const id=input.dataset.outfit.split(':')[1];changeLevel(input.dataset.outfit,input.checked?1:0);heroDetail(id);return;}
    if (input.dataset.level) {
      const e=byKey.get(input.dataset.level), value=Number(input.value), side=input.dataset.side;
      const min=side==='target'&&!e.key.startsWith('cfg:')&&!(e.kind==='plugins'&&target(`cfg:chip:${e.squad}:${e.slot}`)!==current(`cfg:chip:${e.squad}:${e.slot}`))?current(e.key):0;
      if (input.value==='' || !Number.isInteger(value) || value<min || value>capFor(e)) { input.setCustomValidity(`Enter a whole level between ${min} and ${capFor(e)}.`);input.reportValidity();return; }
      const wasDrawer=!!input.closest('.p-drawer'),fromStart=!!input.closest('.p-profile');input.setCustomValidity('');if(fromStart){section='research';tree=null;}changeLevel(e.key,value);if(fromStart){message=`Laboratory ${value} saved. Research trees that need Laboratory ${value} or lower are open now; some also need other trees finished first.`;render();}if(wasDrawer){if(e.key.startsWith('h:'))heroDetail(e.key.split(':')[1]);else detail(e.key);}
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
        let parsed;try{parsed=JSON.parse(await file.text());}catch(_){throw Error('This file is not a POW Planner backup.');}const report={skipped:0},restored=validate(parsed,report);
        if(!await ask('Replace progress, plans and inventory on this device with this backup? Export first if you want to keep the existing data.'))return;
        checkpoint();store=restored;
        // A backup moved from another device carries who it belongs to; it links this device only when nobody is linked yet.
        if(restored.player&&window.POWMe&&!window.POWMe.get())window.POWMe.set(restored.player);
        save();message=report.skipped?`Backup imported. ${report.skipped} ${report.skipped===1?'entry was':'entries were'} out of range for this version and ${report.skipped===1?'was':'were'} fixed or left out.`:'Backup imported.';render();
      }catch(e){message=`Import stopped: ${e.message}`;render();}
    }
  }
  /* Fetch the 39 small hero portraits (about 170 KB) once the planner is idle, so the Heroes tab and the
     hero editor show them at once instead of popping them in. */
  let warmed=false;
  function warmHeroArt(){
    if(warmed)return;warmed=true;
    const go=()=>{for(const h of heroData.heroes){const src=imagePath(`heroes/${h.id}/icon.avif`);if(src){const img=new Image();img.decoding='async';img.src=src;}}};
    if('requestIdleCallback' in window)requestIdleCallback(go,{timeout:3000});else setTimeout(go,1200);
  }
  // POW's alliance tech levels, only when the collector has listed a tech file in data/alliances.json.
  // The game shows alliance tech only to the alliance's own members, so there is often no file.
  function allianceTech(){
    const dir=window.AllianceDirectory;
    if(!dir||!dir.alliances)return Promise.resolve(null);
    return dir.alliances().then(list=>{const main=list&&list[0];return main&&main.tech?fetch(main.tech,{cache:'no-cache'}).then(r=>r.ok?r.json():null):null;}).catch(()=>null);
  }
  window.POWPlanner = {
    async mount(el) {
      root=el; const ticket=++mountId; document.title='POW Planner | POW 713';
      root.classList.add('pow-planner');root.innerHTML='<p role="status">Loading your planner…</p>';
      try {
        if(!data){if(!loading)loading=Promise.all(['reference','heroes','art','combat','extras'].map(name=>fetch(`data/planner/${name}.json?v=20261215-ref1`).then(r=>{if(!r.ok)throw Error('Data unavailable');return r.json();})).concat(allianceTech())).finally(()=>{loading=null;});[data,heroData,art,combatData,extras,allianceTechFile]=await loading;engine=POWCombat.create(combatData);for(const [id,it] of Object.entries(combatData.items))resources[itemKey(id)]=it.name;for(const rows of Object.values(combatData.buildingSteps))for(const row of rows)for(const [id] of row.cost)resources[itemKey(id)]||=title(itemKey(id));catalogue();}
        if(ticket!==mountId || !el.isConnected)return;
        if(store&&outOfDate()){store=null;undo=null;}load();render();el.addEventListener('click',onClick);el.addEventListener('change',onChange);
        el.addEventListener('toggle',e=>{const d=e.target;if(d.matches?.('details[data-keep]'))openState.set(d.dataset.keep,d.open);},true);
        warmHeroArt();if(!flushBound){flushBound=true;document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushTyping();else syncFromOthers('Loaded the newer progress saved in another window or the app.');});window.addEventListener('pagehide',flushTyping);window.addEventListener('pageshow',()=>syncFromOthers('Loaded the newer progress saved in another window or the app.'));window.addEventListener('focus',()=>syncFromOthers('Loaded the newer progress saved in another window or the app.'));window.addEventListener('storage',e=>{if(e.key===KEY||e.key===null)syncFromOthers('Updated with the progress just saved in another window or the app.');});}
        el.addEventListener('input',e=>{if(e.target.hasAttribute('data-search')){query=e.target.value;el.querySelector('[data-rows]').innerHTML=rows();}if(e.target.hasAttribute('data-profile-search')){pickQuery=e.target.value;const box=el.querySelector('[data-profile-results]');if(box)box.innerHTML=pickResults();}});
        loadPeople().then(list=>{people=list;if(ticket===mountId&&el.isConnected&&(profilePanel()||powerCheckPanel()))render();});
      }catch(_){if(ticket===mountId && el.isConnected)el.innerHTML='<p>The planner data could not load. Check your connection and reopen Planner.</p><button class="btn" data-go="resources">Back to Resources</button>';}
    }
  };
})();
