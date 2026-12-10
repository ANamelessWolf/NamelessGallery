/** One row of the metadata table in the viewer's info sheet. */
export interface ExifRow {
  name: string;
  value: string;
}

/** Container paths and ExifTool bookkeeping: not the file's metadata. */
const HIDDEN = new Set(['SourceFile', 'Directory', 'errors', 'warnings', 'ExifToolVersion', 'FilePermissions']);
const MAX_VALUE = 500;

/** Turns ExifTool's tags into property / value rows, in ExifTool's order. */
export function exifTable(raw: Record<string, unknown>): ExifRow[] {
  const rows: ExifRow[] = [];
  for (const [name, value] of Object.entries(raw)) {
    if (HIDDEN.has(name)) continue;
    const text = formatValue(value);
    if (text === '') continue;
    rows.push({ name, value: text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}…` : text });
  }
  return rows;
}

export function formatValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(formatValue).filter((v) => v !== '').join(', ');
  if (typeof value === 'object') {
    // ExifDateTime, ExifDate, ExifTime and BinaryField print themselves.
    const own = (value as { toString?: () => string }).toString;
    if (own && own !== Object.prototype.toString) return own.call(value);
    return JSON.stringify(value);
  }
  return String(value);
}
