// Stress: odd score formats × odd inputs × every editor, in both class types.
// No exact model here, only things that must always hold: the extension logs no error,
// never shows NaN/undefined/Infinity, shows a sane grade, and Reset All puts every cell back.
const { test } = require("node:test");
const assert = require("node:assert");
const { load } = require("./load");

// Every score format Focus is known to show, plus a few it might
const SCORES = ["8 / 10", "NG / 10", "Z / 5", "X / 10", "* / 10", "EXC / 20", "0 / 0", "5 / 0", "10.5 / 10",
	"1,000 / 1,000", "0 / 10", "✓", "NG", "", "7.25 / 8.5", "100 / 100", "0.5 / 1", "12 / 10", "I / 50"];
const INPUTS = ["0", "5", "10", "x", "X", "", " ", "abc", "-5", "1e2", "999999", "3.14159", "07", "5/10", "50%", "٣", "NaN", "Infinity", "<b>1</b>"];
const PERCENTS = ["0", "50", "100", "150", "-1", "abc", "", "99.999", "x"];
const LETTERS = ["A", "b+", "F", "Z", "", "a-", "C+", "E", "7"];
const CATS = ["Tests", "Quizzes/Projects", "Homework", "Participation"];

function page(weighted) {
	const rows = SCORES.map((score, i) => `<tr class="dataTable-row"><td class="dataTable-viewRecordColumn"></td>
		<td><div class="assignment-name-link"><span data-field="assignment_title">Row ${i}</span><span class="grade-excluded-message${i % 7 === 3 ? "" : " hidden"}">Excluded</span>
			<input type="hidden" class="assignment-id-holder" value="${500 + i}"></div></td>
		<td class="points-cell">${score}</td><td class="student-percent"><span data-field="percent">80%</span></td>
		<td class="student-letter"><span data-field="letter">B</span></td>
		<td class="category-cell"><span data-field="category_title">${CATS[i % 4]}</span></td></tr>`).join("");
	const table = `<div class="student-gb-grades-weighted-grades-container"><table class="student-gb-grades-weighted-grades"><tbody>
		<tr class="student-gb-grades-weighted-grades-header"><td></td>${CATS.map((c, i) => `<td data-assignment-type-id="${i}"> ${c} </td>`).join("")}<td> Weighted Grade </td></tr>
		<tr><td> Percent of Grade </td><td> 40% </td><td> 30% </td><td> 20% </td><td> 10% </td><td></td></tr>
		<tr><td> Score </td><td> </td><td> 1,026/1,030 99% A </td><td> 87% B+ </td><td> 4/5 80% B- </td><td data-test="weighted-score"> 81% B- </td></tr>
	</tbody></table></div>`;
	return `<!DOCTYPE html><body>
		<div class="gradebook-grid-title-container"><select class="student-gb-grades-course"><option selected>Stress</option></select></div>
		<input id="fgs-name"><input id="fgs-earned"><input id="fgs-total">
		<select id="fgs-category-dropdown">${CATS.map((c) => `<option>${c}</option>`).join("")}</select>
		${weighted ? table : ""}
		<table class="grades-grid dataTable"><thead><tr><th>Assignment</th><th>Points</th><th>Percent</th><th>Grade</th><th>Category</th></tr></thead>
		<tbody>${rows}</tbody></table></body>`;
}

function open(weighted) {
	const w = load(page(weighted), ["js/core/content-utilities.js", "js/calculations/content-calculations.js"]);
	const timers = new Map();
	let id = 0;
	w.setTimeout = (fn, ms = 0) => { timers.set(++id, { fn, ms }); return id; };
	w.clearTimeout = (t) => timers.delete(t);
	w.requestAnimationFrame = (fn) => w.setTimeout(fn);
	const flush = () => {
		for (let guard = 0; timers.size && guard < 300; guard++) {
			const [t, { fn }] = [...timers].sort((a, b) => a[1].ms - b[1].ms)[0];
			timers.delete(t);
			fn();
		}
	};
	w.eval(`mode = ${JSON.stringify(weighted ? "weighted" : "unweighted")}; currentClassId = "s";
		buildColumnIndexMap(); saveOriginalRows(); saveOriginalCategoryData(); makeScoresEditable(); scoreEditingOn = true;`);
	flush();
	return { w, flush };
}

const tableText = (w) => [...w.document.querySelectorAll(".grades-grid tbody tr, .student-gb-grades-weighted-grades tr")]
	.map((tr) => [...tr.cells].map((td) => td.textContent.replace(/\s+/g, " ").trim()).join("|")).join("\n");

