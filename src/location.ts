export type GameLocation = {
  mapGroup: number;
  mapNumber: number;
  areaId: number;
  areaName: string;
};

export const areaNameKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export function parseGameLocation(value: unknown): GameLocation | undefined {
  if (value == null) return undefined;
  const v = value as GameLocation;
  if (
    typeof v !== 'object' ||
    Array.isArray(v) ||
    !['mapGroup', 'mapNumber', 'areaId'].every(
      (k) =>
        Number.isInteger(v[k as keyof GameLocation]) &&
        Number(v[k as keyof GameLocation]) >= 0 &&
        Number(v[k as keyof GameLocation]) <= 255,
    ) ||
    typeof v.areaName !== 'string' ||
    !v.areaName.trim() ||
    v.areaName.length > 64 ||
    /[\u0000-\u001f\u007f]/.test(v.areaName)
  )
    throw new Error('Invalid live location');
  return { mapGroup: v.mapGroup, mapNumber: v.mapNumber, areaId: v.areaId, areaName: v.areaName };
}
