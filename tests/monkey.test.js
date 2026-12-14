// Monkey test: hundreds of random clicks, key presses and typed values on everything the
// extension puts on the page, in real Chromium, on all three saved Focus pages.
// Passes when the extension logs no error, throws nothing, and still works afterwards.
// MONKEY_STEPS=2000 MONKEY_SEED=5 node --test monkey.test.js for a longer or different run.
const { test } = require("node:test");
const assert = require("node:assert");
const { savedPage } = require("./load");
const { open, browserPath, CELLS } = require("./chrome");

const STEPS = Number(process.env.MONKEY_STEPS) || 250;
const SEED = Number(process.env.MONKEY_SEED) || 1;
const TARGETS = "#focus-grade-simulator-popup :is(button, select, input, summary, a), [class*='fgs-']:not(#focus-grade-simulator-popup *) :is(button, summary), "
	+ ".grades-grid tbody :is(td.points-cell, td.student-percent, td.student-letter, button, input), #fgs-inline-prompt :is(button, input), #fgs-help-overlay, .fgs-new-features-backdrop";
const TYPED = ["0", "7", "10", "100", "x", "", "abc", "-3", "9.5", "B+", "A", "55"];
const KEYS = ["Enter", "Escape", "Tab", "Control+z", "Control+y", "Meta+z"];

for (const [file, modname] of [["newPage.html", "StudentGBGrades"], ["newPageUnweighted.html", "StudentGBGrades"], ["newPageGPA.html", "StudentRCGrades"]]) {
	const skip = !browserPath ? "no Playwright Chromium" : !savedPage(file) && "page not saved locally";
	test(`monkey on ${file}: ${STEPS} random actions (seed ${SEED})`, { skip, timeout: 600000 }, async () => {
		const f = await open(file, modname);
		const { page } = f;
		let seed = SEED;
		const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
		const pick = (a) => a[Math.floor(rand() * a.length)];
		const crashes = [];
		const trace = [];
		page.on("pageerror", (e) => crashes.push(String(e)));
		page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) crashes.push(m.text()); });
		try {
			for (let step = 0; step < STEPS; step++) {
				if (!(await page.locator("#focus-grade-simulator-popup").isVisible())) { await f.icon(); await page.waitForTimeout(250); trace.push("icon"); }
				if (rand() < 0.12) { const key = pick(KEYS); trace.push(key); await page.keyboard.press(key); continue; }
				// one visible target, chosen in the page so it is a single round trip
				const target = await page.evaluateHandle(([sel, r]) => {
					const all = [...document.querySelectorAll(sel)].filter((el) => el.getClientRects().length && !el.disabled
						&& !["fgs-send-feedback", "fgs-gpa-help-video", "fgs-tutorial"].includes(el.id) && !el.closest("a[target=_blank]"));
					return all[Math.floor(r * all.length)] || null;
				}, [TARGETS, rand()]);
				const el = target.asElement();
				if (!el) continue;
				const info = await el.evaluate((e) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : "." + String(e.className).split(" ")[0]}`);
				trace.push(info);
				const tag = info.split(/[#.]/)[0];
				try {
					if (tag === "select") {
						const values = await el.evaluate((e) => [...e.options].map((o) => o.value));
						await el.selectOption(pick(values), { timeout: 800 });
					} else if (tag === "input" && !(await el.evaluate((e) => ["checkbox", "file", "radio"].includes(e.type)))) {
						await el.fill(pick(TYPED), { timeout: 800 }).catch(() => {});
						if (rand() < 0.6) await page.keyboard.press(pick(["Enter", "Tab"]));
					} else {
						await el.click({ timeout: 800, force: true });
					}
				} catch (_) { /* covered or gone by the time we clicked: a real user misses too */ }
				if (step % 10 === 0) await page.waitForTimeout(350); // let debounces and animations land
				// Focus redraws its table now and then
				if (modname === "StudentGBGrades" && rand() < 0.03) { trace.push("redraw"); await f.redraw(); }
			}
			await page.waitForTimeout(1800);
			const tail = `last actions: ${trace.slice(-25).join(" > ")}`;
			assert.deepStrictEqual(crashes, [], tail);
			assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /\bNaN\b|undefined|\[object /, tail);

			// Still alive: get back to a clean calculator and use it
			await page.keyboard.press("Escape");
			await page.evaluate(() => document.querySelectorAll(".fgs-new-features-backdrop, #fgs-inline-prompt, #fgs-help-overlay, [id$='tutorial-backdrop']").forEach((e) => e.click?.()));
			if (!(await page.locator("#focus-grade-simulator-popup").isVisible())) await f.icon();
			if (!(await page.locator("#fgs-content").isVisible())) await page.locator("#fgs-minimize").click();
			for (let i = 0; i < 8 && !(await page.locator("#fgs-mode-grade").isVisible()); i++) {
				const back = page.locator("#fgs-settings-back, #fgs-back, #fgs-gpa-manual-back, #fgs-manual-cancel-btn, #fgs-forgiveness-back, #fgs-gpa-back-to-classes, #fgs-gpa-back, #fgs-gpa-mode-back").locator("visible=true").first();
				await back.click({ timeout: 1500 });
				await page.waitForTimeout(150);
			}
			assert.ok(await page.locator("#fgs-mode-grade").isVisible(), `can't get back to the main menu; ${tail}`);
			if (modname === "StudentGBGrades") {
				await page.locator("#fgs-mode-grade").click();
				await page.waitForTimeout(700);
				await page.locator("#fgs-reset").click();
				await page.waitForTimeout(500);
				assert.strictEqual(await f.grade(), null, `grade still shown after Reset All; ${tail}`);
				await f.type(1, "0");
				assert.ok(await f.grade(), `calculator dead after the run; ${tail}`);
			}
			// The extension's own error log, read the way a bug report carries it
			await page.evaluate(() => { document.getElementById("fgs-feedback-content")?.classList.remove("collapsed"); });
			await page.locator("#fgs-feedback-text").fill("monkey");
			await page.locator("#fgs-send-feedback").click({ force: true });
			await page.waitForTimeout(600);
			assert.ok(f.sent.length >= 1, "bug report did not send");
			const errors = (f.sent[f.sent.length - 1].match(/ERROR[^"\\]*/g) || []);
			assert.deepStrictEqual([...new Set(errors)], [], tail);
		} finally {
			await f.close();
		}
	});
}
