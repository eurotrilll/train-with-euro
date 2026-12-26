import { useEffect, useState } from "react";
import { money, PACKS } from "../lib/packs";
import { INTAKE_FORM, RELAY_APP } from "../lib/types";

const cash = (id: string) => money(PACKS.find(p => p.id === id)!.cash);
const FORM_ORIGIN = new URL(INTAKE_FORM.url).origin;

/**
 * The signed-out front page: Euro's application form (Jotform). Clients train in the Relay app, so there is
 * no client sign-in here. The coach signs in at /coach; invite links (/join) still work.
 */
export default function Apply() {
  const [height, setHeight] = useState<number | null>(null);
  // The form says how tall it is ("setHeight:1234:<form id>"), so the page scrolls instead of a box inside it
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== FORM_ORIGIN || typeof e.data !== "string") return;
      const [what, px] = e.data.split(":");
      if (what === "setHeight" && Number(px) > 0) setHeight(Number(px));
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  return (
    <div className="applypage">
      <main>
        <img src="/icons/logo.png" alt="Train With Euro" className="joinlogo" />
        <h1>Apply for coaching</h1>
        <p className="lead">1:1 strength and mobility coaching with Euro, in Brooklyn or on video.</p>
        <p className="prices"><span><b>{cash("in1")}</b> a session in person</span><span><b>{cash("v1")}</b> a session on video</span></p>
        <p className="small">Cash or Zelle prices. Packs cost less per session. In-person clients also need a gym membership, $85 a month.</p>
        <a className="btn block paperbtn" href="/start">See results, packs and how it works</a>
        <p className="lead">The form takes about 10 minutes. Euro reads every answer and replies within 24 hours.</p>
        <p className="relay">
          <b>Already a client?</b> You train in the Relay app: your program, workouts and messages with Euro are there.{" "}
          Get it for <a href={RELAY_APP.ios} target="_blank" rel="noopener">iPhone</a> or <a href={RELAY_APP.android} target="_blank" rel="noopener">Android</a>.
        </p>
        <iframe src={INTAKE_FORM.url} title="Coaching application form" style={height ? { height } : undefined} />
        <p className="small">Form not loading? <a href={INTAKE_FORM.url} target="_blank" rel="noopener">Open it in a new tab</a>.</p>
      </main>
      <footer className="small">
        <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/coach">Coach</a>
      </footer>
    </div>
  );
}
