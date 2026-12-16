import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bomb, Coins, Crosshair, Flame, Heart, Snowflake, Swords, Trophy, Wrench } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";
import { BotHead, ASTRO_COLORS } from "./Astro";

type Props = {
  data: any;
  question: any;
  answer: any;
  pin: string;
  players: any[];
  leaderboard: any[];
  nickname: string;
  playerId?: string;
  send: (type: string, extra?: any) => void;
};

/* ---- live battlefield store: the server sends ~4 updates a second, so it lives outside React state ---- */
type TdState = { seq: number; [key: string]: any };
let tdState: TdState | null = null;
let tdMe: { coins: number; text?: string; at: number } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
let seq = 0;
export function setTdState(message: any) { tdState = { ...message, seq: ++seq }; emit(); }
export function setTdMe(message: any) { tdMe = { coins: Number(message?.coins ?? 0), text: message?.text, at: Date.now() }; emit(); }
export function resetTd() { tdState = null; tdMe = null; emit(); }
const useTdState = () => useSyncExternalStore(subscribe, () => tdState);
const useTdMe = () => useSyncExternalStore(subscribe, () => tdMe);

const KINDS: Record<string, { name: string; icon: any; blurb: string; tone: string }> = {
  blaster: { name: "Blaster", icon: Crosshair, blurb: "Fast single shots", tone: "#17AFAF" },
  freezer: { name: "Freezer", icon: Snowflake, blurb: "Slows everything nearby", tone: "#6CB6FF" },
  cannon: { name: "Cannon", icon: Bomb, blurb: "Big splash damage", tone: "#F08A5D" },
};
const ENEMY_LOOK: Record<string, { color: number; size: number }> = {
  bot: { color: 7, size: 26 }, runner: { color: 6, size: 22 }, tank: { color: 9, size: 34 }, boss: { color: 7, size: 54 },
};
const ownerColor = (id: string) => { let hash = 0; for (const char of String(id || "")) hash = (hash * 31 + char.charCodeAt(0)) >>> 0; return ASTRO_COLORS[hash % ASTRO_COLORS.length]; };

/** The battlefield: path, tower spots, towers, enemies, shots and the station. */
export function Battlefield({ map, compact }: { map: any; compact?: boolean }) {
  const st = useTdState();
  if (!map) return null;
  const W = map.w, H = map.h;
  const pct = (x: number, y: number) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });
  const pathPoints = map.path.map((p: number[]) => p.join(",")).join(" ");
  const towers: any[] = st?.towers || [];
  const bySlot = new Map<number, any>(towers.map((tower) => [tower.slot, tower]));
  const end = map.path[map.path.length - 1];
  const towerPos = (tower: any) => map.slots[tower.slot];
  return (
    <div className={`td-field ${compact ? "is-compact" : ""}`} style={{ aspectRatio: `${W} / ${H}` }}>
      <svg className="td-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <polyline points={pathPoints} className="td-road" />
        <polyline points={pathPoints} className="td-road-line" />
        {(st?.shots || []).map((shot: any[], index: number) => {
          const tower = towers.find((item) => item.id === shot[0]);
          if (!tower) return null;
          const [sx, sy] = towerPos(tower);
          if (shot[3] === 1) return <circle key={`${st!.seq}-${index}`} cx={sx} cy={sy} r={120} className="td-pulse" />;
          if (shot[3] === 2) return <g key={`${st!.seq}-${index}`}><line x1={sx} y1={sy} x2={shot[1]} y2={shot[2]} className="td-beam is-cannon" /><circle cx={shot[1]} cy={shot[2]} r={60} className="td-boom" /></g>;
          return <line key={`${st!.seq}-${index}`} x1={sx} y1={sy} x2={shot[1]} y2={shot[2]} className="td-beam" />;
        })}
      </svg>
      {map.slots.map((slot: number[], index: number) => {
        const tower = bySlot.get(index);
        const kind = tower ? KINDS[tower.type] : null;
        const Icon = kind?.icon;
        return (
          <div key={index} className={`td-slot ${tower ? "has-tower" : ""}`} style={pct(slot[0], slot[1])}>
            {tower && Icon ? (
              <span className={`td-tower t-${tower.type} lv${tower.level}`} style={{ ["--tw" as any]: kind!.tone, ["--own" as any]: ownerColor(tower.owner) }} title={`${kind!.name} · ${tower.name}`}>
                <Icon size={compact ? 14 : 22} />
                <i className="td-pips">{Array.from({ length: tower.level }, (_, pip) => <b key={pip} />)}</i>
              </span>
            ) : null}
          </div>
        );
      })}
      <div className="td-base" style={pct(end[0], end[1])}>
        <img src="/assets/quizme-logo.png?v=7" alt="Station" />
      </div>
      {(st?.enemies || []).map((enemy: any[]) => {
        const [id, type, x, y, hp, slowed] = enemy;
        const look = ENEMY_LOOK[type] || ENEMY_LOOK.bot;
        const scale = compact ? 0.62 : 1;
        return (
          <div key={id} className={`td-enemy e-${type} ${slowed ? "is-slow" : ""}`} style={pct(x, y)}>
            <BotHead color={look.color} size={Math.round(look.size * scale)} />
            <span className="td-hp"><i style={{ width: `${hp}%` }} /></span>
          </div>
        );
      })}
      {!st && <div className="td-wait">Waiting for the first wave…</div>}
    </div>
  );
}

