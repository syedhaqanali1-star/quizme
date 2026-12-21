import { gatewayRequest } from "./ai-gateway.js";
export { AiGateway } from "./ai-gateway.js";
import { towerMethods } from "./tower.js";
import { kitMethods } from "./gamekit.js";
import { bossMethods } from "./boss.js";
import { tugMethods } from "./tug.js";
import { escapeMethods } from "./escape.js";
import { memoryMethods } from "./memory.js";
import { isBadText, maskBadText } from "./filter.js";
import { potatoMethods } from "./potato.js";
import { landMethods } from "./land.js";
import { typingMethods } from "./typing.js";
import { factoryMethods } from "./factory.js";

// Newer game modes live in their own files. Each one adds methods named <prefix>Start,
// <prefix>Decorate, <prefix>Message, <prefix>Host, <prefix>Resume and <prefix>Cleanup.
const GAME_PREFIX = { "tower-defense": "td", "boss-battle": "bb", "tug-of-war": "tw", "escape-room": "er", "memory-rush": "mr", "hot-potato": "hp", "land-grab": "lg", "type-rush": "tr", "study-factory": "fa" };

const DEFAULT_ORIGINS = [
  "https://quizme.syedhaqanali.workers.dev",
  "https://quizme.webryxo.com",
  "http://localhost:5173",
];

function allowedOrigins(env) {
  return String(env.CLIENT_ORIGIN || DEFAULT_ORIGINS.join(","))
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = allowedOrigins(env);
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0],
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function errorResponse(request, env, message, status = 400) {
  return json({ error: message }, status, corsHeaders(request, env));
}

async function verifyFirebaseUser(request, env) {
  const header = request.headers.get("Authorization") || "";
  if (!header.startsWith("Bearer ")) throw Object.assign(new Error("Please sign in to continue."), { status: 401 });
  if (!env.FIREBASE_WEB_API_KEY) throw Object.assign(new Error("Firebase verification is not configured. Add FIREBASE_WEB_API_KEY to Worker variables."), { status: 503 });
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_WEB_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: header.slice(7) }),
    },
  );
  if (!response.ok) throw Object.assign(new Error("Your session expired or could not be verified. Please sign in again."), { status: 401 });
  const data = await response.json();
  const user = data.users?.[0];
  if (!user?.localId) throw Object.assign(new Error("Please sign in to continue."), { status: 401 });
  return { uid: user.localId, email: user.email || "", emailVerified: Boolean(user.emailVerified), name: user.displayName || user.email?.split("@")[0] || "Student" };
}

