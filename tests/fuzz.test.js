// Random sequences of real user actions (add, edit, exclude, delete, undo, redo, reset,
// Focus sorting/filtering the table), checked after every step against a simple model of what the grade should be.
// Run: cd tests && npm test. Longer soak: FUZZ_RUNS=250 FUZZ_FROM=1000 node --test fuzz.test.js
// (keep FUZZ_RUNS ≤ ~250 per process; jsdom windows aren't fully freed)
const { test } = require("node:test");
const assert = require("node:assert");
const { load } = require("./load");

const WEIGHTS = { tests: 40, "quizzes/projects": 30, homework: 20, participation: 10 };
const CATS = ["Tests", "Quizzes/Projects", "Homework", "Participation"];
// [name, earned ("NG" = ungraded), total, category]
const ROWS = [
	["Quiz 1", 8, 10, "Quizzes/Projects"],
	["Project", 18, 20, "Quizzes/Projects"],
	["HW 1", 7, 10, "Homework"],
	["Missing", "NG", 10, "Participation"],
	["Exit ticket", 4, 5, "Participation"],
];

function rowHtml([name, earned, total, category]) {
	const points = earned === "NG" ? `NG / ${total}` : `<span data-field="points_earned">${earned}</span> / <span data-field="points_possible">${total}</span>`;
	return `<tr class="dataTable-row"><td class="dataTable-viewRecordColumn"></td>
		<td><div class="assignment-name-link"><span data-field="assignment_title">${name}</span><span class="grade-excluded-message hidden">Excluded</span><input type="hidden" class="assignment-id-holder" value="${1000 + ROWS.findIndex((r) => r[0] === name)}"></div></td>
		<td class="points-cell">${points}</td><td class="student-percent">-</td><td class="student-letter">-</td>
		<td class="category-cell"><span data-field="category_title">${category}</span></td></tr>`;
}

function pageHtml(weighted) {
	const table = `<div class="student-gb-grades-weighted-grades-container"><table class="student-gb-grades-weighted-grades"><tbody>
		<tr class="student-gb-grades-weighted-grades-header"><td></td>${CATS.map((c, i) => `<td data-assignment-type-id="${i}"> ${c} </td>`).join("")}<td> Weighted Grade </td></tr>
		<tr><td> Percent of Grade </td><td> 40% </td><td> 30% </td><td> 20% </td><td> 10% </td><td></td></tr>
		<tr><td> Score </td><td class="student-gb-grades-weighted-grades-score-cell"> </td><td> 26/30 87% B+ </td><td> 7/10 70% C- </td><td> 4/5 80% B- </td><td> 81% B- </td></tr>
	</tbody></table></div>`;
	return `<!DOCTYPE html><body>
		<div class="gradebook-grid-title-container"><select class="student-gb-grades-course"><option selected>Fuzz</option></select></div>
		<input id="fgs-name"><input id="fgs-earned"><input id="fgs-total">
		<select id="fgs-category-dropdown">${CATS.map((c) => `<option>${c}</option>`).join("")}</select>
		${weighted ? table : ""}
		<table class="grades-grid dataTable"><thead><tr><th>Assignment</th><th>Points</th><th>Percent</th><th>Grade</th><th>Category</th></tr></thead>
		<tbody>${ROWS.map(rowHtml).join("")}</tbody></table></body>`;
}

// Deterministic RNG so a failing seed can be replayed
function rng(seed) {
	return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

// Exact-decimal rounding: 23/40 is 57.5 on paper, 57.4999… in floats
const round = (fraction) => Math.round(Number((fraction * 100).toFixed(6)));

// What the hypothetical grade should be for a model state, or null when nothing is shown
function expected(state, weighted) {
	const items = [];
	ROWS.forEach(([, earned, total, cat], i) => {
		const e = state.edits[i];
		if (e === "x") return;
		if (e !== undefined) items.push([e, total, cat]);
		else if (earned !== "NG") items.push([earned, total, cat]);
	});
	state.hypos.forEach((h) => { if (h.cur !== "x") items.push([h.cur, h.total, h.cat]); });
	if (!state.hypos.length && !Object.keys(state.edits).length) return null;
	if (!weighted) {
		const [e, t] = items.reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0]);
		return t > 0 ? round(e / t) : 0;
	}
	const sums = {};
	items.forEach(([e, t, c]) => { const k = c.toLowerCase(); sums[k] = sums[k] || [0, 0]; sums[k][0] += e; sums[k][1] += t; });
	let final = 0, used = 0;
	for (const k in sums) if (sums[k][1] > 0) { final += (sums[k][0] / sums[k][1]) * WEIGHTS[k]; used += WEIGHTS[k]; }
	return used ? round(final / used) : 0;
}

function shown(w, weighted) {
	const el = weighted
		? w.document.querySelector(".injected-hypo-weighted.student-gb-grades-weighted-grades-score-cell")
		: w.document.getElementById("hypothetical-grade");
	const m = el?.textContent.match(/(\d+)%/);
	return m ? Number(m[1]) : null;
}

const clone = (s) => JSON.parse(JSON.stringify(s));

