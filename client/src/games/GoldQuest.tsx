import { useEffect, useState } from "react";
import { Coins, Flame, Gem, Hand, Skull, Trophy } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, useCountUp, useNow } from "./shared";

type Props = {
  data: any;
  question: any;
  answer: any;
  remaining: number | null;
  pin: string;
  players: any[];
  leaderboard: any[];
  score: number;
  nickname: string;
  alert: { text: string; at: number } | null;
  send: (type: string, extra?: any) => void;
};

const clock = (seconds: number | null) => (seconds == null ? "--:--" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);

function ChestOutcome({ chest }: { chest: any }) {
  if (!chest) return null;
  if (chest.type === "gold") return <><Coins size={24} /><b>+{chest.amount}</b><small>gold</small></>;
  if (chest.type === "jackpot") return <><Gem size={24} /><b>+{chest.amount}</b><small>JACKPOT</small></>;
  if (chest.type === "steal") return <><Hand size={24} /><b>{chest.percent}%</b><small>steal</small></>;
  return <><Skull size={24} /><b>−{chest.percent}%</b><small>goblin</small></>;
}

export function GoldHost({ data, remaining, leaderboard, players, pin }: Props) {
  const top = Math.max(1, Number(leaderboard[0]?.score) || 1);
  const actions = (data.actions || []).slice(-8).reverse();
  return (
    <section className="qg qg-host qg-gold-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="gold"><Coins size={14} /> Gold Quest</Pill>
        <Pill tone={remaining != null && remaining <= 30 ? "bad" : "neutral"}>Time left <b>{clock(remaining)}</b></Pill>
        <Pill>{players.length} players</Pill>
      </header>
      <div className="qg-gold-layout">
        <div className="qg-panel">
          <h2><Trophy size={18} /> Gold leaderboard</h2>
          {leaderboard.length ? leaderboard.slice(0, 10).map((player: any, index: number) => (
            <div className="qg-gold-row" key={player.id || player.nickname}>
              <b className="qg-rank">{index + 1}</b>
              <GameAvatar player={player} size={34} />
              <div className="qg-gold-bar">
                <span className="qg-gold-name">{player.nickname}{(player.streak || 0) >= 3 && <em><Flame size={12} /> {player.streak}</em>}</span>
                <i style={{ width: `${Math.max(3, (Math.max(0, player.score) / top) * 100)}%` }} />
              </div>
              <strong><Coins size={14} /> {fmt(player.score)}</strong>
            </div>
          )) : <p className="muted">Gold appears here as players open chests.</p>}
        </div>
        <div className="qg-panel qg-feed">
          <h2>Live action</h2>
          {actions.length ? actions.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Steals, jackpots and goblins show up here.</p>}
        </div>
      </div>
      <p className="qg-hint">Answer correctly, open a chest, and grab gold. Watch out for steals and goblins! The game ends when the timer hits zero.</p>
    </section>
  );
}

export function GoldPlayer({ question, answer, score, alert, send }: Props) {
  const now = useNow(300);
  const animatedScore = useCountUp(score);
  const [shownAlert, setShownAlert] = useState<string | null>(null);
  useEffect(() => {
    if (!alert) return;
    setShownAlert(alert.text);
    const timer = window.setTimeout(() => setShownAlert(null), 3500);
    return () => window.clearTimeout(timer);
  }, [alert]);
  const stage: "question" | "chests" | "result" | "wrong" = answer?.gold === "chests" ? "chests" : answer?.gold === "result" ? "result" : answer && answer.correct === false ? "wrong" : "question";
  const streak = stage === "question" ? question.streak || 0 : answer?.streak || 0;
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => { setPicked(null); }, [question?.index]);
  const chestTimeLeft = stage === "chests" && answer?.at ? Math.max(0, Math.ceil((answer.at + 9000 - now) / 1000)) : null;

  return (
    <section className="qg qg-player qg-gold-player">
      <header className="qg-top">
        <Pill tone="gold"><Coins size={14} /> <b>{fmt(animatedScore)}</b></Pill>
        {streak >= 2 && <Pill tone="good"><Flame size={14} /> {streak} streak · x{(1 + Math.min(streak - 1, 9) * 0.1).toFixed(1)}</Pill>}
      </header>
      {shownAlert && <div className="qg-alert" role="status">{shownAlert}</div>}

      {stage === "question" && (
        <>
          <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
          <AnswerGrid choices={question.choices || []} onPick={(choice) => send("answer", { choice })} />
        </>
      )}

      {stage === "chests" && (
        <div className="qg-chest-stage">
          <h1 className="qg-big">Correct! Pick a chest</h1>
          <p className="qg-hint">{answer.streak > 1 ? `${answer.streak} in a row — rewards boosted!` : "Choose wisely…"}{chestTimeLeft != null && ` (${chestTimeLeft}s)`}</p>
          <div className="qg-chests">
            {Array.from({ length: answer.chestCount || 3 }, (_, index) => (
              <button key={index} type="button" className={`qg-chest ${picked === index ? "is-picked" : ""}`} disabled={picked !== null} onClick={() => { setPicked(index); send("openChest", { index }); }}>
                <img src="/assets/quizme-gold-chest.svg" alt={`Chest ${index + 1}`} />
              </button>
            ))}
          </div>
        </div>
      )}

      {stage === "result" && (
        <div className="qg-chest-stage">
          <h1 className={`qg-big ${answer.delta < 0 ? "is-bad" : "is-good"}`}>{answer.text}</h1>
          <div className="qg-chests">
            {(answer.chests || []).map((chest: any, index: number) => (
              <div key={index} className={`qg-chest-reveal t-${chest.type} ${index === answer.picked ? "is-picked" : "is-other"}`}>
                <ChestOutcome chest={chest} />
              </div>
            ))}
          </div>
          <p className="qg-hint">Total: <b>{fmt(answer.score)}</b> gold · next question coming up…</p>
        </div>
      )}

      {stage === "wrong" && (
        <div className="qg-chest-stage">
          <h1 className="qg-big is-bad">Not quite!</h1>
          <p className="qg-hint">The answer was <b>{question.choices?.[answer.correctIndex]}</b></p>
          <p className="qg-hint">No gold this time and your streak resets. Next question coming up…</p>
        </div>
      )}
    </section>
  );
}
