# Quizme

Quizme is an AI-powered study platform with account login, saved study sets, editable flashcards, quizzes, an AI study assistant, and real-time PIN-based multiplayer quiz rooms. The interface uses the supplied Quizme logo image and purple dashboard design. Google sign-in and saved study sets use Firebase Authentication and Firestore.

## Requirements

- Node.js 20 or newer (Node 18.18+ may work)
- npm
- NVIDIA API key for AI features

## Quick start

1. Extract this folder and open a terminal in `quizme/`.
2. Install root tooling and application dependencies:

   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   ```

3. Copy `.env.example` to `.env` in the project root and set `NVIDIA_API_KEY`, `JWT_SECRET`, and any deployment-specific values. Do not put secrets in `client/.env` or use a `VITE_` prefix for secrets.
4. Start both servers:

   ```bash
   npm run dev
   ```

5. Open <http://localhost:5173>. The API and WebSocket server runs on <http://localhost:3001>.

For a production-like local run, build the frontend with `npm run build`, then start the local Node API/WebSocket service with `npm start`. The deployed app uses one Cloudflare Worker for the static frontend and `/api` endpoints, plus a Durable Object for `/live` WebSockets. Production does not need a separate Render service or `VITE_API_URL` / `VITE_WS_URL` build variables.

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `NVIDIA_API_KEY` | For AI features | NVIDIA API key, used only by the backend |
| `NVIDIA_MODEL` | No | Model name; defaults to `nvidia/nemotron-3.5-super-vl-120b-a12b` |
| `NVIDIA_BASE_URL` | No | OpenAI-compatible NVIDIA endpoint base URL |
| `JWT_SECRET` | **Yes in production** | Long random signing secret for account tokens |
| `PORT` | No | API and WebSocket port; defaults to `3001` |
| `CLIENT_ORIGIN` | Recommended | Allowed frontend origin(s), comma-separated |
| `PUBLIC_APP_URL` | For hosted-game links | Public frontend URL |
| `DATABASE_PATH` | No | SQLite database file path |
| `VITE_API_URL` | For remote frontend | API base URL, including `/api` |
| `VITE_WS_URL` | For remote frontend | WebSocket host, without `ws://` or `wss://` |

## What is implemented

- Email/password registration and login; bcrypt password hashing; signed seven-day session tokens.
- SQLite persistence for accounts and study sets; the database file is created automatically. Study-set editing uses an upsert and is scoped to the authenticated owner.
- Responsive dashboard with light/dark toggle, library search, set CRUD, manual card creation and review/edit-before-save workflow.
- Flashcards, shuffled multiple choice, written-answer practice, matching, progress indicators, and AI study assistant.
- NVIDIA-backed structured flashcard generation with JSON parsing/validation and one repair retry; server-side request limits; file size/type validation; image understanding for uploaded image files; text and PDF extraction where supported.
- Real WebSocket live rooms with server-generated unique numeric PINs, host/player roles, lobby updates, synced question progression, scoring, leaderboards, inactive room expiry, and disconnect handling. Live rooms are intentionally ephemeral and kept in server memory.
- Supplied logo stored at `client/public/assets/quizme-logo.jpg` and used directly; reference images are retained in the root for design provenance.

## Important limitations / production notes

- The live-game room state is ephemeral. For horizontal scaling or room recovery, add a shared room adapter (for example Redis) behind the game service. A single persistent Node process is expected for this V1 WebSocket implementation.
- PDF text extraction is supported. DOCX files pass the upload filter but DOCX extraction is not implemented yet; use TXT/PDF or an image until a DOCX parser is added. The current image route uses NVIDIA vision-capable model support, so select a vision-capable `NVIDIA_MODEL` for image uploads. If the configured model is text-only, image generation will return a provider error.
- The UI requires a server account for sign-in. Seed cards are shown for a newly registered account when it has no saved sets; these are local sample study sets, not multiplayer users or fabricated game participants.
- The frontend currently uses server-persisted sets for signed-in accounts. A fully offline-first IndexedDB sync queue and cross-device account sync conflict resolution are not implemented in this initial project.
- Question options are generated from available set definitions with sensible fallback distractors. Advanced AI distractor generation, full true/false mode, image attachments embedded in individual cards, detailed long-term analytics, account password reset/email verification, and OAuth are not yet implemented.
- Do not deploy with the development fallback JWT secret. Set a strong `JWT_SECRET`, enforce HTTPS, configure origin restrictions, monitor logs, and consider account lockout/email verification for a public launch. Use an appropriate NVIDIA model/license and review its current request limits.
- The logo is an image file provided with the request; it is not redrawn. The uploaded dashboard references are included as `design-reference-light.jpg` and `design-reference-dark.jpg`.

