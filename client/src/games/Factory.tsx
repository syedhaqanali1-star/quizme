import { Coins, Factory as FactoryIcon, Timer, Trophy, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";
import { useGmState, msUntil } from "./gm";

type Props = {
  data: any; question: any; answer: any; pin: string; players: any[]; leaderboard: any[]; nickname: string; playerId?: string;
  send: (type: string, extra?: any) => void;
};
const MACHINES = [
  { name: "Helper", rate: 1 }, { name: "Printing Press", rate: 5 }, { name: "Robot Arm", rate: 18 }, { name: "Brain Lab", rate: 70 }, { name: "Reactor", rate: 260 },
];
const clock = (ms: number) => { const total = Math.ceil(ms / 1000); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; };
function Clock({ st }: { st: any }) { useNow(500); const ms = msUntil(st, st.endsAt); return <b className={ms < 30000 ? "lg-low" : ""}>{clock(ms)}</b>; }

function Rows({ board }: { board: any[] }) {
  const top = Math.max(1, Number(board[0]?.dmg) || 1);
  return (
    <div className="qg-panel">
      <h2><Trophy size={16} /> Richest factories</h2>
      {board.length ? board.map((player, index) => (
        <div className="qg-gold-row" key={player.id}>
          <b className="qg-rank">{index + 1}</b><GameAvatar player={player} size={26} />
          <div className="qg-gold-bar"><span className="qg-gold-name">{player.nickname} <em className="fa-rate">+{fmt(player.income || 0)}/s</em></span><i style={{ width: `${Math.max(3, (player.dmg / top) * 100)}%` }} /></div>
          <strong>{fmt(player.dmg)}</strong>
        </div>
      )) : <p className="muted">No coins yet.</p>}
    </div>
  );
}

export function FactoryHost({ pin, players }: Props) {
  const st = useGmState();
  const feed = ((st?.feed as any[]) || []).slice(-7).reverse();
  return (
    <section className="qg qg-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill><Pill tone="gold"><FactoryIcon size={14} /> Study Factory</Pill><Pill>{players.length} players</Pill>
        {st && <Pill><Timer size={14} /> <Clock st={st} /></Pill>}
      </header>
      {st ? (
        <div className="lg-host-layout">
          <Rows board={(st.board as any[]) || []} />
          <div className="qg-panel qg-feed"><h2>Live action</h2>{feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Purchases show up here.</p>}</div>
        </div>
      ) : <div className="live-center-card"><div className="live-spinner" /><h1>Building the factories…</h1></div>}
      <p className="qg-hint">Answer questions to earn coins. Spend them on machines that earn coins every second. The most coins earned wins.</p>
    </section>
  );
}

export function FactoryPlayer({ question, answer, send }: Props) {
  const st = useGmState();
  useNow(500);
  const [tab, setTab] = useState<"answer" | "shop">("answer");
  const [mine, setMine] = useState<{ coins: number; income: number; owned: number[]; costs: number[]; at: number }>({ coins: 0, income: 0, owned: [0, 0, 0, 0, 0], costs: [40, 220, 900, 3800, 15000], at: Date.now() });
  useEffect(() => { send("faMine"); }, []);
  useEffect(() => {
    if (!answer) return;
    const coins = answer.fa ? answer.coins : answer.total;
    if (typeof coins === "number" && Array.isArray(answer.costs)) setMine({ coins, income: answer.income || 0, owned: answer.owned || [0, 0, 0, 0, 0], costs: answer.costs, at: Date.now() });
  }, [answer]);
  const coins = Math.floor(mine.coins + mine.income * ((Date.now() - mine.at) / 1000));
  const feedback = answer && typeof answer.correct === "boolean" ? answer : null;
  return (
    <section className="qg qg-player fa-player">
      <header className="qg-top">
        <Pill tone="gold"><Coins size={14} /> {fmt(coins)}</Pill>
        <Pill tone="good"><Zap size={14} /> +{fmt(mine.income)}/s</Pill>
        {st && <Pill><Timer size={14} /> <Clock st={st} /></Pill>}
      </header>
      <div className="fa-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "answer"} className={tab === "answer" ? "on" : ""} onClick={() => setTab("answer")}>Answer</button>
        <button role="tab" aria-selected={tab === "shop"} className={tab === "shop" ? "on" : ""} onClick={() => setTab("shop")}>Shop {MACHINES.some((_, i) => coins >= mine.costs[i]) ? <i className="fa-dot" /> : null}</button>
      </div>
      {tab === "shop" ? (
        <div className="fa-shop">
          {MACHINES.map((machine, index) => {
            const price = mine.costs[index], can = coins >= price;
            return (
              <button key={machine.name} className={`fa-item ${can ? "can" : ""}`} disabled={!can} onClick={() => send("faBuy", { machine: index })}>
                <span><b>{machine.name}</b><small>+{machine.rate} coins/s · you own {mine.owned[index] || 0}</small></span>
                <strong><Coins size={13} /> {fmt(price)}</strong>
              </button>
            );
          })}
        </div>
      ) : feedback ? (
        <div className="tr-result">
          <h1 className={`qg-big ${feedback.correct ? "is-good" : "is-bad"}`}>{feedback.correct ? `+${feedback.coins} coins!` : "Not quite!"}</h1>
          {!feedback.correct && <p className="qg-hint">The answer was <b>{question?.choices?.[feedback.correctIndex]}</b></p>}
        </div>
      ) : question ? (
        <>
          <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
          <AnswerGrid choices={question.choices || []} onPick={(choice) => send("answer", { choice })} />
        </>
      ) : <div className="live-center-card"><div className="live-spinner" /><h1>Getting your question…</h1></div>}
    </section>
  );
}
