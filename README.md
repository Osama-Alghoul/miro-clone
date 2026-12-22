# Lawha (لوحة) — a free, front-end-only whiteboard

A free whiteboard you can share, with no server: boards stay on your computer (or in your own GitHub repo), and live sessions are peer-to-peer.
The only thing anyone might pay for is AI, using their own API key.

The full plan and the decisions behind it are in [docs/PLAN.md](docs/PLAN.md).
"Lawha" is a working name and can be changed.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static files in dist/, ready for GitHub Pages
```

## Status

**Phase 1 (done): canvas, tools, local save**

- Infinite canvas: pan (hand tool, space+drag, middle mouse, trackpad, one finger on touch) and zoom (ctrl+wheel, mouse wheel, pinch).
- Tools: sticky notes, text, rectangle, ellipse, diamond, arrow and line connectors that attach to shapes, pen, eraser (for pen strokes), frames, images (upload, drag & drop, paste).
- Select, multi-select (shift-click, box select), move, resize, rotate; moving a frame moves what's inside it.
- A style panel for colours, stroke, font size, arrowheads, z-order, lock, duplicate and delete.
- Undo/redo, copy/cut/paste (also between boards), duplicate, arrow-key nudging.
- Autosave in the browser (IndexedDB, via Yjs), plus a list of boards on the home screen.
- Save and open `.lawha.json` files. Chrome and Edge write to a real file on disk; other browsers download and upload instead.
- Export to PNG, SVG, PDF and JSON (the whole board, or only the selection).
- English and Arabic (RTL), and layouts for phones and tablets.

**Phase 2 (done): live sessions, no server**

- **Share → Start session** gives you an invite link. Guests open it, type a name, and they're in.
- Peers find each other through free public Nostr relays (via [Trystero](https://github.com/dmotz/trystero)), then connect directly with WebRTC. The room password inside the link encrypts the connection setup.
- The board syncs as a Yjs document, so edits merge without conflicts. Everyone keeps a local copy, and the board keeps syncing between the people still there after the host leaves.
- Live cursors with names, coloured outlines on what others have selected, and a switch to hide cursors.
- Click someone's avatar to follow their view. The host can also bring everyone to their own view.
- Host controls: whether new guests can edit, can edit / view-only for each person, and removing someone. These are backed by Trystero's signed roles: peers drop edits from people without the editor role, and a removed user is banned from the room.
- Voice and video chat over the same P2P connections. Video drops to lower resolution when 5 or more people are in the session.
- Optional TURN server settings for strict networks (Share → Connection settings).

Limits worth knowing:
- Only the host can give edit rights. A guest who joins while the host is offline stays view-only until the host comes back.
- Two tabs in the same browser count as the same person. Use a private window to test alone.
- A removed person could come back with a new identity (for example a private window). If that matters, turn off "People who join can edit" so newcomers start as view-only.

**Phase 3 (done): GitHub storage**

- **Connect GitHub** (cloud button in the top bar, or on the home screen) with a fine-grained token limited to one repository and "Contents: Read and write". Lawha can create a private repo for you.
- The token is stored only in your browser. It never goes to session peers.
- One repo holds all your boards: `boards/<id>.lawha.json`, plus `boards/index.json` so they can be listed by name.
- Every sync is one commit. **Version history** (in the menu) lists them, and you can save a named version or restore an old one (Ctrl+Z undoes a restore).
- Each file also stores the board's Yjs state. If the same board is edited on two devices, a sync merges both sets of changes instead of overwriting one, and deletions count too.
- **Open from GitHub** on the home screen brings a board onto a new device.
- **Sync automatically** (on by default): boards you've synced once sync again when opened, 30 seconds after you stop editing, and when you close the tab. The first sync of each board is always manual.

**Next:** AI (bring your own key), then templates and polish.

## Shortcuts

| Key | Action |
| --- | --- |
| V H N T R O D A L P E F I | Select, Hand, Sticky, Text, Rect, Ellipse, Diamond, Arrow, Line, Pen, Eraser, Frame, Image |
| Double-click | Edit text / add a sticky note on empty canvas |
| Enter / Esc | Edit the selected text / stop editing, deselect |
| Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y | Undo, redo |
| Ctrl+C / X / V / D / A | Copy, cut, paste, duplicate, select all |
| Delete | Delete the selection |
| [ ] | Send to back / bring to front |
| Shift+1 / Shift+2 | Zoom to fit everything / the selection |
| Ctrl+S / Ctrl+Shift+S / Ctrl+O | Save, save as, open a file |
| Shift while drawing | Keep shapes square, snap lines to 45° |

## Tests

- `npm run test:github` runs the GitHub sync logic against an in-memory fake of the GitHub API. It checks:
  - setting up an empty repo;
  - two devices editing (and deleting) the same board at once and ending up the same;
  - a push race that gets retried;
  - edits made during a push not being lost;
  - version history and restore.

## Testing the session protocol

`npm run test:p2p` starts a host and two guests as separate Node processes. They connect through the real public relays and check:
- syncing, including content made before someone joined;
- that edit rights are granted;
- that a view-only guest's edits are rejected;
- that removing someone works.

## Architecture

- `src/store/board.ts`: a board is a Yjs document (`elements` map + `meta`), persisted to IndexedDB. Every change goes through it, which is what makes Phase 2 sync almost free.
- `src/canvas/`: the Konva stage (`Board.tsx`), element rendering, the text editor overlay, geometry, and canvas actions.
- `src/session/`: live sessions (`session.ts`: Trystero room, Yjs sync, presence, roles, media), with the share dialog, cursors and video UI next to it.
- `src/github/`: GitHub storage (`api.ts`: REST client using the Git Data API; `sync.ts`: pull, merge, push, history; `useAutoSync.ts`; dialogs in `GitHubUI.tsx`).
- `src/io/`: board files and export.
- `src/ui/`: toolbar, top bar, style panel, zoom controls.
- `src/i18n.ts`: English/Arabic strings and RTL detection.
