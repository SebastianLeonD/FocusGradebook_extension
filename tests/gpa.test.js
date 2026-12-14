// GPA calculator against the Grades tab (StudentRCGrades.php) DOM, Dec 2026 layout.
// Optional: save the live Grades tab as ../newPageGPA.html (git-ignored) to test it too.
const { test } = require("node:test");
const assert = require("node:assert");
const { load: loadScripts, savedPage } = require("./load");

const GPA_URL = "https://example.focusschoolsoftware.com/focus/Modules.php?modname=Grades/StudentRCGrades.php";

// Grade cells link to the class gradebook; the current quarter shows "58% F"
const cell = (field, text) => `<td class="right nowrap record input dataTable-recordColumn data-field-${field}" data-field="${field}">${text ? `<a class="cell-link" href="#"> ${text} <div class="calculated-grade"></div></a>` : " "}</td>`;

function row(year, name, g, credits = "0") {
	return `<tr class="dataTable-row dataTable-recordRow center student-grade">
		<td class="dataTable-iconColumn dataTable-viewRecordColumn printHidden" title="Expand View"><div class="dataTable-viewRecordButton"></div></td>
		<td data-field="syear_display"> ${year} </td>
		<td data-field="course_name"> ${name} </td>
		${["mp_q1", "mp_q2", "mp_s1_exam", "mp_s1", "mp_q3", "mp_q4", "mp_s2_exam", "mp_s2"].map((f) => cell(f, g[f])).join("")}
		<td data-field="credits_earned"> ${credits} </td>
	</tr>`;
}

// Same stats as a real transcript: 22.5 credits attempted, but the GPA divides by 22
// (72.5 QP / 22 = 3.2955; weighted 95.5 / 22 = 4.3409).
const STATS = `<div class="gpa_stats_table"><table>
	<tr><td>Cumulative GPA</td><td data-test="cumulative-gpa-cell-value">3.2955</td>
		<td>Total Credits Earned</td><td data-test="total-credits-earned-cell-value">22.50</td></tr>
	<tr><td>Cumulative Weighted GPA</td><td data-test="cumulative-weighted-gpa-cell-value">4.3409</td>
		<td>Total Credits Attempted</td><td data-test="total-credits-attempted-cell-value">22.50</td></tr>
	<tr><td>Quality Points</td><td data-test="quality-points-cell-value">72.50</td>
		<td>As of</td><td data-test="as-of-cell-value">12/07/2026</td></tr>
</table></div>`;

const ROWS = [
	row("CURRENT", "AP STAT", { mp_q1: "C", mp_q2: "58% F" }),
	row("CURRENT", "ENG HON 4", { mp_q1: "A", mp_q2: "80% B" }),
	row("CURRENT", "APPROACH LEADER", { mp_q1: "A", mp_q2: "91% A" }),
	row("CURRENT", "ECONOMICS HONORS", {}),                       // no grades yet
	row("CURRENT", "NC STUDY HALL", { mp_q1: "NG", mp_q2: "NG" }), // never counted
	row("2025-2026", "CHEMISTRY 1", { mp_q1: "A", mp_q2: "B+", mp_s1_exam: "B+", mp_s1: "B+" }, "1.00"),
];

// Loads the Grades tab; "CURRENT" rows get whatever school year the extension considers current
function load(html) {
	const w = loadScripts(html, ["js/core/content-utilities.js", "js/calculations/content-calculations.js", "js/features/gpa-calculator.js"], GPA_URL);
	const year = w.eval("getCurrentAcademicYear()");
	w.document.querySelectorAll('[data-field="syear_display"]').forEach((td) => {
		if (td.textContent.trim() === "CURRENT") td.textContent = year;
	});
	w.eval("extractBaselineGPAStats(false); extractClassData();");
	return w;
}