function check(w, weighted, what) {
	const errors = JSON.parse(w.eval("JSON.stringify(fgsLog)")).filter((l) => l.includes("ERROR"));
	assert.deepStrictEqual(errors, [], `logged an error after ${what}`);
	const text = tableText(w) + (w.document.getElementById("hypothetical-grade")?.textContent || "");
	assert.doesNotMatch(text, /NaN|undefined|Infinity|null|\[object/, `bad text after ${what}`);
	const shown = weighted
		? w.document.querySelector(".injected-hypo-weighted.student-gb-grades-weighted-grades-score-cell")?.textContent
		: w.document.getElementById("hypothetical-grade")?.textContent;
	if (shown) {
		const m = shown.match(/(-?\d+)% ([A-F])/);
		assert.ok(m, `grade "${shown}" unreadable after ${what}`);
		assert.ok(Number(m[1]) >= 0, `negative grade ${m[1]}% after ${what}`); // huge is fine: 999999/10 is what was typed
	}
}

// Opens the editor on a cell, types, and commits with Enter or blur. A total-points prompt is answered.
let editorsOpened = 0;
function edit(w, flush, cell, value, how) {
	if (!cell) return;
	cell.click();
	flush();
	const prompt = w.document.querySelector("#fgs-inline-prompt input");
	if (prompt) {
		prompt.value = "10";
		w.document.querySelector("#fgs-inline-prompt button").click();
		flush();
	}
	const input = cell.querySelector("input[type=text], input:not([type=hidden])");
	if (!input) return;
	editorsOpened++;
	input.value = value;
	if (how === "blur") input.dispatchEvent(new w.FocusEvent("blur"));
	else input.dispatchEvent(new w.KeyboardEvent("keydown", { key: how, bubbles: true }));
	flush();
}

for (const weighted of [true, false]) {
	const name = weighted ? "weighted" : "unweighted";

	test(`stress ${name}: every score format × every typed value × Enter/blur/Escape`, () => {
		const { w, flush } = open(weighted);
		const original = tableText(w);
		editorsOpened = 0;
		const cells = (sel) => [...w.document.querySelectorAll(`.grades-grid tbody tr:not(.hypothetical) td.${sel}`)];
		for (const how of ["Enter", "blur", "Escape"]) {
			for (const value of INPUTS) {
				cells("points-cell").forEach((cell, i) => {
					edit(w, flush, cell, value, how);
					check(w, weighted, `typing "${value}" (${how}) into "${SCORES[i]}"`);
				});
			}
			for (const value of PERCENTS) cells("student-percent").forEach((cell, i) => { edit(w, flush, cell, value, how); check(w, weighted, `percent "${value}" (${how}) on "${SCORES[i]}"`); });
			for (const value of LETTERS) cells("student-letter").forEach((cell, i) => { edit(w, flush, cell, value, how); check(w, weighted, `letter "${value}" (${how}) on "${SCORES[i]}"`); });
			// every ↺ / X button the edits created
			[...w.document.querySelectorAll(".grades-grid tbody button")].forEach((b) => { if (b.isConnected) { b.click(); flush(); } });
			check(w, weighted, "clicking every reset button");
			for (let i = 0; i < 400; i++) w.eval("undo()");
			flush();
			check(w, weighted, "undoing everything");
			for (let i = 0; i < 400; i++) w.eval("redo()");
			flush();
			check(w, weighted, "redoing everything");
			w.eval("clearAll()");
			flush();
			check(w, weighted, "Reset All");
			assert.strictEqual(tableText(w), original, `Reset All didn't restore the table (${how})`);
		}
		assert.ok(editorsOpened > 1500, `only ${editorsOpened} editors opened; the test isn't reaching the cells`);
	});

	test(`stress ${name}: odd values in the Add Assignment form, 300 assignments, then reset`, () => {
		const { w, flush } = open(weighted);
		const original = tableText(w);
		const add = (earned, total) => {
			w.document.getElementById("fgs-earned").value = earned;
			w.document.getElementById("fgs-total").value = total;
			w.eval("handleAdd()");
			flush();
		};
		for (const [e, t] of [["", ""], ["5", ""], ["abc", "10"], ["-1", "10"], ["10", "-1"], ["0", "0"], ["5", "0"], ["1e3", "10"],
			["0.1", "0.3"], ["999999999", "1"], ["10", "10"], ["3", "7"], [" 4 ", " 5 "], ["0", "100"]]) {
			add(e, t);
			check(w, weighted, `adding ${e}/${t}`);
		}
		for (let i = 0; i < 300; i++) { w.document.getElementById("fgs-category-dropdown").value = CATS[i % 4]; add(String(i % 11), "10"); }
		check(w, weighted, "adding 300 assignments");
		const rows = w.document.querySelectorAll(".grades-grid tr.hypothetical").length;
		assert.strictEqual(rows, w.eval("hypotheticals.length"), "rows and assignments out of step");
		// delete every third, undo half, redraw the table underneath, undo the rest
		[...w.document.querySelectorAll(".fgs-hover-delete-btn")].filter((_, i) => i % 3 === 0).forEach((b) => { b.click(); flush(); });
		check(w, weighted, "deleting 100 assignments");
		for (let i = 0; i < 150; i++) w.eval("undo()");
		flush();
		const body = w.document.querySelector(".grades-grid tbody");
		body.innerHTML = [...body.querySelectorAll("tr:not(.hypothetical)")].map((tr) => tr.outerHTML.replace(/ data-(fgs|original)[a-z-]*="[^"]*"/g, "")).join("");
		w.eval("syncTable()");
		flush();
		check(w, weighted, "table redraw with 150 assignments live");
		assert.strictEqual(w.document.querySelectorAll(".grades-grid tr.hypothetical").length, w.eval("hypotheticals.length"));
		for (let i = 0; i < 400; i++) w.eval("undo()");
		flush();
		check(w, weighted, "undoing everything");
		assert.strictEqual(w.eval("hypotheticals.length"), 0);
		w.eval("clearAll()");
		flush();
		assert.strictEqual(tableText(w), original, "Reset All didn't restore the table");
	});
}
