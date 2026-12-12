'use strict';
const assert=require('node:assert/strict'),T=require('../tracker-view.js');
const fields=Object.fromEntries(T.profileFields({vip:18,extra:{notShowVip:1,level:1,countryflag:'CA',monthCardEndTime:1798596000}}));
assert.equal(fields['VIP level'],'Hidden in game');assert.equal(fields['VIP hidden'],'Yes');
// The profile's level field is 1 for every member read (198 of 198), so it is not shown as player level.
assert.equal(fields['Player level'],undefined);assert.equal(fields['Last seen'],'Unknown');
assert.equal(fields['ApocaAid expiry'],'Active until Dec 30, 2026');
assert.equal(Object.fromEntries(T.profileFields({collectedAt:'2027-01-05T00:00:00Z',extra:{monthCardEndTime:1798596000}}))['ApocaAid expiry'],'Ended Dec 30, 2026 (before the profile read)');
assert.equal(Object.fromEntries(T.profileFields({}))['ApocaAid expiry'],'Unknown');
assert.equal(Object.fromEntries(T.profileFields({vipHidden:false,vip:0}))['VIP level'],'0');
const b={receivedAt:'2026-12-11T07:00:00Z',data:{server:713,coverage:'top-150',serverRanking:[{uid:'1',rank:2,level:35}]}};
const ranks=T.playerBoards({boards:{'server713-hq':b}},'1',713);
assert.equal(ranks[2].label,'HQ level');assert.equal(ranks[2].text,'#2 · 35');
assert.equal(ranks[2].at,b.receivedAt);assert.equal(ranks[0].text,'Not collected');
assert.equal(T.playerBoards({boards:{'server713-hq':b}},'2',713)[2].text,'Not listed in captured top-150.');
assert.equal(T.playerBoards({boards:{'server864-hq':b}},'1',864)[2].text,'Not collected');
const territory={server:713,collectedAt:'old',validation:{ok:true},cities:[{allianceId:'pow'},{allianceId:'powx'}]};
assert.equal(T.territory(territory,{id:'pow',server:713}).cities.length,1);
assert.equal(T.territory(territory,{id:'pow',server:864}),null);
assert.equal(T.territory({...territory,validation:{ok:false}},{id:'pow',server:713}),null);
const hb={receivedAt:'x',data:{server:713,coverage:'top-150',serverRanking:[{uid:'1',rank:3,power:7667153,heroId:5004}]}};
assert.equal(T.playerBoards({boards:{'server713-strongest-hero':hb}},'1',713,{'5004':'Alma'})[4].text,'#3 · 7,667,153 · Alma');
assert.equal(T.playerBoards({boards:{'server713-strongest-hero':hb}},'1',713)[4].text,'#3 · 7,667,153 · Hero 5004');
// The hero name list must match the planner's hero table, so a new hero shows up by name.
const combat=require('../data/planner/combat.json'),names=require('../data/hero-names.json').heroes;
assert.deepEqual(names,Object.fromEntries(combat.heroes.map(h=>[String(h.id),h.name])));
console.log('Tracker fields: profile fallback, hidden/unknown values, board scope/timestamps and alliance territory passed');
