import { Account, Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;
type Address = Pick<Account, 'address1' | 'address2' | 'city' | 'state' | 'zip'>;

const ADDRESS_KEYS = ['address1', 'address2', 'city', 'state', 'zip'] as const;
const addressOf = (a: Address) => Object.fromEntries(ADDRESS_KEYS.map((k) => [k, a[k] ?? null])) as Address;
const sameAddress = (a: Address, b: Address) => ADDRESS_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));
export const hasAddress = (a: Partial<Address>) => ADDRESS_KEYS.some((k) => !!a[k]);

/**
 * Accounts with no sites get a "Main" site from the account's address (Peter, 4 Dec 2026),
 * so every ticket has a service address, geofence and nearest-tech routing.
 * Returns the account's site to use when a ticket gives none: the Main site it just made,
 * or its only active site. Null when it has several sites and the dispatcher must choose.
 */
export async function ensureMainSite(tx: Tx, account: Account & Address): Promise<string | null> {
  const sites = await tx.site.findMany({ where: { accountId: account.id }, select: { id: true, active: true } });
  if (sites.length === 0) {
    const site = await tx.site.create({ data: { accountId: account.id, name: 'Main', isMain: true, ...addressOf(account) } });
    return site.id;
  }
  const active = sites.filter((s) => s.active);
  return active.length === 1 ? active[0].id : null;
}

/** When the account's address changes, the Main site follows if it still had the old address. */
export async function syncMainSiteAddress(tx: Tx, before: Address, after: Address & { id: string }) {
  if (sameAddress(before, after)) return;
  const main = await tx.site.findFirst({ where: { accountId: after.id, isMain: true } });
  if (main && sameAddress(main, before)) await tx.site.update({ where: { id: main.id }, data: addressOf(after) });
}
