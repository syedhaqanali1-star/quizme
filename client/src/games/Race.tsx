import { Flag, RotateCcw, Timer, Users } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, teamColor, useNow } from "./shared";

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
  playerId: string;
  alert: { text: string; at: number } | null;
  send: (type: string, extra?: any) => void;
};

const elapsed = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

export function RaceHost({ data, leaderboard, players, pin }: Props) {
  const now = useNow(500);
  const teams: any[] = data.teams || [];
  const total = data.totalQuestions || 0;
  const solo = (data.teamSize || 1) === 1;
  const finished = teams.filter((team) => team.raceFinished).length;
  const clock = data.raceStartedAt ? elapsed(Math.max(0, now - data.raceStartedAt)) : "0:00";

  if (data.phase === "teamReveal") {
    return (
      <section className="qg qg-host qg-race-host">
        <header className="qg-top"><Pill>Game PIN <b>{pin}</b></Pill><Pill><Users size={14} /> Teams of {data.teamSize}</Pill></header>
        <h1 className="qg-big">Meet the teams!</h1>
        <div className="qg-team-grid">
          {teams.map((team) => (
            <article key={team.id} className="qg-team-card" style={{ ["--team" as any]: teamColor(team.color) }}>
              <h2>{team.name}</h2>
              <div className="qg-team-members">{(team.memberProfiles || []).map((member: any) => <span key={member.id}><GameAvatar player={member} size={30} />{member.nickname}</span>)}</div>
            </article>
          ))}
        </div>
        <p className="qg-hint">The race starts in a moment…</p>
      </section>
    );
  }

  return (
    <section className="qg qg-host qg-race-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill><Flag size={14} /> {finished} of {teams.length} finished</Pill>
        <Pill><Timer size={14} /> <b>{clock}</b></Pill>
        <Pill>{players.length} racers</Pill>
      </header>
      <div className="qg-lanes">
        {leaderboard.map((team: any, index: number) => {
          const done = Boolean(team.raceFinished);
          const progress = total ? Math.min(100, ((team.completedQuestions || 0) / total) * 100) : 0;
          return (
            <article key={team.id} className={`qg-lane ${done ? "is-done" : ""}`} style={{ ["--team" as any]: teamColor(team.color) }}>
              <b className="qg-rank">{index + 1}</b>
              <div className="qg-lane-info">
                <strong>{team.nickname}</strong>
                {!solo && <small>{(team.members || []).join(" · ")}</small>}
              </div>
              <div className="qg-track" aria-label={`${team.completedQuestions || 0} of ${total} cards`}>
                <i style={{ width: `${progress}%` }} />
                <span className="qg-runner" style={{ left: `calc(${progress}% - 14px)` }}>{done ? "🏁" : "🏃"}</span>
                <Flag className="qg-finish-flag" size={16} />
              </div>
              <span className="qg-lane-count">{team.completedQuestions || 0}/{total}</span>
              <strong className="qg-lane-score">{done ? `${(team.finishedInMs / 1000).toFixed(1)}s` : `${fmt(team.score)} pts`}</strong>
              {(team.resets || 0) > 0 && <span className="qg-resets" title="Wrong answers set the team back"><RotateCcw size={12} /> {team.resets}</span>}
            </article>
          );
        })}
        {!teams.length && <p className="muted">Waiting for racers…</p>}
      </div>
      <p className="qg-hint">Clear every card first to win. A wrong answer sends the whole team back 5 cards!</p>
    </section>
  );
}

export function RacePlayer({ data, question, answer, score, nickname, alert, send }: Props) {
  const now = useNow(300);
  const teams: any[] = data.teams || [];
  const myTeam = teams.find((team) => team.id === question?.teamId) || teams.find((team) => (team.members || []).includes(nickname));
  const color = teamColor(myTeam?.color ?? question?.color ?? 0);
  const total = question?.total || data.totalQuestions || 0;
  const teamSize = data.teamSize || 1;
  const showAlert = alert && now - alert.at < 3200;

  if (question?.phase === "teamReveal") {
    const seconds = question.phaseEndsAt ? Math.max(0, Math.ceil((question.phaseEndsAt - now) / 1000)) : 0;
    return (
      <section className="qg qg-player qg-center qg-team-reveal" style={{ ["--team" as any]: teamColor(question.color) }}>
        <Pill><Users size={14} /> Teams formed</Pill>
        <h1 className="qg-big">You're on</h1>
        <div className="qg-team-name">{question.teamName}</div>
        <div className="qg-team-members is-big">{(question.members || []).map((name: string) => <span key={name}>{name}{name === nickname ? " (you)" : ""}</span>)}</div>
        <p className="qg-hint">Sit together and talk! Each of you sees different answers — only one teammate can see the right one.</p>
        <p className="qg-hint">Starting in {seconds}…</p>
      </section>
    );
  }

  const header = (
    <header className="qg-top qg-team-header" style={{ ["--team" as any]: color }}>
      <Pill><span className="qg-dot" /> {myTeam?.name || question?.teamName || nickname}</Pill>
      <Pill tone="gold">{fmt(score)} pts</Pill>
    </header>
  );

  if (!question) {
    return <section className="qg qg-player qg-center">{header}<div className="qg-spinner" /><h1 className="qg-big">Get ready to race…</h1><p className="qg-hint">Your first card is on its way.</p></section>;
  }

  if (question.phase === "raceTeamWait") {
    return <section className="qg qg-player qg-center">{header}<div className="qg-spinner" /><h1 className="qg-big">Teammate answering…</h1><p className="qg-hint">Your team will move to the next card together.</p></section>;
  }

  if (question.phase === "raceWait") {
    return (
      <section className="qg qg-player qg-center qg-result is-right">
        {header}
        <div className="qg-result-icon">🏁</div>
        <h1 className="qg-big">Finish line!</h1>
        <p className="qg-hint">Your team cleared every card in <b>{((answer?.finishedInMs || 0) / 1000).toFixed(1)}s</b> · {answer?.accuracy ?? 0}% accuracy</p>
        <p className="qg-hint">Waiting for the other teams…</p>
      </section>
    );
  }

  return (
    <section className="qg qg-player qg-race-player">
      {header}
      {showAlert && <div className="qg-alert is-bad" role="status"><RotateCcw size={16} /> {alert!.text}</div>}
      <div className="qg-progress-dots" aria-label={`${question.index} of ${total} cards cleared`}>
        {Array.from({ length: total }, (_, slot) => <span key={slot} className={slot < question.index ? "is-done" : slot === question.index ? "is-current" : ""}>{slot < question.index ? "✓" : slot + 1}</span>)}
      </div>
      <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
      {teamSize > 1 && <p className="qg-hint">Only one teammate can see the right answer — talk it out!</p>}
      <AnswerGrid choices={question.choices || []} disabled={Boolean(answer?.submitted)} onPick={(choice) => send("answer", { choice, questionIndex: question.index, questionVersion: question.questionVersion })} />
      {answer?.submitted && <p className="qg-hint">Answer saved — waiting for your teammate…</p>}
    </section>
  );
}
