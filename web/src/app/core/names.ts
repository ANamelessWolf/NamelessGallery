/**
 * Lists of names (tags, people, characters) in one URL or query value.
 * Separated by commas, or by ";" (with one at the end) when a name has a
 * comma in it, e.g. "Alanis Montes, Sama;". Names never contain ";".
 * The server reads them with the same rule (splitNames in media-query.ts).
 */
export function joinNames(names: readonly string[]): string {
  return names.some((n) => n.includes(',')) ? `${names.join(';')};` : names.join(',');
}

export function splitNames(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(value.includes(';') ? ';' : ',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Splits what someone typed ("Ana, Montes, Sama") on commas, keeping known
 * names that have a comma in them ("Montes, Sama") whole. Longest match wins.
 */
export function splitTyped(text: string, known: readonly string[]): string[] {
  if (text.includes(';')) return splitNames(text);
  const parts = text.split(',').map((s) => s.trim());
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const names = new Map(known.filter((k) => k.includes(',')).map((k) => [norm(k), k]));
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    let taken = 1;
    let value = parts[i];
    for (let j = parts.length; j > i + 1; j--) {
      const match = names.get(norm(parts.slice(i, j).join(', ')));
      if (match) {
        taken = j - i;
        value = match;
        break;
      }
    }
    if (value) out.push(value);
    i += taken - 1;
  }
  return out;
}
