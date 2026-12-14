// Real Chromium with the unpacked extension loaded, serving a saved Focus page for every request.
// Shared by browser.test.js and monkey.test.js. Nothing reaches Focus or Web3Forms.
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { savedPage } = require("./load");

const ROOT = path.join(__dirname, "..");
// Regular Chrome no longer accepts --load-extension, so use whichever Playwright build is cached
const cache = path.join(os.homedir(), "Library/Caches/ms-playwright");
const browserPath = fs.existsSync(cache) && fs.readdirSync(cache).filter((d) => d.startsWith("chromium-"))
	.flatMap((d) => ["chrome-mac-arm64", "chrome-mac-x64"].map((a) => path.join(cache, d, a, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")))
	.find((p) => fs.existsSync(p));

const MARKERS = / data-(fgs|original)[a-z-]*="[^"]*"/g; // left by the extension when the page was saved
const CELLS = ".grades-grid tbody td.points-cell";

async function open(file, modname = "StudentGBGrades") {
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fgs-"));
	const ctx = await chromium.launchPersistentContext(profile, {
		headless: false, executablePath: browserPath, viewport: { width: 1300, height: 800 },
		args: ["--headless=new", `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`],
	});
	const html = "<!doctype html><meta charset=utf-8><style>.hidden,.printVisible{display:none!important}</style>"
		+ savedPage(file).replace(/<script[\s\S]*?<\/script>/g, "").replace(MARKERS, "");
	const sent = [];
	await ctx.route(/^https?:/, (route) => {
		const url = route.request().url();
		if (url.includes("/focus/Modules.php")) return route.fulfill({ contentType: "text/html", body: html });
		if (url.includes("web3forms")) { sent.push(route.request().postData()); return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "{}" }); }
		return route.abort();
	});
	const page = await ctx.newPage();
	await page.goto(`https://example.focusschoolsoftware.com/focus/Modules.php?modname=Grades/${modname}.php`);
	const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
	await page.waitForTimeout(500);
	// Same message the toolbar icon sends
	const icon = () => worker.evaluate(async () => {
		const tab = (await chrome.tabs.query({})).find((t) => t.url?.includes("Modules.php"));
		return chrome.tabs.sendMessage(tab.id, { type: "openFloatingCalculator" });
	});
	await icon();
	await page.locator("#fgs-mode-grade").waitFor();
	await page.waitForTimeout(300);
	const original = modname === "StudentGBGrades" && await page.locator(".grades-grid tbody").innerHTML();
	return {
		page, sent, icon,
		close: async () => { await ctx.close(); fs.rmSync(profile, { recursive: true, force: true }); },
		// Focus throwing the rows away and drawing new ones; `keep` = how many survive a filter
		redraw: (keep = Infinity) => page.evaluate(([h, n]) => {
			const body = document.querySelector(".grades-grid tbody");
			body.innerHTML = h;
			[...body.rows].slice(n).forEach((r) => r.remove());
		}, [original, keep === Infinity ? 1e9 : keep]),
		async type(i, value) {
			const cell = page.locator(CELLS).nth(i);
			await cell.click({ force: true });
			await cell.locator("input[type=text]").waitFor({ timeout: 1500 });
			await page.waitForTimeout(50);
			await page.keyboard.type(value);
			await page.keyboard.press("Enter");
			await page.waitForTimeout(300);
		},
		// The hypothetical grade shown on the Focus page, or null
		async grade() {
			return (await page.evaluate(() => (document.getElementById("hypothetical-grade")
				|| [...document.querySelectorAll(".injected-hypo-weighted")].pop())?.innerText || "")).match(/\d+% [A-F]/)?.[0] ?? null;
		},
		toasts: async () => (await page.locator(".fgs-toast-item").allInnerTexts()).join("\n"),
	};
}


module.exports = { open, browserPath, CELLS };
