/** Versioned read-only identity. Save copies/rollback deliberately share the same identity. */
export type SaveIdentity = {
  version: 1;
  key: string;
  profile: string;
  trainerId: number;
  gender: number;
  nameBytes: string;
  playerName: string;
};
export function parseSaveIdentity(value: unknown, profile?: string): SaveIdentity | undefined {
  if (value == null) return undefined;
  const v = value as SaveIdentity;
  if (
    v.version !== 1 ||
    typeof v.profile !== 'string' ||
    !/^[a-z0-9-]{1,64}$/.test(v.profile) ||
    (profile !== undefined && v.profile !== profile) ||
    !Number.isInteger(v.trainerId) ||
    v.trainerId < 0 ||
    v.trainerId > 0xffffffff ||
    ![0, 1].includes(v.gender) ||
    typeof v.nameBytes !== 'string' ||
    !/^[0-9a-f]{16}$/.test(v.nameBytes) ||
    typeof v.playerName !== 'string' ||
    !v.playerName.trim() ||
    v.playerName.length > 32 ||
    v.key !==
      `rnb:v1:${v.profile}:${v.trainerId.toString(16).padStart(8, '0')}:${v.gender}:${v.nameBytes}`
  )
    throw new Error('Invalid persistent save identity');
  const bytes = v.nameBytes.match(/../g)!.map((x) => parseInt(x, 16)),
    end = bytes.indexOf(255);
  if (
    end < 1 ||
    bytes.slice(0, end).some((x) => x >= 240) ||
    bytes.slice(end).some((x) => x !== 255)
  )
    throw new Error('Invalid persistent save name');
  return { ...v };
}
