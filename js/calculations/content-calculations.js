/**
 * CONTENT-CALCULATIONS.JS  
 * Grade calculation engine and data management for Focus Grade Calculator
 * 
 * RESPONSIBILITIES:
 * - Weighted and unweighted grade calculations
 * - Grade display and UI updates 
 * - Hypothetical assignment management (add, undo, redo)
 * - Original data preservation and restoration
 * - Table row manipulation and visual updates
 * - Category data management for weighted mode
 * - Individual assignment deletion with hover effects
 */

/**
 * Handles adding a new hypothetical assignment
 * Validates input, creates assignment data, updates display, and recalculates grades
 */
let editedScores = {};
let originalScoreSnapshots = {};
let lastClassKey = null;  // Track the last class to detect switches
let scoreEditHistory = [];  // Track score edit history for undo
let scoreRedoHistory = [];  // Track undone score edits for redo
let calculateDebounceTimer = null;  // Debounce timer for calculate()
let fgsRowIdCounter = 0;  // Monotonic counter for position-independent row IDs

function getRowId(el) {
	return el.getAttribute("data-original-row-id") || el.getAttribute("data-fgs-row-id");
}

const EXCLUDED_SCORE_PATTERNS = [
    /^NG/i,           // NG or NG / 100
    /^Z/i,            // Z or Z / 100
    /^X/i,            // X or X / 100
    /\*/,             // * or * / 10
    /EXC/i,           // Exclude / EXC
    /EXCLUDE/i,       // Excluded
    /^✓/,             // Check mark
    /^[\u2713\u2714]/ // Unicode check marks
];

/**
 * Classifies a score text string to determine if it's a Z-zero, excluded, or normal score.
 * Single source of truth for Z/excluded detection — used by parseScoreCell and openScoreEditor.
 * @param {string} text - Raw score text (e.g., "Z / 30", "NG / 12", "X / 5", "85 / 100")
 * @returns {{ wasExcluded: boolean, earned: number|null, total: number|null }}
 */
function classifyScoreText(text) {
	const upper = text.toUpperCase().trim();
	const denominatorMatch = upper.match(/\/\s*([0-9.]+)/);
	const denominator = denominatorMatch ? parseFloat(denominatorMatch[1]) : null;

	// Z with denominator: zero grade that counts in the total (Focus behavior)
	if (/^Z/i.test(upper) && /\/\s*[0-9]/.test(upper)) {
		return { wasExcluded: false, earned: 0, total: denominator };
	}

	// Other excluded patterns (NG, X, *, EXC, checkmark) without a valid numeric score
	const patternExcluded = EXCLUDED_SCORE_PATTERNS.some(p => p.test(upper));
	const hasValidNumeric = /\d+\s*\/\s*\d+/.test(upper);
	if (patternExcluded && !hasValidNumeric) {
		return { wasExcluded: true, earned: 0, total: denominator };
	}

	// Normal score — caller handles numeric parsing
	return { wasExcluded: false, earned: null, total: null };
}

/**
 * True when the teacher excluded the row via Focus's "Excluded from Grade" label
 * (score cell still shows a normal score like 28 / 34). Focus renders this span on
 * every row and toggles the `hidden` class, so only a visible one counts.
 */
function isRowExcluded(row) {
	return !!row && !row.classList.contains("hypothetical") &&
		!!row.querySelector(".grade-excluded-message:not(.hidden)");
}

const SCORE_COMPARE_EPSILON = 0.0001;


function nearlyEqual(a, b, epsilon = SCORE_COMPARE_EPSILON) {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
    return Math.abs(na - nb) <= epsilon;
}

function showToast(message, type = 'error', duration = 4000) {
    const colors = { error: '#e74c3c', warning: '#f39c12', info: '#3498db' };
    const accent = colors[type] || colors.error;
    const container = document.getElementById('fgs-toast-container') || (() => {
        const c = document.createElement('div');
        c.id = 'fgs-toast-container';
        c.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;';
        document.body.appendChild(c);
        return c;
    })();
    const toast = document.createElement('div');
    toast.className = 'fgs-toast-item';
    toast.style.cssText = `pointer-events:auto;background:#1e1e2e;color:#f0f0f0;padding:10px 36px 10px 14px;border-radius:6px;border-left:4px solid ${accent};font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:380px;box-shadow:0 4px 12px rgba(0,0,0,0.3);opacity:0;transform:translateY(-8px);transition:opacity 0.3s,transform 0.3s;position:relative;`;
    toast.textContent = message;
    const close = document.createElement('span');
    close.textContent = '\u00d7';
    close.style.cssText = 'position:absolute;top:6px;right:10px;cursor:pointer;font-size:16px;color:#999;line-height:1;';
    close.addEventListener('click', () => dismiss());
    toast.appendChild(close);
    container.appendChild(toast);
    requestAnimationFrame(() => { toast.style.opacity = '1'; toast.style.transform = 'translateY(0)'; });
    const dismiss = () => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-8px)';
        setTimeout(() => toast.remove(), 300);
    };
    setTimeout(dismiss, duration);
}

/**
 * Shows an inline confirmation bar (replaces native confirm()).
 * Renders Yes/No buttons inside the target cell or as a toast-style bar.
 */
function showInlineConfirm(message, onYes) {
    // Remove any existing confirm bar
    const existing = document.getElementById('fgs-inline-confirm');
    if (existing) existing.remove();

    const bar = document.createElement('div');
    bar.id = 'fgs-inline-confirm';
    bar.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1e1e2e;color:#f0f0f0;padding:10px 14px;border-radius:6px;border-left:4px solid #f39c12;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:400px;box-shadow:0 4px 12px rgba(0,0,0,0.3);display:flex;align-items:center;gap:10px;';

    const msg = document.createElement('span');
    msg.textContent = message;
    msg.style.cssText = 'flex:1;';

    const yesBtn = document.createElement('button');
    yesBtn.textContent = 'Yes';
    yesBtn.style.cssText = 'background:#28a745;color:white;border:none;border-radius:4px;padding:4px 12px;cursor:pointer;font-size:12px;font-weight:600;';

    const noBtn = document.createElement('button');
    noBtn.textContent = 'No';
    noBtn.style.cssText = 'background:#6c757d;color:white;border:none;border-radius:4px;padding:4px 12px;cursor:pointer;font-size:12px;font-weight:600;';

    const dismiss = () => { bar.style.opacity = '0'; setTimeout(() => bar.remove(), 200); };
    yesBtn.addEventListener('click', () => { dismiss(); onYes(); });
    noBtn.addEventListener('click', dismiss);

    bar.appendChild(msg);
    bar.appendChild(yesBtn);
    bar.appendChild(noBtn);
    document.body.appendChild(bar);

    // Auto-dismiss after 8 seconds
    setTimeout(() => { if (bar.parentNode) dismiss(); }, 8000);
}

/**
 * Shows an inline prompt bar (replaces native prompt()).
 * Renders an input + OK/Cancel as a toast-style bar.
 */
function showInlinePrompt(message, onSubmit) {
    const existing = document.getElementById('fgs-inline-prompt');
    if (existing) existing.remove();

    const bar = document.createElement('div');
    bar.id = 'fgs-inline-prompt';
    bar.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1e1e2e;color:#f0f0f0;padding:12px 14px;border-radius:6px;border-left:4px solid #3498db;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:420px;box-shadow:0 4px 12px rgba(0,0,0,0.3);display:flex;flex-direction:column;gap:8px;';

    const msg = document.createElement('span');
    msg.textContent = message;

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;';

    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.step = '1';
    input.placeholder = 'e.g. 100';
    input.style.cssText = 'flex:1;padding:5px 8px;border:1px solid #555;border-radius:4px;background:#2a2a3e;color:#f0f0f0;font-size:13px;outline:none;width:80px;';

    const okBtn = document.createElement('button');
    okBtn.textContent = 'OK';
    okBtn.style.cssText = 'background:#3498db;color:white;border:none;border-radius:4px;padding:4px 14px;cursor:pointer;font-size:12px;font-weight:600;';

    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.cssText = 'background:#6c757d;color:white;border:none;border-radius:4px;padding:4px 10px;cursor:pointer;font-size:12px;font-weight:600;';

    const dismiss = () => { bar.style.opacity = '0'; setTimeout(() => bar.remove(), 200); };
    okBtn.addEventListener('click', () => {
        const val = input.value.trim();
        dismiss();
        onSubmit(val || null);
    });
    cancelBtn.addEventListener('click', () => { dismiss(); onSubmit(null); });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); okBtn.click(); }
        else if (e.key === 'Escape') { e.preventDefault(); cancelBtn.click(); }
    });

    row.appendChild(input);
    row.appendChild(okBtn);
    row.appendChild(cancelBtn);
    bar.appendChild(msg);
    bar.appendChild(row);
    document.body.appendChild(bar);

    setTimeout(() => input.focus(), 50);
}

function getEditorCellCSS(height) {
    return `padding: 4px 8px; text-align: left; vertical-align: middle; height: ${height}px; max-height: ${height}px; overflow: visible; box-sizing: border-box;`;
}

function getFlexContainerCSS() {
    return 'display: flex; align-items: center; justify-content: flex-start; gap: 4px; height: 100%;';
}

function hasActiveScoreEditsForClass(classKey) {
    try {
        if (!classKey) {
            return Object.keys(editedScores).length > 0;
        }

        return Object.keys(editedScores).some((rowId) => {
            const edit = editedScores[rowId];
            if (!edit) return false;
            if (edit.classKey === classKey) return true;
            if (!edit.classKey && edit.row) {
                const rowClassId = edit.row.getAttribute?.("data-class-id");
                if (rowClassId && rowClassId === classKey) {
                    return true;
                }
            }
            if (!edit.classKey) {
                // Conservative fallback: treat as active so displays remain
                return true;
            }
            return false;
        });
    } catch (error) {
        logError(error);
        return false;
    }
}

function parseScoreCell(row, scoreCell) {
    try {
        const snapshot = {
            html: scoreCell.innerHTML,
            text: "",
            earned: null,
            total: null,
            wasExcluded: false
        };

        const nameCell = getCell(row, 'assignment');
        if (nameCell && nameCell.hasAttribute("data-assignment-info")) {
            try {
                const assignmentData = JSON.parse(nameCell.getAttribute("data-assignment-info"));
                if (typeof assignmentData.earned === "number") {
                    snapshot.earned = assignmentData.earned;
                }
                if (typeof assignmentData.total === "number") {
                    snapshot.total = assignmentData.total;
                }
            } catch (error) {
            }
        }

        const clonedCell = scoreCell.cloneNode(true);
        const buttons = clonedCell.querySelectorAll("button");
        buttons.forEach((btn) => btn.remove());

        const rawText = clonedCell.textContent.replace(/\s+/g, " ").trim();
        const upperText = rawText.toUpperCase();
        snapshot.text = rawText;

        const classification = classifyScoreText(rawText);
        snapshot.wasExcluded = classification.wasExcluded || isRowExcluded(row);
        if (classification.earned !== null) snapshot.earned = classification.earned;
        if (classification.total !== null) snapshot.total = classification.total;

        const parseNumber = (value) => {
            const parsed = parseFloat(value);
            return isNaN(parsed) ? null : parsed;
        };

        if (snapshot.earned === null || snapshot.total === null) {
            const scoreMatch = upperText.match(/(\d+\.?\d*)\s*\/\s*(\d+\.?\d*)/);
            if (scoreMatch) {
                snapshot.earned = parseNumber(scoreMatch[1]);
                snapshot.total = parseNumber(scoreMatch[2]);
            } else {
                const numbers = upperText.match(/(\d+\.?\d*)/g);
                if (numbers && numbers.length >= 2) {
                    snapshot.earned = parseNumber(numbers[0]);
                    snapshot.total = parseNumber(numbers[1]);
                } else if (numbers && numbers.length === 1) {
                    if (upperText.includes("/")) {
                        snapshot.earned = 0;
                        snapshot.total = parseNumber(numbers[0]);
                        snapshot.wasExcluded = true;
                    } else {
                        snapshot.earned = parseNumber(numbers[0]);
                        snapshot.total = parseNumber(numbers[0]);
                    }
                }
            }
        }

        if (snapshot.total === null && !snapshot.wasExcluded && snapshot.earned !== null) {
            snapshot.total = snapshot.earned;
        }

        const totalIsValid = typeof snapshot.total === "number" && !isNaN(snapshot.total) && snapshot.total > 0;
        snapshot.wasExcluded = snapshot.wasExcluded || !totalIsValid;
        return snapshot;
    } catch (error) {
        logError(error);
        return {
            html: scoreCell.innerHTML,
            text: scoreCell.textContent.trim(),
            earned: null,
            total: null,
            wasExcluded: false
        };
    }
}

function captureOriginalScoreSnapshot(row, scoreCell, rowId) {
    try {
        if (!rowId) return null;
        if (originalScoreSnapshots[rowId]) return originalScoreSnapshots[rowId];
        
        const snapshot = parseScoreCell(row, scoreCell);
        originalScoreSnapshots[rowId] = snapshot;
        return snapshot;
    } catch (error) {
        logError(error);
        return null;
    }
}

function applySnapshotToCell(cell, snapshot) {
    if (!cell || !snapshot) return;
    cell.innerHTML = "";
    if (typeof snapshot.html === "string") {
        cell.innerHTML = snapshot.html;
    } else if (typeof snapshot.text === "string") {
        cell.textContent = snapshot.text;
    }
    cell.style.cssText = "cursor:pointer;";
    cell.title = "Click to edit score";
    cell.removeAttribute("data-score-modified");
}


/**
 * Handles adding a new hypothetical assignment
 * Re-enables score editing after adding so new hypothetical is editable
 */
function handleAdd() {
    try {
        
        const nameInput = document.getElementById("fgs-name");
        const earnedInput = document.getElementById("fgs-earned");
        const totalInput = document.getElementById("fgs-total");
        const categoryDropdown = document.getElementById("fgs-category-dropdown");
        if (!earnedInput || !totalInput) return;

        const name = nameInput ? nameInput.value.trim() : "";
        const earned = earnedInput.value;
        const total = totalInput.value;
        const isWeighted = mode === "weighted";
        let category = "";

        if (isWeighted && categoryDropdown) {
            category = categoryDropdown.value;
        }
        if (!earned || !total || (isWeighted && !category)) {
            showToast("Please fill out all required fields.", "warning");
            return;
        }

        const parsedEarned = parseFloat(earned);
        const parsedTotal = parseFloat(total);
        if (isNaN(parsedEarned) || isNaN(parsedTotal) || parsedTotal < 0 || parsedEarned < 0) {
            showToast("Please enter valid numbers for earned and total points.", "warning");
            return;
        }

        if (!document.querySelector(".grades-grid.dataTable tbody tr") && !emptyTableRow()) {
            showToast("This class has no assignments yet and its table couldn't be read, so nothing was added. Please send feedback so it can be fixed.", "warning", 7000);
            return;
        }

        const data = {
            earned: parsedEarned,
            total: parsedTotal,
            category: category,
            name: name,
            classKey: getCurrentClassKey(),
            uid: `h${Date.now()}-${hypotheticals.length}-${Math.random().toString(36).slice(2, 7)}`
        };
        
        // Use smart color detection
        nextRowColor = getNextColorFromTable();
        
        redoHistory = redoHistory.filter((r) => r.classKey !== getCurrentClassKey());
        actionRedoHistory = actionRedoHistory.filter((r) => r.classKey !== getCurrentClassKey());
        hypotheticals.push(data);
        actionHistory.push({ type: 'hypothetical', classKey: getCurrentClassKey(), uid: data.uid, timestamp: Date.now() });
        addRow(data);
        calculate();
        
        const keepValues = document.getElementById("fgs-keep-values");
        if (keepValues && !keepValues.checked) {
            earnedInput.value = "";
            totalInput.value = "";
            if (nameInput) nameInput.value = "";
        }
        
        // Re-enable score editing to include the new hypothetical
        setTimeout(() => {
            if (typeof makeScoresEditable === 'function') {
                makeScoresEditable();
            }
        }, 200);
        
    } catch (error) {
        logError(error);
    }
}
    
    /**
    * Main calculation dispatcher - routes to weighted or unweighted calculation
    * Determines calculation method based on current mode setting
    */
    
