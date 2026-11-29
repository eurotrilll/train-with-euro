import { useState } from "react";
import { Link } from "react-router-dom";
import type { CheckIn, ClientSettings, Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { FLAT_FIX, SCALES, checkinFlags, checkinState, delta } from "../../lib/checkin";
import { addDays, fmtDate, fromYmd, ymd } from "../../lib/util";
import { Empty, Loading, Spark, useLoad } from "../common";
import { refreshCounts } from "./CoachShell";
import { notify } from "../../lib/push";

/** Coach → Check-ins: new ones to read (with change from last week), who hasn't checked in, and recent reviewed ones. */
export default function CheckIns({ clients }: { clients: Profile[] }) {
  const { data, reload } = useLoad(async () => {
    const [all, settings] = await Promise.all([
      store.listCheckins({ since: ymd(addDays(new Date(), -84)) }),
      Promise.all(clients.map(c => store.getSettings(c.id))),
    ]);
    return { all, settings: new Map(settings.map(s => [s.clientId, s])) };
  }, [clients.map(c => c.id).join(",")]);
  const [showDone, setShowDone] = useState(false);
  if (!data) return <Loading />;
  const name = (id: string) => clients.find(c => c.id === id)?.name || "Client";
  const prevOf = (c: CheckIn) => data.all.find(x => x.clientId === c.clientId && x.weekOf < c.weekOf);
  const fresh = data.all.filter(c => c.status === "new");
  const done = data.all.filter(c => c.status === "reviewed").slice(0, 12);
  const missing = clients.filter(c => {
    const s = data.settings.get(c.id);
    if (!s) return false;
    const st = checkinState(s, data.all.filter(x => x.clientId === c.id));
    return st.state === "catchup" || st.state === "popup";
  });
  const changed = () => { reload(); refreshCounts(); };
  return (
    <div className="stack">
      {missing.length > 0 && <p className="small" style={{ margin: 0 }}><b>Not in yet this week:</b> {missing.map(c => c.name).join(", ")}</p>}
      {!fresh.length && <Empty>No new check-ins. Clients get a check-in pop-up on their check-in day (Sunday unless you change it in their settings).</Empty>}
      {fresh.map(c => <CheckinCard key={c.id} c={c} prev={prevOf(c)} who={name(c.clientId)} settings={data.settings.get(c.clientId)} history={data.all.filter(x => x.clientId === c.clientId)} onDone={changed} />)}
      {done.length > 0 && (
        <>
          <button className="link" style={{ alignSelf: "flex-start" }} onClick={() => setShowDone(!showDone)}>{showDone ? "Hide" : "Show"} reviewed ({done.length})</button>
          {showDone && done.map(c => <CheckinCard key={c.id} c={c} prev={prevOf(c)} who={name(c.clientId)} settings={data.settings.get(c.clientId)} history={data.all.filter(x => x.clientId === c.clientId)} onDone={changed} />)}
        </>
      )}
    </div>
  );
}

export function CheckinCard({ c, prev, who, settings, history = [], onDone }: { c: CheckIn; prev?: CheckIn; who?: string; settings?: ClientSettings; history?: CheckIn[]; onDone: () => void }) {
  const [note, setNote] = useState(c.coachNote || "");
  const [busy, setBusy] = useState(false);
  const units = settings?.units || "kg";
  const flags = checkinFlags(c.answers, prev?.answers, { history, weekOf: c.weekOf, units, goal: settings?.weightGoal });
  const flat = flags.some(f => f.startsWith("Weight flat"));
  const a = c.answers, p = prev?.answers;
  return (
    <div className={`card${flags.length && c.status === "new" ? " warn" : ""}`}>
      <div className="row">
        {c.status === "new" ? <span className="tag warn">New</span> : <span className="tag ok">Reviewed</span>}
        {who && <Link to={`/client/${c.clientId}`} className="grow" style={{ fontWeight: 800, textDecoration: "none" }}>{who}</Link>}
        <span className="small mute">week of {fmtDate(fromYmd(c.weekOf), { month: "short", day: "numeric" })}</span>
      </div>
      {flags.length > 0 && <div className="row" style={{ marginTop: 8 }}>{flags.map(f => <span key={f} className="tag warn">{f}</span>)}</div>}
      {flat && <p className="small" style={{ margin: "8px 0 0" }}>{FLAT_FIX}</p>}
      <div className="cigrid">
        {a.weight != null && <div><b>{a.weight}<small> {units}</small></b><span>Weight{delta(a.weight, p?.weight) ? ` · ${delta(a.weight, p?.weight)}` : ""}</span></div>}
        {SCALES.map(s => {
          const v = a[s.k] as number | undefined, d = delta(v, p?.[s.k] as number | undefined, 0);
          return <div key={s.k}><b>{v ?? "–"}<small>/5</small></b><span>{s.label}{d && d !== "+0" ? ` · ${d}` : ""}</span></div>;
        })}
        {a.proteinDays != null && <div><b>{a.proteinDays}<small>/7</small></b><span>Protein days{p?.proteinDays != null && a.proteinDays !== p.proteinDays ? ` · ${delta(a.proteinDays, p.proteinDays, 0)}` : ""}</span></div>}
      </div>
      {a.wins && <p className="small" style={{ margin: "10px 0 0" }}><b>Wins:</b> {a.wins}</p>}
      {a.hard && <p className="small" style={{ margin: "6px 0 0" }}><b>Hard:</b> {a.hard}</p>}
      {a.note && <p className="small" style={{ margin: "6px 0 0" }}><b>For you:</b> {a.note}</p>}
      <textarea style={{ marginTop: 10 }} rows={2} placeholder="Reply (they'll see it on their home screen)" value={note} onChange={e => setNote(e.target.value)} />
      <button className="btn small" style={{ marginTop: 8 }} disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          await store.reviewCheckin(c.id, note);
          if (note.trim()) notify(c.clientId, "Euro replied to your check-in", note.trim(), "/");
          await store.addLog({ clientId: c.clientId, by: "coach", text: `Check-in reviewed (${c.weekOf})${note.trim() ? ": " + note.trim() : ""}` });
          onDone();
        } finally { setBusy(false); }
      }}>{c.status === "new" ? (note.trim() ? "Send reply" : "Mark read") : "Update reply"}</button>
    </div>
  );
}

