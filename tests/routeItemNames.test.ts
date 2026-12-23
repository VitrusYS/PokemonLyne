// Item Locations.xlsx spells two held items differently from the game's item names; the route lists use the
// game's names so the item art and the calculator find them.
import test from 'node:test';
import assert from 'node:assert/strict';
import routes from '../src/data/routes.json';
import { generation } from '../src/engine';

test('route held items and Mega Stones use the item names the calculator knows', () => {
  const gen = generation('rnb');
  const names: string[] = [];
  const walk = (o: any) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') {
      if (Array.isArray(o.items)) for (const i of o.items) if (['held-items', 'mega-stones'].includes(i?.source)) names.push(i.name);
      Object.values(o).forEach(walk);
    }
  };
  walk(routes);
  assert.ok(names.length > 50);
  const unknown = names.filter((n) => !gen.items.get(n.toLowerCase().replace(/[^a-z0-9]/g, '') as any));
  assert.deepEqual(unknown, []);
  assert.ok(names.includes('Never-Melt Ice') && names.includes('Cameruptite'));
});
