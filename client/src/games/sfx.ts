let ctx: AudioContext | null = null;
let muted = false;
try { muted = localStorage.getItem("quizme_sfx") === "off"; } catch { /* storage unavailable */ }

export const sfxMuted = () => muted;
export function setSfxMuted(value: boolean) { muted = value; try { localStorage.setItem("quizme_sfx", value ? "off" : "on"); } catch { /* ignore */ } }

function audio() {
  if (muted) return null;
  try {
    ctx = ctx || new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch { return null; }
}
function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", vol = 0.12) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = freq;
  const t = a.currentTime + start;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
}
export const sfx = {
  ding: () => { tone(660, 0, 0.14); tone(880, 0.1, 0.22); tone(1320, 0.22, 0.3); },
  buzz: () => { tone(160, 0, 0.28, "sawtooth", 0.1); tone(120, 0.12, 0.3, "sawtooth", 0.1); },
  alarm: () => { for (let i = 0; i < 4; i++) { tone(760, i * 0.55, 0.26, "square", 0.08); tone(540, i * 0.55 + 0.27, 0.26, "square", 0.08); } },
  meeting: () => { for (let i = 0; i < 3; i++) { tone(980, i * 0.3, 0.2, "triangle", 0.14); tone(740, i * 0.3 + 0.1, 0.15, "triangle", 0.1); } },
  start: () => { tone(440, 0, 0.12); tone(660, 0.12, 0.2); },
  click: () => tone(520, 0, 0.06, "triangle", 0.08),
};
