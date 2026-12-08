# NamelessGallery web

Angular 22 app (standalone components, signals, zoneless). In production the API serves the build (`dist/web/browser`) on the same port.

```bash
npm install
npm start      # dev server with /api proxied to http://127.0.0.1:3000 (proxy.conf.json)
npm run build
npm test
```

The Angular CLI 22 needs Node ^22.22.2, ^24.15 or >= 26. With an older Node:

```bash
npx -y -p node@24 -c "node node_modules/@angular/cli/bin/ng.js build"
```

Structure: `src/app/core` (API client, auth, viewer state, paged lists), `src/app/shared` (grid, thumbnail, viewer, pipes), `src/app/pages` (feed, profiles, profile, search, settings, pair).
