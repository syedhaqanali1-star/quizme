const DEFAULT_CONFIG = {
  models: {
    flashcardGeneration: { provider: "gemini", model: "gemini-3.5-flash-lite" },
    quizGeneration: { provider: "gemini", model: "gemini-3.5-flash-lite" },
    notesSummarization: { provider: "gemini", model: "gemini-3.5-flash-lite" },
    pdfUnderstanding: { provider: "gemini", model: "gemini-3.5-flash-lite" },
    imageToStudyMaterial: { provider: "gemini", model: "gemini-3.8-flash" },
    generalStudyAssistant: { provider: "gemini", model: "gemini-3.5-flash-lite" },
    difficultExplanations: { provider: "nvidia", model: "nvidia/nemotron-3-ultra-550b-a55b" },
    complexMathReasoning: { provider: "nvidia", model: "nvidia/nemotron-3-ultra-550b-a55b" },
    advancedProblemSolving: { provider: "nvidia", model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
    geminiFailureFallback: { provider: "nvidia", model: "nvidia/nemotron-3.5-lightning-30b-a3b" }
  },
  providers: {
    gemini: { enabled: true, baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
    nvidia: { enabled: true, baseUrl: "https://integrate.api.nvidia.com/v1" }
  },
  dailyUserLimit: 150,
  providerDailyLimits: { gemini: 3000, nvidia: 3000 },
  maxConcurrent: 4,
  maxQueue: 100,
  cacheTtlSeconds: 86400
};

function response(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
}
function configWith(saved) {
  const config = structuredClone(DEFAULT_CONFIG);
  if (!saved || typeof saved !== "object") return config;
  for (const [key, value] of Object.entries(saved.models || {})) {
    if (config.models[key] && value && ["gemini", "nvidia"].includes(value.provider) && typeof value.model === "string" && value.model.trim()) {
      config.models[key] = { provider: value.provider, model: value.model.trim().slice(0, 160) };
    }
  }
  for (const provider of ["gemini", "nvidia"]) {
    const item = saved.providers?.[provider];
    if (!item || typeof item !== "object") continue;
    const host = provider === "gemini" ? "generativelanguage.googleapis.com" : "integrate.api.nvidia.com";
    try {
      const url = new URL(item.baseUrl || config.providers[provider].baseUrl);
      if (url.protocol === "https:" && url.hostname === host) config.providers[provider].baseUrl = url.origin + url.pathname.replace(/\/$/, "");
    } catch {}
    if (typeof item.enabled === "boolean") config.providers[provider].enabled = item.enabled;
  }
  for (const key of ["dailyUserLimit", "maxConcurrent", "maxQueue", "cacheTtlSeconds"]) {
    if (Number.isFinite(Number(saved[key]))) config[key] = Number(saved[key]);
  }
  config.dailyUserLimit = Math.max(1, Math.min(10000, Math.round(config.dailyUserLimit)));
  for (const provider of ["gemini", "nvidia"]) { const limit = Number(saved.providerDailyLimits?.[provider]); if (Number.isFinite(limit)) config.providerDailyLimits[provider] = Math.max(1, Math.min(100000, Math.round(limit))); }
  config.maxConcurrent = Math.max(1, Math.min(16, Math.round(config.maxConcurrent)));
  config.maxQueue = Math.max(1, Math.min(500, Math.round(config.maxQueue)));
  config.cacheTtlSeconds = Math.max(0, Math.min(604800, Math.round(config.cacheTtlSeconds)));
  return config;
}
function isAdmin(email, env) {
  return Boolean(email && String(env.AI_ADMIN_EMAILS || "").split(",").map(x => x.trim().toLowerCase()).includes(String(email).toLowerCase()));
}
async function hash(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, "0")).join("");
}
function parseCards(raw) {
  const clean = String(raw || "").trim().replace(/^\x60\x60\x60(?:json)?/i, "").replace(/\x60\x60\x60$/, "").trim();
  const parsed = JSON.parse(clean);
  const cards = Array.isArray(parsed) ? parsed : parsed.cards;
  if (!Array.isArray(cards)) throw new Error("AI returned no card list. Please retry.");
  return cards.filter(x => x && typeof x.term === "string" && typeof x.definition === "string" && x.term.trim() && x.definition.trim()).slice(0, 100).map(x => ({ id: crypto.randomUUID(), term: x.term.trim().slice(0, 500), definition: x.definition.trim().slice(0, 2000), example: String(x.example || "").slice(0, 1000) }));
}
const transient = new Set([408, 425, 429, 500, 502, 503, 504]);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function imageData(file) {
  const bytes = new Uint8Array(file);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function gatewayRequest(request, env, user, pathname) {
  const stub = env.AI_GATEWAY.get(env.AI_GATEWAY.idFromName("quizme-ai-gateway"));
  let body = {};
  if (pathname === "/api/admin/ai-config") {
    if (request.method === "PUT") body = await request.json();
  } else if (pathname === "/api/ai/image") {
    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file.arrayBuffer !== "function") return new Response(JSON.stringify({ error: "Choose an image or supported document first." }), { status: 400 });
    if (file.size > 8 * 1024 * 1024) return new Response(JSON.stringify({ error: "Files must be 8 MB or smaller." }), { status: 413 });
    if (!["image/jpeg", "image/png", "image/webp", "text/plain", "application/pdf"].includes(file.type)) return new Response(JSON.stringify({ error: "Unsupported file type. Use JPG, PNG, WEBP, TXT or PDF." }), { status: 415 });
    body = { title: String(form.get("title") || "Study set").slice(0, 120), instruction: String(form.get("instruction") || "").slice(0, 1000), mimeType: file.type, fileBase64: imageData(await file.arrayBuffer()) };
  } else if (request.method === "POST") body = await request.json();
  const result = await stub.fetch("https://ai-gateway/" + (pathname === "/api/admin/ai-config" ? "config" : "run"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pathname, method: request.method, uid: user.uid, email: user.email, emailVerified: user.emailVerified, body })
  });
  return result;
}

