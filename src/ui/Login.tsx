import { useState } from "react";
import { normCode, store } from "../lib/store";
import SignIn from "./SignIn";

export default function Login() {
  const [code, setCode] = useState("");

  return (
    <div style={{ minHeight: "100vh", background: "var(--ink)", color: "#fff", display: "grid", placeItems: "center", padding: 24 }}>
      <div style={{ width: "100%", maxWidth: 380 }} className="stack">
        <img src="/icons/logo.png" alt="Train With Euro" style={{ width: 120, height: 120, borderRadius: "50%", background: "#fff", display: "block", margin: "0 auto 8px" }} />
        <h1 className="center" style={{ fontSize: 30 }}>Train With Euro</h1>
        <p className="center" style={{ color: "#bdb9b1", marginTop: 4 }}>Join Range Gang</p>

        {store.mode === "demo" ? (
          <div className="stack" style={{ marginTop: 24 }}>
            <p className="small center" style={{ color: "#bdb9b1" }}>Demo mode. Nothing is connected yet, so try both sides of the app:</p>
            <button className="btn block" style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff" }} onClick={() => store.demoSignIn!("client")}>Open as client</button>
            <button className="btn block ghost" style={{ color: "#fff", borderColor: "#fff" }} onClick={() => store.demoSignIn!("coach")}>Open as coach</button>
          </div>
        ) : (
          <div style={{ marginTop: 24 }}><SignIn /></div>
        )}
        <form className="row" style={{ marginTop: 28 }} onSubmit={e => { e.preventDefault(); if (code.trim()) location.href = `/join?code=${encodeURIComponent(normCode(code))}`; }}>
          <input type="text" aria-label="Invite code" placeholder="Invite code, e.g. 7LFN-LB6A" value={code} onChange={e => setCode(e.target.value)}
            className="codebox" style={{ flex: 1, width: "auto", color: "var(--ink)" }} autoCapitalize="characters" autoComplete="off" />
          <button className="btn ghost small" style={{ color: "#fff", borderColor: "#fff" }} disabled={!code.trim()}>Join</button>
        </form>
        <p className="center small" style={{ color: "#8f8b84", marginTop: 20 }}>
          <a href="/privacy" style={{ color: "inherit" }}>Privacy</a> · <a href="/terms" style={{ color: "inherit" }}>Terms</a>
        </p>
      </div>
    </div>
  );
}
