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

**Phase 4 (done): AI, with your own key**

- The ✨ button in the top bar opens the AI panel. **AI settings** takes a key from Anthropic (Claude), OpenAI, Google Gemini or OpenRouter, or the address of a local [Ollama](https://ollama.com) server, which is free.
- The key is stored only in your browser and is sent only to the provider you picked. It is never put in boards, in GitHub files or in session messages.
- What it does:
  - **Generate** a mind map, flowchart, brainstorm or kanban board from a sentence (or let it pick the best fit). The model only says *what* to draw. Lawha lays it out, so results are tidy with any model.
  - **Group into themes:** select some notes and AI sorts them into labelled frames.
  - **Expand idea:** select one note and AI adds related ideas around it, linked with arrows.
  - **Summarize** the board or the selection into a summary card.
  - **Image to board:** select a photo of a whiteboard, sketch or notes, and AI rebuilds it as editable notes, shapes and arrows.
- Everything AI adds is one normal edit: it syncs to the session and Ctrl+Z undoes it.
- **Sharing AI in a session:** the host can turn on "Let editors in my sessions use my AI". Editors without a key of their own then run AI actions through the host's browser. The host's browser builds the prompt from its own copy of the board and calls the model, and only the model's answer goes back, never the key. View-only guests can't use it. Each editor can have at most 2 requests running on the host.
- With Claude, Lawha uses the official Anthropic SDK with structured outputs, defaults to `claude-opus-5-5`, and turns on server-side refusal fallbacks for models that support them. The other providers are called through their own REST APIs with JSON output.

Notes:
- Ollama only accepts requests from websites you allow. Start it with `OLLAMA_ORIGINS=<this site's address>` (the settings dialog shows the exact value).
- Shared AI requests are billed to the host's account.

**Phase 5 (done): templates and polish**

- **Templates** (toolbar button, or **New from template** on the home screen): kanban, retrospective, SWOT, priority matrix, mind map, flowchart, brainstorm, user journey map, lean canvas, weekly planner and meeting notes. They're built in the current language, and the Arabic versions run right to left. Everything in them is normal, editable content.
- **Presentation mode** (▶ in the top bar): every frame becomes a slide, in reading order (rows top to bottom; left to right, or right to left in Arabic). It goes fullscreen and glides between slides. Use the arrow keys, Space or the on-screen buttons, and Esc to stop. If a frame is selected, the presentation starts there. In a session, everyone else sees "X is presenting" with a **Follow** button.
- **Dot voting:** start a vote with 1, 3, 5 or 10 votes per person. Badges appear on notes and shapes: click to vote, right-click or Shift+click to take a vote back. Counts update live for everyone. Results stay on the board after voting ends, with a ranked list, until someone clears them.
- **Timer:** a shared countdown. Everyone in the session sees it, anyone who can edit can pause it or add a minute, and it rings for everyone when time is up.
- **Install and offline:** the app can be installed (Chrome/Edge "Install app", or "Add to Home Screen" on phones). After the first visit it opens with no internet; sessions, GitHub and AI still need a connection.
- **Keyboard shortcuts** dialog: press `?`, or open it from the menu.
- **GitHub Pages:** `.github/workflows/deploy.yml` builds, tests and publishes the app on every push to `master`. Turn it on once under Settings → Pages → Source: "GitHub Actions".

Limits worth knowing:
- The timer counts down on each person's own clock, so it can be a second or two apart between computers.
- Votes are counted per person: by session identity in a session, and as "me" outside one.
- When following a presenter, the view updates a few times a second, so the glide between slides looks less smooth than it does for the presenter.

**Not built yet** (ideas for later): comments on the board, a right-click menu, and a minimap.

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
| ← → / Space / Esc | While presenting: next / previous slide, stop |
| ? | Show all shortcuts |

## Tests

- `npm run test:github` runs the GitHub sync logic against an in-memory fake of the GitHub API. It checks:
  - setting up an empty repo;
  - two devices editing (and deleting) the same board at once and ending up the same;
  - a push race that gets retried;
  - edits made during a push not being lost;
  - version history and restore.

- `npm run test:ai` runs the AI layer with a fake `fetch`, with no network and no key. It checks:
  - that mind maps, flowcharts, columns and grids lay out without overlaps;
  - the exact request each provider gets: structured output, the image, where the key goes, fallbacks;
  - error messages for refusals and bad keys;
  - how answers become board changes (themes, summary card, expanded ideas, image rebuild);
  - when the host's AI is used instead of your own, and that view-only users are refused.

- `npm run test:features` runs the Phase 5 logic offline. It checks:
  - that every template builds in English and Arabic, with arrows still attached and Arabic mirrored;
  - slide order (both directions);
  - dot voting: budgets, taking votes back, two people voting at once, deleted elements, ending and clearing, and that view-only users can't clear votes;
  - timer math (pause, resume, adding time, formatting).

## Testing the session protocol

`npm run test:p2p` starts a host and two guests as separate Node processes. They connect through the real public relays and check:
- syncing, including content made before someone joined;
- that edit rights are granted;
- that a view-only guest's edits are rejected;
- that removing someone works;
- that an editor's shared-AI request is answered by the host, and a view-only guest's is refused.

## Architecture

- `src/store/board.ts`: a board is a Yjs document (`elements` map + `meta`), persisted to IndexedDB. Every change goes through it, which is what makes Phase 2 sync almost free.
- `src/canvas/`: the Konva stage (`Board.tsx`), element rendering, the text editor overlay, geometry, and canvas actions.
- `src/session/`: live sessions (`session.ts`: Trystero room, Yjs sync, presence, roles, media), with the share dialog, cursors and video UI next to it.
- `src/github/`: GitHub storage (`api.ts`: REST client using the Git Data API; `sync.ts`: pull, merge, push, history; `useAutoSync.ts`; dialogs in `GitHubUI.tsx`).
- `src/ai/`: AI (`settings.ts`: provider, keys and models in `localStorage`; `providers.ts`: one `generateJSON` call for every provider; `layout.ts`: diagram layout; `tasks.ts`: each AI action as prepare → model → apply; `AIUI.tsx`: panel and settings).
- `src/templates/`: template builders and the gallery. `src/present/`: presentation mode. `src/vote/`: dot voting UI (the data is in `Board`). `src/timer/`: the shared timer.
- `public/`: PWA manifest, icons (made by `scripts/make-icons.mjs`) and the service worker `sw.js`.
- `src/io/`: board files and export.
- `src/ui/`: toolbar, top bar, style panel, zoom controls.
- `src/i18n.ts`: English/Arabic strings and RTL detection.
