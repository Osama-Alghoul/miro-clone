# Plan: free, front-end-only collaborative AI whiteboard

## Core architecture (no backend, $0 to run)
- Static web app (React + TypeScript + Vite), hosted free on GitHub Pages; also installable as an offline PWA.
- Board state is a Yjs CRDT document: merges edits without conflicts and works offline.
- Live sessions are peer-to-peer over WebRTC using Trystero, which finds peers through free public networks (BitTorrent trackers or Nostr), so you run no signaling server.
- The host clicks "Start session" and gets an invite link like `/#room=abc&key=xyz`. The key encrypts all traffic end to end.
- Peers sync the Yjs doc directly with each other, so the board stays alive even if the host leaves.
- Live cursors use Yjs "awareness": name, color, cursor, selection. Each user can show or hide them, plus "follow the host" mode.
- Known limit: a few strict corporate networks block P2P without a TURN relay. We use free public STUN servers and let users enter their own TURN server if needed.

## Canvas & tools
- Our own canvas built on Konva (MIT license). tldraw's license adds a watermark and isn't free for production; Excalidraw is hard to bend into a Miro look.
- MVP tools: pan and zoom on an infinite canvas, sticky notes, shapes, text, connectors and arrows, freehand pen, images, frames, select, multi-select, undo/redo.
- Later: mind-map mode, templates (kanban, retro, SWOT, flowchart), comments, voting, timer, presentation mode with frames as slides.
- Built in Phase 5: templates (11, in English and Arabic), presentation mode, dot voting, a shared timer, installable offline app (PWA), keyboard shortcuts dialog, and a GitHub Pages deploy workflow. Still open: comments, a right-click menu, a minimap.

## Saving (computer or GitHub)
- Autosave to IndexedDB in the browser.
- "Save to computer" uses the File System Access API to write a real `.board` file in a folder. Chrome and Edge support it; other browsers get a download/upload fallback.
- GitHub: the user pastes a fine-grained personal access token (OAuth would need a server). Boards are saved as JSON commits to a repo they choose, which gives free version history.
- Export to PNG, SVG, PDF and JSON.

## AI (the only paid part: bring your own key)
- Settings panel for a key from Anthropic, OpenAI, Gemini or OpenRouter, called straight from the browser. The key stays in localStorage and is never sent to peers.
- Free option: connect to a local Ollama model, so AI can be fully free too.
- Ideas: text-to-diagram or mind map, cluster and tag sticky notes, summarize the board, brainstorm sticky notes, turn a photo of a whiteboard into a board, "explain this frame".
- Built in Phase 4: generate (mind map, flowchart, brainstorm, kanban), group into themes, expand an idea, summarize the board or selection, image to board, and host-shared AI. "Explain this frame" is covered by summarizing a selection.

## Phases
1. Canvas and tools, plus local save (done). 2. P2P sessions and cursors, plus voice/video (done). 3. GitHub storage (done). 4. AI (done). 5. Templates and polish (done).

## Questions for you
1. App name? (Decided: Arabic/RTL and English are both supported, with a language switcher from the MVP on.)
2. (Decided: React + TypeScript + Konva.)
3. (Decided: target up to about 10–15 people per session with a P2P mesh.)
4. (Decided, as I understood your "yes": everyone can use their own key, and the host can also let guests use the host's AI. A guest's request runs in the host's browser, so the key never leaves the host's machine. The host can turn this sharing on or off.)
5. (Decided: the host can make guests view-only and can kick people. Built on Trystero's roles: the host's admin key is part of the room id, the host signs "editor" role certificates, and every peer drops edits from users without one. Kicking someone bans their user id from the room.)
6. (Decided: saving to a folder works best in Chrome and Edge; other browsers use download and upload instead.)
7. (Decided: each user gets one GitHub repo that holds many boards, one folder or file per board.)
8. (Decided: phones and tablets are supported in the MVP: touch gestures (pinch to zoom, two-finger pan), stylus input for the pen, and a responsive toolbar for small screens.)
9. (Decided: sessions get voice and video chat over the same P2P link, off by default and joined with one click. Voice works for the whole session. Video is smooth for up to about 4–6 people; past that, cameras drop to low resolution.)
10. (Decided: the first version covers the core features every whiteboard has: infinite canvas, sticky notes, shapes, text, connectors, pen, images, frames, select/move/resize, copy/paste, undo/redo, zoom to fit, and export. Miro-specific extras come later.)
