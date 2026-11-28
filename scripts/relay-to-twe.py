# Convert a Relay program outline (as Claude reads it from Relay) into a Train With Euro program.
# Usage: python3 scripts/relay-to-twe.py programs/<name>.relay.txt programs/<name>.json "Title" START_DATE UNITS ["description"]
#   UNITS = lb or kg: loads in the other unit are converted and the original kept in the cue.
# The outline format, one workout per line:
#   W1:
#     D1: Workout title: Exercise 4x8 @20-28lb rpe=7, Other exercise 3 sets dur=20s, ...
import json, re, sys

src, out, title, start, units = sys.argv[1:6]
desc = sys.argv[6] if len(sys.argv) > 6 else ""

def has(name, *words): return any(w in name.lower() for w in words)

DRILL = ("hop", "jump", "skip", "sprint", "shuttle", "bound", "stride", "run", "jog", "walk", "bike", "amt", "rowing machine",
         "stretch", "rock", "switch", "rotation", "open book", "thread the needle", "puppy", "pike stretch", "couch", "split hold",
         "measurement", "airplane", "pass-through", "wrist", "pull-apart", "external rotation", "scapular", "dead bug",
         "landing", "snap-down", "patrick step", "spanish squat", "piriformis", "good morning (bodyweight)", "hang",
         "squat hold", "iso hold", "doorframe", "wall shoulder", "fartlek", "repeats", "a-skip", "plank", "tibialis",
         "calf raise", "lunge hold", "glute bridge", "y-raise", "t raise", "arm lift", "forward raise", "pull-over", "note")
NOT_DRILL = ("single-leg calf raise", "standing calf raise", "box jump")  # loaded/counted lifts despite matching a word above

CARDIO = ("easy run", "long run", "zone 2", "repeats", "fartlek", "treadmill run", "treadmill sprint", "rowing machine")

def kind(name, load):
    if has(name, *CARDIO): return "cardio"
    if has(name, *NOT_DRILL): return "lift"
    if load and not has(name, "hold", "carry"): return "lift"
    return "drill" if has(name, *DRILL) else "lift"

def muscles(n):
    n = n.lower()
    rules = [
        (("calf", "tibialis", "pogo", "ankle"), ["calves"]),
        (("copenhagen", "cossack", "adduct"), ["adductors", "core"]),
        (("hip thrust", "glute", "frog", "kickback", "abduction", "bridge", "hip airplane"), ["glutes", "hamstrings"]),
        (("rdl", "deadlift", "hamstring", "leg curl", "nordic", "good morning", "back extension", "hyperextension", "swing"), ["hamstrings", "glutes"]),
        (("squat", "lunge", "split", "step-up", "step up", "leg press", "leg extension", "patrick"), ["quads", "glutes"]),
        (("triceps", "pushdown", "diamond"), ["triceps"]),
        (("curl",), ["biceps"]),
        (("lateral raise", "shoulder press", "pike", "landmine", "standing press", "clean to press", "hspu", "forward raise", "y-raise", "t raise"), ["shoulders", "triceps"]),
        (("reverse fly", "pec deck", "pull to face", "pull-apart", "external rotation", "arm lift"), ["shoulders", "back"]),
        (("row", "pull", "pulldown", "lat ", "hang", "high pull", "pass-through"), ["back", "biceps"]),
        (("bench", "push-up", "push up", "dip", "chest", "press"), ["chest", "triceps"]),
        (("plank", "crunch", "dead bug", "v-up", "v-raise", "hollow", "pallof", "leg raise", "tuck", "hundred", "psoas", "rotational", "rock", "twist", "throw"), ["core"]),
        (("hop", "jump", "bound", "sprint", "shuttle", "skip", "run", "jog", "repeats", "stride", "snap-down", "landing"), ["quads", "glutes"]),
    ]
    for keys, m in rules:
        if any(k in n for k in keys): return m
    return []

def equipment(n, loaded):
    l = n.lower()
    if l.startswith(("db ", "dumbbell")) or " db " in l: return "dumbbell"
    if l.startswith("kb ") or " kb " in l or "kettlebell" in l: return "kettlebell"
    if l.startswith(("bb ", "ez ")) or has(n, "trap bar", "zercher", "barbell"): return "barbell"
    if l.startswith("cable"): return "cable"
    if has(n, "machine", "leg press", "pec deck", "leg curl", "leg extension", "v-squat", "pulldown", "abduction", "calf raise"): return "machine"
    if has(n, "band"): return "band"
    return "other" if loaded else "bodyweight"

