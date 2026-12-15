import { useEffect, useRef } from "react";
import { Eye, Ghost, ListChecks, MessageCircle, Pause, Play, Search, Siren, Skull, Vote, X } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, TimerRing, fmt, useNow } from "./shared";

type CommonProps = {
  data: any;
  question: any;
  players: any[];
  leaderboard: any[];
  pin: string;
  messages: any[];
  send: (type: string, extra?: any) => void;
};

function useSeconds(endsAt?: number | null, paused?: boolean) {
  const now = useNow(250);
  if (paused || !endsAt) return null;
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

const PHASE_LABELS: Record<string, string> = {
  roleReveal: "Roles assigned",
  question: "Question",
  reveal: "Answer reveal",
  talk: "Meeting · discussion",
  vote: "Meeting · voting",
  ejection: "Vote result",
};

function TaskBar({ data, big }: { data: any; big?: boolean }) {
  const done = data.tasksDone || 0, goal = Math.max(1, data.tasksGoal || 1);
  const pct = Math.min(100, (done / goal) * 100);
  return (
    <div className={`qg-taskbar ${big ? "is-big" : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={done} aria-label="Crew tasks">
      <span className="qg-taskbar-label"><ListChecks size={big ? 18 : 14} /> Crew tasks <b>{done}/{goal}</b></span>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

function Ejection({ question, data }: { question: any; data: any }) {
  const ejected = question?.ejected;
  return (
    <section className={`qg-eject ${ejected?.role === "imposter" ? "is-imposter" : ""}`}>
      <span className="eyebrow">VOTE RESULT</span>
      <h2>{ejected ? `${ejected.nickname} was ejected` : question?.tied ? "It's a tie — no one was ejected" : "No one was ejected"}</h2>
      {ejected && <p className="qg-eject-role">{ejected.role === "imposter" ? "☠ They were an Imposter" : "✦ They were a Crewmate"}</p>}
      {(question?.tally?.length > 0 || question?.skips > 0) && (
        <div className="qg-tally">
          {(question.tally || []).map((entry: any) => <span key={entry.id}>{entry.nickname}<b>{entry.votes}</b></span>)}
          {question.skips > 0 && <span>Skipped<b>{question.skips}</b></span>}
        </div>
      )}
      <strong>{question?.impostorsRemaining ?? data.impostorsRemaining ?? "–"} imposter{(question?.impostorsRemaining ?? data.impostorsRemaining) === 1 ? "" : "s"} remain</strong>
      {question?.winner && <p className="qg-eject-win">{question.winner === "crewmates" ? "Crewmates win!" : "Imposters win!"}</p>}
    </section>
  );
}

/* ----------------------------------------------------------------- HOST --- */
export function AmongHost({ data, question, players, leaderboard, pin, messages, send }: CommonProps) {
  const paused = data.status === "paused";
  const phase: string = data.amongPhase || "question";
  const seconds = useSeconds(data.phaseEndsAt, paused);
  const alive = players.filter((player) => player.alive !== false);
  const answered = alive.filter((player) => player.hasAnswered).length;
  const meetingTotal = 60;

  return (
    <section className="qg qg-host qg-among-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill>{paused ? "Paused" : PHASE_LABELS[phase] || "In progress"}</Pill>
        <Pill tone="bad"><Skull size={14} /> {data.impostorsRemaining ?? "–"} imposters left</Pill>
        <Pill><Siren size={14} /> {data.meetingsRemaining ?? 3} meetings left</Pill>
        {seconds != null && <Pill tone="good"><b>{seconds}s</b></Pill>}
      </header>
      <TaskBar data={data} big />

      {paused && <div className="qg-paused"><Pause size={22} /> Game paused — players are waiting.</div>}

      {phase === "roleReveal" && <div className="qg-stage"><h1 className="qg-big">Roles are secret</h1><p className="qg-hint">Everyone is checking their role on their own device. {data.impostorsRemaining} imposter{data.impostorsRemaining === 1 ? "" : "s"} hide among the crew.</p></div>}

      {phase === "question" && question?.prompt && (
        <>
          <div className="qg-prompt-card"><h1>{question.prompt}</h1></div>
          <div className="qg-stage qg-stage-row">
            <TimerRing seconds={seconds} total={data.questionDurationSeconds || 20} label="seconds" />
            <div className="qg-bigstat"><strong>{answered}/{alive.length}</strong><span>answered</span></div>
          </div>
          <AnswerGrid choices={question.choices || []} />
        </>
      )}

      {phase === "reveal" && question?.prompt && (
        <>
          <div className="qg-prompt-card"><h1>{question.prompt}</h1></div>
          <AnswerGrid choices={question.choices || []} correctIndex={question.correctIndex} />
          <div className="qg-count-row"><Pill tone="good">{question.counts?.correct || 0} correct</Pill><Pill tone="bad">{question.counts?.incorrect || 0} incorrect</Pill><Pill>{question.counts?.unanswered || 0} no answer</Pill></div>
          {question.eliminated?.length > 0 && <div className="qg-body-alert"><Skull size={18} /> {question.eliminated.join(", ")} {question.eliminated.length === 1 ? "was" : "were"} eliminated!</div>}
        </>
      )}

      {(phase === "talk" || phase === "vote") && (
        <div className="qg-meeting">
          <div className="qg-meeting-head"><Siren size={20} /><div><span className="eyebrow">{data.bodyFound ? "BODY REPORTED" : "EMERGENCY MEETING"}</span><h2>{data.meetingCallBy || "Meeting"}</h2></div><TimerRing seconds={seconds} total={phase === "talk" ? 45 : 30} /></div>
          {phase === "talk" ? <ChatLog messages={messages} /> : <p className="qg-hint">Voting is open — {data.votesCast || 0}/{data.eligibleVoters ?? alive.length} votes cast.</p>}
        </div>
      )}

      {phase === "ejection" && <Ejection question={question} data={data} />}

      <div className="qg-roster">
        {leaderboard.map((player: any) => (
          <article key={player.id} className={`qg-roster-card ${player.alive === false ? "is-ghost" : ""}`}>
            <GameAvatar player={player} size={38} />
            <div><b>{player.nickname}</b><small>{player.alive === false ? "Ghost" : "Alive"}</small></div>
            <strong>{fmt(player.score)}⚡</strong>
          </article>
        ))}
      </div>

      <footer className="qg-footer">
        <button className="btn secondary" onClick={() => send(paused ? "resumeAmong" : "pauseAmong")}>{paused ? <><Play size={16} /> Resume game</> : <><Pause size={16} /> Pause game</>}</button>
        <small className="muted">{meetingTotal ? "Crew wins by finishing tasks or ejecting every imposter." : ""}</small>
        <button className="btn secondary" onClick={() => send("endGame")}><X size={16} /> End game</button>
      </footer>
    </section>
  );
}

function ChatLog({ messages }: { messages: any[] }) {
  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages.length]);
  return (
    <div className="qg-chat-log" aria-live="polite">
      {messages.length ? messages.map((message) => <p key={message.id}><b>{message.nickname}</b> {message.text}</p>) : <p className="muted">Nobody has said anything yet.</p>}
      <div ref={endRef} />
    </div>
  );
}

/* --------------------------------------------------------------- PLAYER --- */
type PlayerProps = CommonProps & {
  answer: any;
  score: number;
  nickname: string;
  playerId: string;
  role: "crewmate" | "imposter" | null;
  intel: any;
  notice: string;
  draft: string;
  setDraft: (value: string) => void;
  onDismissIntel: () => void;
};

export function AmongPlayer({ data, question, players, messages, answer, score, nickname, playerId, role, intel, notice, draft, setDraft, send, onDismissIntel }: PlayerProps) {
  const paused = data.status === "paused";
  const phase: string = data.amongPhase || "question";
  const seconds = useSeconds(data.phaseEndsAt, paused);
  const me = players.find((player) => player.id === playerId);
  const ghost = me?.alive === false;
  const isImposter = role === "imposter";
  const teammates: string[] = intel?.signal === "teammates" ? intel.names || [] : [];
  const meetingsLeft = data.meetingsRemaining ?? 3;
  const alive = players.filter((player) => player.alive !== false);

  const roleCard = role ? (
    <div className={`qg-role-chip ${role}`}>{isImposter ? <Skull size={14} /> : <Eye size={14} />}{isImposter ? "Imposter" : "Crewmate"}{ghost && " · Ghost"}</div>
  ) : null;

  const header = (
    <header className="qg-top">
      {roleCard}
      <Pill tone="gold">⚡ {fmt(score)} power</Pill>
      {seconds != null && <Pill>{seconds}s</Pill>}
    </header>
  );

  if (!role) {
    return <section className="qg qg-player qg-center"><div className="qg-spinner" /><h1 className="qg-big">Joining the game…</h1><p className="qg-hint">Your secret role will appear in a moment.</p></section>;
  }

  if (phase === "roleReveal") {
    return (
      <section className={`qg qg-player qg-center qg-role-reveal ${role}`}>
        <span className="eyebrow">YOUR SECRET ROLE</span>
        <div className="qg-role-icon">{isImposter ? "☠" : "✦"}</div>
        <h1 className="qg-big">{isImposter ? "You are an IMPOSTER" : "You are a CREWMATE"}</h1>
        <p className="qg-hint">
          {isImposter
            ? `Blend in. Answer questions to build power, then eliminate crewmates (5 power) before they finish their tasks.${teammates.length ? ` Your partner${teammates.length > 1 ? "s" : ""}: ${teammates.join(", ")}.` : ""}`
            : "Answer questions correctly to finish the crew's tasks. Spot the imposters, call meetings and vote them out."}
        </p>
        {seconds != null && <p className="qg-hint">Starting in {seconds}…</p>}
      </section>
    );
  }

  const body = (() => {
    if (phase === "question") {
      const answered = Boolean(answer && answer.correct !== undefined);
      return (
        <>
          <TaskBar data={data} />
          {ghost && <div className="qg-ghost-banner"><Ghost size={16} /> You're a ghost. {role === "crewmate" ? "Keep answering — correct answers still finish the crew's tasks!" : "You can't act, but you can watch."}</div>}
          <div className="qg-prompt-card is-small"><h1>{question?.prompt}</h1></div>
          {answered ? (
            <div className={`qg-feedback ${answer.correct ? "is-right" : "is-wrong"}`}>
              {answer.correct ? (answer.task ? "Correct! +1 crew task" : ghost ? "Correct!" : "Correct! +1 power") : ghost ? "Not quite." : "Incorrect. −1 power"}
              <small>Waiting for the round to finish…</small>
            </div>
          ) : (
            <AnswerGrid choices={question?.choices || []} disabled={paused} onPick={(choice) => send("answer", { choice })} />
          )}
          {notice && <div className="qg-alert is-bad"><Skull size={16} /> {notice}</div>}
          {intel && intel.signal !== "teammates" && (
            <div className={`qg-intel signal-${intel.signal}`}><div><span className="eyebrow">INVESTIGATION · {intel.targetName}</span><p>{intel.text}</p></div><button type="button" className="text-button" onClick={onDismissIntel}>Dismiss</button></div>
          )}
          {!ghost && (
            <div className="qg-actions">
              <button type="button" className="btn secondary" disabled={score < 10 || (data.meetingsUsed || 0) >= 3 || paused} onClick={() => send("callMeeting")}><Siren size={15} /> Call meeting · 10⚡ <small>({meetingsLeft} left)</small></button>
            </div>
          )}
          <div className="qg-people">
            <h3>Players <small>{alive.length} alive</small></h3>
            {players.map((player) => {
              const mine = player.id === playerId;
              const partner = teammates.includes(player.nickname);
              const dead = player.alive === false;
              return (
                <div key={player.id} className={`qg-person ${dead ? "is-ghost" : ""}`}>
                  <GameAvatar player={player} size={32} />
                  <span className="qg-person-name">{player.nickname}{mine ? " (you)" : ""}{partner && <em className="qg-partner">☠ partner</em>}{dead && <em>ghost</em>}</span>
                  {!ghost && !dead && !mine && phase === "question" && (
                    <span className="qg-person-actions">
                      <button type="button" className="btn secondary" disabled={score < 3 || paused} onClick={() => send("investigate", { targetId: player.id })}><Search size={13} /> 3⚡</button>
                      {isImposter && !partner && <button type="button" className="btn danger" disabled={score < 5 || paused} onClick={() => send("eliminate", { targetId: player.id })}><Skull size={13} /> 5⚡</button>}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </>
      );
    }

    if (phase === "reveal") {
      const gained = answer?.correct === true;
      return (
        <>
          <TaskBar data={data} />
          <div className="qg-prompt-card is-small"><h1>{question?.prompt}</h1></div>
          <AnswerGrid choices={question?.choices || []} correctIndex={question?.correctIndex} compact />
          <p className="qg-hint">{answer?.correct === undefined || answer?.correct === null ? "No answer this round." : gained ? (answer.task ? "You got it — +1 crew task!" : "You got it!") : "Not quite."}</p>
          {question?.eliminated?.length > 0 && <div className="qg-body-alert"><Skull size={18} /> {question.eliminated.join(", ")} {question.eliminated.length === 1 ? "was" : "were"} eliminated!{question.eliminated.includes(nickname) && " You are now a ghost."}</div>}
        </>
      );
    }

    if (phase === "talk") {
      return (
        <div className="qg-meeting">
          <div className="qg-meeting-head"><Siren size={20} /><div><span className="eyebrow">{data.bodyFound ? "BODY REPORTED" : "EMERGENCY MEETING"}</span><h2>{data.meetingCallBy}</h2></div></div>
          <ChatLog messages={messages} />
          {ghost ? <p className="qg-hint"><Ghost size={14} /> Ghosts can listen but not talk.</p> : (
            <form className="qg-chat-form" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) { send("amongChat", { text: draft.trim() }); setDraft(""); } }}>
              <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={240} placeholder="Say what you noticed…" aria-label="Meeting message" />
              <button className="btn primary" disabled={!draft.trim()}><MessageCircle size={16} /> Send</button>
            </form>
          )}
          <p className="qg-hint">Voting starts when the timer ends.</p>
        </div>
      );
    }

    if (phase === "vote") {
      const voted = Boolean(answer?.voted);
      return (
        <div className="qg-meeting">
          <div className="qg-meeting-head"><Vote size={20} /><div><span className="eyebrow">VOTING</span><h2>Who should be ejected?</h2></div></div>
          {ghost ? <p className="qg-hint"><Ghost size={14} /> Ghosts can't vote.</p> : (
            <>
              <div className="qg-vote-grid">
                {alive.filter((player) => player.id !== playerId).map((player) => (
                  <button key={player.id} type="button" className="qg-vote-card" disabled={voted || paused} onClick={() => send("amongVote", { targetId: player.id })}>
                    <GameAvatar player={player} size={44} /><b>{player.nickname}</b>{teammates.includes(player.nickname) && <small>☠ partner</small>}
                  </button>
                ))}
              </div>
              <button type="button" className="btn secondary" disabled={voted || paused} onClick={() => send("amongVote", { targetId: null })}>Skip vote</button>
              {voted && <p className="qg-feedback is-right">Vote submitted!</p>}
            </>
          )}
        </div>
      );
    }

    if (phase === "ejection") return <Ejection question={question} data={data} />;
    return <div className="qg-center"><div className="qg-spinner" /></div>;
  })();

  return (
    <section className={`qg qg-player qg-among-player ${ghost ? "is-ghost-view" : ""}`}>
      {header}
      {teammates.length > 0 && <div className="qg-partner-bar"><Skull size={14} /> Fellow imposter{teammates.length > 1 ? "s" : ""}: <b>{teammates.join(", ")}</b></div>}
      {paused && <div className="qg-paused"><Pause size={20} /> Paused by the host</div>}
      {body}
    </section>
  );
}
