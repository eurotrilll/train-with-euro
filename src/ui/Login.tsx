import { useState } from "react";
import { normCode, store } from "../lib/store";

export default function Login() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await store.sendLoginLink(email.trim()); setSent(true); }
    catch (x: any) { setErr(x?.message || String(x)); }
    finally { setBusy(false); }
  };

  return (
    <div style={{ minHeight: "100vh", background: "var(--ink)", color: "#fff", display: "grid", placeItems: "center", padding: 24 }}>
      <div style={{ width: "100%", maxWidth: 380 }} className="stack">
        <img src="/icons/logo.png" alt="Train With Euro" style={{ width: 120, height: 120, borderRadius: "50%", background: "#fff", display: "block", margin: "0 auto 8px" }} />
        <h1 className="center" style={{ fontSize: 30 }}>Train With Euro</h1>
        <p className="center" style={{ color: "#bdb9b1", marginTop: 4 }}>Join RangeGang</p>

        {store.mode === "demo" ? (
          <div className="stack" style={{ marginTop: 24 }}>
            <p className="small center" style={{ color: "#bdb9b1" }}>Demo mode. Nothing is connected yet, so try both sides of the app:</p>
            <button className="btn block" style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff" }} onClick={() => store.demoSignIn!("client")}>Open as client</button>
            <button className="btn block ghost" style={{ color: "#fff", borderColor: "#fff" }} onClick={() => store.demoSignIn!("coach")}>Open as coach</button>
          </div>
        ) : sent ? (
          <div className="card" style={{ marginTop: 24, color: "var(--ink)" }}>
            <h3>Check your email</h3>
            <p className="small">We sent a sign-in link to <b>{email}</b>. Open it on this phone.</p>
            <button className="link" onClick={() => setSent(false)}>Use a different email</button>
          </div>
        ) : (
          <form onSubmit={send} className="stack" style={{ marginTop: 24 }}>
            <label className="f" style={{ color: "#fff" }}>Email
              <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@email.com" style={{ color: "var(--ink)" }} />
            </label>
            <button className="btn block" disabled={busy} style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff" }}>{busy ? "Sending…" : "Send me a sign-in link"}</button>
            {err && <p className="small" style={{ color: "#ffb4ab" }}>{err}</p>}
          </form>
        )}
        <form className="row" style={{ marginTop: 28 }} onSubmit={e => { e.preventDefault(); if (code.trim()) location.href = `/join?code=${encodeURIComponent(normCode(code))}`; }}>
          <input type="text" aria-label="Invite code" placeholder="Invite code, e.g. 7LFN-LB6A" value={code} onChange={e => setCode(e.target.value)}
            style={{ flex: 1, width: "auto", color: "var(--ink)", textTransform: "uppercase" }} autoCapitalize="characters" autoComplete="off" />
          <button className="btn ghost small" style={{ color: "#fff", borderColor: "#fff" }} disabled={!code.trim()}>Join</button>
        </form>
      </div>
    </div>
  );
}
