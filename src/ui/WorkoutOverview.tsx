import { useState } from "react";
import type { Block, Exercise } from "../lib/types";
import { exKey, videoSrc } from "../lib/store";
import { blockLetter, equipmentLine, rxSummary, setLines, totals } from "../lib/summary";
import ExerciseDemo from "./ExerciseDemo";

const ytId = (url?: string) => url?.match(/(?:youtu\.be\/|youtube\.com\/(?:shorts\/|embed\/|watch\?(?:.*&)?v=))([A-Za-z0-9_-]{11})/)?.[1];

function Thumb({ ex }: { ex?: Exercise; name: string }) {
  if (ex?.videoKey) return <span className="ovthumb"><video src={`${videoSrc(ex.videoKey)}#t=0.5`} muted playsInline preload="metadata" /><i aria-hidden="true">▶</i></span>;
  const yt = ytId(ex?.youtubeUrl);
  if (yt) return <span className="ovthumb"><img src={`https://i.ytimg.com/vi/${yt}/mqdefault.jpg`} alt="" loading="lazy" /><i aria-hidden="true">▶</i></span>;
  return null; // like Relay: moves without a demo video just show their name
}

/**
 * The look of a workout before it starts, as on the phone: blocks, video thumbnails,
 * the prescription at a glance, ⓘ for the how-to, expand for every set, and a Start button.
 * Used by the client before training and by the coach's phone preview.
 */
export default function WorkoutOverview({ title, minutes, blocks, units, lib, eyebrow, note, onStart, startLabel = "Start workout", onBack, warmupLink }: {
  title: string; minutes?: number; blocks: Block[]; units: string; lib: Map<string, Exercise>;
  eyebrow?: string; note?: string; onStart?: () => void; startLabel?: string; onBack?: () => void; warmupLink?: () => void;
}) {
  const [info, setInfo] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const t = totals(blocks);
  const equip = equipmentLine(blocks);
  const toggle = (k: string) => setOpen(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <div className="ov">
      <div className="ovhead">
        {onBack && <button className="ovback" onClick={onBack} aria-label="Back">‹</button>}
        <div className="grow">
          {eyebrow && <div className="ovey">{eyebrow}</div>}
          <h2>{title}</h2>
        </div>
      </div>
      <div className="ovmeta">
        {minutes ? <span>~{minutes} min</span> : null}
        <span>{t.exercises} exercise{t.exercises === 1 ? "" : "s"} · {t.sets} sets</span>
        {equip && <span className="ovequip" title="Equipment">⚒ {equip}</span>}
      </div>
      {note && <p className="ovnote">{note}</p>}
      {warmupLink && <a href="/warmup" className="ovwarm" onClick={e => { e.preventDefault(); warmupLink(); }}>Do the 5-min morning warm-up first ›</a>}
      {blocks.map((b, bi) => (
        <section key={bi} className="ovblock">
          <h3><span className="ovletter">{blockLetter(bi)}</span>{b.title || `Block ${blockLetter(bi)}`}{b.superset && <span className="ovtag">Superset</span>}</h3>
          {b.items.map((rx, ii) => {
            const k = `${bi}-${ii}`;
            const ex = lib.get(exKey(rx.name));
            const hasInfo = !!(ex || rx.cue);
            return (
              <div key={k} className="ovrow">
                <div className="ovline">
                  <Thumb ex={ex} name={rx.name} />
                  <button className="ovname" onClick={() => toggle(k)} aria-expanded={open.has(k)}>
                    <b>{b.superset ? `${blockLetter(bi)}${ii + 1} · ` : ""}{rx.name}</b>
                    <span>{rxSummary(rx, units)}</span>
                  </button>
                  {hasInfo && <button className="ovicon" onClick={() => setInfo(info === k ? null : k)} aria-label={`How to do ${rx.name}`} aria-pressed={info === k}>i</button>}
                  <button className={`ovicon chev${open.has(k) ? " up" : ""}`} onClick={() => toggle(k)} aria-label={`${open.has(k) ? "Hide" : "Show"} sets for ${rx.name}`}>⌄</button>
                </div>
                {open.has(k) && <ul className="ovsets">{setLines(rx, units).map((l, i) => <li key={i}>{l}</li>)}</ul>}
                {info === k && (
                  <div className="ovinfo">
                    {ex ? <ExerciseDemo ex={ex} extraCue={rx.cue} /> : <p className="small" style={{ margin: 0 }}>{rx.cue}</p>}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}
      {onStart && (
        <div className="ovstart">
          <button className="btn block" onClick={onStart}>{startLabel}</button>
        </div>
      )}
    </div>
  );
}
