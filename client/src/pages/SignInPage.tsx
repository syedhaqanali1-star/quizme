import { Brain, Check, ChevronRight, Gamepad2, Layers, Users } from "lucide-react";

type Props = {
  dark: boolean;
  busy: boolean;
  error: string;
  onSignIn: () => void;
  onJoinLive: () => void;
};

export function SignInPage({ dark, busy, error, onSignIn, onJoinLive }: Props) {
  return (
    <main className={`signin-page ${dark ? "is-dark" : ""}`}>
      <header className="signin-header">
        <a className="signin-logo" href="/signin" aria-label="Quizme sign in">
          <img src="/assets/quizme-logo.png" alt="Quizme" />
          <span>Quizme</span>
        </a>
        <span className="signin-header-note">A calmer way to learn</span>
      </header>
      <section className="signin-grid">
        <div className="signin-story">
          <span className="signin-kicker"><span /> YOUR NEXT BIG IDEA STARTS HERE</span>
          <h1>Make room for<br/><em>what’s next.</em></h1>
          <p className="signin-lede">A focused space to turn class notes into clear study sets, useful practice, and progress you can see.</p>
          <div className="signin-art-card" aria-hidden="true">
            <div className="signin-art-top"><span>QUIZME / STUDY SPACE</span><span>✦</span></div>
            <div className="signin-orb"><Brain size={44}/></div>
            <div className="signin-art-lines"><i/><i/><i/><i/></div>
            <div className="signin-art-caption"><b>One question at a time.</b><span>Small steps add up.</span></div>
          </div>
          <div className="signin-feature-list">
            <span><Layers size={16}/> Build your own study library</span>
            <span><Brain size={16}/> Get explanations that make sense</span>
            <span><Users size={16}/> Practice together in live games</span>
          </div>
        </div>
        <div className="signin-form-column">
          <div className="signin-form-card">
            <span className="signin-form-eyebrow">WELCOME TO QUIZME</span>
            <h2>Sign in to get started</h2>
            <p>Save your sets and pick up where you left off.</p>
            {error && <div className="error-box">{error}</div>}
            <button type="button" className="signin-google-button" disabled={busy} onClick={onSignIn}>
              <span className="google-mark">G</span>{busy ? "Connecting securely…" : "Continue with Google"}<ChevronRight size={18}/>
            </button>
            <div className="signin-divider"><span>YOUR ACCOUNT, YOUR PROGRESS</span></div>
            <div className="signin-trust"><Check size={16}/><span>Your study sets and learning progress stay with your account.</span></div>
            <button type="button" className="signin-live-button" onClick={onJoinLive}><Gamepad2 size={16}/> Join a live game without signing in</button>
            <small className="signin-legal">By continuing, you agree to Quizme’s <a href="/privacy">Privacy Policy</a> and <a href="/terms">Terms of Service</a>.</small>
          </div>
          <div className="signin-note"><span>✦</span><p>Bring your curiosity.<br/><b>We’ll help you build from there.</b></p></div>
        </div>
      </section>
      <footer className="signin-footer"><span>© {new Date().getFullYear()} Quizme</span><span>Learn at your pace. <b>Keep your momentum.</b></span></footer>
    </main>
  );
}
