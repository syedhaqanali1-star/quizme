// Memory Match Rush: one shared board of face-down cards (terms and definitions).
// Anyone can flip any face-down card. Match a term with its definition to claim the pair.
// Clear 3 boards before the 5-minute clock runs out.

const GAME_MS = 5 * 60 * 1000;
const BOARDS_TO_WIN = 3;
const FIRST_FLIP_MS = 6000;
const MISS_MS = 1200;
const NEXT_BOARD_MS = 1800;
const TICK_MS = 250;

const clip = (text, max) => { const clean = String(text ?? "").trim(); return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean; };
const termOf = (question) => {
  const quoted = /[“"]([^”"]+)[”"]/.exec(question.prompt || "");
  return clip(quoted ? quoted[1] : question.prompt, 44);
};

export const memoryMethods = {
  mrDecorate(room, view) {
    const mr = room.mr;
    const extra = (player) => { const p = room.players.get(player.id); return p ? { dmg: p.score || 0, matches: p.matches || 0 } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    if (room.status === "finished" && mr) {
      const secs = Math.round((mr.finishedAt - mr.startedAt) / 1000);
      const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
      const top = [...room.players.values()].sort((a, b) => (b.matches || 0) - (a.matches || 0))[0];
      view.summary = mr.cleared >= BOARDS_TO_WIN
        ? { win: true, headline: "All boards cleared!", sub: `Your team matched every card in ${time}.${top?.matches ? ` Top matcher: ${top.nickname} (${top.matches} pairs).` : ""}` }
        : { win: false, headline: "Time's up!", sub: `You cleared ${mr.cleared} of ${BOARDS_TO_WIN} boards.${top?.matches ? ` Top matcher: ${top.nickname} (${top.matches} pairs).` : ""}` };
    }
  },

  mrColor(room, player) { if (player.mrColor == null) player.mrColor = (room.mrColorSeq = (room.mrColorSeq || 0) + 1) % 8; },

  mrBuildBoard(room) {
    const mr = room.mr;
    const total = room.questions.length;
    const wanted = Math.max(1, Math.min(room.players.size > 4 ? 8 : 6, total));
    const picks = [];
    while (picks.length < wanted) {
      if (!mr.order.length) mr.order = Array.from({ length: total }, (_, i) => i).sort(() => Math.random() - 0.5);
      const next = mr.order.pop();
      if (!picks.includes(next)) picks.push(next);
      if (picks.length >= total) break;
    }
    const cards = [];
    picks.forEach((qIndex, pair) => {
      const q = room.questions[qIndex];
      cards.push({ pair, k: "t", text: termOf(q) });
      cards.push({ pair, k: "d", text: clip(q.choices[q.correctIndex], 44) });
    });
    cards.sort(() => Math.random() - 0.5);
    mr.cards = cards.map((card, id) => ({ id, ...card, st: "down", by: null, c: 0, exp: 0 }));
    mr.nextAt = 0;
    for (const player of room.players.values()) { player.mrFirst = null; player.mrLock = 0; }
  },

  mrStart(room) {
    room.status = "playing"; room.phase = null;
    const now = Date.now();
    room.endsAt = now + GAME_MS;
    room.mr = { cleared: 0, order: [], cards: [], nextAt: 0, startedAt: now, finishedAt: 0, hitSeq: 0, hits: [], dirty: true, lastSent: 0 };
    room.gkLog = []; room.mrColorSeq = 0;
    this.gkInitPlayers(room, { matches: 0, mrFirst: null, mrLock: 0, mrColor: null });
    for (const player of room.players.values()) this.mrColor(room, player);
    this.mrBuildBoard(room);
    this.gkFeed(room, "Flip cards and match every term with its definition!");
    this.broadcast(room, "scores");
    this.mrSend(room);
    if (room.mrInterval) clearInterval(room.mrInterval);
    const pin = room.pin;
    room.mrInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.mr) { clearInterval(room.mrInterval); return; }
      try { this.mrTick(active); } catch (error) { console.error("mrTick", error); }
    }, TICK_MS);
  },

  mrState(room) {
    const mr = room.mr;
    return {
      g: "memory", endsAt: room.endsAt, now: Date.now(), cleared: mr.cleared, goal: BOARDS_TO_WIN, pairs: mr.cards.length / 2,
      done: mr.cards.filter((card) => card.st === "done").length / 2,
      cards: mr.cards.map((card) => (card.st === "down" ? { id: card.id, st: "down" } : { id: card.id, st: card.st, t: card.text, k: card.k, b: card.by, c: card.c })),
      hits: mr.hits.slice(-6), feed: (room.gkLog || []).slice(-8),
      board: [...room.players.values()].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 8)
        .map((p) => ({ id: p.id, nickname: p.nickname, photoURL: p.photoURL || null, dmg: p.score || 0, matches: p.matches || 0, streak: p.streak || 0, c: p.mrColor ?? 0 })),
      lock: Object.fromEntries([...room.players.values()].filter((p) => p.mrLock > Date.now()).map((p) => [p.id, p.mrLock])),
    };
  },

  mrSend(room) { room.mr.dirty = false; room.mr.lastSent = Date.now(); this.gkBroadcast(room, this.mrState(room)); },
  mrMark(room) { room.mr.dirty = true; this.gkPush(room, (active) => { active.mr.dirty = false; active.mr.lastSent = Date.now(); return this.mrState(active); }); },

  mrTick(room) {
    const mr = room.mr, now = Date.now();
    if (now >= room.endsAt) { this.mrEnd(room); return; }
    let changed = false;
    if (mr.nextAt && now >= mr.nextAt) { this.mrBuildBoard(room); this.gkFeed(room, `Board ${mr.cleared + 1} — fresh cards!`); changed = true; }
    for (const card of mr.cards) {
      if ((card.st === "up" || card.st === "miss") && card.exp && now >= card.exp) {
        const owner = room.players.get(card.by);
        if (card.st === "up" && owner?.mrFirst === card.id) owner.mrFirst = null;
        card.st = "down"; card.by = null; card.exp = 0; changed = true;
      }
    }
    if (changed || now - mr.lastSent > 1000) this.mrSend(room);
  },

  mrEnd(room) {
    const mr = room.mr;
    mr.finishedAt = Date.now();
    this.gkFeed(room, mr.cleared >= BOARDS_TO_WIN ? "Every board cleared!" : "Time's up!");
    this.mrSend(room);
    this.finishRoom(room);
  },

  mrFlip(room, player, cardId) {
    const mr = room.mr, now = Date.now();
    if (!mr || room.status !== "playing" || mr.nextAt || now < (player.mrLock || 0)) return;
    const card = mr.cards[cardId];
    if (!card || card.st !== "down") return;
    this.mrColor(room, player);
    if (player.mrFirst == null) {
      card.st = "up"; card.by = player.id; card.c = player.mrColor; card.exp = now + FIRST_FLIP_MS; player.mrFirst = card.id;
      this.mrMark(room); return;
    }
    const first = mr.cards[player.mrFirst];
    player.mrFirst = null;
    if (!first || first.st !== "up" || first.by !== player.id) { card.st = "up"; card.by = player.id; card.c = player.mrColor; card.exp = now + FIRST_FLIP_MS; player.mrFirst = card.id; this.mrMark(room); return; }
    if (first.pair === card.pair && first.k !== card.k) {
      first.st = card.st = "done"; first.exp = card.exp = 0; card.by = player.id; card.c = first.c = player.mrColor;
      player.streak = (player.streak || 0) + 1; player.bestStreak = Math.max(player.bestStreak || 0, player.streak);
      const pts = 100 + 25 * Math.min(player.streak - 1, 4);
      player.score = (player.score || 0) + pts; player.matches = (player.matches || 0) + 1; player.correct = (player.correct || 0) + 1;
      mr.hits.push({ id: ++mr.hitSeq, n: player.nickname, p: pts, c: player.mrColor }); mr.hits = mr.hits.slice(-8);
      this.gkFeed(room, `${player.nickname} matched “${first.k === "t" ? first.text : card.text}” (+${pts})`);
      this.broadcast(room, "scores");
      if (mr.cards.every((c) => c.st === "done")) {
        mr.cleared++;
        if (mr.cleared >= BOARDS_TO_WIN) { this.mrEnd(room); return; }
        mr.nextAt = now + NEXT_BOARD_MS; this.gkFeed(room, `Board ${mr.cleared} cleared!`);
      }
      this.mrMark(room); return;
    }
    card.st = "up"; card.by = player.id; card.c = player.mrColor;
    first.st = card.st = "miss"; first.exp = card.exp = now + MISS_MS;
    player.mrLock = now + MISS_MS; player.streak = 0; player.incorrect = (player.incorrect || 0) + 1;
    this.mrMark(room);
  },

  mrMessage(room, player, message) {
    if (message.type === "mrFlip") { this.mrFlip(room, player, Number(message.card)); return true; }
    return message.type === "answer";
  },

  mrResume(room, player, ws) {
    if (room.status !== "playing" || !room.mr) return;
    this.mrColor(room, player);
    try { ws.send(JSON.stringify({ type: "gmState", ...this.mrState(room) })); } catch {}
  },

  mrCleanup(room) { if (room.mrInterval) { clearInterval(room.mrInterval); room.mrInterval = null; } },
};
