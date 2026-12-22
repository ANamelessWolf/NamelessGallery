import { Changes } from '../core/models';

export type Mode3 = 'keep' | 'set' | 'clear';

/** Form state of the bulk edit dialog. "keep" leaves a field untouched. */
export interface BulkForm {
  addTags: string;
  removeTags: string;
  addPeople: string;
  removePeople: string;
  addCharacters: string;
  removeCharacters: string;
  /**
   * Collection (third folder level, always a tag or character): "keep", "clear"
   * (stay in the subcategory), "new" (collectionValue) or "c:<name>" (an existing one).
   */
  collection: string;
  collectionValue: string;
  move: boolean;
  category: string;
  subcategory: string;
  description: Mode3;
  descriptionValue: string;
  favorite: 'keep' | 'yes' | 'no';
  date: 'keep' | 'set' | 'shift';
  dateLocal: string;
  dateOffset: string;
  shiftHours: number;
  shiftMinutes: number;
  location: Mode3;
  locationValue: string;
}

export function emptyBulkForm(offset = browserOffset()): BulkForm {
  return {
    addTags: '',
    removeTags: '',
    addPeople: '',
    removePeople: '',
    addCharacters: '',
    removeCharacters: '',
    collection: 'keep',
    collectionValue: '',
    move: false,
    category: '',
    subcategory: '',
    description: 'keep',
    descriptionValue: '',
    favorite: 'keep',
    date: 'keep',
    dateLocal: '',
    dateOffset: offset,
    shiftHours: 0,
    shiftMinutes: 0,
    location: 'keep',
    locationValue: '',
  };
}

/** The browser's current UTC offset as "+HH:MM". */
export function browserOffset(date = new Date()): string {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** "a, b ,c" -> ["a","b","c"] */
export function splitList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Accepts "19.43, -99.13" (as copied from most map apps). */
export function parseLatLng(value: string): { lat: number; lng: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** The collection the form moves the files into, or null. */
export function collectionName(form: Pick<BulkForm, 'collection' | 'collectionValue'>): string | null {
  if (form.collection.startsWith('c:')) return form.collection.slice(2);
  if (form.collection === 'new') return form.collectionValue.trim() || null;
  return null;
}

/** Turns the form into an API change request, or the list of problems. */
export function buildChanges(form: BulkForm): { changes: Changes; errors: string[] } {
  const changes: Changes = {};
  const errors: string[] = [];
  const lists: Array<[keyof Changes, string]> = [
    ['addTags', form.addTags],
    ['removeTags', form.removeTags],
    ['addPeople', form.addPeople],
    ['removePeople', form.removePeople],
    ['addCharacters', form.addCharacters],
    ['removeCharacters', form.removeCharacters],
  ];
  for (const [key, raw] of lists) {
    const values = splitList(raw);
    if (values.some((v) => v.includes(';'))) errors.push('Tags cannot contain ";"');
    if (values.length) (changes as Record<string, unknown>)[key] = values;
  }

  const collection = collectionName(form);
  if (form.collection === 'new' && !collection) errors.push('Pick or type the tag that names the collection');
  else if (collection) {
    if (collection.includes(';')) errors.push('Tags cannot contain ";"');
    changes.primaryTag = collection;
  } else if (form.collection === 'clear') {
    changes.primaryTag = null;
  }

  if (form.move) {
    const category = form.category.trim();
    const subcategory = form.subcategory.trim();
    if (!category && subcategory) errors.push('A subcategory needs a category');
    if (collection && !subcategory) errors.push('A collection needs a category and a subcategory');
    changes.placement = { category: category || null, subcategory: category ? subcategory || null : null };
  }

  if (form.description === 'set') changes.description = form.descriptionValue.trim() || null;
  else if (form.description === 'clear') changes.description = null;

  if (form.favorite !== 'keep') changes.favorite = form.favorite === 'yes';

  if (form.date === 'set') {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(form.dateLocal)) errors.push('Pick a date and time');
    else if (!/^[+-]\d{2}:\d{2}$/.test(form.dateOffset)) errors.push('The UTC offset looks like -06:00');
    else changes.takenAt = { local: form.dateLocal, offset: form.dateOffset };
  } else if (form.date === 'shift') {
    const minutes = Math.round((Number(form.shiftHours) || 0) * 60 + (Number(form.shiftMinutes) || 0));
    if (!minutes) errors.push('Enter how much to shift the time');
    else changes.shiftMinutes = minutes;
  }

  if (form.location === 'set') {
    const loc = parseLatLng(form.locationValue);
    if (!loc) errors.push('Location must be "latitude, longitude"');
    else changes.location = loc;
  } else if (form.location === 'clear') {
    changes.location = null;
  }

  if (!errors.length && !Object.keys(changes).length) errors.push('Nothing to change');
  return { changes, errors };
}
