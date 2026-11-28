import { useState } from "react";
import { ACTIVITY_TYPES, type Activity, type ClientSettings, type Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { addDays, fmtDate, fromYmd, uid, ymd } from "../../lib/util";
import { Chips, useLoad } from "../common";

export const INTENSITY = { 1: "Easy", 2: "Moderate", 3: "Hard" } as const;

export const fmtMins = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m} min`;

/** Monday of the week a date falls in, as YYYY-MM-DD */
export const weekStart = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return ymd(addDays(x, -((x.getDay() + 6) % 7))); };

/**
 * "Outside the gym" on the client's home screen. Shown in full when the coach turned it on or the client
 * has logged something; otherwise just a small link, so gym-only clients never see a form they don't need.
 */
export default function ActivityCard({ me, settings }: { me: Profile; settings: ClientSettings }) {
  const since = ymd(addDays(new Date(), -27));
  const { data, reload } = useLoad(() => store.listActivities(me.id, since).catch(() => [] as Activity[]), [me.id]);
  const [open, setOpen] = useState(false);
  if (!data) return null;
  const on = settings.trackActivities || data.length > 0;
  const wk = weekStart();
  const thisWeek = data.filter(a => a.date >= wk);
  const mins = thisWeek.reduce((n, a) => n + a.minutes, 0);

  if (!on && !open) {
    return <p className="center small" style={{ marginTop: 18 }}><button className="link" onClick={() => setOpen(true)}>Active outside the gym? Track it too</button></p>;
  }
  return (
    <div className="card flat" style={{ marginTop: 24 }}>
      <div className="row">
        <div className="grow">
          <div className="eyebrow">Outside the gym</div>
          <h3 style={{ marginTop: 4 }}>{thisWeek.length ? `${fmtMins(mins)} this week` : "Nothing yet this week"}</h3>
        </div>
        {!open && <button className="btn small" onClick={() => setOpen(true)}>+ Log</button>}
      </div>
      {open && <ActivityForm clientId={me.id} onDone={saved => { setOpen(false); if (saved) reload(); }} />}
      {data.length > 0 && (
        <ul className="actlist">
          {data.slice(0, 8).map(a => (
            <li key={a.id} className="row">
              <span className="grow"><b>{a.type}</b> · {fmtMins(a.minutes)} · {INTENSITY[a.intensity]}<span className="small mute"> · {fmtDate(fromYmd(a.date))}</span></span>
              <button className="link small" aria-label={`Delete ${a.type} on ${a.date}`} onClick={async () => { if (confirm(`Delete ${a.type}?`)) { await store.deleteActivity(a.id); reload(); } }}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ActivityForm({ clientId, onDone }: { clientId: string; onDone: (saved: boolean) => void }) {
  const today = ymd(new Date()), yest = ymd(addDays(new Date(), -1));
  const [type, setType] = useState<string>("");
  const [other, setOther] = useState("");
  const [minutes, setMinutes] = useState<number | undefined>(undefined);
  const [intensity, setIntensity] = useState<1 | 2 | 3 | undefined>(undefined);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const name = type === "Other" ? other.trim() : type;
  const ok = !!name && !!minutes && minutes > 0 && !!intensity;
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await store.saveActivity({ id: uid(), clientId, date, type: name, minutes: minutes!, intensity: intensity!, note: note.trim() || undefined });
      await store.addLog({ clientId, by: "client", text: `Activity · ${name}, ${fmtMins(minutes!)}, ${INTENSITY[intensity!].toLowerCase()} (${date})` });
      onDone(true);
    } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      <div><b>What did you do?</b>
        <Chips label="Activity" value={type} onChange={setType} options={ACTIVITY_TYPES.map(t => ({ v: t as string, t }))} />
        {type === "Other" && <input type="text" style={{ marginTop: 8 }} placeholder="e.g. Tennis" value={other} onChange={e => setOther(e.target.value)} aria-label="Activity name" />}
      </div>
      <div><b>How long?</b>
        <Chips label="Minutes" value={minutes} onChange={setMinutes} options={[15, 30, 45, 60, 90, 120].map(m => ({ v: m, t: fmtMins(m) }))} />
        <input type="number" inputMode="numeric" min={1} style={{ marginTop: 8, maxWidth: 160 }} placeholder="Other: minutes" aria-label="Minutes"
          value={minutes != null && ![15, 30, 45, 60, 90, 120].includes(minutes) ? minutes : ""} onChange={e => setMinutes(e.target.value ? Number(e.target.value) : undefined)} />
      </div>
      <div><b>How hard?</b>
        <Chips label="Intensity" value={intensity} onChange={setIntensity} options={[{ v: 1 as const, t: "Easy" }, { v: 2 as const, t: "Moderate" }, { v: 3 as const, t: "Hard" }]} />
      </div>
      <div><b>When?</b>
        <Chips label="Day" value={date === today ? "t" : date === yest ? "y" : "o"} onChange={v => setDate(v === "t" ? today : v === "y" ? yest : date)}
          options={[{ v: "t", t: "Today" }, { v: "y", t: "Yesterday" }, { v: "o", t: "Earlier" }]} />
        {date !== today && date !== yest && <input type="date" max={today} style={{ marginTop: 8, maxWidth: 200 }} value={date} onChange={e => setDate(e.target.value)} aria-label="Date" />}
      </div>
      <input type="text" placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} aria-label="Note" />
      {err && <p className="small" style={{ color: "var(--warn)", margin: 0 }}>{err}</p>}
      <div className="row">
        <button className="btn small" disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button className="link" onClick={() => onDone(false)}>Cancel</button>
      </div>
    </div>
  );
}
