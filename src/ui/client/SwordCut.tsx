import { useEffect, type AnimationEvent } from "react";

/** How long the cut runs, start to finish (keep in step with .cut in styles.css) */
export const CUT_MS = 1900;
export const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Workout finished: a black screen, one blade stroke, and the two halves slide apart to show the results.
 * Tap anywhere to skip. Not shown to people who've asked their phone for less motion.
 */
export default function SwordCut({ onEnd }: { onEnd: () => void }) {
  useEffect(() => {
    // a short buzz as the blade lands (Android only: iPhones don't allow it from a web app)
    const t = window.setTimeout(() => { try { navigator.vibrate?.([25, 260, 45]); } catch { /* not supported */ } }, 520);
    return () => window.clearTimeout(t);
  }, []);
  const end = (e: AnimationEvent) => { if (e.target === e.currentTarget) onEnd(); };
  return (
    <div className="cut" aria-hidden="true" onClick={onEnd} onAnimationEnd={end}>
      <div className="cut-half top"><span>Done</span></div>
      <div className="cut-half bottom"><span>Done</span></div>
      <div className="cut-half whole"><span>Done</span></div>
      <svg className="cut-blade" viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points="-2,62.5 60,43.6 102,37.5 60,50.4" opacity=".28" />
        <polygon points="-2,62.5 60,45.9 102,37.5 60,48.1" />
      </svg>
    </div>
  );
}
