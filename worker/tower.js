// Tower Defense (co-op): everyone answers questions to earn coins, spends them on towers,
// and the whole class defends one station from waves of glitch bots.
// This file only adds methods to LiveRoom; see the bottom of worker/index.js.

export const TD_W = 1000;
export const TD_H = 560;
const PATH = [[-30, 80], [780, 80], [780, 250], [220, 250], [220, 420], [940, 420]];
const SLOTS = [[120, 160], [300, 160], [480, 160], [660, 160], [880, 170], [110, 340], [330, 335], [560, 335], [790, 335], [420, 505], [640, 505], [860, 505]];
const WAVES = 10;
const TICK_MS = 250;
const BASE_HP = 25;

const TOWERS = {
  blaster: { name: "Blaster", cost: 40, dmg: 12, range: 150, cd: 600 },
  freezer: { name: "Freezer", cost: 60, dmg: 4, range: 130, cd: 900, slow: [0.45, 0.55, 0.65] },
  cannon: { name: "Cannon", cost: 110, dmg: 38, range: 165, cd: 1800, splash: 70 },
};
const DMG_MUL = [1, 1.6, 2.4];
const RANGE_MUL = [1, 1.1, 1.22];
const CD_MUL = [1, 0.9, 0.8];
const ENEMIES = {
  bot: { speed: 85, hp: 1, leak: 1 },
  runner: { speed: 150, hp: 0.55, leak: 1 },
  tank: { speed: 52, hp: 3.2, leak: 3 },
  boss: { speed: 40, hp: 11, leak: 10 },
};

// Path geometry
const SEGMENTS = [];
let PATH_LEN = 0;
for (let i = 0; i < PATH.length - 1; i++) {
  const [x1, y1] = PATH[i], [x2, y2] = PATH[i + 1];
  const len = Math.hypot(x2 - x1, y2 - y1);
  SEGMENTS.push({ x1, y1, x2, y2, len, start: PATH_LEN });
  PATH_LEN += len;
}
function posAt(d) {
  const dist = Math.max(0, Math.min(PATH_LEN, d));
  for (const s of SEGMENTS) {
    if (dist <= s.start + s.len) { const t = (dist - s.start) / s.len; return [s.x1 + (s.x2 - s.x1) * t, s.y1 + (s.y2 - s.y1) * t]; }
  }
  return PATH[PATH.length - 1];
}
// How much of the path each slot can see (used to auto-place towers where they matter).
const SLOT_COVERAGE = SLOTS.map(([sx, sy]) => { let n = 0; for (let d = 0; d <= PATH_LEN; d += 20) { const [x, y] = posAt(d); if (Math.hypot(x - sx, y - sy) <= 150) n++; } return n; });

const round5 = (value) => Math.max(5, Math.round(value / 5) * 5);
const upgradeCost = (type, level) => round5(TOWERS[type].cost * (level === 1 ? 0.9 : 1.6));
const towerStats = (tower) => {
  const base = TOWERS[tower.type], i = tower.level - 1;
  return { dmg: base.dmg * DMG_MUL[i], range: base.range * RANGE_MUL[i], cd: base.cd * CD_MUL[i], slow: base.slow ? base.slow[i] : 0, splash: base.splash || 0 };
};

function waveQueue(wave) {
  const list = [];
  for (let i = 0; i < 5 + wave * 2; i++) list.push("bot");
  if (wave >= 3) for (let i = 0; i < wave - 1; i++) list.push("runner");
  if (wave >= 4) for (let i = 0; i < Math.floor(wave / 3); i++) list.push("tank");
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  if (wave === 5 || wave === 10) list.push("boss");
  return list;
}

