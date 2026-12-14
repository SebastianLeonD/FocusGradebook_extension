// Runs the real content scripts against Focus's gradebook DOM (Dec 2026 layout) in jsdom.
// Run: cd tests && npm install && npm test
// Optional: save live pages as ../newPage.html (weighted) and ../newPageUnweighted.html
// (git-ignored, they hold real grades) and they are tested too.
const { test } = require("node:test");
const assert = require("node:assert");
const { load: loadScripts, savedPage } = require("./load");

// Mirrors the live page: an "Expand View" icon column with no <th>, and the
// category data-field on an inner <span> of td.category-cell. Ungraded (NG) cells are plain text.
function row(name, earned, total, category) {
	const points = earned === "NG" ? `NG / ${total}` : `
			<span data-field="points_earned">${earned}</span>
			<input type="hidden" data-field="points_possible" value="${total}">
			<span class="filter-hidden checkbox-remove printHidden">/</span>
			<span class="checkbox-remove printHidden" data-field="points_possible">${total}</span>
			<span class="printVisible checkbox-remove"><span data-field="points_earned">${earned}</span><input value="/" data-field="/"><span data-field="points_possible">${total}</span></span>`;
	return `<tr class="dataTable-row dataTable-recordRow">
		<td class="dataTable-iconColumn dataTable-viewRecordColumn printHidden" title="Expand View"><div class="dataTable-viewRecordButton"></div></td>
		<td class="tacky-left dataTable-recordColumn"><div class="assignment-name-link g-flex-cell">
			<span data-field="assignment_title">${name}</span>
			<span class="grade-excluded-message hidden"> Excluded from Grade </span></div></td>
		<td class="tacky-left points-cell primary-grade-cell dataTable-recordColumn">${points}</td>
		<td class="student-percent dataTable-recordColumn"><span data-field="percent">-</span></td>
		<td class="student-letter dataTable-recordColumn"><span data-field="letter">-</span></td>
		<td class="simulate-insert-hide-cell category-cell dataTable-recordColumn"><span data-field="category_title">${category}</span></td>
		<td data-field="comment" class="record input dataTable-recordColumn data-field-comment"></td>
		<td class="simulate-insert-hide-cell dataTable-recordColumn"><span data-field="updated_at">Mon, 30 Nov 2026</span></td>
	</tr>`;
}

const WEIGHTED_TABLE = `<div class="student-gb-grades-weighted-grades-container"><table class="student-gb-grades-weighted-grades"><tbody>
	<tr class="student-gb-grades-weighted-grades-header"><td class="student-gb-grades-weighted-grades-cell"></td>
		<td class="student-gb-grades-weighted-grades-cell" data-assignment-type-id="1"> Tests </td>
		<td class="student-gb-grades-weighted-grades-cell" data-assignment-type-id="2"> Quizzes/Projects </td>
		<td class="student-gb-grades-weighted-grades-cell" data-assignment-type-id="3"> Homework </td>
		<td class="student-gb-grades-weighted-grades-cell" data-assignment-type-id="4"> Participation </td>
		<td class="student-gb-grades-weighted-grades-cell"> Weighted Grade </td></tr>
	<tr><td class="student-gb-grades-weighted-grades-cell"> Percent of Grade </td>
		<td> 40% </td><td> 30% </td><td> 20% </td><td> 10% </td><td></td></tr>
	<tr><td class="student-gb-grades-weighted-grades-cell"> Score </td>
		<td class="student-gb-grades-weighted-grades-score-cell"> </td>
		<td class="student-gb-grades-weighted-grades-score-cell"> 26/30 87% B+ </td>
		<td class="student-gb-grades-weighted-grades-score-cell"> 7/10 70% C- </td>
		<td class="student-gb-grades-weighted-grades-score-cell"> 4/5 80% B- </td>
		<td class="student-gb-grades-weighted-grades-score-cell"> 81% B- </td></tr>
</tbody></table></div>`;