export class AiGateway {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.queue = [];
    this.active = 0;
    this.inflight = new Map();
  }
  async fetch(request) {
    try {
      const payload = await request.json();
      return payload.pathname === "/api/admin/ai-config" ? await this.admin(payload) : await this.run(payload);
    } catch (error) {
      console.error("AI gateway error:", error?.message);
      const raw = String(error?.message || "");
      const internal = error?.provider || /gemini|nvidia|api key|provider|model|could not be read|empty reply/i.test(raw);
      const status = error?.status && error.status < 600 ? error.status : 500;
      return response({ error: internal ? (status === 429 ? "Quizme AI is getting a lot of requests. Please try again in a minute." : "Quizme AI is having trouble right now. Please try again in a moment.") : raw || "AI request failed." }, internal && status !== 429 ? 503 : status);
    }
  }
  async admin(payload) {
    if (!payload.emailVerified || !isAdmin(payload.email, this.env)) return response({ error: "Admin access is not enabled for this account." }, 403);
    if (payload.method === "GET") {
      const config = configWith(await this.state.storage.get("config"));
      const today = new Date().toISOString().slice(0, 10);
      return response({ config, providers: { geminiConfigured: Boolean(this.env.GEMINI_API_KEY), nvidiaConfigured: Boolean(this.env.NVIDIA_API_KEY) }, usage: await this.state.storage.get("stats:" + today) || { gemini: { calls: 0, requests: 0, rateLimits: 0 }, nvidia: { calls: 0, requests: 0, rateLimits: 0 } } });
    }
    if (payload.method !== "PUT") return response({ error: "Method not allowed." }, 405);
    const config = configWith(payload.body);
    await this.state.storage.put("config", config);
    return response({ config, saved: true });
  }
  enqueue(task, config) {
    if (this.queue.length + this.active >= config.maxConcurrent + config.maxQueue) throw Object.assign(new Error("Quizme is busy right now. Please retry in a moment."), { status: 503 });
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject });
      this.drain(config);
    });
  }
  drain(config) {
    while (this.active < config.maxConcurrent && this.queue.length) {
      const job = this.queue.shift();
      this.active++;
      Promise.resolve().then(job.task).then(job.resolve, job.reject).finally(() => { this.active--; this.drain(config); });
    }
  }
  async reserveUsage(uid, config) {
    const key = "usage:" + uid + ":" + new Date().toISOString().slice(0, 10);
    return this.state.storage.transaction(async tx => {
      const used = Number(await tx.get(key) || 0);
      if (used >= config.dailyUserLimit) throw Object.assign(new Error("You have reached today's AI study limit. Try again tomorrow."), { status: 429 });
      await tx.put(key, used + 1);
    });
  }
  async reserveProviderCall(provider, config) {
    const day = new Date().toISOString().slice(0, 10);
    const key = "providerCalls:" + day + ":" + provider;
    await this.state.storage.transaction(async tx => {
      const calls = Number(await tx.get(key) || 0);
      if (calls >= config.providerDailyLimits[provider]) throw Object.assign(new Error(provider + " daily request safety limit reached. Adjust it in AI settings after checking provider quota and billing."), { status: 429, provider });
      await tx.put(key, calls + 1);
      const statsKey = "stats:" + day;
      const stats = await tx.get(statsKey) || { gemini: { calls: 0, requests: 0, rateLimits: 0 }, nvidia: { calls: 0, requests: 0, rateLimits: 0 } };
      stats[provider] ||= { calls: 0, requests: 0, rateLimits: 0 };
      stats[provider].calls = (stats[provider].calls || 0) + 1;
      await tx.put(statsKey, stats);
    });
  }
  async record(provider, status) {
    const key = "stats:" + new Date().toISOString().slice(0, 10);
    await this.state.storage.transaction(async tx => {
      const stats = await tx.get(key) || { gemini: { calls: 0, requests: 0, rateLimits: 0 }, nvidia: { calls: 0, requests: 0, rateLimits: 0 } };
      stats[provider] ||= { calls: 0, requests: 0, rateLimits: 0 };
      stats[provider].requests++;
      if (status === 429) stats[provider].rateLimits++;
      await tx.put(key, stats);
    });
  }
  async providerCall(provider, model, prompt, jsonMode, media, opts = {}) {
    const config = configWith(await this.state.storage.get("config"));
    const providerConfig = config.providers[provider];
    const key = provider === "gemini" ? this.env.GEMINI_API_KEY : this.env.NVIDIA_API_KEY;
    if (!providerConfig.enabled) throw Object.assign(new Error(provider + " is disabled in AI settings."), { status: 503, provider });
    if (!key) throw Object.assign(new Error(provider + " API key is not configured as a Cloudflare Worker secret."), { status: 503, provider });
    let last;
    const attempts = opts.attempts || 3, maxTokens = opts.maxTokens || 4096;
    for (let attempt = 0; attempt < attempts; attempt++) {
      await this.reserveProviderCall(provider, config);
      try {
        let result;
        const signal = AbortSignal.timeout(opts.timeoutMs || 60000);
        if (provider === "gemini") {
          const parts = [{ text: prompt }];
          if (media) parts.push({ inlineData: { mimeType: media.mimeType, data: media.fileBase64 } });
          result = await fetch(providerConfig.baseUrl + "/models/" + encodeURIComponent(model) + ":generateContent", {
            method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens, ...(jsonMode ? { responseMimeType: "application/json" } : {}) } }), signal
          });
        } else {
          const content = media?.mimeType?.startsWith("image/")
            ? [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: "data:" + media.mimeType + ";base64," + media.fileBase64 } }]
            : prompt;
          result = await fetch(providerConfig.baseUrl.replace(/\/$/, "") + "/chat/completions", {
            method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
            body: JSON.stringify({ model, messages: [{ role: "user", content }], temperature: 0.3, max_tokens: maxTokens, ...(jsonMode ? { response_format: { type: "json_object" } } : {}) }), signal
          });
        }
        await this.record(provider, result.status);
        if (result.ok) {
          const data = await result.json();
          const text = provider === "gemini" ? (data.candidates?.[0]?.content?.parts || []).filter(x => !x.thought).map(x => x.text || "").join("") : (data.choices?.[0]?.message?.content || "");
          if (!String(text).trim()) throw Object.assign(new Error(provider + " returned an empty reply."), { status: 502, provider });
          return text;
        }
        const detail = (await result.text()).slice(0, 180);
        last = Object.assign(new Error(provider + " request failed (" + result.status + "). " + detail), { status: result.status, provider });
        if (!transient.has(result.status) || attempt === attempts - 1) throw last;
      } catch (error) {
        if (error.provider) throw error;
        last = Object.assign(new Error(error.name === "TimeoutError" ? provider + " request timed out." : provider + " could not be reached."), { status: 503, provider });
        if (attempt === attempts - 1) throw last;
      }
      await sleep(Math.min(3000, 250 * (2 ** attempt) + Math.floor(Math.random() * 150)));
    }
    throw last || new Error(provider + " request failed.");
  }
  featureFor(pathname, body) {
    if (pathname === "/api/ai/generate") return "flashcardGeneration";
    if (pathname === "/api/ai/image") return body.mimeType === "application/pdf" ? "pdfUnderstanding" : body.mimeType === "text/plain" ? "notesSummarization" : "imageToStudyMaterial";
    if (pathname === "/api/ai/summarize") return "notesSummarization";
    if (pathname === "/api/ai/quiz") return "quizGeneration";
    if (body.context && ["checkwork", "solution"].includes(body.context.mode) && /[0-9=+×÷√^∫∑]/.test(String(body.message ?? ""))) return "complexMathReasoning";
    if (body.context && ["learn", "code", "challenge", "check", "problem", "checkwork", "solution"].includes(body.context.mode)) return "generalStudyAssistant";
    const q = String(body.message ?? body.question ?? "").slice(0, 4000).toLowerCase();
    if (/\b(integral|derivative|induction proof|proof by|eigenvalue|differential equation|complex math)\b/.test(q)) return "complexMathReasoning";
    return "generalStudyAssistant";
  }
  async perform(payload, feature, config) {
    const body = payload.body || {};
    const selected = config.models[feature] || config.models.generalStudyAssistant;
    const title = String(body.title || "Study set").trim().slice(0, 120);
    const text = String(body.text || "").trim();
    const cards = Array.isArray(body.cards) ? body.cards.slice(0, 100).map(c => String(c.term || "").slice(0, 300) + " — " + String(c.definition || "").slice(0, 600)).join("\n") : "";
    const media = body.fileBase64 ? { mimeType: String(body.mimeType || "application/octet-stream"), fileBase64: body.fileBase64 } : null;
    let prompt = "";
    let jsonMode = true;
    let opts = {};
    if (feature === "flashcardGeneration") {
      const instruction = String(body.instruction || "").trim().slice(0, 1000);
      if (!text && !instruction) throw Object.assign(new Error("Describe what you want the AI to make, or add study material."), { status: 400 });
      if (text.length > 25000) throw Object.assign(new Error("Please keep source text under 25,000 characters."), { status: 413 });
      const sourceGuidance = text ? "Use only the supplied source for facts; do not invent details." : "Create accurate beginner-friendly educational material from general knowledge and the requested topic.";
      prompt = sourceGuidance + " Return JSON {\"cards\":[{\"term\":\"...\",\"definition\":\"...\",\"example\":\"...\"}]}. Generate 4-40 cards and combine duplicates. Title: " + title + "\nRequest: " + instruction + (text ? "\nSOURCE:\n" + text : "");
    } else if (feature === "imageToStudyMaterial" || feature === "pdfUnderstanding") {
      if (!media) throw Object.assign(new Error("Choose an image or PDF first."), { status: 400 });
      const instruction = String(body.instruction || "").trim().slice(0, 1000);
      prompt = "Read this " + (feature === "pdfUnderstanding" ? "PDF" : "image") + " and create accurate educational flashcards. Return JSON {\"cards\":[{\"term\":\"...\",\"definition\":\"...\",\"example\":\"...\"}]}. Preserve exact meanings and do not guess illegible content. Aim for 4-40 cards. " + (instruction ? "Follow this learner request: " + instruction : "");
    } else if (feature === "notesSummarization") {
      if (!text.trim()) throw Object.assign(new Error("Add notes to summarize first."), { status: 400 });
      if (text.length > 25000) throw Object.assign(new Error("Please keep notes under 25,000 characters."), { status: 413 });
      prompt = "Summarize these notes for a student. Return JSON {\"summary\":\"...\"} with key points and important terms. Do not add unsupported facts.\n" + text;
    } else if (feature === "quizGeneration") {
      if (text.length < 5) throw Object.assign(new Error("Add study material before generating a quiz."), { status: 400 });
      prompt = "Create 5-15 multiple choice questions from this material. Return JSON {\"questions\":[{\"question\":\"...\",\"choices\":[\"...\",\"...\",\"...\",\"...\"],\"answerIndex\":0,\"explanation\":\"...\"}]}. Exactly four choices per question.\n" + text.slice(0, 25000);
    } else {
      jsonMode = false;
      const wantsCode = body.context && ["code", "challenge", "check", "problem", "checkwork", "solution"].includes(body.context.mode);
      const latest = String(body.message ?? body.question ?? "").trim().slice(0, wantsCode ? 9000 : body.message !== undefined ? 4000 : 6000);
      if (!latest) throw Object.assign(new Error("Type a question first."), { status: 400 });
      const allTurns = (Array.isArray(body.history) ? body.history : []).slice(-40)
        .map(m => ({ role: m?.role === "user" ? "Student" : "Tutor", content: String(m?.content || "").trim() }))
        .filter(m => m.content);
      // Keep as much recent conversation as fits (newest first), then a short digest of anything older.
      let budget = 14000;
      const recent = [];
      for (let i = allTurns.length - 1; i >= 0 && recent.length < 30; i--) {
        const t = { role: allTurns[i].role, content: allTurns[i].content.slice(0, allTurns[i].role === "Tutor" ? 2500 : 1500) };
        if (budget - t.content.length < 0 && recent.length >= 4) break;
        budget -= t.content.length; recent.unshift(t);
      }
      const older = allTurns.slice(0, allTurns.length - recent.length).filter(m => m.role === "Student").map(m => "- " + m.content.slice(0, 160).replace(/\s+/g, " "));
      const history = recent;
      const ctx = body.context && typeof body.context === "object" ? body.context : {};
      const topic = String(ctx.topic || "").trim().slice(0, 120);
      const age = Number(ctx.age);
      const hasAge = Number.isInteger(age) && age >= 3 && age <= 120;
      const ageBand = !hasAge ? "" : age <= 7 ? "very simple short words, tiny sentences, playful everyday examples, no jargon" : age <= 11 ? "simple words, short sentences, fun relatable examples (games, school, animals), explain any new term" : age <= 14 ? "clear everyday language, friendly tone, relatable examples, define technical terms briefly" : age <= 17 ? "clear language with some technical terms explained, practical examples" : "standard adult-level language with proper terminology and concise explanations";
      jsonMode = ["challenge", "check", "problem", "checkwork"].includes(ctx.mode);
      opts = { attempts: 2, timeoutMs: 25000, maxTokens: ctx.mode === "code" ? 1100 : ctx.mode === "checkwork" || ctx.mode === "solution" ? 1400 : jsonMode ? 900 : 1100 };
      const rules = [
        "You are Quizme, a friendly, accurate study tutor.",
        "This is one ongoing conversation. Read the whole CONVERSATION SO FAR and use it: remember the student's name, goals, earlier answers and mistakes, resolve words like it, that, again and continue from what was said, and never restart, re-introduce yourself or repeat an explanation they already got.",
        "Answer the student's latest message directly. Keep it clear and focused (about 120 words unless they ask for more; shorter is better).",
        "Format with Markdown: short paragraphs, bullet or numbered lists, **bold** for key terms, and fenced code blocks for code.",
        "If you are unsure, say so instead of guessing. Never mention which AI model or company powers you.",
        topic ? "The learning topic is: " + topic + "." : "",
        hasAge ? "IMPORTANT: the learner is " + age + " years old. Write for that age: " + ageBand + ". Match the depth of the content, the difficulty of any task or question, and your tone to a " + age + "-year-old." : "",
        ctx.mode === "learn" || ctx.mode === "assistant" ? "Adapt to the subject being studied. Languages: give the word or sentence in the target language, then pronunciation in simple letters and the meaning, and correct mistakes gently with the fixed version. History and social studies: give dates, causes and effects and link events together. Science: explain the idea in plain words, then a real-life example, then the formula or steps if there is one. Writing and English: give concrete feedback on the student's text with a better version. Business, art, music, health and anything else: use clear examples from real life. Always finish with one small question or task so the student keeps practising." : "",
        ctx.mode === "learn" || ctx.mode === "assistant" ? "For maths, science and any problem solving: show the full working, one step per line, say what you did in each step, double-check every calculation, and finish with the final answer on its own line. Write maths in plain text with Unicode symbols (x², √, ×, ÷, ≤, π, fractions like 3/4). Never use LaTeX or dollar signs." : "",
        ctx.mode === "problem" ? 'Reply with ONLY one JSON object, no Markdown fences: {"title": string, "problem": string (the full task, self-contained. Pick the kind of task that fits the subject: a calculation or proof for maths, a numerical or explain-why question for physics, chemistry or biology, translate or write-sentences for a language, a short-answer or cause-and-effect question for history or social studies, a short writing task for English, a case question for business, and so on. Write maths in plain text with Unicode symbols, no LaTeX), "hint": string (one gentle nudge that does not give the answer)}. The problem must match the requested difficulty and the learner age, and must have one clear correct answer.' : "",
        ctx.mode === "checkwork" ? 'You are marking a student\'s worked solution. Reply with ONLY one JSON object, no Markdown fences: {"steps": [{"ok": boolean, "note": string (one short friendly sentence about that step; if wrong say exactly what is wrong and how to fix it)}], "answerCorrect": boolean, "correctAnswer": string, "summary": string (one or two encouraging sentences), "nextStep": string (what to try or study next)}. Each numbered line may be a calculation step, a reasoning point, a sentence or a short answer, so judge each line by what fits the subject (correctness, grammar and spelling for languages, evidence and accuracy for humanities, clear logic for science). Give one entry in "steps" for each numbered line of the student\'s work, in order. Solve the problem yourself first and double-check, then judge each step and the final answer strictly. Accept equivalent forms of the answer. If the student wrote no steps, return an empty steps array and say they should show their working.' : "",
        ctx.mode === "solution" ? "Write a complete worked solution as numbered steps, one idea per line, explaining why for each step, in plain text maths with Unicode symbols (no LaTeX). Double-check the arithmetic. Finish with **Answer:** and the result. Keep it focused." : "",
        ctx.mode === "learn" ? "Teach step by step and end with one small practice question or next step." : "",
        ctx.mode === "challenge" ? 'Reply with ONLY one JSON object, no Markdown fences, in this shape: {"title": string, "description": string (1-3 short sentences, what to build), "requirements": string[] (3 to 5 short, concrete, testable requirements the student can verify by running the code), "starter": string (a few lines of starter code in the requested language with comments, or "")}.' : "",
        ctx.mode === "check" ? 'You are checking a student\'s solution against each numbered requirement. Judge strictly by reading the code and the output shown (do not assume anything that is not there). Reply with ONLY one JSON object, no Markdown fences: {"results": [{"met": boolean, "note": string (one short friendly sentence: why it is met, or what is missing)} ... one per requirement in the same order], "summary": string (one encouraging sentence)}.' : "",
        ctx.mode === "code" ? "The student is practising coding and wants a code review. Use these Markdown sections: **What's working**, **Problems** (real bugs or errors, with the line or idea), **How to improve** (clarity, style, edge cases), then **Next step** with a hint or a short fixed snippet for the main issue. Do not rewrite the whole program unless asked. If it is correct, say so and suggest one small challenge. Be encouraging and concrete." : ""
      ].filter(Boolean).join(" ");
      prompt = rules + (cards ? "\n\nSTUDY MATERIAL (stay grounded in this when relevant):\n" + cards : "")
        + (older.length ? "\n\nEARLIER IN THIS CHAT the student asked about:\n" + older.slice(-15).join("\n") : "")
        + (history.length ? "\n\nCONVERSATION SO FAR:\n" + history.map(m => m.role + ": " + m.content).join("\n\n") : "")
        + "\n\nStudent: " + latest + "\n\nTutor:";
    }
    await this.reserveUsage(payload.uid, config);
    let answer;
    try {
      answer = await this.providerCall(selected.provider, selected.model, prompt, jsonMode, media, opts);
    } catch (firstError) {
      const fallback = selected.provider === "gemini"
        ? config.models.geminiFailureFallback
        : config.models[feature].provider === "gemini" ? config.models[feature] : config.models[feature === "imageToStudyMaterial" ? "imageToStudyMaterial" : "generalStudyAssistant"];
      if (!fallback || fallback.provider === selected.provider) throw firstError;
      answer = await this.providerCall(fallback.provider, fallback.model, prompt, jsonMode, media, opts);
    }
    if (["generalStudyAssistant", "difficultExplanations", "complexMathReasoning", "advancedProblemSolving"].includes(feature)) return { answer };
    let parsed;
    try { parsed = JSON.parse(String(answer).trim().replace(/^\x60\x60\x60(?:json)?/i, "").replace(/\x60\x60\x60$/, "").trim()); }
    catch { throw new Error("AI returned data that could not be read. Please retry."); }
    if (feature === "notesSummarization") return { summary: String(parsed.summary || "").slice(0, 12000) };
    if (feature === "quizGeneration") {
      if (!Array.isArray(parsed.questions) || !parsed.questions.length) throw new Error("AI returned no quiz questions.");
      return { questions: parsed.questions.slice(0, 40) };
    }
    const generated = parseCards(answer);
    if (!generated.length) throw new Error("No usable flashcards were found. Try clearer source material.");
    return { title, cards: generated };
  }
  async pruneExpiredCache() {
    const limit = 100;
    const cursor = await this.state.storage.get("system:cacheCursor");
    const page = await this.state.storage.list({ prefix: "cache:", limit, ...(cursor ? { startAfter: cursor } : {}) });
    const expired = [];
    let lastKey = "";
    for (const [key, value] of page) {
      lastKey = key;
      if (!value || value.expiresAt <= Date.now()) expired.push(key);
    }
    if (expired.length) await this.state.storage.delete(expired);
    await this.state.storage.put("system:cacheCursor", page.size === limit ? lastKey : "");
  }
  async run(payload) {
    if (!payload.uid) return response({ error: "Please sign in to continue." }, 401);
    await this.pruneExpiredCache();
    const feature = this.featureFor(payload.pathname, payload.body || {});
    if (!["flashcardGeneration", "imageToStudyMaterial", "pdfUnderstanding", "notesSummarization", "quizGeneration", "generalStudyAssistant", "difficultExplanations", "complexMathReasoning", "advancedProblemSolving"].includes(feature)) return response({ error: "Not found." }, 404);
    const config = configWith(await this.state.storage.get("config"));
    const body = payload.body || {};
    const isChat = ["generalStudyAssistant", "difficultExplanations", "complexMathReasoning", "advancedProblemSolving"].includes(feature);
    if (isChat) return response(await this.enqueue(() => this.perform(payload, feature, config), config));
    const key = "cache:" + await hash(JSON.stringify({ uid: payload.uid, feature, body }));
    if (config.cacheTtlSeconds > 0) {
      const cached = await this.state.storage.get(key);
      if (cached && cached.expiresAt > Date.now()) return response({ ...cached.result, cached: true });
      if (cached) await this.state.storage.delete(key);
    }
    if (this.inflight.has(key)) return response(await this.inflight.get(key));
    const pending = this.enqueue(async () => {
      const current = configWith(await this.state.storage.get("config"));
      const result = await this.perform(payload, feature, current);
      if (current.cacheTtlSeconds) await this.state.storage.put(key, { expiresAt: Date.now() + current.cacheTtlSeconds * 1000, result });
      return result;
    }, config);
    this.inflight.set(key, pending);
    try { return response(await pending); }
    finally { this.inflight.delete(key); }
  }
}
