import { Routes } from '@angular/router';
import { pairedGuard } from './core/auth.guard';
import { Shell } from './layout/shell';

export const routes: Routes = [
  { path: 'pair', loadComponent: () => import('./pages/pair').then((m) => m.Pair), title: 'Pair · NamelessGallery' },
  {
    path: '',
    component: Shell,
    canActivate: [pairedGuard],
    children: [
      { path: '', loadComponent: () => import('./pages/feed').then((m) => m.Feed), title: 'NamelessGallery' },
      { path: 'profiles', loadComponent: () => import('./pages/profiles').then((m) => m.Profiles), title: 'Profiles' },
      { path: 'p/:name', loadComponent: () => import('./pages/profile').then((m) => m.Profile), title: 'Profile' },
      { path: 'search', loadComponent: () => import('./pages/search').then((m) => m.Search), title: 'Search' },
      { path: 'map', loadComponent: () => import('./pages/map').then((m) => m.MapPage), title: 'Map' },
      { path: 'organize', loadComponent: () => import('./pages/organize').then((m) => m.Organize), title: 'Organize' },
      { path: 'settings', loadComponent: () => import('./pages/settings').then((m) => m.Settings), title: 'Settings' },
    ],
  },
  { path: '**', redirectTo: '' },
];
