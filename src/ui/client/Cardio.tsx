import { useEffect, useState } from "react";
import type { Rx, SetLog } from "../../lib/types";
import { fmtClock, fmtDur, pace, parseClock } from "../../lib/engine";

/** Time box: type 32, 32:30 or 1:05:00. Keeps what you type until you leave the box. */
function TimeInput({ sec, placeholder, onChange, label }: { sec?: number; placeholder: string; onChange: (s?: number) => void; label: string }) {
  const [txt, setTxt] = useState(fmtClock(sec));
  useEffect(() => { setTxt(fmtClock(sec)); }, [sec]);
  return (
    <input inputMode="decimal" aria-label={label} placeholder={placeholder} value={txt}
      onChange={e => setTxt(e.target.value)} onBlur={() => onChange(parseClock(txt))} />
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
  const target = rx.targetSec ? fmtClock(rx.targetSec) : "mm:ss";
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
            <TimeInput key={i + "t"} label={`${intervals ? `Rep ${i + 1} ` : ""}time`} sec={l.sec} placeholder={target} onChange={sec => setLog(i, { sec, ...(repDist && sec ? { dist: repDist } : {}) })} />,
            !intervals ? <input key={i + "d"} inputMode="decimal" aria-label={`Distance in ${unit}`} placeholder={repDist ? String(repDist) : unit} value={l.dist ?? ""}
              onChange={e => setLog(i, { dist: e.target.value === "" ? undefined : Number(e.target.value) })} /> : null,
            <input key={i + "h"} inputMode="numeric" aria-label={`${intervals ? `Rep ${i + 1} ` : ""}average heart rate`} placeholder="bpm" value={l.hr ?? ""}
              onChange={e => setLog(i, { hr: e.target.value === "" ? undefined : Number(e.target.value) })} />,
            <input key={i + "e"} inputMode="decimal" aria-label={`${intervals ? `Rep ${i + 1} ` : ""}effort, 1 to 10`} placeholder={rx.rpe ? String(rx.rpe) : "1-10"} value={l.rpe ?? ""}
              onChange={e => setLog(i, { rpe: e.target.value === "" ? undefined : Math.min(10, Number(e.target.value)) })} />,
            p ? <span key={i + "p"} className="pace small mute">{p}</span> : null,
          ];
        })}
      </div>
      {totalSec > 0 && (
        <p className="small mute" style={{ margin: "8px 0 0" }}>
          {intervals ? `${logs.filter(l => l?.sec).length}/${rx.sets} reps · ` : ""}{fmtDur(totalSec)}{totalDist ? ` · ${Math.round(totalDist * 100) / 100} ${unit}` : ""}
          {totalDist && totalSec ? ` · ${pace(totalSec, totalDist, units)}` : ""}
        </p>
      )}
      <p className="small mute" style={{ margin: "6px 0 0" }}>Effort: 3–4 is easy, can talk in sentences · 7–8 is hard · 10 is all-out.</p>
    </div>
  );
}
