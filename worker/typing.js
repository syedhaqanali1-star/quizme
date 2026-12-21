// Type Rush: the question is shown without choices and the player types the answer.
// Small typos are forgiven, three wrong tries reveal the answer. Hints cost points. Most points wins.

const GAME_MS = 4 * 60 * 1000;
const TICK_MS = 1000;

const norm = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/^(to|the|a|an)\s+/, "").replace(/[^\p{L}\p{N}]/gu, "");
function distance(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0]; prev[0] = i;
    for (let j = 1; j <= b.length; j++) { const tmp = prev[j]; prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1)); last = tmp; }
  }
  return prev[b.length];
}
export function isTypedMatch(input, target) {
  const typed = norm(input);
  if (!typed) return false;
  return String(target || "").split(/[\/;,]/).some((part) => {
    const want = norm(part);
    return want && (typed === want || (want.length >= 5 && distance(typed, want) <= 1));
  });
}

export const typingMethods = {
  trDecorate(room, view) {
    const extra = (player) => { const p = room.players.get(player.id); return p ? { dmg: p.score || 0 } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    if (room.status === "finished" && room.tr) {
      const ranked = [...room.players.values()].sort((a, b) => (b.score || 0) - (a.score || 0));
      const top = ranked[0], fast = [...ranked].sort((a, b) => (b.bestStreak || 0) - (a.bestStreak || 0))[0];
      view.summary = top && top.score > 0
        ? { win: true, headline: `${top.nickname} wins!`, sub: `${top.score} points.${fast?.bestStreak > 2 ? ` Best streak: ${fast.nickname} (${fast.bestStreak}).` : ""}` }
        : { win: null, headline: "Time's up!", sub: "Nobody scored. Type the answers next time." };
    }
  },

  trStart(room) {
    room.status = "playing"; room.phase = null;
    room.endsAt = Date.now() + GAME_MS;
    room.tr = { startedAt: Date.now() };
    room.gkLog = [];
    this.gkInitPlayers(room, { trTries: 0, trHints: 0 });
    this.gkFeed(room, "Type the answer! Small typos are fine.");
    this.broadcast(room, "scores");
    this.gkSendQuestions(room);
    this.trPush(room);
    if (room.trInterval) clearInterval(room.trInterval);
    const pin = room.pin;
    room.trInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.tr) { clearInterval(room.trInterval); return; }
      if (Date.now() >= active.endsAt) { this.gkFeed(active, "Time!"); this.gkBroadcast(active, this.trState(active)); this.finishRoom(active); return; }
      this.gkBroadcast(active, this.trState(active));
    }, TICK_MS);
  },

  trState(room) {
    return { g: "tr", now: Date.now(), endsAt: room.endsAt, board: this.gkBoard(room, "score", 8), feed: (room.gkLog || []).slice(-8) };
  },
  trPush(room) { this.gkPush(room, (active) => this.trState(active)); },

  trMessage(room, player, message, ws) {
    if (message.type !== "typeAnswer" && message.type !== "typeHint") return false;
    const question = player.activeQuestion;
    if (room.status !== "playing" || !question || player.answer !== null) return true;
    const target = String(question.choices[question.correctIndex] || "");
    if (message.type === "typeHint") {
      const letters = Math.min(target.length - 1, (player.trHints || 0) + 1);
      if (letters > (player.trHints || 0)) { player.trHints = letters; player.score = Math.max(0, player.score - 3); this.broadcast(room, "scores"); }
      this.send(ws, "gmAnswer", { hint: target.slice(0, player.trHints || 0), length: target.length });
      return true;
    }
    const text = String(message.text || "").slice(0, 120);
    if (!text.trim()) return true;
    const correct = isTypedMatch(text, target);
    player.trTries = (player.trTries || 0) + 1;
    if (!correct && player.trTries < 3) { this.send(ws, "gmAnswer", { correct: false, retry: true, tries: player.trTries }); return true; }
    const elapsed = Math.max(0, Date.now() - (player.questionStarted || Date.now()));
    player.answer = correct ? question.correctIndex : (question.correctIndex + 1) % 4;
    player.totalTime = (player.totalTime || 0) + elapsed;
    player.answers ||= [];
    player.answers.push({ prompt: question.prompt, selectedText: text, correctText: target, correct });
    const stat = room.questionStats?.[question.questionId];
    if (stat) { stat.attempts++; stat.totalTime += elapsed; if (correct) stat.correct++; }
    let points = 0;
    if (correct) {
      player.correct++; player.streak = (player.streak || 0) + 1; player.bestStreak = Math.max(player.bestStreak || 0, player.streak);
      points = 10 + (elapsed < 5000 ? 10 : elapsed < 9000 ? 5 : 0) + Math.min(player.streak, 5) * 2;
      player.score += points;
    } else { player.incorrect++; player.streak = 0; }
    player.trTries = 0; player.trHints = 0;
    this.send(ws, "gmAnswer", { correct, correctText: target, points, streak: player.streak, final: !correct });
    this.broadcast(room, "scores");
    this.trPush(room);
    this.gkNext(room, player, correct ? 900 : 2600);
    return true;
  },

  trResume(room, player, ws) { this.gkResume(room, player, ws); },
  trCleanup(room) { if (room.trInterval) { clearInterval(room.trInterval); room.trInterval = null; } },
};
