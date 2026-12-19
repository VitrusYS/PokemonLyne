// The reader's PC boxes, checked record by record. Box records have no current HP, status or
// battle stats, so each boxed Pokémon becomes a healed set for the calculator.
import type { Battle, Mon } from './engine';
import { integer } from './liveField';

export type PcImport = { pc: NonNullable<Battle['pc']>; box: Mon[] };
type Convert = (record: any, side: string) => Mon;

/** Throws on anything malformed; the caller then keeps the recorded box. */
export function importPcStorage(pc: any, partyIds: string[], convert: Convert): PcImport {
  if (pc.status === 'unavailable') {
    if (typeof pc.reason !== 'string' || pc.reason.length > 300 || pc.boxes !== undefined)
      throw new Error('Invalid unavailable PC state');
    return { pc: { status: 'unavailable' as const, reason: pc.reason }, box: [] };
  }
  if (
    pc.status !== 'complete' ||
    !integer(pc.currentBox, 1, 14) ||
    !Array.isArray(pc.boxes) ||
    pc.boxes.length !== 14
  )
    throw new Error('Invalid PC boxes');
  const ids = new Set(partyIds);
  const result: PcImport = { pc: { status: 'complete', currentBox: pc.currentBox, boxes: [] }, box: [] };
  pc.boxes.forEach((box: any, i: number) => {
    if (
      box?.index !== i + 1 ||
      typeof box.name !== 'string' ||
      box.name.length > 32 ||
      !integer(box.wallpaper, 0, 255) ||
      !Array.isArray(box.pokemon) ||
      box.pokemon.length > 30
    )
      throw new Error('Invalid PC box');
    result.pc.boxes!.push({ index: box.index, name: box.name, wallpaper: box.wallpaper });
    const slots = new Set<number>();
    for (const record of box.pokemon) {
      if (
        !record ||
        !integer(record.slot, 1, 30) ||
        slots.has(record.slot) ||
        ids.has(record.id) ||
        !integer(record.experience, 0, 0xffffffff) ||
        typeof record.isEgg !== 'boolean' ||
        typeof record.nickname !== 'string' ||
        record.nickname.length > 32 ||
        ['hp', 'maxHP', 'status', 'statusName'].some((k) => record[k] !== undefined)
      )
        throw new Error('Invalid boxed Pokémon');
      // Box records do not contain current HP/status/stats. Prepare a healed set for
      // calculations, using the normal engine, never an invented memory HP value.
      const mon = convert({ ...record, slot: 1, hp: 1, maxHP: 1, statusName: '' }, 'player');
      mon.hp = 100;
      delete mon.battleStats;
      mon.pcSlot = { box: box.index, slot: record.slot };
      result.box.push(mon);
      slots.add(record.slot);
      ids.add(record.id);
    }
  });
  return result;
}
