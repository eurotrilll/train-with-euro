import { useEffect } from "react";

/** Signed out at an address that doesn't exist (a typo or an old link) */
export default function NotFound() {
  useEffect(() => {
    const title = document.title;
    const m = document.head.appendChild(Object.assign(document.createElement("meta"), { name: "robots", content: "noindex" }));
    document.title = "Page not found · Train With Euro";
    return () => { document.title = title; m.remove(); };
  }, []);
  return (
    <div className="joinpage">
      <div className="stack" style={{ width: "100%", maxWidth: 380 }}>
        <img src="/icons/logo.png" alt="Train With Euro" className="joinlogo" />
        <h1 className="center" style={{ fontSize: 28 }}>Page not found</h1>
        <p className="center" style={{ color: "#bdb9b1" }}>There's nothing at this address. Check the link, or start here.</p>
        <a className="btn block paperbtn" href="/">Apply for coaching</a>
        <p className="center" style={{ marginTop: 16 }}><a href="/start" style={{ color: "#fff" }}>See results and prices</a></p>
      </div>
    </div>
  );
}
