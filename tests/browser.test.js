// Loads the real, unpacked extension in real Chromium on saved Focus pages and does what
// students do. Catches what jsdom can't: dead clicks, missing messages, hidden results.
// Every network request is answered here; nothing reaches Focus or Web3Forms.
// Needs ../newPage.html + ../newPageUnweighted.html and a Playwright Chromium
// (npx playwright-core install chromium); skipped otherwise.
const { test } = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { savedPage } = require("./load");
const { open, browserPath, CELLS } = require("./chrome");

for (const [file, weighted] of [["newPage.html", true], ["newPageUnweighted.html", false]]) {
	const skip = !browserPath ? "no Playwright Chromium" : !savedPage(file) && "page not saved locally";
	test(`real browser, ${weighted ? "weighted" : "unweighted"}: every way a grade used to go missing`, { skip, timeout: 90000 }, async () => {
		const f = await open(file);
		const { page } = f;
		try {
			const weightedTable = await page.evaluate(() => document.querySelector(".student-gb-grades-weighted-grades")?.innerHTML);

			// 1. Clicking a score too early says what to do
			await page.locator(CELLS).nth(1).click({ force: true });
			assert.match(await f.toasts(), /Calculate grades/);

			// The new-feature note shows on the first open only
			assert.ok(await page.locator("#fgs-update-note strong").isVisible());
			assert.strictEqual(await page.evaluate(() => localStorage.getItem("fgs-seen-note")), "semester-lookup");

			await page.locator("#fgs-mode-grade").click();
			await page.waitForTimeout(700);
			assert.strictEqual(await f.grade(), null);

			// 2. Change a score, exclude another
			await f.type(1, "3");
			const edited = await f.grade();
			assert.ok(edited, "no grade after editing a score");
			await f.type(2, "x");
			const excluded = await f.grade();
			assert.ok(excluded);

			// 3. Filter box says it is a filter; hiding rows doesn't change the grade
			await page.locator(".grades-grid thead td.points-cell input").first().click({ force: true });
			assert.match(await f.toasts(), /only filters/);
			await f.redraw(1);
			await page.waitForTimeout(1800);
			assert.strictEqual(await f.grade(), excluded, "grade changed when the table was filtered");

			// 4. Table redrawn: edits return, and an immediate click works
			await f.redraw();
			await f.type(3, "2");
			assert.match(await page.locator(CELLS).nth(1).innerText(), /^3\s/);
			assert.match(await page.locator(CELLS).nth(2).innerText(), /^X\s/i);

			// 5. Add an assignment; it survives a redraw; undo removes it
			const before = await f.grade();
			await page.locator("#fgs-earned").fill("0");
			await page.locator("#fgs-total").fill("50");
			if (weighted) await page.locator("#fgs-category-dropdown").selectOption({ label: "Tests" });
			await page.locator("#fgs-add").click();
			await page.waitForTimeout(400);
			const added = await f.grade();
			assert.notStrictEqual(added, before, "added assignment didn't change the grade");
			await f.redraw();
			await page.waitForTimeout(1800);
			assert.strictEqual(await page.locator(".grades-grid tr.hypothetical").count(), 1);
			assert.strictEqual(await f.grade(), added);
			await page.locator("#fgs-undo").click();
			assert.strictEqual(await f.grade(), before);

			// 6. "What can I do?" and "New" open over the page; Escape closes only them
			for (const [button, text] of [["#fgs-actions-btn", /type x/], ["#fgs-new-features-btn", /What's New/]]) {
				await page.locator(button).click();
				const modal = page.locator(".fgs-new-features-modal");
				assert.match(await modal.innerText(), text);
				const rows = modal.locator("details summary");
				for (let i = 0; i < await rows.count(); i++) {
					if (i > 0) await rows.nth(i).click(); // the first row starts open
					assert.strictEqual(await modal.locator("details[open]").count(), 1, "one row open at a time");
					assert.ok(await modal.locator("details").nth(i).locator(".fgs-demo").isVisible());
					if (process.env.SHOTS) await modal.screenshot({ path: path.join(process.env.SHOTS, `row${i}.png`) });
				}
				if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${file}${button}.png`) });
				await page.keyboard.press("Escape");
				assert.strictEqual(await modal.count(), 0);
				assert.ok(await page.locator("#fgs-edit-tip").isVisible());
			}

			// 7. Reset, then keep working
			await page.locator("#fgs-reset").click();
			await page.waitForTimeout(400);
			assert.strictEqual(await f.grade(), null);
			await f.type(1, "3");
			assert.strictEqual(await f.grade(), edited);

			// 8. Switching class clears everything, and the FIRST edit in the new class counts (ISSUES_LOG #026)
			await page.evaluate((weightedTable) => {
				const table = document.querySelector(".student-gb-grades-weighted-grades");
				if (table) table.innerHTML = weightedTable; // Focus redraws this for the new class
				const select = document.querySelector("select.student-gb-grades-course");
				select.value = [...select.options].find((o) => !o.selected).value;
				document.querySelector(".grades-grid").setAttribute("data-course-period-id", select.value);
				select.dispatchEvent(new Event("change", { bubbles: true }));
			}, weightedTable);
			await f.redraw();
			await page.waitForTimeout(1400);
			assert.strictEqual(await f.grade(), null);
			await page.locator("#fgs-mode-grade").click();
			await page.waitForTimeout(700);
			await f.type(1, "3");
			assert.strictEqual(await f.grade(), edited);

			// 9. The bug report carries a clean log and nothing personal
			await page.locator("#fgs-feedback-toggle").click();
			await page.locator("#fgs-feedback-text").fill("test");
			await page.locator("#fgs-send-feedback").click();
			await page.waitForTimeout(500);
			assert.strictEqual(f.sent.length, 1);
			assert.ok(f.sent[0].includes("diagnostics"));
			assert.doesNotMatch(f.sent[0], /ERROR/, "extension hit an error during the run");
			const personal = await page.evaluate(() => [
				...[...document.querySelectorAll("select.student-gb-grades-course option")].map((o) => o.textContent.trim()),
				...[...document.querySelectorAll("[data-field='assignment_title']")].map((e) => e.textContent.trim()),
			].filter((t) => t.length > 5));
			assert.ok(personal.length > 10);
			for (const text of personal) assert.ok(!f.sent[0].includes(text), "bug report leaked a class or assignment name");
		} finally {
			await f.close();
		}
	});
}

const gpaSkip = !browserPath ? "no Playwright Chromium" : !savedPage("newPageGPA.html") && "page not saved locally";
test("real browser, GPA calculator: starts on the semester that has grades and projects both GPAs", { skip: gpaSkip, timeout: 60000 }, async () => {
	const f = await open("newPageGPA.html", "StudentRCGrades");
	const { page } = f;
	try {
		await page.locator("#fgs-mode-gpa").click();
		await page.locator("#fgs-gpa-go-calc").click();
		await page.waitForTimeout(600);
		// The saved page has Q1/Q2 grades only
		assert.strictEqual(await page.locator("#fgs-gpa-semester-select").inputValue(), "semester1");
		const exams = page.locator("select.fgs-gpa-grade-select[data-field=s1Exam]");
		assert.ok(await exams.count() >= 5);
		assert.ok(await page.locator("select.fgs-gpa-grade-select[data-field=q1]").first().inputValue(), "Q1 not auto-filled");

		// Missing exams: says which grades to enter, stays on step 1
		await page.locator("#fgs-gpa-calculate").click();
		assert.match(await f.toasts(), /Q1, Q2, and Exam/);
		assert.ok(!(await page.locator("#fgs-gpa-step-2").isVisible()));

		for (let i = 0; i < await exams.count(); i++) await exams.nth(i).selectOption("B");
		await page.locator("#fgs-gpa-calculate").click();
		await page.waitForTimeout(500);
		const result = await page.locator("#fgs-gpa-step-2").innerText();
		assert.match(result, /Cumulative GPA\s+\d\.\d{3}\s*→\s*\d\.\d{3}/);
		assert.match(result, /Weighted GPA\s+\d\.\d{3}\s*→\s*\d\.\d{3}/);
		assert.doesNotMatch(result, /NaN|undefined|null/);

		// Forgiveness simulator opens without errors
		await page.locator("#fgs-gpa-back-to-classes").click();
		await page.locator("#fgs-gpa-back").click();
		await page.locator("#fgs-gpa-go-forgiveness").click();
		assert.ok(await page.locator("#fgs-forgiveness-panel").isVisible());
		assert.deepStrictEqual(await page.evaluate(() => [...document.querySelectorAll(".fgs-toast-item")].map((t) => t.textContent).filter((t) => /error/i.test(t))), []);
	} finally {
		await f.close();
	}
});

// Early in the quarter a class has no assignments at all (ISSUES_LOG #029)
for (const [file, weighted] of [["newPage.html", true], ["newPageUnweighted.html", false]]) {
	const skip = !browserPath ? "no Playwright Chromium" : !savedPage(file) && "page not saved locally";
	test(`real browser, ${weighted ? "weighted" : "unweighted"}: adding assignments to a class that has none`, { skip, timeout: 60000 }, async () => {
		const f = await open(file);
		const { page } = f;
		try {
			// What Focus shows for an empty class: no rows, its "No Assignments Found" message, the table hidden
			await page.evaluate(() => {
				document.querySelector(".grades-grid tbody").innerHTML = "";
				document.querySelector(".dataTable-noRecords").style.cssText = "";
				document.querySelector(".dataTable-noRecords").id = "none-yet";
				document.querySelector(".dataTable-scroll").style.display = "none";
				// ...and the whole assignments area hidden by a class, above the table's container (as on the live site)
				document.head.insertAdjacentHTML("beforeend", "<style>.fgs-test-empty{display:none}</style>");
				document.querySelector(".grades-grid-container").classList.add("fgs-test-empty");
				document.querySelectorAll(".student-gb-grades-weighted-grades tr:nth-child(3) td:not(:first-child):not(:last-child)").forEach((td) => { td.textContent = ""; });
			});
			await page.locator("#fgs-mode-grade").click();
			await page.waitForTimeout(700);
			assert.match(await f.toasts(), /No assignments here yet/);
			assert.doesNotMatch(await f.toasts(), /No Points column/);

			const add = async (earned, total) => {
				await page.locator("#fgs-earned").fill(earned);
				await page.locator("#fgs-total").fill(total);
				if (weighted) await page.locator("#fgs-category-dropdown").selectOption({ label: "Tests" });
				await page.locator("#fgs-add").click();
				await page.waitForTimeout(400);
			};
			await add("18", "20");
			const row = page.locator(".grades-grid tr.hypothetical");
			assert.ok(await row.first().isVisible(), "added assignment isn't visible");
			assert.match(await row.first().locator("td.points-cell").innerText(), /18 \/ 20/);
			assert.strictEqual(await f.grade(), "90% A");
			assert.ok(!(await page.locator("#none-yet").isVisible()), '"No Assignments Found" still showing');

			await add("10", "20");
			assert.strictEqual(await f.grade(), "70% C");
			await f.type(0, "20"); // the newest row is on top
			assert.strictEqual(await f.grade(), "95% A");
			if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `empty-${file}.png`) });

			await page.locator("#fgs-reset").click();
			await page.waitForTimeout(500);
			assert.strictEqual(await row.count(), 0);
			assert.strictEqual(await f.grade(), null);
			// everything is back the way Focus had it: its message un-hidden by us, its area hidden by it
			await page.waitForFunction(() => document.getElementById("none-yet").style.display === "", null, { timeout: 4000 });
			assert.strictEqual(await page.locator(".grades-grid tbody tr").count(), 0, "Reset All put back rows this class never had");
			assert.ok(!(await page.locator(".dataTable-scroll").isVisible()), "table wasn't put back the way Focus had it");
			assert.ok(!(await page.locator(".grades-grid-container").isVisible()), "assignments area wasn't hidden again");
		} finally {
			await f.close();
		}
	});
}
