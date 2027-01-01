# SyncBoard

Local-first collaborative infinite whiteboard with a custom TypeScript CRDT, 12 system-design architecture nodes, magnetic smart connectors, persistent room chat with clickable viewport pins, opt-in multi-party video conferencing & screen sharing (LiveKit Cloud SFU + TURN), and structured-output diagram generation laid out deterministically via ELK.js.

Every canvas edit commits locally in under 1 ms, works offline via IndexedDB (`idb`), and converges identically across peers using a zero-dependency Per-Property LWW-Element-Map CRDT (`@syncboard/crdt`) — no Firebase, Liveblocks, or Yjs.

---

## Demo Video & Pre-Seeded Boards

> **45-Second Silent Demo Video** — *[Add walkthrough recording embed / link here]*
> Suggested flow: Split-Screen Offline Chaos Mode partition heal (`#hash` amber → emerald) → Time-Travel Replay scrubber → Chat viewport pin fly-to & pulse halo → Opt-in LiveKit floating call dock → Gemini + ELK.js diagram generation + 1-click `Ctrl+Z` revert.

Zero-login public demo boards pre-seeded on server startup:

| Room Code | Board | Highlights |
| :--- | :--- | :--- |
| `SYNC-3KQ8M` | **Distributed Rate Limiter Architecture** | Production VPC subnet, API Gateway, Limiter Service, Redis sliding window, Postgres rules, 129 replay ops & pinned chat thread |
| `SYNC-4PL8B` | **Product Launch Brainstorm** | 3 structured frames, 6 sticky notes, freehand ink accents, magnetic connectors & pinned launch notes |
| `SYNC-9CH0S` | **Blank Chaos Playground** | Clean canvas ready for Split-Screen Offline Chaos Mode & SHA-256 convergence testing |

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Browser Client (apps/web · React 19 + Vite)"]
    Canvas["HTML5 Canvas 2D + RBush R-tree"]
    CRDTClient["@syncboard/crdt Store"]
    IDB["IndexedDB v2 (elements, ops_outbox, chat_outbox)"]
    Ports["Ports & Adapters (BoardSync, Chat, RTC, AI)"]
    Canvas --> CRDTClient
    CRDTClient --> IDB
    CRDTClient --> Ports
  end

  subgraph Server["Sync & Signaling Server (apps/server · Fastify + ws)"]
    Hub["WebSocket Hub (broadcastJson pre-serialization)"]
    Compactor["500-op Snapshot Compactor"]
    Auth["Argon2id + JWT / HttpOnly Refresh + RBAC"]
    Elk["Zod Validator + ELK.js Layout Engine"]
    Hub --> Compactor
    Elk --> Hub
  end

  subgraph External["Managed Cloud Services"]
    Mongo["MongoDB Atlas M0 (6 collections)"]
    LiveKit["LiveKit Cloud SFU + TURN (TLS 443)"]
    Gemini["Gemini API (gemini-3.5-flash-lite)"]
  end

  Ports <-->|WSS OP_BATCH / PRESENCE / CHAT / RTC| Hub
  Ports -->|HTTPS REST| Auth
  Ports -->|Media Tracks / DTLS-SRTP| LiveKit
  Server --> Mongo
  Server -->|Token Broker| LiveKit
  Elk --> Gemini
