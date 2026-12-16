// Escape Room (co-op): the team has 8 minutes to open 5 locked doors and reach the escape pod.
// Every correct answer feeds the current lock. A wrong answer trips the alarm and undoes a little progress.

const GAME_MS = 8 * 60 * 1000;
const ROOMS = ["Airlock", "Power Core", "Engine Bay", "Control Deck", "Escape Pod"];
const BASE_NEED = [5, 6, 7, 8, 9];
const PER_PLAYER = [4, 5, 6, 7, 8];
const TICK_MS = 500;

export const escapeMethods = {
  erDecorate(room, view) {
    const er = room.er;
    const extra = (player) => { const p = room.players.get(player.id); return p ? { dmg: Math.round(p.contrib || 0) } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    if (room.status === "finished" && er) {
      const left = Math.max(0, Math.ceil((room.endsAt - er.finishedAt) / 1000));
      view.summary = er.won
        ? { win: true, headline: "You escaped!", sub: `All 5 doors opened with ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} to spare.` }
        : { win: false, headline: `Locked in ${ROOMS[Math.min(er.roomIdx, 4)]}`, sub: `You opened ${er.roomIdx} of 5 doors before time ran out. Try again!` };
    }
  },

  erStart(room) {
    room.status = "playing"; room.phase = null;
    const now = Date.now();
    room.endsAt = now + GAME_MS;
    const count = Math.max(1, room.players.size);
    const need = BASE_NEED.map((base, i) => Math.max(base, Math.round(PER_PLAYER[i] * count)));
    room.er = { roomIdx: 0, progress: 0, need, hits: [], hitSeq: 0, alarmAt: 0, doorAt: 0, solved: [], won: null, finishedAt: 0 };
    room.gkLog = [];
    this.gkInitPlayers(room, { contrib: 0 });
    this.gkFeed(room, "The station is locked down! Answer questions to open the doors.");
    this.broadcast(room, "scores");
    this.gkSendQuestions(room);
    this.erPush(room);
    if (room.erInterval) clearInterval(room.erInterval);
    const pin = room.pin;
    room.erInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.er) { clearInterval(room.erInterval); return; }
      try { this.erTick(active); } catch (error) { console.error("erTick", error); }
    }, TICK_MS);
  },

  erState(room) {
    const er = room.er;
    return {
      g: "escape", roomIdx: er.roomIdx, rooms: ROOMS, need: er.need, progress: Math.round(er.progress * 10) / 10, endsAt: room.endsAt, now: Date.now(),
      alarmAt: er.alarmAt, doorAt: er.doorAt, solved: er.solved, hits: er.hits.slice(-8), feed: (room.gkLog || []).slice(-8), board: this.gkBoard(room, "contrib"),
    };
  },

  erPush(room) { this.gkPush(room, (active) => this.erState(active)); },

  erTick(room) {
    const er = room.er;
    if (Date.now() >= room.endsAt) { er.won = false; er.finishedAt = Date.now(); this.gkFeed(room, "Time's up — the station stays sealed."); this.gkBroadcast(room, this.erState(room)); this.finishRoom(room); return; }
    this.gkBroadcast(room, this.erState(room));
  },

  erMessage(room, player, message, ws) {
    if (message.type !== "answer") return false;
    const er = room.er;
    if (!er || room.status !== "playing") return true;
    this.gkAnswer(room, player, Number(message.choice), ws, (correct) => {
      const now = Date.now();
      if (!correct) {
        er.progress = Math.max(0, er.progress - 0.5); er.alarmAt = now;
        er.hits.push({ id: ++er.hitSeq, n: player.nickname, p: -0.5, ok: 0 }); er.hits = er.hits.slice(-12);
        this.gkFeed(room, `ALARM! ${player.nickname} tripped the lock.`);
        this.erPush(room);
        return {};
      }
      const gain = player.streak >= 5 ? 1.5 : 1;
      er.progress += gain; player.contrib = (player.contrib || 0) + gain; player.score = Math.round(player.contrib * 10);
      er.hits.push({ id: ++er.hitSeq, n: player.nickname, p: gain, ok: 1 }); er.hits = er.hits.slice(-12);
      let opened = false;
      while (er.roomIdx < 5 && er.progress >= er.need[er.roomIdx]) {
        er.progress -= er.need[er.roomIdx];
        er.solved.push(Math.round((now - (room.endsAt - GAME_MS)) / 1000));
        this.gkFeed(room, `${ROOMS[er.roomIdx]} unlocked by ${player.nickname}!`);
        er.roomIdx++; er.doorAt = now; opened = true;
      }
      if (er.roomIdx >= 5) { er.won = true; er.finishedAt = now; er.progress = 0; this.gkFeed(room, "The escape pod launches — you made it!"); this.gkBroadcast(room, this.erState(room)); this.finishRoom(room); return { gain, opened, delay: 600 }; }
      this.erPush(room);
      return { gain, opened };
    });
    return true;
  },

  erResume(room, player, ws) { this.gkResume(room, player, ws); },

  erCleanup(room) { if (room.erInterval) { clearInterval(room.erInterval); room.erInterval = null; } },
};