function run(seed, weighted, steps) {
	const w = load(pageHtml(weighted), ["js/core/content-utilities.js", "js/calculations/content-calculations.js"]);
	w.eval(`mode = ${JSON.stringify(weighted ? "weighted" : "unweighted")}; currentClassId = "fuzz";
		buildColumnIndexMap(); saveOriginalRows(); saveOriginalCategoryData(); makeScoresEditable(); scoreEditingOn = true;`);
	// Timers run when flush() is called: the user waits a moment between actions,
	// so every animation, debounce and re-bind the extension schedules has finished.
	const timers = new Map();
	let timerId = 0;
	w.setTimeout = (fn, ms = 0) => { timers.set(++timerId, { fn, at: ms }); return timerId; };
	w.clearTimeout = (id) => timers.delete(id);
	const flush = () => {
		for (let guard = 0; timers.size && guard < 100; guard++) {
			const [id, { fn }] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
			timers.delete(id);
			fn();
		}
	};
	const rand = rng(seed);
	const pick = (arr) => arr[Math.floor(rand() * arr.length)];
	let state = { edits: {}, hypos: [] };
	let undos = [], redos = [], n = 0;
	const trace = [];
	const commit = (next) => { undos.push(state); redos = []; state = next; };

	const scoreCell = (name) => [...w.document.querySelectorAll(".grades-grid tbody tr")]
		.find((tr) => tr.querySelector(".fgs-assignment-link, [data-field=assignment_title]")?.textContent.trim() === name)
		?.querySelector("td.points-cell");
	const typeInto = (cell, value) => {
		cell.click();
		const input = cell.querySelector("input[type=text]");
		assert.ok(input, "editor did not open");
		input.value = String(value);
		input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	};

	for (let step = 0; step < steps; step++) {
		const ops = ["add", "edit", "edit", "exclude", "undo", "redo", "redraw"];
		if (state.hypos.length) ops.push("editHypo", "delete");
		if (rand() < 0.05) ops.push("reset");
		const op = pick(ops);
		const next = clone(state);

		if (op === "add") {
			const total = pick([5, 10, 20, 100]);
			const h = { name: `H${++n}`, cat: pick(CATS), total, orig: Math.floor(rand() * (total + 1)) };
			h.cur = h.orig;
			trace.push(`add ${h.name} ${h.orig}/${total} ${h.cat}`);
			w.document.getElementById("fgs-name").value = h.name;
			w.document.getElementById("fgs-earned").value = h.orig;
			w.document.getElementById("fgs-total").value = total;
			w.document.getElementById("fgs-category-dropdown").value = h.cat;
			w.eval("handleAdd()");
			next.hypos.push(h);
			commit(next);
		} else if (op === "edit" || op === "exclude") {
			const i = Math.floor(rand() * ROWS.length);
			const [name, earned, total] = ROWS[i];
			const value = op === "exclude" ? "x" : Math.floor(rand() * (total + 1));
			const current = state.edits[i] ?? earned;
			if (value === current) continue; // no-op edits aren't recorded
			trace.push(`edit ${name} → ${value}`);
			typeInto(scoreCell(name), value);
			if (value === earned) delete next.edits[i]; else next.edits[i] = value;
			commit(next);
		} else if (op === "editHypo") {
			const h = pick(next.hypos);
			const value = Math.floor(rand() * (h.total + 1));
			if (value === h.cur || value === h.orig) continue;
			trace.push(`edit ${h.name} → ${value}`);
			typeInto(scoreCell(h.name), value);
			h.cur = value;
			commit(next);
		} else if (op === "delete") {
			const h = pick(next.hypos);
			trace.push(`delete ${h.name}`);
			const tr = scoreCell(h.name).closest("tr");
			tr.querySelector(".fgs-hover-delete-btn").click();
			next.hypos = next.hypos.filter((x) => x !== h);
			commit(next);
		} else if (op === "undo") {
			if (!undos.length) continue;
			trace.push("undo");
			w.eval("undo()");
			redos.push(state);
			state = undos.pop();
		} else if (op === "redo") {
			if (!redos.length) continue;
			trace.push("redo");
			w.eval("redo()");
			undos.push(state);
			state = redos.pop();
		} else if (op === "redraw") {
			// Focus throws every row away and draws fresh ones: first filtered, then all, re-sorted
			trace.push("redraw");
			const body = w.document.querySelector(".grades-grid tbody");
			body.innerHTML = ROWS.filter(() => rand() < 0.4).map(rowHtml).join("");
			w.eval("syncTable()");
			flush();
			assert.strictEqual(shown(w, weighted), expected(state, weighted), `grade changed while filtered, seed ${seed}:\n  ${trace.join("\n  ")}`);
			body.innerHTML = [...ROWS].sort(() => rand() - 0.5).map(rowHtml).join("");
			w.eval("syncTable()");
		} else if (op === "reset") {
			trace.push("reset");
			w.eval("clearAll()");
			state = { edits: {}, hypos: [] };
			undos = []; redos = [];
		}
		flush();

		const want = expected(state, weighted);
		const got = shown(w, weighted);
		const errors = JSON.parse(w.eval("JSON.stringify(fgsLog)")).filter((l) => l.includes("ERROR"));
		const ctx = `seed ${seed} ${weighted ? "weighted" : "unweighted"}, step ${step}:\n  ${trace.join("\n  ")}`;
		assert.deepStrictEqual(errors, [], `extension logged errors — ${ctx}`);
		const table = weighted ? w.document.querySelectorAll(".student-gb-grades-weighted-grades tr")[2].textContent.replace(/\s+/g, " ") : "";
		assert.strictEqual(got, want, `grade shown ${got}, expected ${want} [${table}] — ${ctx}`);
		const hypoRows = w.document.querySelectorAll(".grades-grid tbody tr.hypothetical").length;
		assert.strictEqual(hypoRows, state.hypos.length, `hypothetical rows ${hypoRows}, expected ${state.hypos.length} — ${ctx}`);
	}
	w.close();
}

const RUNS = Number(process.env.FUZZ_RUNS) || 40;
const FROM = Number(process.env.FUZZ_FROM) || 1;
for (const weighted of [true, false]) {
	test(`fuzz ${weighted ? "weighted" : "unweighted"}: ${RUNS} random sessions of 40 actions`, () => {
		for (let seed = FROM; seed < FROM + RUNS; seed++) run(seed, weighted, 40);
	});
}
