'use strict';
const assert=require('node:assert/strict'),T=require('../tracker-view.js');
const fields=Object.fromEntries(T.profileFields({vip:18,extra:{notShowVip:1,level:1,countryflag:'CA',monthCardEndTime:1798596000}}));
assert.equal(fields['VIP level'],'Hidden in game');assert.equal(fields['VIP hidden'],'Yes');
// The profile's level field is 1 for every member read (198 of 198), so it is not shown as player level.
assert.equal(fields['Player level'],undefined);
// Last seen can't be read reliably, so it is not listed at all.
assert.equal(fields['Last seen'],undefined);
// The paid pass end date is private and never listed, even when an old read still holds it.
assert.equal(fields['ApocaAid expiry'],undefined);
assert.ok(!JSON.stringify(T.profileFields({apocaAidExpiresAt:'2026-12-30T00:00:00Z',extra:{monthCardEndTime:1798596000}})).includes('2026'));
assert.equal(Object.fromEntries(T.profileFields({vipHidden:true,vip:12}))['VIP level'],'Hidden in game');
assert.equal(Object.fromEntries(T.profileFields({vipHidden:false,vip:0}))['VIP level'],'0');
const b={receivedAt:'2026-12-11T07:00:00Z',data:{server:713,coverage:'top-150',serverRanking:[{uid:'1',rank:2,level:35}]}};
const ranks=T.playerBoards({boards:{'server713-hq':b}},'1',713);
// Boards that were never read are left out, not shown as placeholders.
assert.equal(ranks.length,1);assert.equal(ranks[0].label,'HQ level');assert.equal(ranks[0].text,'#2 · 35');
assert.equal(ranks[0].at,b.receivedAt);
assert.equal(T.playerBoards({boards:{'server713-hq':b}},'2',713)[0].text,'Not listed in captured top-150.');
assert.deepEqual(T.playerBoards({boards:{'server864-hq':b}},'1',864),[]);
const territory={server:713,collectedAt:'old',validation:{ok:true},cities:[{allianceId:'pow'},{allianceId:'powx'}]};
assert.equal(T.territory(territory,{id:'pow',server:713}).cities.length,1);
assert.equal(T.territory(territory,{id:'pow',server:864}),null);
assert.equal(T.territory({...territory,validation:{ok:false}},{id:'pow',server:713}),null);
const hb={receivedAt:'x',data:{server:713,coverage:'top-150',serverRanking:[{uid:'1',rank:3,power:7667153,heroId:5004}]}};
assert.equal(T.playerBoards({boards:{'server713-strongest-hero':hb}},'1',713,{'5004':'Alma'})[0].text,'#3 · 7,667,153 · Alma');
assert.equal(T.playerBoards({boards:{'server713-strongest-hero':hb}},'1',713)[0].text,'#3 · 7,667,153 · Hero 5004');
// The hero name list must match the planner's hero table, so a new hero shows up by name.
const combat=require('../data/planner/combat.json'),names=require('../data/hero-names.json').heroes;
assert.deepEqual(names,Object.fromEntries(combat.heroes.map(h=>[String(h.id),h.name])));
console.log('Tracker fields: profile fallback, hidden/unknown values, private pass date left out, unread boards left out, board scope/timestamps and alliance territory passed');
