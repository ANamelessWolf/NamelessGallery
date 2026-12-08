import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/contacts_sync.dart';
import 'package:nameless_gallery/core/people.dart';

Person person(String name, {String? contactId}) => Person(
  key: name.toLowerCase(),
  name: name,
  count: 1,
  contact: contactId == null ? null : LinkedContact(id: contactId, name: name, avatarHash: null),
  contactMissing: false,
  renamed: false,
);

PhoneContact contact(String id, String name, {String? personKey}) =>
    PhoneContact(id: id, name: name, avatarHash: null, personKey: personKey);

void main() {
  test('picker lists people first, then contacts that are not people yet', () {
    final entries = pickerEntries(
      [person('José', contactId: '1'), person('Beto')],
      [contact('1', 'José', personKey: 'josé'), contact('2', 'Beto'), contact('3', 'Ana')],
      '',
    );
    expect(entries.map((e) => '${e.person != null ? 'p' : 'c'}:${e.name}'), ['p:José', 'p:Beto', 'c:Ana']);
  });

  test('picker search ignores case and accents and excludes chosen people', () {
    final people = [person('José'), person('Joaquín')];
    final contacts = [contact('3', 'Josefina')];
    expect(pickerEntries(people, contacts, 'jose').map((e) => e.name), ['José', 'Josefina']);
    expect(pickerEntries(people, contacts, 'JO', exclude: {'José'}).map((e) => e.name), ['Joaquín', 'Josefina']);
  });

  test('avatar fingerprint changes with the bytes', () {
    expect(ContactsSync.fingerprint([1, 2, 3]), isNot(ContactsSync.fingerprint([1, 2, 4])));
    expect(ContactsSync.fingerprint([1, 2, 3]), ContactsSync.fingerprint([1, 2, 3]));
  });
}
