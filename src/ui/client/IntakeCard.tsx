import { useState } from "react";
import { INTAKE_FORM, type Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { notify } from "../../lib/push";
import NotifyPrompt from "./NotifyPrompt";

/**
 * Before a program: has the new client filled out Euro's intake form (Jotform)?
 * "Yes" lets Euro know; he matches the answers and builds their program.
 */
export default function IntakeCard({ me }: { me: Profile }) {
  const [state, setState] = useState<"ask" | "opened" | "done">(me.intake === "done" ? "done" : "ask");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const done = async () => {
    setBusy(true); setErr(null);
    try {
      await store.setIntake(me.id, "done");
      await store.addLog({ clientId: me.id, by: "client", text: "Filled out the intake form" });
      notify("coach", `${me.name.split(" ")[0]} filled out the intake form`, "Match it in Jotform, then add their program.", `/client/${me.id}`);
      setState("done");
    } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  if (state === "done") {
    return (
      <>
      <NotifyPrompt me={me} />
      <div className="card dark" style={{ marginTop: 8 }}>
        <div className="eyebrow" style={{ color: "#bdb9b1" }}>You're all set</div>
        <h2 style={{ marginTop: 6 }}>Thanks, I've got it</h2>
        <p className="small" style={{ margin: "8px 0 0", color: "#dcd8d0" }}>I'm going through your intake now and building your program around it. You'll get it right here, and I'll let you know when it's ready.</p>
      </div>
      </>
    );
  }
  return (
    <div className="card intake" style={{ marginTop: 8 }}>
      <div className="eyebrow">Before your program</div>
      <h2 style={{ marginTop: 6 }}>Have you filled out my intake form?</h2>
      <p style={{ margin: "8px 0 14px" }}>It's how I get to know you: your goals, your history, and how you like to train. I read it before I build your program. Takes about 10 minutes.</p>
      {state === "ask" ? (
        <div className="stack">
          <button className="btn block" disabled={busy} onClick={done}>Yes, I've done it</button>
          <a className="btn block ghost" href={INTAKE_FORM.url} target="_blank" rel="noopener" onClick={() => setState("opened")}>Not yet: open the form</a>
        </div>
      ) : (
        <div className="stack">
          <p className="small mute" style={{ margin: 0 }}>The form opened in a new tab. Come back here when you've sent it.</p>
          <button className="btn block" disabled={busy} onClick={done}>I've sent it</button>
          <a className="link" href={INTAKE_FORM.url} target="_blank" rel="noopener">Open the form again</a>
        </div>
      )}
      {err && <p className="small" style={{ color: "var(--warn)", margin: "8px 0 0" }}>{err}</p>}
    </div>
  );
}
