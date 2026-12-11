import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';

const move=(name:string,outcome='max'):TurnAction=>({move:name,outcome,critical:false,manualDamage:0,note:''} as TurnAction);
const battle=(player:any,foe:any):Battle=>({mode:'rnb',turn:1,team:[player],foes:[foe],active:0,opponent:0,weather:'',terrain:'',doubles:false,trickRoom:false,gravity:false,playerSide:{},foeSide:{}} as Battle);

test('Fake Out on the first turn out makes the slower target flinch',()=>{
  const b=battle(makeMon('Pachirisu','rnb',{level:32,moves:['Fake Out','Spark']}),makeMon('Lapras','rnb',{level:30,moves:['Body Press'],ability:'Water Absorb'}));
  const r=resolveTurn(b,{player:move('Fake Out'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.equal(r.error,undefined);
  assert.equal(r.battle.team[0].hp,100);
  assert.ok(r.events.some(e=>/flinch/i.test(e.text)),r.events.map(e=>e.text).join('\n'));
});

test('Inner Focus stops the Fake Out flinch',()=>{
  const b=battle(makeMon('Pachirisu','rnb',{level:32,moves:['Fake Out']}),makeMon('Lapras','rnb',{level:30,moves:['Body Press'],ability:'Inner Focus'}));
  const r=resolveTurn(b,{player:move('Fake Out'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.ok(r.battle.team[0].hp<100);
});

test('Fake Out fails after the first turn out',()=>{
  const p=makeMon('Pachirisu','rnb',{level:32,moves:['Fake Out']});p.firstTurn=false;
  const b=battle(p,makeMon('Lapras','rnb',{level:30,moves:['Body Press']}));
  const r=resolveTurn(b,{player:move('Fake Out'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.equal(r.battle.foes[0].hp,100);
  assert.ok(r.battle.team[0].hp<100);
});

test('Sitrus Berry heals when a hit drops the holder to half or less',()=>{
  const foe=makeMon('Lapras','rnb',{level:30,moves:['Body Press'],item:'Sitrus Berry'});foe.hp=55;
  const b=battle(makeMon('Pachirisu','rnb',{level:32,moves:['Spark']}),foe);
  const r=resolveTurn(b,{player:move('Spark'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.equal(r.error,undefined,r.error);
  assert.ok(r.events.some(e=>/Sitrus/.test(e.text)),r.events.map(e=>e.text).join('\n'));
  assert.equal(r.battle.foes[0].item,'');
});

test('a holder already at half HP eats its Sitrus Berry at the start of the turn',()=>{
  const foe=makeMon('Lapras','rnb',{level:30,moves:['Body Press'],item:'Sitrus Berry'});foe.hp=40;
  const b=battle(makeMon('Pachirisu','rnb',{level:5,moves:['Tail Whip']}),foe);
  const r=resolveTurn(b,{player:move('Tail Whip'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.ok(r.events.some(e=>/Sitrus/.test(e.text)),(r.error||'')+r.events.map(e=>e.text).join('\n'));
  assert.ok(r.battle.foes[0].hp>40);
});

test('Tickle lowers Attack and Defense without a manual outcome',()=>{
  const b=battle(makeMon('Pachirisu','rnb',{level:32,moves:['Tickle']}),makeMon('Lapras','rnb',{level:30,moves:['Body Press']}));
  const r=resolveTurn(b,{player:move('Tickle'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.equal(r.error,undefined,r.error);
  assert.equal(r.battle.foes[0].boosts.atk,-1);
  assert.equal(r.battle.foes[0].boosts.def,-1);
});

test('Clear Body stops Tickle',()=>{
  const b=battle(makeMon('Pachirisu','rnb',{level:32,moves:['Tickle']}),makeMon('Metang','rnb',{level:30,moves:['Tackle'],ability:'Clear Body'}));
  const r=resolveTurn(b,{player:move('Tickle'),foe:move('Tackle'),first:'auto',remaining:{}});
  assert.equal(r.battle.foes[0].boosts.atk,0);
});

test('Nuzzle paralyzes, Spark only notes its chance',()=>{
  const b=battle(makeMon('Pachirisu','rnb',{level:32,moves:['Nuzzle','Spark']}),makeMon('Lapras','rnb',{level:40,moves:['Body Press']}));
  let r=resolveTurn(b,{player:move('Nuzzle'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.equal(r.battle.foes[0].status,'par');
  r=resolveTurn(b,{player:move('Spark'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.equal(r.battle.foes[0].status,'');
  assert.ok(r.events.some(e=>/30% chance/.test(e.text)));
});

test('Close Combat lowers the user, a sleeping target cannot move',()=>{
  const foe=makeMon('Lapras','rnb',{level:40,moves:['Body Press']});foe.status='slp';
  const b=battle(makeMon('Machoke','rnb',{level:32,moves:['Close Combat']}),foe);
  const r=resolveTurn(b,{player:move('Close Combat'),foe:move('Body Press'),first:'auto',remaining:{}});
  assert.equal(r.battle.team[0].boosts.def,-1);
  assert.equal(r.battle.team[0].hp,100);
});

test('a fainted Pokémon leaves an empty slot; only a living one can be sent in',async()=>{
  const {sendIn}=await import('../src/lyne');
  const foes=[makeMon('Lapras','rnb',{level:5,moves:['Growl']}),makeMon('Rhydon','rnb',{level:30,moves:['Tackle']}),makeMon('Togekiss','rnb',{level:30,moves:['Tackle']})];
  foes[2].hp=0;
  const b={...battle(makeMon('Machamp','rnb',{level:60,moves:['Close Combat']}),foes[0]),foes} as Battle;
  const r=resolveTurn(b,{player:move('Close Combat'),foe:move('Growl'),first:'auto',remaining:{}});
  assert.equal(r.battle.emptyFoe,true);
  assert.equal(sendIn(r.battle,'foe',2),r.battle);
  const next=sendIn(r.battle,'foe',1);
  assert.equal(next.opponent,1);
  assert.equal(next.emptyFoe,false);
});

test('Safeguard set in a turn stops a sure secondary status and counts down',()=>{
  const b=battle(makeMon('Pachirisu','rnb',{level:30,moves:['Nuzzle']}),makeMon('Lapras','rnb',{level:30,moves:['Safeguard']}));
  const r=resolveTurn(b,{player:move('Nuzzle'),foe:move('Safeguard'),first:'foe',remaining:{}});
  assert.equal(r.error,undefined,r.error);
  assert.equal(r.battle.foeSide.isSafeguard,true);
  assert.ok(!r.battle.foes[0].status,r.events.map(e=>e.text).join('\n'));
  assert.ok(r.events.some(e=>e.text==='Enemy Safeguard: 5 → 4 turns.'),r.events.map(e=>e.text).join('\n'));
});