SIDE = ("one-arm", "single-arm", "single-leg", "split squat", "rfe", "side plank", "copenhagen", "kickstand", "lateral hop",
        "skater", "cossack", "step-up", "straddle-sit", "half-kneeling", "side-lying")
ACCESSORY = ("curl", "triceps", "pushdown", "lateral raise", "reverse fly", "calf", "leg extension", "leg curl", "abduction",
             "kickback", "pull to face", "pec deck", "hug a tree", "zip-up", "chest expansion", "arm circles", "side-lying leg",
             "hundred", "glute bridge pulses")

KG = 2.20462
def conv(v, u):
    """Load in the program's units; returns (value, original text or None)."""
    if u == units: return num(v), None
    x = v * KG if u == "kg" else v / KG
    step = 2.5 if units == "lb" else 1
    return num(round(x / step) * step), f"{v:g} {u}"

def num(v):
    v = round(v, 2)
    return int(v) if v == int(v) else v

def dur(s):
    if s == "max": return "Max hold"
    s = int(s)
    if s >= 120: return f"{s // 60} min" + (f" {s % 60}s" if s % 60 else "")
    return f"{s}s"

TOKEN = re.compile(r" (\d+x\S+|\d+ sets?)(?=[ ,]|$)")

def item(txt):
    if txt.startswith("Note:"):
        return {"name": "Coach's note", "muscles": [], "equipment": "bodyweight", "sets": 1, "reps": "Read", "warmup": True, "cue": txt[5:].strip()}, "drill"
    m = TOKEN.search(txt)
    if not m: raise SystemExit(f"Can't read sets in: {txt!r}")
    name, rest = txt[:m.start()].strip(), txt[m.start():].strip()
    parts = [p.strip() for p in rest.split(" + ")]
    sets, reps, loads, rpes, rir, d, dist = 0, None, [], [], None, None, None
    for p in parts:
        mm = re.match(r"(\d+)(?:x(\S+)| sets?)", p)
        sets += int(mm.group(1))
        reps = reps or mm.group(2)
        for a, b, u in re.findall(r"@(?:bw\+)?([\d.]+)(?:-([\d.]+))?(kg|lb)", p): loads.append((float(a), float(b) if b else None, u))
        for a, b in re.findall(r"rpe=([\d.]+)(?:-([\d.]+))?", p): rpes.append((float(a) + float(b or a)) / 2)
        rr = re.search(r"rir=(\S+)", p); rir = rir or (rr and rr.group(1))
        dd = re.search(r"dur=(\w+?)s?(?=[ ,]|$)", p); d = d or (dd and dd.group(1))
        di = re.search(r"dist=(\S+)", p); dist = dist or (di and di.group(1))
    side = has(name, *SIDE)
    load = loads[0] if loads else None
    k = kind(name, load)
    o = {"name": name, "muscles": muscles(name), "equipment": equipment(name, bool(load))}
    cue = []
    if load:
        lo, orig = conv(load[0], load[2])
        o["load"] = lo
        hi = conv(load[1], load[2])[0] if load[1] else None
        rng = f"{lo:g}–{hi:g} {units}" if hi else f"{lo:g} {units}"
        if hi or orig:
            cue.append(f"Weight {rng}" + (f" (written as {load[0]:g}{'–' + format(load[1], 'g') if load[1] else ''} {load[2]})" if orig else "") +
                       (": start at the low end, move up when it feels easy." if hi else "."))
        if "bw+" in rest: cue.append("Added weight on top of bodyweight.")
    if rpes: o["rpe"] = round(max(rpes) * 2) / 2
    if rir: cue.append(f"Stop with {rir} rep{'s' if rir != '1' else ''} left in the tank.")
    if len(set(parts)) > 1:
        cue.append("As written: " + " + ".join(parts) + ".")
    amount = dur(d) if d else dist if dist else (reps if reps else "1")
    if amount and amount.lower() == "max": amount = "Max"
    if has(name, "zone 2", "easy run", "easy jog"): cue.insert(0, "Easy, conversational pace. You can talk in full sentences.")
    if k == "cardio":
        o.update(kind="cardio", sets=sets, reps=amount)
        if d and d != "max": o["targetSec"] = int(d)
        if dist:
            mm = re.match(r"([\d.]+)\s*(k?m|mi)$", dist)
            if mm: o["targetM"] = round(float(mm.group(1)) * (1000 if mm.group(2) == "km" else 1609 if mm.group(2) == "mi" else 1))
        o.pop("eachSide", None)
    elif k == "drill":
        o.update(warmup=True, sets=1, reps=(f"{sets} × {amount}" if sets > 1 else amount) + ("/side" if side and "/side" not in amount else ""))
    else:
        o.update(sets=sets, reps=amount)
        if side: o["eachSide"] = True
        if has(name, *ACCESSORY): o["accessory"] = True
    if cue: o["cue"] = " ".join(cue)
    return o, k