export const towerMethods = {
  tdStart(room) { this.startTdGame(room); },
  tdDecorate(room, view) { this.decorateTdView(room, view); },
  tdMessage(room, player, message, ws) {
    if (message.type === "tdBuild") { this.tdBuild(room, player, String(message.kind || ""), message.slot == null ? null : Number(message.slot), ws); return true; }
    if (message.type === "tdUpgrade") { this.tdUpgrade(room, player, message.towerId, ws); return true; }
    if (message.type === "answer") { this.recordTdAnswer(room, player, Number(message.choice), ws); return true; }
    return false;
  },

  tdMapView() {
    return { w: TD_W, h: TD_H, path: PATH, slots: SLOTS, waves: WAVES, towers: Object.fromEntries(Object.entries(TOWERS).map(([key, t]) => [key, { name: t.name, cost: t.cost }])) };
  },

  decorateTdView(room, view) {
    const td = room.td;
    view.tdMap = this.tdMapView();
    view.tdWave = td ? td.wave : 0;
    view.tdWaves = WAVES;
    view.tdWon = td ? td.won === true : false;
    view.tdBaseHp = td ? Math.max(0, Math.round(td.baseHp)) : BASE_HP;
    view.tdBaseMax = BASE_HP;
    const extra = (player) => { const p = room.players.get(player.id); return p ? { coins: p.coins || 0, dmg: Math.round(p.dmg || 0), towersBuilt: p.towersBuilt || 0 } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    view.actions = (td?.feed || []).slice(-30);
  },

  startTdGame(room) {
    room.status = "playing"; room.endsAt = null; room.phase = null;
    const count = Math.max(1, room.players.size);
    room.td = {
      phase: "prep", wave: 1, prepEndsAt: Date.now() + 12000, baseHp: BASE_HP,
      enemies: [], towers: [], queue: [], nextSpawnAt: 0, nextEnemyId: 1, nextTowerId: 1,
      lastTick: Date.now(), shots: [], feed: [], won: false,
      hpMul: Math.max(1, Math.min(3.2, 0.6 + 0.25 * count)),
      leaked: 0, killed: 0,
    };
    for (const player of room.players.values()) {
      Object.assign(player, { coins: 0, dmg: 0, score: 0, towersBuilt: 0, streak: 0, bestStreak: 0, bag: null, correct: 0, incorrect: 0, answers: [], totalTime: 0, questionCount: 0, activeQuestion: null, answer: null });
    }
    this.tdFeed(room, "Wave 1 is coming! Answer questions to earn coins and build towers.");
    this.broadcast(room, "scores");
    for (const player of room.players.values()) if (player.ws) this.sendQuestion(room, player);
    if (room.tdInterval) clearInterval(room.tdInterval);
    const pin = room.pin;
    room.tdInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.td) { clearInterval(room.tdInterval); return; }
      try { this.tdTick(active); } catch (error) { console.error("tdTick", error); }
    }, TICK_MS);
  },

  tdFeed(room, text) {
    const td = room.td; if (!td) return;
    td.feed.push({ id: `${Date.now()}-${td.feed.length}`, text });
    td.feed = td.feed.slice(-30);
  },

  tdScheduleNext(room, player, delay) {
    const pin = room.pin, id = player.id;
    setTimeout(() => {
      const active = this.rooms.get(pin), current = active?.players.get(id);
      if (active?.status === "playing" && current?.connected) this.sendQuestion(active, current);
    }, delay);
  },

  recordTdAnswer(room, player, choice, ws) {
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
    let gained = 0;
    if (correct) {
      player.correct++; player.streak = (player.streak || 0) + 1; player.bestStreak = Math.max(player.bestStreak || 0, player.streak);
      gained = 20 + Math.min(player.streak, 10) * 3;
      player.coins = (player.coins || 0) + gained;
    } else { player.incorrect++; player.streak = 0; }
    this.send(ws, "tdAnswer", { correct, correctIndex: question.correctIndex, gained, streak: player.streak, coins: player.coins || 0 });
    this.tdScheduleNext(room, player, correct ? 1100 : 2400);
  },

  tdBuild(room, player, kind, slotIndex, ws) {
    const td = room.td;
    if (!td || room.status !== "playing" || !TOWERS[kind]) return;
    const cost = TOWERS[kind].cost;
    if ((player.coins || 0) < cost) return this.send(ws, "tdNotice", { text: `Not enough coins — ${kind} costs ${cost}.`, coins: player.coins || 0 });
    const taken = new Set(td.towers.map((tower) => tower.slot));
    let slot = Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < SLOTS.length && !taken.has(slotIndex) ? slotIndex : -1;
    if (slot < 0) {
      let best = -1;
      SLOTS.forEach((_, index) => { if (!taken.has(index) && (best < 0 || SLOT_COVERAGE[index] > SLOT_COVERAGE[best])) best = index; });
      slot = best;
    }
    if (slot < 0) return this.send(ws, "tdNotice", { text: "Every tower spot is taken — upgrade a tower instead!", coins: player.coins || 0 });
    player.coins -= cost; player.towersBuilt = (player.towersBuilt || 0) + 1;
    td.towers.push({ id: td.nextTowerId++, slot, type: kind, level: 1, owner: player.id, ownerName: player.nickname, nextFire: 0 });
    this.tdFeed(room, `${player.nickname} built a ${TOWERS[kind].name}.`);
    this.send(ws, "tdMe", { coins: player.coins, text: `${TOWERS[kind].name} built!` });
  },

  tdUpgrade(room, player, towerId, ws) {
    const td = room.td;
    if (!td || room.status !== "playing") return;
    const tower = td.towers.find((item) => item.id === Number(towerId));
    if (!tower || tower.level >= 3) return;
    const cost = upgradeCost(tower.type, tower.level);
    if ((player.coins || 0) < cost) return this.send(ws, "tdNotice", { text: `Not enough coins — upgrade costs ${cost}.`, coins: player.coins || 0 });
    player.coins -= cost; tower.level++;
    this.tdFeed(room, `${player.nickname} upgraded ${tower.ownerName}'s ${TOWERS[tower.type].name} to level ${tower.level}.`);
    this.send(ws, "tdMe", { coins: player.coins, text: `Upgraded to level ${tower.level}!` });
  },

  tdTick(room) {
    const td = room.td, now = Date.now();
    const dt = Math.min(0.6, (now - td.lastTick) / 1000);
    td.lastTick = now; td.shots = [];
    if (td.phase === "prep") {
      if (now >= td.prepEndsAt) {
        td.phase = "wave"; td.queue = waveQueue(td.wave); td.nextSpawnAt = now;
        this.tdFeed(room, `Wave ${td.wave} — here they come!`);
      }
    } else if (td.phase === "wave") {
      const gap = Math.max(450, 1000 - td.wave * 40);
      const hp = 26 * Math.pow(1.36, td.wave - 1) * td.hpMul;
      while (td.queue.length && now >= td.nextSpawnAt) {
        const type = td.queue.shift(), spec = ENEMIES[type];
        td.enemies.push({ id: td.nextEnemyId++, type, d: 0, hp: hp * spec.hp, max: hp * spec.hp, slowUntil: 0, slow: 0 });
        td.nextSpawnAt += type === "boss" ? 1500 : gap;
      }
      for (const enemy of td.enemies) {
        const spec = ENEMIES[enemy.type];
        enemy.d += spec.speed * (now < enemy.slowUntil ? 1 - enemy.slow : 1) * dt;
      }
      for (const tower of td.towers) {
        if (now < tower.nextFire) continue;
        const stats = towerStats(tower), [sx, sy] = SLOTS[tower.slot];
        const inRange = td.enemies.filter((enemy) => { const [x, y] = posAt(enemy.d); return enemy.hp > 0 && Math.hypot(x - sx, y - sy) <= stats.range; });
        if (!inRange.length) continue;
        tower.nextFire = now + stats.cd;
        const owner = room.players.get(tower.owner);
        const hit = (enemy, amount) => { const dealt = Math.min(enemy.hp, amount); enemy.hp -= amount; if (owner) { owner.dmg = (owner.dmg || 0) + dealt; owner.score = Math.round(owner.dmg); } };
        const lead = inRange.reduce((best, enemy) => (enemy.d > best.d ? enemy : best), inRange[0]);
        if (tower.type === "freezer") {
          for (const enemy of inRange) { enemy.slow = now < enemy.slowUntil ? Math.max(enemy.slow, stats.slow) : stats.slow; enemy.slowUntil = now + 1600; hit(enemy, stats.dmg); }
          td.shots.push([tower.id, 0, 0, 1]);
        } else if (tower.type === "cannon") {
          const [tx, ty] = posAt(lead.d);
          for (const enemy of td.enemies) { const [x, y] = posAt(enemy.d); if (enemy.hp > 0 && Math.hypot(x - tx, y - ty) <= stats.splash) hit(enemy, stats.dmg); }
          td.shots.push([tower.id, Math.round(tx), Math.round(ty), 2]);
        } else {
          hit(lead, stats.dmg);
          const [tx, ty] = posAt(lead.d);
          td.shots.push([tower.id, Math.round(tx), Math.round(ty), 0]);
        }
      }
      const survivors = [];
      for (const enemy of td.enemies) {
        if (enemy.hp <= 0) { td.killed++; continue; }
        if (enemy.d >= PATH_LEN) { td.baseHp -= ENEMIES[enemy.type].leak; td.leaked++; if (ENEMIES[enemy.type].leak >= 3) this.tdFeed(room, `A ${enemy.type} reached the station! −${ENEMIES[enemy.type].leak} HP`); continue; }
        survivors.push(enemy);
      }
      td.enemies = survivors;
      if (td.baseHp <= 0) { td.baseHp = 0; td.won = false; this.tdFeed(room, `The station fell on wave ${td.wave}.`); this.tdBroadcast(room); this.finishRoom(room); return; }
      if (!td.queue.length && !td.enemies.length) {
        if (td.wave >= WAVES) { td.won = true; td.wave = WAVES; this.tdFeed(room, "Station defended! All waves cleared."); this.tdBroadcast(room); this.finishRoom(room); return; }
        const bonus = 15 + td.wave * 3;
        for (const player of room.players.values()) { player.coins = (player.coins || 0) + bonus; if (player.ws) this.send(player.ws, "tdMe", { coins: player.coins, text: `Wave ${td.wave} cleared! +${bonus} coins` }); }
        this.tdFeed(room, `Wave ${td.wave} cleared! Everyone gets +${bonus} coins.`);
        td.wave++; td.phase = "prep"; td.prepEndsAt = now + 9000;
      }
    }
    this.tdBroadcast(room);
  },

  tdBroadcast(room) {
    const td = room.td; if (!td) return;
    const payload = JSON.stringify({
      type: "tdState", phase: td.phase, wave: td.wave, waves: WAVES, prepEndsAt: td.phase === "prep" ? td.prepEndsAt : 0,
      baseHp: Math.max(0, Math.round(td.baseHp)), baseMax: BASE_HP, incoming: td.queue.length + td.enemies.length,
      enemies: td.enemies.map((enemy) => { const [x, y] = posAt(enemy.d); return [enemy.id, enemy.type, Math.round(x), Math.round(y), Math.max(0, Math.round((enemy.hp / enemy.max) * 100)), Date.now() < enemy.slowUntil ? 1 : 0]; }),
      towers: td.towers.map((tower) => { const owner = room.players.get(tower.owner); return { id: tower.id, slot: tower.slot, type: tower.type, level: tower.level, owner: tower.owner, name: tower.ownerName, up: tower.level < 3 ? upgradeCost(tower.type, tower.level) : 0, color: owner?.color ?? null }; }),
      shots: td.shots,
      feed: td.feed.slice(-8),
      board: [...room.players.values()].sort((a, b) => (b.dmg || 0) - (a.dmg || 0)).slice(0, 8).map((player) => ({ id: player.id, nickname: player.nickname, photoURL: player.photoURL || null, dmg: Math.round(player.dmg || 0), streak: player.streak || 0 })),
    });
    try { if (room.hostWs?.readyState === 1) room.hostWs.send(payload); } catch {}
    for (const player of room.players.values()) { try { if (player.ws?.readyState === 1) player.ws.send(payload); } catch {} }
  },
};
