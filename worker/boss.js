// Boss Battle (co-op): everyone answers questions to hurt one giant robot boss.
// Wrong answers hurt the team and make the boss angrier.

const TEAM_HP = 100;
const PHASES = [{ every: 14000, dmg: 5 }, { every: 11000, dmg: 7 }, { every: 8000, dmg: 9 }];
const TICK_MS = 500;

export const bossMethods = {
  bbDecorate(room, view) {
    const bb = room.bb;
    view.bbWon = bb ? bb.won === true : false;
    view.bbBossMax = bb ? bb.bossMax : 0;
    view.bbBossHp = bb ? Math.max(0, Math.round(bb.bossHp)) : 0;
    view.bbTeamHp = bb ? Math.max(0, Math.round(bb.teamHp)) : TEAM_HP;
    view.bbTeamMax = bb ? bb.teamMax : TEAM_HP;
    const extra = (player) => { const p = room.players.get(player.id); return p ? { dmg: Math.round(p.dmg || 0) } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    if (room.status === "finished" && bb) view.summary = bb.won
      ? { win: true, headline: "Boss defeated!", sub: "You worked together and took it down. Great teamwork!" }
      : { win: false, headline: "The boss won this time", sub: "Answer faster and avoid wrong answers to keep the team's health up." };
  },

  bbStart(room) {
    room.status = "playing"; room.endsAt = null; room.phase = null;
    const count = Math.max(1, room.players.size);
    const bossMax = Math.max(260, Math.min(12000, 260 * count));
    const now = Date.now();
    const teamMax = 100 + 12 * count;
    room.bb = { bossHp: bossMax, bossMax, teamHp: teamMax, teamMax, scale: 0.7 + 0.05 * count, rageMax: Math.min(20, 4 + count), phase: 1, nextAttackAt: now + 12000, rage: 0, hits: [], hitSeq: 0, won: null, lastAttack: null };
    room.gkLog = [];
    this.gkInitPlayers(room, { dmg: 0 });
    this.gkFeed(room, "The Glitch Core awakens! Answer questions to hit it.");
    this.broadcast(room, "scores");
    this.gkSendQuestions(room);
    this.bbPush(room);
    if (room.bbInterval) clearInterval(room.bbInterval);
    const pin = room.pin;
    room.bbInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.bb) { clearInterval(room.bbInterval); return; }
      try { this.bbTick(active); } catch (error) { console.error("bbTick", error); }
    }, TICK_MS);
  },

  bbState(room) {
    const bb = room.bb;
    return {
      g: "boss", bossHp: Math.max(0, Math.round(bb.bossHp)), bossMax: bb.bossMax, teamHp: Math.max(0, Math.round(bb.teamHp)), teamMax: bb.teamMax,
      phase: bb.phase, attackAt: bb.nextAttackAt, rage: bb.rage, rageMax: bb.rageMax, hits: bb.hits.slice(-8), hitSeq: bb.hitSeq,
      lastAttack: bb.lastAttack, feed: (room.gkLog || []).slice(-8), board: this.gkBoard(room), now: Date.now(),
    };
  },

  bbPush(room) { this.gkPush(room, (active) => this.bbState(active)); },

  bbTick(room) {
    const bb = room.bb, now = Date.now();
    if (now >= bb.nextAttackAt) this.bbAttack(room, Math.round(PHASES[bb.phase - 1].dmg * bb.scale), "attacks");
    if (room.status !== "playing") return;
    this.gkBroadcast(room, this.bbState(room));
  },

  bbAttack(room, dmg, verb) {
    const bb = room.bb, now = Date.now();
    bb.teamHp -= dmg;
    bb.lastAttack = { at: now, dmg, verb };
    bb.nextAttackAt = now + PHASES[bb.phase - 1].every;
    this.gkFeed(room, verb === "enrages" ? `The boss ENRAGES! −${dmg} team health.` : `The boss attacks! −${dmg} team health.`);
    if (bb.teamHp <= 0) { bb.teamHp = 0; bb.won = false; this.gkFeed(room, "The team has fallen."); this.gkBroadcast(room, this.bbState(room)); this.finishRoom(room); }
  },

  bbMessage(room, player, message, ws) {
    if (message.type !== "answer") return false;
    const bb = room.bb;
    if (!bb || room.status !== "playing") return true;
    this.gkAnswer(room, player, Number(message.choice), ws, (correct) => {
      if (correct) {
        const streak = player.streak;
        const crit = streak >= 5 && streak % 5 === 0;
        const dmg = Math.round((12 + Math.min(streak, 10) * 2) * (crit ? 1.5 : 1));
        bb.bossHp -= dmg; player.dmg = (player.dmg || 0) + dmg; player.score = Math.round(player.dmg);
        bb.teamHp = Math.min(bb.teamMax, bb.teamHp + 2);
        bb.hits.push({ id: ++bb.hitSeq, n: player.nickname, d: dmg, c: crit ? 1 : 0 });
        bb.hits = bb.hits.slice(-12);
        const ratio = bb.bossHp / bb.bossMax;
        const phase = ratio <= 0.34 ? 3 : ratio <= 0.67 ? 2 : 1;
        if (phase > bb.phase) { bb.phase = phase; bb.nextAttackAt = Math.min(bb.nextAttackAt, Date.now() + PHASES[phase - 1].every); this.gkFeed(room, phase === 2 ? "The boss is hurt — it's getting faster!" : "FINAL PHASE! The boss goes all out!"); }
        if (crit) this.gkFeed(room, `${player.nickname} landed a CRITICAL hit for ${dmg}!`);
        if (bb.bossHp <= 0) { bb.bossHp = 0; bb.won = true; this.gkFeed(room, "The Glitch Core is destroyed!"); this.gkBroadcast(room, this.bbState(room)); this.finishRoom(room); return { dmg, crit, delay: 600 }; }
        this.bbPush(room);
        return { dmg, crit };
      }
      bb.teamHp -= 2; bb.rage++;
      this.gkFeed(room, `${player.nickname} missed — the boss hits back! −2`);
      if (bb.rage >= bb.rageMax) { bb.rage = 0; this.bbAttack(room, Math.round(9 * bb.scale), "enrages"); if (room.status !== "playing") return {}; }
      if (bb.teamHp <= 0) { bb.teamHp = 0; bb.won = false; this.gkBroadcast(room, this.bbState(room)); this.finishRoom(room); return {}; }
      this.bbPush(room);
      return {};
    });
    return true;
  },

  bbResume(room, player, ws) { this.gkResume(room, player, ws); },

  bbCleanup(room) { if (room.bbInterval) { clearInterval(room.bbInterval); room.bbInterval = null; } },
};
