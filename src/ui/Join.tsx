import { useState } from "react";
import { normCode, store } from "../lib/store";
import { useLoad } from "./common";
import SignIn from "./SignIn";

export const PENDING_INVITE = "twe-invite-code";
export const rememberInvite = (code: string) => { try { localStorage.setItem(PENDING_INVITE, normCode(code)); } catch { /* private mode */ } };
export const pendingInvite = () => { try { return localStorage.getItem(PENDING_INVITE); } catch { return null; } };
export const forgetInvite = () => { try { localStorage.removeItem(PENDING_INVITE); } catch { /* ignore */ } };

/** Signed-out page an invite link opens: /join?code=ABCD-EFGH */
export default function Join() {
  const code = normCode(new URLSearchParams(location.search).get("code") || "");
  // null while loading; { invite: null } once we know the link is no longer valid
  const { data: found, error, reload } = useLoad(async () => ({ invite: code ? await store.previewInvite(code) : null }), [code]);
  const data = found?.invite;
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shownEmail = email || data?.email || "";

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const em = shownEmail.trim();
    setBusy(true); setErr(null);
    try {
      rememberInvite(code);
      await store.demoJoin!(code, em);
    } catch (x: any) { setErr(x?.message || String(x)); } finally { setBusy(false); }
  };

  return (
    <div className="joinpage">
      <div className="stack" style={{ width: "100%", maxWidth: 380 }}>
        <img src="/icons/logo.png" alt="Train With Euro" className="joinlogo" />
        {!code || (found && !data) ? (
          <>
            <h1 className="center" style={{ fontSize: 28 }}>Invite not found</h1>
            <p className="center" style={{ color: "#bdb9b1" }}>This invite link isn't valid anymore. Ask Euro for a new one.</p>
            <a className="btn block" href="/" style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff", textDecoration: "none" }}>Apply for coaching</a>
          </>
        ) : error ? (
          <>
            <h1 className="center" style={{ fontSize: 28 }}>Couldn't open your invite</h1>
            <p className="center" style={{ color: "#bdb9b1" }}>Check your connection and try again. If it keeps happening, message Euro or email <a href="mailto:coach@trainwitheuro.app" style={{ color: "#fff" }}>coach@trainwitheuro.app</a>.</p>
            <button className="btn block paperbtn" onClick={reload}>Try again</button>
          </>
        ) : !data ? (
          <p className="center">Loading…</p>
        ) : (
          <>
            <h1 className="center" style={{ fontSize: 30 }}>{data.name ? `Hi ${data.name.split(" ")[0]}` : "You're invited"}</h1>
            <p className="center" style={{ color: "#bdb9b1", marginTop: 4 }}>Euro invited you to Train With Euro. Join Range Gang.</p>
            <div style={{ marginTop: 20 }}>
              {store.mode === "demo" ? (
                <form onSubmit={go} className="stack">
                  <label className="f" style={{ color: "#fff" }}>Your email
                    <input type="email" required value={shownEmail} onChange={e => setEmail(e.target.value)} placeholder="you@email.com" style={{ color: "var(--ink)" }} />
                  </label>
                  <button className="btn block" disabled={busy} style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff" }}>{busy ? "One moment…" : "Join (demo)"}</button>
                  {err && <p className="small" style={{ color: "#ffb4ab" }}>{err}</p>}
                </form>
              ) : (
                <SignIn path={`/join?code=${code}`} defaultEmail={data.email || ""} emailLabel="Your email" sendLabel="Email me a sign-in link"
                  beforeLeave={() => rememberInvite(code)} beforeEmail={em => store.setInviteEmail(code, em)} />
              )}
              <p className="small center" style={{ color: "#bdb9b1", marginTop: 14 }}>No password needed.</p>
            </div>
          </>
        )}
        <p className="small center" style={{ color: "#8d8a84" }}>Invite code {code || "—"}</p>
      </div>
    </div>
  );
}
