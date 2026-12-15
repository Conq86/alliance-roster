/* Independent POW calculations from observed game tables; no remote engine. */
(function(scope){
  'use strict';
  function create(d){
    const get=(a,i)=>a?.[i]??0, num=(o,k)=>Number(o?.[k]||0);
    const add=(a,b)=>{for(const [k,v] of Object.entries(b||{}))a[k]=(a[k]||0)+v;return a;};
    const effects=(fx,lv)=>Object.fromEntries(Object.entries(fx||{}).map(([k,v])=>[k,lv>0?get(v,lv-1):0]));
    // Plugin Resonance: four orange (Ultra) plugins in a squad, any faction, at the lowest star. Each squad adds its own.
    function pluginSet(p){const items=(p?.items||[]).map(i=>({item:i,chip:d.chips.find(c=>c.id===i.id)}));if(items.length!==4||items.some(x=>!x.chip||x.chip.quality<5))return [0,0];const table=d.vehicle.chips[['','blood-rose','wings-of-dawn','guard-of-order'][items[0].chip.type]]||Object.values(d.vehicle.chips)[0],rank=Math.min(...items.map(x=>x.item.rank||0));return table?.[rank]||[0,0];}
    function account(a={},field=true){
      const fx={},tech={};
      for(const r of d.research)add(tech,effects(r.fx,num(a.research,r.id)));
      add(fx,tech);
      for(const src of d.sources)for(const it of src.items){
        if(it.season && (!field||it.season!==a.season))continue;
        add(fx,effects(it.fx,num(src.building?a.building:a.levels?.[src.key],it.id)));
      }
      for(const it of d.decor)add(fx,effects(it.fx,num(a.decor,d.keys.decor[it.id])));
      const vehicle=[...(d.vehicle.levels[a.vehicle?.level||0]||[0,0])];let blueprints=0,vehicleSkill=0;
      for(const m of d.vehicle.mods){const lv=num(a.vehicle?.mods,m.id);if(!lv)continue;const row=m.v?.[lv-1];if(row){vehicle[0]+=row[0];vehicle[1]+=row[1];}add(fx,effects(m.st,lv));blueprints=Math.max(blueprints,d.vehicle.bp[m.id]||0);}
      add(fx,effects(d.vehicle.blueprint,(a.vehicle?.blueprints??blueprints)+1));
      for(const [id,level,,power] of d.carSkills)if(num(a.vehicle?.mods,id)>=level)vehicleSkill=power;
      if(field&&a.mastery?.['C14-1'])add(fx,{35000:a.mastery['C14-1']*2,35004:a.mastery['C14-1']*2});
      const pluginBonus=(a.vehicle?.chips||[]).map(pluginSet).reduce((sum,row)=>[sum[0]+row[0],sum[1]+row[1]],[0,0]);vehicle[0]+=pluginBonus[0];vehicle[1]+=pluginBonus[1];
      // Hall effects 30442 and 30443 apply to every hero, regardless of faction.
      const rosterHonor={atk:0,def:0};
      for(const h of Object.values(a.owned||{})){
        if(!h.level)continue;
        const raw=d.heroes.find(x=>x.key===h.heroId),ho=d.intensify[raw?.ig];
        if(ho)rosterHonor[ho.stat]+=Math.min(h.intensify||0,ho.max)*ho.k;
      }
      return {fx,tech,vehicle,vehicleSkill,pluginBonus,rosterHonor};
    }
    // Formation combat adds faction and squad effects to the pre-combat attributes.
    function heroTroops(base,camp,fx){
      return base*(1+(num(fx,30461)+num(fx,d.squad.campPct[camp]?.[2]))/100)
        +num(fx,30460)+num(fx,d.squad.campEffects[camp]?.[2]);
    }
    function withFactionBuffs(pre,core,camp,fx,acc){
      const n=id=>num(fx,id),cp=d.squad.campPct[camp],ce=d.squad.campEffects[camp];
      return [pre[0]+core[0]*(n(35067)+n(cp?.[0]))/100+n(ce?.[0])-num(acc.tech,ce?.[0]),
        pre[1]+core[1]*(n(35068)+n(cp?.[1]))/100+n(ce?.[1])-num(acc.tech,ce?.[1]),
        heroTroops(pre[2],camp,fx)];
    }
    // Account effects plus what owned heroes give every hero of their faction: 4-star skills, Hall of Honor, weapon breakthroughs.
    function buffs(a={},acc=account(a)){
      if(acc.owned)return acc.owned;
      const fx={...acc.fx};
      for(const h of Object.values(a.owned||{})){
        const computed=hero(h,a,acc,false);if(computed)add(fx,Object.fromEntries(Object.entries(computed.ownedFx).filter(([id])=>!["30333","30334"].includes(id))));
        const raw=d.heroes.find(x=>x.key===h.heroId),ho=d.intensify[raw?.ig];
        if(ho?.ext){const rows=ho.ext[1].filter(r=>r[0]<=(h.intensify||0));if(rows.length)add(fx,{[ho.ext[0]]:rows.at(-1)[1]});}
        if(raw?.ex.btPct?.[(h.ex?.bt||0)-1])add(fx,raw.ex.btPct[h.ex.bt-1]);
      }
      Object.defineProperty(acc,'owned',{value:fx,enumerable:false});return fx;
    }
    function hero(h,a={},acc=account(a),own=true){
      const raw=d.heroes.find(x=>x.key===h.heroId);if(!raw||!h.level)return null;
      const level=Math.max(1,Math.min(175,h.level)),rank=Math.max(1,Math.min(raw.maxRank,h.rank||1));
      const lv=d.levels[raw.rarity-1][level-1],rk=d.ranks[rank-1].v[raw.rarity-1];
      const base=[raw.base[0]+lv[0]*raw.base[1],raw.base[2]+lv[1]*raw.base[3],lv[2]];
      const stat=[0,0,0,0,0,0],fx={},ownedFx={},lines={level:(base[0]+base[1])*25+base[2]*250,star:(rk[0]+rk[1])*25+rk[2]*250,skill:0,equip:0,exclusive:0,outfit:0,structure:0,techs:0,vehicle:0,hoh:0};
      const sumStats=row=>{if(row)row.forEach((n,i)=>stat[i]+=n);};let damage=0;
      raw.skills.forEach((s,i)=>{
        if(level<s.level||rank<s.unlock)return;
        const vi=s.variants.reduce((n,v,j)=>v[0]<=rank?j:n,0),v=s.variants[vi];
        const sl=Math.max(1,Math.min(h.skills?.[i]||1,d.heroGates.skillCapByRank[rank-1],v[1].length));
        lines.skill+=get(v[1],sl-1);sumStats(v[2]?.[sl-1]);add(fx,effects(v[3],sl));add(ownedFx,effects(v[4],sl));damage+=s.dmg?.[vi]?.[sl-1]||0;
      });
      for(const g of h.gear||[]){
        const e=d.equip.find(e=>d.keys.equip[e.id]===g.id);if(!e)continue;
        const pr=Math.max(0,Math.min(g.promote||0,e.pr?.length||0)),my=Math.max(0,Math.min(g.mythic||0,e.my?.length||0)),gc=d.heroGates.gearCap,cap=(gc.base[e.quality]||0)+(e.quality===5?(gc.promoteBonus[pr]||0)+(gc.mythicBonus[my]||0):0),en=Math.max(0,Math.min(g.level||0,cap,e.lv.length-1));
        const multiplier=1+(get(e.my,my-1)||0)/100,st=[...(e.lvs[en]||[0,0,0,0,0,0])];st.forEach((n,i)=>st[i]=n*multiplier);
        sumStats(st);sumStats(e.prs?.[pr-1]);add(fx,effects(e.lvx,en+1));add(fx,effects(e.prx,pr));
        lines.equip+=Math.floor(get(e.lv,en)*multiplier+get(e.pr,pr-1)+get(e.myp,my-1)); // the game rounds each item down
      }
      for(const [key,table] of [['star','star'],['bt','bt']]){const n=h.ex?.[key]||0;if(!n)continue;lines.exclusive+=get(raw.ex[table],n-1);sumStats(raw.ex[table+'St']?.[n-1]);if(key==='star')add(fx,effects(raw.ex.starX,n));}
      const outfit=[0,0];for(const o of raw.outfits||[])if(h.outfits?.includes(o.key)){outfit[0]+=o.atk;outfit[1]+=o.def;}lines.outfit=(outfit[0]+outfit[1])*25;
      const building=d.buildings[raw.camp],bs=building?.v[num(a.building,building?.id)]||[0,0,0];lines.structure=(bs[0]+bs[1])*25+bs[2]*250;
      const ce=d.squad.campEffects[raw.camp];const te=[num(acc.tech,30442)+num(acc.tech,ce?.[0]),num(acc.tech,30443)+num(acc.tech,ce?.[1]),0];lines.techs=(te[0]+te[1])*25+te[2]*250;
      lines.vehicle=(acc.vehicle[0]+acc.vehicle[1])*25;
      const ho=d.intensify[raw.ig],honor=Math.min(h.intensify||0,ho?.max||0),hoStat=honor*(ho?.k||0);lines.hoh=get(d.intensifyPower[ho?.pw],honor);
      const core=base.map((v,i)=>v+rk[i]);
      const atk=core[0]*(1+stat[2]/100)+stat[0]+outfit[0]+te[0]+bs[0]+acc.vehicle[0]+(ho?.stat==='atk'?hoStat:0),def=core[1]*(1+stat[3]/100)+stat[1]+outfit[1]+te[1]+bs[1]+acc.vehicle[1]+(ho?.stat==='def'?hoStat:0),troops=core[2]*(1+stat[5]/100)+stat[4]+bs[2]+num(acc.fx,30441);
      lines.total=Object.values(lines).reduce((s,n)=>s+n,0);
      // Keep the formation inputs and individual power lines independent of the hero panel.
      // The panel uses roster-wide flat Honor instead of faction combat percentages.
      // Resonance contributes through vehicle stats and the hero bonus (inferred from Amelia).
      const pre=[atk,def,troops],inRoster=!!a.owned?.[raw.key]?.level;
      const panelAtk=atk+acc.rosterHonor.atk-(inRoster&&ho?.stat==='atk'?hoStat:0)+acc.pluginBonus[0];
      const panelDef=def+acc.rosterHonor.def-(inRoster&&ho?.stat==='def'?hoStat:0)+acc.pluginBonus[1];
      const capacity=heroTroops(troops,raw.camp,own?buffs(a,acc):acc.fx);
      return {id:raw.key,camp:raw.camp,atk:panelAtk,def:panelDef,troops:capacity,pre,power:Math.floor(lines.total),lines,fx,ownedFx,damage:damage+(get(raw.ex.spd,(h.ex?.star||0)-1)||0),core,honor,ho,raw};
    }
    function squad(members,a={},index=1,line=1,tier=1,field=true){
      const acc=account(a,field),hs=members.map(h=>hero(h,a,acc)).filter(Boolean);if(!hs.length)return {power:0,troops:0,camp:0,factors:{}};
      const fx={...acc.fx};for(const h of hs)add(fx,h.fx);
      if(field&&a.season===5)for(const id of a.moonlit?.[index-1]||[]){const card=d.moonlit.find(c=>c.id===id);if(card)add(fx,effects(card.fx,1));}
      const plugins=a.vehicle?.chips?.[index-1];
      if(plugins){for(const item of plugins.items||[]){const chip=d.chips.find(c=>c.id===item.id);if(chip){const i=chip.lv.findIndex(r=>r[0]===item.rank&&r[1]===item.grade);if(i>=0)add(fx,effects(chip.fx,i+1));}}}


      // Honor, 4-star skills and breakthrough bonuses apply to all owned heroes of that faction.
      const owned=buffs(a,acc);for(const [k,v] of Object.entries(owned))fx[k]=(fx[k]||0)+v-num(acc.fx,k);
      const n=id=>num(fx,id),counts={};hs.forEach(h=>counts[h.camp]=(counts[h.camp]||0)+1);
      const selected=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0],campId=Number(selected[0]),count=selected[1];
      let camp=(count>=3?({3:Object.values(counts).includes(2)?7:5,4:10,5:15}[count]||0):0)+n(d.squad.campBonusByCount[campId]?.[count])+n(d.squad.campBonusCamp[campId]);
      let atk=n(30333),def=n(30334),troops=0,damage=0;
      for(const h of hs){
        const g=withFactionBuffs(h.pre,h.core,h.camp,fx,acc);atk+=g[0];def+=g[1];troops+=g[2];damage+=h.damage;
      }
      const bonds=hs.map(h=>d.squad.bonds[h.raw.id]).filter(Boolean),bondSize=bonds.reduce((s,b)=>s+n(b[2]),0),bondDamage=bonds.reduce((s,b)=>s+n(b[3]),0);
      troops=Math.floor((troops+n(40001)+n(d.squad.sizeByIndex[index]))*(1+(n(40002)+bondSize+(count===5?n(d.squad.fiveCampSize[campId]):0))/100));
      const arm=Object.values(d.squad.arms).find(x=>x[0]===tier&&x[1]===line)||[1,1,5,7,50];
      const bonus=k=>n(d.squad.troop[k][0])+n(d.squad.troop[k][line]);
      const sa=d.squad.seasonArm[line];
      const ap=atk/100+n(40150)+n(sa[0])+bonus('atk')+n(d.squad.formationAtk[index])+hs.reduce((s,h)=>s+n(d.squad.campArmyAtk[h.camp]),0);
      const dp=def/100+n(40151)+n(sa[1])+bonus('def')+n(d.squad.formationDef[index])+hs.reduce((s,h)=>s+n(d.squad.campArmyDef[h.camp]),0);
      const hp=100+n(40191)+bonus('hp')+(count===5?n(d.squad.fiveCampHp[campId]):0);
      const dmg=100+n(sa[2])+n(sa[3])+bondDamage+bonus('dmg_up')+bonus('dmg_down')+n(40152)+n(40190);
      const skill=2+(n(35103)+n(35105))/100+damage/10+acc.vehicleSkill/1200;
      const factors={atk:ap,def:dp,hp,dmg,skill:skill*100,camp:100+camp};
      const raw=Math.sqrt(Math.max(0,(1+camp/100)*(dmg/100)*troops*skill*(arm[2]*ap/100)*(arm[3]*dp/100)*Math.sqrt(troops)*(arm[4]*hp/100)));
      return {power:Math.floor(raw),raw,troops,camp,factors};
    }
    return {account,hero,squad,effects,buffs};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={create};else scope.POWCombat={create};
})(typeof window!=='undefined'?window:globalThis);
