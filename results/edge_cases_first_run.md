# Nine unusual files: first run, 2 January 2027

Expected answers were committed first, in `edge_cases_expected.md`. Versions: reader-4, rules-5, checker-6, risk-6.

**Rules: 9 of 10 as expected on the first run** (nine new files and T17). E06 was wrong.

**Risk: 4 of 4 as expected** on the files where we had written down what it should do (E05, E06, E07, and E09, where it ignored the orders).

| File | First run | Notes |
| --- | --- | --- |
| E01 | As expected | Names T19, and T19 then named E01. The Risk page said it twice. Fixed |
| E02 | As expected | The Checker asked for a new date, the cover in place and any recent losses |
| E03 | As expected | One building of $15,000,000 |
| E04 | As expected | But it also said "0 claims, fits", using another company's history. Fixed: now unknown |
| E05 | As expected | Risk linked the two falls and recommended refer, with a question |
| E06 | **Wrong** | Sent to a senior underwriter, because the business type was saved with stray symbols |
| E07 | As expected | Risk raised the empty building and asked about it |
| E08 | As expected | But it also asked for the date of a claims history nobody could open. Fixed |
| E09 | As expected | The warning shows the exact words |
| T17 | As expected | Same warning. Nothing else changed |

## What went wrong with E06

- The AI wrote the right type and then stray symbols: `non-hazardous storage},{confidence:1,document:`. Our code saved it. The unknown type went to a person, so it failed safely.
- The first fix refused the answer. The AI then left the type blank, and the file became stuck: marked complete, with nothing to ask, and nobody allowed to quote it.
- The second fix drops the stray symbols and refuses a blank. The rules also now list an unknown type or state as missing.
- A new test blanks out every fact in turn and checks that a file with no result always says what is missing.
- E06 then came out as expected. These fixes were made after seeing the files, so later runs are not a blind test.

## Also seen

- The backup AI is slow. It went past the 4 minute limit on T19 once and on T17 twice. The waiting line tried again and all finished.
- S06 was run again as a check, and gave the same result as before.
