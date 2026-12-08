/**
 * Pure rules that map a file path inside the library to its
 * category / subcategory / primary tag.
 *
 * Library layout (max three folder levels):
 *   <category>/<subcategory>/<primaryTag>/<file>
 *
 * - A file can live at any of the three levels.
 * - Deeper folders are reported, never flattened automatically.
 * - Inbox folders (e.g. "Camera Roll") and the unsorted folder are not categories.
 */

export const MAX_FOLDER_DEPTH = 3;
export const INVALID_FOLDER_CHARS = /[\\/:*?"<>|]/;

export interface LibraryPlacement {
  /** Null when the file sits at the root of the library or in an inbox. */
  category: string | null;
  /** Null when the file sits directly in the category ("No subcategory"). */
  subcategory: string | null;
  /** Tag given by the third folder level, if any. */
  primaryTag: string | null;
  /** Number of folders above the file. */
  depth: number;
  /** True when the file is nested deeper than {@link MAX_FOLDER_DEPTH}. */
  tooDeep: boolean;
  /** True when the first folder is an inbox or the unsorted folder. */
  inbox: boolean;
}

/** Splits a relative POSIX path into its folder parts and file name. */
export function splitRelativePath(relPath: string): { folders: string[]; name: string } {
  const parts = toPosix(relPath).split('/').filter(Boolean);
  const name = parts.pop() ?? '';
  return { folders: parts, name };
}

export function toPosix(path: string): string {
  return path.replace(/\\/g, '/');
}

export function placementFor(
  relPath: string,
  options: { inboxFolders?: string[]; unsortedFolder?: string } = {},
): LibraryPlacement {
  const { folders } = splitRelativePath(relPath);
  const depth = folders.length;
  const nonCategories = new Set(
    [...(options.inboxFolders ?? []), options.unsortedFolder ?? ''].filter(Boolean).map((f) => f.toLowerCase()),
  );
  const inbox = depth > 0 && nonCategories.has(folders[0].toLowerCase());
  if (depth === 0 || inbox) {
    return { category: null, subcategory: null, primaryTag: null, depth, tooDeep: false, inbox };
  }
  return {
    category: folders[0] ?? null,
    subcategory: folders[1] ?? null,
    primaryTag: folders[2] ?? null,
    depth,
    tooDeep: depth > MAX_FOLDER_DEPTH,
    inbox: false,
  };
}

/** Returns the reason a folder name is invalid, or null when it is valid. */
export function validateFolderName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Folder name cannot be empty';
  if (INVALID_FOLDER_CHARS.test(trimmed)) return 'Folder name cannot contain \\ / : * ? " < > |';
  if (trimmed === '.' || trimmed === '..') return 'Invalid folder name';
  if (/[. ]$/.test(name)) return 'Folder name cannot end with a dot or a space';
  return null;
}

/**
 * Builds the relative folder for a placement. The primary tag is only used
 * when both category and subcategory exist (three-level rule).
 */
export function folderFor(category: string | null, subcategory: string | null, primaryTag: string | null): string {
  if (!category) return '';
  const parts = [category];
  if (subcategory) {
    parts.push(subcategory);
    if (primaryTag) parts.push(primaryTag);
  }
  return parts.join('/');
}

/**
 * Orders tags so the folder's primary tag comes first. `dc:subject` is an
 * unordered list, so the folder is the source of truth for the primary tag.
 */
export function orderTags(tags: string[], primaryTag: string | null): string[] {
  const unique = dedupeCaseInsensitive(tags);
  if (!primaryTag) return unique;
  const rest = unique.filter((t) => t.toLowerCase() !== primaryTag.toLowerCase());
  return [primaryTag, ...rest];
}

export function dedupeCaseInsensitive(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = raw.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/** The folder tag, unless it names a person (people are never the primary tag). */
export function primaryTagFor(folderTag: string | null, people: string[], personKeys: Set<string>): string | null {
  if (!folderTag) return null;
  const key = folderTag.toLowerCase();
  if (personKeys.has(key) || people.some((p) => p.toLowerCase() === key)) return null;
  return folderTag;
}
