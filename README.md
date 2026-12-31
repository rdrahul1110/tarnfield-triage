# Tarnfield triage

Submission intake and underwriting triage for Tarnfield Commercial Insurance, a fictional US insurer. Agents prepare each submission. A person makes every decision to quote, decline or refer.

**Status:** in progress. The database, logbook and Reader agent work. The Checker agent, Risk agent and screens come next.

## How the Reader agent works

1. It opens each document in a submission with a tool.
2. It saves facts, buildings and claims, each with the document and page it came from.
3. Ordinary code, not the AI, checks that each value really appears in the document. If not, the fact is marked for a person to check.
4. It cannot finish until every document is read and every required fact is saved or marked missing.

Every step is written to a logbook that refuses edits and deletes.

## Reader results, 31 December 2026

Model: `nvidia/nemotron-3.5-super-vl:free` through OpenRouter. Scored with `tools/score_reader.py`.

- 7 of 8 submissions read. 304 of 304 expected facts matched the answer key.
- S05 is **not yet read**. Its application is a scan, and both free image-reading models were unavailable.
- One mistake was found and fixed: the first version saved a blank claim for S08, which has none.

These are small, invented files, run once or twice each, and the fix was checked on the same files. Expect lower accuracy on real submissions.

## Folders

| Folder | Contents |
| --- | --- |
| `supabase/functions/reader` | The Reader agent. `openrouter.ts` and `gemini.ts` are the only files tied to an AI provider |
| `supabase/functions/unpack-samples` | Unpacks the sample zip in file storage, leaving out the answer key |
| `supabase/migrations` | Database tables |
| `samples` | Eight invented submissions, stand-ins for client systems and the answer key |
| `tests` | Tests that run without an API key: `deno test -A tests` |

## Assumptions

- All businesses, people, addresses and figures are invented.
- The brief mentions an appetite guide but does not include one, so the limits are ours. Tarnfield would replace them.
- The US rules used are a working summary, not legal advice. Tarnfield's Compliance team would need to review them.
- The sanctions list and coast distances are made-up stand-ins.
- Assistants need help choosing what to work on first. The brief does not say this.
- Scanned documents have no text for code to check, so a person confirms facts read from them.
- Free AI services may keep or train on what they are sent, and can stop without notice. They are used here for invented files only. Real submissions would need a paid service with suitable data terms.
