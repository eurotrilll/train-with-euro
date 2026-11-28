import { useEffect, useMemo, useState } from "react";
import type { Block, Exercise } from "../../lib/types";
import { exKey, store } from "../../lib/store";
import { useLoad } from "../common";
import WorkoutOverview from "../WorkoutOverview";

const KG = 2.20462;
/** Show the loads in the other unit, rounded to real plate/dumbbell jumps. */
export function convertBlocks(blocks: Block[], from: "kg" | "lb", to: "kg" | "lb"): Block[] {
  if (from === to) return blocks;
  return blocks.map(b => ({
    ...b, items: b.items.map(rx => {
      if (rx.load == null) return rx;
      const x = to === "lb" ? rx.load * KG : rx.load / KG;
      const step = to === "lb" ? 2.5 : 0.5;
      return { ...rx, load: Math.round(x / step) * step };
    }),
  }));
}

export interface PreviewWorkout { title: string; minutes?: number; note?: string; blocks: Block[]; eyebrow?: string }

/**
 * The coach's live look at a workout on a phone, as the client will see it before starting.
 * Docked at the right on wide screens, a pop-over on smaller ones.
 */
export default function PhonePreview({ w, units, onClose }: { w: PreviewWorkout; units: "kg" | "lb"; onClose: () => void }) {
  const [shown, setShown] = useState<"kg" | "lb">(units);
  useEffect(() => setShown(units), [units]);
  const { data: library } = useLoad(() => store.listExercises().catch(() => [] as Exercise[]), []);
  const lib = useMemo(() => new Map((library || []).map(e => [exKey(e.name), e])), [library]);
  const blocks = useMemo(() => convertBlocks(w.blocks, units, shown), [w.blocks, units, shown]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="phone-wrap" role="dialog" aria-label={`Phone preview: ${w.title}`} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="phone-col">
        <div className="row phone-bar">
          <span className="small grow">What the client sees</span>
          <button className="iconbtn" onClick={onClose} aria-label="Close preview">✕</button>
        </div>
        <div className="phone">
          <div className="phone-notch" aria-hidden="true" />
          <div className="phone-screen">
            <WorkoutOverview title={w.title} minutes={w.minutes} blocks={blocks} units={shown} lib={lib} eyebrow={w.eyebrow} note={w.note}
              onBack={onClose} onStart={() => {}} />
          </div>
        </div>
        <div className="row phone-units">
          <span className="small">Athlete unit:</span>
          <div className="chips" role="group" aria-label="Units">
            {(["kg", "lb"] as const).map(u => <button key={u} className="chip" aria-pressed={shown === u} onClick={() => setShown(u)}>{u}</button>)}
          </div>
        </div>
      </div>
    </div>
  );
}
