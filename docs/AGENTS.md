# AGENTS.md

Guidance for AI coding agents (and people) working on this repository.

## What this is

Lawha (لوحة, a working name) is a free, **front-end-only** collaborative whiteboard, similar to Miro.
- Boards live on the user's device (IndexedDB plus local files), and in Phase 3 also in the user's own GitHub repo.
- Live sessions are peer-to-peer over WebRTC.
- The only paid part is AI, using the user's own API key.

The full plan and the user's decisions are in [PLAN.md](PLAN.md). Read it before starting a new phase.

## Hard rules

- **No backend and no paid services.** Never add a server, database, hosted API or paid dependency. Everything must work as static files (GitHub Pages).
  - Free public infrastructure that needs no account is fine: Nostr relays for peer discovery, public STUN servers.
- **Both languages, always.** Every user-facing string goes in `src/i18n.ts`, in both `en` and `ar`. Never hard-code UI text.
- **RTL-safe layout.** Use logical CSS properties (`inset-inline-start`, `margin-inline-end`, `padding-inline-*`) rather than left/right. One exception: canvas or coordinate code that is physically positioned.
- **Touch works too.** Phones and tablets are supported. Any new interaction needs a touch path (pointer events, no hover-only features).
- **Don't start a new phase** until the user asks. Phases 1–3 are done; Phase 4 (AI) is next, and it waits for the user.
- **The user's commit style:**
  - one commit per feature, with a short imperative subject (e.g. "Add frame templates");
  - **no `Co-Authored-By` or any AI attribution line**;
  - commit only when asked; the default branch is `master`.

## Commands

```bash
npm install
npm run dev        # http://localhost:5173
npx tsc -b         # type-check (strict, noUnusedLocals/Parameters)
npm run build      # type-check + production build to dist/
npm run test:p2p   # headless P2P session test over real public relays (about 30–60 s, needs internet)
npm run test:github # GitHub sync logic against an in-memory fake GitHub API (offline)
npm run test:ai     # AI layout, provider requests (fake fetch) and task results (offline)
npm run test:features # templates, slide order, dot voting, timer (offline)
```

Before saying a change is done, run `npx tsc -b` and `npm run build`. Run `npm run test:p2p` after changing the session sync or roles protocol, `npm run test:github` after changing anything in `src/github/`, `npm run test:ai` after changing anything in `src/ai/`, and `npm run test:features` after changing templates, presentation order, voting or the timer.

## Architecture

```
src/
  types.ts             El (one element), Tool, Viewport, BoardFile
  i18n.ts              en/ar strings, useT()/t(), isRTL(), sets <html dir>
  store/board.ts       Board: Y.Doc + IndexedDB persistence, undo, mutations, board list
  store/ui.ts          zustand UI store: tool, selection, viewport, readOnly, following…
  canvas/Board.tsx     Konva stage: pointer/pinch/wheel handling, tools, drag, transformer
  canvas/ElementShape  renders one element by type
  canvas/TextEditor    textarea overlay for editing text
  canvas/actions.ts    canvas commands (delete, duplicate, clipboard, z-order, zoom, images)
  canvas/geom.ts       bounds, connector endpoints, hit boxes, screen↔world
  github/api.ts        GitHub REST client (Git Data API commits, raw file reads)
  github/sync.ts       GitHub storage: config, pull → merge → push, history, restore
  github/useAutoSync   auto-sync for boards synced at least once
  github/GitHubUI      connect dialog, sync button, version history, open from GitHub
  ai/settings.ts       provider, keys, models, share-with-guests (localStorage lawha.ai)
  ai/providers.ts      generateJSON(): Anthropic SDK + OpenAI/OpenRouter/Gemini/Ollama REST
  ai/layout.ts         diagram schema + layout (mind map, flowchart, columns, grid)
  ai/tasks.ts          AI actions: prepare() → model → apply(); runTask(); host runner hook
  ai/AIUI.tsx          AI button, panel and settings dialog
  templates/           template builders (templates.ts) and the gallery (TemplatesUI)
  present/             presentation mode: slide order, viewport glide, controls, presenter banner
  vote/VoteUI          dot voting dialog and the badge overlay (data lives in Board)
  timer/               shared countdown (state in board meta) and its UI
  ui/ShortcutsDialog   the "?" keyboard shortcuts list
  io/file.ts           .lawha.json save/open (File System Access API with fallback)
  io/export.ts         PNG/PDF (from the Konva stage), SVG (own serializer), JSON
  session/session.ts   live sessions: Trystero room, Yjs sync, presence, roles, media
  session/SessionUI    share dialog, people list, join prompt, banners, video tiles
  session/RemoteCursors
  ui/                  toolbar, top bar, style panel, zoom controls, toast, icons
  app/                 App (hash routing), Home, navigation, keyboard shortcuts
scripts/p2p-*.mjs      the headless session test (one Node process per peer)
scripts/github-sync-test.ts   the GitHub sync test (bundled with rolldown, run in Node)
scripts/features-test.ts   the Phase 5 test (same bundling as the AI test)
scripts/make-icons.mjs     draws public/icon-*.png with no image libraries
public/sw.js         service worker (network-first pages, cache-first hashed assets)
scripts/ai-test.ts   the AI test (bundled with rolldown to a folder; the SDK has dynamic imports)
```

