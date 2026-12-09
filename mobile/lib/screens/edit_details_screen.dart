import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../core/organize.dart';
import '../widgets/character_picker.dart';
import '../widgets/person_picker.dart';
import '../widgets/plan_flow.dart';

/// Edits the tags, people, characters and the category / subcategory (folder)
/// of one file or of a group. A group shows only the names all its files
/// share; the others are left as they are. Pops with `true` when an operation ran.
class EditDetailsScreen extends StatefulWidget {
  EditDetailsScreen({super.key, required MediaItem media}) : items = [media];
  const EditDetailsScreen.group({super.key, required this.items});
  final List<MediaItem> items;

  @override
  State<EditDetailsScreen> createState() => _EditDetailsScreenState();
}

class _EditDetailsScreenState extends State<EditDetailsScreen> {
  late final List<MediaItem> _items = widget.items;
  bool get _isGroup => _items.length > 1;

  // What the files have in common (everything, for a single file).
  late final List<String> _beforeTags = commonNames([for (final m in _items) m.tags]);
  late final List<String> _beforePeople = commonNames([for (final m in _items) m.people]);
  late final List<String> _beforeCharacters = commonNames([for (final m in _items) m.characters]);
  late final _beforeCategory = commonValue([for (final m in _items) m.category]);
  late final _beforeSubcategory = _beforeCategory.mixed
      ? (value: null, mixed: true)
      : commonValue([for (final m in _items) m.subcategory]);
  late final String? _primaryTag = commonValue([for (final m in _items) m.primaryTag]).value;

  late final List<String> _tags = [..._beforeTags];
  late final List<String> _people = [..._beforePeople];
  late final List<String> _characters = [..._beforeCharacters];
  late final _category = TextEditingController(text: _beforeCategory.value ?? '');
  late final _subcategory = TextEditingController(text: _beforeSubcategory.value ?? '');
  final _categoryFocus = FocusNode();
  final _subcategoryFocus = FocusNode();
  TextEditingController? _tagInput;
  FocusNode? _tagFocus;

  List<String> _topics = [];
  List<String> _categories = [];
  List<String> _subcategories = [];
  String? _subcategoriesOf;

  @override
  void initState() {
    super.initState();
    final api = context.read<ApiClient>();
    api.tags().then((t) {
      if (mounted) setState(() => _topics = t.topics.map((e) => e.name).toList());
    }, onError: (_) {});
    api.categories().then((c) {
      if (mounted) setState(() => _categories = c.map((e) => e.name).toList());
    }, onError: (_) {});
    _loadSubcategories();
  }

  @override
  void dispose() {
    _category.dispose();
    _subcategory.dispose();
    _categoryFocus.dispose();
    _subcategoryFocus.dispose();
    super.dispose();
  }

  Future<void> _loadSubcategories() async {
    final name = _category.text.trim();
    if (name == _subcategoriesOf) return;
    _subcategoriesOf = name;
    if (name.isEmpty || !_categories.contains(name) && name != _beforeCategory.value) {
      setState(() => _subcategories = []);
      return;
    }
    try {
      final profile = await context.read<ApiClient>().category(name);
      if (mounted && _subcategoriesOf == name) {
        setState(() => _subcategories = profile.subcategories.map((s) => s.name).whereType<String>().toList());
      }
    } catch (_) {
      // Suggestions only.
    }
  }

  bool _hasTag(String t) => _tags.any((e) => e.toLowerCase() == t.toLowerCase());

  void _addTags(String raw) {
    final values = splitList(raw).where((t) => !_hasTag(t)).toList();
    final invalid = values.where((t) => t.contains(';'));
    if (invalid.isNotEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Tags cannot contain ";"')));
      return;
    }
    setState(() => _tags.addAll(values));
    _tagInput?.clear();
  }

  /// Pickers open over this screen; when they close, Flutter gives focus back
  /// to the last field (the tag box), which opens the keyboard. Keep it closed.
  /// The text fields cannot take focus until the sheet's closing animation is over.
  Future<T?> _withoutFocus<T>(Future<T?> Function() pick) async {
    final fields = [?_tagFocus, _categoryFocus, _subcategoryFocus];
    FocusManager.instance.primaryFocus?.unfocus();
    for (final f in fields) {
      f.canRequestFocus = false;
    }
    try {
      return await pick();
    } finally {
      Future.delayed(const Duration(milliseconds: 500), () {
        if (!mounted) return;
        for (final f in fields) {
          f.canRequestFocus = true;
        }
      });
    }
  }

