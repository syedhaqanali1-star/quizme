// Study Factory: answer questions to earn coins, then spend coins on machines that earn coins every second.
// Richest factory after 6 minutes wins.

const GAME_MS = 6 * 60 * 1000;
const TICK_MS = 1000;
export const MACHINES = [
  { id: "helper", name: "Helper", base: 40, rate: 1 },
  { id: "press", name: "Printing Press", base: 220, rate: 5 },
  { id: "robot", name: "Robot Arm", base: 900, rate: 18 },
  { id: "lab", name: "Brain Lab", base: 3800, rate: 70 },
  { id: "reactor", name: "Reactor", base: 15000, rate: 260 },
];
const cost = (machine, owned) => Math.round(machine.base * Math.pow(1.18, owned));
const income = (player) => MACHINES.reduce((sum, machine, i) => sum + (player.fa?.[i] || 0) * machine.rate, 0);

export const factoryMethods = {
  faDecorate(room, view) {
    const extra = (player) => { const p = room.players.get(player.id); return p ? { dmg: Math.floor(p.coins || 0), income: income(p) } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    view.machines = MACHINES;
    if (room.status === "finished" && room.fa) {
      const ranked = [...room.players.values()].sort((a, b) => (b.earned || 0) - (a.earned || 0));
      const top = ranked[0];
      view.summary = top && top.earned > 0
        ? { win: true, headline: `${top.nickname} built the best factory!`, sub: `${Math.floor(top.earned)} coins earned in total, ${income(top)} per second at the end.` }
        : { win: null, headline: "The factories stayed empty", sub: "Answer questions to earn coins." };
    }
  },

  faStart(room) {
    room.status = "playing"; room.phase = null;
    room.endsAt = Date.now() + GAME_MS;
    room.fa = { startedAt: Date.now() };
    room.gkLog = [];
    this.gkInitPlayers(room, { coins: 0, earned: 0 });
    for (const player of room.players.values()) player.fa = [0, 0, 0, 0, 0];
    this.gkFeed(room, "Answer to earn coins. Buy machines to earn more!");
    this.broadcast(room, "scores");
    this.gkSendQuestions(room);
    this.faPush(room);
    if (room.faInterval) clearInterval(room.faInterval);
    const pin = room.pin;
    room.faInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.fa) { clearInterval(room.faInterval); return; }
      for (const player of active.players.values()) { const gain = income(player); if (gain) { player.coins += gain; player.earned += gain; } }
      this.faSyncScores(active);
      if (Date.now() >= active.endsAt) { this.gkFeed(active, "Time! Final coin count."); this.gkBroadcast(active, this.faState(active)); this.finishRoom(active); return; }
      this.gkBroadcast(active, this.faState(active));
      this.broadcast(active, "scores");
    }, TICK_MS);
  },

  faSyncScores(room) { for (const player of room.players.values()) player.score = Math.floor(player.earned || 0); },

  faState(room) {
    const board = [...room.players.values()].sort((a, b) => (b.earned || 0) - (a.earned || 0)).slice(0, 8)
      .map((p) => ({ id: p.id, nickname: p.nickname, photoURL: p.photoURL || null, dmg: Math.floor(p.earned || 0), income: income(p), streak: p.streak || 0 }));
    return { g: "fa", now: Date.now(), endsAt: room.endsAt, board, feed: (room.gkLog || []).slice(-8) };
  },
  faPush(room) { this.gkPush(room, (active) => this.faState(active)); },

  /** Private state for one player: coins and what each machine costs now. */
  faSendMine(room, player) {
    this.send(player.ws, "gmAnswer", { fa: true, coins: Math.floor(player.coins || 0), income: income(player), owned: player.fa, costs: MACHINES.map((m, i) => cost(m, player.fa[i] || 0)) });
  },

  faMessage(room, player, message, ws) {
    if (message.type === "faBuy") {
      if (room.status !== "playing") return true;
      const index = Number(message.machine);
      if (!Number.isInteger(index) || index < 0 || index >= MACHINES.length) return true;
      const price = cost(MACHINES[index], player.fa[index] || 0);
      if ((player.coins || 0) < price) { this.send(ws, "error", { message: "Not enough coins yet." }); return true; }
      player.coins -= price; player.fa[index] = (player.fa[index] || 0) + 1;
      this.gkFeed(room, `${player.nickname} bought a ${MACHINES[index].name}!`);
      this.faSendMine(room, player); this.faPush(room);
      return true;
    }
    if (message.type === "faMine") { this.faSendMine(room, player); return true; }
    if (message.type !== "answer") return false;
    if (room.status !== "playing") return true;
    this.gkAnswer(room, player, Number(message.choice), ws, (correct) => {
      if (!correct) return { delay: 2200 };
      const gain = Math.round((20 + Math.min(player.streak, 10) * 4 + income(player) * 2));
      player.coins += gain; player.earned += gain;
      this.faSyncScores(room);
      return { coins: gain, total: Math.floor(player.coins), income: income(player), owned: player.fa, costs: MACHINES.map((m, i) => cost(m, player.fa[i] || 0)), delay: 900 };
    });
    this.broadcast(room, "scores");
    return true;
  },

  faResume(room, player, ws) { this.gkResume(room, player, ws); this.faSendMine(room, player); },
  faCleanup(room) { if (room.faInterval) { clearInterval(room.faInterval); room.faInterval = null; } },
};
