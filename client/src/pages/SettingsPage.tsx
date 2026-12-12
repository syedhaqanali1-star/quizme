import type { ReactNode } from "react";
import { LogOut, Moon, Sun } from "lucide-react";
import type { User } from "../types";

type Props = {
  user: User;
  dark: boolean;
  onThemeChange: (dark: boolean) => void;
  onSignOut: () => void;
  children?: ReactNode;
};

export function SettingsPage({ user, dark, onThemeChange, onSignOut, children }: Props) {
  return (
    <>
      <section className="settings-page-heading">
        <div><span className="eyebrow">YOUR ACCOUNT</span><h1>Settings</h1><p className="muted">Manage your Quizme experience.</p></div>
      </section>
      <div className="settings-layout">
        <section className="panel settings-section">
          <h3>Appearance</h3><p className="muted">Choose the look that feels right for you.</p>
          <button className="setting-row" onClick={() => onThemeChange(false)}><span className="setting-icon"><Sun/></span><span><b>Light theme</b><small>Bright, calm, and focused.</small></span><span className={`radio-dot ${!dark ? "on" : ""}`}/></button>
          <button className="setting-row" onClick={() => onThemeChange(true)}><span className="setting-icon"><Moon/></span><span><b>Dark theme</b><small>Easy on the eyes in low light.</small></span><span className={`radio-dot ${dark ? "on" : ""}`}/></button>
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
