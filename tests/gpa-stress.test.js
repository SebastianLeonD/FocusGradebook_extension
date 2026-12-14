// GPA calculator against an independent re-statement of BCPS Policy 4000 (formerly 6000.1):
// every quarter/quarter/exam combination, then random class loads in all three modes.
const { test } = require("node:test");
const assert = require("node:assert");
const { load } = require("./load");

const URL = "https://example.focusschoolsoftware.com/focus/Modules.php?modname=Grades/StudentRCGrades.php";
const w = load("<!DOCTYPE html><body></body>", ["js/core/content-utilities.js", "js/calculations/content-calculations.js", "js/features/gpa-calculator.js"], URL);

const LETTERS = ["A", "B+", "B", "C+", "C", "D+", "D", "F"];
const QUARTER = { A: 12, "B+": 9.3, B: 9, "C+": 6.3, C: 6, "D+": 3.3, D: 3, F: 0 };
const EXAM = { A: 8, "B+": 6.2, B: 6, "C+": 4.2, C: 4, "D+": 2.2, D: 2, F: 0 };
const CUTOFFS = [[28, "A"], [24.5, "B+"], [20, "B"], [16.5, "C+"], [12, "C"], [8.5, "D+"], [5, "D"], [-1, "F"]];
const UNWEIGHTED = { A: 4, "B+": 3, B: 3, "C+": 2, C: 2, "D+": 1, D: 1, F: 0 };
const WEIGHTED = { A: 4, "B+": 3.5, B: 3, "C+": 2.5, C: 2, "D+": 1.5, D: 1, F: 0 };
const BONUS = { AP: 2, AICE: 2, IB: 2, DualEnrollment: 2, Honors: 1, PreAP: 1, PreAICE: 1, PreIB: 1, Gifted: 1, Regular: 0 };

// Policy: total the points; pass needs both quarters, or one quarter and the exam
function semester(q1, q2, exam) {
	const pass = (l) => l !== "F";
	if (exam === "EX") {
		const letter = CUTOFFS.find(([min]) => (QUARTER[q1] + QUARTER[q2]) * 32 / 24 >= min)[1];
		return pass(q1) && pass(q2) ? letter : "F";
	}
	const letter = CUTOFFS.find(([min]) => QUARTER[q1] + QUARTER[q2] + EXAM[exam] >= min)[1];
	return (pass(q1) && pass(q2)) || ((pass(q1) || pass(q2)) && pass(exam)) ? letter : "F";
}
const weightedPoints = (letter, type) => WEIGHTED[letter] + (UNWEIGHTED[letter] >= 2 ? BONUS[type] : 0);

test("semester grade: all 576 quarter/quarter/exam combinations match the policy", () => {
	const analyse = w.eval("bcpsSemesterAnalysis");
	for (const q1 of LETTERS) for (const q2 of LETTERS) for (const exam of [...LETTERS, "EX"]) {
		const got = analyse({ q1, q2, s1Exam: exam }, "semester1").semesterLetter;
		assert.strictEqual(got, semester(q1, q2, exam), `${q1} ${q2} ${exam}`);
		assert.strictEqual(analyse({ q3: q1, q4: q2, s2Exam: exam }, "semester2").semesterLetter, got, "S2 differs from S1");
	}
	// a quarter can never be "exempt", and a missing grade is never guessed
	assert.strictEqual(analyse({ q1: "A", q2: "", s1Exam: "A" }, "semester1"), null);
	assert.strictEqual(analyse({ q1: "A", q2: "A", s1Exam: "" }, "semester1"), null);
});