  Future<void> _addPerson() async {
    final name = await _withoutFocus(() => pickPerson(context, exclude: _people.toSet()));
    if (name == null || !mounted) return;
    if (_people.any((p) => p.toLowerCase() == name.toLowerCase())) return;
    setState(() {
      _people.add(name);
      // A name is a person, a character or a topic tag, never two of them.
      _tags.removeWhere((t) => t.toLowerCase() == name.toLowerCase());
      _characters.removeWhere((c) => c.toLowerCase() == name.toLowerCase());
    });
  }

  Future<void> _addCharacter() async {
    final name = await _withoutFocus(() => pickCharacter(context, exclude: _characters.toSet()));
    if (name == null || !mounted) return;
    if (_characters.any((c) => c.toLowerCase() == name.toLowerCase())) return;
    setState(() {
      _characters.add(name);
      _tags.removeWhere((t) => t.toLowerCase() == name.toLowerCase());
      _people.removeWhere((p) => p.toLowerCase() == name.toLowerCase());
    });
  }

  String? get _categoryError => folderNameProblem(_category.text);
  String? get _subcategoryError {
    if (_category.text.trim().isEmpty && _subcategory.text.trim().isNotEmpty) return 'A subcategory needs a category';
    return folderNameProblem(_subcategory.text);
  }

  Map<String, dynamic>? get _changes => buildChanges(
    beforeTags: _beforeTags,
    afterTags: _tags,
    beforePeople: _beforePeople,
    afterPeople: _people,
    beforeCharacters: _beforeCharacters,
    afterCharacters: _characters,
    // Mixed folders start empty: an empty field keeps each file where it is.
    beforeCategory: _beforeCategory.value,
    beforeSubcategory: _beforeSubcategory.value,
    category: _category.text,
    subcategory: _subcategory.text,
  );

