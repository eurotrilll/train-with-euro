import { lazy, Suspense } from "react";
import type { Muscle } from "../lib/types";

// The anatomical drawing is large, so it loads only when a muscle map is on screen.
const MuscleMap = lazy(() => import("./MuscleMap"));

export default function LazyMuscleMap(props: { primary: Muscle[]; secondary?: Muscle[] }) {
  return (
    <Suspense fallback={<div className="small mute center" style={{ minHeight: 200 }}>Loading muscle map…</div>}>
      <MuscleMap {...props} />
    </Suspense>
  );
}
