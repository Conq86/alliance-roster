(function(root){
  'use strict';
  const known=v=>Number.isFinite(v)&&v>=0;
  const BOARDS=[['power','Power','power'],['kills','Kills','armyKill'],['hq','HQ level','level'],
    ['hero-power','Total hero power','power'],['strongest-hero','Strongest hero','power']];
  function profileFields(p){
    if(!p)return [];
    const e=p.extra||{}, hidden=p.vipHidden??(e.notShowVip===1?true:e.notShowVip===0?false:null);
    const nation=p.nation??e.countryflag;
    const raw=p.apocaAidEndTimeRaw??e.monthCardEndTime;
    const expires=p.apocaAidExpiresAt||(Number.isFinite(raw)&&raw>0?new Date(raw<1e12?raw*1000:raw).toISOString():null);
    return [['Nation / selected flag',nation||'Unknown'],['VIP level',hidden===true?'Hidden in game':known(p.vip)?String(p.vip):'Unknown'],
      ['VIP hidden',hidden===null?'Unknown':hidden?'Yes':'No'],
      ['ApocaAid expiry',expires?passText(expires,p.collectedAt):((raw===0||raw===-1)?'Not active at profile read':'Unknown')]];
  }
  // The pass end as a date people read, judged against when the profile was read, not today.
  function passText(iso,readAt){
    const end=new Date(iso);if(isNaN(end))return 'Unknown';
    const day=end.toLocaleDateString('en',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
    const at=readAt?new Date(readAt):null;
    return at&&!isNaN(at)&&end<at?`Ended ${day} (before the profile read)`:`Active until ${day}`;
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
