// Every move of every trainer Pokémon checked so far (game order, Route 102 to the Dewford Gym):
// a planned turn with that move resolves without errors and without an "isn't simulated" gap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle } from '../src/engine';
import { resolveTurn } from '../src/turns';
import { trainerRoster } from '../src/trainers';

export const VERIFIED_TRAINERS = [
  'Youngster Calvin', 'Bug Catcher Rick', 'Youngster Allen', 'Lass Tiana', 'Triathlete Mikey', 'Fisherman Darian', 'Lady Cindy',
  'Team Aqua Grunt Petalburg Woods', 'Fisherman Elliot', 'Ruin Maniac Georgie', 'Tuber Chandler', 'Tuber Lola', 'Sailor Edmond',
  'Fisherman Bill', 'Tuber Ricky', 'Tuber Hailey', 'Camper Gavi', 'Team Aqua Grunt Museum #1', 'Team Aqua Grunt Museum #2',
  'Battle Girl Laura', 'Sailor Brenden', 'Battle Girl Lilith', 'Black Belt Cristian', 'Black Belt Takao', 'Battle Girl Jocelyn',
  'Leader Brawly', 'Bug Catcher Lyle', 'Bug Maniac James',
  'Rich Boy Winston', 'Fisherman Ivan', 'Lass Haley',
  'Youngster Joey', 'Lass Janice', 'Rich Boy Dawson', 'Bug Catcher Jose', 'Lady Sarah', 'School Kid Karen', 'Hiker Clark', 'Hiker Devan',
  'Youngster Josh', 'Youngster Tommy', 'Hiker Marc', 'Leader Roxanne',
  'Hiker Mike', 'Breeder Lydia', 'Breeder Corgi', 'Battle Girl Luna', 'Triathlete Dylan', 'Triathlete Maria', 'Breeder Isaac', 'Trainer Chelle Daycare',
  'Picnicker Bianca', 'Kindler Hayden', 'Fisherman Dale', 'Psychic Edward', 'Guitarist Kirk', 'Battle Girl Vivian', 'Youngster Ben', 'Leader Wattson',
  'Psychic Jaclyn', 'Triathlete Abigail', 'Triathlete Anthony', 'Triathlete Alyssa', 'Triathlete Benjamin', 'Triathlete Jacob', 'Triathlete Jasmine',
  'Trainer Rival Cycling Road Sceptile', 'Trainer Rival Cycling Road Blaziken', 'Trainer Rival Cycling Road Swampert',
  'Guitarist Brian', 'Collector Edwin', 'Pokéfan Miguel', 'Aroma Lady Daisy', 'Fisherman Andrew', 'Cool Trainer Mary', 'Cool Trainer Randall',
  'Cool Trainer George', 'Cool Trainer Alexia', 'Cool Trainer Parker', 'Cool Trainer Berke', 'Cool Trainer Jody', 'Leader Norman',
  // Winona's split (singles)
  ...["Leader Winona",
    "Tuber Simon",
    "Beauty Johanna",
    "Sailor Dwayne",
    "Swimmer♀ Imani",
    "Swimmer♂ Dominik",
    "Ruin Maniac Foster",
    "Swimmer♀ Beverly",
    "Swimmer♂ Luis",
    "Swimmer♂ Douglas",
    "Swimmer♀ Kyla",
    "Swimmer♀ Denise",
    "Swimmer♂ Tony",
    "Swimmer♂ Darrin",
    "Swimmer♀ Beth",
    "Triathlete Camron",
    "Swimmer♀ Missy",
    "Swimmer♂ Matthew",
    "Swimmer♀ Tara",
    "Swimmer♂ Jerome",
    "Beauty Thalia",
    "Youngster Demetrius",
    "Sailor Duncan",
    "Tuber Charlie",
    "Bird Keeper Elijah",
    "Fisherman Carter",
    "Swimmer♀ Alice",
    "Swimmer♂ David",
    "Tuber Gwen",
    "Tuber Austina",
    "Fisherman Wade",
    "Fisherman Barny",
    "Guitarist Dalton",
    "Bug Maniac Taylor",
    "Bug Catcher Doug",
    "Fisherman Phil",
    "Ranger Lydian",
    "Bug Catcher Greg",
    "Bug Maniac Brent",
    "Expert Donald",
    "Ranger Catherine",
    "Ranger Jackson",
    "Bug Catcher Kent",
    "Bird Keeper Hugh",
    "Parasol Lady Koko",
    "Team Aqua Grunt Weather Inst #1",
    "Team Aqua Grunt Weather Inst #2",
    "Team Aqua Grunt Weather Inst #3",
    "Aqua Admin Shelly Weather Institute",
    "Ninja Boy Gren",
    "Parasol Lady Clarissa",
    "Bird Keeper Robert",
    "Expert Kevin",
    "Picnicker Ashley",
    "Bird Keeper Darius",
    "Bird Keeper Jared"],
  // Flannery's split (singles)
  ...["Winstrate Victor",
    "Winstrate Victoria",
    "Winstrate Vivi",
    "Winstrate Vicky",
    "Picnicker Irene",
    "Camper Travis",
    "Camper Branden",
    "Collector John",
    "Camper Beau",
    "Ninja Boy Jinra",
    "Ruin Maniac Rigger",
    "Camper Drew",
    "Cool Trainer Wilton",
    "Black Belt Daisuke",
    "Cool Trainer Brooke",
    "Pokémaniac Wyatt",
    "Ninja Boy Lao",
    "Picnicker Sophie",
    "Ninja Boy Lung",
    "Rich Boy Santos",
    "Youngster Jaylen",
    "Bird Keeper Coby",
    "Parasol Lady Madeline",
    "Camper Lawrence",
    "Winstrate Vito Fallarbor",
    "Picnicker Charlotte",
    "Rich Boy Braw",
    "Fisherman Nolan",
    "Fisherman Kai",
    "Fisherman Claude",
    "Kindler Bernie",
    "Picnicker Angelina",
    "Expert Nancy",
    "Pokémaniac Steve",
    "Hiker Lucas",
    "Hiker Lenny",
    "Black Belt Nob",
    "Battle Girl Cyndy",
    "Psychic Marlene",
    "Collector Hector",
    "Camper Merc",
    "Hiker Trent",
    "Hiker Brice",
    "Picnicker Carol",
    "Magma Admin Tabitha Mt Chimney",
    "Magma Leader Maxie Mt Chimney",
    "Triathlete Julio",
    "Camper Ethan",
    "Picnicker Diana",
    "Kindler Jace",
    "Kindler Cole",
    "Cool Trainer Gerald",
    "Kindler Keegan",
    "Kindler Axle",
    "Kindler Jeff",
    "Battle Girl Danielle",
    "Hiker Eli"],
];
const GAPS = /isn't simulated|not simulated yet|not modeled/;