test("projected GPAs: 3000 random class loads match the arithmetic in every mode", () => {
	let seed = 7;
	const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const pick = (a) => a[Math.floor(rand() * a.length)];
	const round = (v) => Math.round(v * 1000) / 1000;
	for (let run = 0; run < 3000; run++) {
		const mode = pick(["semester1", "semester2", "fullYear"]);
		const baseline = rand() < 0.1 ? null : { cumulativeGPA: round(rand() * 4), weightedGPA: round(rand() * 6), gpaCredits: pick([0, 5.5, 12, 22, 27.5]), asOf: "x" };
		if (baseline) baseline.qualityPoints = round(baseline.cumulativeGPA * baseline.gpaCredits);
		const classes = Array.from({ length: 1 + Math.floor(rand() * 8) }, (_, i) => {
			const g = () => (rand() < 0.08 ? "" : pick(LETTERS));
			const ex = () => (rand() < 0.1 ? "EX" : g());
			return { id: "c" + i, name: "C" + i, type: pick(Object.keys(BONUS)), credits: pick([0.5, 1, 0.25]), userCredits: rand() < 0.2 ? pick([0.5, 1, 2]) : null,
				quarters: { q1: g(), q2: g(), s1Exam: ex(), q3: g(), q4: g(), s2Exam: ex() } };
		});
		w.gpaTest = { mode, baseline, classes };
		w.eval("gpaCalculatorData.selectedSemester = gpaTest.mode; gpaCalculatorData.baselineStats = gpaTest.baseline; gpaCalculatorData.selectedClasses = gpaTest.classes; calculateGPAs();");
		const got = w.eval("gpaCalculatorData.projectedGPAs");

		let credits = 0, un = 0, wt = 0, counted = 0;
		for (const c of classes) {
			const q = c.quarters, complete = (a, b, e) => a && b && e;
			const sems = [];
			if (mode !== "semester2" && complete(q.q1, q.q2, q.s1Exam)) sems.push(semester(q.q1, q.q2, q.s1Exam));
			if (mode !== "semester1" && complete(q.q3, q.q4, q.s2Exam)) sems.push(semester(q.q3, q.q4, q.s2Exam));
			if (!sems.length) continue;
			counted++;
			const cr = c.userCredits ?? c.credits;
			credits += cr;
			for (const letter of sems) { un += UNWEIGHTED[letter] * cr / sems.length; wt += weightedPoints(letter, c.type) * cr / sems.length; }
		}
		const ctx = `run ${run} ${mode} ${JSON.stringify(classes.map((c) => [c.type, c.userCredits ?? c.credits, c.quarters]))}`;
		assert.strictEqual(got.includedCount, counted, ctx);
		assert.strictEqual(got.skippedCount, classes.length - counted, ctx);
		assert.strictEqual(got.unweighted, credits ? round(un / credits) : null, ctx);
		assert.strictEqual(got.weighted, credits ? round(wt / credits) : null, ctx);
		if (baseline && credits > 0) {
			assert.strictEqual(got.cumulativeProjected, round((baseline.qualityPoints + un) / (baseline.gpaCredits + credits)), ctx);
			assert.strictEqual(got.weightedProjected, round((baseline.weightedGPA * baseline.gpaCredits + wt) / (baseline.gpaCredits + credits)), ctx);
		} else {
			assert.strictEqual(got.cumulativeProjected, null, ctx);
		}
		for (const v of [got.unweighted, got.weighted, got.cumulativeProjected, got.weightedProjected]) assert.ok(v === null || Number.isFinite(v), ctx);
	}
});

test("grade cells: odd Focus text never turns into a wrong letter", () => {
	const read = (text) => { const td = w.document.createElement("td"); td.textContent = text; return w.eval("extractLetterFromGradeCell")(td); };
	const expected = { "92% A": "A", " 58% F ": "F", "B+": "B+", "89% B+": "B+", "NG": "", "--": "", "": "", "EX": "EX", "Exempt": "EX",
		"P": "", "I": "", "INC": "", "W": "", "WF": "", "S": "", "U": "", "N": "", "100% A": "A", "c+": "C+", "D": "D", "T": "", "NC": "", "GB A": "A", "A GB": "A" };
	for (const [text, letter] of Object.entries(expected)) assert.strictEqual(read(text), letter, JSON.stringify(text));
});
