/** Pull still frames out of a video file in the browser, so only small JPEGs are uploaded. */
export async function extractFrames(file: File, count = 8, width = 360): Promise<string[]> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url; video.muted = true; video.playsInline = true; video.preload = "auto";
  try {
    await new Promise<void>((res, rej) => {
      video.onloadedmetadata = () => res();
      video.onerror = () => rej(new Error("This video can't be read here. Try a shorter clip or a different format."));
    });
    const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const h = Math.round((video.videoHeight / (video.videoWidth || 1)) * width) || width;
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      const t = Math.min(dur - 0.05, (dur * (i + 0.5)) / count);
      await new Promise<void>(res => { video.onseeked = () => res(); video.currentTime = Math.max(0, t); });
      ctx.drawImage(video, 0, 0, width, h);
      out.push(canvas.toDataURL("image/jpeg", 0.6));
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