### Data model

- A board is one `Y.Doc` with:
  - a `Y.Map<El>` called `elements`, keyed by id. Each element is a **plain JSON object** that is replaced as a whole on update.
  - a `meta` map (holding the board name).
- Elements are sorted by `z`. Frames always render underneath everything else.
- Connectors (`arrow`, `line`) store `x, y` as the start point and `points: [0, 0, dx, dy]`. An optional `startId`/`endId` binds an end to an element; use `connectorPoints()` to get the real ends.
- Pen strokes store their points relative to `x, y`.

### Rules for changing board data

- **Every mutation goes through `Board`**: `add`, `update`, `updateMany`, `remove`, `replaceAll`, the `name` setter, `undoStep`/`redoStep`.
  - Don't write to `board.elements` directly.
  - These methods use the `LOCAL` transaction origin, which undo tracks, and they become no-ops when `board.readOnly` is set (a view-only guest).
- Updates from peers are applied with the `REMOTE` origin. They are not undoable and not re-broadcast.
- Group related changes into one `updateMany` call so they become one undo step and one sync message.
- Dragging writes positions live, throttled with `requestAnimationFrame`, so peers see the movement. Call `board.undo.stopCapturing()` when a gesture starts.

### UI state

- Read state inside components with `useUI((s) => s.x)`, and in event handlers or non-React code with `useUI.getState()`.
- `setViewport(v)` stops follow mode. Only follow mode itself should pass `{ follow: true }`.
- `setTool` ignores drawing tools while `readOnly` is set.

## Live sessions: things that are easy to get wrong

These are verified against **Trystero 0.27** (`trystero`, via `@trystero-p2p/core`). Its API differs from older Trystero versions and from most online examples, so read `node_modules/@trystero-p2p/core/dist/types.d.mts` before you change anything.

- **How roles work:** the host joins with `roles({ selfAsAdmin: true })`. The resulting room id (`base~adminKey`) is what goes in invite links, and guests join it with `roles()`.
  - Only the root admin can `grantRole`, `revokeRole` and `ban`.
  - The `yup` action needs `['admin', 'editor']`, so receivers drop edits from everyone else.
- **What `onRoleChange`'s `ctx.local` means:** "this change was made by this peer". It does **not** mean "this change is about me". To detect changes to your own roles, compare `ctx.userId` with your own `selfId`, and read `room.getRoles()` again after `getSelf()` resolves.
- **The `banned` error carries a `peerId`:** that's the banning host's peer. Only your *own* ban is ever reported as an error, so don't filter it out by `peerId`.
- **One process can't join the same room twice:** this applies until the previous `room.leave()` has resolved. `begin()` in `session.ts` waits for the pending leave. Keep it that way.
- **Two tabs share one identity:** tabs in one browser profile share a `userId` (identity persistence is `local`). Use a private window to test with a second person.
- **The sync protocol:**
  - on peer join, each side sends `ysv` (its state vector) to the new peer;
  - whoever has edit rights answers with the missing diff over `yup`;
  - local updates are batched for 30 ms with `Y.mergeUpdates` before they're sent.
- **Presence** is `makeUserState('presence')`: name, cursor, selection, viewport and media flags. Cursors are throttled to 40 ms and the viewport to 120 ms.

## GitHub storage: things that are easy to get wrong

- **Repo layout:** `boards/<id>.lawha.json` holds `{ app, version, id, name, elements, ydoc }`. `ydoc` is the base64 Yjs state, which is what makes merging between devices work. `boards/index.json` holds `[{ id, name, updatedAt }]` and is updated in the same commit.
- **How "something to push" is tracked:** with a per-board `dirty` flag in `localStorage` (`lawha.gh.<id>`).
  - `App.tsx` sets it for every doc update whose origin isn't `GITHUB`.
  - **Don't replace it with a state-vector comparison:** deletes don't change the Yjs state vector, so they would never be pushed.
