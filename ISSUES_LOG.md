# Issues Log — Focus Grade Calculator

> **MANDATORY**: Every bug, error, or unexpected behavior must be logged here after resolving.
>
> **Before fixing ANY issue**, search this file first for similar past problems.
> This is how the AI learns across sessions and avoids repeating the same mistakes.

---

## Entry Template

```
### #[NUMBER] — [SHORT TITLE]
- **Date**: YYYY-MM-DD
- **Symptom**: What the user saw / what went wrong
- **Root Cause**: Why it happened (be specific — include the exact code path)
- **Fix**: What was changed and in which files
- **Files Changed**: List of files modified
- **Lesson**: One-line takeaway to prevent recurrence
```

---

## Resolved Issues

### #029 — Can't add an assignment to a class with no assignments yet
- **Date**: 2026-12-14
- **Symptom**: Early in the quarter, before a teacher posts anything, Add Assignment did nothing, silently. Opening the calculator also warned "No Points column detected".
- **Root Cause**: `addRow()` builds a new row by cloning the table's first row and returned when there was none. `handleAdd()` had already stored the assignment, leaving a phantom. `saveOriginalRows()` skipped empty tables, so the first added row was later saved as an "original" and Reset All brought it back.
- **Fix**: `emptyTableRow()` builds a blank row from the table's filter row (same columns and classes). `syncEmptyTable()` hides Focus's "No Assignments Found" and un-hides the table while added rows exist, then puts both back. `saveOriginalRows()` saves an empty table and never saves `.hypothetical` rows. The launch toast now says the class is empty. `syncEmptyTable()` checks every ancestor up to `<body>` (on the live site the whole assignments area is hidden, not just the table). `saveOriginalRows()` re-saves whenever the class is untouched, so Reset All never restores a copy taken before Focus filled or redrew the table.
- **Files Changed**: js/calculations/content-calculations.js, js/core/content-main.js, js/core/content-utilities.js, tests/browser.test.js
- **Lesson**: Confirmed working by the owner on a live empty class (NC Study Hall) on 2026-12-14. A snapshot taken at page load goes stale; take it at the last moment nothing has been changed.

### #028 — Stress-test and policy-research findings
- **Date**: 2026-12-14
- **Symptom / Root Cause / Fix**: (a) GPA grade cells: "INC" and "NC" were read as a C (regex took the last A–F character anywhere) → the letter must now stand alone. (b) Weighted classes: a category could go negative, showing e.g. "-9%", when an edited row wasn't part of Focus's category total → categories clamp at 0. (c) Disclaimer cited "Policy 6000.1"; it was renumbered Policy 4000.
- **Verified against Policy 4000 (rev. 9/14/2021, Appendix C)**: quarter/exam point table, semester cutoffs, 37.5/37.5/25 weights, pass = both quarters or one quarter + exam, half credit per semester, unweighted scale without plus grades, weighted scale with plus grades, +1 Honors/Pre-AP/Pre-AICE/Pre-IB, +2 AP/AICE/IB/DE, bonus only for C or above, EOC 15/15/10/15/15/30.
- **Open (owner decision)**: the policy says forgiven grades are excluded from BOTH GPAs ("all high school courses ... not forgiven"); the forgiveness simulator keeps the old grade in the weighted GPA. The policy has no 3-use cap (only "one time per course"). AP/AICE/IB bonus drops to +1 if the student skips the exam. Exam-exempt scaling (quarters × 32/24) is not in the policy text.
- **Files Changed**: js/features/gpa-calculator.js, js/calculations/content-calculations.js, tests/stress.test.js, tests/gpa-stress.test.js, tests/monkey.test.js, tests/chrome.js
- **Lesson**: Invariant tests (no logged error, no NaN, Reset restores the table) find different bugs than model tests. Verify a new test can fail by breaking the code once.