function page(weighted, rows) {
	return `<!DOCTYPE html><body>
		<div class="gradebook-grid-title-container"><select class="student-gb-grades-course"><option selected>Test Class</option></select></div>
		${weighted ? WEIGHTED_TABLE : ""}
		<table class="grades-grid dataTable dataTable-table"><thead><tr>
			<th>Assignment</th><th>Points</th><th>Percent</th><th>Grade</th><th>Category</th><th>Comment</th><th>Last Modified</th>
		</tr></thead><tbody>${rows.join("")}</tbody></table></body>`;
}

const WEIGHTED_ROWS = [
	row("Quiz 1", 8, 10, "Quizzes/Projects"),
	row("Project", 18, 20, "Quizzes/Projects"),
	row("HW 1", 7, 10, "Homework"),
	row("Missing", "NG", 10, "Participation"),
	row("Exit ticket", 4, 5, "Participation"),
];
const UNWEIGHTED_ROWS = [
	row("Lab 1", 9, 10, "Assignments"),
	row("Lab 2", "NG", 17, "Assignments"),
	row("Lab 3", 0, 5, "Assignments"),
];

function load(html, weighted) {
	const w = loadScripts(html, ["js/core/content-utilities.js", "js/calculations/content-calculations.js"]);
	w.eval(`mode = ${JSON.stringify(weighted ? "weighted" : "unweighted")}; currentClassId = "test";
		buildColumnIndexMap(); saveOriginalCategoryData(); makeScoresEditable();`);
	return w;
}

// Edits every score to full points through the real editor (click → input → blur)
function editAllToFull(w) {
	w.document.querySelectorAll(".grades-grid tbody tr").forEach((tr) => {
		const cell = tr.querySelector("td.points-cell");
		const total = cell.textContent.match(/\/\s*([\d.]+)/)[1];
		cell.click();
		const input = cell.querySelector("input[type=text]");
		assert.ok(input, "score editor did not open");
		input.value = total;
		input.dispatchEvent(new w.FocusEvent("blur"));
	});
	w.eval("calculate()");
}

const shownGrade = (w, weighted) => weighted
	? w.document.querySelector(".injected-hypo-weighted.student-gb-grades-weighted-grades-score-cell")?.textContent
	: w.document.getElementById("hypothetical-grade")?.textContent;

test("category is read from td.category-cell, not the letter-grade cell", () => {
	const w = load(page(true, WEIGHTED_ROWS), true);
	const cats = [...w.document.querySelectorAll(".grades-grid tbody tr")]
		.map((tr) => w.eval("getCell")(tr, "category").textContent.trim());
	assert.deepStrictEqual(cats, ["Quizzes/Projects", "Quizzes/Projects", "Homework", "Participation", "Participation"]);
});

test("weighted: editing every score to full points gives 100%", () => {
	const w = load(page(true, WEIGHTED_ROWS), true);
	editAllToFull(w);
	assert.match(shownGrade(w, true), /^100%/);
});

test("weighted: one edit moves only its own category", () => {
	const w = load(page(true, WEIGHTED_ROWS), true);
	const cell = w.document.querySelectorAll("td.points-cell")[2]; // HW 1: 7/10 → 10/10
	cell.click();
	const input = cell.querySelector("input[type=text]");
	input.value = "10";
	input.dispatchEvent(new w.FocusEvent("blur"));
	w.eval("calculate()");
	const hw = w.document.querySelectorAll(".student-gb-grades-weighted-grades tr")[2].querySelectorAll("td")[3];
	assert.match(hw.textContent, /^10\/10 100%/);
	// Quizzes 26/30, Homework 10/10, Participation 4/5 over 60% of weight → 90%
	assert.match(shownGrade(w, true), /^90%/);
});

test("weighted: added assignment goes into the chosen category", () => {
	const w = load(page(true, WEIGHTED_ROWS), true);
	w.eval(`(() => { const d = { earned: 0, total: 10, category: "Homework", name: "What if", classKey: getCurrentClassKey() };
		hypotheticals.push(d); addRow(d); calculate(); })()`);
	const added = w.document.querySelector(".grades-grid tbody tr.hypothetical");
	assert.strictEqual(added.querySelector("td.category-cell").textContent, "Homework");
	assert.strictEqual(added.querySelector("td.student-letter").textContent, "F");
	const hw = w.document.querySelectorAll(".student-gb-grades-weighted-grades tr")[2].querySelectorAll("td")[3];
	assert.match(hw.textContent, /^7\/20 35%/);
});

