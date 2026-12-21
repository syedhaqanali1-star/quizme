// Shared helpers for the question-streaming game modes (Boss Battle, Tug of War, Escape Room).
// Players get a continuous stream of questions; each mode decides what a correct answer does.

export const kitMethods = {
  gkInitPlayers(room, extra = {}) {
    for (const player of room.players.values()) {
      Object.assign(player, { score: 0, streak: 0, bestStreak: 0, bag: null, correct: 0, incorrect: 0, answers: [], totalTime: 0, questionCount: 0, activeQuestion: null, answer: null, chests: null }, extra);
    }
  },

  gkSendQuestions(room) {
    for (const player of room.players.values()) if (player.ws) this.sendQuestion(room, player);
  },

  gkNext(room, player, delay) {
    const pin = room.pin, id = player.id;
    setTimeout(() => {
      const active = this.rooms.get(pin), current = active?.players.get(id);
      if (active?.status === "playing" && current?.connected && !current.gkLocked && !(current.activeQuestion && current.answer === null)) this.sendQuestion(active, current);
    }, delay);
  },

  /** Records an answer. onResult(correct) applies the mode's effect and returns extra data for the player's feedback. */
  gkAnswer(room, player, choice, ws, onResult) {
    const question = player?.activeQuestion;
    if (!player || room.status !== "playing" || player.answer !== null || !question) return;
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
    const elapsed = Math.max(0, Date.now() - (player.questionStarted || Date.now()));
    player.answer = choice; player.totalTime = (player.totalTime || 0) + elapsed;
    const correct = choice === question.correctIndex;
    player.answers ||= [];
    player.answers.push({ prompt: question.prompt, selectedText: question.choices[choice], correctText: question.choices[question.correctIndex], correct });
    const stat = room.questionStats?.[question.questionId];
    if (stat) { stat.attempts++; stat.totalTime += elapsed; if (correct) stat.correct++; }
    if (correct) { player.correct++; player.streak = (player.streak || 0) + 1; player.bestStreak = Math.max(player.bestStreak || 0, player.streak); }
    else { player.incorrect++; player.streak = 0; }
    const extra = onResult(correct) || {};
    const { delay, ...payload } = extra;
    this.send(ws, "gmAnswer", { correct, correctIndex: question.correctIndex, streak: player.streak, ...payload });
    this.gkNext(room, player, delay ?? (correct ? 1100 : 2400));
  },

  /** Sends a state message to the host and every connected player, and remembers it for late joiners. */
  gkBroadcast(room, payload) {
    const text = JSON.stringify({ type: "gmState", ...payload });
    room.gkLast = text;
    try { if (room.hostWs?.readyState === 1) room.hostWs.send(text); } catch {}
    for (const player of room.players.values()) { try { if (player.ws?.readyState === 1) player.ws.send(text); } catch {} }
  },

  /** Coalesces rapid changes into at most one broadcast every ~200ms. */
  gkPush(room, build) {
    if (room.gkPushTimer) return;
    const pin = room.pin;
    room.gkPushTimer = setTimeout(() => {
      room.gkPushTimer = null;
      const active = this.rooms.get(pin);
      if (active && (active.status === "playing" || active.status === "finished")) this.gkBroadcast(active, build(active));
    }, 180);
  },

  gkResume(room, player, ws) {
    if (room.gkLast) { try { ws.send(room.gkLast); } catch {} }
    if (room.status !== "playing") return;
    player.gkLocked = false;
    if (player.activeQuestion && player.answer === null) {
      this.send(ws, "question", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: (player.questionCount || 1) - 1, total: room.questions.length, streak: player.streak || 0, room: this.roomView(room) });
    } else this.gkNext(room, player, 400);
  },

  gkBoard(room, key = "dmg", limit = 8) {
    return [...room.players.values()].sort((a, b) => (b[key] || 0) - (a[key] || 0)).slice(0, limit)
      .map((player) => ({ id: player.id, nickname: player.nickname, photoURL: player.photoURL || null, dmg: Math.round(player[key] || 0), streak: player.streak || 0 }));
  },

  gkFeed(room, text) {
    room.gkLog ||= [];
    room.gkLog.push({ id: `${Date.now()}-${room.gkLog.length}`, text });
    room.gkLog = room.gkLog.slice(-30);
  },
};
