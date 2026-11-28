import Body from "react-muscle-highlighter";
import type { Muscle } from "../lib/types";

/* Anatomical muscle map, front and back (react-muscle-highlighter, MIT).
   Grey body · red = main muscles doing the work · light red = muscles helping or holding position. */

const RED = "#d62828";
const LIGHT = "#f4a7a7";
const GREY = "#8b9099";
const SKIN = "#a9adb4"; // head, hands, feet, joints: a touch lighter so muscles stand out

type Slug =
  | "abs" | "adductors" | "ankles" | "biceps" | "calves" | "chest" | "deltoids" | "feet" | "forearm" | "gluteal"
  | "hamstring" | "hands" | "hair" | "head" | "knees" | "lower-back" | "neck" | "obliques" | "quadriceps"
  | "tibialis" | "trapezius" | "triceps" | "upper-back";

const ALL: Slug[] = [
  "abs", "adductors", "ankles", "biceps", "calves", "chest", "deltoids", "feet", "forearm", "gluteal",
  "hamstring", "hands", "hair", "head", "knees", "lower-back", "neck", "obliques", "quadriceps",
  "tibialis", "trapezius", "triceps", "upper-back",
];
const NON_MUSCLE = new Set<Slug>(["hair", "head", "hands", "feet", "knees", "ankles", "neck"]);

/** App muscle groups → regions on the anatomical figure */
const REGIONS: Record<Muscle, Slug[]> = {
  chest: ["chest"],
  back: ["upper-back", "trapezius"],
  shoulders: ["deltoids"],
  biceps: ["biceps"],
  triceps: ["triceps"],
  quads: ["quadriceps"],
  hamstrings: ["hamstring"],
  glutes: ["gluteal"],
  calves: ["calves"],
  core: ["abs", "obliques", "lower-back"],
  adductors: ["adductors"],
};

function colorsFor(primary: Muscle[], secondary: Muscle[]) {
  const p = new Set(primary.flatMap(m => REGIONS[m] || []));
  const s = new Set(secondary.flatMap(m => REGIONS[m] || []));
  return ALL.map(slug => ({
    slug,
    color: p.has(slug) ? RED : s.has(slug) ? LIGHT : NON_MUSCLE.has(slug) ? SKIN : GREY,
  }));
}

export default function MuscleMap({ primary, secondary = [] }: { primary: Muscle[]; secondary?: Muscle[] }) {
  const data = colorsFor(primary, secondary.filter(m => !primary.includes(m)));
  const label = [
    primary.length ? `Main: ${primary.join(", ")}` : "",
    secondary.length ? `Helping: ${secondary.join(", ")}` : "",
  ].filter(Boolean).join(". ");
  return (
    <div role="img" aria-label={label || "Muscle map"}>
      <div className="musclemap" aria-hidden="true">
        {(["front", "back"] as const).map(side => (
          <div key={side}>
            <Body data={data as any} side={side} gender="male" border="none" defaultFill={GREY} />
            <div className="small mute center" style={{ fontWeight: 700 }}>{side === "front" ? "Front" : "Back"}</div>
          </div>
        ))}
      </div>
      <div className="row small mute" style={{ justifyContent: "center", marginTop: 6, gap: 14 }}>
        <span><Dot c={RED} /> Main muscles</span>
        <span><Dot c={LIGHT} /> Helping</span>
      </div>
    </div>
  );
}

const Dot = ({ c }: { c: string }) =>
  <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: c, verticalAlign: "-1px" }} />;