```

### Monorepo Structure
```text
syncboard/
├── packages/crdt/     # Pure TypeScript CRDT core (HLC, fractional indexing, SHA-256, store, fuzz tests)
├── apps/web/          # React 19 + Vite + Tailwind v4 editorial canvas studio (Ports & Adapters)
├── apps/server/       # Node.js 22 Fastify + ws sync server, MongoDB adapter, LiveKit broker, Gemini + ELK.js
├── benchmarks/        # 1,500-element R-tree benchmark, 50-peer Node WS load bench, Grafana k6 script
├── deploy/            # Production Docker Compose (384m cap) and Caddyfile
└── .github/workflows/ # Daily MongoDB Atlas /api/v1/health keep-alive watchdog
```

---

## CRDT Design & Engineering Tradeoffs

| Choice | Mechanism | Tradeoff / Why |
| :--- | :--- | :--- |
| **Per-Property LWW-Element-Map** | Independent `LWWRegister<T>` per field (`x`, `y`, `stroke`, `accentColor`, `text`, `$zIndex`, `$deleted`) | Concurrent move by Peer A and recolor by Peer B on the same node both survive cleanly instead of overwriting the whole object. |
| **Hybrid Logical Clock (HLC)** | `{ ts, counter, clientId }` total-order comparator + clock advance rule | Deterministic tie-breaking across skewed device clocks with zero central coordinator. |
| **Base-62 Fractional Indexing** | Lexicographical midpoint keys (`bringToFront`, `sendToBack`, `moveBetween`) | Conflict-free Z-ordering without renumbering sibling arrays. |
| **Per-User Inverse-Patch Undo** | Local `UndoBatch` emits fresh HLC ops on `Ctrl+Z` / `Ctrl+Y` | Reverts only your own batch (including atomic server-generated AI diagrams via `applyExternalUndoableBatch`) without clobbering peers' edits. |
| **Snapshot Compaction** | Compacts `board_snapshots` every 500 ops, pruning tombstones older than 7 days | Bounds reconnect catch-up time while keeping recent deletes causally safe. |
| **Read-Only Time-Travel** | Pure `projectOpsAt(ops, index, baseSnapshot)` over immutable op slices | Scrubbing history `0..N` never mutates live CRDT state or broadcasts to peers. |
| **Semantic AI Graphs + ELK.js** | LLM outputs `{ layoutMode, groups, nodes, edges }` validated by Zod; ELK.js computes coordinates | Prevents overlapping boxes and fragile LLM pixel math; commits as standard editable, undoable CRDT ops. |

---

## Engineering Benchmarks

All numbers below were measured locally on Windows (`node v24.18.0`, `pnpm 12.31.0`):

| Benchmark | Measured Result | Notes |
| :--- | :--- | :--- |
| **Local CRDT Write Latency** (`1,500` creates + `500` updates) | `p50: 0.088 ms` · `p95: 0.210 ms` · `p99: 0.552 ms` | Well under the `< 1 ms` SLO |
| **CRDT Chaos Convergence Fuzz** (`fast-check`) | `100%` SHA-256 match | `20` replicas, `10,000+` shuffled/duplicated/partitioned ops |
| **1,500-Element Viewport Culling** (`RBush` R-tree, `1,000` pan/zoom frames) | `0.335 ms` → `0.069 ms` (**`4.85x` faster**) | `65 / 1,500` avg visible (`95.7%` culled); `9.5 ms` bulk index build |
| **50-Peer WebSocket Load** (`ws_load_bench.ts`, single Node process) | `50/50` converged (`#54cad2d64729`), `18,130` op deliveries, `83,300` presence frames | `p50: 177.12 ms` · `p95: 211.97 ms` · `p99: 241.83 ms` (server + all 50 clients share one event loop; run `k6` externally for isolated network p95 `< 40 ms` SLO validation) |
| **AI Diagram ELK.js Layout** | `81 ms` – `226 ms` | Compound VPC + magnetic port assignment; live Gemini `gemini-3.5-flash-lite` structured output |

### Reproducing Benchmarks & Tests
```powershell
pnpm typecheck
pnpm test
pnpm --filter @syncboard/benchmarks bench:canvas
pnpm --filter @syncboard/benchmarks bench:ws

# External Grafana k6 load test (50 VUs, 20Hz cursors + 250ms CRDT batches)
k6 run benchmarks/k6_ws_sync.js
```

---

## Key Features