async function callNvidia(env, messages, useJson = true) {
  if (!env.NVIDIA_API_KEY) throw Object.assign(new Error("AI is not configured yet. Add NVIDIA_API_KEY in Cloudflare Worker secrets."), { status: 503 });
  const base = String(env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1").replace(/\/$/, "");
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.NVIDIA_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.NVIDIA_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b",
      messages,
      // Nemotron 3.5 Super VL defaults to reasoning mode. Disable it for
      // Quizme's direct tutor/card-generation responses so the token budget
      // is spent on the visible answer rather than internal reasoning.
      chat_template_kwargs: { enable_thinking: false },
      temperature: 1,
      top_p: 0.95,
      max_tokens: 4096,
      stream: false,
      ...(useJson ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 240);
    throw Object.assign(new Error(response.status === 401 ? "NVIDIA rejected the API key. Check the NVIDIA_API_KEY secret." : `NVIDIA request failed (${response.status}). ${detail}`), { status: response.status === 401 ? 401 : 502 });
  }
  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

function parseCards(raw) {
  const cleaned = String(raw || "").trim().replace(/^\`\`\`(?:json)?/i, "").replace(/\`\`\`$/, "").trim();
  const parsed = JSON.parse(cleaned);
  const cards = Array.isArray(parsed) ? parsed : parsed.cards;
  if (!Array.isArray(cards)) throw new Error("AI returned no card list. Please try again.");
  return cards.filter((card) => card && typeof card.term === "string" && typeof card.definition === "string" && card.term.trim() && card.definition.trim())
    .slice(0, 100)
    .map((card) => ({
      id: crypto.randomUUID(),
      term: card.term.trim().slice(0, 500),
      definition: card.definition.trim().slice(0, 2000),
      example: typeof card.example === "string" ? card.example.slice(0, 1000) : "",
    }));
}


async function handleApi(request, env) {
  const url = new URL(request.url);
  const headers = corsHeaders(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if ((url.pathname === "/health" || url.pathname === "/api/health") && request.method === "GET") {
    return json({ ok: true, service: "Quizme" }, 200, headers);
  }
  if (url.pathname === "/api/discover" && request.method === "GET") {
    try {
      const stub = env.PUBLISHED_SETS.get(env.PUBLISHED_SETS.idFromName("quizme-published-sets"));
      const response = await stub.fetch("https://published-sets/list" + url.search);
      const payload = await response.json();
      return json(payload, response.status, headers);
    } catch (error) { return errorResponse(request, env, error.message || "Discover is unavailable.", 502); }
  }

  const emailActions = {
    "/api/auth/email/send-code": "send-code",
    "/api/auth/email/verify-code": "verify-code",
    "/api/auth/email/create-account": "create-account",
  };
  const emailAction = emailActions[url.pathname];
  if (emailAction) {
    if (request.method !== "POST") return errorResponse(request, env, "Method not allowed.", 405);
    let input;
    try { input = await request.json(); } catch { return errorResponse(request, env, "Enter the required email details.", 400); }
    const email = String(input.email || "").trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return errorResponse(request, env, "Enter a valid email address.", 400);
    if (!env.EMAIL_OTP) return errorResponse(request, env, "Email verification is not configured for QuizMe.", 503);
    if (emailAction === "verify-code" && !/^\d{6}$/.test(String(input.code || ""))) return errorResponse(request, env, "Enter the six-digit code from your email.", 400);
    if (emailAction === "create-account" && (String(input.password || "").length < 8 || String(input.password || "").length > 128 || !input.verificationToken)) return errorResponse(request, env, "Verify your email and choose a password with at least 8 characters.", 400);
    try {
      const emailHash = await sha256Hex(email);
      const stub = env.EMAIL_OTP.get(env.EMAIL_OTP.idFromName("quizme-email-" + emailHash));
      const response = await stub.fetch("https://email-otp/" + emailAction, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code: input.code, password: input.password, verificationToken: input.verificationToken }),
      });
      const payload = await response.json().catch(() => ({ error: "Email verification returned an invalid response." }));
      return json(payload, response.status, headers);
    } catch (error) {
      return errorResponse(request, env, error.message || "Email verification is temporarily unavailable.", 502);
    }
  }
  const publishPath = url.pathname === "/api/published-sets" && request.method === "POST";
  const unpublishMatch = url.pathname.match(/^\/api\/published-sets\/([^/]+)$/);
  const unpublishPath = Boolean(unpublishMatch && request.method === "DELETE");
  const adminConfigPath = url.pathname === "/api/admin/ai-config";
  const aiPath = url.pathname.startsWith("/api/ai/");
  if (!adminConfigPath && !aiPath && !publishPath && !unpublishPath) return errorResponse(request, env, "Not found.", 404);
  if (!["POST", "DELETE"].includes(request.method) && !(adminConfigPath && (request.method === "GET" || request.method === "PUT"))) return errorResponse(request, env, "Not found.", 404);
  let user;
  try {
    user = await verifyFirebaseUser(request, env);
  } catch (error) {
    return errorResponse(request, env, error.message || "Authentication failed.", error.status || 401);
  }
  try {
    if (publishPath) {
      const input = await request.json();
      const set = normalizePublishedSet(input, user.name);
      const stub = env.PUBLISHED_SETS.get(env.PUBLISHED_SETS.idFromName("quizme-published-sets"));
      const response = await stub.fetch("https://published-sets/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ownerId: user.uid, set }) });
      const payload = await response.json();
      return json(payload, response.status, headers);
    }
    if (unpublishPath) {
      let id;
      try { id = decodeURIComponent(unpublishMatch[1]); } catch { return errorResponse(request, env, "Invalid study set ID.", 400); }
      const stub = env.PUBLISHED_SETS.get(env.PUBLISHED_SETS.idFromName("quizme-published-sets"));
      const response = await stub.fetch("https://published-sets/unpublish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ownerId: user.uid, id }) });
      const payload = await response.json();
      return json(payload, response.status, headers);
    }
    const routed = await gatewayRequest(request, env, user, url.pathname);
    const payload = await routed.json().catch(() => ({ error: "AI service returned an invalid response." }));
    return json(payload, routed.status, headers);
  } catch (error) {
    return errorResponse(request, env, error.message || "AI request failed.", error.status || 502);
  }
}


function normalizePublishedSet(input, ownerName) {
  if (!input || typeof input !== "object") throw Object.assign(new Error("Invalid study set."), { status: 400 });
  const id = String(input.id || "").trim().slice(0, 100);
  const title = String(input.title || "").trim().slice(0, 120);
  const description = String(input.description || "").trim().slice(0, 500);
  if (!id || !title) throw Object.assign(new Error("A study set title is required."), { status: 400 });
  if (!Array.isArray(input.cards) || input.cards.length < 1 || input.cards.length > 100) throw Object.assign(new Error("A published set must contain 1 to 100 cards."), { status: 400 });
  const cards = input.cards.map((card, index) => {
    const term = String(card?.term || "").trim().slice(0, 500);
    const definition = String(card?.definition || "").trim().slice(0, 2000);
    if (!term || !definition) throw Object.assign(new Error("Every published card needs a term and definition."), { status: 400 });
    return { id: String(card.id || "card-" + index).slice(0, 100), term, definition, example: String(card.example || "").slice(0, 1000) };
  });
  return { id, title, description, cards, updatedAt: Number(input.updatedAt) || Date.now(), color: ["blue", "green", "teal"].includes(input.color) ? input.color : "blue", ownerName: String(ownerName || "Student").trim().slice(0, 80) || "Student", publishedAt: Date.now() };
}

export class PublishedSets {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/list" && request.method === "GET") {
      const search = (url.searchParams.get("search") || "").trim().toLowerCase().slice(0, 100);
      const storedSets = [];
      let startAfter;
      while (true) {
        const page = await this.state.storage.list({ prefix: "published:", limit: 1000, ...(startAfter ? { startAfter } : {}) });
        storedSets.push(...page.values());
        if (page.size < 1000) break;
        startAfter = Array.from(page.keys()).pop();
        if (!startAfter) break;
      }
      const sets = storedSets.filter(set => !search || (set.title + " " + set.description + " " + set.ownerName).toLowerCase().includes(search)).sort((a, b) => b.publishedAt - a.publishedAt).map(({ ownerId, ...set }) => set);
      return json({ sets });
    }
    if (url.pathname === "/publish" && request.method === "POST") {
      const payload = await request.json();
      if (!payload.ownerId || !payload.set?.id || !payload.set?.title || !Array.isArray(payload.set.cards)) return json({ error: "Invalid published set." }, 400);
      const existing = await this.state.storage.get("published:" + payload.set.id);
      if (existing && existing.ownerId !== String(payload.ownerId)) return json({ error: "That study set ID is already in use." }, 409);
      if (!existing) {
        const mine = [...(await this.state.storage.list({ prefix: "published:", limit: 1000 })).values()].filter((item) => item?.ownerId === String(payload.ownerId)).length;
        if (mine >= 40) return json({ error: "You have reached the limit of 40 published sets. Unpublish one first." }, 429);
      }
      await this.state.storage.put("published:" + payload.set.id, { ...payload.set, ownerId: String(payload.ownerId) });
      return json({ published: true });
    }
    if (url.pathname === "/unpublish" && request.method === "POST") {
      const payload = await request.json();
      const key = "published:" + String(payload.id || "");
      const existing = await this.state.storage.get(key);
      if (!existing) return json({ error: "Published set not found." }, 404);
      if (existing.ownerId !== String(payload.ownerId || "")) return json({ error: "You can only unpublish your own sets." }, 403);
      await this.state.storage.delete(key);
      return json({ published: false });
    }
    return json({ error: "Not found." }, 404);
  }
}

const AMONG_STATIONS = [{"id": "quiz:0", "room": "quiz", "x": 300, "y": 175}, {"id": "quiz:1", "room": "quiz", "x": 400, "y": 255}, {"id": "hall:0", "room": "hall", "x": 790, "y": 330}, {"id": "hall:1", "room": "hall", "x": 950, "y": 320}, {"id": "rewards:0", "room": "rewards", "x": 1215, "y": 165}, {"id": "rewards:1", "room": "rewards", "x": 1290, "y": 235}, {"id": "players:0", "room": "players", "x": 105, "y": 400}, {"id": "players:1", "room": "players", "x": 210, "y": 545}, {"id": "security:0", "room": "security", "x": 500, "y": 435}, {"id": "security:1", "room": "security", "x": 650, "y": 440}, {"id": "admin:0", "room": "admin", "x": 1060, "y": 525}, {"id": "admin:1", "room": "admin", "x": 1130, "y": 405}, {"id": "nav:0", "room": "nav", "x": 1450, "y": 400}, {"id": "nav:1", "room": "nav", "x": 1560, "y": 500}, {"id": "tasks:0", "room": "tasks", "x": 600, "y": 595}, {"id": "tasks:1", "room": "tasks", "x": 760, "y": 610}, {"id": "storage:0", "room": "storage", "x": 285, "y": 665}, {"id": "storage:1", "room": "storage", "x": 420, "y": 745}, {"id": "comms:0", "room": "comms", "x": 790, "y": 800}, {"id": "comms:1", "room": "comms", "x": 985, "y": 790}, {"id": "launch:0", "room": "launch", "x": 1200, "y": 700}, {"id": "launch:1", "room": "launch", "x": 1330, "y": 785}];
const AMONG_SPAWN = [880, 240];
const AMONG_SPEED = 330;

export class LiveRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.rooms = new Map();
    this.clients = new Map();
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket upgrade required", { status: 426 });
    const pair = new WebSocketPair();
    const clientSocket = pair[0];
    const serverSocket = pair[1];
    serverSocket.accept();
    this.clients.set(serverSocket, { role: null, room: null, playerId: null });
    serverSocket.addEventListener("message", (event) => {
      this.onMessage(serverSocket, event.data).catch(() => this.send(serverSocket, "error", { message: "Could not process that game action." }));
    });
    serverSocket.addEventListener("close", () => this.onClose(serverSocket));
    serverSocket.addEventListener("error", () => this.onClose(serverSocket));
    return new Response(null, { status: 101, webSocket: clientSocket });
  }

  send(ws, type, data = {}) {
    try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, ...data })); } catch {}
  }

  getRoom(pin) {
    const room = this.rooms.get(String(pin || ""));
    if (!room || Date.now() - room.lastActive > 45 * 60 * 1000) {
      if (room) this.rooms.delete(String(pin));
      return null;
    }
    room.lastActive = Date.now();
    return room;
  }

  roomView(room, includeResults = false) {
    const view = this.baseRoomView(room, includeResults);
    if (room.gameMode === "last-standing") this.decorateLosView(room, view);
    { const p = GAME_PREFIX[room.gameMode]; if (p && this[p + "Decorate"]) this[p + "Decorate"](room, view); }
    return view;
  }

  baseRoomView(room, includeResults = false) {
    const players = [...room.players.values()];
    const raceTeams = [...(room.teams?.values() || [])];
    const leaderboard = room.gameMode === "race"
      ? raceTeams.sort((a, b) => (Number(Boolean(b.raceFinishedAt)) - Number(Boolean(a.raceFinishedAt))) || (a.finishedInMs ?? Number.MAX_SAFE_INTEGER) - (b.finishedInMs ?? Number.MAX_SAFE_INTEGER) || (b.raceIndex || 0) - (a.raceIndex || 0) || b.score - a.score).map((team) => {
        const answered = (team.correct || 0) + (team.incorrect || 0);
        return { id: team.id, teamId: team.id, color: team.color ?? 0, resets: team.resets || 0, nickname: team.name, photoURL: room.players.get(team.memberIds[0])?.photoURL || null, memberProfiles: team.memberIds.map((id) => { const member = room.players.get(id); return member ? { id: member.id, nickname: member.nickname, photoURL: member.photoURL || null } : null; }).filter(Boolean), score: team.score, completedQuestions: team.raceIndex || 0, raceFinished: Boolean(team.raceFinishedAt), finishedInMs: team.finishedInMs || null, members: team.memberIds.map((id) => room.players.get(id)?.nickname).filter(Boolean), ...(includeResults ? { correct: team.correct || 0, incorrect: team.incorrect || 0, answered, accuracy: answered ? Math.round((team.correct || 0) / answered * 100) : 0, totalTimeMs: team.totalTime || 0, questionCount: team.raceIndex || 0 } : {}) };
      })
      : players.sort((a, b) => b.score - a.score).map((player) => ({ id: player.id, nickname: player.nickname, photoURL: player.photoURL || null, score: player.score, streak: player.streak || 0, ...(room.gameMode === "among-us" ? { alive: player.alive !== false, ...(includeResults || room.status === "finished" ? { role: player.role } : {}) } : {}), ...(includeResults ? { correct: player.correct || 0, incorrect: player.incorrect || 0, answered: (player.correct || 0) + (player.incorrect || 0), accuracy: ((player.correct || 0) + (player.incorrect || 0)) ? Math.round((player.correct || 0) / ((player.correct || 0) + (player.incorrect || 0)) * 100) : 0, totalTimeMs: player.totalTime || 0, questionCount: player.questionCount || 0 } : {}) }));
    return {
      pin: room.pin,
      setTitle: room.setTitle || "QuizMe game",
      gameMode: room.gameMode || "gold-quest",
      phase: room.phase || null,
      phaseEndsAt: room.phaseEndsAt || null,
      questionDurationSeconds: room.questionDurationSeconds || null,
      status: room.status,
      questionIndex: room.questionIndex,
      durationMinutes: room.durationMinutes,
      teamSize: room.teamSize || 1,
      endsAt: room.endsAt || null,
      raceStartedAt: room.gameMode === "race" ? room.raceStartedAt || null : null,
      amongPhase: room.gameMode === "among-us" ? room.amongPhase : null,
      meetingsUsed: room.gameMode === "among-us" ? room.meetingsUsed || 0 : null,
      meetingsRemaining: room.gameMode === "among-us" ? Math.max(0, 3 - (room.meetingsUsed || 0)) : null,
      meetingCallBy: room.gameMode === "among-us" ? room.meetingCallBy || null : null,
      meetingMessages: room.gameMode === "among-us" ? (room.meetingMessages || []).slice(-40) : [],
      votesCast: room.gameMode === "among-us" ? room.votes?.size || 0 : 0,
      eligibleVoters: room.gameMode === "among-us" ? [...room.players.values()].filter((item) => item.alive !== false).length : 0,
      lastEjection: room.gameMode === "among-us" ? room.lastEjection || null : null,
      alarmUntil: room.gameMode === "among-us" ? room.alarmUntil || 0 : 0,
      sabotageDone: room.gameMode === "among-us" ? room.sabotageDone || 0 : null,
      sabotageGoal: room.gameMode === "among-us" ? room.sabotageGoal || 0 : null,
      amongFeed: room.gameMode === "among-us" ? (room.amongFeed || []).slice(-6) : [],
      impostorsRemaining: room.gameMode === "among-us" ? room.impostorsRemaining : null,
      amongWinner: room.gameMode === "among-us" ? room.amongWinner || null : null,
      tasksDone: room.gameMode === "among-us" ? room.taskDone || 0 : null,
      tasksGoal: room.gameMode === "among-us" ? room.taskGoal || 0 : null,
      totalQuestions: room.questions.length,
      remainingSeconds: room.endsAt ? Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000)) : null,
      players: players.map((player) => { const team = room.teams?.get(player.teamId); return { id: player.id, nickname: player.nickname, photoURL: player.photoURL || null, score: room.gameMode === "race" ? (team?.score || 0) : player.score, connected: player.connected, answer: player.answer !== null, ...(room.gameMode === "race" ? { teamId: team?.id || null, teamName: team?.name || null, completedQuestions: team?.raceIndex || 0, raceFinished: Boolean(team?.raceFinishedAt), finishedInMs: team?.finishedInMs || null } : {}), ...(room.gameMode === "among-us" ? { alive: player.alive !== false, hasAnswered: Boolean(player.activeTask), x: Math.round(player.x || 0), y: Math.round(player.y || 0), color: player.color ?? 0, hasVoted: Boolean(room.votes?.has(player.id)) } : {}) }; }),
      teams: room.gameMode === "race" ? raceTeams.map((team) => ({ id: team.id, name: team.name, color: team.color ?? 0, resets: team.resets || 0, memberIds: team.memberIds, members: team.memberIds.map((id) => room.players.get(id)?.nickname).filter(Boolean), memberProfiles: team.memberIds.map((id) => { const member = room.players.get(id); return member ? { id: member.id, nickname: member.nickname, photoURL: member.photoURL || null } : null; }).filter(Boolean), photoURL: room.players.get(team.memberIds[0])?.photoURL || null, score: team.score, completedQuestions: team.raceIndex || 0, raceFinished: Boolean(team.raceFinishedAt), finishedInMs: team.finishedInMs || null })) : [],
      leaderboard,
      ...(includeResults ? {
        questionStats: room.questions.map((question) => {
          const stat = room.questionStats?.[question.id] || { attempts: 0, correct: 0, totalTime: 0 };
          return { id: question.id, prompt: question.prompt, attempts: stat.attempts, correct: stat.correct, accuracy: stat.attempts ? Math.round(stat.correct / stat.attempts * 100) : 0, averageTimeMs: stat.attempts ? Math.round(stat.totalTime / stat.attempts) : 0 };
        }),
        classSummary: (() => {
          const players = [...room.players.values()];
          const answered = players.reduce((sum, player) => sum + (player.correct || 0) + (player.incorrect || 0), 0);
          const correct = players.reduce((sum, player) => sum + (player.correct || 0), 0);
          return { studentCount: players.length, totalAnswers: answered, averageAccuracy: answered ? Math.round(correct / answered * 100) : 0, averageScore: players.length ? Math.round(players.reduce((sum, player) => sum + player.score, 0) / players.length) : 0 };
        })(),
      } : {}),
      actions: (room.actions || []).slice(-30),
    };
  }

  broadcast(room, type, extra = {}) {
    const hostPayload = JSON.stringify({ type, ...extra, room: this.roomView(room, type === "finished") });
    const resultPayload = type === "finished" ? this.roomView(room, false) : null;
    for (const player of room.players.values()) {
      try {
        if (player.ws?.readyState === WebSocket.OPEN) {
          const raceTeam = room.gameMode === "race" ? room.teams?.get(player.teamId) : null;
          const playerPayload = type === "finished" ? JSON.stringify({
            type, ...extra, room: resultPayload,
            playerResult: {
              id: player.id, nickname: player.nickname, photoURL: player.photoURL || null, teamId: raceTeam?.id || null, teamName: raceTeam?.name || null, score: raceTeam?.score ?? player.score,
              correct: raceTeam?.correct ?? (player.correct || 0), incorrect: raceTeam?.incorrect ?? (player.incorrect || 0),
              totalAnswered: raceTeam ? (raceTeam.correct || 0) + (raceTeam.incorrect || 0) : (player.correct || 0) + (player.incorrect || 0),
              accuracy: raceTeam ? (raceTeam.correct + raceTeam.incorrect ? Math.round(raceTeam.correct / (raceTeam.correct + raceTeam.incorrect) * 100) : 0) : (player.correct + player.incorrect ? Math.round(player.correct / (player.correct + player.incorrect) * 100) : 0),
              answers: player.answers || [],
              bestStreak: player.bestStreak || 0,
              ...(room.gameMode === "race" ? { completedQuestions: raceTeam?.raceIndex || 0, raceFinished: Boolean(raceTeam?.raceFinishedAt), finishedInMs: raceTeam?.finishedInMs || null } : {}),
              ...(room.gameMode === "among-us" ? { role: player.role, alive: player.alive !== false } : {}),
              ...(room.gameMode === "last-standing" ? { alive: player.alive !== false, lives: player.lives || 0, eliminatedRound: player.eliminatedRound ?? null, isWinner: room.losWinnerId === player.id } : {}),
            },
          }) : hostPayload;
          player.ws.send(playerPayload);
        }
      } catch {}
    }
    try { if (room.hostWs?.readyState === WebSocket.OPEN) room.hostWs.send(hostPayload); } catch {}
  }


  action(room, text) {
    room.actions ||= [];
    room.actions.push({ id: crypto.randomUUID(), text, at: Date.now() });
    room.actions = room.actions.slice(-50);
  }

  sendQuestion(room, player) {
    if (!player?.ws || room.status !== "playing") return;
    if (!player.bag?.length) player.bag = this.shuffledRaceOrder(room.questions.length);
    const source = room.questions[player.bag.pop()];
    const correctText = source.choices[source.correctIndex];
    const choices = source.choices.map((text) => ({ text, correct: text === correctText })).sort(() => Math.random() - 0.5);
    player.activeQuestion = { questionId: source.id, prompt: source.prompt, choices: choices.map((choice) => choice.text), correctIndex: choices.findIndex((choice) => choice.correct) };
    player.answer = null;
    player.chests = null;
    player.questionStarted = Date.now();
    player.questionCount = (player.questionCount || 0) + 1;
    this.send(player.ws, "question", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: player.questionCount - 1, total: room.questions.length, streak: player.streak || 0, room: this.roomView(room) });
  }

  // Blooket-style chests: three hidden outcomes are rolled when a player answers correctly.
  rollChests(room, player) {
    const multiplier = 1 + Math.min(Math.max((player.streak || 1) - 1, 0), 9) * 0.1;
    const round5 = (value) => Math.max(5, Math.round(value / 5) * 5);
    const hasRichTarget = [...room.players.values()].some((other) => other.id !== player.id && other.score > 0);
    const roll = () => {
      const r = Math.random();
      if (r < 0.5) return { type: "gold", amount: round5((40 + Math.floor(Math.random() * 8) * 10) * multiplier) };
      if (r < 0.62) return { type: "jackpot", amount: round5((250 + Math.floor(Math.random() * 5) * 25) * multiplier) };
      if (r < 0.82 && hasRichTarget) return { type: "steal", percent: 10 + Math.floor(Math.random() * 3) * 5 };
      if (r < 0.92) return { type: "goblin", percent: 10 };
      return { type: "gold", amount: round5(60 * multiplier) };
    };
    const chests = [roll(), roll(), roll()];
    if (!chests.some((chest) => chest.type === "gold" || chest.type === "jackpot")) chests[Math.floor(Math.random() * 3)] = { type: "gold", amount: round5(70 * multiplier) };
    return chests;
  }

  recordGoldAnswer(room, player, choice, ws) {
    const question = player?.activeQuestion;
    if (!player || room.status !== "playing" || player.answer !== null || !question || player.chests) return;
    if (room.endsAt && Date.now() >= room.endsAt) { this.finishRoom(room); return; }
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
    const elapsed = Math.max(0, Date.now() - (player.questionStarted || Date.now()));
    player.answer = choice; player.totalTime += elapsed;
    const correct = choice === question.correctIndex;
    player.answers ||= [];
    player.answers.push({ prompt: question.prompt, selectedText: question.choices[choice], correctText: question.choices[question.correctIndex], correct });
    const questionStat = room.questionStats?.[question.questionId];
    if (questionStat) { questionStat.attempts++; questionStat.totalTime += elapsed; if (correct) questionStat.correct++; }
    if (correct) {
      player.correct++;
      player.streak = (player.streak || 0) + 1;
      player.bestStreak = Math.max(player.bestStreak || 0, player.streak);
      player.chests = this.rollChests(room, player);
      this.send(ws, "goldCorrect", { correctIndex: question.correctIndex, streak: player.streak, chestCount: player.chests.length, score: player.score });
      if (player.chestTimeout) clearTimeout(player.chestTimeout);
      const pin = room.pin, id = player.id;
      player.chestTimeout = setTimeout(() => { const activeRoom = this.rooms.get(pin), activePlayer = activeRoom?.players.get(id); if (activePlayer?.chests) this.openGoldChest(activeRoom, activePlayer, -1); }, 9000);
    } else {
      player.incorrect++;
      player.streak = 0;
      this.send(ws, "answerResult", { correct: false, correctIndex: question.correctIndex, score: player.score, pointsDelta: 0, streak: 0 });
      this.scheduleNext(room, player, 2600);
    }
    this.broadcast(room, "scores");
  }

  openGoldChest(room, player, index) {
    if (!player?.chests || room.status !== "playing") return;
    if (player.chestTimeout) clearTimeout(player.chestTimeout);
    player.chestTimeout = null;
    const chests = player.chests;
    player.chests = null;
    const picked = Number.isInteger(index) && index >= 0 && index < chests.length ? index : Math.floor(Math.random() * chests.length);
    const chest = chests[picked];
    let delta = 0, text = "", victim = null, stolen = 0, kind = chest.type;
    if (chest.type === "gold" || chest.type === "jackpot") {
      delta = chest.amount; text = chest.type === "jackpot" ? `JACKPOT! +${delta} gold` : `+${delta} gold`;
    } else if (chest.type === "steal") {
      const targets = [...room.players.values()].filter((other) => other.id !== player.id && other.score > 0);
      victim = targets[Math.floor(Math.random() * targets.length)] || null;
      if (victim) {
        stolen = Math.max(1, Math.floor(victim.score * chest.percent / 100));
        victim.score -= stolen; delta = stolen;
        text = `You stole ${stolen} gold from ${victim.nickname}!`;
        this.send(victim.ws, "goldStolen", { by: player.nickname, amount: stolen, score: victim.score });
        this.action(room, `${player.nickname} stole ${stolen} gold from ${victim.nickname}!`);
      } else { kind = "gold"; delta = 50; text = "+50 gold"; }
    } else {
      const loss = Math.floor(Math.max(0, player.score) * chest.percent / 100);
      delta = -loss; text = loss ? `A gold goblin took ${loss} gold!` : "A gold goblin found nothing to take.";
      this.action(room, `${player.nickname} met a gold goblin and lost ${loss} gold.`);
    }
    player.score = Math.max(0, player.score + delta);
    if (kind === "jackpot") this.action(room, `${player.nickname} hit the JACKPOT for ${delta} gold!`);
    this.send(player.ws, "goldChestResult", { picked, kind, delta, text, victimName: victim?.nickname || null, score: player.score, streak: player.streak || 0, chests: chests.map((entry) => ({ type: entry.type, amount: entry.amount || null, percent: entry.percent || null })) });
    this.broadcast(room, "scores");
    this.scheduleNext(room, player, 3200);
  }

  sendTreasureQuestion(room, player) {
    if (!player || room.status !== "playing" || player.treasureFinishedAt) return;
    const index = player.treasureIndex || 0;
    const source = room.questions[index];
    if (!source) return this.finishTreasurePlayer(room, player);
    const choices = source.choices.map((text, choiceIndex) => ({ text, correct: choiceIndex === source.correctIndex })).sort(() => Math.random() - 0.5);
    player.answer = null;
    player.activeQuestion = { questionId: source.id, prompt: source.prompt, choices: choices.map((entry) => entry.text), correctIndex: choices.findIndex((entry) => entry.correct) };
    player.questionStarted = Date.now();
    player.questionCount = index + 1;
    player.questionDeadline = player.questionStarted + room.questionDurationSeconds * 1000;
    if (player.ws) this.send(player.ws, "treasureQuestion", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index, total: room.questions.length, questionDurationSeconds: room.questionDurationSeconds, questionDeadline: player.questionDeadline, treasureDifficulty: room.treasureDifficulty, completedQuestions: index, rewards: player.rewards || 0, room: this.roomView(room) });
    this.armTreasureQuestionTimeout(room, player, room.questionDurationSeconds * 1000);
  }

  armTreasureQuestionTimeout(room, player, delayMs) {
    if (player.treasureTimeout) clearTimeout(player.treasureTimeout);
    const playerId = player.id, questionIndex = player.treasureIndex, deadline = player.questionDeadline, pin = room.pin;
    player.treasureTimeout = setTimeout(() => { const activeRoom = this.rooms.get(pin), activePlayer = activeRoom?.players.get(playerId); if (activeRoom?.status === "playing" && activePlayer?.treasureIndex === questionIndex && activePlayer?.questionDeadline === deadline && activePlayer?.activeQuestion) { activePlayer.incorrect = (activePlayer.incorrect || 0) + 1; activePlayer.activeQuestion = null; activePlayer.answer = null; activePlayer.treasureTimeout = null; if (activePlayer.ws) this.send(activePlayer.ws, "treasureTimeout", { completedQuestions: questionIndex, score: activePlayer.score }); this.action(activeRoom, `${activePlayer.nickname} ran out of time at location ${questionIndex + 1}.`); this.sendTreasureQuestion(activeRoom, activePlayer); this.broadcast(activeRoom, "treasureProgress"); } }, Math.max(0, delayMs));
  }

  finishTreasurePlayer(room, player) {
    if (!player || player.treasureFinishedAt) return;
    player.treasureFinishedAt = Date.now();
    player.finishedInMs = Math.max(0, player.treasureFinishedAt - (room.treasureStartedAt || player.treasureFinishedAt));
    player.activeQuestion = null;
    player.answer = null;
    if (player.treasureTimeout) clearTimeout(player.treasureTimeout);
    player.treasureTimeout = null;
    this.action(room, `${player.nickname} discovered the final treasure in ${(player.finishedInMs / 1000).toFixed(1)} seconds.`);
    this.send(player.ws, "treasureComplete", { completedQuestions: room.questions.length, total: room.questions.length, finishedInMs: player.finishedInMs, score: player.score, correct: player.correct || 0, rewards: player.rewards || 0 });
    this.finishRoom(room);
  }

  recordTreasureAnswer(room, player, choice, questionIndex, ws) {
    if (room.status !== "playing" || !player || player.treasureFinishedAt || !player.activeQuestion || player.answer !== null || questionIndex !== player.treasureIndex || Date.now() > player.questionDeadline) return;
    if (!Number.isInteger(choice) || choice < 0 || choice >= player.activeQuestion.choices.length) return;
    const question = player.activeQuestion;
    const elapsed = Math.max(0, Date.now() - player.questionStarted);
    const correct = choice === question.correctIndex;
    player.answer = choice;
    if (player.treasureTimeout) clearTimeout(player.treasureTimeout);
    player.treasureTimeout = null;
    player.totalTime = (player.totalTime || 0) + elapsed;
    player.answers ||= [];
    player.answers[player.treasureIndex] = { prompt: question.prompt, selectedText: question.choices[choice], correctText: question.choices[question.correctIndex], correct, responseTimeMs: elapsed };
    const stat = room.questionStats?.[question.questionId];
    if (stat) { stat.attempts++; if (correct) stat.correct++; stat.totalTime += elapsed; }
    if (!correct) {
      player.incorrect = (player.incorrect || 0) + 1;
      player.answer = null;
      player.activeQuestion = null;
      this.send(ws, "treasureAnswer", { correct: false, correctIndex: question.correctIndex, score: player.score, pointsDelta: 0, completedQuestions: player.treasureIndex, rewards: player.rewards || 0 });
      this.action(room, `${player.nickname} needs another try at location ${player.treasureIndex + 1}.`);
      this.sendTreasureQuestion(room, player);
      this.broadcast(room, "treasureProgress");
      return;
    }
    const difficultyMultiplier = { easy: 1, medium: 1.25, hard: 1.5 }[room.treasureDifficulty] || 1;
    const locationPoints = Math.round((500 + Math.max(0, Math.min(300, 300 - Math.floor(elapsed / 1000) * 10))) * difficultyMultiplier);
    player.correct = (player.correct || 0) + 1;
    player.score += locationPoints;
    player.rewards = (player.rewards || 0) + 1;
    player.treasureIndex++;
    player.answer = null;
    player.activeQuestion = null;
    this.send(ws, "treasureAnswer", { correct: true, score: player.score, pointsDelta: locationPoints, completedQuestions: player.treasureIndex, rewards: player.rewards, correctIndex: question.correctIndex });
    this.action(room, `${player.nickname} unlocked location ${player.treasureIndex} and collected a coin.`);
    if (player.treasureIndex >= room.questions.length) {
      this.finishTreasurePlayer(room, player);
      return;
    }
    this.sendTreasureQuestion(room, player);
    this.broadcast(room, "treasureProgress");
  }

  assignRaceTeam(room, player, forceNew = false) {
    let team = !forceNew ? [...room.teams.values()].find((candidate) => candidate.memberIds.length < room.teamSize && !candidate.raceFinishedAt) : null;
    if (!team) {
      const number = room.teams.size + 1;
      team = { id: crypto.randomUUID(), name: room.teamSize === 1 ? player.nickname : this.raceTeamName(number - 1), color: (number - 1) % 8, resets: 0, memberIds: [], score: 0, correct: 0, incorrect: 0, totalTime: 0, raceIndex: 0, questionVersion: 0, questionOrder: this.shuffledRaceOrder(room.questions.length), raceStartedAt: room.raceStartedAt || Date.now(), raceFinishedAt: null, finishedInMs: null, attempted: new Set() };
      room.teams.set(team.id, team);
    }
    team.memberIds.push(player.id);
    player.teamId = team.id;
    player.score = team.score;
    return team;
  }

  raceTeamName(index) {
    const names = ["Teal Tigers", "Lime Llamas", "Coral Comets", "Blue Badgers", "Amber Owls", "Mint Meerkats", "Violet Voyagers", "Pink Pandas", "Silver Sharks", "Golden Geckos", "Ruby Rockets", "Jade Jaguars"];
    return names[index % names.length] + (index >= names.length ? " " + (Math.floor(index / names.length) + 1) : "");
  }

  // Quizlet Live-style: shuffle everyone into balanced random teams when the race starts.
  formRaceTeams(room) {
    const size = room.teamSize || 1;
    const players = [...room.players.values()].sort(() => Math.random() - 0.5);
    room.teams = new Map();
    const teamCount = Math.max(1, Math.ceil(players.length / size));
    const buckets = Array.from({ length: teamCount }, () => []);
    players.forEach((player, index) => buckets[index % teamCount].push(player));
    const nameOrder = Array.from({ length: teamCount }, (_, index) => index).sort(() => Math.random() - 0.5);
    buckets.forEach((members, index) => {
      if (!members.length) return;
      const team = { id: crypto.randomUUID(), name: size === 1 ? members[0].nickname : this.raceTeamName(nameOrder[index]), color: size === 1 ? index % 8 : nameOrder[index] % 8, resets: 0, memberIds: members.map((member) => member.id), score: 0, correct: 0, incorrect: 0, totalTime: 0, raceIndex: 0, questionVersion: 0, questionOrder: this.shuffledRaceOrder(room.questions.length), raceStartedAt: null, raceFinishedAt: null, finishedInMs: null, attempted: new Set() };
      room.teams.set(team.id, team);
      members.forEach((member) => { member.teamId = team.id; member.score = 0; });
    });
  }

  beginRace(room) {
    if (room.status !== "playing") return;
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    room.phase = null; room.phaseEndsAt = null;
    room.raceStartedAt = Date.now();
    for (const team of room.teams.values()) { team.raceIndex = 0; team.questionVersion = 0; team.questionOrder = this.shuffledRaceOrder(room.questions.length); team.raceStartedAt = room.raceStartedAt; team.raceFinishedAt = null; team.finishedInMs = null; team.score = 0; team.correct = 0; team.incorrect = 0; team.totalTime = 0; team.resets = 0; team.attempted.clear(); }
    for (const player of room.players.values()) { player.raceIndex = 0; player.raceStartedAt = room.raceStartedAt; player.raceFinishedAt = null; player.finishedInMs = null; player.answers = []; player.correct = 0; player.incorrect = 0; player.score = 0; player.totalTime = 0; }
    for (const team of room.teams.values()) this.sendRaceTeamQuestion(room, team);
    this.broadcast(room, "raceProgress");
  }

  resumePlayer(room, player, ws) {
    { const p = GAME_PREFIX[room.gameMode]; if (p && this[p + "Resume"]) return this[p + "Resume"](room, player, ws); }
    if (room.gameMode === "last-standing") return this.sendLosState(room, player);
    if (room.gameMode === "among-us") return this.sendAmongState(room, player);
    if (room.gameMode === "race") {
      const team = room.teams?.get(player.teamId);
      if (!team) return;
      if (room.phase === "teamReveal") return this.send(ws, "raceTeamReveal", { teamId: team.id, teamName: team.name, color: team.color ?? 0, members: team.memberIds.map((id) => room.players.get(id)?.nickname).filter(Boolean), phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) });
      if (!team.raceFinishedAt) this.sendRaceTeamQuestion(room, team);
      else this.send(ws, "raceComplete", { completedQuestions: team.raceIndex, total: room.questions.length, finishedInMs: team.finishedInMs, score: team.score, accuracy: team.correct + team.incorrect ? Math.round(team.correct / (team.correct + team.incorrect) * 100) : 0, teamId: team.id, teamName: team.name });
      return;
    }
    if (room.gameMode === "classroom-quiz") {
      const q = this.classQuestion(room);
      if (room.phase === "question" && q) { player.activeQuestion = { questionId: room.questionIndex, ...q }; this.send(ws, "classQuestion", { question: { prompt: q.prompt, choices: q.choices }, index: room.questionIndex, total: room.questions.length, startsAt: room.questionStarted, phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) }); if (player.answer !== null) this.send(ws, "classAnswerRecorded", { answered: true }); }
      else if (room.phase === "reveal" && q) this.send(ws, "classReveal", { question: q, result: player.answers?.[room.questionIndex] || null, index: room.questionIndex, total: room.questions.length, phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) });
      else this.send(ws, "classPreview", { index: room.questionIndex, total: room.questions.length, phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) });
      return;
    }
    if (player.chests) this.send(ws, "goldCorrect", { correctIndex: player.activeQuestion?.correctIndex, streak: player.streak || 0, chestCount: player.chests.length, score: player.score });
    else if (player.activeQuestion && player.answer === null) this.send(ws, "question", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: (player.questionCount || 1) - 1, total: room.questions.length, streak: player.streak || 0, room: this.roomView(room) });
    else this.scheduleNext(room, player, 400);
  }

  shuffledRaceOrder(count) {
    const order = Array.from({ length: count }, (_, index) => index);
    for (let index = order.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
    }
    return order;
  }

  sendRaceQuestion(room, player) {
    const team = room.teams?.get(player?.teamId);
    if (!player?.ws || room.status !== "playing" || !team || team.raceFinishedAt) return;
    const index = team.raceIndex || 0;
    const questionIndex = team.questionOrder?.[index] ?? index;
    const source = room.questions[questionIndex];
    if (!source) return this.finishRaceTeam(room, team);
    const activeMembers = team.memberIds.map((id) => room.players.get(id)).filter((member) => member?.connected);
    const answerHolderId = activeMembers[index % Math.max(activeMembers.length, 1)]?.id || player.id;
    const isAnswerHolder = answerHolderId === player.id;
    const choices = isAnswerHolder ? source.choices : source.choices.filter((_, choiceIndex) => choiceIndex !== source.correctIndex);
    const shuffled = choices.map((text) => ({ text, correct: isAnswerHolder && text === source.choices[source.correctIndex] })).sort(() => Math.random() - 0.5);
    player.answer = null;
    player.activeQuestion = { questionId: questionIndex, raceIndex: index, prompt: source.prompt, choices: shuffled.map((choice) => choice.text), correctIndex: shuffled.findIndex((choice) => choice.correct) };
    player.questionStarted = Date.now();
    player.questionCount = index + 1;
    player.score = team.score;
    this.send(player.ws, "raceQuestion", { question: { prompt: source.prompt, choices: player.activeQuestion.choices }, index, questionIndex, questionVersion: team.questionVersion || 0, total: room.questions.length, teamId: team.id, teamName: team.name, teamSize: room.teamSize, teamScore: team.score, completedQuestions: team.raceIndex, room: this.roomView(room) });
  }

  sendRaceTeamQuestion(room, team) {
    team.questionVersion = (team.questionVersion || 0) + 1;
    for (const id of team.memberIds) { const player = room.players.get(id); if (player?.connected) this.sendRaceQuestion(room, player); }
  }

  finishRaceTeam(room, team) {
    if (team.raceFinishedAt) return;
    team.raceFinishedAt = Date.now();
    team.finishedInMs = Math.max(0, team.raceFinishedAt - team.raceStartedAt);
    team.memberIds.forEach((id) => { const player = room.players.get(id); if (player) { player.activeQuestion = null; player.answer = null; player.score = team.score; if (player.ws) this.send(player.ws, "raceComplete", { completedQuestions: team.raceIndex || room.questions.length, total: room.questions.length, finishedInMs: team.finishedInMs, score: team.score, accuracy: team.correct + team.incorrect ? Math.round(team.correct / (team.correct + team.incorrect) * 100) : 0, teamId: team.id, teamName: team.name }); } });
    this.action(room, `${team.name} finished the race in ${(team.finishedInMs / 1000).toFixed(1)} seconds.`);
    this.finishRoom(room);
  }

  recordRaceAnswer(room, player, choice, questionIndex, questionVersion, ws) {
    const team = room.teams?.get(player?.teamId);
    const question = player?.activeQuestion;
    if (room.status !== "playing" || !player || !team || team.raceFinishedAt || !question || questionIndex !== team.raceIndex || questionVersion !== team.questionVersion || team.attempted.has(player.id)) return;
    if (!Number.isInteger(choice) || choice < 0 || choice >= question.choices.length) return;
    const elapsed = Math.max(0, Date.now() - player.questionStarted);
    const correct = choice === question.correctIndex;
    team.attempted.add(player.id);
    team.totalTime = (team.totalTime || 0) + elapsed;
    player.totalTime = (player.totalTime || 0) + elapsed;
    player.answers ||= [];
    const points = correct ? Math.max(100, 1000 - Math.round(Math.min(elapsed, 30000) / 30000 * 900)) : 0;
    player.answers[question.raceIndex ?? question.questionId] = { prompt: question.prompt, selectedText: question.choices[choice], correctText: question.correctIndex >= 0 ? question.choices[question.correctIndex] : "Not shown to this teammate", correct, score: points, responseTimeMs: elapsed };
    const stat = room.questionStats?.[question.questionId];
    if (stat) { stat.attempts++; stat.totalTime += elapsed; if (correct) stat.correct++; }
    player.activeQuestion = null;
    if (correct) {
      team.correct++; player.correct = (player.correct || 0) + 1; team.score += points;
      team.raceIndex++;
      team.attempted.clear();
      team.memberIds.forEach((id) => { const member = room.players.get(id); if (member) { member.score = team.score; member.raceIndex = team.raceIndex; } });
      this.action(room, `${player.nickname} cleared a question for ${team.name}, earning ${points} speed points.`);
      if (team.raceIndex >= room.questions.length) this.finishRaceTeam(room, team);
      else this.sendRaceTeamQuestion(room, team);
    } else {
      player.incorrect = (player.incorrect || 0) + 1;
      team.incorrect++;
      // A wrong answer sets the team back 5 cards (never below card 1); points are kept.
      const before = team.raceIndex;
      team.resets = (team.resets || 0) + 1;
      team.raceIndex = Math.max(0, team.raceIndex - 5);
      const lost = before - team.raceIndex;
      team.memberIds.forEach((id) => { const member = room.players.get(id); if (!member) return; member.raceIndex = team.raceIndex; if (member.ws?.readyState === WebSocket.OPEN) this.send(member.ws, "raceMiss", { answeredBy: player.id, answeredByName: player.nickname, teamScore: team.score, completedQuestions: team.raceIndex, lost }); });
      team.attempted.clear();
      this.action(room, `${team.name} missed a question and went back ${lost} card${lost === 1 ? "" : "s"}.`);
      this.sendRaceTeamQuestion(room, team);
    }
    this.broadcast(room, "raceProgress");
  }

  classQuestion(room) {
    const question = room.questions[room.questionIndex];
    return question ? { prompt: question.prompt, choices: question.choices, correctIndex: question.correctIndex } : null;
  }

  classSend(room, type, extra = {}) {
    const question = extra.question || this.classQuestion(room);
    const hostPayload = JSON.stringify({ type, ...extra, question, room: this.roomView(room) });
    try { if (room.hostWs?.readyState === WebSocket.OPEN) room.hostWs.send(hostPayload); } catch {}
    for (const player of room.players.values()) {
      if (player.ws?.readyState !== WebSocket.OPEN) continue;
      const playerExtra = { ...extra };
      if (playerExtra.question && type !== "classReveal") playerExtra.question = { prompt: playerExtra.question.prompt, choices: playerExtra.question.choices };
      if (type === "classPreview") delete playerExtra.question;
      if (type === "classReveal") playerExtra.question = { prompt: question?.prompt, choices: question?.choices, correctIndex: question?.correctIndex };
      if (type === "classReveal") playerExtra.result = player.answers?.[room.questionIndex] || null;
      try { player.ws.send(JSON.stringify({ type, ...playerExtra, room: this.roomView(room) })); } catch {}
    }
  }

  beginClassPreview(room, index) {
    if (room.status !== "playing") return;
    if (index >= room.questions.length) return this.finishRoom(room);
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    room.questionIndex = index;
    room.phase = "preview";
    room.phaseEndsAt = Date.now() + 5000;
    room.players.forEach(player => { player.answer = null; player.activeQuestion = null; });
    this.classSend(room, "classPreview", { index, total: room.questions.length, phaseEndsAt: room.phaseEndsAt, question: this.classQuestion(room) });
    const pin = room.pin;
    room.phaseTimeout = setTimeout(() => { const current = this.rooms.get(pin); if (current?.status === "playing" && current.phase === "preview") this.showClassQuestion(current); }, 5000);
  }

  showClassQuestion(room) {
    if (room.status !== "playing" || room.phase !== "preview") return;
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    const source = room.questions[room.questionIndex];
    if (!source) return this.finishRoom(room);
    room.phase = "question";
    // Give every connected screen time to receive the shared prompt before
    // the answer clock starts. The displayed timer begins at the full value.
    room.questionStarted = Date.now() + 1000;
    room.phaseEndsAt = room.questionStarted + room.questionDurationSeconds * 1000;
    for (const player of room.players.values()) {
      player.answer = null;
      player.activeQuestion = { questionId: source.id, prompt: source.prompt, choices: source.choices, correctIndex: source.correctIndex };
      player.questionStarted = room.questionStarted;
      player.questionCount = (player.questionCount || 0) + 1;
    }
    this.classSend(room, "classQuestion", { index: room.questionIndex, total: room.questions.length, startsAt: room.questionStarted, phaseEndsAt: room.phaseEndsAt, question: this.classQuestion(room) });
    const pin = room.pin;
    room.phaseTimeout = setTimeout(() => { const current = this.rooms.get(pin); if (current?.status === "playing" && current.phase === "question") this.revealClassQuestion(current); }, room.questionDurationSeconds * 1000 + 1000);
  }

  recordClassAnswer(room, player, choice, ws) {
    if (room.phase !== "question" || Date.now() < room.questionStarted || player.answer !== null || !player.activeQuestion) return;
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
    player.answer = choice;
    player.answerAt = Date.now();
    const q = player.activeQuestion;
    player.answers ||= [];
    player.answers[room.questionIndex] = { prompt: q.prompt, selectedText: q.choices[choice], correctText: q.choices[q.correctIndex], correct: choice === q.correctIndex, score: 0, points: 0, streak: 0 };
    this.send(ws, "classAnswerRecorded", { answered: true });
    const players = [...room.players.values()];
    const answeredCount = players.filter(p => p.answer !== null).length;
    this.classSend(room, "classProgress", { index: room.questionIndex, total: room.questions.length, answeredCount });
    if (players.length > 0 && answeredCount === players.length) this.revealClassQuestion(room);
  }

  revealClassQuestion(room) {
    if (room.status !== "playing" || room.phase !== "question") return;
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    const question = this.classQuestion(room);
    const players = [...room.players.values()];
    const limitMs = Math.max(1000, room.questionDurationSeconds * 1000);
    const previousRank = new Map(players.slice().sort((a, b) => b.score - a.score).map((player, index) => [player.id, index + 1]));
    const choiceCounts = [0, 0, 0, 0];
    let correctCount = 0, wrongCount = 0, unansweredCount = 0, correctTime = 0;
    for (const player of players) {
      player.answers ||= [];
      if (player.answer === null) {
        unansweredCount++;
        player.incorrect = (player.incorrect || 0) + 1;
        player.streak = 0;
        player.answers[room.questionIndex] = { prompt: question.prompt, selectedText: "No answer", correctText: question.choices[question.correctIndex], correct: false, score: 0, points: 0, streak: 0 };
        continue;
      }
      choiceCounts[player.answer]++;
      if (player.answer === question.correctIndex) {
        const elapsed = Math.min(limitMs, Math.max(0, (player.answerAt || room.questionStarted) - room.questionStarted));
        const speedPoints = Math.round(1000 * (1 - (elapsed / limitMs) / 2));
        player.streak = (player.streak || 0) + 1;
        player.bestStreak = Math.max(player.bestStreak || 0, player.streak);
        const streakBonus = Math.min(500, (player.streak - 1) * 100);
        const points = speedPoints + streakBonus;
        player.score += points;
        player.correct = (player.correct || 0) + 1;
        player.totalTime = (player.totalTime || 0) + elapsed;
        correctCount++; correctTime += elapsed;
        Object.assign(player.answers[room.questionIndex], { correct: true, score: points, points, speedPoints, streakBonus, streak: player.streak });
      } else {
        wrongCount++;
        player.incorrect = (player.incorrect || 0) + 1;
        player.streak = 0;
        Object.assign(player.answers[room.questionIndex], { correct: false, score: 0, points: 0, streak: 0 });
      }
    }
    const ranked = players.slice().sort((a, b) => b.score - a.score);
    ranked.forEach((player, index) => {
      const entry = player.answers[room.questionIndex];
      if (!entry) return;
      const ahead = ranked[index - 1];
      Object.assign(entry, { rank: index + 1, rankChange: (previousRank.get(player.id) || index + 1) - (index + 1), totalPlayers: ranked.length, totalScore: player.score, behindName: ahead?.nickname || null, behindBy: ahead ? Math.max(0, ahead.score - player.score) : 0 });
    });
    const stat = room.questionStats?.[room.questionIndex];
    if (stat) { stat.attempts = players.length; stat.correct = correctCount; stat.totalTime = correctTime; }
    room.phase = "reveal";
    room.phaseEndsAt = Date.now() + 8000;
    this.classSend(room, "classReveal", { index: room.questionIndex, total: room.questions.length, correctCount, wrongCount, unansweredCount, answeredCount: players.length - unansweredCount, choiceCounts, phaseEndsAt: room.phaseEndsAt, question });
    const pin = room.pin;
    room.phaseTimeout = setTimeout(() => { const current = this.rooms.get(pin); if (current?.status === "playing" && current.phase === "reveal") this.beginClassPreview(current, current.questionIndex + 1); }, 8000);
  }

  scheduleNext(room, player, delay = 1100) {
    const pin = room.pin, id = player.id;
    setTimeout(() => {
      const activeRoom = this.rooms.get(pin), activePlayer = activeRoom?.players.get(id);
      if (activeRoom?.status === "playing" && activePlayer?.connected && !(activeRoom.endsAt && Date.now() >= activeRoom.endsAt)) this.sendQuestion(activeRoom, activePlayer);
      else if (activeRoom?.status === "playing" && Date.now() >= activeRoom.endsAt) this.finishRoom(activeRoom);
    }, delay);
  }

  // ------------------------------------------------------------------
  // Among Us (map): players walk between rooms, do tasks by answering a
  // question, hold meetings (5 power) and investigate (3 power).
  // ------------------------------------------------------------------
  amongWinState(room) {
    const impostors = [...room.players.values()].filter((player) => player.role === "imposter" && player.alive !== false).length;
    room.impostorsRemaining = impostors;
    if (room.taskGoal && room.taskDone >= room.taskGoal) return "crewmates";
    if (impostors === 0) return "crewmates";
    if (room.sabotageGoal && room.sabotageDone >= room.sabotageGoal) return "imposters";
    return null;
  }

  amongClearTimers(room) {
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    if (room.amongProgressTimer) clearTimeout(room.amongProgressTimer);
    room.amongProgressTimer = null;
    if (room.posTimer) clearTimeout(room.posTimer);
    room.posTimer = null;
    for (const player of room.players.values()) { clearTimeout(player.moveTimer); if (player.activeTask) clearTimeout(player.activeTask.timer); player.moveTimer = null; }
  }

  amongCheckWin(room) {
    const winner = this.amongWinState(room);
    if (!winner || room.status !== "playing") return false;
    room.amongWinner = winner;
    this.broadcast(room, "amongProgress");
    this.finishRoom(room);
    return true;
  }

  amongQueueProgress(room) {
    if (room.amongProgressTimer) return;
    room.amongProgressTimer = setTimeout(() => { room.amongProgressTimer = null; if (room.status === "playing" || room.status === "paused") this.broadcast(room, "amongProgress"); }, 350);
  }

  amongFeedAdd(room, text, tone = "info") {
    room.amongFeed = [...(room.amongFeed || []), { id: crypto.randomUUID(), text, tone, at: Date.now() }].slice(-8);
  }

  scheduleAmong(room, delayMs) {
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    const pin = room.pin, phase = room.amongPhase;
    room.phaseTimeout = setTimeout(() => { const active = this.rooms.get(pin); if (active?.status === "playing" && active.amongPhase === phase) this.advanceAmong(active); }, Math.max(0, delayMs));
  }

  amongSetPhase(room, phase, ms) {
    room.amongPhase = phase;
    room.phaseEndsAt = ms ? Date.now() + ms : null;
    if (ms) this.scheduleAmong(room, ms);
    this.broadcast(room, "amongProgress");
  }

  advanceAmong(room) {
    const phase = room.amongPhase;
    if (phase === "roleReveal") this.amongSetPhase(room, "playing", 0);
    else if (phase === "talk") this.amongSetPhase(room, "vote", 20000);
    else if (phase === "vote") this.resolveAmongVote(room);
    else if (phase === "ejection") { if (!this.amongCheckWin(room)) this.amongSetPhase(room, "playing", 0); }
  }

  amongTaskList(player) {
    return (player.tasks || []).map((id) => ({ id, done: player.tasksDoneSet?.has(id) || false }));
  }

  startAmongGame(room) {
    const players = [...room.players.values()];
    if (players.length < 3) return this.send(room.hostWs, "error", { message: "Among Us needs at least 3 students to start." });
    const impostorCount = players.length >= 12 ? 3 : players.length >= 7 ? 2 : 1;
    const shuffled = [...players].sort(() => Math.random() - 0.5);
    const imposters = shuffled.slice(0, impostorCount);
    const imposterIds = new Set(imposters.map((player) => player.id));
    const stationIds = AMONG_STATIONS.map((station) => station.id);
    room.status = "playing";
    room.endsAt = null;
    room.impostorsRemaining = impostorCount;
    room.amongWinner = null;
    room.amongFeed = [];
    room.meetingsUsed = 0;
    room.meetingMessages = [];
    room.votes = new Map();
    room.lastEjection = null;
    room.crewIntelHistory = new Map();
    room.sabotageDone = 0;
    room.sabotageGoal = impostorCount * 3;
    const perPlayer = 3;
    room.taskDone = 0;
    room.taskGoal = (players.length - impostorCount) * perPlayer;
    for (const player of players) {
      player.role = imposterIds.has(player.id) ? "imposter" : "crewmate";
      player.alive = true; player.score = 0; player.correct = 0; player.incorrect = 0; player.answers = [];
      player.moveTimer = null; player.activeTask = null; player.taskLockUntil = 0;
      { const [sx, sy] = this.amongSpawnPoint(players.indexOf(player), players.length); player.x = sx; player.y = sy; player.posAt = Date.now(); }
      player.amongOrder = null; player.amongCursor = 0;
      player.sabotageReadyAt = 0;
      player.tasks = [...stationIds].sort(() => Math.random() - 0.5).slice(0, perPlayer);
      player.tasksDoneSet = new Set();
      const knownImposters = player.role === "imposter" ? imposters.filter((other) => other.id !== player.id).map((other) => other.nickname) : [];
      this.send(player.ws, "amongRole", { role: player.role, knownImposters });
      this.send(player.ws, "amongTasks", { tasks: this.amongTaskList(player) });
    }
    this.amongSetPhase(room, "roleReveal", 2500);
    for (const player of players) this.send(player.ws, "amongTeleport", { x: player.x, y: player.y });
    this.amongBroadcastPos(room, true);
  }

  amongSpawnPoint(index, total) {
    const angle = (index / Math.max(1, total)) * Math.PI * 2;
    return [Math.round(AMONG_SPAWN[0] + Math.cos(angle) * 70), Math.round(AMONG_SPAWN[1] + Math.sin(angle) * 55)];
  }

  amongTeleportAll(room) {
    const list = [...room.players.values()];
    list.forEach((player, i) => { const [x, y] = this.amongSpawnPoint(i, list.length); player.x = x; player.y = y; player.posAt = Date.now(); this.send(player.ws, "amongTeleport", { x, y }); });
    this.amongBroadcastPos(room, true);
  }

  // Players send their own position (client-side collision); the server only limits speed and keeps it on the map.
  amongPosition(room, player, x, y) {
    const inLobby = room.status === "lobby";
    if (!player || player.activeTask) return;
    if (!inLobby && (room.status !== "playing" || room.amongPhase !== "playing")) return;
    x = Number(x); y = Number(y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = Date.now();
    const dt = Math.min(1.2, Math.max(0.08, (now - (player.posAt || now)) / 1000));
    const limit = AMONG_SPEED * 1.5 * dt + 25;
    let dx = x - player.x, dy = y - player.y; const dist = Math.hypot(dx, dy);
    if (dist > limit) { dx = dx / dist * limit; dy = dy / dist * limit; }
    player.x = Math.min(inLobby ? 1040 : 1660, Math.max(inLobby ? 720 : 10, (player.x || 0) + dx));
    player.y = Math.min(inLobby ? 372 : 930, Math.max(inLobby ? 55 : 10, (player.y || 0) + dy));
    player.posAt = now;
    this.amongBroadcastPos(room);
  }

  amongBroadcastPos(room, now = false) {
    if (room.posTimer && !now) return;
    if (room.posTimer) clearTimeout(room.posTimer);
    const send = () => {
      room.posTimer = null;
      if (room.status !== "playing" && room.status !== "paused" && room.status !== "lobby") return;
      const list = [...room.players.values()].filter((player) => player.x != null).map((player) => [player.id, Math.round(player.x), Math.round(player.y)]);
      const payload = { p: list };
      for (const player of room.players.values()) this.send(player.ws, "amongPos", payload);
      if (room.hostWs) this.send(room.hostWs, "amongPos", payload);
    };
    if (now) send(); else room.posTimer = setTimeout(send, 110);
  }

  amongPickQuestion(room, player) {
    if (!player.amongOrder?.length || player.amongCursor >= player.amongOrder.length) {
      player.amongOrder = [...room.questions.keys()].sort(() => Math.random() - 0.5);
      player.amongCursor = 0;
    }
    return player.amongOrder[player.amongCursor++];
  }

  amongServeTask(room, player, ms) {
    const task = player.activeTask, question = room.questions[task.qIndex];
    task.endsAt = Date.now() + ms;
    this.send(player.ws, "amongQuestion", { question: { prompt: question.prompt, choices: question.choices }, station: task.station, phaseEndsAt: task.endsAt, questionDurationSeconds: room.questionDurationSeconds });
    const pin = room.pin, id = player.id, qIndex = task.qIndex;
    clearTimeout(task.timer);
    task.timer = setTimeout(() => { const active = this.rooms.get(pin), who = active?.players.get(id); if (active?.status === "playing" && who?.activeTask?.qIndex === qIndex) this.amongResolveAnswer(active, who, null); }, ms + 250);
  }

  amongStartTask(room, player, stationId, ws) {
    if (room.status !== "playing" || room.amongPhase !== "playing" || !player || player.activeTask || !room.questions.length) return;
    const station = AMONG_STATIONS.find((item) => item.id === stationId);
    if (!station || !player.tasks.includes(stationId) || player.tasksDoneSet.has(stationId)) return;
    if (Math.hypot((player.x || 0) - station.x, (player.y || 0) - station.y) > 95) return this.send(ws, "error", { message: "Walk closer to the task first." });
    if (Date.now() < player.taskLockUntil) return;
    player.activeTask = { station: stationId, qIndex: this.amongPickQuestion(room, player), timer: null, endsAt: 0 };
    this.amongServeTask(room, player, room.questionDurationSeconds * 1000);
    this.amongQueueProgress(room);
  }

  answerAmongQuestion(room, player, choice, ws) {
    if (room.status !== "playing" || room.amongPhase !== "playing" || !player?.activeTask || !Number.isInteger(choice)) return;
    const question = room.questions[player.activeTask.qIndex];
    if (!question || choice < 0 || choice >= question.choices.length) return;
    if (Date.now() > player.activeTask.endsAt + 400) return this.send(ws, "error", { message: "Time is up for this task." });
    this.amongResolveAnswer(room, player, choice);
  }

  amongResolveAnswer(room, player, choice) {
    const task = player.activeTask; if (!task) return;
    clearTimeout(task.timer);
    const question = room.questions[task.qIndex];
    const answered = choice !== null;
    const correct = answered && choice === question.correctIndex;
    player.activeTask = null;
    player.taskLockUntil = Date.now() + 1300;
    player.score = Math.max(0, player.score + (correct ? 1 : -1));
    let credit = false;
    if (correct) {
      player.tasksDoneSet.add(task.station);
      if (player.role === "crewmate") { room.taskDone = Math.min(room.taskGoal, (room.taskDone || 0) + 1); credit = true; }
      player.correct++;
    } else player.incorrect++;
    player.answers.push({ prompt: question.prompt, selectedText: answered ? question.choices[choice] : "No answer", correctText: question.choices[question.correctIndex], correct, responseTimeMs: 0 });
    if (correct && player.tasks.every((id) => player.tasksDoneSet.has(id))) { player.tasks = AMONG_STATIONS.map((item) => item.id).sort(() => Math.random() - 0.5).slice(0, 3); player.tasksDoneSet = new Set(); }
    this.send(player.ws, "amongFeedback", { correct, timedOut: !answered, power: player.score, task: credit, done: correct, correctIndex: question.correctIndex, choice });
    this.send(player.ws, "amongTasks", { tasks: this.amongTaskList(player) });
    const pin = room.pin, id = player.id;
    setTimeout(() => { const active = this.rooms.get(pin), who = active?.players.get(id); if (who && !who.activeTask) this.send(who.ws, "amongTaskClosed", {}); }, 1200);
    if (this.amongCheckWin(room)) return;
    this.amongQueueProgress(room);
  }

  investigateAmongPlayer(room, investigator, targetId, ws) {
    if (room.status !== "playing" || room.amongPhase !== "playing" || !investigator || investigator.alive === false) return;
    if (investigator.score < 3) return this.send(ws, "error", { message: "You need 3 power to investigate." });
    const target = room.players.get(String(targetId || ""));
    if (!target || target.id === investigator.id) return this.send(ws, "error", { message: "Choose another player to investigate." });
    investigator.score -= 3;
    let signal;
    if (target.role === "crewmate") {
      const previous = room.crewIntelHistory.get(target.id);
      signal = previous === "unclear" || Math.random() < 0.65 ? "clear" : "unclear";
      room.crewIntelHistory.set(target.id, signal);
    } else signal = Math.random() < 0.65 ? "suspicious" : "unclear";
    const text = signal === "clear" ? `${target.nickname} appears clear. They are probably not the imposter.` : signal === "suspicious" ? `Something about ${target.nickname} looks suspicious, but this is not proof.` : `We couldn't figure out ${target.nickname}'s role. Please try again later.`;
    this.send(ws, "amongInvestigation", { targetId: target.id, targetName: target.nickname, signal, text, power: investigator.score, cost: 3 });
    this.amongQueueProgress(room);
  }

  sabotageAmong(room, imposter, ws) {
    if (room.status !== "playing" || room.amongPhase !== "playing" || !imposter || imposter.role !== "imposter" || imposter.alive === false) return;
    const now = Date.now();
    if (now < (imposter.sabotageReadyAt || 0)) return this.send(ws, "error", { message: "Sabotage is recharging." });
    if (imposter.score < 3) return this.send(ws, "error", { message: "You need 3 power to sabotage." });
    imposter.score -= 3;
    imposter.sabotageReadyAt = now + 8000;
    room.taskDone = Math.max(0, (room.taskDone || 0) - 2);
    room.sabotageDone = (room.sabotageDone || 0) + 1;
    room.alarmUntil = Date.now() + 4500;
    this.amongFeedAdd(room, "Sabotage! The crew's tasks were set back.", "bad");
    this.send(ws, "amongSabotageOk", { power: imposter.score, readyAt: imposter.sabotageReadyAt });
    if (this.amongCheckWin(room)) return;
    this.broadcast(room, "amongProgress");
  }

  callAmongMeeting(room, caller, ws) {
    if (room.status !== "playing" || room.amongPhase !== "playing" || !caller || caller.alive === false) return;
    if ((room.meetingsUsed || 0) >= 3) return this.send(ws, "error", { message: "No meetings left." });
    if (caller.score < 5) return this.send(ws, "error", { message: "You need 5 power to call a meeting." });
    caller.score -= 5;
    room.meetingsUsed = (room.meetingsUsed || 0) + 1;
    room.meetingCallBy = caller.nickname;
    room.meetingMessages = [];
    room.votes = new Map();
    room.lastEjection = null;
    for (const player of room.players.values()) {
      clearTimeout(player.moveTimer); player.moveTimer = null;
      if (player.activeTask) { clearTimeout(player.activeTask.timer); player.activeTask = null; this.send(player.ws, "amongTaskClosed", {}); }
    }
    this.amongTeleportAll(room);
    this.amongFeedAdd(room, `${caller.nickname} called an emergency meeting.`, "info");
    this.amongSetPhase(room, "talk", 25000);
  }

  recordAmongChat(room, player, text, ws) {
    if (room.amongPhase !== "talk" || !player || player.alive === false) return;
    const clean = maskBadText(String(text || "").replace(/\s+/g, " ").trim().slice(0, 240));
    if (!clean) return;
    room.meetingMessages = [...(room.meetingMessages || []), { id: crypto.randomUUID(), nickname: player.nickname, text: clean }].slice(-40);
    this.broadcast(room, "amongProgress");
  }

  recordAmongVote(room, player, targetId, ws) {
    if (room.amongPhase !== "vote" || !player || player.alive === false || room.votes.has(player.id)) return;
    let target = null;
    if (targetId) { target = room.players.get(String(targetId)); if (!target || target.alive === false || target.id === player.id) return; }
    room.votes.set(player.id, target ? target.id : null);
    const alive = [...room.players.values()].filter((item) => item.alive !== false);
    if (room.votes.size >= alive.length) this.resolveAmongVote(room); else this.broadcast(room, "amongProgress");
  }

  resolveAmongVote(room) {
    if (room.amongPhase !== "vote") return;
    const counts = new Map(); let skips = 0;
    for (const target of room.votes.values()) { if (!target) skips++; else counts.set(target, (counts.get(target) || 0) + 1); }
    const tally = [...counts.entries()].map(([id, votes]) => ({ id, nickname: room.players.get(id)?.nickname || "?", votes })).sort((a, b) => b.votes - a.votes);
    const tied = tally.length > 1 && tally[0].votes === tally[1].votes;
    let ejected = null;
    if (tally.length && !tied && tally[0].votes > skips) {
      const player = room.players.get(tally[0].id);
      if (player) { player.alive = false; ejected = { id: player.id, nickname: player.nickname, role: player.role }; }
    }
    this.amongWinState(room);
    room.lastEjection = { ejected, tied: tied || (tally.length > 0 && !ejected), tally, skips, impostorsRemaining: room.impostorsRemaining };
    this.amongSetPhase(room, "ejection", 6000);
  }

  pauseAmongGame(room) {
    if (room.status !== "playing") return;
    room.status = "paused";
    const now = Date.now();
    room.phaseRemainingMs = room.phaseEndsAt ? Math.max(0, room.phaseEndsAt - now) : 0;
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    for (const player of room.players.values()) {
      clearTimeout(player.moveTimer); player.moveTimer = null;
      if (player.activeTask) { player.activeTask.remaining = Math.max(0, player.activeTask.endsAt - now); clearTimeout(player.activeTask.timer); }
    }
    this.broadcast(room, "amongProgress");
  }

  resumeAmongGame(room) {
    if (room.status !== "paused") return;
    room.status = "playing";
    if (room.phaseEndsAt) { room.phaseEndsAt = Date.now() + (room.phaseRemainingMs || 0); this.scheduleAmong(room, room.phaseRemainingMs || 0); }
    for (const player of room.players.values()) if (player.activeTask) this.amongServeTask(room, player, player.activeTask.remaining || room.questionDurationSeconds * 1000);
    this.broadcast(room, "amongProgress");
  }

  sendAmongState(room, player) {
    const knownImposters = player.role === "imposter" ? [...room.players.values()].filter((candidate) => candidate.role === "imposter" && candidate.id !== player.id).map((candidate) => candidate.nickname) : [];
    this.send(player.ws, "amongRole", { role: player.role, knownImposters, resume: true });
    this.send(player.ws, "amongTasks", { tasks: this.amongTaskList(player) });
    this.send(player.ws, "amongTeleport", { x: player.x, y: player.y });
    this.send(player.ws, "amongProgress", { room: this.roomView(room) });
    this.amongBroadcastPos(room, true);
    if (player.activeTask && room.status === "playing") this.amongServeTask(room, player, Math.max(1000, player.activeTask.endsAt - Date.now()));
  }

  // ------------------------------------------------------------------
  // Last One Standing: lives-based elimination quiz (server-authoritative)
  // ------------------------------------------------------------------
  losAlive(room) { return [...room.players.values()].filter((player) => player.alive !== false); }

  decorateLosView(room, view) {
    const rank = [...room.players.values()].sort((a, b) => {
      const aw = room.losWinnerId === a.id ? 1 : 0, bw = room.losWinnerId === b.id ? 1 : 0;
      if (aw !== bw) return bw - aw;
      const aa = a.alive !== false ? 1 : 0, ba = b.alive !== false ? 1 : 0;
      if (aa !== ba) return ba - aa;
      if (!aa && (b.eliminatedRound ?? 0) !== (a.eliminatedRound ?? 0)) return (b.eliminatedRound ?? 0) - (a.eliminatedRound ?? 0);
      if ((b.correct || 0) !== (a.correct || 0)) return (b.correct || 0) - (a.correct || 0);
      return (a.totalTime || 0) - (b.totalTime || 0);
    });
    view.leaderboard = rank.map((player) => ({ id: player.id, nickname: player.nickname, photoURL: player.photoURL || null, score: player.correct || 0, correct: player.correct || 0, incorrect: player.incorrect || 0, alive: player.alive !== false, lives: player.lives || 0, eliminatedRound: player.eliminatedRound ?? null, isWinner: room.losWinnerId === player.id }));
    view.players = view.players.map((entry) => { const player = room.players.get(entry.id); return { ...entry, alive: player?.alive !== false, lives: player?.lives ?? room.lives, eliminatedRound: player?.eliminatedRound ?? null }; });
    const alive = this.losAlive(room);
    view.los = {
      lives: room.lives, maxPlayers: room.maxPlayers, totalQuestions: room.totalQuestions, round: room.losRound || 0,
      suddenDeath: Boolean(room.suddenDeath), tieBreak: Boolean(room.losTieBreak), aliveCount: alive.length, playerCount: room.players.size,
      winnerId: room.losWinnerId || null, eliminations: room.losEliminations || 0,
      durationMs: room.losStartedAt ? (room.losFinishedAt || Date.now()) - room.losStartedAt : 0,
    };
    view.totalQuestions = room.totalQuestions;
  }

  startLosGame(room) {
    room.status = "playing"; room.endsAt = null; room.questionIndex = -1;
    room.losRound = 0; room.suddenDeath = false; room.losTieBreak = false; room.losSuddenRounds = 0; room.losEliminations = 0; room.losWinnerId = null;
    room.losStartedAt = Date.now(); room.losFinishedAt = null; room.losOver = false; room.losOrder = []; room.losCursor = 0; room.lastReveal = null;
    for (const player of room.players.values()) {
      player.lives = room.lives; player.alive = true; player.score = 0; player.correct = 0; player.incorrect = 0; player.totalTime = 0;
      player.answer = null; player.answerAt = null; player.answers = []; player.eliminatedRound = null; player.activeQuestion = null; player.questionCount = 0;
    }
    room.phase = "intro"; room.phaseEndsAt = Date.now() + 4000;
    this.broadcast(room, "losIntro", { phaseEndsAt: room.phaseEndsAt });
    this.scheduleLos(room, 4000, "intro");
  }

  scheduleLos(room, delayMs, expectedPhase) {
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    const pin = room.pin;
    room.phaseTimeout = setTimeout(() => {
      const active = this.rooms.get(pin);
      if (active?.status === "playing" && active.phase === expectedPhase) this.advanceLos(active);
    }, Math.max(0, delayMs));
  }

  advanceLos(room) {
    if (room.status !== "playing") return;
    if (room.phase === "intro") return this.beginLosQuestion(room);
    if (room.phase === "question") return this.resolveLosQuestion(room);
    if (room.phase === "reveal") {
      if (room.losOver) { room.losFinishedAt = Date.now(); return this.finishRoom(room); }
      return this.beginLosQuestion(room);
    }
  }

  beginLosQuestion(room) {
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    if (!room.losOrder?.length || room.losCursor >= room.losOrder.length) { room.losOrder = this.shuffledRaceOrder(room.questions.length); room.losCursor = 0; }
    room.questionIndex = room.losOrder[room.losCursor++];
    room.losRound = (room.losRound || 0) + 1;
    room.phase = "question"; room.losResolved = false;
    room.phaseEndsAt = Date.now() + room.questionDurationSeconds * 1000;
    for (const player of room.players.values()) { player.answer = null; player.answerAt = null; }
    const question = room.questions[room.questionIndex];
    this.broadcast(room, "losQuestion", { question: { prompt: question.prompt, choices: question.choices }, index: room.losRound, total: room.totalQuestions, suddenDeath: Boolean(room.suddenDeath), tieBreak: Boolean(room.losTieBreak), phaseEndsAt: room.phaseEndsAt });
    this.scheduleLos(room, room.questionDurationSeconds * 1000 + 100, "question");
  }

  recordLosAnswer(room, player, choice, ws) {
    if (!player || room.status !== "playing" || room.phase !== "question" || room.losResolved) return;
    if (player.alive === false) return this.send(ws, "error", { message: "You're eliminated — enjoy watching!" });
    if (Date.now() > room.phaseEndsAt) return this.send(ws, "error", { message: "Time is up for this question." });
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
    if (player.answer !== null) return;
    player.answer = choice; player.answerAt = Date.now();
    this.send(ws, "losAnswerRecorded", { choice });
    const waiting = this.losAlive(room).filter((candidate) => candidate.connected && candidate.answer === null);
    if (!waiting.length) return this.resolveLosQuestion(room);
    this.broadcast(room, "losProgress");
  }

  resolveLosQuestion(room) {
    if (room.phase !== "question" || room.losResolved) return;
    room.losResolved = true;
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    const question = room.questions[room.questionIndex];
    const startedAt = room.phaseEndsAt - room.questionDurationSeconds * 1000;
    const participants = this.losAlive(room);
    const correct = [], wrong = [], eliminated = [], lostLife = [];
    const counts = [0, 0, 0, 0];
    const stat = room.questionStats?.[question.id];
    const outcome = new Map();
    for (const player of participants) {
      const answered = player.answer !== null;
      const ok = answered && player.answer === question.correctIndex;
      const elapsed = answered ? Math.max(0, player.answerAt - startedAt) : room.questionDurationSeconds * 1000;
      if (answered) counts[player.answer]++;
      if (stat) { stat.attempts++; stat.totalTime += elapsed; if (ok) stat.correct++; }
      player.answers.push({ prompt: question.prompt, selectedText: answered ? question.choices[player.answer] : "No answer", correctText: question.choices[question.correctIndex], correct: ok, score: ok ? 1 : 0, responseTimeMs: elapsed });
      player.questionCount = room.losRound;
      outcome.set(player.id, { answered, selected: answered ? player.answer : null, correct: ok });
      if (ok) { player.correct++; player.totalTime += elapsed; player.score = player.correct; correct.push(player); }
      else { player.incorrect++; wrong.push(player); }
    }
    let noElimination = false;
    if (room.suddenDeath) {
      room.losSuddenRounds = (room.losSuddenRounds || 0) + 1;
      if (correct.length) {
        for (const player of wrong) { player.lives = 0; player.alive = false; player.eliminatedRound = room.losRound; eliminated.push(player); room.losEliminations++; }
      } else noElimination = wrong.length > 0;
    } else {
      for (const player of wrong) {
        player.lives = Math.max(0, (player.lives || 0) - 1); lostLife.push(player);
        if (player.lives === 0) { player.alive = false; player.eliminatedRound = room.losRound; eliminated.push(player); room.losEliminations++; }
      }
    }
    let alive = this.losAlive(room);
    let notice = "", gameOver = false, winner = null;
    if (alive.length === 1) { winner = alive[0]; gameOver = true; }
    else if (alive.length === 0) {
      // Everyone fell on the same question: the tied players get a fair sudden-death tie-break.
      room.suddenDeath = true; room.losTieBreak = true; room.losSuddenRounds = 0;
      for (const player of eliminated) { player.alive = true; player.lives = 1; player.eliminatedRound = null; room.losEliminations--; }
      notice = "Everyone was eliminated at once! Tie-break question: the tied players get one life each.";
      alive = this.losAlive(room);
    } else if (!room.suddenDeath && room.losRound >= room.totalQuestions) {
      room.suddenDeath = true; room.losSuddenRounds = 0;
      for (const player of alive) player.lives = 1;
      notice = `Sudden death! ${alive.length} players are left — a wrong answer now means you're out.`;
    } else if (room.suddenDeath && room.losSuddenRounds >= 12) {
      const ranked = [...alive].sort((a, b) => (b.correct || 0) - (a.correct || 0) || (a.totalTime || 0) - (b.totalTime || 0));
      winner = ranked[0]; gameOver = true;
      for (const player of ranked.slice(1)) { player.alive = false; player.lives = 0; player.eliminatedRound = room.losRound; eliminated.push(player); room.losEliminations++; }
      notice = "Sudden death went the distance — the winner is decided by correct answers and speed.";
    }
    if (winner) { room.losWinnerId = winner.id; room.losOver = true; }
    if (noElimination) notice = "Nobody got it right — no one is eliminated. Next question!";
    room.phase = "reveal";
    room.phaseEndsAt = Date.now() + (gameOver ? 5000 : eliminated.length ? 6000 : 4500);
    const common = {
      question: { prompt: question.prompt, choices: question.choices, correctIndex: question.correctIndex },
      index: room.losRound, total: room.totalQuestions, suddenDeath: Boolean(room.suddenDeath), tieBreak: Boolean(room.losTieBreak), notice, counts,
      correctNames: correct.map((player) => player.nickname), lostLifeNames: lostLife.map((player) => player.nickname),
      eliminated: eliminated.map((player) => ({ id: player.id, nickname: player.nickname, photoURL: player.photoURL || null })),
      aliveCount: this.losAlive(room).length, noElimination, gameOver, winner: winner ? { id: winner.id, nickname: winner.nickname, photoURL: winner.photoURL || null } : null,
      phaseEndsAt: room.phaseEndsAt, outcomes: Object.fromEntries([...outcome].map(([id, value]) => [id, value])),
    };
    room.lastReveal = common;
    this.action(room, eliminated.length ? `${eliminated.map((player) => player.nickname).join(", ")} ${eliminated.length === 1 ? "was" : "were"} eliminated.` : `${correct.length} of ${participants.length} answered correctly.`);
    for (const player of room.players.values()) {
      if (player.ws?.readyState === WebSocket.OPEN) this.send(player.ws, "losReveal", { ...common, you: this.losYou(room, player, outcome.get(player.id)), room: this.roomView(room) });
    }
    if (room.hostWs?.readyState === WebSocket.OPEN) this.send(room.hostWs, "losReveal", { ...common, room: this.roomView(room) });
    this.scheduleLos(room, room.phaseEndsAt - Date.now() + 50, "reveal");
  }

  losYou(room, player, result) {
    return { answered: Boolean(result?.answered), selected: result?.selected ?? null, correct: Boolean(result?.correct), lives: player.lives || 0, alive: player.alive !== false, eliminatedRound: player.eliminatedRound ?? null, spectator: !result };
  }

  sendLosState(room, player) {
    const ws = player?.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (room.phase === "intro") return this.send(ws, "losIntro", { phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) });
    if (room.phase === "question") {
      const question = room.questions[room.questionIndex];
      this.send(ws, "losQuestion", { question: { prompt: question.prompt, choices: question.choices }, index: room.losRound, total: room.totalQuestions, suddenDeath: Boolean(room.suddenDeath), tieBreak: Boolean(room.losTieBreak), phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) });
      if (player.answer !== null) this.send(ws, "losAnswerRecorded", { choice: player.answer });
      return;
    }
    if (room.phase === "reveal" && room.lastReveal) {
      const result = room.lastReveal.outcomes?.[player.id];
      return this.send(ws, "losReveal", { ...room.lastReveal, you: this.losYou(room, player, result), room: this.roomView(room) });
    }
    this.send(ws, "scores", { room: this.roomView(room) });
  }

  finishRoom(room) {
    if (!room || !["lobby", "playing", "paused"].includes(room.status)) return;
    room.status = "finished";
    if (room.gameMode === "among-us" && !room.amongWinner) room.amongWinner = "ended";
    if (room.timerInterval) clearInterval(room.timerInterval);
    if (room.tdInterval) { clearInterval(room.tdInterval); room.tdInterval = null; }
    { const p = GAME_PREFIX[room.gameMode]; if (p && this[p + "Cleanup"]) this[p + "Cleanup"](room); }
    if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
    if (room.gameMode === "among-us") this.amongClearTimers(room);
    room.timerInterval = null;
    room.phaseTimeout = null;
    
    this.broadcast(room, "finished");
  }

  onClose(ws) {
    const client = this.clients.get(ws);
    if (!client) return;
    this.clients.delete(ws);
    const room = this.getRoom(client.room);
    if (!room) return;
    if (client.role === "host") {
      room.hostWs = null;
    } else if (client.role === "player") {
      const player = room.players.get(client.playerId);
      if (player?.ws === ws) {
        player.connected = false; player.ws = null;
        const team = room.gameMode === "race" ? room.teams?.get(player.teamId) : null;
        if (team && room.status === "playing" && !room.phase && !team.raceFinishedAt && team.memberIds.some((id) => room.players.get(id)?.connected)) this.sendRaceTeamQuestion(room, team);
      }
    }
    this.broadcast(room, "scores");
  }

  async onMessage(ws, raw) {
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    // Abuse limits: size cap (hosting sends the question list, so it may be larger) and a per-connection message rate.
    if (text.length > 400000) { this.send(ws, "error", { message: "That message was too large." }); return; }
    const meta = this.clients.get(ws);
    if (meta) {
      const now = Date.now();
      if (!meta.rateAt || now - meta.rateAt > 1000) { meta.rateAt = now; meta.rateCount = 0; }
      if (++meta.rateCount > 40) { if (meta.rateCount === 41) this.send(ws, "error", { message: "Slow down a little." }); return; }
      if (text.length > 6000 && !text.includes('"type":"host"')) return;
    }
    let message;
    try { message = JSON.parse(text); } catch { return this.send(ws, "error", { message: "Invalid game message." }); }
    if (!message || typeof message.type !== "string") return;
    const client = this.clients.get(ws);
    if (!client) return;

    if (message.type === "host") {
      if (!Array.isArray(message.questions) || !message.questions.length) return this.send(ws, "error", { message: "Add questions before hosting." });
      const gameMode = String(message.gameMode || "gold-quest");
      if (!['gold-quest', 'classroom-quiz', 'race', 'among-us', 'last-standing', ...Object.keys(GAME_PREFIX)].includes(gameMode)) return this.send(ws, "error", { message: "That game mode is not available yet." });
      const teamSize = Number(message.teamSize || 1);
      if (gameMode === "race" && ![1, 2, 3, 4].includes(teamSize)) return this.send(ws, "error", { message: "Choose solo or teams of 2, 3, or 4." });
      const questionDurationSeconds = Math.max(5, Math.min(60, Math.round(Number(message.questionDurationSeconds) || (gameMode === 'last-standing' ? 10 : 20))));
      if (gameMode !== 'last-standing' && questionDurationSeconds < 10) return this.send(ws, "error", { message: "Question time must be at least 10 seconds." });
      const duration = Number(message.durationMinutes || 15);
      if (gameMode === 'gold-quest' && (!Number.isFinite(duration) || duration < 1 || duration > 180)) return this.send(ws, "error", { message: "Game duration must be between 1 and 180 minutes." });
      if (this.rooms.size >= 400) return this.send(ws, "error", { message: "Quizme is very busy right now. Please try again in a few minutes." });
      client.hosted = (client.hosted || 0) + 1;
      if (client.hosted > 3) return this.send(ws, "error", { message: "Too many games from one connection. Reload the page to host again." });
      let pin;
      do { pin = String(Math.floor(100000 + Math.random() * 900000)); } while (this.rooms.has(pin));
      let questionInput = message.questions.slice(0, 200);
      const questions = questionInput.map((question, index) => ({
        id: index,
        prompt: String(question.prompt || "").slice(0, 500),
        choices: Array.isArray(question.choices) ? question.choices.slice(0, 4).map((choice) => String(choice).slice(0, 300)) : [],
        correctIndex: Math.max(0, Math.min(3, Number(question.correctIndex) || 0)),
      })).filter((question) => question.prompt && question.choices.length === 4);
      if (!questions.length) return this.send(ws, "error", { message: "Questions must have four answer choices." });
      const room = { pin, setTitle: String(message.setTitle || "QuizMe game").slice(0, 120), gameMode, teamSize: gameMode === "race" ? teamSize : 1, teams: new Map(), questionDurationSeconds, phase: null, phaseEndsAt: null, phaseTimeout: null, status: "lobby", questions, questionIndex: -1, players: new Map(), hostWs: ws, lastActive: Date.now(), durationMinutes: Math.round(duration), endsAt: null, questionStarted: null, raceStartedAt: null, amongPhase: null, meetingsUsed: 0, impostorsRemaining: 0, meetingMessages: [], crewIntelHistory: new Map(), actions: [], questionStats: Object.fromEntries(questions.map(question => [question.id, { attempts: 0, correct: 0, totalTime: 0 }])) };
      if (gameMode === "last-standing") {
        room.lives = Math.max(1, Math.min(5, Math.round(Number(message.lives) || 3)));
        room.totalQuestions = Math.max(3, Math.min(60, Math.round(Number(message.totalQuestions) || 20)));
        room.maxPlayers = Math.max(2, Math.min(100, Math.round(Number(message.maxPlayers) || 50)));
      }
      this.rooms.set(pin, room);
      client.role = "host"; client.room = pin;
      this.send(ws, "hosted", { pin, joinUrl: `${this.env.PUBLIC_APP_URL || "https://quizme.syedhaqanali.workers.dev"}/?join=${pin}` });
      this.broadcast(room, "lobby");
      return;
    }

    if (message.type === "join") {
      const room = this.getRoom(message.pin);
      if (!room) {
        client.badJoins = (client.badJoins || 0) + 1;
        this.send(ws, "error", { message: "That game code is invalid or has expired." });
        if (client.badJoins >= 8) { try { ws.close(1008, "Too many attempts"); } catch {} }
        return;
      }
      const existingPlayer = message.playerId ? room.players.get(String(message.playerId)) : null;
      const joinSecret = String(message.secret || "").slice(0, 80);
      // Player ids are visible to everyone in the room, so taking over a seat needs the private secret that only that player's browser holds.
      if (existingPlayer && existingPlayer.secret && existingPlayer.secret !== joinSecret) return this.send(ws, "error", { message: "That player is already in this game." });
      if (!["lobby", "playing", "paused"].includes(room.status) || ((room.gameMode === "among-us" || room.gameMode === "last-standing") && room.status !== "lobby" && !existingPlayer)) return this.send(ws, "error", { message: "This game is no longer accepting players." });
      if (existingPlayer && room.status !== "lobby") {
        existingPlayer.connected = true; existingPlayer.ws = ws;
        client.role = "player"; client.room = room.pin; client.playerId = existingPlayer.id;
        this.send(ws, "joined", { pin: room.pin, playerId: existingPlayer.id, reconnected: true });
        this.resumePlayer(room, existingPlayer, ws);
        this.broadcast(room, "scores");
        return;
      }
      if (room.players.size >= (room.maxPlayers || 100)) return this.send(ws, "error", { message: "This game is full." });
      const nickname = String(message.nickname || "").trim().slice(0, 20);
      let photoURL = null;
      try { const candidate = new URL(String(message.photoURL || "")); if (candidate.protocol === "https:" && candidate.href.length <= 2048) photoURL = candidate.href; } catch {}
      if (nickname.length < 2) return this.send(ws, "error", { message: "Your name must be at least 2 characters." });
      if (isBadText(nickname)) return this.send(ws, "error", { message: "Please pick a friendlier name." });
      const requestedPlayerId = String(message.playerId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
      const id = requestedPlayerId || crypto.randomUUID();
      room.players.set(id, { id, secret: joinSecret.length >= 16 ? joinSecret : "", nickname, photoURL, score: 0, connected: true, ws, answer: null, correct: 0, incorrect: 0, totalTime: 0, questionCount: 0, activeQuestion: null, answers: [], teamId: null, amongAnswered: null, alive: true });
      if (room.gameMode === "race") this.assignRaceTeam(room, room.players.get(id), room.status === "playing");
      client.role = "player"; client.room = room.pin; client.playerId = id;
      this.send(ws, "joined", { pin: room.pin, playerId: id });
      if (room.status === "playing") {
        if (room.gameMode === 'race') {
          const player = room.players.get(id);
          player.raceIndex = 0; player.raceStartedAt = Date.now(); player.raceFinishedAt = null; player.finishedInMs = null;
          const lateTeam = room.teams.get(player.teamId);
          if (room.phase === 'teamReveal') this.send(ws, "raceTeamReveal", { teamId: lateTeam?.id, teamName: lateTeam?.name, color: lateTeam?.color ?? 0, members: (lateTeam?.memberIds || []).map((memberId) => room.players.get(memberId)?.nickname).filter(Boolean), phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) });
          else this.sendRaceQuestion(room, player);
        } else if (room.gameMode === 'classroom-quiz') {
          const player = room.players.get(id);
          if (room.phase === 'question') {
            const q = this.classQuestion(room); player.activeQuestion = q ? { questionId: room.questionIndex, ...q } : null; player.questionStarted = room.questionStarted; player.questionCount = room.questionIndex + 1;
            this.send(ws, 'classQuestion', { question: q ? { prompt: q.prompt, choices: q.choices } : null, index: room.questionIndex, total: room.questions.length, startsAt: room.questionStarted, phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) });
          } else this.send(ws, 'classPreview', { index: room.questionIndex, total: room.questions.length, phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) });
        } else if (room.gameMode === "among-us") this.sendAmongState(room, room.players.get(id));
        else if (GAME_PREFIX[room.gameMode] && this[GAME_PREFIX[room.gameMode] + "Resume"]) this[GAME_PREFIX[room.gameMode] + "Resume"](room, room.players.get(id), ws);
        else this.sendQuestion(room, room.players.get(id));
        this.broadcast(room, "scores");
      } else {
        if (room.gameMode === "among-us") {
          const list = [...room.players.values()];
          { const me = room.players.get(id); if (me && me.color == null) { const used = new Set(list.map((item) => item.color).filter((c) => c != null)); let c = 0; while (used.has(c) && c < 11) c++; me.color = c; } }
          list.forEach((item, i) => { if (item.x == null) { const [x, y] = this.amongSpawnPoint(i, Math.max(list.length, 6)); item.x = x; item.y = y; item.posAt = Date.now(); } });
          this.send(ws, "amongTeleport", { x: room.players.get(id).x, y: room.players.get(id).y });
        }
        this.broadcast(room, "lobby");
        if (room.gameMode === "among-us") this.amongBroadcastPos(room, true);
      }
      return;
    }

    const room = this.getRoom(client.room);
    if (!room) return this.send(ws, "error", { message: "Your game room is no longer available." });

    if (client.role === "player" && message.type === "sync") {
      const player = room.players.get(client.playerId);
      if (room.gameMode === "race") {
        const team = room.teams?.get(player?.teamId);
        this.send(ws, "raceProgress", { room: this.roomView(room) });
        if (room.status === "playing" && team && !team.raceFinishedAt) {
          if (player.activeQuestion) this.send(ws, "raceQuestion", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: team.raceIndex || 0, questionIndex: player.activeQuestion.questionId, questionVersion: team.questionVersion || 0, total: room.questions.length, teamId: team.id, teamName: team.name, teamScore: team.score, completedQuestions: team.raceIndex || 0, room: this.roomView(room) });
          else this.send(ws, "raceTeamWait", { index: team.raceIndex || 0, total: room.questions.length, teamId: team.id, teamName: team.name, room: this.roomView(room) });
        }
      } else if (room.gameMode === "last-standing" && room.status === "playing" && player) {
        this.sendLosState(room, player);
      } else if (room.gameMode === "among-us" && ["playing", "paused"].includes(room.status)) {
        this.sendAmongState(room, player);
      } else if (room.gameMode === "treasure-hunt" && ["playing", "paused"].includes(room.status)) {
        if (player?.activeQuestion) this.send(ws, "treasureQuestion", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: player.treasureIndex, total: room.questions.length, questionDurationSeconds: room.questionDurationSeconds, questionDeadline: player.questionDeadline, treasureDifficulty: room.treasureDifficulty, completedQuestions: player.treasureIndex, rewards: player.rewards || 0, room: this.roomView(room) });
        else this.send(ws, "treasureProgress", { room: this.roomView(room) });
      } else this.send(ws, room.status === "lobby" ? "lobby" : "scores", { room: this.roomView(room) });
      return;
    }

    if (client.role === "host") {
      if (message.type === "start") {
        if (room.status !== "lobby") return;
        if (room.gameMode === 'classroom-quiz') {
          room.status = 'playing'; room.endsAt = null; room.questionIndex = -1;
          for (const player of room.players.values()) { player.streak = 0; player.score = 0; player.answers = []; }
          this.beginClassPreview(room, 0);
          return;
        }
        if (room.gameMode === 'race') {
          room.status = 'playing'; room.endsAt = null;
          this.formRaceTeams(room);
          if (room.teamSize > 1) {
            room.phase = 'teamReveal'; room.phaseEndsAt = Date.now() + 6000;
            for (const team of room.teams.values()) for (const id of team.memberIds) { const member = room.players.get(id); if (member?.ws) this.send(member.ws, "raceTeamReveal", { teamId: team.id, teamName: team.name, color: team.color, members: team.memberIds.map((memberId) => room.players.get(memberId)?.nickname).filter(Boolean), phaseEndsAt: room.phaseEndsAt, room: this.roomView(room) }); }
            this.broadcast(room, "raceProgress");
            const pin = room.pin;
            room.phaseTimeout = setTimeout(() => { const current = this.rooms.get(pin); if (current?.status === 'playing' && current.phase === 'teamReveal') this.beginRace(current); }, 6000);
          } else this.beginRace(room);
          return;
        }
        if (room.gameMode === 'last-standing') {
          if (room.players.size < 2) return this.send(ws, "error", { message: "At least 2 players must join before the game starts." });
          this.startLosGame(room); return;
        }
        if (room.gameMode === 'among-us') { this.startAmongGame(room); return; }
        if (GAME_PREFIX[room.gameMode]) {
          const p = GAME_PREFIX[room.gameMode];
          const needed = this[p + "MinPlayers"] ? this[p + "MinPlayers"](room) : 1;
          if (room.players.size < needed) return this.send(ws, "error", { message: needed > 1 ? `At least ${needed} players must join before the game starts.` : "At least one player must join before the game starts." });
          this[p + "Start"](room); return;
        }
        if (room.gameMode === 'treasure-hunt') {
          if (!room.players.size) return this.send(ws, "error", { message: "At least one player must join before the hunt starts." });
          room.status = "playing"; room.endsAt = null; room.treasureStartedAt = Date.now();
          for (const player of room.players.values()) { player.treasureIndex = 0; player.treasureStartedAt = room.treasureStartedAt; player.treasureFinishedAt = null; player.finishedInMs = null; player.rewards = 0; player.correct = 0; player.incorrect = 0; player.score = 0; player.totalTime = 0; player.answers = []; player.activeQuestion = null; player.answer = null; }
          for (const player of room.players.values()) this.sendTreasureQuestion(room, player);
          this.broadcast(room, "treasureStarted");
          this.broadcast(room, "treasureProgress");
          return;
        }
        room.status = "playing"; room.questionIndex = 0; room.questionStarted = Date.now(); room.endsAt = Date.now() + room.durationMinutes * 60000;
        for (const player of room.players.values()) { player.streak = 0; player.bestStreak = 0; player.bag = null; player.chests = null; player.score = 0; player.correct = 0; player.incorrect = 0; player.answers = []; player.totalTime = 0; }
        
        for (const player of room.players.values()) this.sendQuestion(room, player);
        this.broadcast(room, "scores");
        const pin = room.pin;
        if (room.timerInterval) clearInterval(room.timerInterval);
        room.timerInterval = setInterval(() => {
          const activeRoom = this.rooms.get(pin);
          if (!activeRoom || activeRoom.status !== "playing") { if (activeRoom?.timerInterval) clearInterval(activeRoom.timerInterval); return; }
          if (Date.now() >= activeRoom.endsAt) { this.finishRoom(activeRoom); return; }
          const payload = JSON.stringify({ type: "timer", endsAt: activeRoom.endsAt, remainingSeconds: Math.max(0, Math.ceil((activeRoom.endsAt - Date.now()) / 1000)) });
          for (const player of activeRoom.players.values()) { try { if (player.ws?.readyState === WebSocket.OPEN) player.ws.send(payload); } catch {} }
          try { if (activeRoom.hostWs?.readyState === WebSocket.OPEN) activeRoom.hostWs.send(payload); } catch {}
        }, 1000);
        setTimeout(() => { const activeRoom = this.rooms.get(pin); if (activeRoom?.status === "playing" && Date.now() >= activeRoom.endsAt) this.finishRoom(activeRoom); }, room.durationMinutes * 60000 + 100);
        return;
      }
      if (message.type === "endGame") {
        if (room.gameMode === 'classroom-quiz' && room.phase === 'question') this.revealClassQuestion(room);
        this.finishRoom(room);
        return;
      }
      if (room.gameMode === "among-us" && message.type === "pauseAmong") { this.pauseAmongGame(room); return; }
      if (room.gameMode === "among-us" && message.type === "resumeAmong") { this.resumeAmongGame(room); return; }
      if (room.gameMode === 'treasure-hunt' && message.type === 'pauseTreasure') {
        if (room.status === 'playing' && !room.treasurePausedAt) { room.treasurePausedAt = Date.now(); room.status = 'paused'; for (const player of room.players.values()) if (player.activeQuestion) { player.treasureRemainingMs = Math.max(0, player.questionDeadline - room.treasurePausedAt); if (player.treasureTimeout) clearTimeout(player.treasureTimeout); player.treasureTimeout = null; } this.broadcast(room, 'treasureProgress'); }
        return;
      }
      if (room.gameMode === 'treasure-hunt' && message.type === 'resumeTreasure') {
        if (room.status === 'paused' && room.treasurePausedAt) { const pausedFor = Date.now() - room.treasurePausedAt; room.treasureStartedAt += pausedFor; for (const player of room.players.values()) if (player.treasureStartedAt) player.treasureStartedAt += pausedFor; room.treasurePausedAt = null; room.status = 'playing'; for (const player of room.players.values()) if (player.activeQuestion) { const remaining = Math.max(0, player.treasureRemainingMs ?? room.questionDurationSeconds * 1000); player.questionStarted = Date.now() - (room.questionDurationSeconds * 1000 - remaining); player.questionDeadline = Date.now() + remaining; this.armTreasureQuestionTimeout(room, player, remaining); if (player.ws) this.send(player.ws, "treasureQuestion", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: player.treasureIndex, total: room.questions.length, questionDurationSeconds: room.questionDurationSeconds, questionDeadline: player.questionDeadline, treasureDifficulty: room.treasureDifficulty, completedQuestions: player.treasureIndex, rewards: player.rewards || 0, room: this.roomView(room) }); } this.broadcast(room, 'treasureProgress'); }
        return;
      }
      if (room.gameMode === 'last-standing' && message.type === 'nextQuestion' && room.phase === 'reveal') { this.advanceLos(room); return; }
      if (room.gameMode === 'classroom-quiz' && message.type === 'skipPreview') { this.showClassQuestion(room); return; }
      if (room.gameMode === 'classroom-quiz' && message.type === 'skipQuestion') { this.revealClassQuestion(room); return; }
      if (room.gameMode === 'classroom-quiz' && message.type === 'nextQuestion' && room.phase === 'reveal') { if (room.phaseTimeout) clearTimeout(room.phaseTimeout); this.beginClassPreview(room, room.questionIndex + 1); return; }
      if (message.type === "close") {
        this.broadcast(room, "closed");
        this.rooms.delete(room.pin);
        return;
      }
    }

    if (client.role === "player" && room.gameMode === "among-us") {
      const player = room.players.get(client.playerId);
      if (message.type === "answer") { this.answerAmongQuestion(room, player, Number(message.choice), ws); return; }
      if (message.type === "investigate") { this.investigateAmongPlayer(room, player, message.targetId, ws); return; }
      if (message.type === "sabotage") { this.sabotageAmong(room, player, ws); return; }
      if (message.type === "pickColor") { const c = Number(message.color); if (room.status === "lobby" && Number.isInteger(c) && c >= 0 && c < 12 && ![...room.players.values()].some((item) => item.id !== player.id && item.color === c)) { player.color = c; this.broadcast(room, "lobby"); this.amongBroadcastPos(room, true); } return; }
      if (message.type === "pos") { this.amongPosition(room, player, message.x, message.y); return; }
      if (message.type === "startTask") { this.amongStartTask(room, player, String(message.station || ""), ws); return; }
      if (message.type === "callMeeting") { this.callAmongMeeting(room, player, ws); return; }
      if (message.type === "amongChat") { this.recordAmongChat(room, player, message.text, ws); return; }
      if (message.type === "amongVote") { this.recordAmongVote(room, player, message.targetId || null, ws); return; }
    }

    if (client.role === "player" && GAME_PREFIX[room.gameMode]) {
      const player = room.players.get(client.playerId);
      if (player && this[GAME_PREFIX[room.gameMode] + "Message"](room, player, message, ws)) return;
    }
    if (client.role === "host" && GAME_PREFIX[room.gameMode] && this[GAME_PREFIX[room.gameMode] + "Host"]) {
      if (this[GAME_PREFIX[room.gameMode] + "Host"](room, message, ws)) return;
    }

    if (client.role === "player" && message.type === "openChest" && room.gameMode === "gold-quest") {
      this.openGoldChest(room, room.players.get(client.playerId), Number(message.index));
      return;
    }

    if (client.role === "player" && message.type === "answer") {
      const player = room.players.get(client.playerId);
      if (room.gameMode === "last-standing") { this.recordLosAnswer(room, player, Number(message.choice), ws); return; }
      if (room.gameMode === "among-us") { this.answerAmongQuestion(room, player, Number(message.choice), ws); return; }
      if (room.gameMode === 'treasure-hunt') { this.recordTreasureAnswer(room, player, Number(message.choice), Number(message.questionIndex), ws); return; }
      if (room.gameMode === 'race') { this.recordRaceAnswer(room, player, Number(message.choice), Number(message.questionIndex), Number(message.questionVersion), ws); return; }
      if (room.gameMode === 'classroom-quiz') { this.recordClassAnswer(room, player, Number(message.choice), ws); return; }
      this.recordGoldAnswer(room, player, Number(message.choice), ws);
      return;
    }


  }
}