function calculate() {
        try {
                syncEmptyTable();
                // Clear edited scores if class has changed
                const classKey = getCurrentClassKey();
                if (lastClassKey !== null && lastClassKey !== classKey) {
                    editedScores = {};
                    originalScoreSnapshots = {};
                    scoreEditHistory = [];
                    scoreRedoHistory = [];
                }
                lastClassKey = classKey;

                // If no hypotheticals and no score edits exist, clear the display and stop
                const classHypos = hypotheticals.filter(h => h.classKey === classKey);
                const hasEdits = hasActiveScoreEditsForClass(classKey);
                if (classHypos.length === 0 && !hasEdits) {
                    clearDisplays();
                    if (mode === "weighted") {
                        restoreOriginalCategoryData();
                    }
                    return;
                }

                if (mode === "weighted") {
                        calculateWeighted();
                } else {
                        calculateUnweighted();
                }
        } catch (error) {
                logError(error);
        }
    }

    /**
     * Debounced version of calculate to prevent rapid recalculations
     * Waits 100ms after last call before executing
     */
    function debouncedCalculate() {
        if (calculateDebounceTimer) {
            clearTimeout(calculateDebounceTimer);
        }
        calculateDebounceTimer = setTimeout(() => {
            calculate();
            calculateDebounceTimer = null;
        }, 100);
    }

    /**
         * Weighted calculation now properly adds denominator for excluded assignments
         * Find this function in content-calculations.js and replace the section that handles modifications
         */
        function calculateWeighted() {
    try {
        const classKey = getCurrentClassKey();
        const table = document.querySelector(".student-gb-grades-weighted-grades");
        if (!table) return;

        const categoryMap = {};
        const rows = table.querySelectorAll("tr");
        const percentRow = rows[1]?.querySelectorAll("td");
        const labelRow = rows[0]?.querySelectorAll("td");
        const scoreRow = rows[2]?.querySelectorAll("td");
        if (!percentRow || !labelRow || !scoreRow) {
            logEvent("weighted table unreadable");
            return;
        }
        saveOriginalCategoryData(); // no-op once saved; covers a calculator opened before the table loaded
        const originalData = originalCategoryData[classKey];
        
        
        // Extract category weights and ORIGINAL scores from saved data
        for (let i = 1; i < percentRow.length - 1; i++) {
            try {
                const label = normLabel(labelRow[i]?.innerText);
                const weight = parseFloat(percentRow[i]?.innerText?.replace("%", "").trim());
                
                if (label && !isNaN(weight)) {
                    const entry = categoryMap[label] = { weight, earned: 0, total: 0, hasHypotheticals: false };
                    const originalText = (originalData?.[label]?.originalText || "").replace(/,/g, "");
                    const scoreMatch = originalText.match(/([0-9.]+)\s*\/\s*([0-9.]+)/);
                    if (scoreMatch) {
                        entry.earned = parseFloat(scoreMatch[1]);
                        entry.total = parseFloat(scoreMatch[2]);
                    } else {
                        Object.assign(entry, sumCategoryRows(label));
                    }
                }
            } catch (error) { /* skip category */ }
        }
        
        
        // Add hypothetical assignments
        const classHypotheticals = hypotheticals.filter(h => h.classKey === classKey);
        classHypotheticals.forEach((hypo) => {
            try {
                const category = normLabel(hypo.category);
                if (!category || !categoryMap[category]) return;

                // Hypothetical assignments have earned and total properties directly
                const earned = parseFloat(hypo.earned);
                const total = parseFloat(hypo.total);

                if (!isNaN(earned) && categoryMap[category]) {
                    if (!isNaN(total) && total !== 0) {
                        categoryMap[category].earned += earned;
                        categoryMap[category].total += total;
                    } else if (total === 0 && earned > 0) {
                        categoryMap[category].earned += earned;
                    }
                    categoryMap[category].hasHypotheticals = true;
                }
            } catch (error) { /* skip hypothetical */ }
        });
        
        // Apply modified scores: delta = modified - original
        // Works for all cases: normal edits, excluded→graded, user-excluded
        const modifications = getModifiedScores();
        modifications.forEach((mod) => {
            try {
                const category = mod.category;
                if (!category) return;

                if (!categoryMap[category]) {
                    categoryMap[category] = { weight: 0, earned: 0, total: 0, hasHypotheticals: false };
                }

                const categoryData = categoryMap[category];
                categoryData.earned += (mod.modifiedEarned - mod.originalEarned);
                categoryData.total += (mod.modifiedTotal - mod.originalTotal);
                categoryData.hasHypotheticals = true;
            } catch (error) { /* skip modification */ }
        });
        
        
        // A category can't go below zero (a row Focus left out of its category total, e.g. a dropped
        // lowest score, would otherwise subtract points that were never in it)
        Object.values(categoryMap).forEach((c) => { c.earned = Math.max(0, c.earned); c.total = Math.max(0, c.total); });

        // Calculate final weighted grade
        let final = 0;
        let usedWeightSum = 0;
        for (const cat in categoryMap) {
            try {
                const { earned, total, weight } = categoryMap[cat];
                if (total > 0 || earned > 0) {
                    const avg = total > 0 ? earned / total : earned > 0 ? 1 : 0;
                    final += avg * (weight / 100);
                    usedWeightSum += weight;
                    
                }
            } catch (error) { /* skip category */ }
        }
        
        const finalPercent = usedWeightSum > 0
            ? roundPercent(final / (usedWeightSum / 100))
            : 0;
        
        updateCategoryCells(categoryMap);
        showWeightedGrade(finalPercent, getLetterGrade(finalPercent));
    } catch (error) {
        logError(error);
    }
        }
    
    /**
    * Updates category cells in weighted gradebook with new calculated values
    * Preserves original formatting while displaying updated scores
    */
    function updateCategoryCells(categoryMap) {
        try {
                const table = document.querySelector(".student-gb-grades-weighted-grades");
                if (!table) return;
                const rows = table.querySelectorAll("tr");
                const labelRow = rows[0]?.querySelectorAll("td");
                const scoreRow = rows[2]?.querySelectorAll("td");
                if (!labelRow || !scoreRow) return;
                const classKey = getCurrentClassKey();
                const originalData = originalCategoryData[classKey];
                for (let i = 1; i < labelRow.length - 1; i++) {
                        try {
                                const label = normLabel(labelRow[i]?.innerText);
                                const categoryData = categoryMap[label];
                               if (label && categoryData && scoreRow[i]) {
    const { earned, total, hasHypotheticals } = categoryData;
    const cell = scoreRow[i];
    
    if (hasHypotheticals) {
        const percent = total > 0 ? Math.round((earned / total) * 100) : earned > 0 ? 100 : 0;
        const letter = getLetterGrade(percent);
        const originalCellData = originalData?.[label];
        if (originalCellData) {
            cell.style.height = originalCellData.originalHeight || "auto";
            cell.style.maxHeight = originalCellData.originalMaxHeight !== "none" ? originalCellData.originalMaxHeight : originalCellData.originalHeight;
            cell.style.lineHeight = originalCellData.originalLineHeight || "normal";
            cell.style.fontSize = originalCellData.originalFontSize || "inherit";
        }
        cell.style.padding = "0";
        cell.style.margin = "0";
        cell.style.whiteSpace = "nowrap";
        cell.style.overflow = "visible";
        cell.style.verticalAlign = "top";
        cell.style.boxSizing = "border-box";
        const earnedDisplay = formatNumber(earned);
        const totalDisplay = formatNumber(total);
        cell.innerHTML = `${earnedDisplay}/${totalDisplay} ${percent}% ${letter}`;
        cell.setAttribute('data-fgs-modified', 'true');
        
    } else {
        // No hypotheticals for this category, restore original if modified
        if (cell.getAttribute('data-fgs-modified') === 'true') {
            const cellData = originalData?.[label];
            if (cellData) {
                cell.innerHTML = cellData.originalHTML;
                ["height", "maxHeight", "minHeight", "padding", "margin", "whiteSpace", "overflow", "verticalAlign", "boxSizing", "lineHeight", "fontSize"].forEach((prop) => {
                    cell.style[prop] = "";
                });
                cell.removeAttribute('data-fgs-modified');
            }
        }
    }
}
                        } catch (error) { /* skip cell */ }
                }
        } catch (error) { logError(error); }
    }
    
// Fraction → whole percent. Trims float noise first so 0.375 (stored as 0.37499999…) rounds to 38, not 37.
function roundPercent(fraction) {
	return Math.round(Number((fraction * 100).toFixed(6)));
}

// Earned/total Focus shows for an unedited row, or null when it doesn't count (NG, excluded, no points)
function rowPoints(row) {
	if (isRowExcluded(row)) return null;
	const pointsCell = getCell(row, 'points');
	if (!pointsCell) return null;
	const raw = (pointsCell.innerText || "").replace(/,/g, "").split("/").map(s => s.trim());
	if (!isValid(raw[0], raw[1])) return null;
	const earned = raw[0].toUpperCase() === "Z" ? 0 : parseFloat(raw[0]);
	const total = parseFloat(raw[1]);
	return Number.isFinite(earned) && Number.isFinite(total) ? { earned, total } : null;
}

// Original points of one weighted category, summed from its gradebook rows.
// Used when the category cell shows no "earned/total" (percent-only categories).
function sumCategoryRows(key) {
	const sum = { earned: 0, total: 0 };
	document.querySelectorAll(".grades-grid.dataTable tbody tr:not(.hypothetical)").forEach((tr) => {
		if (normLabel(getCell(tr, 'category')?.textContent) !== key) return;
		const edit = editedScores[tr.getAttribute("data-original-row-id")];
		const p = edit ? (edit.wasExcluded ? null : { earned: edit.originalEarned, total: edit.total }) : rowPoints(tr);
		if (p && p.total > 0) { sum.earned += p.earned; sum.total += p.total; }
	});
	return sum;
}

	function calculateUnweighted() {
	try {
		const rows = [...document.querySelectorAll(".grades-grid.dataTable tbody tr")];
		let totalEarned = 0, totalPossible = 0;
		const seen = new Set();

		rows.forEach((row, index) => {
			try {
				if (row.classList.contains("hypothetical") && row.getAttribute("data-class-id") !== currentClassId) return;

				const rowId = row.getAttribute("data-original-row-id") ||
					(row.classList.contains("hypothetical")
						? `hypothetical-row-${row.getAttribute("data-fgs-row-id") || index}`
						: `original-row-${index}`);

				seen.add(rowId);
				const edit = editedScores[rowId];
				let earned, total;

				if (edit && edit.modified) {
					// Modified row — use the edited values directly
					if (edit.userExcluded) return;
					earned = edit.modifiedEarned;
					total = edit.modifiedTotal;
				} else {
					const p = rowPoints(row);
					if (!p) return;
					({ earned, total } = p);
				}

				if (Number.isFinite(earned) && Number.isFinite(total) && total > 0) {
					totalEarned += earned;
					totalPossible += total;
				} else if (Number.isFinite(earned) && total === 0 && earned > 0) {
					totalEarned += earned;
				}
			} catch (error) { /* skip row */ }
		});

		// Assignments a Focus filter is hiding still count toward the grade
		Object.entries(originalScoreSnapshots).forEach(([rowId, snapshot]) => {
			if (!rowId.startsWith("original-row-a") || seen.has(rowId)) return;
			const edit = editedScores[rowId]?.modified ? editedScores[rowId] : null;
			if (edit ? edit.userExcluded : snapshot.wasExcluded) return;
			totalEarned += edit ? edit.modifiedEarned : snapshot.earned;
			totalPossible += edit ? edit.modifiedTotal : snapshot.total;
		});

		if (totalEarned < 0) totalEarned = 0;
		if (totalPossible < 0) totalPossible = 0;

		const finalPercent = totalPossible > 0
			? roundPercent(totalEarned / totalPossible)
			: 0;

		showGrade(finalPercent, getLetterGrade(finalPercent));
	} catch (error) {
		logError(error);
	}
}
    
    /**
    * Displays weighted grade in the gradebook table
    * Creates new table cells to show hypothetical grade alongside original data
    */
    function showWeightedGrade(percent, letter) {
        try {
                const table = document.querySelector(".student-gb-grades-weighted-grades");
                if (!table) {
                        return;
                }
                document.querySelectorAll(".injected-hypo-weighted").forEach((e) => {
                        if (e.getAttribute("data-class-id") === currentClassId) e.remove();
                });
                const rows = table.querySelectorAll("tr");
                let headerRow, percentRow, scoreRow;
                for (const row of rows) {
                        try {
                                const text = row.innerText.trim().toLowerCase();
                                if (text.includes("percent of grade")) percentRow = row;
                                else if (text.includes("score")) scoreRow = row;
                                else if (!headerRow) headerRow = row;
                        } catch (error) { /* skip row */ }
                }
                if (headerRow && percentRow && scoreRow) {
                        try {
                                const addCell = (row, content, isScore = false) => {
                                        const cell = document.createElement("td");
                                        cell.className = isScore ? "student-gb-grades-weighted-grades-score-cell injected-hypo-weighted" : "student-gb-grades-weighted-grades-cell injected-hypo-weighted";
                                        cell.innerText = content;
                                        cell.style.cssText = "background: #2f4f6f; color: white; font-weight: bold; text-align: left; font-size: " + (isScore ? "13px" : "12px") + "; width: auto; max-width: none;";
                                        cell.setAttribute("data-class-id", currentClassId);
                                        row.appendChild(cell);
                                };
                                addCell(headerRow, "Hypothetical Grade");
                                addCell(percentRow, "");
                                addCell(scoreRow, `${percent}% ${letter}`, true);
                        } catch (error) { /* skip */ }
                }
        } catch (error) {
                logError(error);
        }
    }
    
    /**
    * Displays unweighted grade next to the original grade display
    * Adds hypothetical grade indicator without modifying original gradebook
    */
    function showGrade(percent, letter) {
        try {
                document.getElementById("hypothetical-grade")?.remove();
                document.querySelectorAll(".injected-hypo-grade").forEach((e) => e.remove());
                const container = document.querySelector(".gradebook-grid-title") || document.querySelector(".student-gb-grade-summary") || document.querySelector(".gradebook-grid-title-container");
                if (container) {
                        const span = document.createElement("span");
                        span.id = "hypothetical-grade";
                        span.className = "injected-hypo-grade";
                        span.style.cssText = "color: red; font-weight: bold; margin-left: 10px;";
                        span.innerText = `(Hypothetical: ${percent}% ${letter})`;
                        span.setAttribute("data-class-id", currentClassId);
                        container.appendChild(span);
                }
        } catch (error) {
                logError(error);
        }
    }
    
/**
 * Adds a new hypothetical assignment row with permanent delete button
 * Creates visual representation with always-visible delete button
 */
