# Convert a Relay program outline (as Claude reads it from Relay) into a Train With Euro program.
# Usage: python3 scripts/relay-to-twe.py programs/<name>.relay.txt programs/<name>.json
# Then paste the .json into Coach -> client -> Add a program. Weights are in lb: set the client to lb.
import json, re, sys
# name: (muscles, equipment, eachSide, painAreas, kind)  kind: drill = tick-off item (no weight logging), lift = sets table
M = {
 "Pogo Hops": (["calves"], "bodyweight", False, ["ankle"], "drill"),
 "A-Skip": (["quads"], "bodyweight", False, [], "drill"),
 "Lateral Hop to Stick": (["glutes","adductors"], "bodyweight", True, ["knee","ankle"], "drill"),
 "Broad Jump": (["glutes","quads"], "bodyweight", False, ["knee"], "drill"),
 "Sprint to Stop": (["hamstrings","quads"], "bodyweight", False, ["hamstring"], "drill"),
 "DB RFE Split Squat": (["quads","glutes"], "dumbbell", True, ["knee"], "lift"),
 "BB Hip Thrust": (["glutes","hamstrings"], "barbell", False, ["low back"], "lift"),
 "KB One-Arm Single-Leg RDL": (["hamstrings","glutes"], "kettlebell", True, ["low back"], "lift"),
 "Nordic Hamstring Curl": (["hamstrings"], "bodyweight", False, ["knee","hamstring"], "lift"),
 "Copenhagen Plank": (["adductors","core"], "bodyweight", True, [], "drill"),
 "Easy Run (Zone 2)": (["calves"], "other", False, ["knee","ankle"], "drill"),
 "DB Incline Bench Press": (["chest","triceps","shoulders"], "dumbbell", False, ["shoulder"], "lift"),
 "Dips": (["triceps","chest"], "bodyweight", False, ["shoulder","elbow"], "lift"),
 "Cable One-Arm Lateral Raise": (["shoulders"], "cable", True, ["shoulder"], "lift"),
 "Pull-up (Over)": (["back","biceps"], "bodyweight", False, ["shoulder","elbow"], "lift"),
 "DB One-Arm Row": (["back","biceps"], "dumbbell", True, [], "lift"),
 "DB Reverse Fly": (["shoulders","back"], "dumbbell", False, [], "lift"),
 "EZ Bar Biceps Curl": (["biceps"], "barbell", False, ["elbow"], "lift"),
 "Cable Triceps Pushdown": (["triceps"], "cable", False, ["elbow"], "lift"),
 "400 m Repeats": (["quads","hamstrings"], "other", False, ["knee","ankle"], "drill"),
 "5-10-5 Shuttle": (["quads","adductors"], "bodyweight", False, ["knee","ankle"], "drill"),
 "MB Rotational Hip Throw": (["core","glutes"], "other", False, ["low back"], "lift"),
 "KB One-Arm Clean to Press": (["shoulders","glutes"], "kettlebell", True, ["shoulder"], "lift"),
 "KB Swing": (["glutes","hamstrings"], "kettlebell", False, ["low back"], "lift"),
 "V-Squat Machine (Hammer Strength MTS)": (["quads","glutes"], "machine", False, ["knee"], "lift"),
 "Zercher Lunge": (["quads","glutes"], "barbell", True, ["knee"], "lift"),
 "Leg Curl": (["hamstrings"], "machine", False, [], "lift"),
 "Standing Calf Raise": (["calves"], "machine", False, [], "lift"),
}
ACCESSORY = {"Cable One-Arm Lateral Raise","DB Reverse Fly","EZ Bar Biceps Curl","Cable Triceps Pushdown","Leg Curl","Standing Calf Raise","Copenhagen Plank"}
names = sorted(M, key=len, reverse=True)

def dur(s):
    s = int(s)
    return f"{s//60} min" if s >= 120 and s % 60 == 0 else f"{s//60} min {s%60}s" if s >= 120 else f"{s}s"

