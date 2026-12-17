import { auth } from "../lib/firebase";

// Cloudflare serves the frontend and API from the same origin.
const API = "/api";

export type AiFeature =
  | "flashcardGeneration" | "quizGeneration" | "notesSummarization" | "pdfUnderstanding"
  | "imageToStudyMaterial" | "generalStudyAssistant" | "difficultExplanations"
  | "complexMathReasoning" | "advancedProblemSolving" | "geminiFailureFallback";
export type AiAdminConfig = {
  models: Record<AiFeature, { provider: "gemini" | "nvidia"; model: string }>;
  providers: Record<"gemini" | "nvidia", { enabled: boolean; baseUrl: string }>;
  dailyUserLimit: number;
  providerDailyLimits: Record<"gemini" | "nvidia", number>;
  maxConcurrent: number;
  maxQueue: number;
  cacheTtlSeconds: number;
};
export type AiAdminSnapshot = {
  config: AiAdminConfig;
  providers: { geminiConfigured: boolean; nvidiaConfigured: boolean };
  usage: Record<"gemini" | "nvidia", { calls: number; requests: number; rateLimits: number }>;
};

// Keep legacy tokens available for compatibility, but prefer Firebase ID tokens
// whenever a Google-authenticated Firebase user is present.
export function getToken() {
  return localStorage.getItem("quizme_token") || "";
}
export function setToken(token: string) {
  localStorage.setItem("quizme_token", token);
}
export function clearToken() {
  localStorage.removeItem("quizme_token");
}

async function authorizationHeaders(): Promise<Record<string, string>> {
  const firebaseUser = auth.currentUser;
  if (firebaseUser) {
    // Firebase refreshes this token when needed; never send the UID alone.
    const idToken = await firebaseUser.getIdToken();
    return { Authorization: `Bearer ${idToken}` };
  }

  const legacyToken = getToken();
  return legacyToken ? { Authorization: `Bearer ${legacyToken}` } : {};
}

export async function api<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
    ...(await authorizationHeaders()),
  };

  const res = await fetch(`${API}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({ error: "Unexpected server response" }));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export async function generateStudySet(
  text: string,
  title: string,
  instruction = "Make useful flashcards from this material.",
) {
  return api<{ title: string; cards: { term: string; definition: string; example?: string }[] }>(
    "/ai/generate",
    { method: "POST", body: JSON.stringify({ text, title, instruction }) },
  );
}

export async function generateQuiz(text: string, title: string) {
  return api<{ questions: { question: string; choices: string[]; answerIndex: number; explanation?: string }[] }>(
    "/ai/quiz",
    { method: "POST", body: JSON.stringify({ text, title }) },
  );
}

export async function summarizeNotes(text: string) {
  return api<{ summary: string }>("/ai/summarize", {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export type TutorTurn = { role: "user" | "assistant"; content: string };
export async function askTutor(payload: { message: string; history: TutorTurn[]; context?: { topic?: string; age?: number; mode?: "learn" | "assistant" | "code" | "challenge" | "check" | "problem" | "checkwork" | "solution" }; cards?: { term: string; definition: string }[] }) {
  if (import.meta.env.DEV && (window as any).__qa) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    if (payload.context?.mode === "challenge") return { answer: JSON.stringify({ title: "Greeting maker", description: "Write a function that greets a person.", requirements: ["Define a function called greet", "It takes a name and returns a string", "greet() with no name returns Hello, friend!", "Log the result with console.log"], starter: "function greet(name) {\n  // your code\n}\n" }) };
    if (payload.context?.mode === "check") { const code = payload.message.split("code:")[1] || ""; const ok = /friend/.test(code); return { answer: JSON.stringify({ results: [{ met: true, note: "Found function greet." }, { met: true, note: "Returns a string." }, { met: ok, note: ok ? "Default handled." : "No default for a missing name yet." }, { met: /console\.log/.test(payload.message), note: "" }], summary: ok ? "Great work!" : "Almost there. Handle the missing name." }) }; }
    if (payload.context?.mode === "problem") return { answer: JSON.stringify({ title: "Rectangle sides", problem: "A rectangle has a perimeter of 30 cm. Its length is 3 cm more than its width. Find the width and the length.", hint: "Write the perimeter as 2 × (length + width) and replace the length with width + 3." }) };
    if (payload.context?.mode === "checkwork") { const ok = /6\.?\s*$|width\s*=\s*6|= 6/m.test(payload.message); return { answer: JSON.stringify({ steps: payload.message.split("Student's working:")[1]?.split("\n").filter((l) => /^\d+\./.test(l.trim())).map((l, i) => ({ ok: i !== 2 || ok, note: i !== 2 || ok ? "Good step." : "Check this line again: divide both sides by 4." })) || [], answerCorrect: ok, correctAnswer: "width = 6 cm, length = 9 cm", summary: ok ? "Nice work, every step holds up." : "Close! One step needs fixing.", nextStep: "Try a harder problem." }) }; }
    if (payload.context?.mode === "solution") return { answer: "1. Let the width be w, so the length is w + 3.\n2. Perimeter: 2(w + w + 3) = 30\n3. Simplify: 4w + 6 = 30\n4. Subtract 6: 4w = 24\n5. Divide by 4: w = 6\n\n**Answer:** width = 6 cm, length = 9 cm." };
    if (payload.context?.mode === "code") return { answer: "**What's working**\n- Clear function name\n\n**Problems**\n- No problems found, nice!\n\n**How to improve**\n- Add a default value for `name`\n\n**Next step**\nTry `greet()` with no argument." };
    return { answer: `Great question! Here's a quick take on **${payload.message.slice(0, 40)}**.\n\n1. Start with the big idea.\n2. Try a small example.\n3. Check yourself with a question.\n\n- Use \`print("hi")\` to test things\n- Keep each step small\n\n\`\`\`python\nfor i in range(3):\n    print(i)\n\`\`\`\n\nWant a practice question next?` };
  }
  return api<{ answer: string }>("/ai/assistant", { method: "POST", body: JSON.stringify({ message: payload.message, history: payload.history.slice(-30), context: payload.context || {}, cards: payload.cards || [] }) });
}

