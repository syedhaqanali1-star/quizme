import { initializeApp, getApps, getApp } from "firebase/app";
import { getAdditionalUserInfo } from "firebase/auth";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  deleteUser,
  signInWithCustomToken,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  type User as FirebaseUser,
} from "firebase/auth";
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  getDoc,
  runTransaction,
  writeBatch,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyAo876Out3wKcecGBqhnTKcgNpRu6t3RT8",
  authDomain: "quiz-me-efde3.firebaseapp.com",
  projectId: "quiz-me-efde3",
  storageBucket: "quiz-me-efde3.firebasestorage.app",
  messagingSenderId: "996633401394",
  appId: "1:996633401394:web:8ddc8ab119d3800d98c42b",
  measurementId: "G-LCZSLPXQG9"
};

const app = getApps().length
  ? getApp()
  : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

const provider = new GoogleAuthProvider();

// Explicitly keep the Google session across browser reloads.
const persistenceReady = setPersistence(auth, browserLocalPersistence);

export async function loginWithGoogle(allowCreate = false) {
  await persistenceReady;
  const result = await signInWithPopup(auth, provider);
  const isNewUser = Boolean(getAdditionalUserInfo(result)?.isNewUser);
  if (isNewUser && !allowCreate) { try { await deleteUser(result.user); } finally { await signOut(auth); } }
  return { user: result.user, isNewUser };
}

export async function requestEmailPasswordReset(email: string) {
  await persistenceReady;
  const returnUrl = window.location.origin + "/login?reset=complete";
  await sendPasswordResetEmail(auth, email.trim(), { url: returnUrl, handleCodeInApp: false });
}

export async function loginWithEmail(email: string, password: string) {
  await persistenceReady;
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return result.user;
}

export async function loginWithCustomToken(customToken: string) {
  if (!customToken) throw new Error('The verification service did not return a sign-in token.');
  await persistenceReady;
  const result = await signInWithCustomToken(auth, customToken);
  return result.user;
}

export async function logoutGoogle() {
  await signOut(auth);
}

export function listenForUser(
  callback: (user: FirebaseUser | null) => void,
) {
  return onAuthStateChanged(auth, callback);
}

function studySetsFor(uid: string) {
  if (!uid) {
    throw new Error("Sign in before accessing your study sets.");
  }

  return collection(db, "users", uid, "studySets");
}

export async function loadCloudSets(uid: string) {
  const snapshot = await getDocs(studySetsFor(uid));

  return snapshot.docs.map((item) => ({
    ...item.data(),
    id: item.id,
  }));
}