def strip(line):
    line = re.sub(r"\s*\[[a-z]+_[0-9a-f]+\]", "", line)
    return re.sub(r" · tags: .*$", "", line).strip()

def split_items(body):
    # split on ", " that starts a new exercise (capital letter or digit), but not inside "1x8 @bw + 1x9"
    return [p.strip() for p in re.split(r", (?=[A-Z0-9])", body) if p.strip()]

workouts, week, last_week = [], 0, {}
for raw in open(src):
    line = strip(raw)
    if not line or line.startswith("#"): continue
    m = re.match(r"W(\d+):\s*(?:same as W(\d+))?$", line)
    if m:
        week = int(m.group(1))
        if m.group(2):
            for w in [w for w in workouts if w["week"] == int(m.group(2))]:
                workouts.append(json.loads(json.dumps({**w, "week": week})))
        continue
    # shorthand: "D2 = W1" copies every workout of day 2 from week 1; "D2: Upper Push = W1" copies just that one
    m = re.match(r"D(\d+)(?:: (.+?))? = W(\d+)$", line)
    if m:
        day, t, frm = int(m.group(1)), m.group(2), int(m.group(3))
        src_ws = [w for w in workouts if w["week"] == frm and w["day"] == day and (not t or w["title"] == t)]
        if not src_ws: raise SystemExit(f"Nothing to copy for: {line!r}")
        for w in src_ws: workouts.append(json.loads(json.dumps({**w, "week": week})))
        continue
    m = re.match(r"D(\d+)(?: \w{3} \d{4}-\d\d-\d\d)?: (.+?): (.*)$", line)
    if not m: raise SystemExit(f"Can't read line: {line!r}")
    day, wtitle, body = int(m.group(1)), m.group(2), m.group(3)
    items = [item(p) for p in split_items(body)]
    blocks = []
    for o, k in items:
        if not blocks or blocks[-1]["kind"] != k: blocks.append({"kind": k, "items": []})
        blocks[-1]["items"].append(o)
    only_cardio = all(has(o["name"], "run", "jog", "walk", "repeats", "stride", "sprint", "bike", "amt", "fartlek") for o, _ in items)
    for i, b in enumerate(blocks):
        k = b.pop("kind")
        names = " ".join(o["name"].lower() for o in b["items"])
        if k == "cardio": b["title"] = "Conditioning" if "rowing" in names else "Run"
        elif k == "lift": b["title"] = "Power and strength" if any(w in names for w in ("swing", "clean", "throw", "snatch", "box jump")) else "Strength"
        elif only_cardio: b["title"] = "Run"
        elif i == 0 and len(blocks) > 1: b["title"] = "Warm-up and prep"
        elif i == len(blocks) - 1 and i > 0: b["title"] = "Finisher"
        elif any(w in names for w in ("hop", "jump", "bound", "sprint", "shuttle", "skip", "snap")): b["title"] = "Speed and power"
        else: b["title"] = "Mobility" if any(w in names for w in ("stretch", "split", "rock", "airplane")) else "Conditioning"
    mins = sum(int(x) for o, k in items if k != "cardio" for x in re.findall(r"(\d+) min", o["reps"]))
    lifts = sum(1 for _, k in items if k == "lift")
    cardio_min = sum(o.get("targetSec", 0) * o["sets"] for o, k in items if k == "cardio") // 60 + sum(o["sets"] * 3 for o, k in items if k == "cardio" and "targetM" in o)
    drills = sum(1 for _, k in items if k == "drill")
    minutes = max(20, cardio_min + mins + 5) if only_cardio else min(110, 15 + lifts * 7 + drills * 3 + mins + cardio_min)
    workouts.append({"week": week, "day": day, "title": wtitle, "minutes": minutes, "blocks": blocks})

weeks = max(w["week"] for w in workouts)
prog = {"title": title, "startDate": start, "weeks": weeks, "units": units, "description": desc, "workouts": workouts}
json.dump(prog, open(out, "w"), separators=(",", ":"), ensure_ascii=False)
print(f"{title}: {weeks} weeks, {len(workouts)} workouts, {sum(len(b['items']) for w in workouts for b in w['blocks'])} items")