function addRow(data) {
        try {
                
                // Use smart color detection right before adding
                nextRowColor = getNextColorFromTable();
                
                saveOriginalRows();
                const table = document.querySelector(".grades-grid.dataTable tbody");
                const baseRow = table?.querySelector("tr") || emptyTableRow();
                if (!table || !baseRow) {
                        return;
                }
                const clone = baseRow.cloneNode(true);
                clone.classList.add("hypothetical");
                clone.setAttribute("data-class-id", currentClassId);
                clone.removeAttribute("data-original-row-id");
                clone.removeAttribute("data-fgs-edit-bound");
                
                // Generate unique ID for this row
                const rowId = `fgs-hypo-row-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
                clone.setAttribute("data-fgs-row-id", rowId);
                clone.setAttribute("data-fgs-uid", data.uid);
                
                const earned = data.earned;
                const total = data.total;
                const percent = total > 0 ? Math.round((earned / total) * 100) : (earned > 0 ? 100 : 0);
                const letter = getLetterGrade(percent);
                const scoreCellClone = getCell(clone, 'points');
                const nameCell = getCell(clone, 'assignment');
                if (!scoreCellClone || !nameCell) return;

                scoreCellClone.removeAttribute("data-fgs-edit-bound");
                scoreCellClone.removeAttribute("data-score-modified");

                const assignmentName = data.name && data.name.trim() !== "" ? data.name : `Hypothetical ${hypotheticalCount++}`;
                        
                        // Create clickable blue link for assignment name
                        const assignmentLink = document.createElement('a');
                        assignmentLink.href = '#';
                        assignmentLink.className = 'fgs-assignment-link';
                        assignmentLink.style.cssText = 'color: #2c5aa0; text-decoration: none; cursor: pointer; margin-right: 25px; display: inline-block; vertical-align: middle;';
                        assignmentLink.textContent = assignmentName;
                        
                        // Store assignment data for popup
                        nameCell.setAttribute('data-assignment-info', JSON.stringify(data));
                        
                        // Add click event listener for assignment details
                        assignmentLink.addEventListener('click', (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                showAssignmentDetails(data);
                        });
                        
                        // Hover effect like real Focus links
                        assignmentLink.addEventListener('mouseenter', () => {
                                assignmentLink.style.textDecoration = 'underline';
                        });
                        assignmentLink.addEventListener('mouseleave', () => {
                                assignmentLink.style.textDecoration = 'none';
                        });
                        
                        // CREATE HOVER-ACTIVATED DELETE BUTTON
                        const deleteButton = document.createElement("button");
                        deleteButton.textContent = "X";
                        deleteButton.title = "Delete this assignment";
                        deleteButton.setAttribute("data-row-id", rowId);
                        deleteButton.className = "fgs-hover-delete-btn";
                        deleteButton.style.cssText = `
                                background: #dc3545;
                                color: white;
                                border: none;
                                width: 18px;
                                height: 18px;
                                border-radius: 2px;
                                cursor: pointer;
                                font-size: 10px;
                                font-weight: bold;
                                margin-left: 5px;
                                float: right;
                                opacity: 0;
                                visibility: hidden;
                                transition: all 0.2s ease;
                                transform: scale(0.8);
                        `;
                        
                        // Add delete functionality
                        deleteButton.addEventListener('click', (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                deleteSpecificAssignment(rowId);
                        });
                        
                        // Enhanced hover effect for delete button
                        deleteButton.addEventListener('mouseenter', () => {
                                deleteButton.style.background = '#c82333';
                                deleteButton.style.transform = 'scale(1.1)';
                        });
                        
                        deleteButton.addEventListener('mouseleave', () => {
                                deleteButton.style.background = '#dc3545';
                                deleteButton.style.transform = 'scale(1)';
                        });
                        
                        // Clear the entire cell properly and rebuild structure
                        nameCell.innerHTML = '';
                        nameCell.style.verticalAlign = 'middle';
                        
                        // Create the proper wrapper div structure to match Focus
                        const wrapperDiv = document.createElement('div');
                        wrapperDiv.className = 'assignment-name-link g-flex-cell';
                        wrapperDiv.style.cssText = 'display: flex; align-items: center; justify-content: space-between;';
                        
                        // Add assignment link and delete button to wrapper
                        wrapperDiv.appendChild(assignmentLink);
                        wrapperDiv.appendChild(deleteButton);
                        
                        // Add wrapper to cell
                        nameCell.appendChild(wrapperDiv);
                        
                        // ADD ROW HOVER EFFECTS (delete button visibility)
                        clone.addEventListener('mouseenter', () => {
                                deleteButton.style.opacity = '1';
                                deleteButton.style.visibility = 'visible';
                                deleteButton.style.transform = 'scale(1)';
                        });
                        
                        clone.addEventListener('mouseleave', () => {
                                deleteButton.style.opacity = '0';
                                deleteButton.style.visibility = 'hidden';
                                deleteButton.style.transform = 'scale(0.8)';
                        });
                        
                        const categoryCell = getCell(clone, 'category');
                        if (categoryCell) categoryCell.textContent = data.category || "";
                        scoreCellClone.textContent = `${earned} / ${total}`;
                        const percentCellClone = getCell(clone, 'percent');
                        if (percentCellClone) percentCellClone.textContent = `${percent}%`;
                        const gradeCellClone = getCell(clone, 'grade');
                        if (gradeCellClone) gradeCellClone.textContent = letter;
                        const commentCellClone = getCell(clone, 'comment');
                        if (commentCellClone) commentCellClone.textContent = "";
                        const lastModCellClone = getCell(clone, 'lastModified');
                        if (lastModCellClone) lastModCellClone.textContent = getDateTime();

                clone.style.backgroundColor = nextRowColor;
                
                setTimeout(() => {
                if (scoreCellClone && typeof makeScoresEditable === 'function') {
                        scoreCellClone.style.cursor = "pointer";
                        scoreCellClone.title = "Click to edit score";
                }
                }, 100);

                table.insertBefore(clone, table.firstChild);
                hypoRowElements.set(data.uid, clone);
                syncEmptyTable();
                
                // Update nextRowColor for the next addition
                nextRowColor = getNextColorFromTable();
        } catch (error) {
                logError(error);
        }
}
/**
 * Deletes a specific assignment by row ID and flips colors of rows above
 * More robust score extraction that handles edited cells and edge cases
 */
function deleteSpecificAssignment(rowId) {
        try {
                const rowElement = document.querySelector(`[data-fgs-row-id="${rowId}"]`);
                if (!rowElement) return;

                const classKey = getCurrentClassKey();
                const index = hypotheticals.findIndex(h => h.uid === rowElement.getAttribute("data-fgs-uid"));
                if (index === -1) return;
                const deletedAssignment = hypotheticals.splice(index, 1)[0];

                // Keep the row's score edits so undo can bring them back on the re-created row
                const editRowId = getRowId(rowElement);
                actionHistory.push({
                        type: 'deleteHypothetical',
                        classKey: classKey,
                        deletedAssignment: { ...deletedAssignment },
                        savedEdits: takeRowEdits(editRowId),
                        oldRowId: editRowId,
                        timestamp: Date.now()
                });
                actionRedoHistory = actionRedoHistory.filter(a => a.classKey !== classKey);

                // Get all rows above the deleted row for color flipping
                const allRows = Array.from(rowElement.parentNode.querySelectorAll("tr"));
                const rowsAbove = allRows.slice(0, allRows.indexOf(rowElement));

                // Remove the row element with smooth animation
                rowElement.style.transition = 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
                rowElement.style.transform = 'translateX(-100%)';
                rowElement.style.opacity = '0';

                setTimeout(() => {
                        rowElement.remove();

                        // Flip colors of all rows above the deleted row
                        rowsAbove.forEach((row) => {
                                try {
                                        const currentColor = row.style.backgroundColor;
                                        let newColor;
                                        
                                        if (currentColor === "rgb(255, 255, 255)" || currentColor === "#FFFFFF" || currentColor === "#ffffff" || 
                                            currentColor === "rgb(245, 245, 245)" || currentColor === "#f5f5f5") {
                                                newColor = "#DDEEFF";
                                        } else if (currentColor === "rgb(221, 238, 255)" || currentColor === "#DDEEFF" || currentColor === "#ddeeff" ||
                                                 currentColor === "rgb(223, 239, 255)" || currentColor === "#dfefff") {
                                                newColor = "#FFFFFF";
                                        } else {
                                                newColor = "#FFFFFF";
                                        }
                                        
                                        row.style.backgroundColor = newColor;
                                        
                                } catch (error) { /* skip row */ }
                        });
                        
                        calculate();
                        nextRowColor = getNextColorFromTable();
                }, 300);
        } catch (error) {
                logError(error);
        }
}

/** The table row of a hypothetical assignment, by its uid. */
function hypoRow(uid) {
        return uid ? document.querySelector(`tr.hypothetical[data-fgs-uid="${uid}"]`) : null;
}

/**
 * A blank assignment row for a class whose table has none yet (early in the quarter),
 * built from the table's filter row so every column and its classes line up.
 */
function emptyTableRow() {
	const filterRow = document.querySelector(".grades-grid.dataTable thead tr.dataTable-filterRow");
	if (!filterRow || !filterRow.querySelector("td.points-cell")) return null;
	const row = filterRow.cloneNode(true);
	row.className = "dataTable-row dataTable-recordRow";
	[...row.cells].forEach((td) => {
		td.classList.remove("filterCell", "tacky-top", "tacky-top-origin");
		td.style.transform = "";
		td.textContent = "";
	});
	// addRow() finds the name cell by this wrapper
	row.cells[1]?.insertAdjacentHTML("afterbegin", '<div class="assignment-name-link g-flex-cell"></div>');
	return row;
}

/**
 * With no real assignments Focus shows "No Assignments Found" and may hide the table.
 * While added assignments are in it, show the table and hide that message; undo both after.
 */
function syncEmptyTable() {
	const table = document.querySelector(".grades-grid.dataTable");
	const container = table?.closest(".dataTable-container");
	if (!container) return;
	const hasRows = !!table.querySelector("tbody tr");
	const message = container.querySelector(".dataTable-noRecords");
	if (message) message.style.display = hasRows ? "none" : "";
	document.querySelectorAll("[data-fgs-shown]").forEach((el) => { el.style.cssText = el.getAttribute("data-fgs-shown"); el.removeAttribute("data-fgs-shown"); });
	if (!hasRows) return;
	// Focus hides the whole assignments area for a class with nothing in it; the hidden element can be
	// anywhere above the table, so check every ancestor
	for (let el = table; el && el !== document.body; el = el.parentElement) {
		const style = getComputedStyle(el);
		if (style.display !== "none" && style.visibility !== "hidden") continue;
		el.setAttribute("data-fgs-shown", el.style.cssText); // Focus's own inline styles, put back later
		if (style.display === "none") el.style.setProperty("display", el.tagName === "TABLE" ? "table" : "block", "important");
		el.style.setProperty("visibility", "visible", "important");
	}
	if (!table.querySelector("tbody tr").getClientRects().length) logEvent("added row is in the table but not visible");
}

// uid → its <tr>, so a row Focus throws away when it redraws the table can be put back
const hypoRowElements = new Map();

/** Focus's own assignment id ("a4908810"), stable when Focus redraws the table. */
function assignmentKey(row) {
	const id = row.querySelector(".assignment-id-holder")?.value;
	return id ? `a${id}` : "";
}

/**
 * Focus redraws the table when it is sorted or filtered, which drops our click handlers,
 * edited cells and added rows. Puts them back. No-op while the table is intact.
 */
function syncTable() {
	if (!scoreEditingOn) return;
	const table = document.querySelector(".grades-grid.dataTable");
	const select = document.querySelector("select.student-gb-grades-course");
	// Focus is still loading another class, or the class change hasn't been handled yet
	const courseId = table?.getAttribute("data-course-period-id");
	if (!table || (select && courseId && courseId !== select.value)) return;
	if (select && lastDetectedClassValue !== null && select.value !== lastDetectedClassValue) return;

	const body = table.querySelector("tbody");
	const classKey = getCurrentClassKey();
	const lost = hypotheticals.filter((h) => h.classKey === classKey && hypoRowElements.get(h.uid)?.isConnected === false);
	const unbound = [...body.querySelectorAll("tr")].filter((row) => {
		const cell = getCell(row, 'points');
		return cell && cell.getAttribute("data-fgs-edit-bound") !== "true";
	});
	if (unbound.length === 0 && lost.length === 0) return;

	// A row we just added is unbound too; only Focus's own rows mean a redraw
	if (lost.length || unbound.some((row) => !row.classList.contains("hypothetical"))) logEvent("table redrawn, restoring edits");
	lost.forEach((h) => body.insertBefore(hypoRowElements.get(h.uid), body.firstChild));
	makeScoresEditable();
	Object.entries(editedScores).forEach(([rowId, edit]) => {
		if (edit.row?.isConnected) return;
		const row = document.querySelector(`[data-original-row-id="${rowId}"]`);
		if (!row) return;
		edit.row = row;
		if (edit.modified) applyScoreEdit(rowId, edit, row);
	});
	calculate();
}

// Clicking a score does nothing in two cases that look like a broken extension: Focus just
// redrew the table (repair it before the click lands), or "Calculate grades" isn't open yet.
document.addEventListener("click", (e) => {
	if (!e.target.closest?.(".grades-grid tbody :is(td.points-cell, td.student-percent, td.student-letter)")) return;
	if (scoreEditingOn) syncTable();
	else if (floatingPopup && floatingPopup.style.display !== "none") {
		showToast('Click "📊 Calculate grades" in the Grade Calc window first, then click the score.', "info");
	}
}, true);

// Focus's filter boxes sit right above the scores, so people type their grade into them
document.addEventListener("focusin", (e) => {
	if (!floatingPopup || floatingPopup.style.display === "none") return;
	if (!e.target.closest?.(".grades-grid thead :is(td.points-cell, td.student-percent, td.student-letter)")) return;
	showToast("That box only filters the table. To try a grade, click the score itself in an assignment's row.", "warning", 6000);
});

/** Removes and returns a row's score-edit history, and drops its live edit. */
function takeRowEdits(rowId) {
        const edits = scoreEditHistory.filter(e => e.rowId === rowId);
        scoreEditHistory = scoreEditHistory.filter(e => e.rowId !== rowId);
        scoreRedoHistory = scoreRedoHistory.filter(r => r.rowId !== rowId);
        delete editedScores[rowId];
        return edits;
}

/**
 * Makes existing assignment scores editable on click
 * Now includes hypothetical assignments too
 */
function makeScoresEditable() {
    try {
        
        // Find ALL assignment rows (including hypotheticals now!)
        const rows = document.querySelectorAll(".grades-grid.dataTable tbody tr");
        
        if (rows.length === 0) {
            return;
        }
        
        rows.forEach((row, index) => {
            const scoreCell = getCell(row, 'points');
            const percentCell = getCell(row, 'percent');
            if (!scoreCell) return;

            // Skip rows that already have edit listeners bound to prevent duplicates
            if (scoreCell.getAttribute("data-fgs-edit-bound") === "true") return;
            scoreCell.setAttribute("data-fgs-edit-bound", "true");

            // Check if this is a hypothetical or original row
            const isHypothetical = row.classList.contains("hypothetical");
            const existingRowId = row.getAttribute("data-original-row-id");
            const hypoIdentifier = row.getAttribute("data-fgs-row-id") || index;
            const rowId = existingRowId || (isHypothetical
                ? `hypothetical-row-${hypoIdentifier}`
                : `original-row-${assignmentKey(row) || fgsRowIdCounter++}`);

            if (!existingRowId) {
                row.setAttribute("data-original-row-id", rowId);
            }

            captureOriginalScoreSnapshot(row, scoreCell, rowId);

            // Make score cell clickable
            scoreCell.style.cursor = "pointer";
            scoreCell.style.transition = "background-color 0.2s ease";
            scoreCell.title = "Click to edit score (type 'x' to exclude)";

            // Add hover effect
            scoreCell.addEventListener("mouseenter", () => {
                if (!scoreCell.getAttribute("data-score-modified")) {
                    scoreCell.style.backgroundColor = "rgba(42, 127, 220, 0.1)";
                }
            });

            scoreCell.addEventListener("mouseleave", () => {
                if (!scoreCell.getAttribute("data-score-modified")) {
                    scoreCell.style.backgroundColor = "";
                }
            });

            // Add click event listener
            scoreCell.addEventListener("click", (e) => {
                e.stopPropagation();
                if (e.target.tagName === "INPUT") return;
                openScoreEditor(scoreCell, rowId, row);
            });

            // Right-click to reset
            scoreCell.addEventListener("contextmenu", (e) => {
                if (scoreCell.getAttribute("data-score-modified") === "true") {
                    e.preventDefault();
                    e.stopPropagation();

                    showInlineConfirm("Reset this score back to original?", () => {
                        resetSingleScore(rowId, scoreCell);
                    });
                }
            });

            // Make percentage cell clickable and editable (only if total points > 0)
            if (percentCell) {
                // Check if assignment has 0 total points
                const scoreText = scoreCell.textContent.trim();
                const totalMatch = scoreText.match(/\/\s*(\d+\.?\d*)/);
                const totalPoints = totalMatch ? parseFloat(totalMatch[1]) : null;

                // Only make percentage editable if total points > 0
                if (totalPoints !== null && totalPoints > 0) {
                    percentCell.style.cursor = "pointer";
                    percentCell.style.transition = "background-color 0.2s ease";
                    percentCell.title = "Click to edit percentage";

                    // Add hover effect for percentage cell
                    percentCell.addEventListener("mouseenter", () => {
                        if (!percentCell.getAttribute("data-percent-modified")) {
                            percentCell.style.backgroundColor = "rgba(42, 127, 220, 0.1)";
                        }
                    });

                    percentCell.addEventListener("mouseleave", () => {
                        if (!percentCell.getAttribute("data-percent-modified")) {
                            percentCell.style.backgroundColor = "";
                        }
                    });

                    // Add click event listener for percentage
                    percentCell.addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (e.target.tagName === "INPUT") return;
                        openPercentageEditor(percentCell, scoreCell, rowId, row);
                    });

                    // Right-click to reset percentage
                    percentCell.addEventListener("contextmenu", (e) => {
                        if (percentCell.getAttribute("data-percent-modified") === "true") {
                            e.preventDefault();
                            e.stopPropagation();

                            showInlineConfirm("Reset this percentage back to original?", () => {
                                resetSingleScore(rowId, scoreCell);
                            });
                        }
                    });
                }
            }

            // Make letter grade cell clickable and editable (only if total points > 0)
            const letterCell = getCell(row, 'grade');
            if (letterCell) {
                // Check if assignment has 0 total points
                const scoreText = scoreCell.textContent.trim();
                const totalMatch = scoreText.match(/\/\s*(\d+\.?\d*)/);
                const totalPoints = totalMatch ? parseFloat(totalMatch[1]) : null;

                // Only make letter grade editable if total points > 0
                if (totalPoints !== null && totalPoints > 0) {
                    letterCell.style.cursor = "pointer";
                    letterCell.style.transition = "background-color 0.2s ease";
                    letterCell.title = "Click to edit letter grade";

                    // Add hover effect for letter grade cell
                    letterCell.addEventListener("mouseenter", () => {
                        if (!letterCell.getAttribute("data-letter-modified")) {
                            letterCell.style.backgroundColor = "rgba(42, 127, 220, 0.1)";
                        }
                    });

                    letterCell.addEventListener("mouseleave", () => {
                        if (!letterCell.getAttribute("data-letter-modified")) {
                            letterCell.style.backgroundColor = "";
                        }
                    });

                    // Add click event listener for letter grade
                    letterCell.addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (e.target.tagName === "INPUT") return;
                        openLetterGradeEditor(letterCell, scoreCell, percentCell, rowId, row);
                    });

                    // Right-click to reset letter grade
                    letterCell.addEventListener("contextmenu", (e) => {
                        if (letterCell.getAttribute("data-letter-modified") === "true") {
                            e.preventDefault();
                            e.stopPropagation();

                            showInlineConfirm("Reset this letter grade back to original?", () => {
                                resetSingleScore(rowId, scoreCell);
                            });
                        }
                    });
                }
            }

        });

    } catch (error) {
        logError(error);
    }
}

/**
 * COMPLETE openScoreEditor FUNCTION - Ready to copy/paste
 * Opens inline editor with enhanced excluded assignment detection
 * Properly detects NG, Z, X, asterisk, EXC, and check marks
 */
function openScoreEditor(cell, rowId, row) {
    try {

        const classKey = getCurrentClassKey();

        // IMPORTANT: Store original letter grade HTML if not already stored
        const letterCell = getCell(row, 'grade');
        if (letterCell && !letterCell.getAttribute("data-original-letter-html")) {
            letterCell.setAttribute("data-original-letter-html", letterCell.innerHTML);
            letterCell.setAttribute("data-original-letter-text", letterCell.textContent.trim());
        }

        // FORCE CLEAR: Remove any existing inputs in this cell first
        // Set flag to prevent blur handler from firing saveScoreEdit during removal
        cell._fgsSkipBlurSave = true;
        const existingInputs = cell.querySelectorAll("input");
        if (existingInputs.length > 0) {
            existingInputs.forEach(input => input.remove());
        }
        // Clear flag after synchronous blur events have fired
        delete cell._fgsSkipBlurSave;

        let originalEarned = null;
        let totalPoints = null;
        let wasExcluded = false;  // Track if originally excluded
        let currentText = "";

        const baseSnapshot = captureOriginalScoreSnapshot(row, cell, rowId);

        // If already edited, use STORED original values (don't re-parse!)
        if (editedScores[rowId]) {
            originalEarned = editedScores[rowId].originalEarned;
            totalPoints = editedScores[rowId].total;
            wasExcluded = editedScores[rowId].wasExcluded;
        } else {
            if (baseSnapshot) {
                originalEarned = typeof baseSnapshot.earned === "number" ? baseSnapshot.earned : originalEarned;
                totalPoints = typeof baseSnapshot.total === "number" ? baseSnapshot.total : totalPoints;
                wasExcluded = baseSnapshot.wasExcluded;
                currentText = (baseSnapshot.text || "").toUpperCase();
            }
            
            if (originalEarned === null || totalPoints === null) {
                
                const clonedCell = cell.cloneNode(true);
                const buttons = clonedCell.querySelectorAll("button");
                buttons.forEach((btn) => btn.remove());
                
                currentText = clonedCell.textContent
                    .replace(/\s+/g, " ")
                    .trim()
                    .toUpperCase();

                const classification = classifyScoreText(currentText);
                wasExcluded = classification.wasExcluded || isRowExcluded(row);
                if (classification.earned !== null) originalEarned = classification.earned;
                if (classification.total !== null) totalPoints = classification.total;
                
                if (originalEarned === null || totalPoints === null) {
                    let scoreMatch = currentText.match(/(\d+\.?\d*)\s*\/\s*(\d+\.?\d*)/);
                    
                    if (scoreMatch) {
                        originalEarned = parseFloat(scoreMatch[1]);
                        totalPoints = parseFloat(scoreMatch[2]);
                    } else {
                        const numbers = currentText.match(/(\d+\.?\d*)/g);
                        if (numbers && numbers.length >= 2) {
                            originalEarned = parseFloat(numbers[0]);
                            totalPoints = parseFloat(numbers[1]);
                        } else if (numbers && numbers.length === 1) {
                            if (currentText.includes("/")) {
                                originalEarned = 0;
                                totalPoints = parseFloat(numbers[0]);
                                wasExcluded = true;
                            } else {
                                originalEarned = parseFloat(numbers[0]);
                                totalPoints = parseFloat(numbers[0]);
                            }
                        }
                    }
                }
            }
            
            if (wasExcluded && (totalPoints === null || isNaN(totalPoints))) {
                const promptText = (baseSnapshot?.text || currentText || "").trim() || "this assignment";
                showInlinePrompt(
                    `"${promptText}" has no point value. Enter total points possible:`,
                    (userTotal) => {
                        if (userTotal === null || userTotal.trim() === "") return;
                        const parsedTotal = parseFloat(userTotal);
                        if (isNaN(parsedTotal) || parsedTotal <= 0) {
                            showToast("Invalid point value. Please enter a number greater than 0.", "error");
                            return;
                        }
                        continueOpenEditor(cell, rowId, row, originalEarned, parsedTotal, wasExcluded, baseSnapshot, classKey);
                    }
                );
                return;
            }

            if (originalEarned === null || totalPoints === null) {
                showToast("This assignment uses a special scoring format and cannot be edited directly.", "info");
                return;
            }

        } // End of else block (first time editing)

        continueOpenEditor(cell, rowId, row, originalEarned, totalPoints, wasExcluded, baseSnapshot, classKey);

    } catch (error) {
        showToast("Error opening editor: " + error.message, "error");
    }
}

/**
 * Continuation of openScoreEditor after total points are resolved.
 * Extracted to support async inline prompt for excluded assignments.
 */
function continueOpenEditor(cell, rowId, row, originalEarned, totalPoints, wasExcluded, baseSnapshot, classKey) {
    try {
        // Store original if not already edited (only on first edit)
        const originalCellHTML = baseSnapshot?.html ?? cell.innerHTML;
        const originalCellText = baseSnapshot?.text ?? cell.textContent.trim();
        
        if (!editedScores[rowId]) {
            // Store category at edit time so we don't need the DOM row later
            const catCell = getCell(row, 'category');
            let storedCategory = catCell ? catCell.textContent.trim() : "";
            if (!storedCategory) {
                const aCell = getCell(row, 'assignment');
                if (aCell && aCell.hasAttribute('data-assignment-info')) {
                    try { storedCategory = JSON.parse(aCell.getAttribute('data-assignment-info')).category || ""; } catch (_) {}
                }
            }
            // Last resort: scan row cells for text matching a known weighted category
            if (!storedCategory && mode === "weighted") {
                const knownCategories = extractCategories().map(c => c.toLowerCase());
                const cells = row.querySelectorAll("td");
                for (const td of cells) {
                    const txt = td.textContent.trim().toLowerCase();
                    if (txt && knownCategories.includes(txt)) {
                        storedCategory = td.textContent.trim();
                        break;
                    }
                }
            }
            editedScores[rowId] = {
                originalHTML: originalCellHTML,
                original: originalCellText || `${originalEarned} / ${totalPoints}`,
                originalEarned: parseFloat(originalEarned),
                total: parseFloat(totalPoints),
                row: row,
                wasExcluded: wasExcluded,
                classKey: classKey,
                category: storedCategory
            };
        } else if (!editedScores[rowId].classKey) {
            editedScores[rowId].classKey = classKey;
        }

        // Store original cell height to prevent expansion
        const originalHeight = cell.offsetHeight;
        
        // COMPLETELY CLEAR the cell but maintain size - LEFT ALIGNED
        cell.innerHTML = "";
        cell.style.cssText = getEditorCellCSS(originalHeight);

        // Create LEFT-ALIGNED container
        const container = document.createElement("div");
        container.style.cssText = getFlexContainerCSS();
        
        // Create input field (text type so "x" can be typed to exclude)
        const input = document.createElement("input");
        input.type = "text";
        input.inputMode = "decimal";
        input.value = originalEarned;
        input.placeholder = "x";
        input.style.cssText = `
            width: 45px;
            padding: 3px 5px;
            font-size: 13px;
            font-weight: bold;
            border: 2px solid #2a7fdc;
            border-radius: 3px;
            background: #ffffff;
            color: #0a2540;
            text-align: center;
            box-shadow: 0 1px 4px rgba(42, 127, 220, 0.3);
            outline: none;
            height: 24px;
            line-height: 1;
            box-sizing: border-box;
        `;
        
        // Compact slash and total
        const slash = document.createElement("span");
        slash.textContent = "/";
        slash.style.cssText = "font-weight: bold; font-size: 13px; line-height: 1;";
        
        const totalSpan = document.createElement("span");
        totalSpan.textContent = totalPoints;
        totalSpan.style.cssText = "font-weight: bold; font-size: 13px; line-height: 1;";
        
        // Exclude button
        const excludeBtn = document.createElement("button");
        excludeBtn.textContent = "X";
        excludeBtn.title = "Exclude this assignment";
        excludeBtn.style.cssText = `
            background: #6c757d;
            color: white;
            border: none;
            border-radius: 3px;
            padding: 0 4px;
            margin-left: 2px;
            cursor: pointer;
            font-size: 10px;
            font-weight: bold;
            height: 18px;
            line-height: 1;
        `;
        excludeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            cell._fgsSkipBlurSave = true;
            input.remove();
            delete cell._fgsSkipBlurSave;
            saveScoreEdit(cell, rowId, "x", totalPoints);
        });

        // Build the structure
        container.appendChild(input);
        container.appendChild(slash);
        container.appendChild(totalSpan);
        container.appendChild(excludeBtn);
        cell.appendChild(container);

        // Focus and select
        setTimeout(() => {
            input.focus();
            input.select();
        }, 10);

        // Save once, on Enter or blur (skip if cell is being re-opened).
        // Enter saves directly: on some Windows setups blur after Enter never reached the save.
        let done = false;
        const save = () => {
            if (done || cell._fgsSkipBlurSave) return;
            done = true;
            saveScoreEdit(cell, rowId, input.value, totalPoints);
        };
        input.addEventListener("blur", save);

        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                save();
            } else if (e.key === "Escape") {
                e.preventDefault();
                done = true;
                restoreOriginalScore(cell, rowId);
            }
        });
        

    } catch (error) {
        showToast("Error opening editor: " + error.message, "error");
    }
}

/**
 * Returns modified scores with proper total points for excluded assignments
 * Now correctly adds denominator when editing NG/Z/X/asterisk assignments
 */
function getModifiedScores() {
    try {
        const modifications = [];
        const cachedCategories = mode === "weighted" ? extractCategories().map(c => c.toLowerCase()) : [];

        Object.keys(editedScores).forEach(rowId => {
            const editData = editedScores[rowId];
            if (!editData.modified) return;

            // Use stored category first (captured at edit time), DOM as fallback
            let category = editData.category || "";
            if (!category) {
                const row = editData.row && editData.row.parentNode ? editData.row : document.querySelector(`[data-original-row-id="${rowId}"]`);
                if (row) {
                    const categoryCell = getCell(row, 'category');
                    category = categoryCell ? categoryCell.textContent.trim() : "";
                    if (!category) {
                        const assignmentCell = getCell(row, 'assignment');
                        if (assignmentCell && assignmentCell.hasAttribute('data-assignment-info')) {
                            try { category = JSON.parse(assignmentCell.getAttribute('data-assignment-info')).category || ""; } catch (_) {}
                        }
                    }
                    // Last resort: scan all <td> cells for text matching a known weighted category
                    if (!category && cachedCategories.length > 0) {
                        const cells = row.querySelectorAll("td");
                        for (const td of cells) {
                            const txt = td.textContent.trim().toLowerCase();
                            if (txt && cachedCategories.includes(txt)) {
                                category = td.textContent.trim();
                                break;
                            }
                        }
                    }
                }
            }
            
            // Parse original values
            const originalEarnedRaw = typeof editData.originalEarned === "number"
                ? editData.originalEarned
                : parseFloat(editData.originalEarned);
            const originalTotalRaw = typeof editData.total === "number"
                ? editData.total
                : parseFloat(editData.total);
            
            // Parse modified values
            const modifiedEarnedRaw = typeof editData.modifiedEarned === "number"
                ? editData.modifiedEarned
                : parseFloat(editData.modifiedEarned);
            const modifiedTotalRaw = typeof editData.modifiedTotal === "number"
                ? editData.modifiedTotal
                : parseFloat(editData.modifiedTotal ?? originalTotalRaw);
            
            // Determine edit type
            const wasExcluded = editData.wasExcluded === true;
            const userExcluded = editData.userExcluded === true;

            // Original contributions: excluded rows counted as 0/0
            const originalEarned = wasExcluded
                ? 0
                : (Number.isFinite(originalEarnedRaw) ? originalEarnedRaw : 0);
            const originalTotal = wasExcluded
                ? 0
                : (Number.isFinite(originalTotalRaw) ? originalTotalRaw : 0);

            // Modified values: use entered values, fallback to originals
            let modifiedEarned = Number.isFinite(modifiedEarnedRaw) ? modifiedEarnedRaw : originalEarned;
            let modifiedTotal = Number.isFinite(modifiedTotalRaw) ? modifiedTotalRaw : originalTotalRaw;
            if (!Number.isFinite(modifiedTotal)) modifiedTotal = originalTotalRaw;

            // User-excluded: contributes nothing
            if (userExcluded) { modifiedEarned = 0; modifiedTotal = 0; }

            const mod = {
                originalEarned, originalTotal,
                modifiedEarned, modifiedTotal,
                category: normLabel(category),
                rowId, wasExcluded, userExcluded
            };
            modifications.push(mod);
        });
        
        return modifications;
    } catch (error) {
        logError(error);
        return [];
    }
}

/**
 * Saves the edited score and recalculates grades
 * Now properly preserves wasExcluded flag for excluded assignments
 */
function saveScoreEdit(cell, rowId, newEarned, totalPoints) {
    try {

        // Handle "x" input — user wants to exclude this assignment from grade calculation
        if (typeof newEarned === "string" && newEarned.trim().toLowerCase() === "x") {
            const totalNum = parseFloat(totalPoints);
            const editMeta = editedScores[rowId];
            if (editMeta) {
                editMeta.modified = "excluded";
                editMeta.modifiedEarned = 0;
                editMeta.modifiedTotal = 0;
                editMeta.userExcluded = true;
                if (!editMeta.classKey) {
                    editMeta.classKey = getCurrentClassKey();
                }
            }
            buildExcludedScoreCellUI(cell, totalNum, rowId);

            // Clear percentage and letter grade cells
            const row = editMeta && editMeta.row && editMeta.row.parentNode ? editMeta.row : document.querySelector(`[data-original-row-id="${rowId}"]`);
            const percentCell = getCell(row, 'percent');
            if (percentCell) {
                if (!percentCell.getAttribute("data-original-percent-html")) {
                    percentCell.setAttribute("data-original-percent-html", percentCell.innerHTML);
                    percentCell.setAttribute("data-original-percent-text", percentCell.textContent.trim());
                }
                percentCell.textContent = "";
                const excSpan = document.createElement("span");
                excSpan.textContent = "Excluded";
                excSpan.style.cssText = "color:#6c757d;font-style:italic;font-size:12px;";
                percentCell.appendChild(excSpan);
                percentCell.setAttribute("data-percent-modified", "true");
            }
            const letterCell = getCell(row, 'grade');
            if (letterCell) {
                if (!letterCell.getAttribute("data-original-letter-html")) {
                    letterCell.setAttribute("data-original-letter-html", letterCell.innerHTML);
                    letterCell.setAttribute("data-original-letter-text", letterCell.textContent.trim());
                }
                letterCell.textContent = "";
                const dashSpan = document.createElement("span");
                dashSpan.textContent = "--";
                dashSpan.style.cssText = "color:#6c757d;font-style:italic;font-size:12px;";
                letterCell.appendChild(dashSpan);
                letterCell.setAttribute("data-letter-modified", "true");
            }

            const classKey = getCurrentClassKey();
            recordEditAction(rowId, classKey);
            debouncedCalculate();
            return;
        }

        // Handle empty string - treat as 0 for NG grades
        let earnedValue = newEarned;
        if (earnedValue === "" || earnedValue === null || earnedValue === undefined) {
            // Check if this was originally an excluded grade (NG, X, etc.)
            const editMeta = editedScores[rowId];
            if (editMeta && editMeta.wasExcluded) {
                // For excluded grades, empty string means user wants 0
                earnedValue = "0";
            } else {
                showToast("Please enter a number for the earned points (or 0 for no points earned).", "error");
                restoreOriginalScore(cell, rowId);
                return;
            }
        }

        const earnedNum = parseFloat(earnedValue);
        const totalNum = parseFloat(totalPoints);

        // Explicitly allow 0 as a valid value
        if (isNaN(earnedNum) || earnedNum < 0) {
            showToast("Please enter a valid number (0 or greater), or 'x' to exclude.", "error");
            restoreOriginalScore(cell, rowId);
            return;
        }

        const editMeta = editedScores[rowId];
        if (editMeta) {
            // Clear userExcluded if previously excluded and now entering a number
            if (editMeta.userExcluded) {
                editMeta.userExcluded = false;
            }
            if (checkAndRestoreOriginal(editMeta, earnedNum, totalNum, cell, rowId)) return;
        }

        // Preserve wasExcluded flag when updating!
        if (editMeta) {
            editMeta.modified = `${earnedNum}/${totalNum}`;
            editMeta.modifiedEarned = earnedNum;
            editMeta.modifiedTotal = totalNum;
            if (!editMeta.classKey) {
                editMeta.classKey = getCurrentClassKey();
            }

            // DO NOT update data-assignment-info - it should always contain ORIGINAL values
            // The modified values are tracked in editedScores[rowId].modifiedEarned/modifiedTotal
            // Updating data-assignment-info corrupts the original data, causing denominator bugs
            // when snapshots are recaptured after clearing or class changes
        }

        buildModifiedScoreCellUI(cell, earnedNum, totalNum, rowId);

        // Update the percentage cell as well
        const row = editMeta.row && editMeta.row.parentNode ? editMeta.row : document.querySelector(`[data-original-row-id="${rowId}"]`);
        const percentCell = getCell(row, 'percent');
        if (percentCell && totalNum > 0) {
            const calculatedPercent = (earnedNum / totalNum) * 100;
            updatePercentageCell(percentCell, calculatedPercent, rowId);
        } else if (percentCell && totalNum === 0) {
            percentCell.innerHTML = "";
            percentCell.style.cssText = "";
        }

        // Update the letter grade cell as well
        const letterCell = getCell(row, 'grade');
        if (letterCell && totalNum > 0) {
            const calculatedPercent = (earnedNum / totalNum) * 100;
            const letterGrade = getLetterGrade(Math.round(calculatedPercent));
            updateLetterGradeCell(letterCell, letterGrade, rowId);
        } else if (letterCell && totalNum === 0) {
            letterCell.innerHTML = "";
            letterCell.style.cssText = "";
        }

        const classKey = getCurrentClassKey();
        recordEditAction(rowId, classKey);

        // Recalculate grades with debouncing
        debouncedCalculate();

    } catch (error) {
        logError(error);
        restoreOriginalScore(cell, rowId);
    }
}

/**
 * HELPER: Format number intelligently - show decimals only when needed
 */
function formatNumber(value, decimals = 2) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '0';
    if (Number.isInteger(value)) {
        return value.toString();
    } else {
        // Has decimals - show up to specified decimal places, but remove trailing zeros
        return parseFloat(value.toFixed(decimals)).toString();
    }
}

/**
 * Checks if new earned/total values match the original and restores cells if so.
 * Returns true if values matched original (restoration was performed), false otherwise.
 */
function checkAndRestoreOriginal(editMeta, earnedPoints, totalPoints, scoreCell, rowId) {
    const originalEarnedVal = Number(editMeta.originalEarned);
    const originalTotalVal = Number(editMeta.total);
    const sameEarned = nearlyEqual(originalEarnedVal, earnedPoints);
    const comparisonTotal = Number.isFinite(originalTotalVal) ? originalTotalVal : originalEarnedVal;
    const sameTotal = nearlyEqual(comparisonTotal, totalPoints);

    if (sameEarned && sameTotal && !editMeta.wasExcluded) {
        applySnapshotToCell(scoreCell, { html: editMeta.originalHTML, text: editMeta.original });

        const row = editMeta.row && editMeta.row.parentNode ? editMeta.row : scoreCell.closest("tr");
        if (row) {
            const percentCell = getCell(row, 'percent');
            if (percentCell) {
                restoreOriginalPercentage(percentCell, rowId);
                percentCell.removeAttribute("data-original-percent-html");
                percentCell.removeAttribute("data-original-percent-text");
            }

            const letterCell = getCell(row, 'grade');
            if (letterCell) {
                restoreOriginalLetterGrade(letterCell, rowId);
                letterCell.removeAttribute("data-original-letter-html");
                letterCell.removeAttribute("data-original-letter-text");
            }
        }

        const wasEdited = editMeta.modified !== undefined;
        delete editedScores[rowId];
        if (wasEdited) recordEditAction(rowId, editMeta.classKey || getCurrentClassKey());
        debouncedCalculate();
        return true;
    }

    // Check if value matches current modified value (editor re-opened but nothing changed)
    // (not after an exclusion: excluded rows store 0/0, so "0" would look unchanged)
    if (editMeta.modifiedEarned !== undefined && editMeta.modified !== "excluded") {
        const sameAsModified = nearlyEqual(Number(editMeta.modifiedEarned), earnedPoints) &&
                               nearlyEqual(Number(editMeta.modifiedTotal || editMeta.total), totalPoints);
        if (sameAsModified) {
            buildModifiedScoreCellUI(scoreCell, earnedPoints, totalPoints, rowId);
            return true;
        }
    }

    return false;
}

/**
 * Builds the red-highlighted modified score cell display with pencil icon.
 * Sets up the cell with earned/total in red and a reset button.
 */
function buildModifiedScoreCellUI(scoreCell, earnedNum, totalNum, rowId) {
    const originalHeight = scoreCell.offsetHeight;
    scoreCell.innerHTML = "";
    scoreCell.style.cssText = getEditorCellCSS(originalHeight) + ' cursor: pointer;';
    scoreCell.title = "Click to edit | Right-click to reset (Modified)";
    scoreCell.setAttribute("data-score-modified", "true");

    const container = document.createElement("div");
    container.style.cssText = getFlexContainerCSS();

    const earnedSpan = document.createElement("span");
    earnedSpan.textContent = formatNumber(earnedNum);
    earnedSpan.style.cssText = "color: #dc3545; font-weight: bold; font-size: 13px;";

    const slash = document.createElement("span");
    slash.textContent = "/";
    slash.style.cssText = "font-size: 13px;";

    const totalSpan = document.createElement("span");
    totalSpan.textContent = formatNumber(totalNum);
    totalSpan.style.cssText = "font-size: 13px;";

    const resetBtn = document.createElement("button");
    resetBtn.textContent = "\u21ba";
    resetBtn.title = "Reset to original";
    resetBtn.style.cssText = `
        background: #dc3545;
        color: white;
        border: none;
        border-radius: 3px;
        padding: 0 3px;
        margin-left: 4px;
        cursor: pointer;
        font-size: 11px;
        font-weight: bold;
        height: 18px;
        line-height: 1;
    `;
    resetBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        resetSingleScore(rowId, scoreCell);
    });

    container.appendChild(earnedSpan);
    container.appendChild(slash);
    container.appendChild(totalSpan);
    container.appendChild(resetBtn);
    scoreCell.appendChild(container);
}

/**
 * Builds the UI for a user-excluded score cell.
 * Shows "X / total" in grey with a reset button.
 */
function buildExcludedScoreCellUI(scoreCell, totalNum, rowId) {
	const originalHeight = scoreCell.offsetHeight;
	scoreCell.textContent = "";
	scoreCell.style.cssText = getEditorCellCSS(originalHeight) + ' cursor: pointer;';
	scoreCell.title = "Click to edit | Right-click to reset (Excluded)";
	scoreCell.setAttribute("data-score-modified", "true");

	const container = document.createElement("div");
	container.style.cssText = getFlexContainerCSS();

	const xSpan = document.createElement("span");
	xSpan.textContent = "X";
	xSpan.style.cssText = "color: #6c757d; font-weight: bold; font-size: 13px; font-style: italic;";

	const slash = document.createElement("span");
	slash.textContent = "/";
	slash.style.cssText = "font-size: 13px; color: #6c757d;";

	const totalSpan = document.createElement("span");
	totalSpan.textContent = formatNumber(totalNum);
	totalSpan.style.cssText = "font-size: 13px; color: #6c757d;";

	const resetBtn = document.createElement("button");
	resetBtn.textContent = "\u21ba";
	resetBtn.title = "Reset to original";
	resetBtn.style.cssText = `
		background: #6c757d;
		color: white;
		border: none;
		border-radius: 3px;
		padding: 0 3px;
		margin-left: 4px;
		cursor: pointer;
		font-size: 11px;
		font-weight: bold;
		height: 18px;
		line-height: 1;
	`;
	resetBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		resetSingleScore(rowId, scoreCell);
	});

	container.appendChild(xSpan);
	container.appendChild(slash);
	container.appendChild(totalSpan);
	container.appendChild(resetBtn);
	scoreCell.appendChild(container);
}

/**
 * Records a score edit action: clears redo history for the class and pushes to edit/action history.
 */
function recordEditAction(rowId, classKey) {
    scoreRedoHistory = scoreRedoHistory.filter(r => r.classKey !== classKey);
    actionRedoHistory = actionRedoHistory.filter(a => a.classKey !== classKey);

    const editTimestamp = Date.now();
    scoreEditHistory.push({
        rowId,
        classKey,
        action: 'edit',
        timestamp: editTimestamp,
        state: editedScores[rowId]?.modified !== undefined ? { ...editedScores[rowId] } : null
    });
    actionHistory.push({ type: 'scoreEdit', classKey, rowId, timestamp: editTimestamp });
}

/**
 * Updates the percentage cell display with red highlighting
 */
function updatePercentageCell(percentCell, percentValue, rowId) {
    try {
        // Store original HTML and text if not already stored
        if (!percentCell.getAttribute("data-original-percent-html")) {
            percentCell.setAttribute("data-original-percent-html", percentCell.innerHTML);
            percentCell.setAttribute("data-original-percent-text", percentCell.textContent.trim());
        }
        if (!percentCell.getAttribute("data-original-percent")) {
            const originalText = percentCell.textContent.trim();
            percentCell.setAttribute("data-original-percent", originalText);
        }

        // Clear and update the percentage cell
        const originalHeight = percentCell.offsetHeight;
        percentCell.innerHTML = "";
        percentCell.style.cssText = getEditorCellCSS(originalHeight) + ' cursor: pointer;';
        percentCell.title = "Click to edit | Right-click to reset (Modified)";
        percentCell.setAttribute("data-percent-modified", "true");

        // Create container for red percentage
        const container = document.createElement("div");
        container.style.cssText = getFlexContainerCSS();

        // Red percentage text - format intelligently (no .00 for integers)
        const percentSpan = document.createElement("span");
        percentSpan.textContent = `${formatNumber(percentValue)}%`;
        percentSpan.style.cssText = "color: #dc3545; font-weight: bold; font-size: 13px;";

        // Small reset button
        const resetBtn = document.createElement("button");
        resetBtn.textContent = "↺";
        resetBtn.title = "Reset to original";
        resetBtn.style.cssText = `
            background: #dc3545;
            color: white;
            border: none;
            border-radius: 3px;
            padding: 0 3px;
            margin-left: 4px;
            cursor: pointer;
            font-size: 11px;
            font-weight: bold;
            height: 18px;
            line-height: 1;
        `;
        resetBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            resetSingleScore(rowId, null);
        });

        container.appendChild(percentSpan);
        container.appendChild(resetBtn);
        percentCell.appendChild(container);

    } catch (error) {
        logError(error);
    }
}

/**
 * Opens an editor for the percentage cell
 */
function openPercentageEditor(percentCell, scoreCell, rowId, row) {
    try {

        // IMPORTANT: Store the original HTML and text BEFORE any changes
        if (!percentCell.getAttribute("data-original-percent-html")) {
            percentCell.setAttribute("data-original-percent-html", percentCell.innerHTML);
            percentCell.setAttribute("data-original-percent-text", percentCell.textContent.trim());
        }

        // IMPORTANT: Store original letter grade HTML if not already stored
        const letterCell = getCell(row, 'grade');
        if (letterCell && !letterCell.getAttribute("data-original-letter-html")) {
            letterCell.setAttribute("data-original-letter-html", letterCell.innerHTML);
            letterCell.setAttribute("data-original-letter-text", letterCell.textContent.trim());
        }

        // Clear any existing editor to prevent glitch on re-click
        percentCell._fgsSkipBlurSave = true;
        const existingInputs = percentCell.querySelectorAll("input");
        if (existingInputs.length > 0) {
            existingInputs.forEach(input => input.remove());
        }
        delete percentCell._fgsSkipBlurSave;

        // Get current percentage value
        let currentPercent = 0;
        const percentText = percentCell.textContent.trim().replace('%', '');
        currentPercent = parseFloat(percentText);

        if (isNaN(currentPercent)) {
            currentPercent = 0;
        }

        // Store original height
        const originalHeight = percentCell.offsetHeight;

        // Clear cell
        percentCell.innerHTML = "";
        percentCell.style.cssText = getEditorCellCSS(originalHeight);

        // Create container
        const container = document.createElement("div");
        container.style.cssText = getFlexContainerCSS();

        // Create input field
        const input = document.createElement("input");
        input.type = "text";
        input.value = currentPercent;
        input.style.cssText = `
            width: 60px;
            padding: 3px 5px;
            font-size: 13px;
            font-weight: bold;
            border: 2px solid #2a7fdc;
            border-radius: 3px;
            background: #ffffff;
            color: #0a2540;
            text-align: center;
            box-shadow: 0 1px 4px rgba(42, 127, 220, 0.3);
            outline: none;
            height: 24px;
            line-height: 1;
            box-sizing: border-box;
        `;

        // Add % symbol
        const percentSymbol = document.createElement("span");
        percentSymbol.textContent = "%";
        percentSymbol.style.cssText = "font-weight: bold; font-size: 13px; line-height: 1;";

        container.appendChild(input);
        container.appendChild(percentSymbol);
        percentCell.appendChild(container);

        // Focus and select
        setTimeout(() => {
            input.focus();
            input.select();
        }, 10);

        // Save once, on Enter or blur (skip if cell is being re-opened).
        // Enter saves directly: on some Windows setups blur after Enter never reached the save.
        let done = false;
        const save = () => {
            if (done || percentCell._fgsSkipBlurSave) return;
            done = true;
            savePercentageEdit(percentCell, scoreCell, rowId, input.value, row);
        };
        input.addEventListener("blur", save);

        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                save();
            } else if (e.key === "Escape") {
                e.preventDefault();
                done = true;
                restoreOriginalPercentage(percentCell, rowId);
            }
        });


    } catch (error) {
        showToast("Error opening percentage editor: " + error.message, "error");
    }
}

/**
 * Saves the percentage edit and calculates corresponding points
 */
function savePercentageEdit(percentCell, scoreCell, rowId, percentInput, row) {
    try {

        // Parse percentage input (allow with or without % symbol)
        let percentValue = percentInput.toString().trim().replace('%', '');
        percentValue = parseFloat(percentValue);

        if (isNaN(percentValue) || percentValue < 0 || percentValue > 100) {
            showToast("Please enter a valid percentage between 0 and 100.", "error");
            restoreOriginalPercentage(percentCell, rowId);
            return;
        }

        // Get total points from the score cell
        const editMeta = editedScores[rowId];
        let totalPoints = null;

        if (editMeta && editMeta.total) {
            totalPoints = parseFloat(editMeta.total);
        } else {
            // Parse from score cell
            const scoreText = scoreCell.textContent.trim();
            const scoreMatch = scoreText.match(/\/\s*(\d+\.?\d*)/);
            if (scoreMatch) {
                totalPoints = parseFloat(scoreMatch[1]);
            }
        }

        if (!totalPoints || isNaN(totalPoints)) {
            showToast("Cannot determine total points for this assignment.", "warning");
            restoreOriginalPercentage(percentCell, rowId);
            return;
        }

        if (totalPoints === 0) {
            showToast("Cannot edit percentage for an assignment worth 0 points.", "warning");
            restoreOriginalPercentage(percentCell, rowId);
            return;
        }

        // Calculate earned points from percentage (no rounding)
        const earnedPoints = (percentValue / 100) * totalPoints;

        // Update or create edit metadata
        if (!editMeta) {
            // First time editing - capture original
            const baseSnapshot = captureOriginalScoreSnapshot(row, scoreCell, rowId);
            const classKey = getCurrentClassKey();

            editedScores[rowId] = {
                originalHTML: baseSnapshot?.html ?? scoreCell.innerHTML,
                original: baseSnapshot?.text ?? scoreCell.textContent.trim(),
                originalEarned: baseSnapshot?.earned ?? 0,
                total: totalPoints,
                row: row,
                wasExcluded: baseSnapshot?.wasExcluded ?? false,
                classKey: classKey
            };
        }

        // Check if values match original - if so, restore to original state
        if (editMeta) {
            if (checkAndRestoreOriginal(editMeta, earnedPoints, totalPoints, scoreCell, rowId)) return;
        }

        // Update the modification
        editedScores[rowId].modified = `${earnedPoints}/${totalPoints}`;
        editedScores[rowId].modifiedEarned = earnedPoints;
        editedScores[rowId].modifiedTotal = totalPoints;

        buildModifiedScoreCellUI(scoreCell, earnedPoints, totalPoints, rowId);

        // Update percentage cell with red highlighting
        updatePercentageCell(percentCell, percentValue, rowId);

        // Update the letter grade cell as well
        const letterCell = getCell(row, 'grade');
        if (letterCell) {
            const letterGrade = getLetterGrade(Math.round(percentValue));
            updateLetterGradeCell(letterCell, letterGrade, rowId);
        }

        const classKey = getCurrentClassKey();
        recordEditAction(rowId, classKey);

        // Recalculate grades
        debouncedCalculate();

    } catch (error) {
        logError(error);
        restoreOriginalPercentage(percentCell, rowId);
    }
}

/**
 * Restores the original percentage display
 */
function restoreOriginalPercentage(percentCell, rowId) {
    try {
        // Use stored original HTML if available
        const originalHTML = percentCell.getAttribute("data-original-percent-html");
        const originalText = percentCell.getAttribute("data-original-percent-text");

        if (originalHTML) {
            // Restore the complete original HTML structure
            percentCell.innerHTML = originalHTML;
            percentCell.removeAttribute("data-percent-modified");
            percentCell.removeAttribute("data-original-percent");
            percentCell.style.cssText = "";
        } else {
            // No stored HTML - cell was likely never modified or row was recreated
            // Just clean up any modification markers
            percentCell.removeAttribute("data-percent-modified");
            percentCell.removeAttribute("data-original-percent");
            percentCell.style.cssText = "";
        }
    } catch (error) {
        logError(error);
    }
}

/**
 * Opens letter grade editor for user input
 */
function openLetterGradeEditor(letterCell, scoreCell, percentCell, rowId, row) {
    try {

        // IMPORTANT: Store the original HTML and text BEFORE any changes
        if (!letterCell.getAttribute("data-original-letter-html")) {
            letterCell.setAttribute("data-original-letter-html", letterCell.innerHTML);
            letterCell.setAttribute("data-original-letter-text", letterCell.textContent.trim());
        }

        // IMPORTANT: Store original percentage HTML if not already stored
        if (percentCell && !percentCell.getAttribute("data-original-percent-html")) {
            percentCell.setAttribute("data-original-percent-html", percentCell.innerHTML);
            percentCell.setAttribute("data-original-percent-text", percentCell.textContent.trim());
        }

        // Clear any existing editor to prevent glitch on re-click
        letterCell._fgsSkipBlurSave = true;
        const existingLetterInputs = letterCell.querySelectorAll("input");
        if (existingLetterInputs.length > 0) {
            existingLetterInputs.forEach(inp => inp.remove());
        }
        delete letterCell._fgsSkipBlurSave;

        // Get current letter grade value
        let currentLetter = letterCell.textContent.trim();

        // Store original height
        const originalHeight = letterCell.offsetHeight;

        // Clear cell
        letterCell.innerHTML = "";
        letterCell.style.cssText = getEditorCellCSS(originalHeight);

        // Create container
        const container = document.createElement("div");
        container.style.cssText = getFlexContainerCSS();

        // Create input field
        const input = document.createElement("input");
        input.type = "text";
        input.value = currentLetter;
        input.placeholder = "A, B+, C-, etc.";
        input.style.cssText = `
            width: 50px;
            padding: 3px 5px;
            font-size: 13px;
            font-weight: bold;
            border: 2px solid #2a7fdc;
            border-radius: 3px;
            background: #ffffff;
            color: #0a2540;
            text-align: center;
            box-shadow: 0 1px 4px rgba(42, 127, 220, 0.3);
            outline: none;
            height: 24px;
            line-height: 1;
            box-sizing: border-box;
            text-transform: uppercase;
        `;

        container.appendChild(input);
        letterCell.appendChild(container);

        // Focus and select
        setTimeout(() => {
            input.focus();
            input.select();
        }, 10);

        // Save once, on Enter or blur (skip if cell is being re-opened).
        // Enter saves directly: on some Windows setups blur after Enter never reached the save.
        let done = false;
        const save = () => {
            if (done || letterCell._fgsSkipBlurSave) return;
            done = true;
            saveLetterGradeEdit(letterCell, scoreCell, percentCell, rowId, input.value, row);
        };
        input.addEventListener("blur", save);

        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                save();
            } else if (e.key === "Escape") {
                e.preventDefault();
                done = true;
                restoreOriginalLetterGrade(letterCell, rowId);
            }
        });


    } catch (error) {
        showToast("Error opening letter grade editor: " + error.message, "error");
    }
}

/**
 * Saves the letter grade edit and calculates corresponding points and percentage
 */
function saveLetterGradeEdit(letterCell, scoreCell, percentCell, rowId, letterInput, row) {
    try {

        // Parse and validate letter grade input
        let letterValue = letterInput.toString().trim().toUpperCase();

        // Remove any spaces or extra characters
        letterValue = letterValue.replace(/\s+/g, '');

        // Validate letter grade format (A, A+, A-, B, B+, B-, etc.)
        const validGrades = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F'];
        if (!validGrades.includes(letterValue)) {
            showToast("Please enter a valid letter grade (A, A+, A-, B+, B, B-, C+, C, C-, D+, D, D-, or F).", "error");
            restoreOriginalLetterGrade(letterCell, rowId);
            return;
        }

        // Convert letter grade to percentage (using midpoint of range)
        let percentValue;
        switch(letterValue) {
            case 'A+': percentValue = 97; break;  // 95-100
            case 'A':  percentValue = 93; break;  // 90-94
            case 'A-': percentValue = 90; break;  // 90 (lower end)
            case 'B+': percentValue = 87; break;  // 85-89
            case 'B':  percentValue = 83; break;  // 80-84
            case 'B-': percentValue = 80; break;  // 80 (lower end)
            case 'C+': percentValue = 77; break;  // 75-79
            case 'C':  percentValue = 73; break;  // 70-74
            case 'C-': percentValue = 70; break;  // 70 (lower end)
            case 'D+': percentValue = 67; break;  // 65-69
            case 'D':  percentValue = 63; break;  // 60-64
            case 'D-': percentValue = 60; break;  // 60 (lower end)
            case 'F':  percentValue = 50; break;  // 0-59 (using 50 as midpoint)
            default:   percentValue = 93; break;  // Default to A
        }

        // Get total points from the score cell
        const editMeta = editedScores[rowId];
        let totalPoints = null;

        if (editMeta && editMeta.total) {
            totalPoints = parseFloat(editMeta.total);
        } else {
            // Parse from score cell
            const scoreText = scoreCell.textContent.trim();
            const scoreMatch = scoreText.match(/\/\s*(\d+\.?\d*)/);
            if (scoreMatch) {
                totalPoints = parseFloat(scoreMatch[1]);
            }
        }

        if (!totalPoints || isNaN(totalPoints)) {
            showToast("Cannot determine total points for this assignment.", "warning");
            restoreOriginalLetterGrade(letterCell, rowId);
            return;
        }

        if (totalPoints === 0) {
            showToast("Cannot edit letter grade for an assignment worth 0 points.", "warning");
            restoreOriginalLetterGrade(letterCell, rowId);
            return;
        }

        // Calculate earned points from percentage (no rounding)
        const earnedPoints = (percentValue / 100) * totalPoints;

        // Update or create edit metadata
        if (!editMeta) {
            // First time editing - capture original
            const baseSnapshot = captureOriginalScoreSnapshot(row, scoreCell, rowId);
            const classKey = getCurrentClassKey();

            editedScores[rowId] = {
                originalHTML: baseSnapshot?.html ?? scoreCell.innerHTML,
                original: baseSnapshot?.text ?? scoreCell.textContent.trim(),
                originalEarned: baseSnapshot?.earned ?? 0,
                total: totalPoints,
                row: row,
                wasExcluded: baseSnapshot?.wasExcluded ?? false,
                classKey: classKey
            };
        }

        // Check if values match original - if so, restore to original state
        if (editMeta) {
            if (checkAndRestoreOriginal(editMeta, earnedPoints, totalPoints, scoreCell, rowId)) return;
        }

        // Update the modification
        editedScores[rowId].modified = `${earnedPoints}/${totalPoints}`;
        editedScores[rowId].modifiedEarned = earnedPoints;
        editedScores[rowId].modifiedTotal = totalPoints;

        buildModifiedScoreCellUI(scoreCell, earnedPoints, totalPoints, rowId);

        // Update percentage cell with red highlighting
        updatePercentageCell(percentCell, percentValue, rowId);

        // Update letter grade cell with the new letter
        updateLetterGradeCell(letterCell, letterValue, rowId);

        const classKey = getCurrentClassKey();
        recordEditAction(rowId, classKey);

        // Recalculate grades
        debouncedCalculate();

    } catch (error) {
        logError(error);
        restoreOriginalLetterGrade(letterCell, rowId);
    }
}

/**
 * Updates letter grade cell display with highlighting
 */
function updateLetterGradeCell(letterCell, letterValue, rowId) {
    try {
        const originalHeight = letterCell.offsetHeight;
        letterCell.innerHTML = "";
        letterCell.style.cssText = getEditorCellCSS(originalHeight) + ' cursor: pointer;';
        letterCell.title = "Click to edit | Right-click to reset (Modified)";
        letterCell.setAttribute("data-letter-modified", "true");

        const container = document.createElement("div");
        container.style.cssText = getFlexContainerCSS();

        const letterSpan = document.createElement("span");
        letterSpan.textContent = letterValue;
        letterSpan.style.cssText = "color: #dc3545; font-weight: bold; font-size: 13px;";

        container.appendChild(letterSpan);
        letterCell.appendChild(container);

    } catch (error) {
        logError(error);
    }
}

/**
 * Restores the original letter grade display
 */
function restoreOriginalLetterGrade(letterCell, rowId) {
    try {
        // Use stored original HTML if available
        const originalHTML = letterCell.getAttribute("data-original-letter-html");
        const originalText = letterCell.getAttribute("data-original-letter-text");

        if (originalHTML) {
            // Restore the complete original HTML structure
            letterCell.innerHTML = originalHTML;
            letterCell.removeAttribute("data-letter-modified");
            letterCell.removeAttribute("data-original-letter");
            letterCell.style.cssText = "";
        } else {
            // No stored HTML - cell was likely never modified or row was recreated
            // Just clean up any modification markers
            letterCell.removeAttribute("data-letter-modified");
            letterCell.removeAttribute("data-original-letter");
            letterCell.style.cssText = "";
        }
    } catch (error) {
        logError(error);
    }
}

function restoreOriginalScore(cell, rowId) {
    try {
        
        let editData = editedScores[rowId];
        let snapshot = originalScoreSnapshots[rowId];
        
        if (!editData && !snapshot) {
            const rowElement = cell?.closest("tr") || document.querySelector(`[data-original-row-id="${rowId}"]`);
            const scoreCell = rowElement ? getCell(rowElement, 'points') : null;
            if (rowElement && scoreCell) {
                snapshot = captureOriginalScoreSnapshot(rowElement, scoreCell, rowId);
            }
        }

        if (!editData && !snapshot) {
            return;
        }

        const sourceData = editData
            ? { html: editData.originalHTML, text: editData.original }
            : snapshot;

        const rowElement = cell?.closest("tr") || editData?.row || document.querySelector(`[data-original-row-id="${rowId}"]`);
        const appliedSnapshot = sourceData || (rowElement ? captureOriginalScoreSnapshot(rowElement, getCell(rowElement, 'points') || cell, rowId) : null);
        
        applySnapshotToCell(cell, appliedSnapshot);

    } catch (error) {
        logError(error);
    }
}



function resetSingleScore(rowId, cellOverride = null, fromUndo = false) {
    try {
        
        let editData = editedScores[rowId];
        let snapshot = originalScoreSnapshots[rowId];
        
        let row = editData?.row || cellOverride?.closest?.("tr");
        if (!row && rowId) {
            row = document.querySelector(`[data-original-row-id="${rowId}"]`)
                || document.querySelector(`[data-fgs-row-id="${rowId}"]`);
        }

        let scoreCell = cellOverride || null;
        if (!scoreCell && row) {
            scoreCell = getCell(row, 'points');
        }

        if (!editData && !snapshot) {
            const probeRow = row || scoreCell?.closest?.("tr") || null;
            const probeCell = scoreCell || (probeRow ? getCell(probeRow, 'points') : null);
            if (probeRow && probeCell) {
                snapshot = captureOriginalScoreSnapshot(probeRow, probeCell, rowId);
            }
        }

        if (!editData && !snapshot) {
            return;
        }

        if (!scoreCell) {
            return;
        }

        const sourceData = editData
            ? { html: editData.originalHTML, text: editData.original }
            : snapshot;

        const appliedSnapshot = sourceData || (row ? captureOriginalScoreSnapshot(row, scoreCell, rowId) : null);
        if (!appliedSnapshot) {
            return;
        }

        applySnapshotToCell(scoreCell, appliedSnapshot);

        // Also restore the percentage cell and letter grade cell
        if (row) {
            const percentCell = getCell(row, 'percent');
            if (percentCell) {
                restoreOriginalPercentage(percentCell, rowId);
                percentCell.removeAttribute("data-original-percent-html");
                percentCell.removeAttribute("data-original-percent-text");
            }

            const letterCell = getCell(row, 'grade');
            if (letterCell) {
                restoreOriginalLetterGrade(letterCell, rowId);
                letterCell.removeAttribute("data-original-letter-html");
                letterCell.removeAttribute("data-original-letter-text");
            }
        }

        // Save to redo history so the user can re-apply the reverted edit
        if (!fromUndo && editData && editData.modifiedEarned !== undefined) {
            const classKey = editData.classKey || getCurrentClassKey();

            scoreRedoHistory.push({
                rowId,
                classKey,
                editData: {
                    modifiedEarned: editData.modifiedEarned,
                    modifiedTotal: editData.modifiedTotal,
                    originalEarned: editData.originalEarned,
                    total: editData.total,
                    wasExcluded: editData.wasExcluded,
                    userExcluded: editData.userExcluded,
                    originalHTML: editData.originalHTML,
                    original: editData.original,
                    category: editData.category
                },
                timestamp: Date.now()
            });

            // Move the matching action from actionHistory to actionRedoHistory
            const actionIdx = actionHistory.findLastIndex(a => a.classKey === classKey && a.type === 'scoreEdit' && a.rowId === rowId);
            if (actionIdx !== -1) {
                const action = actionHistory.splice(actionIdx, 1)[0];
                actionRedoHistory.push({ ...action });
            }
        }

        if (editData) {
            delete editedScores[rowId];
        }

        if (!fromUndo && scoreEditHistory.length > 0) {
            scoreEditHistory = scoreEditHistory.filter((entry) => entry.rowId !== rowId);
        }

        calculate();

    } catch (error) {
        logError(error);
    }
}

/**
 * Clears all score edits
 */
function clearAllScoreEdits() {
    try {
            
            Object.keys(editedScores).forEach(rowId => {
                    const editData = editedScores[rowId];
                    const row = editData.row && editData.row.parentNode ? editData.row : document.querySelector(`[data-original-row-id="${rowId}"]`);
                    const scoreCell = getCell(row, 'points');
                    const percentCell = getCell(row, 'percent');
                    const letterCell = getCell(row, 'grade');

                    if (scoreCell) {
                        const sourceData = editData.originalHTML
                            ? { html: editData.originalHTML, text: editData.original }
                            : originalScoreSnapshots[rowId];
                        const appliedSnapshot = sourceData || captureOriginalScoreSnapshot(row, scoreCell, rowId);
                        applySnapshotToCell(scoreCell, appliedSnapshot);
                    }

                    // Also restore percentage cell
                    if (percentCell) {
                        restoreOriginalPercentage(percentCell, rowId);
                        // Clean up stored attributes
                        percentCell.removeAttribute("data-original-percent-html");
                        percentCell.removeAttribute("data-original-percent-text");
                    }

                    // Also restore letter grade cell
                    if (letterCell) {
                        restoreOriginalLetterGrade(letterCell, rowId);
                        // Clean up stored attributes
                        letterCell.removeAttribute("data-original-letter-html");
                        letterCell.removeAttribute("data-original-letter-text");
                    }
            });

            editedScores = {};
            originalScoreSnapshots = {};
            scoreEditHistory = [];
            scoreRedoHistory = [];
            calculate();

    } catch (error) {
            logError(error);
    }
}

    
    /**
    * Undoes the last action (hypothetical or score edit) in chronological order
    * Uses unified actionHistory to determine what to undo next
    */
    function undo() {
        try {
                const classKey = getCurrentClassKey();

                // Find the last action for this class from the unified history
                const classActions = actionHistory.filter(a => a.classKey === classKey);
                if (classActions.length === 0) return;

                const lastAction = classActions[classActions.length - 1];

                // Remove from unified history
                const actionIdx = actionHistory.lastIndexOf(lastAction);
                if (actionIdx !== -1) actionHistory.splice(actionIdx, 1);

                // Push to unified redo history
                actionRedoHistory.push({ ...lastAction });

                if (lastAction.type === 'scoreEdit') {
                        // Undo the last score edit - use rowId from actionHistory for reliable matching
                        const targetRowId = lastAction.rowId;
                        const classScoreEdits = scoreEditHistory.filter(e => e.classKey === classKey && (!targetRowId || e.rowId === targetRowId));
                        const lastEdit = classScoreEdits[classScoreEdits.length - 1];

                        if (lastEdit) {
                                scoreRedoHistory.push({
                                        rowId: lastEdit.rowId,
                                        classKey: lastEdit.classKey,
                                        editData: lastEdit.state || null,
                                        timestamp: Date.now()
                                });
                                scoreEditHistory.splice(scoreEditHistory.indexOf(lastEdit), 1);

                                // Step back to this row's previous value (or its original if none)
                                const prev = scoreEditHistory.filter(e => e.rowId === lastEdit.rowId).pop();
                                if (prev?.state) {
                                        applyScoreEdit(lastEdit.rowId, prev.state);
                                } else {
                                        resetSingleScore(lastEdit.rowId, null, true);
                                }
                        }
                } else if (lastAction.type === 'deleteHypothetical') {
                        // Undo a deletion: re-add the deleted assignment
                        const deletedAssignment = lastAction.deletedAssignment;
                        if (deletedAssignment) {
                                hypotheticals.push(deletedAssignment);
                                addRow(deletedAssignment);
                                makeScoresEditable();
                                const row = hypoRow(deletedAssignment.uid);
                                const newRowId = row && getRowId(row);
                                const edits = lastAction.savedEdits || [];
                                if (newRowId && edits.length) {
                                        const oldRowId = lastAction.oldRowId;
                                        edits.forEach(e => { e.rowId = newRowId; scoreEditHistory.push(e); });
                                        [actionHistory, actionRedoHistory, scoreRedoHistory].forEach(list =>
                                                list.forEach(a => { if (a.rowId === oldRowId) a.rowId = newRowId; }));
                                        const last = edits[edits.length - 1];
                                        if (last.state) applyScoreEdit(newRowId, last.state, row);
                                }
                        }
                } else {
                        // Undo the last hypothetical assignment
                        const classHypotheticals = hypotheticals.filter((h) => h.classKey === classKey);
                        if (classHypotheticals.length === 0) return;

                        const lastAssignment = classHypotheticals.find(h => h.uid === lastAction.uid) || classHypotheticals[classHypotheticals.length - 1];

                        const redoEntry = { assignment: { ...lastAssignment }, classKey: classKey, nextRowColor: nextRowColor };

                        const globalIndex = hypotheticals.findIndex((h) => h === lastAssignment);
                        if (globalIndex !== -1) hypotheticals.splice(globalIndex, 1);

                        const hypotheticalRows = document.querySelectorAll('.hypothetical[data-class-id="' + currentClassId + '"]');
                        if (hypotheticalRows.length > 0) {
                                const removedRow = hypoRow(lastAssignment.uid) || hypotheticalRows[0];

                                const removedRowId = getRowId(removedRow);
                                if (removedRowId) {
                                        // Save any pending score redo entries for this row so redo can restore them
                                        const savedScoreRedos = scoreRedoHistory.filter(r => r.rowId === removedRowId);
                                        if (savedScoreRedos.length > 0) {
                                                redoEntry.savedScoreRedos = savedScoreRedos.map(r => ({ ...r, editData: r.editData && { ...r.editData } }));
                                        }
                                        // Also capture modified values into the assignment for redo
                                        if (editedScores[removedRowId]) {
                                                const edit = editedScores[removedRowId];
                                                if (Number.isFinite(edit.modifiedEarned)) redoEntry.assignment.earned = edit.modifiedEarned;
                                                if (Number.isFinite(edit.modifiedTotal)) redoEntry.assignment.total = edit.modifiedTotal;
                                        }

                                        scoreEditHistory = scoreEditHistory.filter(e => e.rowId !== removedRowId);
                                        scoreRedoHistory = scoreRedoHistory.filter(r => r.rowId !== removedRowId);
                                        if (editedScores[removedRowId]) {
                                                delete editedScores[removedRowId];
                                        }
                                }

                                removedRow.remove();
                                nextRowColor = getNextColorFromTable();
                        }

                        redoHistory.push(redoEntry);
                        if (hypotheticalCount > 1) hypotheticalCount--;
                }

                // Recalculate or clear
                const remaining = hypotheticals.filter((h) => h.classKey === classKey);
                const hasScoreEdits = hasActiveScoreEditsForClass(classKey);

                if (remaining.length > 0 || hasScoreEdits) {
                        calculate();
                        nextRowColor = getNextColorFromTable();
                } else {
                        clearDisplays();
                        if (mode === "weighted") {
                                restoreOriginalCategoryData();
                        }
                        nextRowColor = getNextColorFromTable();
                }
        } catch (error) {
                logError(error);
        }
    }
    
    /**
    * Redoes the last undone action in chronological order
    * Uses unified actionRedoHistory to determine what to redo next
    */
    function redo() {
        try {
                const classKey = getCurrentClassKey();

                // Find the last undone action for this class
                const classRedoActions = actionRedoHistory.filter(a => a.classKey === classKey);
                if (classRedoActions.length === 0) return;

                const lastAction = classRedoActions[classRedoActions.length - 1];

                // Remove from unified redo history
                const actionIdx = actionRedoHistory.lastIndexOf(lastAction);
                if (actionIdx !== -1) actionRedoHistory.splice(actionIdx, 1);

                // Push back to unified action history
                const entry = { ...lastAction, timestamp: Date.now() };
                actionHistory.push(entry);

                if (lastAction.type === 'scoreEdit') {
                        redoScoreEdit(classKey);
                } else if (lastAction.type === 'deleteHypothetical') {
                        redoDeleteHypothetical(entry);
                } else {
                        redoHypothetical(classKey);
                }

        } catch (error) {
                logError(error);
        }
    }

    /** Puts a stored edit state back on its row (cell UI + editedScores). Used by undo and redo. */
    function applyScoreEdit(rowId, data, row) {
                row = row || document.querySelector('[data-original-row-id="' + rowId + '"]')
                        || document.querySelector('[data-fgs-row-id="' + rowId + '"]');
                if (!row) return;
                const scoreCell = getCell(row, 'points');
                const percentCell = getCell(row, 'percent');
                if (!scoreCell) return;

                const isUserExcluded = data.userExcluded === true;
                editedScores[rowId] = {
                        originalHTML: data.originalHTML,
                        original: data.original,
                        originalEarned: data.originalEarned,
                        total: data.total,
                        modifiedEarned: data.modifiedEarned,
                        modifiedTotal: data.modifiedTotal,
                        wasExcluded: data.wasExcluded,
                        userExcluded: isUserExcluded,
                        modified: isUserExcluded ? "excluded" : data.modifiedEarned + '/' + data.modifiedTotal,
                        row: row,
                        classKey: data.classKey || getCurrentClassKey(),
                        category: data.category || ""
                };

                const earnedNum = data.modifiedEarned;
                const totalNum = data.modifiedTotal;

                if (isUserExcluded) {
                        buildExcludedScoreCellUI(scoreCell, data.total, rowId);
                        if (percentCell) {
                                percentCell.textContent = "";
                                const excSpan = document.createElement("span");
                                excSpan.textContent = "Excluded";
                                excSpan.style.cssText = "color:#6c757d;font-style:italic;font-size:12px;";
                                percentCell.appendChild(excSpan);
                                percentCell.setAttribute("data-percent-modified", "true");
                        }
                        const letterCell = getCell(row, 'grade');
                        if (letterCell) {
                                letterCell.textContent = "";
                                const dashSpan = document.createElement("span");
                                dashSpan.textContent = "--";
                                dashSpan.style.cssText = "color:#6c757d;font-style:italic;font-size:12px;";
                                letterCell.appendChild(dashSpan);
                                letterCell.setAttribute("data-letter-modified", "true");
                        }
                } else {
                        buildModifiedScoreCellUI(scoreCell, earnedNum, totalNum, rowId);

                        if (percentCell && totalNum > 0) {
                                const calculatedPercent = (earnedNum / totalNum) * 100;
                                updatePercentageCell(percentCell, calculatedPercent, rowId);
                        } else if (percentCell && totalNum === 0) {
                                while (percentCell.firstChild) percentCell.removeChild(percentCell.firstChild);
                                percentCell.style.cssText = "";
                        }
                        const letterCell = getCell(row, 'grade');
                        if (letterCell && totalNum > 0) {
                                updateLetterGradeCell(letterCell, getLetterGrade(Math.round((earnedNum / totalNum) * 100)), rowId);
                        }
                }

                calculate();
    }

    /** Redo a score edit (extracted for clarity) */
    function redoScoreEdit(classKey) {
                const classScoreRedos = scoreRedoHistory.filter(r => r.classKey === classKey);
                if (classScoreRedos.length === 0) return;

                const lastRedo = classScoreRedos[classScoreRedos.length - 1];

                const row = document.querySelector('[data-original-row-id="' + lastRedo.rowId + '"]')
                        || document.querySelector('[data-fgs-row-id="' + lastRedo.rowId + '"]');
                if (!row) {
                        const redoIndex = scoreRedoHistory.indexOf(lastRedo);
                        if (redoIndex !== -1) scoreRedoHistory.splice(redoIndex, 1);
                        return;
                }

                if (lastRedo.editData) {
                        applyScoreEdit(lastRedo.rowId, lastRedo.editData, row);
                } else {
                        resetSingleScore(lastRedo.rowId, null, true);
                }

                scoreEditHistory.push({
                        rowId: lastRedo.rowId,
                        classKey: lastRedo.classKey,
                        action: 'edit',
                        timestamp: Date.now(),
                        state: editedScores[lastRedo.rowId] ? { ...editedScores[lastRedo.rowId] } : null
                });

                const redoIndex = scoreRedoHistory.indexOf(lastRedo);
                if (redoIndex !== -1) scoreRedoHistory.splice(redoIndex, 1);

                calculate();
    }

    /** Redo a hypothetical addition (extracted for clarity) */
    function redoHypothetical(classKey) {
                const classRedos = redoHistory.filter(function(r) { return r.classKey === classKey; });
                if (classRedos.length === 0) return;

                const lastRedo = classRedos[classRedos.length - 1];
                redoHistory.splice(redoHistory.lastIndexOf(lastRedo), 1);

                hypotheticals.push(lastRedo.assignment);
                addRow(lastRedo.assignment);

                // Restore saved score redo entries with the new row ID
                if (lastRedo.savedScoreRedos && lastRedo.savedScoreRedos.length > 0) {
                        // The new row is the first child (addRow uses insertBefore firstChild)
                        const table = document.querySelector(".grades-grid.dataTable tbody");
                        const newRow = table ? table.querySelector("tr.hypothetical") : null;
                        const newRowId = newRow ? getRowId(newRow) : null;
                        if (newRowId) {
                                lastRedo.savedScoreRedos.forEach(savedRedo => {
                                        savedRedo.rowId = newRowId;
                                        scoreRedoHistory.push(savedRedo);
                                });
                                // Also restore corresponding actionRedoHistory entries for these score edits
                                lastRedo.savedScoreRedos.forEach(savedRedo => {
                                        actionRedoHistory.push({
                                                type: 'scoreEdit',
                                                classKey: classKey,
                                                rowId: newRowId,
                                                timestamp: Date.now()
                                        });
                                });
                        }
                }

                calculate();

                // Re-bind score editing listeners on the new row
                setTimeout(() => {
                        if (typeof makeScoresEditable === 'function') makeScoresEditable();
                }, 200);
    }

    /** Redo a delete-by-X (re-delete the assignment that was restored by undo) */
    function redoDeleteHypothetical(entry) {
                const uid = entry.deletedAssignment?.uid;
                const index = hypotheticals.findIndex(h => h.uid === uid);
                if (index !== -1) hypotheticals.splice(index, 1);
                const row = hypoRow(uid);
                if (row) {
                        entry.oldRowId = getRowId(row);
                        entry.savedEdits = takeRowEdits(entry.oldRowId);
                        row.remove();
                }
                nextRowColor = getNextColorFromTable();
                calculate();
    }


        /**
         * Clears all hypothetical assignments for the current class
         * Re-enables score editing after clearing so you don't have to reopen calculator
         */
        function clearAll() {
        try {

                const classKey = getCurrentClassKey();

                // Clear all score edits first (restores cells individually)
                clearAllScoreEdits();

                hypotheticals = hypotheticals.filter((h) => h.classKey !== classKey);
                redoHistory = redoHistory.filter((r) => r.classKey !== classKey);
                actionHistory = actionHistory.filter((a) => a.classKey !== classKey);
                actionRedoHistory = actionRedoHistory.filter((a) => a.classKey !== classKey);
                hypotheticalCount = 1;

                document.querySelectorAll(".hypothetical").forEach((e) => e.remove());
                clearDisplays();
                restoreOriginalRows();
                if (mode === "weighted") {
                restoreOriginalCategoryData();
                }

                // Safety net: clear any lingering modified-score markers left after restoration
                document.querySelectorAll("[data-score-modified]").forEach((e) => e.removeAttribute("data-score-modified"));
                document.querySelectorAll("[data-percent-modified]").forEach((e) => e.removeAttribute("data-percent-modified"));
                document.querySelectorAll("[data-letter-modified]").forEach((e) => e.removeAttribute("data-letter-modified"));
                document.querySelectorAll("[data-fgs-edit-bound]").forEach((e) => e.removeAttribute("data-fgs-edit-bound"));
                
                // Use smart color detection after clearing
                nextRowColor = getNextColorFromTable();
                
                // Clean up assignment detail popup if it exists
                if (typeof assignmentDetailPopup !== 'undefined' && assignmentDetailPopup) {
                assignmentDetailPopup.remove();
                assignmentDetailPopup = null;
                }
                
                syncEmptyTable();

                // Re-enable score editing after clearing
                // This lets you continue editing without backing out and reopening
                setTimeout(() => {
                if (typeof makeScoresEditable === 'function') {
                        makeScoresEditable();
                }
                }, 300);
                
        } catch (error) {
                logError(error);
        }
        }
    
    /**
    * Removes all hypothetical grade displays from the interface
    * Cleans up injected elements without affecting original gradebook
    */
    function clearDisplays() {
        try {
                document.getElementById("hypothetical-grade")?.remove();
                document.querySelectorAll(".injected-hypo-grade").forEach((e) => e.remove());
                document.querySelectorAll(".injected-hypo-weighted").forEach((e) => e.remove());
        } catch (error) {
                logError(error);
        }
    }
    
    /**
    * Saves original category cell data for weighted gradebook
    * Preserves styling and content for later restoration
    */
    function saveOriginalCategoryData() {
        try {
                const classKey = getCurrentClassKey();
                if (originalCategoryData[classKey]) return;
                const table = document.querySelector(".student-gb-grades-weighted-grades");
                if (!table) return;
                const rows = table.querySelectorAll("tr");
                const labelRow = rows[0]?.querySelectorAll("td");
                const scoreRow = rows[2]?.querySelectorAll("td");
                if (!labelRow || !scoreRow) return;
                originalCategoryData[classKey] = {};
                for (let i = 1; i < labelRow.length - 1; i++) {
                        try {
                                const label = normLabel(labelRow[i]?.innerText);
                                const scoreCell = scoreRow[i];
                                if (label && scoreCell) {
                                        const computedStyle = window.getComputedStyle(scoreCell);
                                        originalCategoryData[classKey][label] = {
                                                originalHTML: scoreCell.innerHTML,
                                                originalText: scoreCell.innerText,
                                                originalHeight: computedStyle.height,
                                                originalMaxHeight: computedStyle.maxHeight,
                                                originalMinHeight: computedStyle.minHeight,
                                                originalLineHeight: computedStyle.lineHeight,
                                                originalFontSize: computedStyle.fontSize,
                                        };
                                }
                        } catch (error) { /* skip category */ }
                }
        } catch (error) {
                logError(error);
        }
    }
    
    /**
    * Restores original category cell data for weighted gradebook
    * Returns cells to their original state after clearing hypotheticals
    */
    function restoreOriginalCategoryData() {
        try {
                const classKey = getCurrentClassKey();
                const originalData = originalCategoryData[classKey];
                if (!originalData) return;
                const table = document.querySelector(".student-gb-grades-weighted-grades");
                if (!table) return;
                const rows = table.querySelectorAll("tr");
                const labelRow = rows[0]?.querySelectorAll("td");
                const scoreRow = rows[2]?.querySelectorAll("td");
                if (!labelRow || !scoreRow) return;
                for (let i = 1; i < labelRow.length - 1; i++) {
                        try {
                                const label = normLabel(labelRow[i]?.innerText);
                                const scoreCell = scoreRow[i];
                                if (label && scoreCell && originalData[label]) {
                                        const cellData = originalData[label];
                                        scoreCell.innerHTML = cellData.originalHTML;
                                        ["height", "maxHeight", "minHeight", "padding", "margin", "whiteSpace", "overflow", "verticalAlign", "boxSizing", "lineHeight", "fontSize"].forEach((prop) => {
                                                scoreCell.style[prop] = "";
                                        });
                                }
                        } catch (error) { /* skip category */ }
                }
        } catch (error) {
                logError(error);
        }
    }
    
    /**
    * Saves original table rows for the current class
    * Creates backup copies before adding hypothetical assignments
    */
    function saveOriginalRows() {
        try {
                const classKey = getCurrentClassKey();
                // Re-save while nothing is changed: Focus may fill, sort or redraw the table after the
                // page loads, and Reset All must restore what is there now, not an older copy
                const untouched = !hypotheticals.some((h) => h.classKey === classKey) && !hasActiveScoreEditsForClass(classKey)
                        && !document.querySelector(".grades-grid.dataTable tbody :is(.hypothetical, [data-score-modified], [data-percent-modified], [data-letter-modified])");
                if (!originalRowsByClass[classKey] || untouched) {
                        // An empty class is a valid original too; never save our own added rows as Focus's
                        const tableBody = document.querySelector(".grades-grid.dataTable tbody");
                        if (tableBody) {
                                originalRowsByClass[classKey] = [...tableBody.querySelectorAll("tr:not(.hypothetical)")].map((row) => row.cloneNode(true));
                        }
                }
        } catch (error) {
                logError(error);
        }
    }
    
    /**
    * Restores original table rows for the current class
    * Removes all hypothetical rows and returns table to original state
    */
    function restoreOriginalRows() {
        try {
                const table = document.querySelector(".grades-grid.dataTable tbody");
                const classKey = getCurrentClassKey();
                const originalRows = originalRowsByClass[classKey];
                if (table && originalRows) {
                        table.innerHTML = "";
                        originalRows.forEach((row) => table.appendChild(row.cloneNode(true)));
                }
        } catch (error) {
                logError(error);
        }
    }

    /**
 * ASSIGNMENT DETAIL POPUP FUNCTIONS
 * Creates and manages Focus-style assignment detail popups for hypothetical assignments
 */

// Check if assignmentDetailPopup is already declared, if not declare it
if (typeof assignmentDetailPopup === 'undefined') {
    var assignmentDetailPopup = null;
}

function createAssignmentDetailPopup() {
    try {
        if (assignmentDetailPopup) {
            assignmentDetailPopup.remove();
        }
        
        assignmentDetailPopup = document.createElement("div");
        assignmentDetailPopup.id = "fgs-assignment-detail-popup";
        assignmentDetailPopup.innerHTML = `
            <div class="fgs-assignment-overlay">
                <div class="fgs-assignment-content">
                    <header class="fgs-web-page-top">
                        <div class="fgs-header-filler"></div>
                        <div class="fgs-header-title-extra">
                            <a class="fgs-back-link" href="#" id="fgs-assignment-back">
                                Back to Assignment List
                                <i class="fgs-back-icon"></i>
                            </a>
                        </div>
                    </header>
                    
                    <div class="fgs-web-page-content">
                        <div class="fgs-web-page-main-content">
                            <section class="fgs-web-page-core">
                                <header class="fgs-web-page-main-content-header">
                                    <div class="fgs-main-content-header-center">
                                        <h1 class="fgs-main-content-header-title" id="fgs-assignment-title">Assignment Name</h1>
                                    </div>
                                </header>
                                
                                <div class="fgs-web-page-core-content">
                                        <div class="fgs-edit-assignment-details-container">
                                                
                                                <div class="fgs-student-assignment-grade-container">
                                                <div class="fgs-personal-grade">
                                                        <div class="fgs-personal-grade-top">
                                                        <div class="fgs-personal-grade-left">
                                                                <div class="fgs-personal-letter-grade" id="fgs-detail-letter">A</div>
                                                                <div class="fgs-personal-points-grade" id="fgs-detail-points-text">20 / 20 Points</div>
                                                        </div>
                                                        <div class="fgs-personal-grade-right">
                                                                <div class="fgs-personal-percent-grade" id="fgs-detail-percent">100%</div>
                                                        </div>
                                                        </div>
                                                </div>
                                                </div>

                                                <div class="fgs-post-content fgs-view-assignment-content">
                                                <div class="fgs-edit-assignment-item">
                                                        <span class="fgs-edit-assignment-label"></span>
                                                        <span class="fgs-view-assignment-value">
                                                        <span class="fgs-assignment-points" id="fgs-detail-points">20</span>
                                                        </span>
                                                </div>
                                                
                                                <div class="fgs-edit-assignment-item">
                                                        <span class="fgs-edit-assignment-label">Questions</span>
                                                        <span class="fgs-view-assignment-value" id="fgs-detail-questions">N/A</span>
                                                </div>
                                                
                                                <div class="fgs-edit-assignment-item">
                                                        <span class="fgs-edit-assignment-label">Category</span>
                                                        <span class="fgs-view-assignment-value" id="fgs-detail-category">Assignments</span>
                                                </div>
                                                
                                                <div class="fgs-edit-assignment-item">
                                                        <span class="fgs-edit-assignment-label">Assigned Date</span>
                                                        <span class="fgs-view-assignment-value">
                                                        <span id="fgs-detail-assigned">09/05/2025</span>
                                                        <span id="fgs-detail-assigned-time">12:00 am</span>
                                                        </span>
                                                </div>
                                                
                                                <div class="fgs-edit-assignment-item">
                                                        <span class="fgs-edit-assignment-label">Due Date</span>
                                                        <span class="fgs-view-assignment-value">
                                                        <span id="fgs-detail-due">09/16/2025</span>
                                                        <span id="fgs-detail-due-time">11:59 pm</span>
                                                        </span>
                                                </div>
                                                
                                                <div class="fgs-edit-assignment-item">
                                                        <span class="fgs-edit-assignment-label">Publish Date</span>
                                                        <span class="fgs-view-assignment-value">
                                                        <span id="fgs-detail-publish">09/05/2025</span>
                                                        <span id="fgs-detail-publish-time">12:00 am</span>
                                                        </span>
                                                </div>
                                                
                                                <div class="fgs-edit-assignment-item">
                                                        <span class="fgs-edit-assignment-label">Marking Period</span>
                                                        <span class="fgs-view-assignment-value" id="fgs-detail-period">1st 9 Weeks</span>
                                                </div>
                                                
                                                <div class="fgs-assignment-details-filler"></div>
                                                <div class="fgs-assignment-details-filler"></div>
                                                </div>
                                                
                                                <span class="fgs-edit-assignment-label fgs-page-description-label">Description</span>
                                        </div>
                                </div>
                            </section>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        // Add CSS
        const style = document.createElement("style");
        style.id = "fgs-assignment-detail-styles";
        style.textContent = getAssignmentDetailCSS();
        
        const existingStyle = document.getElementById("fgs-assignment-detail-styles");
        if (existingStyle) {
            existingStyle.remove();
        }
        
        document.head.appendChild(style);
        document.body.appendChild(assignmentDetailPopup);
        
        // Add event listeners
        const backBtn = document.getElementById("fgs-assignment-back");
        if (backBtn) {
            backBtn.addEventListener("click", (e) => {
                e.preventDefault();
                hideAssignmentDetails();
            });
        }
        
        const overlay = assignmentDetailPopup.querySelector(".fgs-assignment-overlay");
        if (overlay) {
            overlay.addEventListener("click", (e) => {
                if (e.target === overlay) {
                    hideAssignmentDetails();
                }
            });
        }
        
        // ESC key support
        document.addEventListener("keydown", handleAssignmentDetailKeydown);
        
    } catch (error) {
        logError(error);
    }
}

