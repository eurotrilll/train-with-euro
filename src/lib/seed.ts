/* Demo data so the app works before Supabase is connected. Fictional client. */
import type { Block, ClientSettings, Exercise, Profile, Program, Rx, Workout } from "./types";
import { addDays, ymd } from "./util";

export const DEMO_COACH: Profile = { id: "coach-euro", name: "Euro", role: "coach", email: "eurotrilll@gmail.com" };
export const DEMO_CLIENT: Profile = { id: "client-sam", name: "Sam (demo)", role: "client", email: "sam@example.com" };

export const defaultSettings = (clientId: string): ClientSettings => ({
  clientId, painEnabled: false, painLimits: [], autoApplyToday: true, units: "kg", steps: {}, rules: "", tags: [],
});

const r = (o: Partial<Rx> & Pick<Rx, "id" | "name">): Rx => ({
  muscles: [], equipment: "dumbbell", sets: 3, reps: "8-10", rpe: 7, restSec: 90, ...o,
} as Rx);

const warm = (id: string, name: string, reps: string, cue: string): Rx =>
  r({ id, name, reps, sets: 1, warmup: true, muscles: [], equipment: "bodyweight", rpe: undefined, restSec: 0, cue });

function dayA(w: number): Block[] {
  const s = w === 1 ? 2 : 3;
  return [
    { title: "Warm-up · floor to standing", items: [
      warm("a-w1", "Dead bug", "6/side", "Lie on your back, low back pressed into the floor. Reach one arm back and the opposite leg out, slowly."),
      warm("a-w2", "Half-kneeling hip flexor stretch", "30s/side", "Tuck your tailbone and squeeze the back glute until the front of that hip stretches."),
      warm("a-w3", "Goblet squat hold", "2 × 20s", "Sit deep, heels down, chest up. Push your knees out with your elbows."),
    ] },
    { title: "Main strength", items: [
      r({ id: "a-sq", name: "Goblet squat", muscles: ["quads", "glutes"], equipment: "kettlebell", sets: s + 1, reps: "8-10", load: 16, rpe: 7 + (w > 2 ? 1 : 0),
        painAreas: ["knee"], swaps: ["Box squat", "Spanish squat hold"], travelSwap: "Hotel DB goblet squat",
        cue: "Bell at your chest. Sit straight down for 3 seconds, pause, stand up. Heels stay down." }),
      r({ id: "a-bp", name: "DB bench press", muscles: ["chest", "triceps"], sets: s + 1, reps: "8-10", load: 14, rpe: 7,
        painAreas: ["shoulder"], swaps: ["Neutral-grip floor press", "Push-ups"], travelSwap: "Push-ups · 3 sec down",
        cue: "Shoulder blades squeezed together. Lower for 3 seconds to just above your chest, press up." }),
      r({ id: "a-row", name: "Chest-supported DB row", muscles: ["back", "biceps"], sets: s + 1, reps: "10-12", load: 12, rpe: 7,
        travelSwap: "Single-arm DB row", cue: "Chest on the bench. Pull your elbows toward your hips, squeeze 1 second." }),
    ] },
    { title: "Build", items: [
      r({ id: "a-rdl", name: "DB Romanian deadlift", muscles: ["hamstrings", "glutes"], sets: s, reps: "10-12", load: 16, rpe: 7,
        painAreas: ["low back"], swaps: ["Hip thrust"], cue: "Soft knees, hips back, dumbbells close to your legs." }),
      r({ id: "a-lat", name: "Cable lateral raise", muscles: ["shoulders"], equipment: "cable", sets: s, reps: "12-15", load: 5, rpe: 8, accessory: true,
        eachSide: true, travelSwap: "DB lateral raise", cue: "Lift to shoulder height in 2 seconds, lower in 3. Don't shrug." }),
    ] },
  ];
}

function dayB(w: number): Block[] {
  const s = w === 1 ? 2 : 3;
  return [
    { title: "Warm-up · floor to standing", items: [
      warm("b-w1", "Glute bridge", "2 × 10", "Push through your heels, squeeze 2 seconds at the top."),
      warm("b-w2", "Couch stretch", "30s/side", "Back knee on a pad, torso tall, squeeze the back glute."),
      warm("b-w3", "Band pull-aparts", "2 × 15", "Arms straight, pull the band to your chest."),
    ] },
    { title: "Main strength", items: [
      r({ id: "b-ht", name: "Hip thrust", muscles: ["glutes", "hamstrings"], equipment: "barbell", sets: s + 1, reps: "8-10", load: 60, rpe: 8,
        travelSwap: "Single-leg hip thrust", cue: "Upper back on the bench, chin tucked. Push through your heels, squeeze 2 seconds at the top." }),
      r({ id: "b-ip", name: "Incline DB press", muscles: ["chest", "shoulders"], sets: s + 1, reps: "8-10", load: 12, rpe: 7,
        painAreas: ["shoulder"], swaps: ["Neutral-grip floor press"], travelSwap: "Feet-elevated push-ups",
        cue: "Bench at 30°. Lower for 3 seconds, pause, press up. Butt stays on the seat." }),
      r({ id: "b-lp", name: "Lat pulldown", muscles: ["back", "biceps"], equipment: "machine", sets: s + 1, reps: "10-12", load: 35, rpe: 7,
        painAreas: ["shoulder"], swaps: ["Seated cable row"], travelSwap: "Band lat pulldown",
        cue: "Pull the bar to your upper chest by driving your elbows toward your back pockets." }),
    ] },
    { title: "Shape", superset: true, items: [
      r({ id: "b-hc", name: "Hammer curl", muscles: ["biceps"], sets: s, reps: "10-12", load: 8, rpe: 8, accessory: true, cue: "Elbows at your sides, 3 seconds down." }),
      r({ id: "b-pd", name: "Cable pushdown", muscles: ["triceps"], equipment: "cable", sets: s, reps: "10-12", load: 15, rpe: 8, accessory: true,
        travelSwap: "Band pushdown", cue: "Elbows pinned to your sides, push down until your arms are straight." }),
    ] },
  ];
}

