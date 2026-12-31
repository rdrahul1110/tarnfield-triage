"""Scores the 20 unseen submissions. Usage: python3 tools/score_unseen.py facts.json results.json
A fact is right if the Reader saved the expected value from any document."""
import json, re, sys
rows, res = (json.load(open(p)) for p in sys.argv[1:3]); key = json.load(open("samples_unseen/answer_key/answer_key.json"))
norm = lambda v: re.sub(r"[^a-z0-9.]", "", str(v).lower().replace(" and ", " ").replace("&", " ").replace(";", " "))
def same(f, a, b):
    if a is None or b is None: return a is None and b is None
    if f == "closing_time": return re.sub(r":00|\s", "", str(a).lower()) == re.sub(r":00|\s", "", str(b).lower())
    if f == "sprinklers": return str(a).lower()[0] == str(b).lower()[0]
    try: return abs(float(a) - float(b)) < 1e-6
    except ValueError: return norm(a) == norm(b)
R = {r["s"]: r for r in res}; tot = ok = files = rfiles = quiet = 0
for k in key:
    mine = [x for x in rows if x["s"] == k["id"]]; bad = []; n = 0
    def look(g, i, f, want):
        global quiet
        got = [x for x in mine if x["g"] == g and x["n"] == i and x["f"] == f]
        if want is None and not any(x["v"] is not None for x in got): return True
        if any(same(f, x["v"], want) for x in got): return True
        flagged = any(x["chk"] for x in got) or not got
        quiet += not flagged
        bad.append(f"{g}{i or ''} {f}: expected {want}, got {[x['v'] for x in got] or 'nothing'}{'' if flagged else ' (NOT flagged)'}"); return False
    good = 0
    for f, v in k["general"].items(): n += 1; good += look("general", 0, f, v)
    for g, items in (("location", k["locations"]), ("claim", k["claims"])):
        for i, it in enumerate(items, 1):
            for f, v in it.items(): n += 1; good += look(g, i, f, v)
        extra = {x["n"] for x in mine if x["g"] == g and x["n"] > len(items)}
        if extra: bad.append(f"extra {g} rows: {sorted(extra)}")
    r = R.get(k["id"], {}); right = (r.get("result"), r.get("status"), r.get("pts")) == (k["result"], k["status"], k["total_points"])
    tot += n; ok += good; files += good == n; rfiles += right
    print(k["id"], f"facts {good}/{n}", "RESULT OK" if right else f"RESULT WRONG: expected {k['result']}/{k['status']}/{k['total_points']}, got {r.get('result')}/{r.get('status')}/{r.get('pts')}", "-", k["tests"])
    for b in bad[:12]: print("     ", b)
print(f"\nFACTS {ok}/{tot} = {ok/tot:.1%}   wrong but not flagged: {quiet}\nRESULTS {rfiles}/{len(key)}")
