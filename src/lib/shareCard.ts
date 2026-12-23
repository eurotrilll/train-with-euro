/* The picture clients share after a workout: 1080×1920, sized for a story. Drawn on the phone, nothing is uploaded. */
import type { PR } from "./engine";
import type { Recap } from "./recap";

const W = 1080, H = 1920, X = 90;
const HEAD = `Archivo, "Arial Narrow", system-ui, sans-serif`;
const BODY = `Inter, system-ui, sans-serif`;

function wrap(c: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    const t = line ? `${line} ${w}` : w;
    if (line && c.measureText(t).width > max) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
/** Shrink the text until it fits on one line */
function fit(c: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, max: number) {
  do { c.font = `${weight} ${size}px ${family}`; size -= 2; } while (size > 24 && c.measureText(text).width > max);
}
const image = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

export async function shareCard({ title, date, recap, prs, units }: { title: string; date: string; recap: Recap; prs: PR[]; units: string }): Promise<Blob> {
  await Promise.all([`900 100px Archivo`, `800 60px Archivo`, `600 40px Inter`].map(f => document.fonts?.load(f).catch(() => [])));
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#000"; c.fillRect(0, 0, W, H);
  c.textBaseline = "alphabetic";

  const logo = await image("/icons/logo.png").catch(() => null);
  if (logo) c.drawImage(logo, X, 250, 210, 210);

  // workout name
  c.fillStyle = "#fff";
  let size = 132, lines: string[];
  do { c.font = `900 ${size}px ${HEAD}`; lines = wrap(c, title.toUpperCase(), W - X * 2); size -= 6; }
  while (size > 60 && (lines.length > 3 || lines.some(l => c.measureText(l).width > W - X * 2)));
  size += 6;
  let y = 560 + size * 0.75;
  for (const l of lines.slice(0, 3)) { c.fillText(l, X, y); y += size * 0.98; }
  c.font = `600 40px ${BODY}`; c.fillStyle = "#bdb9b1";
  c.fillText(date, X, y - size * 0.98 + 78);
  y = y - size * 0.98 + 78;

  // the numbers
  const stats = [
    recap.minutes ? [String(recap.minutes), "minutes"] : null,
    recap.lifted ? [recap.lifted.toLocaleString("en-US"), `${units} lifted`] : null,
    [String(recap.sets), recap.sets === 1 ? "set" : "sets"],
  ].filter(Boolean) as [string, string][];
  y += 80;
  c.strokeStyle = "#fff"; c.lineWidth = 4;
  c.beginPath(); c.moveTo(X, y); c.lineTo(W - X, y); c.stroke();
  const col = (W - X * 2) / stats.length;
  stats.forEach(([n, label], i) => {
    c.fillStyle = "#fff"; fit(c, n, 900, 108, HEAD, col - 30); c.fillText(n, X + col * i, y + 130);
    c.fillStyle = "#bdb9b1"; c.font = `600 36px ${BODY}`; c.fillText(label, X + col * i, y + 186);
  });
  y += 260;

  // records, on a white block so they're the first thing you see
  if (prs.length) {
    const show = prs.slice(0, 3), h = 116 + show.length * 72;
    c.fillStyle = "#fff"; c.fillRect(X, y, W - X * 2, h);
    c.fillStyle = "#000"; c.font = `900 46px ${HEAD}`;
    c.fillText(prs.length === 1 ? "New personal record" : `${prs.length} new personal records`, X + 40, y + 74);
    show.forEach((p, i) => {
      const yy = y + 146 + i * 72, val = `${p.value} ${units}${p.kind === "e1rm" ? " est. max" : ""}`;
      c.font = `800 38px ${HEAD}`; const vw = c.measureText(val).width;
      c.textAlign = "right"; c.fillText(val, W - X - 40, yy); c.textAlign = "left";
      fit(c, p.name, 600, 38, BODY, W - X * 2 - 110 - vw); c.fillText(p.name, X + 40, yy);
    });
  }

  c.fillStyle = "#fff"; c.font = `800 44px ${HEAD}`; c.fillText("trainwitheuro.app", X, 1650);
  return new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error("Couldn't make the picture"))), "image/png"));
}

/** Opens the phone's share sheet; on computers that can't share pictures, saves it instead. */
export async function sharePicture(blob: Blob, name: string): Promise<"shared" | "saved" | "cancelled"> {
  const file = new File([blob], name, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return "shared"; }
    catch (e: any) { if (e?.name === "AbortError") return "cancelled"; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "saved";
}
