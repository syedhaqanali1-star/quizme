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
  return { uid: user.localId, email: user.email || "", name: user.displayName || user.email?.split("@")[0] || "Student" };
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


function base64Url(bytes) {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
async function firebaseCustomToken(env, email) {
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) throw Object.assign(new Error("Email code sign-in needs FIREBASE_SERVICE_ACCOUNT_JSON configured as a Cloudflare Worker secret."), { status: 503 });
  let account;
  try { account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON); } catch { throw Object.assign(new Error("Firebase service-account secret is not valid JSON."), { status: 503 }); }
  if (!account.client_email || !account.private_key || !account.project_id) throw Object.assign(new Error("Firebase service-account secret is missing required fields."), { status: 503 });
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  // Firebase UIDs must be stable and at most 128 characters.
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email.toLowerCase())));
  const uid = "qm_" + [...digest.slice(0, 18)].map(b => b.toString(16).padStart(2, "0")).join("");
  const payload = base64Url(JSON.stringify({ iss: account.client_email, sub: account.client_email, aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit", iat: now, exp: now + 3600, uid, claims: { email: email.toLowerCase(), email_verified: true } }));
  const unsigned = header + "." + payload;
  const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = Uint8Array.from(atob(pem), ch => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", binary, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const customToken = unsigned + "." + base64Url(new Uint8Array(signature));
  const signIn = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=" + env.FIREBASE_WEB_API_KEY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: customToken, returnSecureToken: true }) });
  const session = await signIn.json().catch(() => ({}));
  if (!signIn.ok || !session.idToken) throw Object.assign(new Error("Firebase could not complete email sign-in. Check the service-account configuration and enabled Identity Toolkit API."), { status: 502 });
  const update = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update?key=" + env.FIREBASE_WEB_API_KEY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: session.idToken, email: email.toLowerCase(), emailVerified: true, returnSecureToken: true }) });
  const updated = await update.json().catch(() => ({}));
  if (!update.ok || !updated.idToken) {
    const firebaseError = String(updated.error?.message || "UNKNOWN_FIREBASE_ERROR").replace(/[^A-Z0-9_]/gi, "").slice(0, 80) || "UNKNOWN_FIREBASE_ERROR";
    console.error("Firebase email account setup failed:", firebaseError);
    throw Object.assign(new Error("Firebase account setup failed (" + firebaseError + ")."), { status: 502 });
  }
  return { customToken, email: email.toLowerCase() };
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const headers = corsHeaders(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (url.pathname === "/api/auth/email/send" && request.method === "POST") {
    if (!env.EMAIL_OTP.get) return errorResponse(request, env, "Email verification is not configured. Deploy the EMAIL_OTP Durable Object binding first.", 503);
    let body; try { body = await request.json(); } catch { return errorResponse(request, env, "Enter a valid email address.", 400); }
    const email = String(body.email || "").trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return errorResponse(request, env, "Enter a valid email address.", 400);
    if (!env.RESEND_API_KEY) return errorResponse(request, env, "Email delivery is not configured. Add RESEND_API_KEY to Cloudflare Worker secrets.", 503);
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) return errorResponse(request, env, "Email sign-in is not fully configured yet. Add FIREBASE_SERVICE_ACCOUNT_JSON as a Cloudflare Worker secret.", 503);
    try {
      const id = env.EMAIL_OTP.idFromName(email);
      const response = await env.EMAIL_OTP.get(id).fetch("https://otp.internal/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send", email, apiKey: env.RESEND_API_KEY, from: env.RESEND_FROM || "Quizme <onboarding@resend.dev>", appUrl: env.PUBLIC_APP_URL || "https://quizme.webryxo.com" }) });
      const result = await response.json().catch(() => ({}));
      return response.ok ? json({ ok: true }, 200, headers) : errorResponse(request, env, result.error || "Could not send a verification code.", response.status);
    } catch (error) {
      console.error("Email OTP send failed:", error instanceof Error ? error.message : "Unknown Worker error");
      return errorResponse(request, env, "The email service is temporarily unavailable. Please try again shortly.", 502);
    }
  }
  if (url.pathname === "/api/auth/email/verify" && request.method === "POST") {
    let body; try { body = await request.json(); } catch { return errorResponse(request, env, "Enter the code from your email.", 400); }
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").replace(/\D/g, "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) return errorResponse(request, env, "Enter the email address and six-digit code.", 400);
    const id = env.EMAIL_OTP.idFromName(email);
    const response = await env.EMAIL_OTP.get(id).fetch("https://otp.internal/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "verify", email, code }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.verified) return errorResponse(request, env, result.error || "That code is invalid or expired.", response.status || 400);
    try { return json(await firebaseCustomToken(env, email), 200, headers); }
    catch (error) { return errorResponse(request, env, error.message || "Could not complete sign-in.", error.status || 502); }
  }

  if ((url.pathname === "/health" || url.pathname === "/api/health") && request.method === "GET") {
    return json({ ok: true, service: "Quizme Cloudflare Worker", aiConfigured: Boolean(env.NVIDIA_API_KEY), liveGames: "Durable Object" }, 200, headers);
  }

  if (request.method !== "POST") return errorResponse(request, env, "Not found.", 404);

  let user;
  try {
    user = await verifyFirebaseUser(request, env);
  } catch (error) {
    return errorResponse(request, env, error.message || "Authentication failed.", error.status || 401);
  }

  try {
    if (url.pathname === "/api/welcome") {
      if (!user.email || !env.RESEND_API_KEY) return errorResponse(request, env, "Welcome email is not configured yet.", 503);
      const id = env.WELCOME_EMAILS.idFromName(user.uid);
      const r = await env.WELCOME_EMAILS.get(id).fetch("https://welcome.internal/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uid: user.uid, email: user.email, name: user.name || "there", appUrl: env.PUBLIC_APP_URL || "https://quizme.webryxo.com", apiKey: env.RESEND_API_KEY, from: env.RESEND_FROM || "Quizme <onboarding@resend.dev>" }) });
      const result = await r.json().catch(() => ({}));
      if (!r.ok) return errorResponse(request, env, result.error || "Welcome email could not be sent.", r.status);
      return json({ ok: true, sent: !!result.sent, alreadySent: !!result.alreadySent }, 200, headers);
    }

    if (url.pathname === "/api/ai/generate") {
      const body = await request.json();
      const text = String(body.text || "").trim();
      const title = String(body.title || "Study set").trim().slice(0, 120);
      const instruction = String(body.instruction || "Make useful flashcards from this material.").slice(0, 1000);
      if (text.length < 5) return errorResponse(request, env, "Paste a little more study material first.", 400);
      if (text.length > 25000) return errorResponse(request, env, "Please keep source text under 25,000 characters.", 413);
      const prompt = `Create accurate educational flashcards using ONLY the supplied source where possible. Return valid JSON with shape {"cards":[{"term":"...","definition":"...","example":"..."}]}. Generate 4-40 cards depending on material, never invent facts, combine duplicates, preserve language/terminology. User instruction: ${instruction}\nTitle: ${title}\nSOURCE:\n${text}`;
      let raw = await callNvidia(env, [
        { role: "system", content: "You are Quizme, a careful study-material organizer. Return only valid JSON." },
        { role: "user", content: prompt },
      ]);
      let cards;
      try { cards = parseCards(raw); }
      catch {
        raw = await callNvidia(env, [
          { role: "system", content: 'Repair the following into valid JSON shaped as {"cards":[{"term":"","definition":"","example":""}]}. Keep only valid flashcards and do not add facts.' },
          { role: "user", content: raw },
        ]);
        cards = parseCards(raw);
      }
      if (!cards.length) throw new Error("No usable flashcards were found. Try adding clearer source material.");
      return json({ title, cards, generatedFor: user.uid }, 200, headers);
    }

    if (url.pathname === "/api/ai/assistant") {
      const body = await request.json();
      const question = String(body.question || "").slice(0, 1500);
      const cards = Array.isArray(body.cards) ? body.cards.slice(0, 100) : [];
      if (!question.trim()) return errorResponse(request, env, "Type a question first.", 400);
      const answer = await callNvidia(env, [
        { role: "system", content: "You are Quizme AI, a friendly educational tutor. Explain clearly, stay grounded in supplied study material, and say when it does not contain enough information." },
        { role: "user", content: `STUDY MATERIAL:\n${cards.map((card) => `${String(card.term).slice(0, 300)} — ${String(card.definition).slice(0, 600)}`).join("\n")}\n\nStudent asks: ${question}` },
      ], false);
      return json({ answer }, 200, headers);
    }

    if (url.pathname === "/api/ai/image") {
      const form = await request.formData();
      const file = form.get("file");
      if (!file || typeof file.arrayBuffer !== "function") return errorResponse(request, env, "Choose an image or supported document first.", 400);
      if (file.size > 8 * 1024 * 1024) return errorResponse(request, env, "Files must be 8 MB or smaller.", 413);
      const allowed = ["image/jpeg", "image/png", "image/webp", "text/plain", "application/pdf"];
      if (!allowed.includes(file.type)) return errorResponse(request, env, "Unsupported file type. Use JPG, PNG, WEBP, TXT or PDF.", 415);
      const title = String(form.get("title") || "Study set").slice(0, 120);
      if (file.type === "text/plain") {
        const extracted = (await file.text()).slice(0, 25000);
        const raw = await callNvidia(env, [
          { role: "system", content: "You are Quizme. Return only JSON flashcards based on supplied text." },
          { role: "user", content: `Extract educational content into JSON {"cards":[{"term":"...","definition":"...","example":"..."}]}.\n${extracted}` },
        ]);
        const cards = parseCards(raw);
        if (!cards.length) throw new Error("No usable cards found. Try a clearer file or paste the text.");
        return json({ title, cards }, 200, headers);
      }
      if (file.type === "application/pdf") {
        return errorResponse(request, env, "PDF extraction is not available in this Cloudflare version yet. Export the page as an image or copy its text into Quizme for now.", 415);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const base64 = btoa(binary);
      const raw = await callNvidia(env, [
        { role: "system", content: "You are an accurate OCR and study-card assistant. Return only JSON." },
        { role: "user", content: [
          { type: "text", text: 'Read this educational image and extract useful flashcards. Return JSON {"cards":[{"term":"...","definition":"...","example":"..."}]}. Preserve exact spellings and meanings; do not guess illegible text. Aim for 4-40 cards.' },
          { type: "image_url", image_url: { url: `data:${file.type};base64,${base64}` } },
        ] },
      ]);
      const cards = parseCards(raw);
      if (!cards.length) throw new Error("No usable cards found. Try a clearer image or paste the text.");
      return json({ title, cards }, 200, headers);
    }

    return errorResponse(request, env, "Not found.", 404);
  } catch (error) {
    return errorResponse(request, env, error.message || "The request failed.", error.status || 502);
  }
}


export class EmailOtpState {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(request) {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    let body; try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
    const email = String(body.email || "").trim().toLowerCase();
    if (body.action === "send") {
      if (!email || !body.apiKey) return json({ error: "Email verification is not configured." }, 503);
      return this.state.blockConcurrencyWhile(async () => {
        const now = Date.now();
        const rate = await this.state.storage.get("sendRate") || { lastSent: 0, windowStart: now, sends: 0 };
        const lastSent = rate.lastSent || 0;
        const windowStart = rate.windowStart || now;
        let sends = rate.sends || 0;
        if (now - lastSent < 60_000) return json({ error: "Please wait a minute before requesting another code." }, 429);
        if (now - windowStart > 60 * 60_000) { sends = 0; await this.state.storage.put("windowStart", now); }
        if (sends >= 5) return json({ error: "Too many codes requested. Try again in an hour." }, 429);
        const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
        const salt = base64Url(crypto.getRandomValues(new Uint8Array(16)));
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + code));
        const hash = base64Url(new Uint8Array(digest));
        const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + body.apiKey, "Content-Type": "application/json" }, body: JSON.stringify({ from: body.from || "Quizme <onboarding@resend.dev>", to: [email], subject: "Your Quizme sign-in code", text: "Your Quizme verification code is " + code + ". It expires in 10 minutes. If you did not request this, you can ignore this email.", html: "<div style='font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:30px;color:#172033'><h1 style='color:#6555e8'>Your Quizme code</h1><p>Use this one-time code to sign in to Quizme:</p><div style='font-size:34px;letter-spacing:10px;font-weight:700;padding:18px 0'>" + code + "</div><p>This code expires in 10 minutes. If you did not request it, ignore this email.</p></div>" }) });
        if (!response.ok) {
          const resendBody = await response.json().catch(() => ({}));
          const resendCode = String(resendBody?.name || resendBody?.error?.name || resendBody?.message || "RESEND_REQUEST_FAILED")
            .replace(/[^A-Z0-9_]/gi, "_")
            .replace(/_+/g, "_")
            .slice(0, 64) || "RESEND_REQUEST_FAILED";
          console.error("Resend OTP delivery failed:", response.status, resendCode);
          return json({
            error: "Resend could not deliver the code (HTTP " + response.status + ", " + resendCode + "). Check Resend Emails for the matching attempt."
          }, 502);
        }
        await this.state.storage.put("otpState", { codeHash: hash, codeSalt: salt, expiresAt: now + 10 * 60_000, attempts: 0 });
        await this.state.storage.put("sendRate", { lastSent: now, windowStart: now - windowStart > 60 * 60_000 ? now : windowStart, sends: sends + 1 });
        return json({ ok: true });
      });
    }
    if (body.action === "verify") {
      return this.state.blockConcurrencyWhile(async () => {
        const stored = await this.state.storage.get("otpState") || {};
        if (!stored.codeHash || !stored.codeSalt || !stored.expiresAt || Date.now() > stored.expiresAt) {
          await this.state.storage.delete("otpState");
          return json({ error: "That code has expired. Request a new one." }, 400);
        }
        if ((stored.attempts || 0) >= 5) {
          await this.state.storage.delete("otpState");
          return json({ error: "Too many incorrect attempts. Request a new code." }, 429);
        }
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stored.codeSalt + ":" + String(body.code || "")));
        const candidate = base64Url(new Uint8Array(digest));
        if (candidate !== stored.codeHash) {
          await this.state.storage.put("otpState", { ...stored, attempts: (stored.attempts || 0) + 1 });
          return json({ error: "That code is incorrect. Check your email and try again." }, 400);
        }
        await this.state.storage.delete("otpState");
        return json({ verified: true });
      });
    }
    return json({ error: "Unknown action." }, 400);
  }
}

