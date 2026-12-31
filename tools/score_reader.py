"""Scores the Reader agent: every fact it saved is compared with the answer key.
Usage: python3 tools/score_reader.py facts.json   (rows: s, g, n, f, v, d, ok, chk)"""
import json, re, sys
rows = json.load(open(sys.argv[1])); key = json.load(open("samples/answer_key/answer_key.json"))["submissions"]
norm = lambda v: None if v is None else re.sub(r"[^a-z0-9.]", "", str(v).lower())
def same(a, b):
    if a is None or b is None: return a is None and b is None
    try: return abs(float(a) - float(b)) < 1e-6
    except ValueError: return norm(a) == norm(b)
clock = lambda v: re.sub(r":00|\s", "", str(v).lower())
tot = right = 0; misses = []
for k in key:
    f = k["facts"]; r = [x for x in rows if x["s"] == k["id"]]
    if not r: print(k["id"], "no result"); continue
    exp = [("general", 0, "business_name", k["business"], "application.pdf")] + [("general", 0, n, v, "application.pdf") for n, v in dict(owners=f["owners"], description=f["description"], business_type=f["business_type"], start_date=f["start_date"], total_insured_value=f["application_total"], alcohol_sold=f["alcohol_on_application"].lower(), closing_time=f["closing_on_application"], broker_name=f["broker_name"], broker_company=f["broker_company"]).items()]
    if f["alcohol_on_application"] == "Yes": exp.append(("general", 0, "alcohol_share", f["alcohol_share"], "application.pdf"))
    exp += [("general", 0, n, v, "covering_note.pdf") for n, v in k["note_facts"]]
    exp += [("general", 0, "claims_report_date", "2026-12-14", "claims_history.pdf"), ("general", 0, "claims_period_start", "2020-01-01", "claims_history.pdf")]
    names = dict(addr="address", city="city", state="state", zip="zip", value="insured_value", year="year_built", cons="construction", spr="sprinklers")
    exp += [("location", i, names[a], v, None) for i, l in enumerate(f["locations"], 1) for a, v in l.items()]
    exp += [("claim", i, a, v, None) for i, c in enumerate(f["claims"], 1) for a, v in c.items()]
    good = 0
    for g, n, name, v, doc in exp:
        got = [x for x in r if x["g"] == g and x["n"] == n and x["f"] == name and (doc is None or x["d"] == doc)]
        hit = bool(got) and (clock(got[0]["v"]) == clock(v) if name == "closing_time" else same(got[0]["v"], v))
        good += hit
        if not hit: misses.append((k["id"], g, n, name, "expected", v, "got", got[0]["v"] if got else "nothing", "flagged" if got and got[0]["chk"] else "NOT flagged"))
    for g, n in (("location", len(f["locations"])), ("claim", len(f["claims"]))):
        extra = {x["n"] for x in r if x["g"] == g and x["n"] > n}
        if extra: misses.append((k["id"], "extra", g, sorted(extra)))
    tot += len(exp); right += good
    print(k["id"], f"{good}/{len(exp)}", "flagged for a person:", sum(x["chk"] for x in r), "of", len(r))
print(f"TOTAL {right}/{tot} = {right/tot:.1%}")
for m in misses: print("  MISS", *m)
