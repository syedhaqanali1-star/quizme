// Hot Potato (Bomb Pass): one player holds a bomb with a hidden fuse. Answer a question right to
// throw it to someone else. Wrong answers burn the fuse faster. Whoever holds it when it blows is out.
// Last player standing wins.

const GAME_MS = 9 * 60 * 1000;
const TICK_MS = 400;
const PAUSE_MS = 2600;

export const potatoMethods = {
  hpMinPlayers() { return 3; },

  hpDecorate(room, view) {
    const hp = room.hp;
    const extra = (player) => { const p = room.players.get(player.id); return p ? { alive: p.alive !== false, dmg: p.score || 0, passes: p.passes || 0 } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    if (room.status === "finished" && hp) {
      let winnerName = hp.winnerName;
      if (winnerName === undefined) winnerName = this.hpAlive(room).sort((a, b) => (b.score || 0) - (a.score || 0))[0]?.nickname || "";
      const top = [...room.players.values()].sort((a, b) => (b.passes || 0) - (a.passes || 0))[0];
      view.summary = winnerName
        ? { win: true, headline: `${winnerName} survived!`, sub: `Made it through ${hp.round} round${hp.round === 1 ? "" : "s"}.${top?.passes ? ` Most passes: ${top.nickname} (${top.passes}).` : ""}` }
        : { win: null, headline: "Nobody survived!", sub: "Everyone went boom." };
    }
  },

  hpAlive(room) { return [...room.players.values()].filter((player) => player.alive !== false); },

  hpStart(room) {
    room.status = "playing"; room.phase = null;
    const now = Date.now();
    room.endsAt = now + GAME_MS;
    room.hp = { holder: null, fuseStart: 0, fuseEnd: 0, round: 0, pauseUntil: 0, boom: null, boomSeq: 0, passes: [], passSeq: 0, startedAt: now };
    room.gkLog = [];
    this.gkInitPlayers(room, { alive: true, passes: 0, gkLocked: true });
    this.gkFeed(room, "Don't hold the bomb! Answer correctly to throw it.");
    this.broadcast(room, "scores");
    this.hpNewRound(room);
    if (room.hpInterval) clearInterval(room.hpInterval);
    const pin = room.pin;
    room.hpInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.hp) { clearInterval(room.hpInterval); return; }
      try { this.hpTick(active); } catch (error) { console.error("hpTick", error); }
    }, TICK_MS);
  },

  hpNewRound(room) {
    const hp = room.hp;
    const alive = this.hpAlive(room);
    if (alive.length <= 1) { this.hpEnd(room); return; }
    const connected = alive.filter((player) => player.connected);
    const pool = connected.length ? connected : alive;
    const holder = pool[Math.floor(Math.random() * pool.length)];
    const now = Date.now();
    hp.round++; hp.pauseUntil = 0; hp.holder = holder.id;
    hp.fuseStart = now; hp.fuseEnd = now + 13000 + Math.floor(Math.random() * 13000);
    for (const player of room.players.values()) player.gkLocked = player.id !== holder.id;
    this.gkFeed(room, `Round ${hp.round}: ${holder.nickname} has the bomb!`);
    this.sendQuestion(room, holder);
    this.hpPush(room);
  },

  hpPass(room, from) {
    const hp = room.hp;
    const options = this.hpAlive(room).filter((player) => player.id !== from.id);
    if (!options.length) return null;
    const connected = options.filter((player) => player.connected);
    const pool = connected.length ? connected : options;
    const to = pool[Math.floor(Math.random() * pool.length)];
    from.gkLocked = true; to.gkLocked = false; hp.holder = to.id;
    hp.passes.push({ id: ++hp.passSeq, from: from.nickname, to: to.nickname, a: Date.now() });
    hp.passes = hp.passes.slice(-6);
    this.gkFeed(room, `${from.nickname} threw the bomb to ${to.nickname}!`);
    this.sendQuestion(room, to);
    return to;
  },

  hpState(room) {
    const hp = room.hp, now = Date.now();
    const total = Math.max(1, hp.fuseEnd - hp.fuseStart);
    const heat = hp.holder ? Math.min(1, Math.max(0, (now - hp.fuseStart) / total)) : 0;
    const holder = hp.holder ? room.players.get(hp.holder) : null;
    return {
      g: "hp", now, endsAt: room.endsAt, round: hp.round, holder: hp.holder, holderName: holder?.nickname || null, heat: Math.round(heat * 100) / 100,
      pause: hp.pauseUntil > now, boom: hp.boom,
      alive: [...room.players.values()].map((p) => ({ id: p.id, nickname: p.nickname, photoURL: p.photoURL || null, alive: p.alive !== false, passes: p.passes || 0 })),
      passes: hp.passes, feed: (room.gkLog || []).slice(-8),
    };
  },

  hpPush(room) { this.gkPush(room, (active) => this.hpState(active)); },

  hpTick(room) {
    const hp = room.hp, now = Date.now();
    if (now >= room.endsAt) { this.hpEnd(room); return; }
    if (hp.pauseUntil) {
      if (now >= hp.pauseUntil) this.hpNewRound(room); else this.gkBroadcast(room, this.hpState(room));
      return;
    }
    const holder = hp.holder ? room.players.get(hp.holder) : null;
    if (holder && !holder.connected && this.hpAlive(room).length > 1) { this.hpPass(room, holder); }
    else if (now >= hp.fuseEnd) { this.hpExplode(room); return; }
    this.gkBroadcast(room, this.hpState(room));
  },

  hpExplode(room) {
    const hp = room.hp;
    const victim = hp.holder ? room.players.get(hp.holder) : null;
    if (victim) { victim.alive = false; victim.gkLocked = true; victim.activeQuestion = null; }
    for (const player of this.hpAlive(room)) player.score += 50;
    hp.boom = victim ? { id: ++hp.boomSeq, n: victim.nickname, pid: victim.id } : null;
    hp.holder = null; hp.pauseUntil = Date.now() + PAUSE_MS;
    for (const player of room.players.values()) player.gkLocked = true;
    this.gkFeed(room, victim ? `BOOM! ${victim.nickname} is out!` : "BOOM!");
    this.broadcast(room, "scores");
    if (this.hpAlive(room).length <= 1) { this.hpEnd(room); return; }
    this.gkBroadcast(room, this.hpState(room));
  },

  hpEnd(room) {
    const hp = room.hp;
    if (hp.ended) return;
    hp.ended = true;
    const alive = this.hpAlive(room).sort((a, b) => (b.score || 0) - (a.score || 0));
    const winner = alive[0] || null;
    if (winner) { winner.score += 100; this.gkFeed(room, `${winner.nickname} is the last one standing!`); }
    hp.winnerName = winner?.nickname || "";
    hp.holder = null; hp.pauseUntil = 0;
    this.gkBroadcast(room, this.hpState(room));
    this.finishRoom(room);
  },

  hpMessage(room, player, message, ws) {
    if (message.type !== "answer") return false;
    const hp = room.hp;
    if (!hp || room.status !== "playing") return true;
    if (hp.holder !== player.id || player.alive === false) return true;
    this.gkAnswer(room, player, Number(message.choice), ws, (correct) => {
      if (correct) {
        player.passes = (player.passes || 0) + 1; player.score += 10 + Math.min(player.streak, 5) * 2;
        const to = this.hpPass(room, player);
        this.broadcast(room, "scores");
        this.hpPush(room);
        return { passedTo: to?.nickname || null, delay: 900 };
      }
      hp.fuseEnd -= 2500;
      this.gkFeed(room, `${player.nickname} got it wrong. The fuse burns faster!`);
      this.hpPush(room);
      return { delay: 1600 };
    });
    return true;
  },

  hpResume(room, player, ws) {
    if (room.status !== "playing" || !room.hp) return;
    try { ws.send(JSON.stringify({ type: "gmState", ...this.hpState(room) })); } catch {}
    if (room.hp.holder === player.id && player.alive !== false) {
      player.gkLocked = false;
      if (player.activeQuestion && player.answer === null) {
        this.send(ws, "question", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: (player.questionCount || 1) - 1, total: room.questions.length, streak: player.streak || 0, room: this.roomView(room) });
      } else this.gkNext(room, player, 300);
    }
  },

  hpCleanup(room) { if (room.hpInterval) { clearInterval(room.hpInterval); room.hpInterval = null; } },
};
