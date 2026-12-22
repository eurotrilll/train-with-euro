import { useState } from "react";
import { Link } from "react-router-dom";
import type { Profile } from "../lib/types";
import { store } from "../lib/store";
import { isInstalled } from "../lib/push";
import NotificationSettings from "./NotifyCard";
import SignInSetup from "./coach/SignInSetup";
import { CalendlySetup } from "./Sessions";
import PaySetup from "./coach/PaySetup";
import { downloadJson, exportClientData, exportFileName } from "../lib/export";

/** Settings for coach and clients alike: notifications, account, installing the app. */
export default function Settings({ me, onSignOut, onRenamed }: { me: Profile; onSignOut: () => void; onRenamed: (p: Profile) => void }) {
  const who = me.role === "coach" ? "coach" : "client";
  const [name, setName] = useState(me.name);
  const [saved, setSaved] = useState<string | null>(null);
  const installed = typeof window !== "undefined" && isInstalled();
  const iphone = typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
  return (
    <div>
      <div className="hero">
        {who === "client" && <Link to="/" className="link">← Back</Link>}
        <h1 style={{ marginTop: who === "client" ? 12 : 0 }}>Settings</h1>
      </div>
      <div className="stack">
        <section className="card flat">
          <h3>Notifications</h3>
          <div style={{ marginTop: 8 }}><NotificationSettings who={who} /></div>
        </section>

        <section className="card flat stack">
          <h3>Account</h3>
          <label className="f">Name
            <div className="row">
              <input type="text" className="grow" style={{ width: "auto" }} value={name} onChange={e => { setName(e.target.value); setSaved(null); }} autoComplete="name" />
              <button className="btn small" disabled={!name.trim() || name.trim() === me.name} onClick={async () => {
                const p = { ...me, name: name.trim() };
                await store.updateProfile(p); onRenamed(p); setSaved("Saved");
              }}>Save</button>
            </div>
          </label>
          {saved && <span className="small" role="status">{saved}</span>}
          {me.email && <p className="small mute" style={{ margin: 0 }}>Signed in as {me.email}</p>}
          <button className="btn ghost small" style={{ alignSelf: "flex-start" }} onClick={onSignOut}>Sign out</button>
        </section>

        {who === "client" && (
          <section className="card flat stack">
            <h3>Your data</h3>
            <p className="small mute" style={{ margin: 0 }}>A copy of everything the app holds about you: your program, every workout you logged, check-ins and more.</p>
            <button className="btn ghost small" style={{ alignSelf: "flex-start" }} onClick={async () => downloadJson(exportFileName(me.name), await exportClientData(me.id))}>Download my data</button>
            <p className="small mute" style={{ margin: 0 }}>To delete your account and everything in it, email <a href="mailto:coach@trainwitheuro.app">coach@trainwitheuro.app</a>.</p>
          </section>
        )}

        {who === "coach" && <PaySetup />}
        {who === "coach" && <CalendlySetup />}
        {who === "coach" && <SignInSetup />}

        <section className="card flat">
          <h3>App on your phone</h3>
          <p className="small" style={{ margin: "6px 0 0" }}>
            {installed ? "Installed: you're using the home-screen app." : iphone
              ? "In Safari, tap Share, then Add to Home Screen. Open Train With Euro from there: it opens full screen, works without signal and can send notifications."
              : "In Chrome, open the ⋮ menu, then Install app (or Add to Home screen). It opens full screen and works without signal."}
          </p>
        </section>
        <p className="small mute center"><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a></p>
      </div>
    </div>
  );
}
