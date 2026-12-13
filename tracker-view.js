(function(root){
  'use strict';
  const known=v=>Number.isFinite(v)&&v>=0;
  const BOARDS=[['power','Power','power'],['kills','Kills','armyKill'],['hq','HQ level','level'],
    ['hero-power','Total hero power','power'],['strongest-hero','Strongest hero','power']];
  // The paid pass end date is left out on purpose: members agreed it is private. A VIP level the
  // player hides in game is never shown, even where an older read still holds the number.
  function profileFields(p){
    if(!p)return [];
    const e=p.extra||{}, hidden=p.vipHidden??(e.notShowVip===1?true:e.notShowVip===0?false:null);
    const nation=p.nation??e.countryflag;
    return [['Nation / selected flag',nation||'Unknown'],['VIP level',hidden===true?'Hidden in game':known(p.vip)?String(p.vip):'Unknown'],
      ['VIP hidden',hidden===null?'Unknown':hidden?'Yes':'No']];
  }
  // Only boards the collector actually read for this server are listed; a board with no data is left out.
  function playerBoards(doc,uid,server,heroNames){
    return BOARDS.map(([key,label,value])=>{
      const b=doc?.boards?.[`server${server}-${key}`],d=b?.data;
      if(!d||d.server!==server)return null;
      const row=(d.serverRanking||[]).find(r=>r.uid===uid);
      return {label,at:b.receivedAt,text:row?`#${row.rank} · ${Number(row[value]).toLocaleString('en')}${row.heroId?' · '+heroName(row.heroId,heroNames):''}`:
        `Not listed in captured ${d.coverage||'board'}.`,failed:!!doc.errors?.[`server${server}-${key}`]};
    }).filter(Boolean);
  }
  const heroName=(id,names)=>(names&&names[String(id)])||('Hero '+id);
  function territory(doc,alliance){
    if(!doc?.validation?.ok||doc.server!==alliance.server||!Array.isArray(doc.cities)||!alliance.id)return null;
    return {at:doc.collectedAt,cities:doc.cities.filter(c=>c.allianceId===alliance.id)};
  }
  const api={profileFields,playerBoards,territory};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.POWTracker=api;
})(typeof window!=='undefined'?window:globalThis);
