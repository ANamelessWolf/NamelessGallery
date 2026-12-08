/**
 * Pure rules of the people catalog: people are person tags, optionally linked
 * to a phone contact (Android contacts are synced with Google). No I/O here.
 */

export interface PersonRecord {
  key: string;
  name: string;
  contactId: string | null;
}

export interface ContactRecord {
  contactId: string;
  name: string;
  avatarHash: string | null;
}

export interface PersonDto {
  key: string;
  name: string;
  /** Files where the person appears. */
  count: number;
  contact: { id: string; name: string; avatarHash: string | null } | null;
  /** Linked, but the contact no longer exists on the phone. */
  contactMissing: boolean;
  /** The contact's name differs from the name written in the photos: offer a rename. */
  renamed: boolean;
}

export interface ContactDto {
  id: string;
  name: string;
  avatarHash: string | null;
  /** Person linked to this contact, if any. */
  personKey: string | null;
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Links people without a contact to the contact with exactly the same name,
 * when exactly one contact has it and nobody else is linked to it.
 * Returns person key -> contact id.
 */
export function autoLinks(people: PersonRecord[], contacts: ContactRecord[]): Map<string, string> {
  const taken = new Set(people.map((p) => p.contactId).filter((id): id is string => !!id));
  const byName = new Map<string, ContactRecord[]>();
  for (const c of contacts) {
    const k = norm(c.name);
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const links = new Map<string, string>();
  for (const p of people) {
    if (p.contactId) continue;
    const matches = byName.get(norm(p.name)) ?? [];
    if (matches.length !== 1) continue;
    const id = matches[0].contactId;
    if (taken.has(id)) continue;
    taken.add(id);
    links.set(p.key, id);
  }
  return links;
}

export function toPeopleDtos(people: PersonRecord[], contacts: ContactRecord[], counts: Map<string, number>): PersonDto[] {
  const byId = new Map(contacts.map((c) => [c.contactId, c]));
  return people
    .map((p) => {
      const c = p.contactId ? byId.get(p.contactId) : undefined;
      return {
        key: p.key,
        name: p.name,
        count: counts.get(p.key) ?? 0,
        contact: c ? { id: c.contactId, name: c.name, avatarHash: c.avatarHash } : null,
        contactMissing: !!p.contactId && !c,
        renamed: !!c && c.name.trim() !== p.name,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function toContactDtos(people: PersonRecord[], contacts: ContactRecord[]): ContactDto[] {
  const personOf = new Map(people.filter((p) => p.contactId).map((p) => [p.contactId!, p.key]));
  return contacts
    .map((c) => ({ id: c.contactId, name: c.name, avatarHash: c.avatarHash, personKey: personOf.get(c.contactId) ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
