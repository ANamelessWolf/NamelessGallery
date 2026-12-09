import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'core/home_signal.dart';
import 'core/session.dart';
import 'screens/feed_screen.dart';
import 'screens/map_screen.dart';
import 'screens/people_screen.dart';
import 'screens/profile_screen.dart';
import 'screens/profiles_screen.dart';
import 'screens/search_screen.dart';
import 'screens/settings_screen.dart';
import 'screens/setup_screen.dart';
import 'screens/viewer_screen.dart';

List<String> _csv(String? v) => (v ?? '').split(',').map((s) => s.trim()).where((s) => s.isNotEmpty).toList();

GoRouter buildRouter(Session session) => GoRouter(
  refreshListenable: session,
  redirect: (context, state) {
    final atSetup = state.matchedLocation == '/setup';
    if (!session.isPaired) return atSetup ? null : '/setup';
    return atSetup ? '/' : null;
  },
  routes: [
    GoRoute(path: '/setup', builder: (_, _) => const SetupScreen()),
    StatefulShellRoute.indexedStack(
      builder: (context, state, shell) => HomeShell(shell: shell),
      branches: [
        StatefulShellBranch(
          routes: [GoRoute(path: '/', builder: (_, _) => const FeedScreen())],
        ),
        StatefulShellBranch(
          routes: [GoRoute(path: '/profiles', builder: (_, _) => const ProfilesScreen())],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: '/search',
              builder: (_, state) => SearchScreen(
                initialTags: _csv(state.uri.queryParameters['tags']),
                initialPeople: _csv(state.uri.queryParameters['person']),
                initialCharacters: _csv(state.uri.queryParameters['character']),
              ),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [GoRoute(path: '/map', builder: (_, _) => const MapScreen())],
        ),
        StatefulShellBranch(
          routes: [GoRoute(path: '/settings', builder: (_, _) => const SettingsScreen())],
        ),
      ],
    ),
    GoRoute(
      path: '/p/:name',
      builder: (_, state) => ProfileScreen(name: state.pathParameters['name']!),
    ),
    // Search results opened from a name (feed, viewer, people): pushed over the
    // current screen, so its back button returns there.
    GoRoute(
      path: '/results',
      builder: (_, state) => SearchScreen(
        initialTags: _csv(state.uri.queryParameters['tags']),
        initialPeople: _csv(state.uri.queryParameters['person']),
        initialCharacters: _csv(state.uri.queryParameters['character']),
      ),
    ),
    GoRoute(path: '/people', builder: (_, _) => const PeopleScreen()),
    GoRoute(
      path: '/viewer',
      builder: (_, state) => ViewerScreen(args: state.extra! as ViewerArgs),
    ),
  ],
);

/// Bottom navigation on phones, navigation rail on wide screens (tablet landscape).
class HomeShell extends StatelessWidget {
  const HomeShell({super.key, required this.shell});
  final StatefulNavigationShell shell;

  static const _destinations = [
    (Icons.home_outlined, Icons.home, 'Feed'),
    (Icons.account_circle_outlined, Icons.account_circle, 'Profiles'),
    (Icons.search, Icons.search, 'Search'),
    (Icons.map_outlined, Icons.map, 'Map'),
    (Icons.settings_outlined, Icons.settings, 'Settings'),
  ];

  void _go(int i) {
    shell.goBranch(i, initialLocation: i == shell.currentIndex);
    if (i == 0) homePressed.value++;
  }

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 840;
    if (wide) {
      return Scaffold(
        body: Row(
          children: [
            NavigationRail(
              selectedIndex: shell.currentIndex,
              onDestinationSelected: _go,
              labelType: NavigationRailLabelType.all,
              destinations: [
                for (final (icon, selected, label) in _destinations)
                  NavigationRailDestination(icon: Icon(icon), selectedIcon: Icon(selected), label: Text(label)),
              ],
            ),
            const VerticalDivider(width: 1),
            Expanded(child: shell),
          ],
        ),
      );
    }
    return Scaffold(
      body: shell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: shell.currentIndex,
        onDestinationSelected: _go,
        labelBehavior: NavigationDestinationLabelBehavior.onlyShowSelected,
        destinations: [
          for (final (icon, selected, label) in _destinations)
            NavigationDestination(icon: Icon(icon), selectedIcon: Icon(selected), label: label),
        ],
      ),
    );
  }
}
