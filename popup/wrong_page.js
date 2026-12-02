// Safari grants site access per click, so background.js can't read the tab URL
// and shows this popup even on a Focus grades page. Opening the popup grants
// activeTab, so re-check here and launch the calculator instead.
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
	const tab = tabs && tabs[0];
	if (!tab || !tab.url || !tab.url.includes('focusschoolsoftware.com')) return;
	let tries = 0;
	(function open() {
		chrome.tabs.sendMessage(tab.id, { type: "openFloatingCalculator" }, (response) => {
			// Safari reports no lastError when nothing is listening, just an undefined response
			if (!chrome.runtime.lastError && response) window.close();
			// Safari injects the content script only after access is granted — give it a moment
			else if (++tries < 5) setTimeout(open, 300);
		});
	})();
});

if (location.protocol === 'safari-web-extension:') {
	document.getElementById('safari-note').hidden = false;
}
