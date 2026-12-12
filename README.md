# Quizme

Quizme is an AI-powered study platform with account login, saved study sets, editable flashcards, quizzes, an AI study assistant, and real-time PIN-based multiplayer quiz rooms. The interface uses the supplied Quizme logo image and purple dashboard design. Google sign-in and saved study sets use Firebase Authentication and Firestore.

## Requirements

- Node.js 20 or newer (Node 18.18+ may work)
- npm
- Gemini API key for primary AI features and NVIDIA API key for fallback/advanced features

## Quick start

1. Extract this folder and open a terminal in `quizme/`.
2. Install root tooling and application dependencies:

   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   ```

3. For local AI development, set `GEMINI_API_KEY` and `NVIDIA_API_KEY` in the project root `.env`; also set `JWT_SECRET` for the local API. For production, add both provider keys as Cloudflare Worker Secrets. Never put them in `client/.env` or use a `VITE_` prefix.
4. Start both servers:

   ```bash
   npm run dev
   ```

5. Open <http://localhost:5173>. The API and WebSocket server runs on <http://localhost:3001>.

For a production-like local run, build the frontend with `npm run build`, then start the local Node API/WebSocket service with `npm start`. The deployed app uses one Cloudflare Worker for the static frontend and `/api` endpoints, plus a Durable Object for `/live` WebSockets. Production does not need a separate Render service or `VITE_API_URL` / `VITE_WS_URL` build variables.

## Environment variables

| Variable | Where to set it | Description |
|---|---|---|
| `GEMINI_API_KEY` | Cloudflare Worker **Secret** | Primary provider for everyday study requests; never expose in frontend code |
| `NVIDIA_API_KEY` | Cloudflare Worker **Secret** | Advanced reasoning and provider fallback; never expose in frontend code |
| `AI_ADMIN_EMAILS` | `wrangler.jsonc` | Comma-separated verified account emails allowed to edit AI settings |
| `FIREBASE_WEB_API_KEY` | `wrangler.jsonc` | Public Firebase web API key used to verify Google sign-in tokens |
| AI models and provider URLs/enabled flags | Admin dashboard | Saved in the AI gateway Durable Object; provider URLs are restricted to official hosts |
| `PUBLIC_APP_URL` | `wrangler.jsonc` | Public URL used in live-game join links |
| `CLIENT_ORIGIN` | `wrangler.jsonc` | Comma-separated allowed browser origins |
| `JWT_SECRET`, `PORT`, `DATABASE_PATH` | Local Node backend only | Used by the legacy local Express server, not by the Cloudflare deployment |

## What is implemented

- Google sign-in through Firebase Authentication and saved study sets in Firebase Firestore. The Cloudflare AI endpoints verify Firebase ID tokens before processing requests.
- Responsive dashboard with light/dark toggle, library search, set CRUD, manual card creation and review/edit-before-save workflow.
- Flashcards, shuffled multiple choice, written-answer practice, matching, progress indicators, and AI study assistant.
- Gemini-backed routine study features, image/PDF understanding and assistant; NVIDIA-backed advanced reasoning and cross-provider fallback. Model IDs and provider settings are editable in the admin panel.\n- Durable Object AI gateway with a request queue, configurable concurrency and per-user daily limits, 24-hour result caching, in-flight duplicate suppression, exponential retries, provider failover, and daily provider request/rate-limit counters.
- Real-time WebSocket live rooms using a Cloudflare Durable Object, with PINs, host/player roles, lobby updates, synced question progression, scoring, leaderboards, room expiry, and disconnect handling. Live rooms are temporary and may be lost after runtime restarts.
- Supplied logo stored at `client/public/assets/quizme-logo.jpg` and used directly; reference images are retained in the root for design provenance.

## Important limitations / production notes

- Live-game room state is temporary. Durable Objects coordinate all active players, but this implementation does not persist room state across runtime restarts.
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
- `worker/index.js`: Cloudflare API routes, Firebase ID-token verification, NVIDIA AI calls, and the `LiveRoom` Durable Object.
- `wrangler.jsonc`: Worker entry point, static assets, Durable Object binding/migration, and non-secret configuration.
- `server/src/index.js` and `server/src/db.js`: legacy local Node/Express API and SQLite storage for development/reference.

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

## AI configuration and traffic controls

The default model map follows the requested feature split: Gemini 3.5 Flash-Lite for flashcards, quizzes, notes, PDFs, and the general study assistant; Gemini 3.8 Flash for image study material; Nemotron 3 Ultra for difficult explanations and complex math; and Nemotron 3.5 Lightning for advanced problem solving and Gemini fallback.

Open **Settings → AI models and traffic** with a verified account listed in `AI_ADMIN_EMAILS` to change model IDs, choose providers, enable or disable providers, configure provider endpoints, and adjust limits. Endpoint URLs are restricted to the official Gemini and NVIDIA API hosts. API keys stay in Cloudflare Worker Secrets; the dashboard only reports whether a key is present.

The production defaults are 40 AI requests per user per UTC day, 4 concurrent provider requests, a queue capacity of 100 waiting requests, and a 24-hour per-user result cache. Identical requests made while a generation is running share the same in-flight result. Retryable provider failures use exponential backoff; after retries, Quizme attempts the configured other-provider fallback when a key is available.

The admin panel reports provider request counts and HTTP 429 rate-limit responses for the current UTC day. These are application-side observations, not the providers' account quota or billing totals. Check the Gemini and NVIDIA provider consoles for actual quota, rate, and paid-capacity status. Do not rely on free-tier availability for production traffic. Set `GEMINI_API_KEY` and `NVIDIA_API_KEY` in Cloudflare Worker Secrets before enabling the corresponding provider.
