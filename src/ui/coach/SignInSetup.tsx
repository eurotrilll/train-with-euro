import { useState } from "react";
import { store } from "../../lib/store";
import { makeAppleSecret } from "../../lib/apple";
import { fmtDate } from "../../lib/util";
import { useLoad } from "../common";

const CALLBACK = (() => {
  const u = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  return u ? `${u.replace(/\/$/, "")}/auth/v1/callback` : "https://YOUR-PROJECT.supabase.co/auth/v1/callback";
})();
const SUPA_HOST = CALLBACK.replace(/^https:\/\//, "").split("/")[0];

/** Coach settings: which sign-in buttons clients see, and the Apple secret maker. */
export default function SignInSetup() {
  const { data: on } = useLoad(() => store.authProviders(), []);
  const [open, setOpen] = useState(false);
  return (
    <section className="card flat stack">
      <div className="row">
        <h3 className="grow">Sign-in options</h3>
        <button className="link" onClick={() => setOpen(!open)}>{open ? "Hide" : "Set up"}</button>
      </div>
      <p className="small" style={{ margin: 0 }}>
        Email link and code: <b>on</b> · Google: <b>{on ? (on.google ? "on" : "off") : "…"}</b> · Apple: <b>{on ? (on.apple ? "on" : "off") : "…"}</b>
      </p>
      <p className="small mute" style={{ margin: 0 }}>A button shows on the sign-in page as soon as it's switched on in Supabase.</p>
      {open && <AppleSetup />}
    </section>
  );
}

function Copyable({ label, v }: { label: string; v: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="stack" style={{ marginTop: 6 }}>
      <div className="row"><span className="small grow"><b>{label}</b></span>
        <button className="btn ghost small" onClick={async () => { try { await navigator.clipboard.writeText(v); setDone(true); } catch { setDone(false); } }}>{done ? "Copied ✓" : "Copy"}</button></div>
      <input type="text" readOnly value={v} onFocus={e => e.target.select()} aria-label={label} style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
    </div>
  );
}

function AppleSetup() {
  const [team, setTeam] = useState(""), [keyId, setKeyId] = useState(""), [svc, setSvc] = useState("");
  const [p8, setP8] = useState<{ name: string; text: string } | null>(null);
  const [out, setOut] = useState<{ token: string; expires: Date } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const make = async () => {
    setErr(null); setOut(null);
    try { setOut(await makeAppleSecret(p8?.text || "", team.toUpperCase(), keyId.toUpperCase(), svc)); }
    catch (e: any) { setErr(e?.message || String(e)); }
  };
  return (
    <div className="stack" style={{ borderTop: "1px solid var(--soft)", paddingTop: 12 }}>
      <b>Sign in with Apple</b>
      <p className="small mute" style={{ margin: 0 }}>Needs a paid Apple Developer account. In developer.apple.com → Certificates, Identifiers &amp; Profiles:</p>
      <ol className="small" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
        <li><b>Identifiers → + → App IDs → App.</b> Description "Train With Euro", Bundle ID e.g. <code>app.trainwitheuro</code>. Tick <b>Sign in with Apple</b>. Register.</li>
        <li><b>Identifiers → + → Services IDs.</b> Description "Train With Euro web", identifier e.g. <code>app.trainwitheuro.web</code> (this is your <b>Services ID</b>). Register, open it, tick <b>Sign in with Apple → Configure</b>: Primary App ID = the one above, and paste these two:
          <Copyable label="Domains and subdomains" v={SUPA_HOST} />
          <Copyable label="Return URLs" v={CALLBACK} />
          Next, Done, Continue, Save.</li>
        <li><b>Keys → +.</b> Name "Train With Euro sign-in", tick <b>Sign in with Apple → Configure</b> → the App ID above. Register, then <b>Download</b> the .p8 file (Apple only lets you download it once) and note the <b>Key ID</b>.</li>
        <li>Your <b>Team ID</b> is top right of the Apple Developer site (or Membership details).</li>
        <li>Fill in below and tap <b>Make secret</b>. It's made in this browser; the key file isn't sent anywhere.</li>
      </ol>
      <label className="f">Team ID<input type="text" value={team} onChange={e => setTeam(e.target.value.trim())} placeholder="ABCDE12345" autoCapitalize="characters" /></label>
      <label className="f">Key ID<input type="text" value={keyId} onChange={e => setKeyId(e.target.value.trim())} placeholder="KEY1234567" autoCapitalize="characters" /></label>
      <label className="f">Services ID<input type="text" value={svc} onChange={e => setSvc(e.target.value.trim())} placeholder="app.trainwitheuro.web" autoCapitalize="none" /></label>
      <label className="btn ghost small" style={{ alignSelf: "flex-start" }}>
        {p8 ? `Key file: ${p8.name}` : "Choose the .p8 key file"}
        <input type="file" accept=".p8,text/plain" hidden onChange={async e => { const f = e.target.files?.[0]; if (f) setP8({ name: f.name, text: await f.text() }); }} />
      </label>
      <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={!team || !keyId || !svc || !p8} onClick={make}>Make secret</button>
      {err && <p className="small" role="alert" style={{ color: "var(--warn)", margin: 0 }}>{err}</p>}
      {out && (
        <div className="stack">
          <p className="small" style={{ margin: 0 }}>Now in <b>Supabase → Authentication → Sign In / Providers → Apple</b>: switch it on and paste:</p>
          <Copyable label="Client IDs" v={svc} />
          <Copyable label="Secret Key (for OAuth)" v={out.token} />
          <p className="small" style={{ margin: 0 }}>Save. The Apple button shows on the sign-in page straight away.</p>
          <p className="small" style={{ margin: 0, color: "var(--warn)" }}><b>This secret stops working on {fmtDate(out.expires, { month: "long", day: "numeric", year: "numeric" })}.</b> Apple allows 6 months at most. Before then, come back here with the same .p8 file, make a new one and paste it into Supabase. Put a reminder in your calendar now.</p>
        </div>
      )}
      <p className="small mute" style={{ margin: 0 }}>Clients who pick "Hide My Email" sign in with an Apple relay address, so match them by name (or have them join from their invite link). Keep signing in yourself with the email you always use, so your account stays the coach account.</p>
    </div>
  );
}