def item(txt):
    name = next(n for n in names if txt.startswith(n + " "))
    rest = txt[len(name):].strip()
    mus, eq, side, pain, kind = M[name]
    o = {"name": name, "muscles": mus, "equipment": eq}
    m = re.match(r"(\d+)(?:x(\S+)| sets?)", rest)
    sets, reps = int(m.group(1)), m.group(2)
    d = re.search(r"dur=(\d+)s", rest); dist = re.search(r"dist=(\S+)", rest)
    rpe = re.search(r"rpe=([\d.]+)(?:-([\d.]+))?", rest)
    load = re.search(r"@([\d.]+)(?:-([\d.]+))?lb", rest)
    cue = []
    amount = dur(d.group(1)) if d else dist.group(1) if dist else reps
    if load:
        o["load"] = float(load.group(1)) if "." in load.group(1) else int(load.group(1))
        if load.group(2): cue.append(f"Weight range {load.group(1)}–{load.group(2)} lb: start at {load.group(1)}, move up when it feels easy.")
    if rpe:
        lo, hi = float(rpe.group(1)), float(rpe.group(2) or rpe.group(1))
        o["rpe"] = round((lo + hi) / 2 * 2) / 2
        if hi != lo: cue.append(f"Effort RPE {rpe.group(1)}–{rpe.group(2)}.")
    if name == "Easy Run (Zone 2)": cue.insert(0, "Zone 2: easy, conversational pace. You can talk in full sentences.")
    if pain: o["painAreas"] = pain
    if kind == "drill":
        o.update(warmup=True, sets=1, reps=(f"{sets} × {amount}" if sets > 1 else amount) + ("/side" if side else ""))
    else:
        o.update(sets=sets, reps=amount)
        if side: o["eachSide"] = True
        if name in ACCESSORY: o["accessory"] = True
    if cue: o["cue"] = " ".join(cue)
    return o, kind

workouts = []; week = 0
for line in open(sys.argv[1]):
    line = line.strip()
    if not line: continue
    if re.match(r"W\d+:", line): week = int(line[1:-1]); continue
    m = re.match(r"D(\d+): ([^:]+): (.*)", line)
    day, title, body = int(m.group(1)), m.group(2), m.group(3)
    parts = [p.strip() for p in re.split(r", (?=[A-Z0-9])", body)]
    items = [item(p) for p in parts]
    drills = [o for o, k in items if k == "drill"]; lifts = [o for o, k in items if k == "lift"]
    # keep Relay's order: a new block each time we switch between drills and lifts
    blocks = []
    for o, k in items:
        if not blocks or blocks[-1]["kind"] != k: blocks.append({"kind": k, "items": []})
        blocks[-1]["items"].append(o)
    run_only = all(o["name"] == "Easy Run (Zone 2)" for o in drills) and not lifts
    for i, b in enumerate(blocks):
        k = b.pop("kind")
        b["title"] = ("Run" if run_only else "Finisher" if i == len(blocks) - 1 and i > 0 else "Warm-up run and intervals" if title.startswith("Speed")
                      else "Speed and power") if k == "drill" else ("Power and strength" if title.startswith("Power") else "Strength")
    mins = 0
    for o in drills:
        mm = re.search(r"(\d+) min", o["reps"]); mins += int(mm.group(1)) if mm else 0
    minutes = mins + 5 if run_only else 75 if lifts and drills else 60 if lifts else max(mins + 25, 40)
    workouts.append({"week": week, "day": day, "title": title, "minutes": minutes, "blocks": blocks})

prog = {"title": "Jersey Shore Wave Preseason Cycle", "startDate": "2026-11-30", "weeks": 8, "workouts": workouts}
json.dump(prog, open(sys.argv[2], "w"), indent=1)
print(len(workouts), "workouts;", sum(len(b["items"]) for w in workouts for b in w["blocks"]), "items")
print(json.dumps(workouts[0], indent=1)[:1800])