export class WelcomeEmailState {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(request) {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    let p; try { p = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
    if (!p?.uid || !p?.email || !p?.apiKey) return json({ error: "Welcome email is not configured." }, 503);
    return this.state.blockConcurrencyWhile(async () => {
      if (await this.state.storage.get("welcomeEmailStatus") === "sent") return json({ ok: true, sent: false, alreadySent: true });
      const name = String(p.name || "there").replace(/[&<>]/g, "");
      const appUrl = String(p.appUrl || "https://quizme.webryxo.com");
      const html = "<div style='font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#211b3a'><div style='background:#6d4aff;color:white;padding:28px;text-align:center'><h1>Welcome to Quizme!</h1><p>Make learning feel like progress.</p></div><div style='padding:28px'><h2>Hi " + name + "!</h2><p>We're excited to have you in Quizme. Your learning space is ready.</p><ul><li>Create flashcards and quizzes</li><li>Organize study sets</li><li>Use AI-powered study tools</li><li>Play live learning games</li></ul><p><a href='" + appUrl + "' style='background:#6d4aff;color:white;padding:14px 22px;text-decoration:none;border-radius:8px'>Start learning</a></p><p>Happy studying,<br>The Quizme Team</p></div></div>";
      const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + p.apiKey, "Content-Type": "application/json" }, body: JSON.stringify({ from: p.from || "Quizme <onboarding@resend.dev>", to: [p.email], subject: "Welcome to Quizme!", html: html, text: "Welcome to Quizme, " + name + "! Create flashcards, practice quizzes, organize study sets, and learn together. Get started: " + appUrl }) });
      if (!r.ok) return json({ error: "Resend could not send the welcome email (" + r.status + "). " + (await r.text()).slice(0, 250) }, 502);
      await this.state.storage.put("welcomeEmailStatus", "sent");
      return json({ ok: true, sent: true, alreadySent: false });
    });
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

  roomView(room) {
    return {
      pin: room.pin,
      status: room.status,
      questionIndex: room.questionIndex,
      durationMinutes: room.durationMinutes,
      remainingSeconds: room.endsAt ? Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000)) : null,
      questions: room.questions.map(({ prompt, choices }) => ({ prompt, choices })),
      players: [...room.players.values()].map((player) => ({ id: player.id, nickname: player.nickname, score: player.score, connected: player.connected, answer: player.answer !== null })),
      leaderboard: [...room.players.values()].sort((a, b) => b.score - a.score).map((player) => ({ nickname: player.nickname, score: player.score })),
    };
  }

  broadcast(room, type, extra = {}) {
    const payload = JSON.stringify({ type, ...extra, room: this.roomView(room) });
    for (const player of room.players.values()) {
      try { if (player.ws?.readyState === WebSocket.OPEN) player.ws.send(payload); } catch {}
    }
    try { if (room.hostWs?.readyState === WebSocket.OPEN) room.hostWs.send(payload); } catch {}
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
      const questions = message.questions.slice(0, 50).map((question) => ({
        prompt: String(question.prompt || "").slice(0, 500),
        choices: Array.isArray(question.choices) ? question.choices.slice(0, 4).map((choice) => String(choice).slice(0, 300)) : [],
        correctIndex: Math.max(0, Math.min(3, Number(question.correctIndex) || 0)),
      })).filter((question) => question.prompt && question.choices.length === 4);
      if (!questions.length) return this.send(ws, "error", { message: "Questions must have four answer choices." });
      const room = { pin, status: "lobby", questions, questionIndex: -1, players: new Map(), hostWs: ws, lastActive: Date.now(), durationMinutes: Math.round(duration), endsAt: null, questionStarted: null };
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
      room.players.set(id, { id, nickname, score: 0, connected: true, ws, answer: null, correct: 0, incorrect: 0, totalTime: 0 });
      client.role = "player"; client.room = room.pin; client.playerId = id;
      this.send(ws, "joined", { pin: room.pin, playerId: id });
      if (room.status === "playing" && room.questionIndex >= 0) {
        const question = room.questions[room.questionIndex];
        this.send(ws, "question", { question: { prompt: question.prompt, choices: question.choices }, index: room.questionIndex, total: room.questions.length, room: this.roomView(room) });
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
        this.broadcast(room, "question", { question: room.questions[0], index: 0, total: room.questions.length });
        return;
      }
      if (message.type === "next") {
        if (room.status !== "playing") return;
        if ((room.endsAt && Date.now() >= room.endsAt) || room.questionIndex + 1 >= room.questions.length) {
          room.status = "finished"; this.broadcast(room, "finished"); return;
        }
        room.questionIndex++;
        for (const player of room.players.values()) player.answer = null;
        room.questionStarted = Date.now();
        this.broadcast(room, "question", { question: room.questions[room.questionIndex], index: room.questionIndex, total: room.questions.length });
        return;
      }
      if (message.type === "close") {
        this.broadcast(room, "closed");
        this.rooms.delete(room.pin);
        return;
      }
    }

    if (client.role === "player" && message.type === "answer") {
      const player = room.players.get(client.playerId);
      const question = room.questions[room.questionIndex];
      if (!player || room.status !== "playing" || player.answer !== null || !question) return;
      const answer = Number(message.choice);
      if (!Number.isInteger(answer) || answer < 0 || answer > 3) return;
      const elapsed = Math.max(0, Date.now() - room.questionStarted);
      player.answer = answer; player.totalTime += elapsed;
      if (answer === question.correctIndex) { player.correct++; player.score += 1000 + Math.max(0, Math.round(500 * (1 - elapsed / 20000))); }
      else player.incorrect++;
      this.send(ws, "answerResult", { correct: answer === question.correctIndex, correctIndex: question.correctIndex, score: player.score });
      this.broadcast(room, "scores");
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