- **Merged content:** content merged from GitHub uses the `GITHUB` origin. It isn't undoable, doesn't mark the board dirty, and is still broadcast to session peers.
- **Order inside a sync:** pull first (if the file's latest commit differs from `lastCommit`), then push if dirty. The flag is cleared *before* serializing, so edits made while a commit is in flight stay dirty.
  - A `422` from the ref update means someone else pushed in between, and the sync retries once.
- **Opening a board from GitHub:** apply its `ydoc` (never `replaceAll`) so it keeps the same Yjs history, then call `markSynced`.
- **Never in a session:** view-only guests can't sync. The token stays in `localStorage` (`lawha.github`) and must never enter Yjs, presence or any peer message.

## AI: things that are easy to get wrong

- **Keys never leave this browser** except to the chosen provider. They live in `localStorage` (`lawha.ai`) and must never enter Yjs, presence, GitHub files or any peer message.
- **Every action is split in two.** `prepare(args, board)` builds the request from the board, and `apply(args, json, board)` turns the answer into edits. That split is what makes host-shared AI work:
  - the guest sends only `TaskArgs` (ids and the prompt) over the `'ai'` request action;
  - the host runs `prepare` on its own copy of the board and calls the model;
  - only the model's JSON goes back, and the guest runs `apply`.
- **The model never positions anything.** It returns nodes, edges and groups (`DIAGRAM_SCHEMA`), and `layout.ts` places them. Validate model output with `asDiagram` or the guards in `apply` before using it, because non-Claude providers may ignore the schema.
- **Anthropic:** use the official SDK (`@anthropic-ai/sdk`) with `dangerouslyAllowBrowser: true`, `client.beta.messages.stream(...).finalMessage()`, and `output_config.format` for JSON.
  - The default model is `claude-opus-5-5`. Don't send `thinking: disabled`, `budget_tokens` or forced `tool_choice` to current models: they return a 400.
  - Server-side fallbacks (`fallbacks: 'default'` with beta `server-side-fallback-2026-07-01`) are sent only for the models in `FALLBACK_MODELS`.
  - This SDK sends the key as `Authorization: Bearer`, not `x-api-key`.
- **Session sharing:** the `'ai'` action needs the `editor` or `admin` role. The host publishes `hostAI` in the shared `settings` state only while sharing is on and it has a working AI. Update `settings` with `setSettings` (it merges); never `settings.set({...})` with one field, which would drop the others.

## Templates, voting, timer, presentation: things that are easy to get wrong

- **Templates** are built per insert, so ids are always fresh. Build them with `buildTemplate(tpl, lang)`, never from a cached list. Arabic mirrors x positions and re-aims bound arrows, so write templates left to right and let `buildTemplate` flip them.
- **Votes** live in their own `votes` Y.Map, keyed `${elementId}|${voterId}`, so concurrent votes from different people never overwrite each other. Don't move them into the element objects, which are replaced as a whole and would lose votes on concurrent writes. Voting state is `meta.voting`.
- The undo manager only tracks `elements`, so votes, the timer and voting state aren't undoable. That's on purpose.
- **Timer:** `meta.timer` stores `endsAt` (epoch ms) or `remaining` while paused. Never store a ticking value. Each peer counts down and rings on its own.
- **Presentation:** presence has `presenting: boolean`. The presenter's keyboard handler runs in the capture phase and stops propagation, so the editor's arrow-key nudging doesn't fire. Leaving fullscreen ends the presentation.
- **Service worker:** it registers only in production builds. If you change caching, bump `CACHE` in `public/sw.js`. Never cache cross-origin requests (relays, GitHub, AI APIs).

## Conventions

- TypeScript strict mode, React 19 function components, zustand for state, react-konva for the canvas.
- Keep components in their area (`canvas/`, `session/`, `ui/`, `app/`).
- Add icons to `ui/icons.tsx`. They're inline SVG paths on a 24×24 grid with a 1.8 stroke.
- Images are downscaled to at most 1600 px and stored as data URLs inside the element, so they sync with everything else.
- Write comments only where the reason isn't obvious from the code: a library quirk, a protocol rule, or a UX decision.
- AI calls run in the browser. Keep API keys in `localStorage` only (see the AI section above).

## Testing in a browser

- Use `npm run dev`. To test a session, start one in a normal window, then open the invite link in a private window (or another browser).
- Check both languages (menu → العربية) and a narrow phone-sized window when changing the UI.