export async function saveCloudSet(
  uid: string,
  setId: string,
  data: Record<string, unknown>,
) {
  await setDoc(
    doc(db, "users", uid, "studySets", setId),
    {
      ...data,
      updatedAt: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function deleteCloudSet(uid: string, setId: string) {
  await deleteDoc(doc(db, "users", uid, "studySets", setId));
}

export type StudyStreak = {
  current: number;
  best: number;
  lastStudyDate: string | null;
};

function studyStreakDoc(uid: string) {
  if (!uid) throw new Error("Sign in before saving your study streak.");
  return doc(db, "users", uid, "progress", "studyStreak");
}

export async function loadStudyStreak(uid: string): Promise<StudyStreak> {
  const snapshot = await getDoc(studyStreakDoc(uid));
  if (!snapshot.exists()) return { current: 0, best: 0, lastStudyDate: null };
  const data = snapshot.data();
  return {
    current: Number.isSafeInteger(data.current) && data.current > 0 ? data.current : 0,
    best: Number.isSafeInteger(data.best) && data.best > 0 ? data.best : 0,
    lastStudyDate: typeof data.lastStudyDate === "string" ? data.lastStudyDate : null,
  };
}

function calendarDayNumber(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

export async function recordStudyActivity(uid: string, dateKey: string): Promise<StudyStreak> {
  const reference = studyStreakDoc(uid);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    const data = snapshot.exists() ? snapshot.data() : {};
    const current = Number.isSafeInteger(data.current) && data.current > 0 ? data.current : 0;
    const best = Number.isSafeInteger(data.best) && data.best > 0 ? data.best : 0;
    const lastStudyDate = typeof data.lastStudyDate === "string" ? data.lastStudyDate : null;

    if (lastStudyDate === dateKey) return { current, best, lastStudyDate };

    const continuesStreak = lastStudyDate && calendarDayNumber(dateKey) - calendarDayNumber(lastStudyDate) === 1;
    const next = {
      current: continuesStreak ? current + 1 : 1,
      best: Math.max(best, continuesStreak ? current + 1 : 1),
      lastStudyDate: dateKey,
    };
    transaction.set(reference, { ...next, updatedAt: Date.now(), serverUpdatedAt: serverTimestamp() });
    return next;
  });
}


export type LearningSpace = {
  id: string;
  title: string;
  age?: number;
  readAloud?: boolean;
  createdAt: number;
  updatedAt: number;
};

export type LearningMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
};

function learningSpacesFor(uid: string) {
  if (!uid) throw new Error("Sign in before accessing your learning spaces.");
  return collection(db, "users", uid, "learningSpaces");
}

function learningMessagesFor(uid: string, spaceId: string) {
  if (!uid || !spaceId) throw new Error("Choose a learning space first.");
  return collection(db, "users", uid, "learningSpaces", spaceId, "messages");
}


// Dev-only (?qa) in-memory stand-in so the Learn screen can be tested offline. Never active in production builds.
const qaMode = () => import.meta.env.DEV && Boolean((window as any).__qa);
const qaSpaces: LearningSpace[] = [];
const qaMessages: Record<string, LearningMessage[]> = {};

export async function loadLearningSpaces(uid: string): Promise<LearningSpace[]> {
  if (qaMode()) return [...qaSpaces];
  const snapshot = await getDocs(learningSpacesFor(uid));
  return snapshot.docs.map((item) => ({ ...(item.data() as DocumentData), id: item.id } as LearningSpace))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function createLearningSpace(uid: string, title: string, age: number, readAloud: boolean): Promise<LearningSpace> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const space: LearningSpace = { id, title: title.trim().slice(0, 80), age, readAloud, createdAt: now, updatedAt: now };
  if (qaMode()) { qaSpaces.unshift(space); return space; }
  await setDoc(doc(db, "users", uid, "learningSpaces", id), { ...space, serverUpdatedAt: serverTimestamp() });
  return space;
}

export async function saveLearningSpace(uid: string, space: LearningSpace): Promise<void> {
  if (qaMode()) return;
  await setDoc(doc(db, "users", uid, "learningSpaces", space.id), {
    ...space, updatedAt: Date.now(), serverUpdatedAt: serverTimestamp()
  }, { merge: true });
}

export async function loadLearningMessages(uid: string, spaceId: string): Promise<LearningMessage[]> {
  if (qaMode()) return [...(qaMessages[spaceId] || [])];
  const snapshot = await getDocs(learningMessagesFor(uid, spaceId));
  return snapshot.docs.map((item) => ({ ...(item.data() as DocumentData), id: item.id } as LearningMessage))
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveLearningMessage(uid: string, spaceId: string, message: LearningMessage): Promise<void> {
  if (qaMode()) { (qaMessages[spaceId] ||= []).push(message); return; }
  await setDoc(doc(db, "users", uid, "learningSpaces", spaceId, "messages", message.id), {
    ...message, serverUpdatedAt: serverTimestamp()
  });
  await setDoc(doc(db, "users", uid, "learningSpaces", spaceId), {
    updatedAt: Date.now(), serverUpdatedAt: serverTimestamp()
  }, { merge: true });
}

export async function deleteLearningSpace(uid: string, spaceId: string): Promise<void> {
  if (qaMode()) { const i = qaSpaces.findIndex((x) => x.id === spaceId); if (i >= 0) qaSpaces.splice(i, 1); return; }
  const messages = await getDocs(learningMessagesFor(uid, spaceId));
  for (let offset = 0; offset < messages.docs.length; offset += 450) {
    const batch = writeBatch(db);
    messages.docs.slice(offset, offset + 450).forEach((message) => batch.delete(message.ref));
    await batch.commit();
  }
  await deleteDoc(doc(db, "users", uid, "learningSpaces", spaceId));
}

/** Deletes everything stored for this user in Firestore, then the sign-in account itself. */
export async function deleteMyAccount(uid: string): Promise<void> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid) throw new Error("Please sign in again first.");
  const wipe = async (ref: any) => { const snap = await getDocs(ref); for (const item of snap.docs) await deleteDoc(item.ref); };
  const spaces = await getDocs(collection(db, "users", uid, "learningSpaces"));
  for (const space of spaces.docs) await wipe(collection(db, "users", uid, "learningSpaces", space.id, "messages"));
  await wipe(collection(db, "users", uid, "learningSpaces"));
  await wipe(collection(db, "users", uid, "studySets"));
  await wipe(collection(db, "users", uid, "progress"));
  await deleteUser(current);
}
