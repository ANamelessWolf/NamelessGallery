/// People catalog: people (person tags) and phone contacts (synced with Google
/// on Android). Mirrors backend/src/people.
library;

class LinkedContact {
  LinkedContact({required this.id, required this.name, required this.avatarHash});
  factory LinkedContact.fromJson(Map<String, dynamic> j) =>
      LinkedContact(id: j['id'] as String, name: j['name'] as String, avatarHash: j['avatarHash'] as String?);
  final String id;
  final String name;
  final String? avatarHash;
}

class Person {
  Person({
    required this.key,
    required this.name,
    required this.count,
    required this.contact,
    required this.contactMissing,
    required this.renamed,
  });
  factory Person.fromJson(Map<String, dynamic> j) => Person(
    key: j['key'] as String,
    name: j['name'] as String,
    count: (j['count'] as num).toInt(),
    contact: j['contact'] == null ? null : LinkedContact.fromJson(j['contact'] as Map<String, dynamic>),
    contactMissing: j['contactMissing'] as bool? ?? false,
    renamed: j['renamed'] as bool? ?? false,
  );
  final String key;

  /// The name written in the photos.
  final String name;
  final int count;
  final LinkedContact? contact;
  final bool contactMissing;

  /// The Google contact now has another name: offer to rename it in the photos.
  final bool renamed;
}

class PhoneContact {
  PhoneContact({required this.id, required this.name, required this.avatarHash, required this.personKey});
  factory PhoneContact.fromJson(Map<String, dynamic> j) => PhoneContact(
    id: j['id'] as String,
    name: j['name'] as String,
    avatarHash: j['avatarHash'] as String?,
    personKey: j['personKey'] as String?,
  );
  final String id;
  final String name;
  final String? avatarHash;
  final String? personKey;
}

/// What the person picker offers: catalog people first, then contacts that
/// are not people yet. Filtered by a case- and accent-insensitive query.
class PickerEntry {
  PickerEntry.person(Person p) : name = p.name, person = p, contact = null;
  PickerEntry.contact(PhoneContact c) : name = c.name, person = null, contact = c;
  final String name;
  final Person? person;
  final PhoneContact? contact;
}

String foldAccents(String s) {
  const from = 'áàäâãåéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÅÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ';
  const to = 'aaaaaaeeeeiiiiooooouuuuncAAAAAAEEEEIIIIOOOOOUUUUNC';
  final b = StringBuffer();
  for (final ch in s.split('')) {
    final i = from.indexOf(ch);
    b.write(i >= 0 ? to[i] : ch);
  }
  return b.toString().toLowerCase();
}

List<PickerEntry> pickerEntries(List<Person> people, List<PhoneContact> contacts, String query, {Set<String> exclude = const {}}) {
  final q = foldAccents(query.trim());
  bool matches(String name) => q.isEmpty || foldAccents(name).contains(q);
  final excluded = exclude.map((e) => e.toLowerCase()).toSet();
  final names = people.map((p) => p.key).toSet();
  return [
    for (final p in people)
      if (!excluded.contains(p.key) && matches(p.name)) PickerEntry.person(p),
    for (final c in contacts)
      if (c.personKey == null && !names.contains(c.name.toLowerCase()) && !excluded.contains(c.name.toLowerCase()) && matches(c.name))
        PickerEntry.contact(c),
  ];
}
