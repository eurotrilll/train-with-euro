/* Euro's daily dynamic warm-up ("Essential Spring Morning", a somatic routine).
   One video (public/warmup/morning.mp4); each move loops its own part of it.
   Timings are seconds into the video. "easier" is the version for stiff or new clients. */

export interface WarmupMove {
  name: string;
  cue: string;          // Euro's words from the video, then how to do it
  how: string;
  easier: string;
  start: number;        // video segment that shows this move
  end: number;
  seconds: number;      // how long to do it
}

export const WARMUP = {
  title: "Morning warm-up",
  subtitle: "Euro's somatic routine · 10 moves · about 5 minutes",
  video: "/warmup/morning.mp4",
  poster: "/warmup/morning.jpg",
  outro: "Lead the day with your energy clear and vibrations high :)",
  moves: [
    { name: "Lil Jumps", cue: "Stay light", how: "Small, quiet hops on the balls of your feet. Loose arms, soft knees.", easier: "Heel bounces: stay on your toes and bounce without leaving the floor.", start: 4.5, end: 8, seconds: 25 },
    { name: "Lil Twist Jumps", cue: "Rotate easy", how: "Little hops, twisting your hips one way and your shoulders the other.", easier: "Feet planted: twist side to side and let your arms swing.", start: 8, end: 10.4, seconds: 25 },
    { name: "Around the World", cue: "Open up, lengthen", how: "Big slow circles with your arms and upper body: reach long, side bend, rotate, and come back around.", easier: "Smaller circles, one hand on your hip for the side bends.", start: 10.5, end: 16, seconds: 30 },
    { name: "Spinal Waves", cue: "Segment your spine", how: "Roll down and back up one segment at a time and let your arms follow the wave.", easier: "Hands on your thighs and make the waves small.", start: 16, end: 20.4, seconds: 25 },
    { name: "Ballerina Squat", cue: "Find your center", how: "Toes turned out, sink into a squat, then rise tall with your arms overhead and out wide.", easier: "Hold a wall or chair and only go as low as feels good.", start: 20.5, end: 25.4, seconds: 25 },
    { name: "Chop Lunges", cue: "Cross-body power", how: "Step into a lunge as both hands chop across your body, then drive up and reach overhead. Switch sides.", easier: "Stay in a split stance (no stepping) and just chop across.", start: 25.5, end: 33.3, seconds: 30 },
    { name: "Shinbox to Hip Extension", cue: "Rotate your hips", how: "Sit in a 90/90, rotate your knees side to side, then rise up onto your knees and squeeze your glutes.", easier: "Hands behind you for support and skip the rise.", start: 33.5, end: 40.2, seconds: 30 },
    { name: "Butterfly Openers", cue: "Release", how: "Soles of your feet together: fold forward, then roll up slowly and open your chest to the sky.", easier: "Sit on a cushion or step, hands behind you.", start: 40.3, end: 44.3, seconds: 25 },
    { name: "Dynamic Horse Stance", cue: "Sit deep, knees out, settle in", how: "Wide stance, sit down between your heels, push your knees out and shift slowly side to side.", easier: "Higher stance, hands on your thighs.", start: 44.5, end: 51.2, seconds: 30 },
    { name: "Somatic Taps", cue: "15 taps each, with a low humming sound", how: "Tap down each arm and each leg, 15 taps each, humming low as you go. Pretend you're Kid Cudi.", easier: "Same: go at your own pace.", start: 51.3, end: 57.8, seconds: 40 },
  ] as WarmupMove[],
};

export const warmupMinutes = () => Math.round(WARMUP.moves.reduce((n, m) => n + m.seconds, 0) / 60);

/* streak: the days this person finished it, kept on their phone */
const KEY = "twe-warmup-days";
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export function warmupDays(): string[] { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } }
export function markWarmupDone(): void { try { const d = new Set(warmupDays()); d.add(today()); localStorage.setItem(KEY, JSON.stringify([...d].sort().slice(-120))); } catch { /* ignore */ } }
export const warmupDoneToday = () => warmupDays().includes(today());
/** Days in a row up to today (or yesterday, if not done yet today) */
export function warmupStreak(days = warmupDays(), now = new Date()): number {
  const set = new Set(days);
  const d = new Date(now); d.setHours(12);
  const fmt = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  if (!set.has(fmt(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(fmt(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
