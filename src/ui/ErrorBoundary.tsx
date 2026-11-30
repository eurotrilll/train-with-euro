import { Component, type ReactNode } from "react";
import { report } from "../lib/errors";

/** If a screen crashes: a way back instead of a blank page, and a report to the coach. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { report(error, "Screen crashed"); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--paper)" }}>
        <div className="card stack" style={{ maxWidth: 380 }}>
          <h2>Something went wrong</h2>
          <p className="small" style={{ margin: 0 }}>Sorry about that. Euro has been sent a note about it. Anything you logged is saved.</p>
          <button className="btn block" onClick={() => location.reload()}>Reload</button>
          <button className="link" onClick={() => { location.href = "/"; }}>Go to the home screen</button>
        </div>
      </div>
    );
  }
}
