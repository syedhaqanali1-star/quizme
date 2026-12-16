import { useSyncExternalStore } from "react";

/** Live state for the newer game modes. The server sends it several times a second, so it lives outside React state. */
export type GmState = { recvAt: number; seq: number; [key: string]: any };
let state: GmState | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function setGmState(message: any) { state = { ...message, recvAt: Date.now(), seq: ++seq }; listeners.forEach((l) => l()); }
export function resetGm() { state = null; listeners.forEach((l) => l()); }
export const useGmState = () => useSyncExternalStore(subscribe, () => state);
/** Milliseconds until a server timestamp, corrected for the time the message has been in flight. */
export const msUntil = (st: GmState | null, serverTime?: number) => (st && serverTime ? Math.max(0, serverTime - st.now - (Date.now() - st.recvAt)) : 0);
