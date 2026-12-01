import type { Rx, SetLog } from "../../lib/types";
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
export default function CardioLog({ rx, logs, units, setLog }: {
  rx: Rx; logs: SetLog[]; units: "kg" | "lb"; setLog: (i: number, p: Partial<SetLog>) => void;
}) {
  const unit = units === "kg" ? "km" : "mi";
  const repDist = rx.targetM ? Math.round((rx.targetM / (units === "kg" ? 1000 : 1609)) * 100) / 100 : undefined;
  const intervals = rx.sets > 1;

  const totalSec = logs.reduce((a, l) => a + (l?.sec || 0), 0);
  const totalDist = logs.reduce((a, l) => a + (l?.dist ?? (l?.sec ? repDist ?? 0 : 0)), 0);
  return (
    <div>
      <div className={`cardio${intervals ? " iv" : ""}`}>
        <span className="h">{intervals ? "Rep" : ""}</span><span className="h">Time</span>
        {!intervals && <span className="h">{unit}</span>}<span className="h">Avg HR</span><span className="h">Effort</span>
        {Array.from({ length: rx.sets }, (_, i) => {
          const l = logs[i] || {};
          const p = pace(l.sec, l.dist ?? (l.sec ? repDist : undefined), units);
          return [
            <span key={i + "n"} className="n">{intervals ? i + 1 : ""}</span>,
            <TimeInput key={i + "t"} label={`${intervals ? `Rep ${i + 1} ` : ""}time`} sec={l.sec} placeholder={rx.targetSec} onChange={sec => setLog(i, { sec, ...(repDist && sec ? { dist: repDist } : {}) })} />,
            !intervals ? <NumInput key={i + "d"} aria-label={`Distance in ${unit}`} placeholder={repDist ? String(repDist) : unit} value={l.dist}
              onValue={v => setLog(i, { dist: v })} /> : null,
            <NumInput key={i + "h"} decimals={false} aria-label={`${intervals ? `Rep ${i + 1} ` : ""}average heart rate`} placeholder="bpm" value={l.hr}
              onValue={v => setLog(i, { hr: v })} />,
            <NumInput key={i + "e"} max={10} aria-label={`${intervals ? `Rep ${i + 1} ` : ""}effort, 1 to 10`} placeholder={rx.rpe ? String(rx.rpe) : "1-10"} value={l.rpe}
              onValue={v => setLog(i, { rpe: v })} />,
            p ? <span key={i + "p"} className="pace small mute">{p}</span> : null,
          ];
        })}
      </div>
      {totalSec > 0 && (
        <p className="small mute" style={{ margin: "8px 0 0" }}>
          {intervals ? `${logs.filter(l => l?.sec).length}/${rx.sets} reps · ` : ""}{totalSec < 3600 ? fmtClock(totalSec) : fmtDur(totalSec)}{totalDist ? ` · ${Math.round(totalDist * 100) / 100} ${unit}` : ""}
          {totalDist && totalSec ? ` · ${pace(totalSec, totalDist, units)}` : ""}
        </p>
      )}
      <p className="small mute" style={{ margin: "6px 0 0" }}>Effort: 3–4 is easy, can talk in sentences · 7–8 is hard · 10 is all-out.</p>
    </div>
  );
}