export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") || url.pathname === "/health") return handleApi(request, env);
    if ((url.pathname === "/live" || url.pathname.startsWith("/live/")) && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const origin = request.headers.get("Origin") || "";
      if (origin && !allowedOrigins(env).includes(origin)) return new Response("Origin not allowed", { status: 403 });
      const id = env.LIVE_ROOMS.idFromName("quizme-live-rooms");
      return env.LIVE_ROOMS.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};


// Durable email verification: OTP values are generated and checked only server-side.
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
function randomHex(byteLength = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}
function firebaseAuthMessage(code) {
  if (code === "EMAIL_EXISTS") return "An account already uses this email. Sign in instead.";
  if (code === "WEAK_PASSWORD") return "Choose a stronger password with at least 8 characters.";
  if (code === "OPERATION_NOT_ALLOWED") return "Email and password accounts are not enabled in Firebase yet.";
  if (code === "INVALID_EMAIL") return "Enter a valid email address.";
  return "QuizMe could not create this account. Please try again.";
}
export class WelcomeEmailState { constructor(state, env) { this.state = state; this.env = env; } }
export class EmailOtpState {
  constructor(state, env) { this.state = state; this.env = env; }

  async fetch(request) {
    const action = new URL(request.url).pathname.replace(/^\//, "");
    let input;
    try { input = await request.json(); } catch { return json({ error: "Invalid email verification request." }, 400); }
    const email = String(input.email || "").trim().toLowerCase();
    if (action === "send-code") return this.sendCode(email);
    if (action === "verify-code") return this.verifyCode(email, String(input.code || ""));
    if (action === "create-account") return this.createAccount(email, String(input.password || ""), String(input.verificationToken || ""));
    return json({ error: "Not found." }, 404);
  }

  async sendCode(email) {
    if (!this.env.RESEND_API_KEY) return json({ error: "Email delivery needs the Resend API key added to QuizMe's Cloudflare secrets." }, 503);
    const now = Date.now();
    const prior = await this.state.storage.get("rate") || { windowStart: now, count: 0, lastSentAt: 0 };
    const resetWindow = now - prior.windowStart >= 60 * 60 * 1000;
    const windowStart = resetWindow ? now : prior.windowStart;
    const count = resetWindow ? 0 : prior.count;
    if (count >= 5) return json({ error: "Too many codes were requested for this email. Try again in an hour." }, 429);
    if (now - prior.lastSentAt < 60 * 1000) return json({ error: "Wait a minute before requesting another code." }, 429);

    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
    const salt = randomHex(16);
    const codeHash = await sha256Hex(salt + ":" + email + ":" + code);
    const appUrl = String(this.env.EMAIL_APP_URL || "https://quizme.webryxo.com").replace(/\/$/, "");
    const link = appUrl + "/signup?email=" + encodeURIComponent(email) + "&code=" + code;
    const logo = appUrl + "/assets/quizme-logo.png";
    const html = `<!doctype html><html><body style="margin:0;background:#f2f6fb;font-family:Arial,Helvetica,sans-serif;color:#172b4d"><div style="max-width:560px;margin:32px auto;padding:0 16px"><div style="background:#0b1220;border-radius:18px 18px 0 0;padding:24px 30px"><img src="${logo}" alt="QuizMe" width="42" height="42" style="vertical-align:middle;margin-right:10px"><span style="color:#f1f5f9;font-size:22px;font-weight:700;vertical-align:middle">QuizMe</span></div><div style="background:#fff;border:1px solid #dce7f5;border-top:0;border-radius:0 0 18px 18px;padding:34px 30px"><p style="margin:0 0 8px;color:#2563eb;font-size:12px;font-weight:700;letter-spacing:1.4px">EMAIL VERIFICATION</p><h1 style="margin:0 0 14px;font-size:28px;line-height:1.2;color:#172b4d">Your sign-up code</h1><p style="margin:0 0 24px;color:#64748b;font-size:15px;line-height:1.6">Enter this code in QuizMe to verify your email before choosing a password.</p><div style="padding:20px 16px;border:1px solid #dce7f5;border-radius:14px;background:#f5f9ff;text-align:center"><span style="font-family:monospace;font-size:34px;font-weight:700;letter-spacing:3px;white-space:nowrap;display:inline-block;font-size:clamp(25px,8vw,34px);color:#172b4d">${code}</span></div><p style="margin:14px 0 22px;color:#64748b;font-size:13px;text-align:center">This code expires in 10 minutes.</p><a href="${link}" style="display:block;padding:14px 18px;border-radius:10px;background:#2563eb;color:#fff;text-decoration:none;text-align:center;font-weight:700">Open QuizMe with this code</a><p style="margin:22px 0 0;color:#718096;font-size:12px;line-height:1.6">If you didn’t request this code, you can ignore this email. QuizMe will never ask you to share your password.</p></div><p style="padding:0 8px;color:#94a3b8;text-align:center;font-size:11px">© ${new Date().getFullYear()} QuizMe · Learn at your pace.</p></div></body></html>`;
    await this.state.storage.put("rate", { windowStart, count: count + 1, lastSentAt: now });
    let response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + this.env.RESEND_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ from: this.env.EMAIL_FROM || "QuizMe <quizme@webryxo.com>", to: [email], subject: "Your QuizMe sign-up code", html, text: "Your QuizMe sign-up code is " + code + ". It expires in 10 minutes. Enter it in QuizMe before choosing a password." }),
      });
    } catch { return json({ error: "The email service could not be reached. Try again shortly." }, 502); }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 180);
      return json({ error: response.status === 401 ? "The email service rejected its API key. Check the Resend secret in Cloudflare." : "QuizMe couldn't send the email. " + detail }, 502);
    }
    await this.state.storage.put("otp", { email, salt, codeHash, expiresAt: now + 10 * 60 * 1000, attempts: 0 });
    return json({ ok: true, expiresInSeconds: 600 });
  }

  async verifyCode(email, code) {
    const record = await this.state.storage.get("otp");
    if (!record || record.email !== email || record.expiresAt < Date.now()) return json({ error: "That code expired. Request a new one." }, 400);
    if (record.attempts >= 5) return json({ error: "Too many tries. Request a new code." }, 429);
    const candidate = await sha256Hex(record.salt + ":" + email + ":" + code);
    if (!constantTimeEqual(candidate, record.codeHash)) {
      record.attempts += 1;
      await this.state.storage.put("otp", record);
      return json({ error: "That code is not correct. Check the email and try again." }, 400);
    }
    const verificationToken = randomHex(32);
    await this.state.storage.put("verified", { email, tokenHash: await sha256Hex(verificationToken), expiresAt: Date.now() + 10 * 60 * 1000 });
    await this.state.storage.delete("otp");
    return json({ ok: true, verificationToken });
  }

  async createAccount(email, password, verificationToken) {
    if (!this.env.FIREBASE_WEB_API_KEY) return json({ error: "Firebase account creation is not configured." }, 503);
    if (password.length < 8 || password.length > 128) return json({ error: "Choose a password with 8 to 128 characters." }, 400);
    const verification = await this.state.storage.get("verified");
    if (!verification || verification.email !== email || verification.expiresAt < Date.now()) return json({ error: "Verify your email again before creating a password." }, 400);
    if (!constantTimeEqual(verification.tokenHash, await sha256Hex(verificationToken))) return json({ error: "Your verification expired. Verify your email again." }, 400);
    if (await this.state.storage.get("creating")) return json({ error: "Account creation is already in progress." }, 409);

    await this.state.storage.put("creating", true);
    try {
      const signUp = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + this.env.FIREBASE_WEB_API_KEY, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      });
      const account = await signUp.json().catch(() => ({}));
      if (!signUp.ok || !account.idToken) {
        const code = account.error?.message || "";
        const message = code.startsWith("WEAK_PASSWORD") ? "Choose a stronger password with at least 8 characters." : firebaseAuthMessage(code);
        return json({ error: message }, code === "EMAIL_EXISTS" ? 409 : 400);
      }
      const verified = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update?key=" + this.env.FIREBASE_WEB_API_KEY, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: account.idToken, emailVerified: true, returnSecureToken: true }),
      });
      if (!verified.ok) {
        await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete?key=" + this.env.FIREBASE_WEB_API_KEY, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: account.idToken }),
        }).catch(() => {});
        return json({ error: "Your email was verified, but QuizMe couldn't finish creating the account. Try again." }, 502);
      }
      await this.state.storage.delete("verified");
      return json({ ok: true });
    } catch {
      return json({ error: "QuizMe couldn't create the account. Please try again." }, 502);
    } finally {
      await this.state.storage.delete("creating");
    }
  }
}

Object.assign(LiveRoom.prototype, towerMethods, kitMethods, bossMethods, tugMethods, escapeMethods, memoryMethods, potatoMethods, landMethods, typingMethods, factoryMethods);
