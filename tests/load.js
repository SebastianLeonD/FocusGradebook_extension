// Loads extension content scripts into a jsdom window, the way Chrome injects them.
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

function load(html, files, url = "https://example.focusschoolsoftware.com/focus/Modules.php?modname=Grades/StudentGBGrades.php") {
	const w = new JSDOM(html, { runScripts: "outside-only", url }).window;
	// jsdom has no innerText; the extension relies on it
	Object.defineProperty(w.HTMLElement.prototype, "innerText", {
		get() { return this.textContent; },
		set(v) { this.textContent = v; },
	});
	// Saved live pages already carry the extension's markers; start clean
	w.document.querySelectorAll("[data-fgs-edit-bound]").forEach((el) => el.removeAttribute("data-fgs-edit-bound"));
	// Chrome shares top-level `let`s across content scripts; separate indirect evals would
	// hide them from each other, so they become globals here.
	w.eval(files.map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n").replace(/^let /gm, "var "));
	return w;
}

// A saved live page (git-ignored: real grades), or null when it isn't on this machine
function savedPage(file) {
	const p = path.join(ROOT, file);
	return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
}

module.exports = { load, savedPage };