## Architecture

- `client/src/App.tsx`: application routes and screens (kept as one initial shell for this V1 package).
- `client/src/services/api.ts`: authenticated HTTP service and AI calls.
- `client/src/types.ts`: shared client domain types.
- `client/src/styles.css`: responsive design system and light/dark tokens.
- `server/src/index.js`: REST API, auth middleware, AI provider adapter, WebSocket game server.
- `server/src/db.js`: SQLite schema and database initialization.

The backend is modular enough to extract `aiService`, `studySetService`, `storageService`, and `gameService` into separate modules as the application grows. Firebase is not included in V1.

## Security

- Never commit `.env` or expose the NVIDIA API key to frontend code.
- Keep `JWT_SECRET` private and rotate it if exposed.
- Uploaded files are limited to 8 MB and a small MIME allowlist; AI endpoints are rate-limited.
- For production, use HTTPS/WSS, restrictive CORS, a reverse proxy with request limits, database backups, structured monitoring, and a documented data retention policy.

## Deploying the full app on Cloudflare Workers (free plan)

The frontend, AI API routes, and live-game WebSocket endpoint are configured to run on Cloudflare. The Worker serves `client/dist`, handles `/api/*`, and forwards `/live` WebSocket connections to a SQLite-backed Durable Object class. Live-room state is held in memory while connections are active, so rooms are temporary and can disappear after all connections close or the runtime restarts. Saved study sets continue to live in Firebase Firestore.

### One-time setup

1. Confirm Cloudflare Workers & Pages is connected to this GitHub repository and the Worker is named `quizme`.
2. Let the next GitHub deployment pick up `wrangler.jsonc`. It now defines the Worker entry point, static assets, and `LiveRoom` Durable Object.
3. In Cloudflare, open **Workers & Pages → quizme → Settings → Variables and Secrets**. Add `NVIDIA_API_KEY` as a **Secret**. Do not add it to `wrangler.jsonc`, the client, or any `VITE_*` variable.
4. The Firebase web API key, Firebase project ID, frontend origin, and NVIDIA endpoint/model defaults are configured as non-secret Worker variables in `wrangler.jsonc`. The Firebase web API key is the public client key from `client/src/lib/firebase.ts`; it is not a service-account credential.
5. If you use a custom domain, update `PUBLIC_APP_URL` and `CLIENT_ORIGIN` in `wrangler.jsonc` to include the exact production origin, then commit the change so Cloudflare redeploys.
6. Open `https://YOUR-WORKER-URL/health`. A successful response includes `"ok":true`. Then test AI generation while signed in and host/join a live game from two browser sessions.

### Important notes

- No `VITE_API_URL` or `VITE_WS_URL` variables are needed for production. The frontend calls same-origin `/api` and connects to same-origin `/live`.
- The Cloudflare Free plan has usage limits. If you reach a limit, requests may be rejected until usage resets or you change plans.
- AI routes verify the Firebase ID token with Firebase before calling NVIDIA. Keep `NVIDIA_API_KEY` as a Cloudflare Secret.
- Image and TXT uploads are supported in this Worker implementation. PDF text extraction is temporarily unavailable here; paste the text or upload a page image instead. DOCX extraction is not implemented.
- The old Node/Express backend remains in `server/` for local development/reference; it is no longer the deployed production backend.
- Never commit `.env`, service-account JSON files, or NVIDIA keys. Do not expose private server credentials in frontend code.