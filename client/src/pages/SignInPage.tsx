import { useEffect, useState, type FormEvent } from "react";
import { Brain, Check, ChevronRight, Copy, Gamepad2, Layers, Users } from "lucide-react";

type Props = {
  dark: boolean;
  busy: boolean;
  error: string;
  onSignIn: (allowCreate?: boolean) => void;
  onSendPasswordReset: (email: string) => Promise<boolean>;
  onJoinLive: () => void;
  onEmailSignIn: (email: string, password: string) => void;
  onSendEmailCode: (email: string) => Promise<boolean>;
  onVerifyEmailCode: (email: string, code: string) => Promise<string | null>;
  onEmailSignUp: (email: string, password: string, verificationToken: string) => void;
};

export function SignInPage({ dark, busy, error, onSignIn, onSendPasswordReset, onJoinLive, onEmailSignIn, onSendEmailCode, onVerifyEmailCode, onEmailSignUp }: Props) {
  const query = new URLSearchParams(window.location.search);
  const [accountMode, setAccountMode] = useState<"signin" | "signup">(()=>window.location.pathname==="/signup"||query.get("signup")==="1"?"signup":"signin");
  const [signupStep, setSignupStep] = useState<"email" | "code" | "password">(()=>query.get("code")?"code":"email");
  const [email, setEmail] = useState(()=>query.get("email")||"");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState(()=>query.get("code")?.replace(/\D/g,"").slice(0,6)||"");
  const [verificationToken, setVerificationToken] = useState("");
  const [formError, setFormError] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const [resetSent, setResetSent] = useState(query.get("reset")==="complete");
  const goToMode = (mode: "signin" | "signup") => { setAccountMode(mode); setSignupStep("email"); setFormError(""); setResetSent(false); const target=mode==="signup"?"/signup":"/login"; window.history.pushState({quizme:true},"",target); };
  useEffect(()=>{const sync=()=>{setAccountMode(window.location.pathname==="/signup"?"signup":"signin");setSignupStep("email");setResetSent(new URLSearchParams(window.location.search).get("reset")==="complete")};window.addEventListener("popstate",sync);return()=>window.removeEventListener("popstate",sync)},[]);
  const requestPasswordReset = async () => { setFormError(""); if(!email.trim()){setFormError("Enter your email first.");return} if(await onSendPasswordReset(email))setResetSent(true); };
  const submitEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");
    if(accountMode==="signin"){onEmailSignIn(email,password);return}
    if(signupStep==="email"){if(await onSendEmailCode(email))setSignupStep("code");return}
    if(signupStep==="code"){const token=await onVerifyEmailCode(email,code);if(token){setVerificationToken(token);setSignupStep("password")}return}
    if(password.length<8){setFormError("Choose a password with at least 8 characters.");return}
    if(password!==confirmPassword){setFormError("Those passwords do not match.");return}
    if(verificationToken)onEmailSignUp(email,password,verificationToken);
  };
  const copyCode = async () => {try{await navigator.clipboard.writeText(code);setCopyNotice("Code copied")}catch{setCopyNotice("Select and copy the code manually.")}};

  return (
    <main className={`signin-page ${dark ? "is-dark" : ""}`}>
      <header className="signin-header">
        <a className="signin-logo" href="/login" aria-label="Quizme sign in">
          <img src="/assets/quizme-logo.png?v=7" alt="Quizme" />
          <span>Quizme</span>
        </a>
        <div className="signin-header-actions"><span className="signin-header-note">A calmer way to learn</span><div className="signin-header-buttons"><button type="button" className="signin-join-top-button" onClick={onJoinLive}>Join</button><button type="button" className="signin-signup-button" onClick={()=>goToMode(accountMode==="signup"?"signin":"signup")} disabled={busy}>{accountMode==="signup"?"Sign in":"Sign up"}</button></div></div>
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
            <h2>{accountMode==="signup"?"Create your QuizMe account":"Sign in to QuizMe"}</h2>
            <p>{accountMode==="signup"?"Create an account to save your study sets and progress.":"Save your sets and pick up where you left off."}</p>
            <p className="signin-signup-note">{accountMode==="signup"?signupStep==="email"?"Enter your email to get a verification code before choosing a password.":signupStep==="code"?`Enter the six-digit code sent to ${email}.`:"Email confirmed. Choose a password for your account.":"New to QuizMe? Sign up to create an account."}</p>
            <button type="button" className="signin-google-button" disabled={busy} onClick={()=>onSignIn(accountMode==="signup")}>
              <svg className="google-mark-svg" viewBox="0 0 48 48" role="img" aria-label="Google"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4H24v7.5h11c-.5 2.4-1.9 4.5-4 5.9l6.5 5c3.8-3.5 6.1-9 6.1-14.4z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-5l-6.5-5c-1.8 1.2-4.1 2-7 2-5.4 0-10-3.6-11.6-8.5l-6.7 5.2C8.9 39.6 16 44 24 44z"/><path fill="#FBBC05" d="M12.4 27.5c-.4-1.1-.6-2.3-.6-3.5s.2-2.4.6-3.5l-6.7-5.2C4.6 17.9 4 20.9 4 24s.6 6.1 1.7 8.7l6.7-5.2z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3l5.8-5.8C34.1 5.9 29.5 4 24 4 16 4 8.9 8.4 5.7 15.3l6.7 5.2C14 15.6 18.6 12 24 12z"/></svg>{busy ? "Connecting securely…" : accountMode==="signup" ? "Sign up with Google" : "Continue with Google"}<ChevronRight size={18}/>
            </button>
            <div className="signin-divider"><span>OR CONTINUE WITH EMAIL</span></div>
            <form className="signin-email-form" onSubmit={submitEmail}>
              <label className="signin-email-label">Email
                <input className="signin-email-input" type="email" autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)} placeholder="you@example.com" required disabled={busy||(accountMode==="signup"&&signupStep!=="email")}/>
              </label>
              {accountMode==="signin"&&<label className="signin-email-label">Password
                <input className="signin-email-input" type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} placeholder="Your password" required disabled={busy}/>
              </label>}{accountMode==="signin"&&<button type="button" className="signin-mode-toggle signin-forgot-link" onClick={()=>void requestPasswordReset()} disabled={busy}>Forgot password?</button>}
              {accountMode==="signup"&&signupStep==="code"&&<div className="signin-code-field"><label className="signin-email-label" htmlFor="signup-code">Email verification code</label><div className="signin-code-row"><input id="signup-code" className="signin-email-input signin-code-input" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value.replace(/\D/g,"").slice(0,6))} placeholder="000000" maxLength={6} required disabled={busy}/><button type="button" className="signin-copy-code" onClick={copyCode} disabled={!code}><Copy size={15}/> Copy code</button></div>{copyNotice&&<small className="signin-copy-notice">{copyNotice}</small>}</div>}
              {accountMode==="signup"&&signupStep==="password"&&<><label className="signin-email-label">Password
                <input className="signin-email-input" type="password" autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)} placeholder="At least 8 characters" minLength={8} required disabled={busy}/>
              </label><label className="signin-email-label">Confirm password
                <input className="signin-email-input" type="password" autoComplete="new-password" value={confirmPassword} onChange={event=>setConfirmPassword(event.target.value)} placeholder="Enter it again" minLength={8} required disabled={busy}/>
              </label></>}
              {resetSent&&<div className="signin-reset-notice" role="status">{new URLSearchParams(window.location.search).get("reset")==="complete"?"Your password was reset. Sign in with your new password.":"If an account uses this email, a secure reset link is on its way. Check your inbox."}</div>}
              {(formError||error)&&<div className="error-box">{formError||error}</div>}
              <button type="submit" className="signin-email-submit" disabled={busy||(accountMode==="signup"&&signupStep==="code"&&code.length!==6)}>{busy?"Please wait…":accountMode==="signin"?"Sign in with email":signupStep==="email"?"Send verification code":signupStep==="code"?"Verify email":"Create account"}<ChevronRight size={17}/></button>
            </form>
            {accountMode==="signup"&&signupStep!=="email"&&<button type="button" className="signin-mode-toggle" onClick={()=>{setFormError("");if(signupStep==="password")setSignupStep("code");else setSignupStep("email")}} disabled={busy}>{signupStep==="password"?"Back to verification code":"Change email address"}</button>}
            <button type="button" className="signin-mode-toggle" onClick={()=>goToMode(accountMode==="signup"?"signin":"signup")} disabled={busy}>{accountMode==="signup"?"Already have an account? Sign in":"New to QuizMe? Sign up"}</button>
            <div className="signin-trust"><Check size={16}/><span>Your study sets and learning progress stay with your account.</span></div>
            <small className="signin-legal">By continuing, you agree to Quizme’s <a href="/privacy">Privacy Policy</a> and <a href="/terms">Terms of Service</a>.</small>
          </div>
          <div className="signin-note"><span>✦</span><p>Bring your curiosity.<br/><b>We’ll help you build from there.</b></p></div>
        </div>
      </section>
      <footer className="signin-footer"><span>© {new Date().getFullYear()} Quizme</span><span>Learn at your pace. <b>Keep your momentum.</b></span></footer>
    </main>
  );
}