- **Infinite Canvas Engine:** High-DPI HTML5 Canvas 2D with `rbush` R-tree culling/hit-testing, Spacebar pan, wheel-zoom-to-cursor, RDP freehand Bézier smoothing, shapes, sticky notes, frames, board lock, and PNG/JPG/SVG/JSON export & import.
- **System Design Toolset:** 12 crisp vector architecture nodes (`Client`, `CDN`, `Load Balancer`, `API Gateway`, `Microservice`, `Worker/GPU`, `SQL DB`, `NoSQL DB`, `Redis Cache`, `Message Queue`, `Object Storage`, `VPC Group`) with magnetic `N/S/E/W` smart connectors (straight, curved, orthogonal elbow).
- **Split-Screen Offline Chaos Mode:** Run two independent `CRDTStore` replicas side-by-side with `Online`, `Disconnect`, `500ms Lag`, and `Reorder` fault injection, live unsynced counters, and SHA-256 convergence hash badges.
- **Time-Travel Replay Scrubber:** Non-mutating `0..N` op timeline with Play/Pause, `1x / 2x / 5x` speed, author/op metadata, and projected SHA-256 hash.
- **Persistent Room Chat & Viewport Pins:** Multiplexed over WS with cursor pagination, IndexedDB `chat_outbox` (`Pending` badges while offline), `@mention` pills, animated 520 ms camera fly-to, and expanding dual-ring pulse halos.
- **Opt-In Video Conferencing (LiveKit SFU + TURN):** Strictly opt-in (`Join video call`), 6-participant room cap, 720p & `RTCRtpSender` bitrate caps (900 kbps camera / 1.5 Mbps screen), Web Audio `AnalyserNode` active speaker glow, `getStats()` telemetry pill (`RTT ms`, packet loss %, `Direct` vs `TURN Relay`), screen-share stage, and Figma-style floating call dock.
- **AI Diagram Studio & 4 Offline Templates:** Gemini `gemini-3.5-flash-lite` structured outputs + ELK.js collision-free layout with IP rate limits (`5/day` guests, `15/day` signed-in), 1-click `Ctrl+Z` revert, and 4 zero-API offline starter templates.
- **Auth & RBAC:** Zero-friction Guest JWT + Argon2id email/password accounts, 15-minute access JWT + `HttpOnly` refresh cookies, and `OWNER` / `EDITOR` / `VIEWER` permissions enforced server-side.

---

## Local Development

```powershell
# 1. Install dependencies
pnpm install

# 2. Configure environment (copy template and fill optional cloud keys)
Copy-Item .env.example .env

# 3. Start sync server (:4000) and web client (:5173)
pnpm --filter @syncboard/server dev
pnpm --filter web dev
```

Without `MONGODB_URI`, the server falls back cleanly to an in-memory adapter. Without `LIVEKIT_*`, video calls run in signaling-only mode. Without `LLM_API_KEY`, `/ai-template` uses deterministic heuristic semantic graphs so every workflow remains testable offline.

---

## Production Deployment

### 1. Backend (`apps/server` on Linux VPS with Docker + Caddy)
```bash
# On the VPS inside the cloned repo (with production .env populated)
export API_DOMAIN=api.board.yourdomain.dev
docker compose -f deploy/docker-compose.prod.yml up -d --build
```
- Enforces `mem_limit: 384m` and `restart: unless-stopped`.
- Caddy terminates HTTPS automatically, supports WebSocket `wss://` upgrades, and applies security headers.
- Replace `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` with 32+ random bytes and set `CORS_ORIGIN` to your frontend domain(s) (comma-separated supported).

### 2. Frontend (`apps/web` on Vercel)
- Root directory: `apps/web` (uses [apps/web/vercel.json](apps/web/vercel.json) SPA rewrites and `Permissions-Policy` headers for camera, mic, and screen share).
- Environment variables:
  - `VITE_API_BASE_URL=https://api.board.yourdomain.dev/api/v1`
  - `VITE_WS_URL=wss://api.board.yourdomain.dev/ws`

### 3. MongoDB Atlas Keep-Alive Watchdog
- Configure a GitHub Actions repository variable or secret named `SYNCBOARD_HEALTH_URL` set to `https://api.board.yourdomain.dev/api/v1/health`.
- [`.github/workflows/health-watchdog.yml`](.github/workflows/health-watchdog.yml) runs daily to execute `db.command({ ping: 1 })` and keep the Atlas M0 cluster active.
