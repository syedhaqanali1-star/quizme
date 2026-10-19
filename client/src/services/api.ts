import { auth } from "../lib/firebase";

// Cloudflare serves the frontend and API from the same origin.
const API = "/api";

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
  const maxSourceSize = 500 * 1024 * 1024;
  if (file.size > maxSourceSize) throw new Error("Images must be 500 MB or smaller.");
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

  const headers = await authorizationHeaders();
  const r = await fetch(`${API}/ai/image`, { method: "POST", headers, body: form });
  const d = await r.json().catch(() => ({ error: "Unexpected server response" }));
  if (!r.ok) throw new Error(d.error || "Image processing failed");
  return d as { title: string; cards: { term: string; definition: string; example?: string }[] };
}
