import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import 'core/api_client.dart';
import 'core/feed_autoplay.dart';
import 'core/session.dart';
import 'core/theme.dart';
import 'router.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final session = Session();
  await session.load();
  await FeedAutoplayPrefs.load();
  runApp(NamelessGalleryApp(session: session));
}

class NamelessGalleryApp extends StatefulWidget {
  const NamelessGalleryApp({super.key, required this.session});
  final Session session;

  @override
  State<NamelessGalleryApp> createState() => _NamelessGalleryAppState();
}

class _NamelessGalleryAppState extends State<NamelessGalleryApp> {
  late final ApiClient _api = ApiClient(widget.session)..onUnauthorized = widget.session.clear;
  late final GoRouter _router = buildRouter(widget.session);
  final ThemeData _theme = buildTheme();

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider.value(value: widget.session),
        Provider.value(value: _api),
      ],
      child: MaterialApp.router(
        title: 'NamelessGallery',
        debugShowCheckedModeBanner: false,
        theme: _theme,
        routerConfig: _router,
      ),
    );
  }
}
