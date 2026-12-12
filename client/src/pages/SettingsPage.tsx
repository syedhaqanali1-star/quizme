import type { ReactNode } from "react";
import { Check, LogOut, Monitor, Moon, Sun } from "lucide-react";
import type { User } from "../types";
import type { ThemeMode } from "../theme";

type Props = {
  user: User;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  onSignOut: () => void;
  children?: ReactNode;
};

export function SettingsPage({ user, theme, onThemeChange, onSignOut, children }: Props) {
  return (
    <>
      <section className="settings-page-heading">
        <div><span className="eyebrow">YOUR ACCOUNT</span><h1>Settings</h1><p className="muted">Manage your Quizme experience.</p></div>
      </section>
      <div className="settings-layout">
        <section className="panel settings-section">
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
        <section className="panel settings-section">
          <h3>Account</h3><p className="muted">Your account details and sign-in.</p>
          <div className="account-details"><div className="avatar account-photo-avatar">{user.photoURL ? <img src={user.photoURL} alt=""/> : user.name.slice(0,1).toUpperCase()}</div><div><b>{user.name}</b><p>{user.email}</p></div></div>
          <button className="btn secondary" onClick={onSignOut}><LogOut size={16}/> Sign out</button>
        </section>
        <section className="panel settings-section"><h3>Data &amp; privacy</h3><p className="muted">Your account and saved study sets are stored on Quizme. Live rooms are temporary and expire after inactivity.</p></section>
      </div>
      {children}
    </>
  );
}
