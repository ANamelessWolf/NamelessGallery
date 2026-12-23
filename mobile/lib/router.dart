import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'core/home_signal.dart';
import 'core/session.dart';
import 'core/theme.dart';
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
    (Icons.photo_album_outlined, Icons.photo_album, 'Albums'),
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
      bottomNavigationBar: _HudNavBar(selected: shell.currentIndex, onSelect: _go, destinations: _destinations),
    );
  }
}

/// Bottom bar of the archive-terminal look: icon and label per tab, the
/// current one orange with a bar under it.
class _HudNavBar extends StatelessWidget {
  const _HudNavBar({required this.selected, required this.onSelect, required this.destinations});
  final int selected;
  final ValueChanged<int> onSelect;
  final List<(IconData, IconData, String)> destinations;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: Hud.surface,
        border: Border(top: BorderSide(color: Hud.border)),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 64,
          child: Row(
            children: [
              for (final (i, (icon, selectedIcon, label)) in destinations.indexed)
                Expanded(
                  child: Semantics(
                    selected: i == selected,
                    button: true,
                    child: InkWell(
                      onTap: () => onSelect(i),
                      child: _NavItem(icon: i == selected ? selectedIcon : icon, label: label, active: i == selected),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({required this.icon, required this.label, required this.active});
  final IconData icon;
  final String label;
  final bool active;

  @override
  Widget build(BuildContext context) {
    final color = active ? Hud.accent : Hud.muted;
    return Stack(
      children: [
        Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, color: color, size: 24),
              const SizedBox(height: 3),
              Text(
                label.toUpperCase(),
                style: TextStyle(
                  fontFamily: Hud.titleFont,
                  fontWeight: FontWeight.w600,
                  fontSize: 12.5,
                  letterSpacing: 1.2,
                  color: color,
                ),
              ),
            ],
          ),
        ),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: Center(
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              width: active ? 44 : 0,
              height: 3,
              color: Hud.accent,
            ),
          ),
        ),
      ],
    );
  }
}