function dayC(w: number): Block[] {
  const s = w === 1 ? 2 : 3;
  return [
    { title: "Warm-up · floor to standing", items: [
      warm("c-w1", "90/90 hip switches", "2 × 6/side", "Sit tall, rotate both knees to one side, then the other."),
      warm("c-w2", "Knee-over-toe ankle rocks", "2 × 10/side", "Front knee pushes over your toes, heel stays down."),
    ] },
    { title: "Legs", items: [
      r({ id: "c-rfe", name: "Rear-foot elevated split squat", muscles: ["quads", "glutes"], sets: s, reps: "8-10", load: 10, rpe: 7, eachSide: true,
        painAreas: ["knee"], swaps: ["Reverse lunge", "Step-up"], travelSwap: "Hotel DB split squat",
        cue: "Back foot on a bench. Lower until your back knee is an inch off the floor, pause, stand up. Weaker leg first." }),
      r({ id: "c-ham", name: "Lying hamstring curl", muscles: ["hamstrings"], equipment: "machine", sets: s, reps: "10-12", load: 30, rpe: 8,
        travelSwap: "Slider hamstring curl", cue: "Curl your heels to your glutes, squeeze 1 second, lower over 3 seconds." }),
      r({ id: "c-calf", name: "Single-leg calf raise", muscles: ["calves"], equipment: "bodyweight", sets: s, reps: "12-15", rpe: 8, accessory: true, eachSide: true,
        cue: "Front of your foot on a step. 2 seconds up, 2 seconds down, all the way down." }),
      r({ id: "c-cop", name: "Copenhagen plank", muscles: ["adductors", "core"], equipment: "bodyweight", sets: 2, reps: "20s", accessory: true,
        cue: "Top knee on the bench. Hips high, body in one straight line." }),
    ] },
  ];
}

export function demoProgram(clientId: string, today = new Date()): { program: Program; workouts: Workout[] } {
  // start on the most recent Tuesday so the demo has a workout "today" or soon
  const d = new Date(today); d.setHours(0, 0, 0, 0);
  const back = (d.getDay() + 7 - 2) % 7;
  const start = addDays(d, -back - 7); // we're in week 2
  const program: Program = { id: "prog-demo", clientId, title: "Winter Strength (demo)", startDate: ymd(start), weeks: 4 };
  const workouts: Workout[] = [];
  for (let w = 1; w <= 4; w++) {
    workouts.push({ id: `wk${w}-a`, programId: program.id, week: w, day: 1, title: "Full-Body Strength", minutes: 60, blocks: dayA(w) });
    workouts.push({ id: `wk${w}-b`, programId: program.id, week: w, day: 3, title: "Upper + Glutes", minutes: 55, blocks: dayB(w) });
    workouts.push({ id: `wk${w}-c`, programId: program.id, week: w, day: 5, title: "Legs", minutes: 45, blocks: dayC(w) });
  }
  // give each week its own exercise ids so patches target one week only
  for (const wk of workouts) for (const b of wk.blocks) for (const it of b.items) it.id = `${wk.id}-${it.id}`;
  return { program, workouts };
}

/** Sample library entries for demo mode (no videos: uploads need the live app). */
export const DEMO_LIBRARY: Exercise[] = [
  {
    id: "lib-goblet", name: "Goblet squat", equipment: "kettlebell", tags: [],
    primary: ["quads", "glutes"], secondary: ["adductors", "core"],
    cues: "Hold the bell against your chest, elbows pointing down\nFeet a bit wider than your hips, toes turned out a little\nSit down between your heels until your elbows touch your knees\nPush the floor away to stand up tall",
  },
  {
    id: "lib-hipthrust", name: "Hip thrust", equipment: "barbell", tags: [],
    primary: ["glutes"], secondary: ["hamstrings", "core"],
    cues: "Upper back on the bench, bar across your hip crease\nFeet flat, shins straight up and down at the top\nTuck your chin and drive your hips up until your body is a straight line\nSqueeze your butt for one second, then lower slowly",
  },
];
