# james-website

Source for [jamesfishergeo.com](https://jamesfishergeo.com), the personal site of James A. Fisher.

Built with **React 19**, **TypeScript 6** and **Vite**. It's deployed to GitHub Pages.

## Getting started

Requires Node.js 20+ (developed on Node 24).

```sh
npm install
npm run dev        # http://localhost:3000
```

## Scripts

| Command                                  | What it does                           |
| ---------------------------------------- | -------------------------------------- |
| `npm run dev`                            | Start the Vite dev server on port 3000 |
| `npm run build`                          | Type-check and build to `dist/`        |
| `npm run preview`                        | Serve the production build locally     |
| `npm run test`                           | Run Vitest in watch mode               |
| `npm run test -- --run path/to/file.tsx` | Run one test file once                 |
| `npm run typecheck`                      | `tsc --noEmit` across the project      |
| `npm run lint`                           | ESLint plus a Prettier check           |
| `npm run lint:fix`                       | Auto-fix lint and formatting issues    |

Run `npm run typecheck && npm run lint` before committing.

## Project layout

```
index.html              Vite entry (fonts, favicon)
public/                 Static files copied as-is (CNAME, favicon.ico)
src/
  main.tsx              App bootstrap: styles + BrowserRouter
  App.tsx               Route table
  styles/               tokens.css (design tokens) and base.css (global styles)
  pages/                Route-level pages: Home (the globe), Resume, Contact, NotFound
  components/
    layout/             SiteLayout (nav + main)
    ui/                 Button, NavBar, ...
    viewer/             3-D globe and scan viewer
  test/                 Vitest setup and helpers (renderWithRouter)
```

## Routes

| Path       | Page                                               |
| ---------- | -------------------------------------------------- |
| `/`        | 3-D Journal: a globe with a pin per scan (landing) |
| `/journal` | Redirects to `/`                                   |
| `/resume`  | Resume                                             |
| `/contact` | Contact                                            |

## Walking in a scan

Visitors explore a scan on foot if its entry in `src/pages/journalTilesets.tsx` has a `mesh`: the address of a small voxel grid file. To make one from a voxel mesh (a GLB of equal, axis-aligned cubes, Y up, in the scan's local frame):

```sh
node scripts/build-voxel-grid.mjs model_voxels.glb public/voxels/my_scan.voxels
```

Then set `mesh: '/voxels/my_scan.voxels'`. Export the mesh from the same version of the scan as its tiles: if the splats are scaled, turned or moved afterwards, make the grid again and update the entry's `camera`.

## Design

All UI follows [DESIGN.md](./DESIGN.md). It covers tokens, typography, layout, the 3-D viewer and motion rules. Components only use the CSS variables from `src/styles/tokens.css`. Styles are CSS Modules, kept next to each component.

## Deployment

Every push to `main` triggers `.github/workflows/node.js.yml`. It builds the site, copies `dist/index.html` to `dist/404.html`, and publishes `dist/` to GitHub Pages. The `404.html` copy is the fallback that lets client-side routes such as `/resume` load directly. The custom domain comes from `public/CNAME`.