  Future<void> _save() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final pending = _tagInput?.text.trim() ?? '';
    if (pending.isNotEmpty) _addTags(pending);
    final changes = _changes;
    if (changes == null) return;
    final api = context.read<ApiClient>();
    final op = await previewAndApply(
      context,
      request: (dryRun) => api.bulkEdit([for (final m in _items) m.id], changes, dryRun: dryRun),
    );
    // Closes with the result when some files changed; when none did, stays to fix and retry.
    if (op != null && op.changedSome && mounted) Navigator.of(context).pop(op);
  }

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.outline;
    final valid = _categoryError == null && _subcategoryError == null;
    final primary = _primaryTag;
    final mixedFolder = _beforeCategory.mixed || _beforeSubcategory.mixed;
    return Scaffold(
      appBar: AppBar(
        title: Text(_isGroup ? 'Edit ${_items.length} files' : 'Edit details'),
        actions: [TextButton(onPressed: valid && _changes != null ? _save : null, child: const Text('Save'))],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(
            _isGroup
                ? 'Only what all ${_items.length} files share is shown. What you add or remove applies to all of them.'
                : _items.first.name,
            style: TextStyle(color: muted),
          ),
          const SizedBox(height: 16),
          Text('Tags', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final t in _tags)
                InputChip(
                  label: Text('#$t'),
                  avatar: primary != null && t.toLowerCase() == primary.toLowerCase()
                      ? const Icon(Icons.folder_outlined, size: 16)
                      : null,
                  onDeleted: () => setState(() => _tags.remove(t)),
                ),
              if (_tags.isEmpty) Text('No tags', style: TextStyle(color: muted)),
            ],
          ),
          const SizedBox(height: 8),
          Autocomplete<String>(
            optionsBuilder: (value) {
              final q = value.text.trim().toLowerCase();
              if (q.isEmpty) return const [];
              return _topics.where((t) => t.toLowerCase().contains(q) && !_hasTag(t)).take(8);
            },
            onSelected: _addTags,
            fieldViewBuilder: (context, controller, focus, onSubmit) {
              _tagInput = controller;
              _tagFocus = focus;
              return TextField(
                controller: controller,
                focusNode: focus,
                textInputAction: TextInputAction.done,
                decoration: InputDecoration(
                  labelText: 'Add tags',
                  helperText: 'Separate several with commas',
                  suffixIcon: IconButton(icon: const Icon(Icons.add), onPressed: () => _addTags(controller.text)),
                ),
                onSubmitted: _addTags,
              );
            },
          ),
          if (primary != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                _isGroup
                    ? '"$primary" names the folder of these files; removing it moves them up to their subcategory.'
                    : '"$primary" names the folder of this file; removing it moves the file up to its subcategory.',
                style: TextStyle(color: muted, fontSize: 12),
              ),
            ),
          const SizedBox(height: 24),
          Text('People', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final p in _people)
                InputChip(
                  avatar: const Icon(Icons.person_outline, size: 16),
                  label: Text(p),
                  onDeleted: () => setState(() => _people.remove(p)),
                ),
              ActionChip(
                avatar: const Icon(Icons.person_add_alt, size: 16),
                label: const Text('Add person'),
                onPressed: _addPerson,
              ),
            ],
          ),
          const SizedBox(height: 24),
          Text('Characters', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final c in _characters)
                InputChip(
                  avatar: const Icon(Icons.theater_comedy_outlined, size: 16),
                  label: Text(c),
                  onDeleted: () => setState(() => _characters.remove(c)),
                ),
              ActionChip(
                avatar: const Icon(Icons.add, size: 16),
                label: const Text('Add character'),
                onPressed: _addCharacter,
              ),
            ],
          ),
          const SizedBox(height: 24),
          Text('Folder', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          _suggestField(
            controller: _category,
            focus: _categoryFocus,
            label: _beforeCategory.mixed ? 'Category (mixed)' : 'Category',
            options: () => _categories,
            error: _categoryError,
            onChanged: () {
              _loadSubcategories();
            },
          ),
          const SizedBox(height: 12),
          _suggestField(
            controller: _subcategory,
            focus: _subcategoryFocus,
            label: _beforeSubcategory.mixed ? 'Subcategory (mixed)' : 'Subcategory',
            options: () => _subcategories,
            error: _subcategoryError,
            enabled: _category.text.trim().isNotEmpty,
          ),
          const SizedBox(height: 8),
          Text(
            mixedFolder
                ? 'The files are in different folders: an empty field keeps each one where it is. '
                      'Filling it in moves all of them to Category/Subcategory${primary != null ? '/$primary' : ''}. '
                      'You will see a preview first.'
                : 'Changing them moves the ${_isGroup ? 'files' : 'file'} to '
                      'Category/Subcategory${primary != null ? '/$primary' : ''}. '
                      'An empty category moves ${_isGroup ? 'them' : 'it'} to the unsorted folder. You will see a preview first.',
            style: TextStyle(color: muted, fontSize: 12),
          ),
        ],
      ),
    );
  }

  Widget _suggestField({
    required TextEditingController controller,
    required FocusNode focus,
    required String label,
    required List<String> Function() options,
    String? error,
    bool enabled = true,
    VoidCallback? onChanged,
  }) {
    return RawAutocomplete<String>(
      textEditingController: controller,
      focusNode: focus,
      optionsBuilder: (value) {
        final q = value.text.trim().toLowerCase();
        return options().where((o) => o.toLowerCase().contains(q) && o != value.text).take(8);
      },
      onSelected: (v) {
        controller.text = v;
        setState(() {});
        onChanged?.call();
      },
      fieldViewBuilder: (context, c, fieldFocus, _) => TextField(
        controller: c,
        focusNode: fieldFocus,
        enabled: enabled,
        decoration: InputDecoration(
          labelText: label,
          errorText: error,
          suffixIcon: c.text.isEmpty
              ? null
              : IconButton(
                  icon: const Icon(Icons.clear),
                  onPressed: () {
                    c.clear();
                    setState(() {});
                    onChanged?.call();
                  },
                ),
        ),
        onChanged: (_) {
          setState(() {});
          onChanged?.call();
        },
      ),
      optionsViewBuilder: (context, onSelected, opts) => Align(
        alignment: Alignment.topLeft,
        child: Material(
          elevation: 4,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 240, maxWidth: 360),
            child: ListView(
              padding: EdgeInsets.zero,
              shrinkWrap: true,
              children: [for (final o in opts) ListTile(dense: true, title: Text(o), onTap: () => onSelected(o))],
            ),
          ),
        ),
      ),
    );
  }
}