### #027 — GPA calculator: wrong starting semester, full-year averaging, forgiveness grade source
- **Date**: 2026-12-14
- **Symptom**: (a) In first semester the GPA calculator opened on "Semester 2" with every Q3/Q4 box empty. (b) Full Year turned each class into ONE averaged letter for the whole credit, and any semester failing the 2-of-3 rule made the whole year an F (S1 A + S2 F counted as 0.0, not 2.0). (c) Forgiveness simulator recomputed prior semester grades from quarters even when Focus shows the posted S1/S2 grade. (d) Class list scrolled visibly under the see-through sticky header; pass/fail and projected-GPA colors were low-contrast on dark themes; the semester-grade box overflowed its card.
- **Root Cause**: (a) `selectedSemester` hard-coded to `semester2`. (b) `calculateGPAs()` used `bcpsFullYearAnalysis().semesterLetter`. (c) computed grade took precedence over the `mp_s1`/`mp_s2` column. (d) header background `rgba(0,0,0,.15)`; fixed green/red; `width:100%` without `box-sizing`.
- **Fix**: (a) `fgs-gpa-go-calc` picks Semester 2 only if a class has Q3/Q4/S2 grades. (b) Full year adds each semester's letter at half the class's credits. (c) Posted semester grade wins. (d) solid header from the theme's first gradient color; theme-aware colors; `box-sizing`.
- **Files Changed**: js/features/gpa-calculator.js, js/core/content-main.js, js/ui/theme-system.js, tests/gpa.test.js, tests/browser.test.js
- **Lesson**: Transcript GPA is built from semester grades; never average two semesters into one letter.

### #026 — First score edited after switching class shows no hypothetical grade
- **Date**: 2026-12-14
- **Symptom**: Edit a score in class A, pick class B in Focus's dropdown, edit a score: the cell turns red but no grade appears. A second edit shows a grade that ignores the first. Reproduced on the published 1.7.6 in real Chromium; likely a main cause of the "no hypothetical score" reports (#025).
- **Root Cause**: `handleClassChange()` reset all state except `lastClassKey`. The next `calculate()` saw `lastClassKey !== classKey` and wiped `editedScores`, deleting the edit just made.
- **Fix**: `handleClassChange()` sets `lastClassKey = null`.
- **Files Changed**: js/core/content-utilities.js, tests/browser.test.js
- **Lesson**: Two places reset per-class state; they must agree. `tests/browser.test.js` now runs the real extension through every reported dead end. Run it before each release.

### #025 — "No hypothetical score showing up even if I put my grade into the column"
- **Date**: 2026-12-14
- **Symptom**: Recurring report (1.7.6, Broward, Mac Chrome). No error, no grade.
- **Root Cause**: Which one hit this user is unconfirmed. Running the extension in real Chromium on the saved pages showed dead ends with no message: (1) clicking a score before "Calculate grades" does nothing; (2) after the table rows are replaced (sort/filter — simulated, Focus's own JS wasn't run) every click handler is gone and the grade goes stale; (3) Focus's filter boxes sit directly above the Points column, so a typed grade just filters the table, and in unweighted classes only visible rows counted, so the estimate became that one assignment's grade.
- **Fix**: toasts for (1) and (3); `syncTable()` + assignment-id row ids for (2); unweighted total includes filtered-out rows; "What can I do?" button in the Add Assignment form opens a modal.
- **Files Changed**: js/calculations/content-calculations.js, js/core/content-utilities.js, js/core/content-main.js, js/ui/popup-html.js, js/ui/theme-system.js, js/features/gpa-calculator.js, tests/fuzz.test.js
- **User preference**: the grade stays on the Focus page only. A copy inside the popup was tried and rejected (2026-12-14).
- **Lesson**: jsdom unit tests call functions directly and miss "user clicked before the feature was on". Load the unpacked extension in real Chromium against a saved page for UI reports. Strip `data-fgs-*`/`data-original-*` markers from saved pages first, or cells look already bound.

