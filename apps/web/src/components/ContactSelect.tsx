'use client';

import type { Contact } from './Contacts';

/**
 * Picks a ticket's site contact from the account's contacts: people who cover the chosen site first,
 * then account-wide contacts, then everyone else on the account. One record per person, never a copy.
 */
export function ContactSelect({
  contacts,
  siteId,
  regionalManagerId,
  directorOfOperationsId,
  value,
  onChange,
  disabled,
}: {
  contacts: Contact[];
  siteId: string | null;
  /** The site's regional manager and director of operations count as its contacts. */
  regionalManagerId?: string | null;
  directorOfOperationsId?: string | null;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const active = contacts.filter((c) => c.active || c.id === value);
  const atSite = siteId ? active.filter((c) => c.sites.some((s) => s.id === siteId) || c.id === regionalManagerId || c.id === directorOfOperationsId) : [];
  const accountWide = active.filter((c) => c.sites.length === 0 && !atSite.includes(c));
  const others = active.filter((c) => !atSite.includes(c) && !accountWide.includes(c));
  const role = (c: Contact) => (c.id === regionalManagerId ? 'Regional manager' : c.id === directorOfOperationsId ? 'Director of operations' : c.title);
  const label = (c: Contact) => [c.name, role(c), c.phone].filter(Boolean).join(' · ');
  const group = (name: string, list: Contact[]) =>
    list.length > 0 && (
      <optgroup label={name}>
        {list.map((c) => (
          <option key={c.id} value={c.id}>{label(c)}</option>
        ))}
      </optgroup>
    );
  return (
    <select aria-label="Site contact" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      <option value="">{active.length ? 'No contact' : 'No contacts on this account'}</option>
      {group('At this site', atSite)}
      {group('Whole account', accountWide)}
      {group('Other sites', others)}
    </select>
  );
}

/** The contact to suggest for a site: someone who covers it, else its regional manager, else the account's primary contact. */
export function suggestContact(contacts: Contact[], siteId: string | null, regionalManagerId?: string | null): string {
  const active = contacts.filter((c) => c.active);
  const atSite = siteId ? active.find((c) => c.sites.some((s) => s.id === siteId)) : undefined;
  const manager = regionalManagerId ? active.find((c) => c.id === regionalManagerId) : undefined;
  return (atSite ?? manager ?? active.find((c) => c.isPrimary))?.id ?? '';
}
