import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, pokemon, statTable, type Battle } from '../src/engine';
import { nextTrainer, claimKey, rosterFor, trainers } from '../src/catalog.js';
import { resolveTurn, type TurnAction } from '../src/turns';

const makeBattle=():Battle=>({
  mode:'rnb',turn:1,team:[makeMon('Grotle','rnb',{level:19,moves:['Razor Leaf']})],
  foes:[makeMon('Kubfu','rnb',{level:20,moves:['Brick Break']})],
  active:0,opponent:0,weather:'',terrain:'',doubles:false,trickRoom:false,gravity:false,playerSide:{},foeSide:{},
});

test('custom move and base stat values reach the damage engine',()=>{
  const battle=makeBattle();
  const base=damage(battle,'player','Razor Leaf');
  assert.ok(base.max>0 && !base.error);
  battle.team[0].moveEdits={'Razor Leaf':{basePower:110,type:'Water'}};
  const edited=damage(battle,'player','Razor Leaf');
  assert.equal(edited.type,'Water');
  assert.notEqual(edited.max,base.max);
  battle.team[0].baseStats=statTable(120);
  assert.ok(pokemon(battle.team[0],'rnb').maxHP()>60);
});

test('the turn resolver advances and keeps the source state intact',()=>{
  const start=makeBattle();
  const move=(name:string):TurnAction=>({move:name,outcome:'min',critical:false,manualDamage:0,note:''});
  const result=resolveTurn(start,{player:move('Razor Leaf'),foe:move('Brick Break'),first:'auto',remaining:{}});
  assert.equal(result.error,undefined);
  assert.equal(result.battle.turn,2);
  assert.equal(start.team[0].hp,100);
  assert.ok(result.battle.foes[0].hp<100);
});

test('progression can move forward and route variants share an encounter slot',()=>{
  const first=nextTrainer({cursor:0});
  assert.ok(first && rosterFor(first).length);
  assert.notEqual(nextTrainer({cursor:trainers.indexOf(first)+1})?.id,first.id);
  assert.equal(claimKey({name:'Route 104 North'}),claimKey({name:'Route 104 South'}));
});
