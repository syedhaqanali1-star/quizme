// Land Grab: one shared board of tiles. Every correct answer lets you claim a tile (or steal one).
// Every 4th correct answer in a row makes your next tile shielded for a while. Most tiles when time runs out wins.

const GAME_MS = 5 * 60 * 1000;
const TICK_MS = 1000;
const CLAIM_WAIT_MS = 9000;
const SHIELD_MS = 15000;
const GRACE_MS = 3000;

export const landMethods = {
  lgDecorate(room, view) {
    const lg = room.lg;
    const extra = (player) => { const p = room.players.get(player.id); return p ? { dmg: p.tiles || 0, color: p.lgColor ?? 0 } : {}; };
    view.players = view.players.map((player) => ({ ...player, ...extra(player) }));
    view.leaderboard = view.leaderboard.map((player) => ({ ...player, ...extra(player) }));
    if (room.status === "finished" && lg) {
      const ranked = [...room.players.values()].sort((a, b) => (b.tiles || 0) - (a.tiles || 0) || (b.claims || 0) - (a.claims || 0));
      const top = ranked[0], second = ranked[1];
      view.summary = !top || !(top.tiles > 0)
        ? { win: null, headline: "Nobody claimed land!", sub: "Answer questions to grab tiles next time." }
        : second && second.tiles === top.tiles && second.claims === top.claims
          ? { win: null, headline: "It's a tie!", sub: `${top.nickname} and ${second.nickname} both hold ${top.tiles} tiles.` }
          : { win: true, headline: `${top.nickname} wins!`, sub: `Ruled ${top.tiles} of ${lg.tiles.length} tiles.${ranked.length > 1 ? ` Runner-up: ${second.nickname} (${second.tiles}).` : ""}` };
    }
  },

  lgColor(room, player) { if (player.lgColor == null) player.lgColor = (room.lgColorSeq = (room.lgColorSeq || 0) + 1) % 12; },

  lgStart(room) {
    room.status = "playing"; room.phase = null;
    const now = Date.now();
    room.endsAt = now + GAME_MS;
    const count = room.players.size <= 3 ? 20 : 30;
    room.lg = { cols: 5, rows: count / 5, tiles: Array.from({ length: count }, () => ({ o: null, l: 0 })), startedAt: now, hits: [], hitSeq: 0 };
    room.gkLog = []; room.lgColorSeq = 0;
    this.gkInitPlayers(room, { lgCombo: 0, tiles: 0, claims: 0, lgPending: false, lgTimer: null, lgFortify: false });
    for (const player of room.players.values()) this.lgColor(room, player);
    this.gkFeed(room, "Answer right, then tap a tile to claim it!");
    this.broadcast(room, "scores");
    this.gkSendQuestions(room);
    this.lgPush(room);
    if (room.lgInterval) clearInterval(room.lgInterval);
    const pin = room.pin;
    room.lgInterval = setInterval(() => {
      const active = this.rooms.get(pin);
      if (!active || active.status !== "playing" || !active.lg) { clearInterval(room.lgInterval); return; }
      try { this.lgTick(active); } catch (error) { console.error("lgTick", error); }
    }, TICK_MS);
  },

  lgCount(room) {
    for (const player of room.players.values()) player.tiles = 0;
    for (const tile of room.lg.tiles) { const owner = tile.o ? room.players.get(tile.o) : null; if (owner) owner.tiles++; }
    for (const player of room.players.values()) player.score = player.tiles;
  },

  lgState(room) {
    const lg = room.lg;
    this.lgCount(room);
    const board = [...room.players.values()].sort((a, b) => (b.tiles || 0) - (a.tiles || 0) || (b.claims || 0) - (a.claims || 0)).slice(0, 8)
      .map((p) => ({ id: p.id, nickname: p.nickname, photoURL: p.photoURL || null, dmg: p.tiles || 0, color: p.lgColor ?? 0, streak: p.streak || 0 }));
    return {
      g: "lg", now: Date.now(), endsAt: room.endsAt, cols: lg.cols,
      tiles: lg.tiles.map((tile) => { const owner = tile.o ? room.players.get(tile.o) : null; return { o: owner ? owner.id : null, c: owner ? owner.lgColor ?? 0 : -1, n: owner ? owner.nickname : "", l: tile.l }; }),
      board, hits: lg.hits.slice(-6), feed: (room.gkLog || []).slice(-8),
    };
  },

  lgPush(room) { this.gkPush(room, (active) => this.lgState(active)); },

  lgTick(room) {
    if (Date.now() >= room.endsAt) { this.lgEnd(room); return; }
    this.gkBroadcast(room, this.lgState(room));
  },

  lgEnd(room) {
    this.lgCount(room);
    for (const player of room.players.values()) { clearTimeout(player.lgTimer); player.lgTimer = null; }
    this.gkFeed(room, "Time! The land is divided.");
    this.gkBroadcast(room, this.lgState(room));
    this.finishRoom(room);
  },

  /** Claims a tile for a player. Returns false when the tile cannot be taken right now. */
  lgClaim(room, player, index) {
    const lg = room.lg;
    if (!lg || !player.lgPending || !Number.isInteger(index) || index < 0 || index >= lg.tiles.length) return false;
    const tile = lg.tiles[index], now = Date.now();
    if (tile.o === player.id) return false;
    if (tile.l > now) return false;
    const stolen = tile.o ? room.players.get(tile.o) : null;
    tile.o = player.id;
    tile.l = now + (player.lgFortify ? SHIELD_MS : GRACE_MS);
    const shield = player.lgFortify;
    player.lgFortify = false; player.lgPending = false; player.claims = (player.claims || 0) + 1;
    clearTimeout(player.lgTimer); player.lgTimer = null;
    lg.hits.push({ id: ++lg.hitSeq, i: index, c: player.lgColor ?? 0, a: now });
    lg.hits = lg.hits.slice(-10);
    this.gkFeed(room, stolen && stolen.id !== player.id ? `${player.nickname} stole a tile from ${stolen.nickname}!` : shield ? `${player.nickname} claimed a shielded tile!` : `${player.nickname} claimed a tile.`);
    this.lgCount(room);
    this.broadcast(room, "scores");
    this.lgPush(room);
    player.gkLocked = false;
    this.gkNext(room, player, 250);
    return true;
  },

  lgAutoClaim(room, player) {
    const lg = room.lg;
    if (!lg || !player.lgPending || room.status !== "playing") return;
    const now = Date.now();
    const open = lg.tiles.map((tile, i) => ({ tile, i })).filter(({ tile }) => tile.o !== player.id && tile.l <= now);
    const neutral = open.filter(({ tile }) => !tile.o);
    const pool = neutral.length ? neutral : open;
    if (!pool.length) { player.lgPending = false; player.gkLocked = false; this.gkNext(room, player, 250); return; }
    this.lgClaim(room, player, pool[Math.floor(Math.random() * pool.length)].i);
  },

  lgMessage(room, player, message, ws) {
    const lg = room.lg;
    if (message.type === "lgClaim") {
      if (!lg || room.status !== "playing") return true;
      if (!this.lgClaim(room, player, Number(message.tile))) this.send(ws, "error", { message: "Pick a tile that is not yours and not shielded." });
      return true;
    }
    if (message.type !== "answer") return false;
    if (!lg || room.status !== "playing" || player.lgPending) return true;
    this.gkAnswer(room, player, Number(message.choice), ws, (correct) => {
      if (!correct) { player.lgCombo = 0; return { delay: 2600 }; }
      player.lgPending = true; player.gkLocked = true;
      player.lgCombo = (player.lgCombo || 0) + 1;
      player.lgFortify = player.lgCombo >= 4;
      if (player.lgFortify) player.lgCombo = 0;
      const pin = room.pin, id = player.id;
      clearTimeout(player.lgTimer);
      player.lgTimer = setTimeout(() => { const active = this.rooms.get(pin), current = active?.players.get(id); if (active && current) this.lgAutoClaim(active, current); }, CLAIM_WAIT_MS);
      return { claim: true, fortify: player.lgFortify, wait: CLAIM_WAIT_MS, delay: CLAIM_WAIT_MS + 1000 };
    });
    return true;
  },

  lgResume(room, player, ws) {
    if (room.status !== "playing" || !room.lg) return;
    this.lgColor(room, player);
    try { ws.send(JSON.stringify({ type: "gmState", ...this.lgState(room) })); } catch {}
    if (player.lgPending) { this.lgAutoClaim(room, player); return; }
    player.gkLocked = false;
    if (player.activeQuestion && player.answer === null) {
      this.send(ws, "question", { question: { prompt: player.activeQuestion.prompt, choices: player.activeQuestion.choices }, index: (player.questionCount || 1) - 1, total: room.questions.length, streak: player.streak || 0, room: this.roomView(room) });
    } else this.gkNext(room, player, 300);
  },

  lgCleanup(room) {
    if (room.lgInterval) { clearInterval(room.lgInterval); room.lgInterval = null; }
    for (const player of room.players.values()) { clearTimeout(player.lgTimer); player.lgTimer = null; }
  },
};
