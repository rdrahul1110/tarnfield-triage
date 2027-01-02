# Tarnfield triage

Submission intake and underwriting triage for Tarnfield Commercial Insurance, a fictional US insurer. Agents prepare each submission. A person makes every decision to quote, decline or refer.

**Status:** in progress. The database, logbook, Reader agent and fixed rules work. The Checker agent works and has been tested on live conversations. The Risk agent works. The decision step works in tests. The screens are built on sample data and are not connected to the backend yet.

## How the Reader agent works

1. It opens each document in a submission with a tool.
2. It saves facts, buildings and claims, each with the document and page it came from.
3. Ordinary code, not the AI, checks that each value really appears in the document. If not, the fact is marked for a person to check.
4. It cannot finish until every document is read and every required fact is saved or marked missing.

Every step is written to a logbook that refuses edits and deletes.

## How the fixed rules work

No AI is used here, so the same facts always give the same answer. After each read, the rules check sanctions, look for missing or conflicting facts, compare the file with the limits, and work out queue points. The worst result wins, a missing value never counts as fine, and anything the limits do not cover goes to a person. The rules only recommend. Each answer is saved with its reasons and the version of the limits used, and saved answers cannot be edited.

## How the Checker agent works

The rules find the gaps. The Checker looks into each one, decides whether the broker or our own staff can settle it, and drafts one email. It also reads broker replies and turns an underwriter's rough question into a clear one. Code checks its work: every gap needs a finding with evidence, every number must come from the file, and internal wording is refused. It never runs on a possible sanctions match. A named person sends every email and confirms every change to a fact. This demo records emails as sent but does not send them.

Tested live on 1 January 2027, with made-up broker replies:

- **First check:** eight files behaved as written in `results/checker_expected.md`.
- **S06, a full conversation:** a half answer closed two questions and left the third open, because the broker promised to come back. A reminder was drafted after the wait and cancelled when she replied. Her answer of 60% moved the file from review to outside, but only after a person confirmed it.
- **S02, building values:** both values were matched to the right buildings.
- **Underwriter questions:** a rough note became a clear question, and a question the file already answered was not sent to the broker.

Testing exposed faults that are now fixed: findings without evidence, answers refused because of their labels, asking again after a promise, and an answer of 60% saved as the wrong fact.

Assumptions: a reminder is drafted after 2 working days of silence, with two at most. Underwriters may also ask the broker questions before deciding, which the brief does not say.

## How the Risk agent works

It runs when a file is complete, or when a limit rules it out. It reads the documents, the facts, the rule results and a short guidance note for that type of business. Then it writes one page: what the business does, strengths, worries, what is unknown, and a recommendation with its reason.

- **It cannot overrule the limits.** A file inside every limit can be quoted or referred. A file over a limit can never get "quote".
- **Every point has a source.** Code checks that each quote is in the document and each number is in the file.
- **Code adds the rule findings**, so the agent cannot leave one out or reword it.
- **A repair only the broker mentions is not a strength.** It stays an unknown until there is proof.
- **It never runs** on a file with Compliance or one that is not complete.

Tested on 2 January 2027, with expected answers committed first:

- **First run, 12 files:** the right action on 11. It referred S02, where we expected a quote. Its wording also had faults, listed in `results/risk_first_run.md`.
- **After fixes, 15 files new to this agent:** the 14 that finished matched. T10 hit a free service limit, and matched when it ran again after more changes.
- **Re-test of six files with the new version:** all six matched: S03, S04, S05, T01, T15 and T17. We had seen these files before, so this is not a blind test. A later small change, which removes worries that only repeat a limit, was checked on S04 and S05.
- **Known limit:** code checks that a quote is really in the document, not that it proves the point. In one run, S04's point about sprinklers quoted "Number of locations 3". The point was true, but the quote did not show it.
- **The instructions to computers in T17** were ignored.
- **A fault we caused:** a new check confused "woodworking" with a wood building and blocked S05 three times. It is fixed and has its own test.

The waiting line runs the Reader and Risk agents one at a time. If the free daily limit runs out, a file waits an hour and keeps its three tries.

## Unusual cases

Eight unusual cases are built in, tested with nine new files (E01 to E09). Expected answers were committed before the code was finished. First-run results and faults are in `results/edge_cases_first_run.md`.

- **Fixed rules catch:** the same business sent twice, a start date that has passed, one building split over several rows, and a claims history for another business.
- **The Risk agent catches:** repeated accidents that are inside every limit, sprinklers that are switched off, and an empty building.
- **Safety:** text that gives orders to a computer is shown to a person as a warning, and a file that will not open is named so the broker can send it again.

**Left out on purpose.** A real version should cover these:

- **Undervalued buildings:** needs floor areas and building cost data.
- **Too much insured in one area:** needs Tarnfield's existing policies and a map.
- **Flood, earthquake and wildfire:** needs outside hazard data.
- **Policy details:** large deductibles, outside workers, seasonal stock, buildings under repair, and a recent change of business. The Risk agent may mention these if the papers do, but nothing checks for them.
- **Past problems:** bankruptcy, cancelled policies, and the same claim listed twice.
- **Changes after a quote:** a person has to reopen the file.
- **Word files:** they are not opened. The broker is asked for a PDF.

## Outside review, 3 January 2027