function BaseBar({ hp, max }: { hp: number; max: number }) {
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, max)));
  return (
    <span className="td-basebar" title={`Station health ${hp}/${max}`}>
      <Heart size={14} fill="currentColor" />
      <i><b style={{ width: `${ratio * 100}%` }} className={ratio < 0.3 ? "is-low" : ratio < 0.6 ? "is-mid" : ""} /></i>
      <em>{hp}/{max}</em>
    </span>
  );
}

function usePhaseLine(st: TdState | null, data: any) {
  const now = useNow(250);
  if (!st) return "Get ready…";
  if (st.phase === "prep") return `Wave ${st.wave} starts in ${Math.max(0, Math.ceil((st.prepEndsAt - now) / 1000))}s`;
  return `Wave ${st.wave} of ${st.waves || data?.tdWaves || 10} · ${st.incoming} bots left`;
}

export function TowerHost({ data, pin, players, leaderboard }: Props) {
  const st = useTdState();
  const line = usePhaseLine(st, data);
  const feed = ((st?.feed as any[]) || data.actions || []).slice(-7).reverse();
  const board: any[] = (st?.board as any[]) || leaderboard;
  const top = Math.max(1, Number(board[0]?.dmg) || 1);
  return (
    <section className="qg qg-host td-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="gold"><Swords size={14} /> Tower Defense</Pill>
        <Pill>{players.length} defenders</Pill>
        <Pill tone={st?.phase === "prep" ? "good" : "neutral"}>{line}</Pill>
      </header>
      <div className="td-layout">
        <div className="td-main">
          <Battlefield map={data.tdMap} />
          <div className="td-statusrow">
            <BaseBar hp={st?.baseHp ?? data.tdBaseHp ?? 25} max={st?.baseMax ?? data.tdBaseMax ?? 25} />
            <span className="td-wavepips">{Array.from({ length: data.tdWaves || 10 }, (_, i) => <b key={i} className={i + 1 < (st?.wave || 1) ? "done" : i + 1 === (st?.wave || 1) ? "now" : ""} />)}</span>
          </div>
        </div>
        <aside className="td-side">
          <div className="qg-panel">
            <h2><Trophy size={18} /> Top defenders</h2>
            {board.length ? board.slice(0, 8).map((player: any, index: number) => (
              <div className="qg-gold-row" key={player.id || player.nickname}>
                <b className="qg-rank">{index + 1}</b>
                <GameAvatar player={player} size={30} />
                <div className="qg-gold-bar">
                  <span className="qg-gold-name">{player.nickname}{(player.streak || 0) >= 3 && <em><Flame size={12} /> {player.streak}</em>}</span>
                  <i style={{ width: `${Math.max(3, ((player.dmg || 0) / top) * 100)}%` }} />
                </div>
                <strong title="Damage dealt">{fmt(player.dmg)}</strong>
              </div>
            )) : <p className="muted">Damage dealt by each player's towers shows up here.</p>}
          </div>
          <div className="qg-panel qg-feed">
            <h2>Battle log</h2>
            {feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Waves and builds show up here.</p>}
          </div>
        </aside>
      </div>
      <p className="qg-hint">Players answer questions on their phones to earn coins, then build and upgrade towers. Survive all {data.tdWaves || 10} waves to defend the station!</p>
    </section>
  );
}

export function TowerPlayer({ data, question, answer, players, playerId, send }: Props) {
  const st = useTdState();
  const me = useTdMe();
  const line = usePhaseLine(st, data);
  const mine = players.find((player: any) => player.id === playerId);
  const coins = me ? me.coins : Number(mine?.coins || 0);
  const [tab, setTab] = useState<"answer" | "build">("answer");
  const [toast, setToast] = useState<string | null>(null);
  const lastToast = useRef(0);
  useEffect(() => {
    if (!me?.text || me.at === lastToast.current) return;
    lastToast.current = me.at;
    setToast(me.text);
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [me]);
  const towers: any[] = st?.towers || [];
  const kinds = Object.entries(data.tdMap?.towers || {}) as [string, any][];
  const streak = answer?.streak ?? question?.streak ?? 0;
  const feedback = answer && typeof answer.correct === "boolean" ? answer : null;
  return (
    <section className="qg qg-player td-player">
      <header className="qg-top">
        <Pill tone="gold"><Coins size={14} /> <b>{fmt(coins)}</b></Pill>
        <Pill>{line}</Pill>
        {streak >= 2 && <Pill tone="good"><Flame size={14} /> {streak}</Pill>}
      </header>
      <Battlefield map={data.tdMap} compact />
      <div className="td-statusrow is-compact">
        <BaseBar hp={st?.baseHp ?? data.tdBaseHp ?? 25} max={st?.baseMax ?? data.tdBaseMax ?? 25} />
      </div>
      {toast && <div className="qg-alert td-toast" role="status">{toast}</div>}
      <div className="td-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "answer"} className={tab === "answer" ? "is-on" : ""} onClick={() => setTab("answer")}>Answer</button>
        <button type="button" role="tab" aria-selected={tab === "build"} className={tab === "build" ? "is-on" : ""} onClick={() => setTab("build")}><Wrench size={14} /> Build <b>{fmt(coins)}</b></button>
      </div>

      {tab === "answer" && (
        feedback ? (
          <div className="td-feedback">
            <h1 className={`qg-big ${feedback.correct ? "is-good" : "is-bad"}`}>{feedback.correct ? `Correct! +${feedback.gained} coins` : "Not quite!"}</h1>
            {feedback.correct
              ? <p className="qg-hint">{feedback.streak > 1 ? `${feedback.streak} in a row — bigger rewards!` : "Spend them on the Build tab."}</p>
              : <p className="qg-hint">The answer was <b>{question?.choices?.[feedback.correctIndex]}</b></p>}
          </div>
        ) : question ? (
          <>
            <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
            <AnswerGrid choices={question.choices || []} onPick={(choice) => send("answer", { choice })} />
          </>
        ) : <div className="live-center-card"><div className="live-spinner" /><h1>Getting your question…</h1></div>
      )}

      {tab === "build" && (
        <div className="td-shop">
          <h2>Build a tower</h2>
          <div className="td-kinds">
            {kinds.map(([key, info]) => {
              const look = KINDS[key]; const Icon = look.icon; const can = coins >= info.cost;
              return (
                <button type="button" key={key} className={`td-kind ${can ? "" : "is-locked"}`} style={{ ["--tw" as any]: look.tone }} onClick={() => send("tdBuild", { kind: key })}>
                  <span className="td-kind-icon"><Icon size={22} /></span>
                  <b>{look.name}</b>
                  <small>{look.blurb}</small>
                  <em><Coins size={12} /> {info.cost}</em>
                </button>
              );
            })}
          </div>
          <h2>Upgrade</h2>
          {towers.length ? (
            <div className="td-upgrades">
              {towers.map((tower) => {
                const look = KINDS[tower.type]; const Icon = look.icon; const can = tower.up > 0 && coins >= tower.up;
                return (
                  <div key={tower.id} className="td-up-row" style={{ ["--tw" as any]: look.tone }}>
                    <span className="td-kind-icon"><Icon size={18} /></span>
                    <div><b>{look.name} · Lv {tower.level}</b><small>{tower.owner === playerId ? "Yours" : tower.name}</small></div>
                    {tower.up ? <button type="button" className={`td-up-btn ${can ? "" : "is-locked"}`} onClick={() => send("tdUpgrade", { towerId: tower.id })}><Coins size={12} /> {tower.up}</button> : <span className="td-max">MAX</span>}
                  </div>
                );
              })}
            </div>
          ) : <p className="qg-hint">No towers yet — build the first one!</p>}
        </div>
      )}
    </section>
  );
}