export async function loadAiAdminConfig() {
  return api<AiAdminSnapshot>("/admin/ai-config");
}

export async function saveAiAdminConfig(config: AiAdminConfig) {
  return api<{ config: AiAdminConfig; saved: boolean }>("/admin/ai-config", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function generateFromImage(file: File, title: string, instruction = "") {
  const maxSourceSize = 500 * 1024 * 1024;
  if (file.size > maxSourceSize) throw new Error("Images must be 500 MB or smaller.");
  if (file.type === "application/pdf") {
    if (file.size > 8 * 1024 * 1024) throw new Error("PDFs must be 8 MB or smaller.");
    const form = new FormData();
    form.append("file", file);
    form.append("title", title);
    form.append("instruction", instruction);
    const headers = await authorizationHeaders();
    const response = await fetch(`${API}/ai/image`, { method: "POST", headers, body: form });
    const data = await response.json().catch(() => ({ error: "Unexpected server response" }));
    if (!response.ok) throw new Error(data.error || "PDF processing failed");
    return data as { title: string; cards: { term: string; definition: string; example?: string }[] };
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Upload a JPG, PNG, or WEBP image.");
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error("This browser cannot resize large images. Try a current version of Chrome, Edge, or Safari.");
  }

  // Large source images are downscaled on-device so the API and vision model
  // receive a small, predictable payload instead of hundreds of megabytes.
  const bitmap = await createImageBitmap(file, {
    resizeWidth: 2048,
    resizeHeight: 2048,
    resizeQuality: "high",
  });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("This browser could not prepare the image. Try a smaller JPG or PNG.");
  }
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const compressed = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  canvas.width = 0;
  canvas.height = 0;
  if (!compressed) throw new Error("This browser could not compress the image. Try a JPG or PNG.");
  if (compressed.size > 7 * 1024 * 1024) throw new Error("This image is still too large after compression. Try cropping it or using a smaller image.");
  const upload = new File([compressed], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });

  const form = new FormData();
  form.append("file", upload);
  form.append("title", title);
  form.append("instruction", instruction);

  const headers = await authorizationHeaders();
  const r = await fetch(`${API}/ai/image`, { method: "POST", headers, body: form });
  const d = await r.json().catch(() => ({ error: "Unexpected server response" }));
  if (!r.ok) throw new Error(d.error || "Image processing failed");
  return d as { title: string; cards: { term: string; definition: string; example?: string }[] };
}

export type PublishedStudySet = { id:string; title:string; description:string; cards:{id:string;term:string;definition:string;example?:string}[]; updatedAt:number; color?:string; ownerName:string; publishedAt:number };
export async function loadDiscoverSets(search = "") { const query = search ? "?search=" + encodeURIComponent(search) : ""; return api<{sets:PublishedStudySet[]}>("/discover" + query); }
export async function publishStudySet(set:{id:string;title:string;description:string;cards:any[];updatedAt:number;color?:string}) { return api<{published:boolean}>("/published-sets",{method:"POST",body:JSON.stringify(set)}); }
export async function unpublishStudySet(id:string) { return api<{published:boolean}>("/published-sets/" + encodeURIComponent(id),{method:"DELETE"}); }
