import { useEffect, useState, type ReactNode } from "react";
import { Check, LogOut, Monitor, Moon, Palette, Shield, Sun, UserRound, X } from "lucide-react";
import type { User } from "../types";
import type { ThemeMode } from "../theme";

type Props = {
  user: User;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  onSignOut: () => void;
  onClose: () => void;
  children?: ReactNode;
};

export function SettingsPage({ user, theme, onThemeChange, onSignOut, onClose, children }: Props) {
  useEffect(() => {
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = oldOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const [activeSection, setActiveSection] = useState("settings-account");
  const jumpTo = (id: string) => { setActiveSection(id); document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  return (
    <div className="settings-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="settings-window" role="dialog" aria-modal="true" aria-labelledby="settings-window-title">
        <header className="settings-window-header">
          <div><span className="eyebrow">QUIZME ACCOUNT</span><h1 id="settings-window-title">Settings</h1></div>
          <button type="button" className="icon-btn settings-close" onClick={onClose} aria-label="Close settings"><X size={19}/></button>
        </header>
        <div className="settings-window-body">
          <nav className="settings-window-nav" aria-label="Settings sections">
            <button type="button" className={`settings-window-nav-item ${activeSection === "settings-account" ? "active" : ""}`} onClick={() => jumpTo("settings-account")}><span className="settings-window-nav-icon"><UserRound size={15}/></span> Account</button>
            <button type="button" className={`settings-window-nav-item ${activeSection === "settings-appearance" ? "active" : ""}`} onClick={() => jumpTo("settings-appearance")}><span className="settings-window-nav-icon"><Palette size={15}/></span> Appearance</button>
            <button type="button" className={`settings-window-nav-item ${activeSection === "settings-privacy" ? "active" : ""}`} onClick={() => jumpTo("settings-privacy")}><span className="settings-window-nav-icon"><Shield size={15}/></span> Data &amp; privacy</button>
          </nav>
          <div className="settings-window-content">
            <section id="settings-account" className="panel settings-section settings-account-section">
              <div><h3>Account</h3><p className="muted">Your account details and sign-in.</p></div>
              <div className="account-details"><div className="avatar account-photo-avatar">{user.photoURL ? <img src={user.photoURL} alt=""/> : user.name.slice(0,1).toUpperCase()}</div><div><b>{user.name}</b><p>{user.email}</p></div></div>
              <button className="btn secondary settings-signout" onClick={onSignOut}><LogOut size={16}/> Sign out</button>
            </section>
            <section id="settings-appearance" className="panel settings-section">
              <h3>Appearance</h3><p className="muted">Choose how Quizme looks on this device.</p>
              {([
                ["light", "Light", "A bright, clear study space.", Sun],
                ["dark", "Dark", "A softer look for low light.", Moon],
                ["system", "System", "Follow your device setting.", Monitor],
              ] as const).map(([value, label, description, Icon]) => (
                <button key={value} className="setting-row" aria-pressed={theme === value} onClick={() => onThemeChange(value)}>
                  <span className="setting-icon"><Icon/></span>
                  <span><b>{label}</b><small>{description}</small></span>
                  <span className={`radio-dot ${theme === value ? "on" : ""}`}>{theme === value && <Check size={11}/>}</span>
                </button>
              ))}
            </section>
            <section id="settings-privacy" className="panel settings-section"><h3>Data &amp; privacy</h3><p className="muted">Your account and saved study sets are stored on Quizme. Live rooms are temporary and expire after inactivity.</p></section>
            <div className="settings-ai-section">{children}</div>
          </div>
        </div>
      </section>
    </div>
  );
}