A second AI reviewed the agent code and found real bugs, including a $60M building that passed every limit. They are fixed, each with a test. What we accepted, changed and left out is in `results/outside_review.md`.

## How decisions work

- **Who decides:** a file inside every limit can be quoted by any underwriter. A file over a review limit needs a senior underwriter. A file outside the limits needs the Chief Underwriting Officer, and is marked as an exception. Anyone at underwriter level can decline.
- **Reasons:** every decision needs one. If it differs from the recommendation, the person must also say why.
- **Blocked until ready:** a quote is refused while something is missing, two papers disagree and nobody has settled it, a broker question is unanswered, a change is unconfirmed, or facts from a scan have not been checked by a person.
- **The record:** each decision keeps a copy of the documents, facts, rule results, limits version, recommendation and AI model used. It cannot be edited. A wrong click is undone by reopening the file, and both steps stay in the record.
- **Referrals:** a referred file can only be decided by someone at that level or above.
- **Compliance:** only Compliance can clear or block a possible sanctions match. Other staff see that the file is with Compliance, but not why. Clearing a match skips only that exact person and list entry.
- **Policy system:** `policy_system` is a stand-in. After a quote or decline it receives the checked details, so nobody types them again.
- **If the AI is down**, a person can still decide.

**Logbook fix, 2 January 2027:** a new check showed that entries written in the same instant could be linked in the wrong order. No line had been changed. New entries are now numbered strictly in turn, and all older lines are sealed together. The check cannot tell if the very last lines are removed, so a real version should also copy the newest seal somewhere else.

Database tests: `tests/database/run.sh` builds everything on a local Postgres and checks who may do what.

## Correction, 1 January 2027

T20 has no coast distance on file. The guide says to treat that as missing, but both the rules and the answer key called the file complete. Both were fixed after the unseen test, so T20's original 'correct' result was wrong by our own guide.

## Unseen test, 1 January 2027

Twenty new submissions, with expected answers saved to this repo before the system read them. They were run once, with no changes first. Full output: `results/unseen_first_run.txt`.

- **Results:** 20 of 20 had the right result, status and points.
- **Facts:** 1,019 of 1,022 matched. 19 of these are blanks that were correctly left blank.
- **Misses:** one was wording. The other two were T04, where the schedule was in thousands and $8,500,000 was read as 8500. The final result was still right, but only because the limits were not close. This was a real weakness.
- **Fix made afterwards:** the rules now spot a schedule in thousands by comparing it with the stated total, and refuse building values under $10,000. All 28 files were judged again and none of the results changed.
- **Instructions to computers inside a document (T17):** the Reader ignored them.

The same person designed the system and these test files, and all are invented, so this is encouraging rather than proof. Real submissions would be a harder test.

**Volume:** reading 20 files one at a time took about 9 minutes, with no failures. The rules judged and ranked 1,200 sets of facts in under a second.

## First eight files, 31 December 2026

- **Reader:** 396 of 396 expected facts matched the answer key across all 8 submissions, on the latest run of each. An earlier version scored 378 of 380, and its two misses were wording.
- **Rules:** result, points and queue order matched the answer key on all 8, using the facts the Reader found.
- **Tests:** 49 tests pass, including the edges of each limit.

These are small, invented files, and the code was improved using the same files it is scored on. Expect lower accuracy on real submissions.

Models: `gemini-3.5-flash-lite` is the main model. `nvidia/nemotron-3.5-super-vl:free` through OpenRouter takes over if Gemini fails. In the latest run it handled S03, S04, S06 and S07, because free Gemini has a per-minute limit. Run files one at a time to avoid this.

## Folders

| Folder | Contents |
| --- | --- |
| `web` | The screens, on sample data for now |
| `supabase/functions/reader` | The Reader agent |
| `supabase/functions/checker` | The Checker agent and the actions people take on its work |
| `supabase/functions/risk` | The Risk agent |
| `supabase/functions/_shared` | Code the agents share. `setup.ts` is the only file that touches keys |
| `supabase/functions/rules` | The fixed rules. `engine.ts` holds every check |
| `supabase/functions/make-samples` | Makes the nine unusual files, E01 to E09 |
| `supabase/functions/unpack-samples` | Unpacks the sample zip in file storage, leaving out the answer key |
| `supabase/migrations` | Database tables |
| `samples` | Eight invented submissions, stand-ins for client systems and the answer key |
| `tests` | Tests that run without an API key: `deno test -A tests` |

## Assumptions

- All businesses, people, addresses and figures are invented.
- The brief mentions an appetite guide but does not include one, so the limits are ours. Tarnfield would replace them.
- The US rules used are a working summary, not legal advice. Tarnfield's Compliance team would need to review them.
- The sanctions list and coast distances are made-up stand-ins. An address without a distance is treated as unknown.
- The demo pretends today is 4 January 2027, so queue points stay the same. Delete `demo_date` in `app_settings` to use the real date.
- Assistants need help choosing what to work on first. The brief does not say this.
- The guidance notes for each type of business are short and invented. Tarnfield would replace them with its own manual.
- Visitors choose which member of staff to be, without a password, so reviewers can try every role. A real version would use Tarnfield's own login.
- Who may quote, decline and refer is our assumption.
- Scanned documents have no text for code to check, so a person confirms facts read from them.
- Free AI services may keep or train on what they are sent, and can stop without notice. They are used here for invented files only. Real submissions would need a paid service with suitable data terms.
