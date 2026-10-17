import { initializeApp, getApps, getApp } from "firebase/app";
import { getAdditionalUserInfo } from "firebase/auth";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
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
  serverTimestamp,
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

export async function loginWithGoogle() {
  await persistenceReady;
  const result = await signInWithPopup(auth, provider);
  return { user: result.user, isNewUser: Boolean(getAdditionalUserInfo(result)?.isNewUser) };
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