const fixture = () => load(`<!DOCTYPE html><body>${STATS}<table class="dataTable"><tbody>${ROWS.join("")}</tbody></table></body>`);
// Arrays from the page realm fail deepStrictEqual against Node arrays; copy them over
const classes = (w) => [...w.eval("gpaCalculatorData.classes")];
const byName = (w, name) => classes(w).find((c) => c.name === name);

// Runs semester 1 with the given exam grades (the user picks exams in the UI)
function project(w, exams) {
	w.eval("gpaCalculatorData.selectedSemester = 'semester1'; gpaCalculatorData.selectedClasses = gpaCalculatorData.classes.slice();");
	for (const c of classes(w)) c.quarters.s1Exam = exams[c.name] ?? "";
	w.eval("calculateGPAs()");
	return w.eval("gpaCalculatorData.projectedGPAs");
}

test("scrapes current-year graded classes only, reading the letter from '58% F'", () => {
	const w = fixture();
	assert.deepStrictEqual(classes(w).map((c) => c.name), ["AP STAT", "ENG HON 4", "APPROACH LEADER"]);
	assert.deepStrictEqual([byName(w, "AP STAT").quarters.q1, byName(w, "AP STAT").quarters.q2], ["C", "F"]);
	assert.deepStrictEqual(classes(w).map((c) => c.type), ["AP", "Honors", "Regular"]);
	assert.deepStrictEqual(classes(w).map((c) => c.credits), [0.5, 0.5, 0.5]);
});

test("baseline uses the GPA's own credits (QP / GPA = 22), not credits attempted (22.5)", () => {
	const b = fixture().eval("gpaCalculatorData.baselineStats");
	assert.strictEqual(b.cumulativeGPA, 3.2955);
	assert.strictEqual(b.qualityPoints, 72.5);
	assert.strictEqual(b.gpaCredits, 22);
});

test("semester grades follow the BCPS formula and the 2-of-3 passing rule", () => {
	const w = fixture();
	const p = project(w, { "AP STAT": "F", "ENG HON 4": "B", "APPROACH LEADER": "EX" });
	const letters = Object.fromEntries(p.classResults.map((r) => [r.name, r.semesterLetter]));
	// AP STAT: C(6) + F(0) + F(0) = 6 → D on points, but only 1 of 3 passing → F
	// ENG HON 4: A(12) + B(9) + B(6) = 27 → B+
	// APPROACH LEADER: exam exempt → (12 + 12) × 32/24 = 32 → A
	assert.deepStrictEqual(letters, { "AP STAT": "F", "ENG HON 4": "B+", "APPROACH LEADER": "A" });
});

test("projected GPAs add 1.5 new credits to the 22-credit baseline", () => {
	const p = project(fixture(), { "AP STAT": "F", "ENG HON 4": "B", "APPROACH LEADER": "EX" });
	// Unweighted: F 0 + B+ 3.0 + A 4.0 = 7 × 0.5 = 3.5 QP → (72.5 + 3.5) / 23.5
	assert.strictEqual(p.cumulativeProjected, Math.round((76 / 23.5) * 1000) / 1000);
	// Weighted: AP F 0 (no bonus below C) + Honors B+ 4.5 + A 4.0 = 8.5 × 0.5 = 4.25 → (4.3409 × 22 + 4.25) / 23.5
	assert.strictEqual(p.weightedProjected, Math.round(((4.3409 * 22 + 4.25) / 23.5) * 1000) / 1000);
	assert.strictEqual(p.includedCount, 3);
});

test("a class with no exam grade is skipped and reported", () => {
	const p = project(fixture(), { "AP STAT": "C", "ENG HON 4": "A" });
	assert.deepStrictEqual([...p.missingClasses], ["APPROACH LEADER"]);
	assert.strictEqual(p.includedCount, 2);
});

