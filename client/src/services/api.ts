import { auth } from "../lib/firebase";

// Relative by default so phones and Cloudflare Tunnel use the same origin as the app.
const configuredApi = String(import.meta.env.VITE_API_URL || "").trim();
const remoteBrowserWithLocalApi = location.hostname !== "localhost" && location.hostname !== "127.0.0.1" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(configuredApi);
const API = (configuredApi && !remoteBrowserWithLocalApi ? configuredApi : "/api").replace(/\/$/, "");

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

export async function generateFromImage(file: File, title: string) {
  const form = new FormData();
  form.append("file", file);
  form.append("title", title);

  const headers = await authorizationHeaders();
  const r = await fetch(`${API}/ai/image`, { method: "POST", headers, body: form });
  const d = await r.json().catch(() => ({ error: "Unexpected server response" }));
  if (!r.ok) throw new Error(d.error || "Image processing failed");
  return d as { title: string; cards: { term: string; definition: string; example?: string }[] };
}