test('R&B sweep: every move of the verified trainers resolves in a planned turn without a simulation gap', () => {
  const problems: string[] = [];
  for (const trainer of VERIFIED_TRAINERS)
    for (const m of trainerRoster(trainer) as any[])
      for (const move of m.moves as string[]) {
        for (const opponent of ['Marshtomp', 'Ralts']) {
          const foe = makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10] });
          const player = makeMon(opponent, 'rnb', { level: 17, moves: ['Growl'], pp: [10, 10, 10, 10] });
          const b = { mode: 'rnb', turn: 1, team: [player, makeMon('Zigzagoon', 'rnb', { level: 15 })], foes: [foe, makeMon('Wurmple', 'rnb', { level: 15 })], box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {} } as unknown as Battle;
          const r = resolveTurn(b, { player: { move: 'Growl', outcome: 'skip', critical: false, manualDamage: 0, note: '' }, foe: { move, outcome: 'max', critical: false, manualDamage: 0, note: '' }, first: 'player', remaining: {} });
          if (r.error && !/cannot use Belch/.test(r.error)) problems.push(`${trainer} ${m.species} ${move} vs ${opponent}: ${r.error}`);
          const gap = r.events.find((e) => GAPS.test(e.text));
          if (gap) problems.push(`${trainer} ${m.species} ${move} vs ${opponent}: ${gap.text}`);
          const warn = r.warnings.find((w) => GAPS.test(w) && !/entry effect/.test(w));
          if (warn) problems.push(`${trainer} ${m.species} ${move} vs ${opponent}: ${warn}`);
        }
      }
  assert.deepEqual(problems, []);
});