### #024 — Undo/redo and grade bugs found by the fuzz test
- **Date**: 2026-12-11
- **Symptom**: Random action sessions (`tests/fuzz.test.js`) showed wrong hypothetical grades after: (a) exclude a score then type 0; (b) editing one score twice then Undo (jumped to the original, and the next Undo did nothing); (c) edit a hypothetical, delete it, Undo, Undo (edit couldn't be undone); (d) two hypotheticals with the same points — delete/undo removed the wrong one; (e) grades exactly on .5 (e.g. 37.5%) rounded down.
- **Root Cause**: (a) `checkAndRestoreOriginal()` treated "0" as unchanged because an excluded row stores modified 0/0, so the row stayed 0/0. (b) Undo of a score edit always called `resetSingleScore()` (back to original); history entries stored no value. (c) Delete purged the row's edit history and baked the edited score into the "original". (d) Hypotheticals were matched by earned/total. (e) `Math.round(0.375 * 100)` = 37 because of float error.
- **Fix**: no "unchanged" shortcut after an exclusion; history entries store `state` and undo re-applies the previous one (`applyScoreEdit()`); typing the original back is a recorded edit; hypotheticals carry a `uid`; delete saves edits (`takeRowEdits()`) and undo re-keys them to the new row; `roundPercent()` trims float noise. Removed the stale legacy `redoHistory` push on delete.
- **Files Changed**: js/calculations/content-calculations.js, tests/fuzz.test.js
- **Lesson**: Undo must restore the previous value, not the original. Identify rows by an id, never by their numbers. Fuzz against a model after any undo/redo change: `FUZZ_RUNS=250 FUZZ_FROM=<n> node --test fuzz.test.js`.

### #023 — Hypothetical grade not updating / equal to the one assignment (user reports, Dec 8–10)
- **Date**: 2026-12-11
- **Symptom**: Feedback on 1.7.6: entering a score showed no hypothetical change; "estimated grade became the assignment's grade"; "can't put into Test"; on Windows, Enter in the score editor just deselected it.
- **Root Cause** (no live repro; fixed the fragile paths found in code): (1) `calculateWeighted()` read a category's base only via `/^([0-9.]+)\/([0-9.]+)/` on the category cell — a percent-only cell or "1,026/1,030" parsed as 0/0, so that category became just the hypothetical. (2) Category keys used `innerText.trim().toLowerCase()` for the table but the dropdown value is `textContent.trim()`; in Chrome innerText collapses inner whitespace, so a wrapped multi-word header never matched and the hypothetical was silently dropped. (3) Enter called `input.blur()` and relied on the blur event to save; clicking inside the open editor re-opened it and reset the typed value.
- **Fix**: `normLabel()` for every category key; comma-tolerant base regex with `sumCategoryRows()` fallback; `saveOriginalCategoryData()` called at the top of `calculateWeighted()` (idempotent); Enter calls the save directly (once-guarded, `stopPropagation` so Focus never sees it) in the score/percent/letter editors; clicks on the editor input no longer re-open it.
- **Files Changed**: js/core/content-utilities.js, js/calculations/content-calculations.js, tests/grade-calc.test.js
- **Lesson**: Never key lookups on `innerText` on one side and `textContent` on the other; jsdom can't show the difference (its innerText = textContent). Don't route a save through a blur you trigger yourself.

### #022 — Projected cumulative GPA divided by the wrong credit count
- **Date**: 2026-12-07
- **Symptom**: Projected cumulative/weighted GPA ran low (~0.07 on a real transcript), and the forgiveness simulator used the same wrong base.
- **Root Cause**: The base credits were Focus's "Total Credits Attempted" (22.5), but Focus's GPA divides by fewer credits: 72.5 QP / 3.2955 = 22 (weighted 4.3409 × 22 = 95.5 exactly). Some attempted credits are not GPA credits.
- **Fix**: `extractBaselineGPAStats()` stores `gpaCredits = qualityPoints / cumulativeGPA` (rounded to 0.01; falls back to attempted/earned). `calculateGPAs()`, `calculateForgiveness()` and `renderResults()` use it.
- **Files Changed**: js/features/gpa-calculator.js, tests/gpa.test.js
- **Lesson**: Derive a denominator from the numbers Focus itself reports (QP / GPA) rather than a separately labeled credit total.

### #021 — Reset confirmation removed (user preference)
- **Date**: 2026-12-07
- **Symptom**: "Remove every what-if change in this class?" prompt on Reset All (added in #018d) was unwanted.
- **Fix**: Reset All calls `clearAll()` directly again.
- **Files Changed**: js/core/content-main.js
- **Lesson**: Don't add confirmation prompts to Reset; the user wants one-click reset.

### #020 — Edited scores didn't change the weighted grade; added assignments landed in the wrong category
- **Date**: 2026-12-07
- **Symptom**: Editing every score to 100% left the weighted grade unchanged. A new hypothetical's category was written into the wrong column.
- **Root Cause**: Focus changed the gradebook DOM. (1) `data-field="category_title"` moved from the `<td>` to an inner `<span>`; the td is now `td.category-cell`. (2) A new "Expand View" icon column (`td.dataTable-viewRecordColumn`) has no `<th>`, so the header-index fallback in `getCell()` is off by one and returned the letter-grade cell ("A") as the category. Edits were stored under category "a", which has no weight, so `calculateWeighted()` dropped them.
- **Fix**: `COLUMN_SELECTORS.category` now tries `td.category-cell` and the `[data-field="category_title"]` child before the header-index fallback.
- **Files Changed**: js/core/content-utilities.js
- **Lesson**: The header-index fallback breaks whenever Focus adds a column without a `<th>`. Give every column a class/child selector so the fallback is never the only path. Save the live page (`newPage.html`) to check selectors when Focus updates.

### #019 — Teacher-excluded assignments ("Excluded from Grade") counted in grade
- **Date**: 2026-10-09
- **Symptom**: Rows with Focus's red "Excluded from Grade" label (e.g. 28 / 34 diagnostic) were counted in the unweighted calculation and treated as normal scores when edited.
- **Root Cause**: Exclusion was detected only from score text (`classifyScoreText()` / `EXCLUDED_SCORE_PATTERNS`). This exclusion type keeps a normal score; the signal is a visible `span.grade-excluded-message` in the assignment cell. Focus renders that span on every row with a `hidden` class when not excluded.
- **Fix**: Added `isRowExcluded(row)` (visible `.grade-excluded-message:not(.hidden)`, never hypothetical rows). OR'd into `wasExcluded` in `parseScoreCell()` and `openScoreEditor()`; `calculateUnweighted()` skips unmodified excluded rows.
- **Files Changed**: js/calculations/content-calculations.js
- **Lesson**: Focus signals some states with always-present spans toggled by `.hidden` — always check `:not(.hidden)`, never mere presence.

### #001 — Class switching not detected when calculator is open
- **Date**: 2026-03-11
- **Symptom**: Changing classes in the Focus dropdown while the calculator was open did not reset hypotheticals or recalculate. Old assignments from the previous class remained visible.
- **Root Cause**: Focus SIS changes the `<select>` value programmatically (not via user interaction), which doesn't fire the `change` event. MutationObserver also doesn't detect it because `value` is a DOM property, not an HTML attribute.
- **Fix**: Added a 1500ms polling interval in `setupClassChangeMonitoring()` that compares `sel.value` against `lastDetectedClassValue` and calls `handleClassChange()` on mismatch.
- **Files Changed**: `js/core/content-utilities.js`
- **Lesson**: DOM property changes (like `select.value`) are invisible to MutationObserver — use polling as a fallback.

### #002 — X/10 score edit doesn't update weighted grade
- **Date**: 2026-03-11
- **Symptom**: Editing an "X / 10" score to a numeric value (e.g., "8 / 10") did not update the weighted grade display. The edit appeared to work visually but the grade didn't change.
- **Root Cause**: The `category` field was empty in the `editedScores` entry. `getModifiedScores()` passed an empty category to `calculateWeighted()`, which skipped it at `if (!category) return;`. The category cell wasn't found because the Focus SIS uses `data-field="assignment_type_title"` instead of `data-field="category_title"` in some views.
- **Fix**: (1) Added `altAttr: 'td[data-field="assignment_type_title"]'` to `COLUMN_SELECTORS.category`. (2) Updated `getCell()` to check `spec?.altAttr`. (3) Added last-resort fallback that scans all `<td>` cells for text matching known weighted categories.
- **Files Changed**: `js/core/content-utilities.js`, `js/calculations/content-calculations.js`
- **Lesson**: Always check both `category_title` and `assignment_type_title` data-field attributes. Category detection needs multiple fallbacks because Focus SIS is inconsistent.

### #003 — Reset All doesn't clear edited scores (red cells remain)
- **Date**: 2026-03-11
- **Symptom**: After editing scores on original assignments (not hypotheticals), clicking "Reset All" did not restore the red modified cells back to their original values. The cells stayed red with the edited values.
- **Root Cause**: `saveOriginalRows()` was only called when adding hypothetical assignments, not at calculator launch. If the user only edited scores without adding hypotheticals, `restoreOriginalRows()` had nothing to restore from. Additionally, `data-score-modified` and `data-fgs-edit-bound` attributes were not cleaned up.
- **Fix**: (1) Called `saveOriginalRows()` in `launchGradeCalculator()` right after `buildColumnIndexMap()`. (2) Added safety net in `clearAll()` that removes `data-score-modified`, `data-percent-modified`, `data-letter-modified`, and `data-fgs-edit-bound` attributes from all elements after restoration.
- **Files Changed**: `js/core/content-main.js`, `js/calculations/content-calculations.js`
- **Lesson**: Always save original state at startup, not just when the first modification happens. Add DOM attribute cleanup as a safety net after any bulk restoration.

### #004 — Clicking revert button on edited grade prevents redo
- **Date**: 2026-03-11
- **Symptom**: After editing a score and then clicking the revert (X) button on the modified cell, pressing Redo did nothing. The score edit was lost and could not be redone.
- **Root Cause**: `resetSingleScore()` deleted the edit data from `editedScores` and removed the entry from `scoreEditHistory`, but did NOT push to `scoreRedoHistory` or `actionRedoHistory`. The redo system had no record of the edit.
- **Fix**: Added code in `resetSingleScore()` (when `fromUndo=false`) to push the edit data to `scoreRedoHistory` and move the corresponding `actionHistory` entry to `actionRedoHistory` before deleting the edit data.
- **Files Changed**: `js/calculations/content-calculations.js`
- **Lesson**: Any action that removes an edit must save its data to the redo history. The pattern is: save to redo BEFORE deleting from active state.

### #005 — Missing category in redo cycle
- **Date**: 2026-03-11
- **Symptom**: After undo then redo of a score edit on a weighted class, the grade didn't update correctly. The modification was applied but without a category, so `calculateWeighted()` ignored it.
- **Root Cause**: `redoScoreEdit()` didn't include `category` when reconstructing `editedScores[rowId]`. The undo path also didn't include `category` when pushing to `scoreRedoHistory`.
- **Fix**: Added `category: lastRedo.editData.category || ""` to the restored object in `redoScoreEdit()`. Added `category: editData.category` to the undo path's `scoreRedoHistory.push()`.
- **Files Changed**: `js/calculations/content-calculations.js`
- **Lesson**: Every field in `editedScores` must be preserved through the full undo→redo cycle. When adding new fields to EditData, update all three places: save, undo-push, redo-restore.

### #006 — Deleted hypothetical with edited score loses edits on undo
- **Date**: 2026-03-11
- **Symptom**: Add a hypothetical, edit its score, delete it. Undo the delete — assignment comes back but with the original score, not the edited one.
- **Root Cause**: `deleteSpecificAssignment()` pushed the original `deletedAssignment` (from the `hypotheticals` array) to `actionHistory`, but the `hypotheticals` array still had the original earned/total values. The score edit was stored only in `editedScores[rowId]`, which was purged on delete. When undo called `addRow(deletedAssignment)`, it used the original values.
- **Fix**: Before pushing to `actionHistory`, check if `editedScores[deletedRowId]` exists and copy the modified earned/total into the `savedAssignment`. Both code paths in `deleteSpecificAssignment()` were updated.
- **Files Changed**: `js/calculations/content-calculations.js`
- **Lesson**: When deleting something that has modifications, capture the modified state (not just the original) into the undo/redo history.

### #007 — Undo all + Redo all loses score edits on hypotheticals
- **Date**: 2026-03-11
- **Symptom**: Add multiple hypotheticals, edit scores on them, undo everything (edits undo, then assignments undo). Redo everything — assignments come back but score edits are gone.
- **Root Cause**: When undoing an 'add' (removing a hypothetical row), lines 2863-2864 purged all `scoreRedoHistory` entries for that row's ID. When later redoing the add, `addRow()` created a new row with a new `data-fgs-row-id`, so the old score redo entries (now purged) couldn't be found anyway.
- **Fix**: (1) Before purging `scoreRedoHistory`, save entries into the `redoHistory` entry as `savedScoreRedos`. (2) In `redoHypothetical()`, after `addRow()` creates the new row, restore `savedScoreRedos` with the new row's ID and push corresponding `actionRedoHistory` entries. (3) Fixed `redoScoreEdit()` to also search `data-fgs-row-id` (not just `data-original-row-id`) when looking up rows.
- **Files Changed**: `js/calculations/content-calculations.js`
- **Lesson**: When removing a row that has redo data, save that data into the removal action's redo entry. When re-creating the row, update saved entries with the new row ID. Always search both `data-original-row-id` and `data-fgs-row-id` when looking up rows.

### #008 — Editing Z score shows 600% instead of correct percentage
- **Date**: 2026-04-09
- **Symptom**: In a class with Z/5, Z/30, X/5, NG/12, editing Z/30 → 30/30 showed "Hypothetical: 600% A" instead of ~86% B. The 30-point denominator was completely lost from the calculation.
- **Root Cause**: Two interacting flaws: (1) `getModifiedScores()` had a Z-specific hack (`forceKeepOriginalDenominator`) that zeroed `modifiedTotal` for Z scores. (2) `calculateUnweighted()` used a two-pass system where the first pass skipped modified excluded rows' denominators. Combined: Z/30's denominator vanished → 30/5 = 600%. The hack was designed for weighted mode (where Focus's summary already includes Z denominators) but broke unweighted mode.
- **Fix**: (1) Treat Z/N as `wasExcluded=false, earned=0, total=N` in `parseScoreCell()` — Focus counts Z denominators, so they're not excluded. (2) Removed the `forceKeepOriginalDenominator` hack. (3) Simplified `calculateUnweighted()` to single-pass that reads directly from `editedScores`. (4) Simplified `calculateWeighted()` to use a universal delta approach. (5) Fixed `openScoreEditor()` fallback to match. (6) Extracted `classifyScoreText()` so Z/excluded detection lives in one place. (7) Added early-return guard in `calculate()` to clear displays when no modifications exist.
- **Files Changed**: `js/calculations/content-calculations.js`
- **Lesson**: Never use score-type-specific hacks in shared functions — use a unified delta formula (`modified - original`) that works for all cases. When Z/excluded detection logic exists in multiple places, they WILL drift and cause bugs. Extract to a single function.

### #009 — Hypothetical grade text stays after undoing all changes
- **Date**: 2026-04-09
- **Symptom**: After editing a score and then undoing the change, the red "(Hypothetical: 0% F)" text remained visible even though no modifications existed.
- **Root Cause**: `calculate()` always called `calculateUnweighted()`/`calculateWeighted()` which always called `showGrade()`/`showWeightedGrade()`, even when there were no hypotheticals or score edits. The display was never cleared.
- **Fix**: Added an early-return guard in `calculate()` that checks `hypotheticals` array and `hasActiveScoreEditsForClass()`. If both are empty, calls `clearDisplays()` (and `restoreOriginalCategoryData()` in weighted mode) and returns without running the calculation.
- **Files Changed**: `js/calculations/content-calculations.js`
- **Lesson**: Always check if modifications exist before displaying hypothetical results. The display lifecycle must match the data lifecycle — when data is cleared, the display must be cleared too.

### #010 — GPA results template showed dead "• 0 classes calculated" line
- **Date**: 2026-07-02
- **Symptom**: The GPA Step 2 template in `popup-html.js` contained a hardcoded `<p id="fgs-gpa-class-count">• 0 classes calculated</p>` that no JS ever updated.
- **Root Cause**: `renderResults()` in `gpa-calculator.js` replaces the entire `.fgs-gpa-info` block via `textContent` with the real count ("Calculating N classes • M skipped") before Step 2 is shown, so the template line was unreachable placeholder text — dead code masquerading as a display element.
- **Fix**: Deleted the dead `<p>` from the template. The real count comes from `renderResults()`.
- **Files Changed**: `js/ui/popup-html.js`
- **Lesson**: Template placeholders that JS fully overwrites are dead code — either wire them or delete them. Grep for the element's ID before assuming a template element is live.

### #011 — Weighted mode showed "100% A" when no category had any data
- **Date**: 2026-07-02
- **Symptom**: In a weighted class where every category showed "No Grades" (0/0), adding a 0/0 hypothetical made the popup display "Hypothetical: 100% A" while the category cells correctly showed 0% F.
- **Root Cause**: `calculateWeighted()`'s final-percent fallback was `usedWeightSum > 0 ? ... : 100` — it fabricated a perfect grade when no category contributed weight. The unweighted path's equivalent fallback correctly defaults to 0.
- **Fix**: Changed the fallback from `100` to `0` so both modes agree.
- **Files Changed**: `js/calculations/content-calculations.js`
- **Lesson**: Fallback/default values in parallel code paths (weighted vs unweighted) must agree. When a display is derived from per-category data, its empty-state default must match the per-category empty state.


### #012 — Extension did nothing on the Focus Portal home page
- **Date**: 2026-09-24
- **Symptom**: On `Modules.php?modname=misc/Portal.php` clicking the icon did nothing instead of showing the wrong-page popup. Students assumed the home page was the right page.
- **Root Cause**: `isFocusUrl()` in `background.js` accepted any `focusschoolsoftware.com` URL, so the popup was cleared and a message was sent to a content script that never loads there (manifest only matches `*Grades*`).
- **Fix**: `isFocusUrl()` now requires `modname=Grades/StudentGBGrades.php` or `modname=Grades/StudentRCGrades.php`.
- **Files Changed**: `js/core/background.js`
- **Lesson**: The background URL check must be at least as strict as the content-script `matches`, or the click silently goes nowhere.

### #013 — Core GPA removed
- **Date**: 2026-09-24
- **Symptom**: Core GPA numbers were misleading.
- **Root Cause**: Focus does not mark which classes are core; detection was a course-name guess (`isCoreSubject`) and the baseline depended on the course history being fully visible.
- **Fix**: Removed all Core GPA logic and UI (baseline scrape, projections, forgiveness core row, Core badge/checkbox, help popup, CSS, what's-new card).
- **Files Changed**: `gpa-calculator.js`, `content-main.js`, `popup-html.js`, `theme-system.js`, `feedback-system.js`
- **Lesson**: Don't ship a number the extension can't compute reliably, even with a disclaimer.

### #014 — Safari converter output was missing extension files and had a mismatched bundle ID
- **Date**: 2026-12-02
- **Symptom**: `safari-web-extension-converter . --project-location safari` produced a project with no `manifest.json`/`js`/`popup` in the Extension target, and the app bundle ID was `com.sebofion.Focus-Grade-Calculator` while the extension's was `com.sebofion.FocusGradeCalculator.Extension`.
- **Root Cause**: The converter drops the resource references when the project location is inside the source folder. The app bundle ID is derived from the app name, ignoring `--bundle-identifier`. App deployment target also defaulted to the current macOS (27.2).
- **Fix**: Hand-edited `project.xcproj`: added a Resources group pointing at the repo-root files, fixed the app bundle ID, set deployment target 12.0, version 1.7.4, team ID and app category.
- **Files Changed**: `safari/Focus Grade Calculator/Focus Grade Calculator.xcodeproj/project.xcproj`
- **Lesson**: Don't re-run the converter over this project; edit `project.xcproj` directly. The extension's bundle ID must start with the app's.

### #015 — Safari shows the wrong-page popup on a Focus grades page
- **Date**: 2026-12-02
- **Symptom**: Expected from Safari's permission model, not yet observed on a live Focus page: Safari does not grant `host_permissions` at install, so `tab.url` is `undefined` in `background.js` and the icon opens `wrong_page.html` everywhere.
- **Root Cause**: `updateIconBehavior()` treats an unknown URL as "not Focus". In Chrome an unknown URL really is a non-Focus page; in Safari it also means "no permission yet".
- **Fix**: Added `popup/wrong_page.js`: opening the popup grants `activeTab`, so the popup re-checks the tab URL, launches the calculator and closes itself. Added a Safari-only note explaining how to allow the site.
- **Files Changed**: `popup/wrong_page.js`, `popup/wrong_page.html`
- **Lesson**: A missing `tab.url` means "no permission", not "wrong site". Left `background.js` untouched so Chrome behaves exactly as before.

### #016 — Clicking the icon on a non-grades Focus page did nothing
- **Date**: 2026-12-02
- **Symptom**: On the Focus Portal page (`Modules.php?modname=misc/Portal.php`) clicking the toolbar icon did nothing at all. Found while testing in Safari; the same code path exists in Chrome.
- **Root Cause**: `isFocusUrl()` matches any `focusschoolsoftware.com` URL, so the popup is cleared and `onClicked` sends a message — but the content script only loads on Grades URLs, and the `sendMessage` failure was swallowed silently.
- **Fix**: On `sendMessage` failure, set the popup to `wrong_page.html` for that tab and call `chrome.action.openPopup()`. Failure means `lastError` OR an undefined response: Safari sets no `lastError` when nothing is listening (measured: `err=null resp=undefined`).
- **Files Changed**: `js/core/background.js`
- **Lesson**: A swallowed `lastError` on a user click is a dead button. Every click path needs visible feedback.

### #017 — Safari never injected the content scripts (icon click did nothing on Grades pages)
- **Date**: 2026-12-02
- **Symptom**: In Safari, with site access granted, clicking the icon on a Grades page did nothing. Temporary logging from the background showed the tab URL was readable but no content script ever loaded.
- **Root Cause**: Safari does not match the query string in manifest match patterns, so `.../Modules.php?*Grades*` matched nothing. Safari also ignores `include_globs`.
- **Fix**: `matches` is now `.../focus/Modules.php*` with `include_globs: ["*Modules.php?*Grades*"]` (keeps Chrome's injection set unchanged). Because Safari injects on every Modules.php page, `content-main.js` returns at the top unless the URL matches `/Modules\.php\?.*Grades/`.
- **Files Changed**: `manifest.json`, `js/core/content-main.js`, `js/core/background.js`, `popup/wrong_page.js`
- **Lesson**: Never put `?query` in a match pattern for Safari; match the path and gate on `location.href` in JS. To debug Safari's background, POST to a local HTTP server with CORS headers — the system log shows nothing.

### #018 — Unreadable text, clipped title, Escape and Reset surprises
- **Date**: 2026-12-02
- **Symptom**: (a) header title showed "Gra…" on the home screen; (b) "Reset All" was white text on a 90% white button in Default Blue, and white text sat on the pale end of the Default Blue, Sunset and Ocean gradients; (c) Escape on the help modal also hid the calculator; (d) "Reset All" wiped every what-if change and the undo history with no confirmation; (e) mousedown on a header button started a drag.
- **Root Cause**: (a) home screen was 295px wide while every other screen was 330px, and the title was allowed to shrink; (b) theme values chosen without checking the text color drawn on them; (c) the global Escape handler only knew some of the overlays; (d, e) missing guards.
- **Fix**: home width 330px and title `flex-shrink: 0`; Default Blue `buttonSecondary` 0.25 like the other dark themes and darker gradient ends; Escape handler returns for the help modal; Reset goes through `showInlineConfirm` when there is something to lose; drag ignores `button` targets.
- **Files Changed**: `js/ui/theme-system.js`, `js/features/gpa-calculator.js`, `js/core/content-main.js`
- **Lesson**: A new overlay must be added to the Escape handler in `content-main.js`. Check text contrast at both ends of a gradient.

---

## Patterns to Watch For

These recurring themes caused multiple bugs:

1. **Row ID changes**: `addRow()` generates a new `data-fgs-row-id` every time. Any undo/redo data referencing the old ID becomes stale. Always update saved references when re-creating rows.

2. **Missing category**: Score edits in weighted mode MUST have a `category` field. If missing, `calculateWeighted()` silently ignores the modification. Use multiple fallbacks: `getCell(row, 'category')` → `data-assignment-info` JSON → cell text scan.

3. **Redo data preservation**: Every action that removes state (delete, undo-add, reset) must save enough data to reconstruct that state on redo. The pattern is always: save BEFORE deleting.

4. **DOM property vs attribute**: Focus SIS sometimes sets DOM properties (like `select.value`) instead of HTML attributes. MutationObserver can't detect property changes — use polling as fallback.

5. **Original state capture timing**: Save original state at calculator launch, not at first modification. Otherwise, "restore to original" has nothing to restore from if the user only edits (without adding hypotheticals).

6. **Z score semantics**: Z/N means "zero grade with denominator" — Focus counts Z's denominator in the total. Treat as `wasExcluded=false, earned=0, total=N`. All Z/excluded detection MUST go through `classifyScoreText()` to prevent drift between parsing locations.

7. **Display lifecycle**: Hypothetical grade displays must be cleared when all modifications are removed. The `calculate()` early-return guard handles this — don't bypass it.
