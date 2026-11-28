import { useState } from "react";
import { normCode, store } from "../lib/store";
import { useLoad } from "./common";

export const PENDING_INVITE = "twe-invite-code";
export const rememberInvite = (code: string) => { try { localStorage.setItem(PENDING_INVITE, normCode(code)); } catch { /* private mode */ } };
export const pendingInvite = () => { try { return localStorage.getItem(PENDING_INVITE); } catch { return null; } };
export const forgetInvite = () => { try { localStorage.removeItem(PENDING_INVITE); } catch { /* ignore */ } };

/** Signed-out page an invite link opens: /join?code=ABCD-EFGH */
export default function Join() {
  const code = normCode(new URLSearchParams(location.search).get("code") || "");
  const { data, error } = useLoad(() => (code ? store.previewInvite(code) : Promise.resolve(null)), [code]);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shownEmail = email || data?.email || "";

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const em = shownEmail.trim();
    setBusy(true); setErr(null);
    try {
      rememberInvite(code);
      if (store.mode === "demo") { await store.demoJoin!(code, em); return; }
      await store.setInviteEmail(code, em);
      await store.sendLoginLink(em, `/join?code=${code}`);
      setSent(true);
    } catch (x: any) { setErr(x?.message || String(x)); } finally { setBusy(false); }
  };

  return (
    <div className="joinpage">
      <div className="stack" style={{ width: "100%", maxWidth: 380 }}>
        <img src="/icons/logo.png" alt="Train With Euro" className="joinlogo" />
        {!code || (data === null && !error) ? (
          <>
            <h1 className="center" style={{ fontSize: 28 }}>Invite not found</h1>
            <p className="center" style={{ color: "#bdb9b1" }}>This invite link isn't valid anymore. Ask Euro for a new one.</p>
            <a className="btn block" href="/" style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff", textDecoration: "none" }}>Sign in</a>
          </>
        ) : error ? (
          <p className="center" style={{ color: "#ffb4ab" }}>{error}</p>
        ) : data === undefined || data === null ? (
          <p className="center">Loading…</p>
        ) : sent ? (
          <div className="card" style={{ color: "var(--ink)" }}>
            <h3>Check your email</h3>
            <p className="small">We sent a sign-in link to <b>{shownEmail}</b>. Tap it on this phone and you're in: your program will be waiting.</p>
            <button className="link" onClick={() => setSent(false)}>Use a different email</button>
          </div>
        ) : (
          <>
            <h1 className="center" style={{ fontSize: 30 }}>{data.name ? `Hi ${data.name.split(" ")[0]}` : "You're invited"}</h1>
            <p className="center" style={{ color: "#bdb9b1", marginTop: 4 }}>Euro invited you to Train With Euro. Join RangeGang.</p>
            <form onSubmit={go} className="stack" style={{ marginTop: 20 }}>
              <label className="f" style={{ color: "#fff" }}>Your email
                <input type="email" required autoComplete="email" value={shownEmail} onChange={e => setEmail(e.target.value)} placeholder="you@email.com" style={{ color: "var(--ink)" }} />
              </label>
              <button className="btn block" disabled={busy} style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff" }}>
                {busy ? "One moment…" : store.mode === "demo" ? "Join (demo)" : "Send my sign-in link"}
              </button>
              {err && <p className="small" style={{ color: "#ffb4ab" }}>{err}</p>}
              <p className="small center" style={{ color: "#bdb9b1" }}>No password. We email you a link each time you sign in.</p>
            </form>
          </>
        )}
        <p className="small center" style={{ color: "#8d8a84" }}>Invite code {code || "—"}</p>
      </div>
    </div>
  );
}
