import {withDefaultLeads} from '../doubles';
import {rosterFor,rosterMon} from '../catalog';
import {makeMon} from '../engine';
import {startOfBattle} from '../rnbFields';

/**
 * A battle against a trainer with the given party (or a placeholder Pokémon when empty), as it
 * stands at the start: the area's permanent field and the leads' weather/terrain abilities.
 */
export function planFor(trainer,party,box=[]) {
  return startOfBattle(withDefaultLeads(fresh(trainer,party,box)),trainer?.id).battle;
}
function fresh(trainer,party,box) {
  return {mode:'rnb',team:party.length?structuredClone(party):[makeMon('Treecko','rnb',{level:5,moves:['Pound','Leer','','']})],box:structuredClone(box),
    foes:rosterFor(trainer).map(rosterMon),trainerName:trainer?.name,active:0,opponent:0,weather:'',terrain:'',doubles:!!trainer?.doubles,trickRoom:false,gravity:false,playerSide:{},foeSide:{},turn:1};
}
