# Quizme

Quizme is an AI-powered study platform with account login, saved study sets, editable flashcards, quizzes, an AI study assistant, and real-time PIN-based multiplayer quiz rooms. The interface uses the supplied Quizme logo image as-is and follows the supplied purple dashboard references. V1 intentionally does not use Firebase.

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

For a production-like local run, build the frontend with `npm run build`, then start the API/WebSocket service with `npm start`. Deploy the contents of `client/dist` to a static host and deploy `server/` as a persistent Node service. Configure the frontend API URL with `VITE_API_URL=https://your-api.example/api` and the WebSocket host with `VITE_WS_URL=your-api.example` at frontend build time. Set `CLIENT_ORIGIN` and `PUBLIC_APP_URL` in the server environment to your production origins.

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

## Deploying the backend for hosted live games (Render)

The Cloudflare Worker serves the frontend only. The Express API and WebSocket endpoint must run as a separate persistent Node.js web service. This repository includes `render.yaml` for that backend.

1. In Render, choose **New → Blueprint** and connect this GitHub repository. Review the `quizme-backend` service before creating it.
2. The backend uses a **paid Render web service** because SQLite needs a persistent disk. The Blueprint mounts a disk at `/var/data` and stores the database at `/var/data/quizme.sqlite`. Do not remove the disk or change the database path to an ephemeral directory.
3. In the backend service's Environment settings, add:
   - `NVIDIA_API_KEY`: your NVIDIA key (server-side secret only).
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: the full service-account JSON as a single environment-variable value, if your app uses Firebase Admin authentication.
   - Confirm `JWT_SECRET` is generated by Render and `CLIENT_ORIGIN` contains your exact Cloudflare frontend origin.
4. Wait for the service to deploy. Open `https://YOUR-RENDER-SERVICE.onrender.com/health`; it should return JSON containing `"ok":true`.
5. In the Cloudflare Workers build settings, add these **build-time** variables using the actual Render service hostname:
   - `VITE_API_URL=https://YOUR-RENDER-SERVICE.onrender.com/api`
   - `VITE_WS_URL=https://YOUR-RENDER-SERVICE.onrender.com`
6. Trigger a new Cloudflare deployment so Vite bakes those values into the frontend bundle. Then hard-refresh Quizme and test hosting/joining a game from two devices.

Use the Render hostname without a trailing slash for `VITE_WS_URL`. The frontend converts HTTPS to secure WSS and appends `/live`. The API URL must include `/api`. Do not put NVIDIA or Firebase service-account secrets in any `VITE_*` variable.

The Blueprint uses one server instance because live rooms are held in memory and the SQLite disk is attached to that instance. Live rooms are temporary; study-set/account database records persist on the disk. Back up the database before destructive changes.