test("full year counts each semester's grade separately (one failed semester isn't a failed year)", () => {
	const w = fixture();
	w.eval("gpaCalculatorData.selectedSemester = 'fullYear'; gpaCalculatorData.selectedClasses = gpaCalculatorData.classes.filter(c => c.name === 'ENG HON 4');");
	const c = byName(w, "ENG HON 4");
	// S1: A, A, A → A.  S2: F, F, A → fails 2-of-3 → F.  One credit for the year.
	Object.assign(c.quarters, { q1: "A", q2: "A", s1Exam: "A", q3: "F", q4: "F", s2Exam: "A" });
	c.credits = 1;
	w.eval("calculateGPAs()");
	const p = w.eval("gpaCalculatorData.projectedGPAs");
	assert.strictEqual(p.addedCredits, 1);
	assert.strictEqual(p.unweighted, 2);   // (A 4.0 + F 0) / 2
	assert.strictEqual(p.weighted, 2.5);   // Honors: (A 5.0 + F 0) / 2
});

const live = savedPage("newPageGPA.html");
test("saved live page newPageGPA.html: baseline and classes scrape", { skip: !live && "not saved locally" }, () => {
	const w = load(live);
	const b = w.eval("gpaCalculatorData.baselineStats");
	assert.ok(b && b.cumulativeGPA > 0 && b.qualityPoints > 0, "baseline GPA stats not found");
	// The GPA's credits must reproduce the GPA Focus shows
	assert.ok(Math.abs(b.qualityPoints / b.gpaCredits - b.cumulativeGPA) < 0.001);
	const year = w.eval("getCurrentAcademicYear()");
	if (!live.includes(`>${year}<`) && !new RegExp(`>\\s*${year}\\s*<`).test(live)) return; // page from another school year
	assert.ok(classes(w).length > 0, "no current-year classes scraped");
	for (const c of classes(w)) {
		assert.ok(!/STUDY HALL/i.test(c.name));
		for (const q of ["q1", "q2", "q3", "q4", "s1Exam", "s2Exam"]) {
			assert.match(c.quarters[q], /^(|A|B\+?|C\+?|D\+?|F|EX)$/, `${c.name} ${q}`);
		}
	}
});

test("semester lookup: tapping two quarter grades shows the semester grade and points for every exam grade", () => {
	const w = loadScripts("<body></body>", ["js/core/content-utilities.js", "js/features/gpa-calculator.js", "js/features/feedback-system.js"], GPA_URL);
	w.eval("openSemesterLookup()");
	const tap = (key, letter) => w.document.querySelector(`[data-key="${key}"] [data-grade="${letter}"]`).click();
	const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
	const rows = () => [...w.document.querySelectorAll(".fgs-lookup-row")].map(text);
	const final = () => text(w.document.querySelector(".fgs-lookup-final"));

	tap("q1", "B");
	assert.deepStrictEqual(rows(), [], "nothing shown until both quarters are picked");
	tap("q2", "B");
	// 9 + 9 + exam points against the 28 / 24.5 / 20 / 16.5 cutoffs
	assert.deepStrictEqual(rows(), ["A 26 pts B+", "D or better 20 to 24.2 pts B", "F 18 pts C+"]);
	assert.match(final(), /C\+ ?to ?B\+ depending on your exam 9 \+ 9 = 18 points before the exam/);

	// All A is 32 points
	tap("q1", "A"); tap("q2", "A"); tap("exam", "A");
	assert.match(final(), /A with a A on the exam 12 \+ 12 \+ 8 = 32 of 32 points/);
	tap("exam", "A");
	assert.match(final(), /before the exam/, "tapping the exam grade again clears it");

	// One failed quarter: the exam decides whether 2 of the 3 are passed
	tap("q1", "B"); tap("q2", "F"); tap("exam", "F");
	assert.deepStrictEqual(rows(), ["A 17 pts C+", "C or better 13 to 15.2 pts C", "D or better 11 to 11.2 pts D+", "Ffewer than 2 of 3 passed 9 pts F"]);
	assert.match(text(w.document.querySelector(".fgs-lookup-picked")), /^F/);
	assert.equal(w.document.querySelector('[data-key="q2"] [aria-pressed="true"]').dataset.grade, "F");
});
