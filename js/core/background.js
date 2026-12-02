// Background script - handles extension icon clicks and dynamic popup switching

// Only a class grades page (StudentGBGrades) or the Grades tab (StudentRCGrades) is valid.
// Other Focus pages (e.g. the Portal home, misc/Portal.php) get the wrong-page popup.
function isFocusUrl(url) {
    return !!url && /focusschoolsoftware\.com\/focus\/Modules\.php\?.*modname=Grades\/Student(GB|RC)Grades\.php/.test(url);
}

// Function to update the extension icon behavior based on the current URL
function updateIconBehavior(tabId, url) {
    if (isFocusUrl(url)) {
        // Valid Focus URL: Remove popup so the onClicked event fires (launching the floating UI)
        chrome.action.setPopup({ tabId: tabId, popup: '' });
        // Optional: Update icon to show active state if you have different icons
    } else {
        // Invalid URL: Set the popup to the help page
        chrome.action.setPopup({ tabId: tabId, popup: 'popup/wrong_page.html' });
    }
}

// Listen for tab updates (navigation)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    // We only need to check if the URL changed or the status is complete
    if (changeInfo.url || changeInfo.status === 'complete') {
        updateIconBehavior(tabId, tab.url);
    }
});

// Listen for tab activation (switching tabs)
chrome.tabs.onActivated.addListener((activeInfo) => {
    chrome.tabs.get(activeInfo.tabId, (tab) => {
        if (!chrome.runtime.lastError) {
            updateIconBehavior(activeInfo.tabId, tab.url);
        }
    });
});

// Handle the click event (ONLY fires when popup is set to '')
chrome.action.onClicked.addListener((tab) => {
    if (isFocusUrl(tab.url)) {
        chrome.tabs.sendMessage(tab.id, { type: "openFloatingCalculator" }, (response) => {
            // No content script answered: a Focus page that isn't a grades page (e.g. Portal),
            // or Safari hasn't been allowed on this site. Show the help popup instead of nothing.
            // Safari reports no lastError here, just an undefined response — check both.
            if ((chrome.runtime.lastError || !response) && chrome.action.openPopup) {
                chrome.action.setPopup({ tabId: tab.id, popup: 'popup/wrong_page.html' });
                // openPopup rejects if the window lost focus — nothing useful to do then
                chrome.action.openPopup().catch(() => {});
            }
        });
    }
});