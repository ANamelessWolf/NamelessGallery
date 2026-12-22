import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/organize.dart';

void main() {
  test('group edits see only what every file shares', () {
    expect(
      commonNames([
        ['cosplay', 'Night'],
        ['Cosplay', 'day'],
      ]),
      ['cosplay'],
    );
    expect(
      commonNames([
        ['Ranma'],
        ['Akane'],
      ]),
      isEmpty,
    );
    expect(commonNames([['a', 'A', 'b']]), ['a', 'b']);
    expect(commonValue(['Cosplay', 'Cosplay']), (value: 'Cosplay', mixed: false));
    expect(commonValue(['Cosplay', 'Anime']), (value: null, mixed: true));
    // Adding a character to a group with different ones only adds it.
    expect(
      buildChanges(
        beforeTags: commonNames([['cosplay'], ['cosplay']]),
        afterTags: ['cosplay'],
        beforeCharacters: commonNames([['Ranma'], ['Akane']]),
        afterCharacters: ['Ryoga'],
        beforeCategory: null,
        beforeSubcategory: null,
        category: '',
        subcategory: '',
      ),
      {
        'addCharacters': ['Ryoga'],
      },
    );
  });

  test('a partial operation lists the files that failed', () {
    final op = OperationState.fromJson({
      'status': 'partial',
      'steps': [
        {'mediaId': 'a', 'name': 'a.jpg', 'status': 'done'},
        {'mediaId': 'b', 'name': 'b.png', 'status': 'failed', 'error': 'Not a valid PNG - /media/Main/b.png'},
        {'mediaId': 'c', 'name': 'c.jpg', 'status': 'done'},
      ],
    });
    expect(op.ok, isFalse);
    expect(op.changedSome, isTrue);
    expect(op.steps, 3);
    expect(op.failedIds, {'b'});
    expect(op.failures.single.name, 'b.png');
    expect(OperationState.fromJson({'status': 'failed', 'steps': []}).changedSome, isFalse);
  });

  group('buildChanges', () {
    Map<String, dynamic>? changes({
      List<String> before = const ['Beach', 'Sunset'],
      List<String> after = const ['Beach', 'Sunset'],
      String category = 'Camera',
      String subcategory = 'Travels',
    }) => buildChanges(
      beforeTags: before,
      afterTags: after,
      beforeCategory: 'Camera',
      beforeSubcategory: 'Travels',
      category: category,
      subcategory: subcategory,
    );

    test('sends the collection only when asked, and only inside a subcategory', () {
      Map<String, dynamic>? withCollection(String subcategory, String? name) => buildChanges(
        beforeTags: const [],
        afterTags: const [],
        beforeCategory: 'Camera',
        beforeSubcategory: 'Travels',
        category: 'Camera',
        subcategory: subcategory,
        setCollection: true,
        collection: name,
      );
      expect(withCollection('Travels', 'Cusco'), {'primaryTag': 'Cusco'});
      expect(withCollection('Travels', null), {'primaryTag': null});
      expect(withCollection('', 'Cusco'), {
        'placement': {'category': 'Camera', 'subcategory': null},
      });
    });

    test('returns null when nothing changes', () {
      expect(changes(), isNull);
      expect(changes(after: ['beach', 'SUNSET']), isNull);
    });

    test('diffs tags case-insensitively', () {
      expect(changes(after: ['Beach', 'Friends']), {
        'addTags': ['Friends'],
        'removeTags': ['Sunset'],
      });
    });

    test('moves to a new category / subcategory', () {
      expect(changes(category: ' Drawings ', subcategory: 'Anime'), {
        'placement': {'category': 'Drawings', 'subcategory': 'Anime'},
      });
      expect(changes(subcategory: ''), {
        'placement': {'category': 'Camera', 'subcategory': null},
      });
    });

    test('adds and removes people', () {
      final c = buildChanges(
        beforeTags: const [],
        afterTags: const [],
        beforePeople: const ['Ana', 'Beto'],
        afterPeople: const ['ana', 'Carla'],
        beforeCategory: null,
        beforeSubcategory: null,
        category: '',
        subcategory: '',
      );
      expect(c, {
        'addPeople': ['Carla'],
        'removePeople': ['Beto'],
      });
    });

    test('adds and removes characters', () {
      final c = buildChanges(
        beforeTags: const [],
        afterTags: const [],
        beforeCharacters: const ['Rei Ayanami'],
        afterCharacters: const ['Asuka Langley'],
        beforeCategory: null,
        beforeSubcategory: null,
        category: '',
        subcategory: '',
      );
      expect(c, {
        'addCharacters': ['Asuka Langley'],
        'removeCharacters': ['Rei Ayanami'],
      });
    });

    test('an empty category means the unsorted folder and drops the subcategory', () {
      expect(changes(category: '', subcategory: 'Travels'), {
        'placement': {'category': null, 'subcategory': null},
      });
    });
  });

  test('folder names follow the server rules', () {
    expect(folderNameProblem('Travels 2024'), isNull);
    expect(folderNameProblem(''), isNull);
    expect(folderNameProblem('a/b'), isNotNull);
    expect(folderNameProblem('Trips.'), isNotNull);
    expect(folderNameProblem('..'), isNotNull);
  });

  group('photo editor', () {
    test('output size keeps the ratio and never enlarges', () {
      expect(outputSize(3000, 2000, ResizeMode.width, 1200), (width: 1200, height: 800));
      expect(outputSize(3000, 2000, ResizeMode.height, 500), (width: 750, height: 500));
      expect(outputSize(3000, 2000, ResizeMode.longSide, 1500), (width: 1500, height: 1000));
      expect(outputSize(3000, 2000, ResizeMode.percent, 25), (width: 750, height: 500));
      expect(outputSize(3000, 2000, ResizeMode.width, 9000), (width: 3000, height: 2000));
      expect(outputSize(3000, 2000, ResizeMode.none, 10), (width: 3000, height: 2000));
    });

    test('builds the edit request', () {
      expect(buildEditRequest(CropRect.full, ResizeMode.none, 0), isNull);
      expect(buildEditRequest(CropRect.full, ResizeMode.width, 1080), {
        'resize': {'width': 1080},
      });
      expect(buildEditRequest(CropRect.full, ResizeMode.height, 8), {
        'resize': {'height': 16},
      });
      final req = buildEditRequest(const CropRect(0.1, 0.2, 0.5, 0.5), ResizeMode.none, 0)!;
      expect(req['crop'], {'x': 0.1, 'y': 0.2, 'width': 0.5, 'height': 0.5});
      expect(req.containsKey('resize'), isFalse);
    });

    test('fits an aspect ratio and keeps it while resizing', () {
      final square = fitAspect(1, 2000, 1000);
      expect(square.h, 1);
      expect(cropPixelSize(square, 2000, 1000), (width: 1000, height: 1000));

      final dragged = resizeCrop(square, CropHandle.se, 0.6, 0.5, 1, 2000, 1000);
      final px = cropPixelSize(dragged, 2000, 1000);
      expect(px.width, px.height);
      expect(dragged.x, square.x);
      expect(dragged.y, square.y);
    });

    test('moves inside the photo', () {
      final moved = moveCrop(const CropRect(0.5, 0.5, 0.4, 0.4), 0.5, -1);
      expect(moved, const CropRect(0.6, 0, 0.4, 0.4));
    });
  });
}
