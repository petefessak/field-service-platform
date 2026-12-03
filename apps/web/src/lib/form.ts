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
