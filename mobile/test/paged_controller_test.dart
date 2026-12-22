import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/media_events.dart';
import 'package:nameless_gallery/core/models.dart';
import 'package:nameless_gallery/core/paged_controller.dart';

MediaItem item(String id) => MediaItem.fromJson({
  'id': id,
  'type': 'image',
  'root': 'Main',
  'path': '$id.jpg',
  'name': '$id.jpg',
  'thumbs': {'small': '/s', 'medium': '/m', 'large': '/l'},
  'fileUrl': '/f',
});

void main() {
  test('every open list drops files deleted anywhere, and repaints', () async {
    final feed = PagedController<MediaItem>((_) async => PageResult([item('a'), item('b'), item('c')], null));
    final album = PagedController<MediaItem>((_) async => PageResult([item('b'), item('d')], null));
    await feed.loadMore();
    await album.loadMore();
    var repaints = 0;
    feed.addListener(() => repaints++);

    announceDeleted(['b']);
    expect(feed.items.map((m) => m.id), ['a', 'c']);
    expect(album.items.map((m) => m.id), ['d']);
    expect(repaints, 1);

    // The viewer shares the list and removes the file itself first: still a repaint.
    feed.items.removeWhere((m) => m.id == 'a');
    announceDeleted(['a']);
    expect(repaints, 2);

    feed.dispose();
    album.dispose();
  });
}
