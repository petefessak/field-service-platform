/** Drops blank fields so optional server fields are left out rather than sent as "". */
export function compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === '' || v === null || v === undefined) continue;
    out[k] = typeof v === 'string' ? v.trim() : v;
  }
  return out as Partial<T>;
}

/** A whole number from a text box, or undefined when blank. */
export const intOrUndef = (v: string) => (v.trim() === '' ? undefined : Number(v.trim()));

/** For updates: trims text and turns blank fields into null so the server clears them. */
export function blanksToNull<T extends Record<string, unknown>>(obj: T): { [K in keyof T]: T[K] | null } {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null;
  return out as { [K in keyof T]: T[K] | null };
}
