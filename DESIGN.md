# Design system

> **For Claude Code:** Read this file before writing or changing any UI.
> When something isn't covered here, choose the simpler option: fewer elements, less color, less motion.

## 1. The idea

The globe is the site. It opens full-window, and everything else is a small, dark overlay that stays out of its way. Other pages share the same dark, plain look. No decorative textures, illustrations or handwriting.

## 2. Tokens

`src/styles/tokens.css` is the source of truth. Never hard-code colors, fonts or spacing in components.

| Token | Use |
|---|---|
| `--bg` | Pages, and the space behind the globe |
| `--surface`, `--surface-hover` | Buttons, panels, tags |
| `--overlay` | `--surface`, slightly transparent, for anything over the 3-D view |
| `--line`, `--line-strong` | Borders, and borders on hover |
| `--text`, `--text-muted` | Main and secondary text |
| `--accent` | Pins, links, focus rings, the current page. The only accent |
| `--danger` | Errors |

- One dark theme. No light mode, pure black or pure white.
- Gradients only as a scrim that keeps text legible over the 3-D view.

## 3. Type

- One family, IBM Plex Sans, at 400 and 600. The debug panel alone uses the system monospace.
- Sentence case, left-aligned. Prose is at most `--measure` wide.

## 4. Layout

- `/` is one full-window view with no page scroll. Other pages are a single column under the header.
- Mobile first, 16px minimum side gutter. Works at 360px wide with no horizontal scroll.
- Radius is `--radius`. No pills or shadows.

## 5. The 3-D viewer

- **Overlays:** `--overlay` background, `--border`, `--radius`, `--text-xs` or `--text-sm`. Keep them at the edges, clear of the globe's middle.
- **Pins:** low-poly map pins, flat-shaded in `--accent`. They keep one size on screen, and lean towards the top of the screen so their shape shows.
- **Tags:** always visible, one compact dark chip per pin with the scan's title only. The tag is part of the pin's button. Tags take the side with room and avoid neighboring pins.
- **Rotation:** the globe turns slowly until the visitor first interacts, then stays still. It holds while a pin is hovered or focused.
- **Scan panel:** title, place, date and description, collapsible. On the right on wide screens, across the top on narrow ones. Starts collapsed on touch screens.
- **Walking:** a scan with a voxel grid is explored on foot, at eye height, and only on its own surface. Click captures the mouse; Esc frees it. Touch screens get a stick (left) and a Jump button (right).
- **Wireframe:** off by default. Voxel edges in `--accent` over the splats, nearest surface only.
- **Cursor:** off by default. A white crosshair in the middle of the view, and a white circle lying flat on the surface there, so its shape shows the surface's angle. Both have a thin dark edge to stay legible on pale rock. The one place pure white is used.
- **Attribution** for imagery and elevation must stay visible on the globe.
- **Full screen** is hidden where the browser can't make an element full screen (e.g. iPhone Safari).

## 6. Motion and accessibility

- Transitions are short (`--dur-fast`) and limited to color and border.
- With `prefers-reduced-motion`, nothing animates, the globe doesn't turn, and camera flights become jumps.
- Text contrast meets WCAG AA. Tap targets are at least 44px, even where a control looks smaller. Focus is always visible.

## 7. Copy

Calm, precise and short. No hype words, no emojis as icons.
