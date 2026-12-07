import type { Rx, SetLog, SetType } from "../../lib/types";
import { TYPE_NAME, displayOrder, isWorking, labels } from "../../lib/sets";
import { fmtClock, fmtDur, pace } from "../../lib/engine";
import { NumInput } from "../common";

/**
 * Time: a minutes box and a seconds box, both number pads (a phone's number pad has no ":" key).
 * 32 min 30 s, or 65 min 0 s for an hour and five.
 */
function TimeInput({ sec, placeholder, onChange, label }: { sec?: number; placeholder?: number; onChange: (s?: number) => void; label: string }) {
  const m = sec == null ? undefined : Math.floor(sec / 60), s = sec == null ? undefined : Math.round(sec % 60);
  const pm = placeholder != null ? Math.floor(placeholder / 60) : undefined, ps = placeholder != null ? Math.round(placeholder % 60) : undefined;
  const write = (mm?: number, ss?: number) => onChange(mm == null && ss == null ? undefined : (mm ?? 0) * 60 + (ss ?? 0));
  return (
    <span className="timein">
      <NumInput decimals={false} aria-label={`${label}, minutes`} placeholder={pm != null ? String(pm) : "min"} value={m} onValue={v => write(v, s)} />
      <span aria-hidden="true">:</span>
      <NumInput decimals={false} max={59} pad={2} aria-label={`${label}, seconds`} placeholder={ps != null ? String(ps).padStart(2, "0") : "sec"} value={s} onValue={v => write(m, v)} />
    </span>
  );
}

/**
 * A run (or row, ride) in a workout: time, distance, heart rate and effort per interval.
 * One row for a steady run; one row per rep for intervals like 4 × 400 m.
 */
export default function CardioLog({ rx, logs, units, setLog, edit }: {
  rx: Rx; logs: SetLog[]; units: "kg" | "lb"; setLog: (i: number, p: Partial<SetLog>) => void;
  edit: (fn: (arr: (SetLog | null)[]) => (SetLog | null)[]) => void;
}) {
  const unit = units === "kg" ? "km" : "mi";
  const repDist = rx.targetM ? Math.round((rx.targetM / (units === "kg" ? 1000 : 1609)) * 100) / 100 : undefined;
  const intervals = rx.sets > 1;
  const rows = displayOrder(Array.from({ length: Math.max(rx.sets, logs.length) }, (_, i) => ({ i, type: logs[i]?.type ?? undefined, base: i < rx.sets })));
  const labs = labels(rows).map((t, k) => (!rows[k].type && !intervals ? "Run" : t));
  const working = logs.filter(l => l && isWorking(l));
  const extra = logs.filter(l => l && !isWorking(l));
  const totalSec = working.reduce((a, l) => a + (l?.sec || 0), 0);
  const totalDist = working.reduce((a, l) => a + (l?.dist ?? (l?.sec ? repDist ?? 0 : 0)), 0);
  const extraSec = extra.reduce((a, l) => a + (l?.sec || 0), 0);
  const add = (type?: SetType) => edit(arr => { const x = [...arr]; while (x.length < rx.sets) x.push(null); x.push(type ? { type } : {}); return x; });
  const has = (t: SetType) => logs.some(l => l?.type === t);
  return (
    <div>
      <div className={`cardio${intervals ? " iv" : ""}`}>
        <span className="h">{intervals ? "Rep" : ""}</span><span className="h">Time</span>
        {!intervals && <span className="h">{unit}</span>}<span className="h">Avg HR</span><span className="h">Effort</span>
        {rows.map(({ i, type, base }, k) => {
          const l = logs[i] || {};
          const work = !type;
          const p = pace(l.sec, l.dist ?? (l.sec && work ? repDist : undefined), units);
          const name = type ? TYPE_NAME[type] : intervals ? `Rep ${labs[k]}` : "Run";
          return [
            <span key={i + "n"} className={`n setlab${type ? " t-" + type : ""}`}><span className="lab">{labs[k]}</span>
              <select aria-label={`${name}: change`} value="" onChange={e => {
                const v = e.target.value; e.target.value = "";
                if (v === "remove") edit(arr => { const x = [...arr]; x.splice(i, 1); return x; });
                else if (v) setLog(i, { type: v === "work" ? undefined : (v as SetType) });
              }}>
                <option value="" disabled>{name}</option>
                <option value="work">{intervals ? "Rep" : "Run"}{work ? " ✓" : ""}</option>
                <option value="warmup">Warm-up{type === "warmup" ? " ✓" : ""}</option>
                <option value="cooldown">Cool-down{type === "cooldown" ? " ✓" : ""}</option>
                {!base && <option value="remove">Remove</option>}
              </select>
            </span>,
            <TimeInput key={i + "t"} label={`${name} time`} sec={l.sec} placeholder={work ? rx.targetSec : undefined} onChange={sec => setLog(i, { sec, ...(repDist && sec && work ? { dist: repDist } : {}) })} />,
            !intervals ? <NumInput key={i + "d"} aria-label={`${name} distance in ${unit}`} placeholder={repDist && work ? String(repDist) : unit} value={l.dist}
              onValue={v => setLog(i, { dist: v })} /> : null,
            <NumInput key={i + "h"} decimals={false} aria-label={`${name} average heart rate`} placeholder="bpm" value={l.hr}
              onValue={v => setLog(i, { hr: v })} />,
            <NumInput key={i + "e"} max={10} aria-label={`${name} effort, 1 to 10`} placeholder={work && rx.rpe ? String(rx.rpe) : "1-10"} value={l.rpe}
              onValue={v => setLog(i, { rpe: v })} />,
            p ? <span key={i + "p"} className="pace small mute">{p}</span> : null,
          ];
        })}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        {!has("warmup") && <button className="link small" onClick={() => add("warmup")}>+ Warm-up</button>}
        {intervals && <button className="link small" onClick={() => add()}>+ Rep</button>}
        {!has("cooldown") && <button className="link small" onClick={() => add("cooldown")}>+ Cool-down</button>}
      </div>
      {(totalSec > 0 || extraSec > 0) && (
        <p className="small mute" style={{ margin: "8px 0 0" }}>
          {intervals ? `${working.filter(l => l?.sec).length}/${rx.sets} reps · ` : ""}{totalSec < 3600 ? fmtClock(totalSec) : fmtDur(totalSec)}{totalDist ? ` · ${Math.round(totalDist * 100) / 100} ${unit}` : ""}
          {totalDist && totalSec ? ` · ${pace(totalSec, totalDist, units)}` : ""}
          {extraSec > 0 ? ` · plus ${fmtClock(extraSec)} warm-up / cool-down` : ""}
        </p>
      )}
      <p className="small mute" style={{ margin: "6px 0 0" }}>Effort: 3–4 is easy, can talk in sentences · 7–8 is hard · 10 is all-out.</p>
    </div>
  );
}
