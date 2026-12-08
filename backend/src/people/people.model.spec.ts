import { autoLinks, toContactDtos, toPeopleDtos, type ContactRecord, type PersonRecord } from './people.model.js';

const contact = (contactId: string, name: string): ContactRecord => ({ contactId, name, avatarHash: null });
const person = (name: string, contactId: string | null = null): PersonRecord => ({ key: name.toLowerCase(), name, contactId });

describe('autoLinks', () => {
  it('links people to the only contact with the same name', () => {
    const links = autoLinks([person('Ana López'), person('Beto')], [contact('1', 'ana  lópez'), contact('2', 'Carla')]);
    expect([...links]).toEqual([['ana lópez', '1']]);
  });

  it('skips ambiguous names, linked people and taken contacts', () => {
    const contacts = [contact('1', 'Ana'), contact('2', 'Ana'), contact('3', 'Beto'), contact('4', 'Carla')];
    const people = [person('Ana'), person('Beto', '9'), person('Carla'), person('Carlita', '4')];
    expect(autoLinks(people, contacts).size).toBe(0);
  });
});

describe('toPeopleDtos', () => {
  it('flags renamed and missing contacts', () => {
    const dtos = toPeopleDtos(
      [person('Ana', '1'), person('Beto', '2'), person('Carla')],
      [contact('1', 'Ana María')],
      new Map([['ana', 3]]),
    );
    expect(dtos.map((d) => [d.name, d.count, d.renamed, d.contactMissing, d.contact?.name ?? null])).toEqual([
      ['Ana', 3, true, false, 'Ana María'],
      ['Beto', 0, false, true, null],
      ['Carla', 0, false, false, null],
    ]);
  });
});

describe('toContactDtos', () => {
  it('marks contacts linked to a person', () => {
    const dtos = toContactDtos([person('Ana', '1')], [contact('2', 'Beto'), contact('1', 'Ana')]);
    expect(dtos).toEqual([
      { id: '1', name: 'Ana', avatarHash: null, personKey: 'ana' },
      { id: '2', name: 'Beto', avatarHash: null, personKey: null },
    ]);
  });
});