test("score editor: Enter saves the edit without waiting for blur", () => {
	const w = load(page(true, WEIGHTED_ROWS), true);
	const cell = w.document.querySelectorAll("td.points-cell")[2]; // HW 1: 7/10
	cell.click();
	const input = cell.querySelector("input[type=text]");
	input.click(); // clicking into the open editor must not reopen it and reset the value
	assert.strictEqual(cell.querySelector("input[type=text]"), input);
	input.value = "10";
	input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	w.eval("calculate()");
	assert.strictEqual(cell.getAttribute("data-score-modified"), "true");
	assert.match(shownGrade(w, true), /^90%/);
});

test("weighted: percent-only category cell rebuilds its points from the rows", () => {
	const w = load(page(true, WEIGHTED_ROWS).replace(" 26/30 87% B+ ", " 87% B+ "), true);
	w.eval(`(() => { const d = { earned: 0, total: 10, category: "Quizzes/Projects", name: "x", classKey: getCurrentClassKey() };
		hypotheticals.push(d); addRow(d); calculate(); })()`);
	const q = w.document.querySelectorAll(".student-gb-grades-weighted-grades tr")[2].querySelectorAll("td")[2];
	assert.match(q.textContent, /^26\/40 65%/); // not 0/10 — the class's real points stay in
});

test("weighted: category totals with thousands separators parse", () => {
	const html = page(true, WEIGHTED_ROWS).replace(" 26/30 87% B+ ", " 1,026/1,030 99.6% A ");
	const w = load(html, true);
	w.eval(`(() => { const d = { earned: 0, total: 10, category: "Quizzes/Projects", name: "x", classKey: getCurrentClassKey() };
		hypotheticals.push(d); addRow(d); calculate(); })()`);
	const q = w.document.querySelectorAll(".student-gb-grades-weighted-grades tr")[2].querySelectorAll("td")[2];
	assert.match(q.textContent, /^1026\/1040 /);
});

test("unweighted: editing every score to full points gives 100%", () => {
	const w = load(page(false, UNWEIGHTED_ROWS), false);
	editAllToFull(w);
	assert.match(shownGrade(w, false), /Hypothetical: 100%/);
});

for (const [file, weighted] of [["newPage.html", true], ["newPageUnweighted.html", false]]) {
	const html = savedPage(file);
	test(`saved live page ${file}: every score at full points gives 100%`, { skip: !html && "not saved locally" }, () => {
		const w = load(html, weighted);
		editAllToFull(w);
		assert.match(shownGrade(w, weighted), weighted ? /^100%/ : /Hypothetical: 100%/);
	});
}

test("diagnostics: logs extension clicks and errors, never grades or names", () => {
	const w = loadScripts(page(true, WEIGHTED_ROWS), ["js/core/content-utilities.js", "js/calculations/content-calculations.js", "js/features/feedback-system.js"]);
	w.eval(`mode = "weighted"; currentClassId = "test"; buildColumnIndexMap(); saveOriginalCategoryData(); makeScoresEditable();`);
	const cell = w.document.querySelectorAll("td.points-cell")[2];
	cell.click();
	const input = cell.querySelector("input[type=text]");
	input.value = "9";
	input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	w.eval(`logError(new Error("boom"))`);
	const d = w.eval("buildDiagnostics()");
	const parsed = JSON.parse(d);
	assert.ok(parsed.log.some((l) => l.includes("click row points")), parsed.log.join("\n"));
	assert.ok(parsed.log.some((l) => l.includes("key Enter in row points")));
	assert.ok(parsed.log.some((l) => l.includes("ERROR boom")));
	assert.strictEqual(parsed.rowsCounted, 4);
	assert.deepStrictEqual(parsed.weightedTable[2].slice(2, 4), ["#/# #% B+", "#/# #% C-"]);
	for (const secret of ["HW 1", "Quiz 1", "Test Class", "26/30", "7/10"]) assert.ok(!d.includes(secret), `leaked ${secret}`);
});
