# Tarnfield triage

Submission intake and underwriting triage for Tarnfield Commercial Insurance, a fictional US insurer. Agents prepare each submission. A person makes every decision to quote, decline or refer.

**Status:** in progress. The database, logbook and Reader agent are written. The Reader has not yet been scored on the samples. The Checker agent, Risk agent and screens come next.

## How the Reader agent works

1. It opens each document in a submission with a tool.
2. It saves facts, buildings and claims, each with the document and page it came from.
3. Ordinary code, not the AI, checks that each value really appears in the document. If not, the fact is marked for a person to check.
4. It cannot finish until every document is read and every required fact is saved or marked missing.

Every step is written to a logbook that refuses edits and deletes.

## Folders

| Folder | Contents |
| --- | --- |
| `supabase/functions/reader` | The Reader agent. `gemini.ts` is the only file tied to an AI provider |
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
- Google may use free-tier Gemini data to improve its products. That is acceptable for invented files only. Real submissions would need a paid tier.
