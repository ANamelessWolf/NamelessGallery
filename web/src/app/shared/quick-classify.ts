import { Changes, Media } from '../core/models';

/**
 * Quick classification from the feed: one click, no preview (each change is
 * still an operation that can be undone in Organize → History).
 */

export interface NameCount {
  name: string;
  count: number;
}

/** GET /categories/:name/suggestions — most used first. */
export interface FolderSuggestions {
  /** Category root: subcategories (move). */
  subcategories: NameCount[];
  /** Subcategory: its collections, the third-level folders named after a tag (move). */
  primaryTags: NameCount[];
  /** Subcategory: people used there (metadata). */
  people: NameCount[];
  /** Subcategory: characters used there (metadata). */
  characters: NameCount[];
  /** Subcategory: secondary tags used there (metadata). */
  tags: NameCount[];
}

export type QuickKind = 'favorite' | 'subcategory' | 'primaryTag' | 'person' | 'character' | 'tag';

export interface QuickAction {
  kind: QuickKind;
  name: string;
}

const same = (a: string | null | undefined, b: string) => (a ?? '').toLowerCase() === b.toLowerCase();
const has = (list: string[], name: string) => list.some((v) => same(v, name));

/** Whether a shortcut is on for this file (clicking it again undoes it). */
export function isActive(m: Media, a: QuickAction): boolean {
  switch (a.kind) {
    case 'favorite':
      return m.favorite;
    case 'subcategory':
      return same(m.subcategory, a.name);
    case 'primaryTag':
      return same(m.primaryTag, a.name);
    case 'person':
      return has(m.people, a.name);
    case 'character':
      return has(m.characters ?? [], a.name);
    case 'tag':
      return has(m.tags, a.name);
  }
}

/** Change request for PATCH /media/bulk. Moves follow the server's folder rules. */
export function quickChanges(m: Media, a: QuickAction): Changes {
  const on = isActive(m, a);
  switch (a.kind) {
    case 'favorite':
      return { favorite: !on };
    case 'subcategory':
      return { placement: { category: m.category, subcategory: on ? null : a.name } };
    case 'primaryTag':
      return { primaryTag: on ? null : a.name };
    case 'person':
      return on ? { removePeople: [a.name] } : { addPeople: [a.name] };
    case 'character':
      return on ? { removeCharacters: [a.name] } : { addCharacters: [a.name] };
    case 'tag':
      return on ? { removeTags: [a.name] } : { addTags: [a.name] };
  }
}

/** Subcategories at the category root; primary tags, people, characters and tags inside a subcategory. */
export function quickActions(m: Media, s: FolderSuggestions | null): QuickAction[] {
  if (!m.category || !s) return [];
  if (!m.subcategory) return s.subcategories.map((x) => ({ kind: 'subcategory', name: x.name }));
  return [
    ...s.primaryTags.map((x) => ({ kind: 'primaryTag' as const, name: x.name })),
    ...s.people.map((x) => ({ kind: 'person' as const, name: x.name })),
    ...(s.characters ?? []).map((x) => ({ kind: 'character' as const, name: x.name })),
    ...s.tags.map((x) => ({ kind: 'tag' as const, name: x.name })),
  ];
}