function showAssignmentDetails(data) {
    try {
        if (!assignmentDetailPopup) {
            createAssignmentDetailPopup();
        }
        
        // Calculate dates and times
        const now = new Date();
        const assignedDate = new Date(now);
        assignedDate.setDate(assignedDate.getDate() - 1);
        const dueDate = new Date(now);
        const publishDate = new Date(assignedDate);
        
        // Format dates
        const formatDate = (date) => {
            return date.toLocaleDateString("en-US", {
                month: "2-digit",
                day: "2-digit", 
                year: "numeric"
            });
        };
        
        // Calculate grade info
        const percent = data.total > 0 ? Math.round((data.earned / data.total) * 100) : 100;
        const letter = getLetterGrade(percent);
        
        // Populate data
        const title = data.name && data.name.trim() !== "" ? data.name : "Hypothetical Assignment";
        document.getElementById("fgs-assignment-title").textContent = title;
        document.getElementById("fgs-detail-letter").textContent = letter;
        document.getElementById("fgs-detail-points-text").textContent = `${data.earned} / ${data.total} Points`;
        document.getElementById("fgs-detail-percent").textContent = `${percent}%`;
        document.getElementById("fgs-detail-points").textContent = data.total;
        document.getElementById("fgs-detail-questions").textContent = "N/A";
        document.getElementById("fgs-detail-category").textContent = data.category || "N/A";
        document.getElementById("fgs-detail-assigned").textContent = formatDate(assignedDate);
        document.getElementById("fgs-detail-assigned-time").textContent = "12:00 am";
        document.getElementById("fgs-detail-due").textContent = formatDate(dueDate);
        document.getElementById("fgs-detail-due-time").textContent = "11:59 pm";
        document.getElementById("fgs-detail-publish").textContent = formatDate(publishDate);
        document.getElementById("fgs-detail-publish-time").textContent = "12:00 am";
        document.getElementById("fgs-detail-period").textContent = "";
        
        // Show popup
        assignmentDetailPopup.style.display = "block";
        
    } catch (error) {
        logError(error);
    }
}

