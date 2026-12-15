import { Flame, Play, SkipForward, TrendingUp, Trophy } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, TimerRing, fmt, useCountUp, useNow } from "./shared";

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
  send: (type: string, extra?: any) => void;
};

function useSeconds(endsAt?: number | null) {
  const now = useNow(200);
  return endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : null;
}

export function ClassroomHost({ data, question, leaderboard, players, pin, send }: Props) {
  const total = question.total || data.totalQuestions || 0;
  const duration = data.questionDurationSeconds || 20;
  const seconds = useSeconds(question.phaseEndsAt);
  const phase = question.phase;
  const answered = players.filter((player) => player.answer).length;
  const reveal = data.classReveal;
  const last = question.index + 1 >= total;
  const startsIn = question.startsAt ? Math.max(0, Math.ceil((question.startsAt - Date.now()) / 1000)) : 0;

  return (
    <section className="qg qg-host qg-class-host">
      <header className="qg-top">
        <Pill>Question {question.index + 1} of {total}</Pill>
        <Pill tone="neutral">Game PIN <b>{pin}</b></Pill>
        {phase === "question" && <Pill tone="good">{answered} / {players.length} answered</Pill>}
      </header>

      <div className="qg-prompt-card"><h1>{question.prompt}</h1></div>

      {phase === "preview" && (
        <>
          <div className="qg-stage qg-stage-row">
            <TimerRing seconds={seconds} total={5} label="ready" />
            <div className="qg-bigstat"><strong>{seconds ?? 5}</strong><span>answers appear in</span></div>
            <button className="btn secondary" onClick={() => send("skipPreview")}><SkipForward size={16} /> Show answers now</button>
          </div>
          <AnswerGrid choices={["• • •", "• • •", "• • •", "• • •"]} />
        </>
      )}

      {phase === "question" && (
        <>
          <div className="qg-stage qg-stage-row">
            <TimerRing seconds={startsIn > 0 ? duration : seconds} total={duration} label="seconds" />
            <div className="qg-bigstat"><strong>{answered}</strong><span>answers in</span></div>
            <button className="btn primary" disabled={startsIn > 0} onClick={() => send("skipQuestion")}><Play size={16} /> Reveal answer</button>
          </div>
          <AnswerGrid choices={question.choices || []} />
        </>
      )}

      {phase === "reveal" && (
        <div className="qg-reveal-layout">
          <div className="qg-reveal-main">
            <AnswerGrid choices={question.choices || []} correctIndex={question.correctIndex} counts={reveal?.choiceCounts || [0, 0, 0, 0]} />
            <div className="qg-count-row">
              <Pill tone="good">{reveal?.correctCount || 0} correct</Pill>
              <Pill tone="bad">{reveal?.wrongCount || 0} incorrect</Pill>
              <Pill>{reveal?.unansweredCount || 0} no answer</Pill>
            </div>
          </div>
          <aside className="qg-scoreboard">
            <h2><Trophy size={18} /> Top 5</h2>
            {leaderboard.slice(0, 5).map((player, index) => (
              <div className="qg-score-row" key={player.id || player.nickname}>
                <b className="qg-rank">{index + 1}</b>
                <GameAvatar player={player} size={32} />
                <span className="qg-score-name">{player.nickname}</span>
                <strong>{fmt(player.score)}</strong>
              </div>
            ))}
            {!leaderboard.length && <p className="muted">Scores appear here.</p>}
          </aside>
        </div>
      )}

      {phase === "reveal" && (
        <footer className="qg-footer">
          <span className="muted">Next {last ? "step" : "question"} in {seconds ?? 0}s</span>
          <button className="btn primary" onClick={() => send("nextQuestion")}>{last ? "Final results" : "Next question"}</button>
        </footer>
      )}
    </section>
  );
}

export function ClassroomPlayer({ data, question, answer, score, nickname, send }: Props) {
  const total = question.total || data.totalQuestions || 0;
  const duration = data.questionDurationSeconds || 20;
  const seconds = useSeconds(question.phaseEndsAt);
  const phase = question.phase;
  const animatedScore = useCountUp(score);
  const startsIn = question.startsAt ? Math.max(0, Math.ceil((question.startsAt - Date.now()) / 1000)) : 0;

  if (phase === "preview") {
    return (
      <section className="qg qg-player qg-center">
        <Pill>Question {question.index + 1} of {total}</Pill>
        <TimerRing seconds={seconds} total={5} label="ready" />
        <h1 className="qg-big">Get ready, {nickname}!</h1>
        <p className="qg-hint">Look up at the main screen — the question is coming.</p>
      </section>
    );
  }

  if (phase === "question") {
    const picked = answer?.submitted;
    return (
      <section className="qg qg-player">
        <header className="qg-top">
          <Pill>{question.index + 1} / {total}</Pill>
          <TimerRing seconds={startsIn > 0 ? duration : seconds} total={duration} />
          <Pill tone="gold">{fmt(animatedScore)} pts</Pill>
        </header>
        <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
        {picked ? (
          <div className="qg-locked"><div className="qg-spinner" /><h2>Answer locked in</h2><p>Waiting for everyone else…</p></div>
        ) : (
          <AnswerGrid choices={question.choices || []} disabled={startsIn > 0} onPick={(choice) => send("answer", { choice, questionIndex: question.index, questionVersion: question.questionVersion })} />
        )}
        {startsIn > 0 && !picked && <p className="qg-hint">Answers unlock in {startsIn}…</p>}
      </section>
    );
  }

  // reveal
  const result = answer || {};
  const noAnswer = result.selectedText === "No answer";
  const correct = Boolean(result.correct);
  return (
    <section className={`qg qg-player qg-result ${correct ? "is-right" : "is-wrong"}`}>
      <Pill>{question.index + 1} / {total}</Pill>
      <div className="qg-result-icon">{correct ? "✓" : noAnswer ? "⏱" : "✕"}</div>
      <h1 className="qg-big">{correct ? "Correct!" : noAnswer ? "Time's up" : "Not quite"}</h1>
      {correct && (
        <div className="qg-points">
          <strong>+{fmt(result.points)}</strong>
          {result.streakBonus > 0 && <span><Flame size={15} /> {result.streak} in a row · +{result.streakBonus} bonus</span>}
        </div>
      )}
      {!correct && <p className="qg-hint">Correct answer: <b>{question.choices?.[question.correctIndex]}</b></p>}
      <div className="qg-rank-card">
        <span className="qg-rank-num">#{result.rank || "–"}</span>
        <div>
          <b>{fmt(result.totalScore ?? score)} points</b>
          <small>
            {result.rank === 1 ? "You're in the lead!" : result.behindName ? `${fmt(result.behindBy)} behind ${result.behindName}` : "Keep going"}
            {result.rankChange > 0 && <> · <TrendingUp size={13} /> up {result.rankChange}</>}
          </small>
        </div>
      </div>
      <p className="qg-hint">Next question coming up…</p>
    </section>
  );
}
