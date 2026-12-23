import { useEffect, useState } from "react";
import { openingDue, openingSeen } from "../lib/opening";

/** Logo turns on white, the gym fades in behind it, "Welcome to Range Gang" wipes in, then the app.
    The app loads underneath meanwhile. Any tap or key skips it. Timings are in styles.css (.opening). */
export default function Opening() {
  const [show, setShow] = useState(openingDue);
  const [skip, setSkip] = useState(false);

  useEffect(() => {
    if (!show) return;
    openingSeen();
    const onKey = () => setSkip(true);
    window.addEventListener("keydown", onKey);
    // Safety net: never leave it covering the app if the browser drops the last animation
    const t = setTimeout(() => setShow(false), 6000);
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(t); };
  }, [show]);

  if (!show) return null;
  return (
    <div className={`opening${skip ? " skip" : ""}`} aria-hidden="true" onClick={() => setSkip(true)}
      onAnimationEnd={e => { if (e.target === e.currentTarget) setShow(false); }}>
      <img className="op-coin" src="/icons/logo.png" alt="" />
      <div className="op-scene">
        <video src="/landing/dips.mp4" poster="/landing/dips.jpg" autoPlay muted loop playsInline tabIndex={-1} />
        <div className="op-shade" />
        <img className="op-mark" src="/icons/logo-white.png" alt="" />
        <p className="op-hi"><span>Welcome to</span><span>Range Gang</span></p>
      </div>
    </div>
  );
}