/**
 * Hides assignment details popup
 */
function hideAssignmentDetails() {
    try {
        if (assignmentDetailPopup) {
            assignmentDetailPopup.style.display = "none";
        }
    } catch (error) {
        logError(error);
    }
}

/**
 * Handles ESC key for assignment detail popup
 */
function handleAssignmentDetailKeydown(e) {
    if (e.key === "Escape" && assignmentDetailPopup && assignmentDetailPopup.style.display !== "none") {
        hideAssignmentDetails();
    }
}

function getAssignmentDetailCSS() {
    return `
        #fgs-assignment-detail-popup {
            position: fixed;
            top: 70px;
            left: 230px;
            right: 0;
            bottom: 0;
            z-index: 10500;
            display: none;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
        }
        
        .fgs-assignment-overlay {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: #ffffff;
            overflow-y: auto;
        }
        
        .fgs-assignment-content {
            background: #ffffff;
            width: 100%;
            min-height: 100%;
        }
        
        /* Header */
        .fgs-web-page-top {
            background: transparent;
            padding: 15px 30px;
            border-bottom: 1px solid #e0e0e0;
        }
        
        .fgs-back-link {
            color: #1e4a7a;
            text-decoration: none;
            font-size: 14px;
            display: flex;
            align-items: center;
            gap: 8px;
            cursor: pointer;
        }
        
        .fgs-back-link:hover {
            text-decoration: underline;
        }
        
        .fgs-back-icon::before {
            content: "◄";
            font-size: 12px;
        }
        
        /* Main Content */
        .fgs-web-page-content {
            background: #ffffff;
        }
        
        .fgs-web-page-main-content-header {
            padding: 30px 40px 25px 40px;
            background: #ffffff;
        }
        
        .fgs-main-content-header-title {
            color: #1e4a7a;
            font-size: 28px;
            font-weight: 600;
            margin: 0;
            line-height: 1.3;
        }
        
        /* Core content container */
        .fgs-web-page-core-content {
            padding: 0;
        }
        
        .fgs-edit-assignment-details-container {
            padding: 0;
        }
        
        /* Grade Container */
        .fgs-student-assignment-grade-container {
            padding: 0 40px 20px 40px;
        }
        
        .fgs-personal-grade {
            background: #e8e9f3;
            padding: 20px 25px;
        }
        
        .fgs-personal-grade-top {
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        
        .fgs-personal-grade-left {
            display: flex;
            align-items: center;
            gap: 20px;
        }
        
        .fgs-personal-letter-grade {
            font-size: 52px;
            font-weight: 300;
            color: #1e4a7a;
            line-height: 1;
        }
        
        .fgs-personal-points-grade {
            font-size: 15px;
            color: #333333;
            font-weight: 400;
        }
        
        .fgs-personal-percent-grade {
            font-size: 36px;
            font-weight: 300;
            color: #1e4a7a;
        }
        
        /* Assignment Details - single column layout like Focus */
        .fgs-post-content {
            padding: 0 40px;
        }
        
        .fgs-edit-assignment-item {
            display: flex;
            padding: 10px 0;
            border-bottom: none;
        }
        
        .fgs-edit-assignment-label {
            font-weight: 600;
            color: #666666;
            font-size: 13px;
            min-width: 130px;
            flex-shrink: 0;
        }
        
        .fgs-view-assignment-value {
            color: #333333;
            font-size: 13px;
            flex: 1;
        }
        
        .fgs-assignment-details-filler {
            height: 10px;
        }
        
        .fgs-page-description-label {
            display: block;
            padding: 20px 40px 10px 40px;
            font-weight: 600;
            color: #666666;
            font-size: 13px;
        }
        
        @media (max-width: 768px) {
            #fgs-assignment-detail-popup {
                left: 0;
                top: 60px;
            }
            
            .fgs-web-page-main-content-header,
            .fgs-student-assignment-grade-container,
            .fgs-post-content,
            .fgs-page-description-label {
                padding-left: 20px;
                padding-right: 20px;
            }
        }
    `;
}
