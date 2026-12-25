import { store } from "../lib/store";
import SignIn from "./SignIn";

/** Coach sign-in, at /coach. Clients train in the Relay app. */
export default function Login() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--ink)", color: "#fff", display: "grid", placeItems: "center", padding: 24 }}>
      <div style={{ width: "100%", maxWidth: 380 }} className="stack">
        <img src="/icons/logo.png" alt="Train With Euro" style={{ width: 120, height: 120, borderRadius: "50%", background: "#fff", display: "block", margin: "0 auto 8px" }} />
        <h1 className="center" style={{ fontSize: 30 }}>Coach sign-in</h1>
        <p className="center" style={{ color: "#bdb9b1", marginTop: 4 }}>Training with Euro? Your program is in the Relay app.</p>

        {store.mode === "demo" ? (
          <div className="stack" style={{ marginTop: 24 }}>
            <p className="small center" style={{ color: "#bdb9b1" }}>Demo mode. Nothing is connected yet, so try both sides of the app:</p>
            <button className="btn block" style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff" }} onClick={() => store.demoSignIn!("client")}>Open as client</button>
            <button className="btn block ghost" style={{ color: "#fff", borderColor: "#fff" }} onClick={() => store.demoSignIn!("coach")}>Open as coach</button>
          </div>
        ) : (
          <div style={{ marginTop: 24 }}><SignIn /></div>
        )}
        <p className="center small" style={{ color: "#8f8b84", marginTop: 20 }}>
          <a href="/" style={{ color: "inherit" }}>Apply for coaching</a> · <a href="/privacy" style={{ color: "inherit" }}>Privacy</a> · <a href="/terms" style={{ color: "inherit" }}>Terms</a>
        </p>
      </div>
    </div>
  );
}
