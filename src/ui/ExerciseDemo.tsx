import type { Exercise } from "../lib/types";
import { videoSrc, youtubeEmbed } from "../lib/store";
import MuscleMap from "./LazyMuscleMap";

/** Looping demo video (uploaded or YouTube). */
export function DemoVideo({ ex }: { ex: Pick<Exercise, "videoKey" | "youtubeUrl" | "name"> }) {
  if (ex.videoKey) {
    return (
      <video className="demo" src={videoSrc(ex.videoKey)} autoPlay loop muted playsInline controls preload="metadata"
        aria-label={`${ex.name} demo`} />
    );
  }
  const yt = ex.youtubeUrl ? youtubeEmbed(ex.youtubeUrl) : null;
  if (yt) {
    return (
      <div className="demo yt">
        <iframe src={yt} title={`${ex.name} demo`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
      </div>
    );
  }
  return null;
}

/** Everything a client needs to do the move: video, cues, muscle map. */
export default function ExerciseDemo({ ex, extraCue }: { ex: Exercise; extraCue?: string }) {
  const cues = ex.cues.split("\n").map(c => c.trim()).filter(Boolean);
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      <DemoVideo ex={ex} />
      {extraCue && <div className="cue"><b>From Euro:</b> {extraCue}</div>}
      {cues.length > 0 && (
        <ol className="cues">{cues.map((c, i) => <li key={i}>{c}</li>)}</ol>
      )}
      {ex.primary.length + ex.secondary.length > 0 && <MuscleMap primary={ex.primary} secondary={ex.secondary} />}
    </div>
  );
}