/** Client page: check-in history with weight trend. */
export function CheckinHistory({ clientId, settings }: { clientId: string; settings: ClientSettings }) {
  const { data, reload } = useLoad(() => store.listCheckins({ clientId, since: ymd(addDays(new Date(), -84)) }), [clientId]);
  if (!data) return null;
  if (!data.length) return settings.checkinsOff ? null : <p className="small mute">No check-ins yet. They get one every {DAYS[settings.checkinDay ?? 0]}.</p>;
  const old = [...data].reverse();
  const weights = old.map(c => c.answers.weight ?? null);
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      {weights.filter(w => w != null).length > 1 && (
        <div className="card flat"><div className="row"><b className="grow">Body weight</b><span className="small">{weights.filter(w => w != null).slice(-1)[0]} {settings.units}</span></div><Spark values={weights} /></div>
      )}
      <div style={{ overflowX: "auto" }}>
        <table className="logt citable">
          <thead><tr><th>Week of</th><th>Wt</th>{SCALES.map(s => <th key={s.k}>{s.label.split(" ")[0]}</th>)}<th>Protein</th></tr></thead>
          <tbody>
            {data.map(c => (
              <tr key={c.id}>
                <td>{fmtDate(fromYmd(c.weekOf), { month: "short", day: "numeric" })}{c.status === "new" ? " •" : ""}</td>
                <td>{c.answers.weight ?? "–"}</td>
                {SCALES.map(s => <td key={s.k}>{(c.answers[s.k] as number | undefined) ?? "–"}</td>)}
                <td>{c.answers.proteinDays != null ? `${c.answers.proteinDays}/7` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.filter(c => c.status === "new").map(c => <CheckinCard key={c.id} c={c} prev={data.find(x => x.weekOf < c.weekOf)} settings={settings} history={data} onDone={reload} />)}
    </div>
  );
}

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
