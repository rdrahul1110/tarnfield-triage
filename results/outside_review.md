# Outside review of the agent code, 3 January 2027

A second AI (GPT) reviewed the code for our three agents. We tested its main claims on our own code before accepting them. Most were right. None of our 37 files had hit these bugs.

| # | Bug | What we did |
| --- | --- | --- |
| 1 | A $60M building passed, because "Building and contents" does not contain the word "property" | Values are checked unless the cover is clearly liability only |
| 2 | A quote of $2.50M was accepted when the paper says $25.0M | Amounts in a quote must match exactly. Spacing may differ |
| 3 | The Reader could finish with nothing read, on its fourth try | It now fails, tries again, and then goes to a person |
| 4 | A $600K claim could count as $0 | A refused value stops the list from being saved, and a blank is never zero |
| 5 | "Smith, John" did not match "John Smith" on the sanctions list | Both readings are checked |
| 6 | Approving changes was the default when the answer was missing | A clear yes or no is needed |
| 7 | A date in words could have the wrong year | Year and day must match, and the date must exist |
| 8 | A file could be quoted while two papers disagreed | A named person settles it first, with a reason |
| 9 | A value from another row counted as proof | The values of a building or claim must sit in the same row |
| 10 | A claims report from the future passed | Now a gap. So is a missing start date |
| 12, 16 | Corrections could name a building that is not there, or use a bad format | All corrections go through the same check |
| 13 | The reason could argue for a different action than the recommendation | Checked by code |
| 15 | A question cut from an email still counted as asked | The person says which were removed |
| B | The Checker did not see confirmed corrections | All agents load the facts in the same way |

- **Already handled:** a missing state (11), two files with the same name (14, the database refuses it), and old recommendations (C).
- **Done differently:** the review wanted quotes to match letter for letter. PDFs break lines in odd places, so only the numbers must match exactly. It also wanted "refer" whenever a fact is unconfirmed. We block the quote instead, and the Risk page says what to settle first.
- **Left for later:** sorting AI failures by cause (D), and recording the tokens of failed attempts (E).

**Tests:** each bug has a test that failed on the old code, except 6, which was checked on the live system, and 8, which is a database test. The stricter checks still accept all 1,779 facts they accepted before.

**Live check afterwards:** seven files were read again (S01, S03, S05, S07, T04, T13, E05). All seven had the same result from the rules as before. Four of the five Risk pages matched what we expect. E05 did not.

- E05 (two falls at one entrance) went from "refer" to "quote", with the falls still listed. Our expected answer allows both, but only with a question for the broker, and there was none. Code now refuses a "quote" that lists a real worry without a question. It also shows that the same file can get a different recommendation on another run.
- On S01 the Reader added up the buildings itself. Code noticed that the total is not in the document, so a person must confirm it.
- The backup AI timed out once, and the file finished on the second try.
- After that change, E05 and E07 were run again. Both said "quote", each with a clear question for the broker.
