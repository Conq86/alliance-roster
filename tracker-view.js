(function(root){
  'use strict';
  const known=v=>Number.isFinite(v)&&v>=0;
  const BOARDS=[['power','Power','power'],['kills','Kills','armyKill'],['hq','HQ level','level'],
    ['hero-power','Total hero power','power'],['strongest-hero','Strongest hero','power']];
  function profileFields(p){
    if(!p)return [];
    const e=p.extra||{}, hidden=p.vipHidden??(e.notShowVip===1?true:e.notShowVip===0?false:null);
    const level=p.playerLevel??e.level, nation=p.nation??e.countryflag;
    const raw=p.apocaAidEndTimeRaw??e.monthCardEndTime;
    const expires=p.apocaAidExpiresAt||(Number.isFinite(raw)&&raw>0?new Date(raw<1e12?raw*1000:raw).toISOString():null);
    return [['Nation / selected flag',nation||'Unknown'],['Player level',known(level)?String(level):'Unknown'],
      ['VIP level',hidden===true?'Hidden in game':known(p.vip)?String(p.vip):'Unknown'],
      ['VIP hidden',hidden===null?'Unknown':hidden?'Yes':'No'],
      ['ApocaAid expiry',expires||((raw===0||raw===-1)?'Not active at profile read':'Unknown')],
      ['Last seen','Unknown']];
  }
  function playerBoards(doc,uid,server){
    return BOARDS.map(([key,label,value])=>{
      const b=doc?.boards?.[`server${server}-${key}`],d=b?.data;
      if(!d||d.server!==server)return {label,text:'Not collected',at:null};
      const row=(d.serverRanking||[]).find(r=>r.uid===uid);
      return {label,at:b.receivedAt,text:row?`#${row.rank} · ${Number(row[value]).toLocaleString('en')}${row.heroId?' · Hero '+row.heroId:''}`:
        `Not listed in captured ${d.coverage||'board'}.`,failed:!!doc.errors?.[`server${server}-${key}`]};
    });
  }
  function territory(doc,alliance){
    if(!doc?.validation?.ok||doc.server!==alliance.server||!Array.isArray(doc.cities)||!alliance.id)return null;
    return {at:doc.collectedAt,cities:doc.cities.filter(c=>c.allianceId===alliance.id)};
  }
  const api={profileFields,playerBoards,territory};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.POWTracker=api;
})(typeof window!=='undefined'?window:globalThis);
