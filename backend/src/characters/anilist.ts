/**
 * AniList (https://anilist.co) character search. Public GraphQL API, no key.
 * Only the text typed by the user (or a character id) leaves the server.
 */

export const ANILIST_URL = 'https://graphql.anilist.co';

/** A character as offered in the picker. */
export interface AnilistCharacter {
  id: number;
  name: string;
  nativeName: string | null;
  alternative: string[];
  /** Remote picture (only the server downloads it, and only by id). */
  imageUrl: string | null;
  series: string[];
  favourites: number;
}

const FIELDS = `
  id
  name { full native alternative }
  image { large medium }
  favourites
  media(perPage: 3, sort: [POPULARITY_DESC]) { nodes { title { romaji english } } }
`;

export const SEARCH_QUERY = `query ($search: String) {
  Page(perPage: 10) { characters(search: $search, sort: [SEARCH_MATCH]) { ${FIELDS} } }
}`;

export const BY_ID_QUERY = `query ($id: Int) { Character(id: $id) { ${FIELDS} } }`;

interface RawCharacter {
  id: number;
  name?: { full?: string | null; native?: string | null; alternative?: Array<string | null> | null } | null;
  image?: { large?: string | null; medium?: string | null } | null;
  favourites?: number | null;
  media?: { nodes?: Array<{ title?: { romaji?: string | null; english?: string | null } | null } | null> | null } | null;
}

const clean = (v: string | null | undefined) => (v ?? '').trim() || null;

/** Maps an AniList character; null when it has no usable name. */
export function toAnilistCharacter(raw: RawCharacter): AnilistCharacter | null {
  const name = clean(raw.name?.full);
  if (!name || typeof raw.id !== 'number') return null;
  const series = (raw.media?.nodes ?? [])
    .map((n) => clean(n?.title?.english) ?? clean(n?.title?.romaji))
    .filter((t): t is string => t != null);
  return {
    // ";" separates Windows keywords, so it cannot be part of a tag.
    name: name.replaceAll(';', ','),
    id: raw.id,
    nativeName: clean(raw.name?.native),
    alternative: (raw.name?.alternative ?? []).map(clean).filter((a): a is string => a != null),
    imageUrl: clean(raw.image?.large) ?? clean(raw.image?.medium),
    series: [...new Set(series)],
    favourites: raw.favourites ?? 0,
  };
}

/** Pictures come only from AniList's CDN. */
export function isAnilistImage(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'anilist.co' || u.hostname.endsWith('.anilist.co'));
  } catch {
    return false;
  }
}

/** Small time-limited cache (oldest entries are dropped first). */
export class TtlCache<T> {
  private readonly map = new Map<string, { at: number; value: T }>();
  constructor(
    private readonly ttlMs: number,
    private readonly max: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): T | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (this.now() - hit.at > this.ttlMs) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: T): void {
    this.map.delete(key);
    this.map.set(key, { at: this.now(), value });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}
