import { gatewayRequest } from "./ai-gateway.js";
export { AiGateway } from "./ai-gateway.js";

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
    return json({ ok: true, service: "Quizme Cloudflare Worker", aiConfigured: Boolean(env.GEMINI_API_KEY || env.NVIDIA_API_KEY), liveGames: "Durable Object" }, 200, headers);
  }
  if (url.pathname === "/api/discover" && request.method === "GET") {
    try {
      const stub = env.PUBLISHED_SETS.get(env.PUBLISHED_SETS.idFromName("quizme-published-sets"));
      const response = await stub.fetch("https://published-sets/list" + url.search);
      const payload = await response.json();
      return json(payload, response.status, headers);
    } catch (error) { return errorResponse(request, env, error.message || "Discover is unavailable.", 502); }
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
      const entries = await this.state.storage.list({ prefix: "published:", limit: 1000 });
      const sets = Array.from(entries.values()).filter(set => !search || (set.title + " " + set.description + " " + set.ownerName).toLowerCase().includes(search)).sort((a, b) => b.publishedAt - a.publishedAt).slice(0, 100).map(({ ownerId, ...set }) => set);
      return json({ sets });
    }
    if (url.pathname === "/publish" && request.method === "POST") {
      const payload = await request.json();
      if (!payload.ownerId || !payload.set?.id || !payload.set?.title || !Array.isArray(payload.set.cards)) return json({ error: "Invalid published set." }, 400);
      const existing = await this.state.storage.get("published:" + payload.set.id);
      if (existing && existing.ownerId !== String(payload.ownerId)) return json({ error: "That study set ID is already in use." }, 409);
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
    return {
      pin: room.pin,
      status: room.status,
      questionIndex: room.questionIndex,
      durationMinutes: room.durationMinutes,
      endsAt: room.endsAt || null,
      remainingSeconds: room.endsAt ? Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000)) : null,
      players: [...room.players.values()].map((player) => ({ id: player.id, nickname: player.nickname, score: player.score, connected: player.connected, answer: player.answer !== null })),
      leaderboard: [...room.players.values()].sort((a, b) => b.score - a.score).map((player) => ({
        nickname: player.nickname, score: player.score,
        ...(includeResults ? { correct: player.correct || 0, incorrect: player.incorrect || 0, answered: (player.correct || 0) + (player.incorrect || 0), accuracy: ((player.correct || 0) + (player.incorrect || 0)) ? Math.round((player.correct || 0) / ((player.correct || 0) + (player.incorrect || 0)) * 100) : 0 } : {}),
      })),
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
    const playerPayload = type === "finished" ? JSON.stringify({ type, ...extra, room: this.roomView(room, false) }) : hostPayload;
    for (const player of room.players.values()) {
      try { if (player.ws?.readyState === WebSocket.OPEN) player.ws.send(playerPayload); } catch {}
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
    const source = room.questions[Math.floor(Math.random() * room.questions.length)];
    const correctText = source.choices[source.correctIndex];
    const choices = source.choices.map((text) => ({ text, correct: text === correctText })).sort(() => Math.random() - 0.5);
    player.activeQuestion = { questionId: source.id, prompt: source.prompt, choices: choices.map((choice) => choice.text), correctIndex: choices.findIndex((choice) => choice.correct) };
    player.answer = null;
    player.questionStarted = Date.now();
    player.questionCount = (player.questionCount || 0) + 1;
    this.send(player.ws, "question", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: player.questionCount - 1, total: room.questions.length, room: this.roomView(room) });
  }

  scheduleNext(room, player, delay = 1100) {
    const pin = room.pin, id = player.id;
    setTimeout(() => {
      const activeRoom = this.rooms.get(pin), activePlayer = activeRoom?.players.get(id);
      if (activeRoom?.status === "playing" && activePlayer?.connected && !(activeRoom.endsAt && Date.now() >= activeRoom.endsAt)) this.sendQuestion(activeRoom, activePlayer);
      else if (activeRoom?.status === "playing" && Date.now() >= activeRoom.endsAt) this.finishRoom(activeRoom);
    }, delay);
  }

  finishRoom(room) {
    if (!room || room.status !== "playing") return;
    room.status = "finished";
    if (room.timerInterval) clearInterval(room.timerInterval);
    room.timerInterval = null;
    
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
      if (player) { player.connected = false; player.ws = null; }
    }
    this.broadcast(room, "scores");
  }

  async onMessage(ws, raw) {
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    let message;
    try { message = JSON.parse(text); } catch { return this.send(ws, "error", { message: "Invalid game message." }); }
    if (!message || typeof message.type !== "string") return;
    const client = this.clients.get(ws);
    if (!client) return;

    if (message.type === "host") {
      if (!Array.isArray(message.questions) || !message.questions.length) return this.send(ws, "error", { message: "Add questions before hosting." });
      const duration = Number(message.durationMinutes || 15);
      if (!Number.isFinite(duration) || duration < 1 || duration > 180) return this.send(ws, "error", { message: "Game duration must be between 1 and 180 minutes." });
      let pin;
      do { pin = String(Math.floor(100000 + Math.random() * 900000)); } while (this.rooms.has(pin));
      const questions = message.questions.slice(0, 50).map((question, index) => ({
        id: index,
        prompt: String(question.prompt || "").slice(0, 500),
        choices: Array.isArray(question.choices) ? question.choices.slice(0, 4).map((choice) => String(choice).slice(0, 300)) : [],
        correctIndex: Math.max(0, Math.min(3, Number(question.correctIndex) || 0)),
      })).filter((question) => question.prompt && question.choices.length === 4);
      if (!questions.length) return this.send(ws, "error", { message: "Questions must have four answer choices." });
      const room = { pin, status: "lobby", questions, questionIndex: -1, players: new Map(), hostWs: ws, lastActive: Date.now(), durationMinutes: Math.round(duration), endsAt: null, questionStarted: null, actions: [], questionStats: Object.fromEntries(questions.map(question => [question.id, { attempts: 0, correct: 0, totalTime: 0 }])) };
      this.rooms.set(pin, room);
      client.role = "host"; client.room = pin;
      this.send(ws, "hosted", { pin, joinUrl: `${this.env.PUBLIC_APP_URL || "https://quizme.syedhaqanali.workers.dev"}/?join=${pin}` });
      this.broadcast(room, "lobby");
      return;
    }

    if (message.type === "join") {
      const room = this.getRoom(message.pin);
      if (!room) return this.send(ws, "error", { message: "That game code is invalid or has expired." });
      if (!["lobby", "playing"].includes(room.status)) return this.send(ws, "error", { message: "This game is no longer accepting players." });
      if (room.players.size >= 100) return this.send(ws, "error", { message: "This game is full." });
      const nickname = String(message.nickname || "").trim().slice(0, 20);
      if (nickname.length < 2) return this.send(ws, "error", { message: "Your name must be at least 2 characters." });
      const id = crypto.randomUUID();
      room.players.set(id, { id, nickname, score: 0, connected: true, ws, answer: null, correct: 0, incorrect: 0, totalTime: 0, questionCount: 0, activeQuestion: null });
      client.role = "player"; client.room = room.pin; client.playerId = id;
      this.send(ws, "joined", { pin: room.pin, playerId: id });
      if (room.status === "playing") {
        this.sendQuestion(room, room.players.get(id));
        this.broadcast(room, "scores");
      } else this.broadcast(room, "lobby");
      return;
    }

    const room = this.getRoom(client.room);
    if (!room) return this.send(ws, "error", { message: "Your game room is no longer available." });

    if (client.role === "host") {
      if (message.type === "start") {
        if (room.status !== "lobby") return;
        room.status = "playing"; room.questionIndex = 0; room.questionStarted = Date.now(); room.endsAt = Date.now() + room.durationMinutes * 60000;
        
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
      if (message.type === "close") {
        this.broadcast(room, "closed");
        this.rooms.delete(room.pin);
        return;
      }
    }

    if (client.role === "player" && message.type === "continueGame") {
      const player = room.players.get(client.playerId);
      if (!player || room.status !== "playing" || !player.waitingForContinue) return;
      player.waitingForContinue = false;
      if (room.endsAt && Date.now() >= room.endsAt) { this.finishRoom(room); return; }
      this.sendQuestion(room, player);
      return;
    }

    if (client.role === "player" && message.type === "answer") {
      const player = room.players.get(client.playerId);
      const question = player?.activeQuestion;
      if (!player || room.status !== "playing" || player.answer !== null || !question) return;
      if (room.endsAt && Date.now() >= room.endsAt) { this.finishRoom(room); return; }
      const answer = Number(message.choice);
      if (!Number.isInteger(answer) || answer < 0 || answer > 3) return;
      const elapsed = Math.max(0, Date.now() - (player.questionStarted || Date.now()));
      player.answer = answer; player.totalTime += elapsed;
      const correct = answer === question.correctIndex;
      const questionStat = room.questionStats?.[question.questionId];
      if (questionStat) { questionStat.attempts++; questionStat.totalTime += elapsed; if (correct) questionStat.correct++; }
      if (correct) {
        player.correct++;
        player.score += 1000 + Math.max(0, Math.round(500 * (1 - elapsed / 20000)));
        const pool = [
          {type:"points",amount:500+Math.floor(Math.random()*2501),label:"Bonus points"},
          {type:"points",amount:1000+Math.floor(Math.random()*4001),label:"Gold bonus"},
          {type:"shield",amount:0,label:"Shield"},
          {type:"swap",amount:0,label:"Swap scores"},
          {type:"take",amount:0,label:"Take 25% of points"},
          {type:"lose",amount:300+Math.floor(Math.random()*1201),label:"Lose points"},
          {type:"nothing",amount:0,label:"Empty chest"}
        ];
        player.pendingChests = Array.from({length:3},()=>({...pool[Math.floor(Math.random()*pool.length)]}));
        this.send(ws, "answerResult", {correct:true,correctIndex:question.correctIndex,score:player.score,chestOffer:true});
        this.send(ws, "chestOffer", {chests:[0,1,2].map(index=>({id:index,label:"Chest "+(index+1)}))});
      } else {
        player.incorrect++;
        this.send(ws, "answerResult", {correct:false,correctIndex:question.correctIndex,score:player.score});
        this.scheduleNext(room, player, 3000);
      }
      
      this.broadcast(room, "scores");
    }

    if (client.role === "player" && message.type === "selectTarget") {
      const player = room.players.get(client.playerId);
      const pending = player?.pendingReward;
      if (!player || room.status !== "playing" || !pending || !["take","swap"].includes(pending.reward.type)) return;
      const target = room.players.get(String(message.targetId));
      if (!target || target.id === player.id || !target.connected) return;
      let outcome;
      if (pending.reward.type === "swap") {
        const score = player.score; player.score = target.score; target.score = score;
        outcome = "Swapped scores with " + target.nickname;
        this.action(room, player.nickname + " swapped scores with " + target.nickname + ".");
      } else {
        const amount = Math.min(target.score, Math.max(1, Math.floor(target.score * .25)));
        target.score -= amount; player.score += amount;
        outcome = "Took " + amount + " points from " + target.nickname;
        this.action(room, player.nickname + " took " + amount + " points from " + target.nickname + ".");
      }
      const {picked,reward,chests}=pending; player.pendingReward=null; player.pendingChests=null;
      
      this.send(ws, "chestResult", {picked,score:player.score,rewards:chests.map((chest,index)=>({index,label:chest.label,amount:chest.amount,type:chest.type,picked:index===picked,result:index===picked?outcome:chest.label}))});
      this.broadcast(room, "scores");
      player.waitingForContinue = true;
    }

    if (client.role === "player" && message.type === "pickChest") {
      const player = room.players.get(client.playerId);
      if (!player || room.status !== "playing" || !Array.isArray(player.pendingChests) || player.pendingChests.length !== 3 || player.pendingReward) return;
      const picked = Number(message.index);
      if (!Number.isInteger(picked) || picked < 0 || picked > 2) return;
      const chests = player.pendingChests, reward = chests[picked];
      const others = [...room.players.values()].filter((p) => p.id !== player.id && p.connected);
      if ((reward.type === "swap" || reward.type === "take") && others.length) {
        player.pendingReward = { picked, reward, chests };
        this.send(ws, "targetPlayers", { action: reward.type, picked, players: others.map((p) => ({ id: p.id, nickname: p.nickname, score: p.score })) });
        return;
      }
      let outcome = reward.label;
      if (reward.type === "points") player.score += reward.amount;
      else if (reward.type === "lose") player.score = Math.max(0, player.score - reward.amount);
      else if (reward.type === "swap" && others.length) {
        const target = others[Math.floor(Math.random() * others.length)], score = player.score;
        player.score = target.score; target.score = score; outcome = "Swapped scores with "+target.nickname;
        this.action(room, player.nickname+" swapped scores with "+target.nickname+".");
      } else if (reward.type === "take" && others.length) {
        const target = others[Math.floor(Math.random() * others.length)], amount = Math.min(target.score, Math.floor(target.score * .25));
        target.score -= amount; player.score += amount; outcome = "Took "+amount+" points from "+target.nickname;
        this.action(room, player.nickname+" took "+amount+" points from "+target.nickname+".");
      } else if (reward.type === "swap" || reward.type === "take") outcome = "No eligible opponent — no score change";
      else if (reward.type === "shield") { player.shield = true; outcome = "Shield collected"; }
      if (reward.type === "points") outcome = reward.amount+" points";
      if (reward.type === "lose") outcome = "Lost "+reward.amount+" points";
      player.pendingChests = null;

      this.send(ws, "chestResult", {picked,score:player.score,rewards:chests.map((chest,index)=>({index,label:chest.label,amount:chest.amount,type:chest.type,picked:index===picked,result:index===picked?outcome:chest.label}))});
      this.broadcast(room, "scores");
      this.scheduleNext(room, player, 3500);
    }
  }
}


export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") || url.pathname === "/health") return handleApi(request, env);
    if (url.pathname === "/live" || url.pathname.startsWith("/live/")) {
      const origin = request.headers.get("Origin") || "";
      if (origin && !allowedOrigins(env).includes(origin)) return new Response("Origin not allowed", { status: 403 });
      const id = env.LIVE_ROOMS.idFromName("quizme-live-rooms");
      return env.LIVE_ROOMS.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};


// Legacy Durable Object exports retained for Cloudflare migration compatibility.
// Email routes are removed; these classes are not used by application routes.
export class WelcomeEmailState { constructor(state, env) { this.state = state; this.env = env; } }
export class EmailOtpState { constructor(state, env) { this.state = state; this.env = env; } }
