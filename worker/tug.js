// Tug of War: two teams pull one rope. Every correct answer pulls it toward your side.
// A surge every 45 seconds doubles pulls for 10 seconds.

const GAME_MS = 4 * 60 * 1000;
const TEAMS = [{ name: "Comets", color: 1 }, { name: "Rockets", color: 6 }];
const TICK_MS = 500;

export const tugMethods = {
  twMinPlayers() { return 2; },

  twDecorate(room, view) {
    const tw = room.tw;
    const extra = (player) => { const p = room.players.get(player.id); return p ? { team: p.team ?? null, dmg: Math.round(p.pull || 0) } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    view.twTeams = TEAMS;
    if (room.status === "finished" && tw) {
      const sizes = tw.teams.map((team) => team.size);
      view.summary = tw.won === -1
        ? { win: null, headline: "It's a tie!", sub: "The rope ended dead center. What a match!" }
        : { win: true, headline: `${TEAMS[tw.won].name} win!`, sub: `${TEAMS[tw.won].name} pulled the rope their way (${sizes[0]} vs ${sizes[1]} players).` };
    }
  },

  twAssign(room, player) {
    const tw = room.tw;
    const team = tw.teams[0].size <= tw.teams[1].size ? 0 : 1;
    player.team = team; tw.teams[team].size++;
  },

  twStart(room) {
    room.status = "playing"; room.phase = null;
    const now = Date.now();
    room.endsAt = now + GAME_MS;
    room.tw = { pos: 0, teams: TEAMS.map((team) => ({ ...team, size: 0, pts: 0 })), hits: [], hitSeq: 0, surgeUntil: 0, nextSurgeAt: now + 40000, won: null };
    room.gkLog = [];
    this.gkInitPlayers(room, { pull: 0, team: null });
    const order = [...room.players.values()].sort(() => Math.random() - 0.5);
    order.forEach((player) => this.twAssign(room, player));
    this.gkFeed(room, "Pull! Answer questions to drag the rope to your side.");
    this.broadcast(room, "scores");
    this.gkSendQuestions(room);
    this.twPush(room);
    if (room.twInterval) clearInterval(room.twInterval);
    const pin = room.pin;
    room.twInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.tw) { clearInterval(room.twInterval); return; }
      try { this.twTick(active); } catch (error) { console.error("twTick", error); }
    }, TICK_MS);
  },

  twState(room) {
    const tw = room.tw;
    const board = (team) => [...room.players.values()].filter((p) => p.team === team).sort((a, b) => (b.pull || 0) - (a.pull || 0)).slice(0, 6)
      .map((p) => ({ id: p.id, nickname: p.nickname, photoURL: p.photoURL || null, dmg: Math.round(p.pull || 0), streak: p.streak || 0 }));
    return {
      g: "tug", pos: Math.round(tw.pos * 10) / 10, endsAt: room.endsAt, now: Date.now(), surgeUntil: tw.surgeUntil, nextSurgeAt: tw.nextSurgeAt,
      teams: tw.teams.map((team, index) => ({ name: team.name, color: team.color, size: team.size, pts: Math.round(team.pts), board: board(index) })),
      hits: tw.hits.slice(-8), feed: (room.gkLog || []).slice(-8),
    };
  },

  twPush(room) { this.gkPush(room, (active) => this.twState(active)); },

  twTick(room) {
    const tw = room.tw, now = Date.now();
    if (now >= room.endsAt) { this.twEnd(room); return; }
    if (now >= tw.nextSurgeAt) { tw.surgeUntil = now + 10000; tw.nextSurgeAt = now + 45000; this.gkFeed(room, "SURGE! All pulls count double for 10 seconds!"); }
    this.gkBroadcast(room, this.twState(room));
  },

  twEnd(room) {
    const tw = room.tw;
    tw.won = Math.abs(tw.pos) < 2 ? -1 : tw.pos < 0 ? 0 : 1;
    this.gkFeed(room, tw.won === -1 ? "Time! It's a tie." : `Time! ${TEAMS[tw.won].name} win!`);
    this.gkBroadcast(room, this.twState(room));
    this.finishRoom(room);
  },

  twMessage(room, player, message, ws) {
    if (message.type !== "answer") return false;
    const tw = room.tw;
    if (!tw || room.status !== "playing") return true;
    if (player.team == null) this.twAssign(room, player);
    this.gkAnswer(room, player, Number(message.choice), ws, (correct) => {
      if (!correct) return {};
      const team = tw.teams[player.team];
      const base = Math.max(2, Math.min(20, 24 / Math.max(1, team.size)));
      const surge = Date.now() < tw.surgeUntil;
      const pull = Math.round(base * (1 + 0.1 * Math.min(player.streak, 5)) * (surge ? 2 : 1) * 10) / 10;
      tw.pos += player.team === 0 ? -pull : pull;
      tw.pos = Math.max(-100, Math.min(100, tw.pos));
      team.pts += pull; player.pull = (player.pull || 0) + pull; player.score = Math.round(player.pull);
      tw.hits.push({ id: ++tw.hitSeq, t: player.team, n: player.nickname, p: Math.round(pull * 10) / 10, s: surge ? 1 : 0, a: Date.now() });
      tw.hits = tw.hits.slice(-12);
      if (Math.abs(tw.pos) >= 100) { tw.won = player.team; this.gkFeed(room, `${team.name} dragged the rope over the line!`); this.gkBroadcast(room, this.twState(room)); this.finishRoom(room); return { pull, surge, delay: 600 }; }
      this.twPush(room);
      return { pull, surge };
    });
    return true;
  },

  twResume(room, player, ws) {
    if (room.tw && player.team == null && room.status === "playing") this.twAssign(room, player);
    this.gkResume(room, player, ws);
  },

  twCleanup(room) { if (room.twInterval) { clearInterval(room.twInterval); room.twInterval = null; } },
};
