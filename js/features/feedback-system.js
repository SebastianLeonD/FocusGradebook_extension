/**
 * FEEDBACK-SYSTEM.JS
 * Handles ANONYMOUS user feedback collection and email sending for Focus Grade Calculator
 * PRODUCTION VERSION: Removed console logs
 * Uses Web3Forms API for anonymous feedback delivery
 * Removed auto-initialization to prevent feedback box from opening automatically
 */

// Max characters allowed in a single feedback submission
const FGS_FEEDBACK_MAX_LENGTH = 1000;

// Cooldown after a successful send before another submission is allowed (ms)
const FGS_FEEDBACK_COOLDOWN_MS = 30000;

// Timestamp (ms) of the last successful feedback send, used for rate limiting
let fgsLastFeedbackSentAt = 0;

// Guards against double-submits while a request is in flight
let fgsFeedbackSubmitInProgress = false;

/**
 * Sets up feedback system event listeners
 */
function setupFeedbackSystem() {
    try {
        // Set up feedback events immediately and when popup is created
        setTimeout(setupFeedbackEvents, 500);
        
    } catch (error) {
        logError(error);
    }
}

/**
 * Sets up feedback form event listeners for the bottom feedback box
 */
function setupFeedbackEvents(retries = 0) {
    try {
        const sendButton = document.getElementById('fgs-send-feedback');
        const textarea = document.getElementById('fgs-feedback-text');
        const toggleButton = document.getElementById('fgs-feedback-toggle');
        const feedbackContent = document.getElementById('fgs-feedback-content');
        const feedbackHeader = document.querySelector('.fgs-feedback-header');
        const counter = document.getElementById('fgs-feedback-counter');

        if (!sendButton || !textarea) {
            if (retries < 5) setTimeout(() => setupFeedbackEvents(retries + 1), 1000);
            return;
        }

        // Avoid duplicate event listeners
        if (sendButton.getAttribute('data-feedback-setup') === 'true') {
            return;
        }
        sendButton.setAttribute('data-feedback-setup', 'true');

        // Always start with feedback box collapsed when popup opens
        if (feedbackContent && toggleButton) {
            feedbackContent.classList.add('collapsed');
            toggleButton.textContent = '+';
        }

        // Send feedback event
        sendButton.addEventListener('click', handleSendFeedback);

        // Ctrl/Cmd+Enter submits from the textarea
        textarea.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !sendButton.disabled) {
                e.preventDefault();
                handleSendFeedback();
            }
        });

        // Enable/disable send button based on textarea content, update live character counter
        textarea.addEventListener('input', () => {
            const length = textarea.value.length;
            const hasContent = textarea.value.trim().length > 0;
            const withinLimit = length <= FGS_FEEDBACK_MAX_LENGTH;
            sendButton.disabled = !hasContent || !withinLimit || fgsFeedbackSubmitInProgress;
            if (counter) {
                counter.textContent = `${length}/${FGS_FEEDBACK_MAX_LENGTH}`;
                counter.style.color = withinLimit ? '' : '#e74c3c';
            }
        });

        // Toggle feedback box collapse/expand
        if (toggleButton && feedbackContent) {
            toggleButton.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleFeedbackBox();
            });
        }

        // Also allow header click to toggle
        if (feedbackHeader && feedbackContent) {
            feedbackHeader.addEventListener('click', toggleFeedbackBox);
        }

        // Initial button state
        sendButton.disabled = textarea.value.trim().length === 0;
        if (counter) counter.textContent = `${textarea.value.length}/${FGS_FEEDBACK_MAX_LENGTH}`;

    } catch (error) {
        logError(error);
    }
}

/**
 * Toggles feedback box expand/collapse
 */
function toggleFeedbackBox() {
    try {
        const feedbackContent = document.getElementById('fgs-feedback-content');
        const toggleButton = document.getElementById('fgs-feedback-toggle');
        
        if (feedbackContent && toggleButton) {
            const isCollapsed = feedbackContent.classList.contains('collapsed');
            
            if (isCollapsed) {
                feedbackContent.classList.remove('collapsed');
                toggleButton.textContent = '−';
            } else {
                feedbackContent.classList.add('collapsed');
                toggleButton.textContent = '+';
            }
        }
    } catch (error) {
        logError(error);
    }
}

/**
 * Handles sending feedback via Web3Forms - completely automated!
 */
function handleSendFeedback() {
    try {
        const textarea = document.getElementById('fgs-feedback-text');
        const sendButton = document.getElementById('fgs-send-feedback');
        const statusSpan = document.getElementById('fgs-feedback-status');
        const categorySelect = document.getElementById('fgs-feedback-category');

        if (!textarea || !sendButton || !statusSpan) return;

        // Prevent double-submits while a request is already in flight
        if (fgsFeedbackSubmitInProgress) return;

        // Rate limit: block re-submission for a short cooldown after a successful send
        const msSinceLastSend = Date.now() - fgsLastFeedbackSentAt;
        if (fgsLastFeedbackSentAt && msSinceLastSend < FGS_FEEDBACK_COOLDOWN_MS) {
            const secondsLeft = Math.ceil((FGS_FEEDBACK_COOLDOWN_MS - msSinceLastSend) / 1000);
            if (typeof showToast === 'function') {
                showToast(`Please wait ${secondsLeft}s before sending more feedback`, 'warning');
            }
            return;
        }

        const feedbackText = textarea.value.trim();
        if (!feedbackText) {
            showFeedbackStatus('error', 'Please enter your feedback first');
            return;
        }
        if (feedbackText.length > FGS_FEEDBACK_MAX_LENGTH) {
            showFeedbackStatus('error', `Feedback is too long (max ${FGS_FEEDBACK_MAX_LENGTH} characters)`);
            return;
        }

        const category = categorySelect ? categorySelect.value : 'Other';
        const diagnostics = document.getElementById('fgs-feedback-diagnostics')?.checked ? buildDiagnostics() : '';

        // Show sending status
        fgsFeedbackSubmitInProgress = true;
        sendButton.disabled = true;
        sendButton.setAttribute('aria-busy', 'true');
        sendButton.textContent = '📤 Sending...';
        showFeedbackStatus('sending', 'Sending...');

        // Send via Web3Forms - completely automated
        sendViaWeb3Forms(feedbackText, category, diagnostics)
            .then(() => {
                // Success
                fgsLastFeedbackSentAt = Date.now();
                showFeedbackStatus('success', '✅ Sent!');
                if (typeof showToast === 'function') {
                    showToast('Feedback sent — thank you!', 'info', 3000);
                }
                textarea.value = '';
                const counter = document.getElementById('fgs-feedback-counter');
                if (counter) counter.textContent = `0/${FGS_FEEDBACK_MAX_LENGTH}`;
                sendButton.textContent = '📧 Send';
                sendButton.removeAttribute('aria-busy');
                sendButton.disabled = true;

                // Hide success message after 3 seconds
                setTimeout(() => {
                    statusSpan.style.opacity = '0';
                }, 3000);
            })
            .catch((error) => {
                // Error — give the user a clear, actionable retry message
                const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
                const message = offline
                    ? 'You appear to be offline. Check your connection and try again.'
                    : 'Could not send feedback. Please try again.';
                showFeedbackStatus('error', '❌ Failed');
                if (typeof showToast === 'function') {
                    showToast(message, 'error', 5000);
                }
                sendButton.textContent = '📧 Send';
                sendButton.removeAttribute('aria-busy');
                // Re-enable immediately so the user can retry (no cooldown on failure)
                sendButton.disabled = textarea.value.trim().length === 0;
            })
            .finally(() => {
                fgsFeedbackSubmitInProgress = false;
            });

    } catch (error) {
        fgsFeedbackSubmitInProgress = false;
        showFeedbackStatus('error', '❌ Error occurred');
    }
}

/**
 * Shows feedback status message
 */
function showFeedbackStatus(type, message) {
    try {
        const statusSpan = document.getElementById('fgs-feedback-status');
        if (!statusSpan) return;
        
        // Clear existing classes
        statusSpan.classList.remove('success', 'error', 'sending');
        
        // Add new class and message
        statusSpan.classList.add(type);
        statusSpan.textContent = message;
        statusSpan.style.opacity = '1';
        
    } catch (error) {
        logError(error);
    }
}

/**
 * Send via Web3Forms - completely automated, user just types and clicks send!
 */
/**
 * Grade-free snapshot of what the extension sees on this page, plus the action/error log.
 * Scores are reduced to their shape ("#/#", "NG/#"); no assignment, class or student names.
 */
function buildDiagnostics() {
    try {
        const rows = [...document.querySelectorAll('.grades-grid.dataTable tbody tr:not(.hypothetical)')];
        const shapes = [...new Set(rows.map((r) => maskShape(getCell(r, 'points')?.innerText)))].slice(0, 15);
        const wt = document.querySelector('.student-gb-grades-weighted-grades');
        const wtRows = wt ? [...wt.querySelectorAll('tr')].map((tr, i) =>
            [...tr.querySelectorAll('td')].map((td) => i < 2 ? normLabel(td.innerText) : maskShape(td.innerText))) : null;
        return JSON.stringify({
            mode,
            detected: detectClassType(),
            rows: rows.length,
            rowsCounted: rows.filter((r) => rowPoints(r)).length,
            columnsFound: rows[0] ? Object.keys(COLUMN_SELECTORS).filter((c) => getCell(rows[0], c)) : [],
            headers: [...document.querySelectorAll('.grades-grid thead th')].map((th) => th.textContent.trim().slice(0, 20)),
            pointShapes: shapes,
            weightedTable: wtRows, // category names + weights, scores masked
            hypotheticals: hypotheticals.length,
            edits: Object.keys(editedScores).length,
            window: `${window.innerWidth}x${window.innerHeight}`,
            log: fgsLog
        }, null, 1);
    } catch (error) {
        return `diagnostics failed: ${error.message}`;
    }
}

function sendViaWeb3Forms(feedbackText, category, diagnostics) {
    return new Promise((resolve, reject) => {
        try {
            // Create form data with your Web3Forms access key
            const formData = new FormData();
            formData.append('access_key', '4a01005a-93cd-4a05-83fd-7a972d602c15');

            // Required fields
            formData.append('name', 'Focus Grade Calculator User');
            formData.append('email', 'noreply@focusextension.com'); // Dummy email since user doesn't provide one
            formData.append('message', feedbackText);

            // Additional useful info so the developer can act on the feedback
            formData.append('category', category || 'Other');
            formData.append('timestamp', new Date().toISOString());
            // chrome.runtime.getManifest() is available to content scripts (their own
            // isolated-world chrome.* namespace), not the page's — safe to call directly here.
            try {
                formData.append('extension_version', chrome.runtime.getManifest().version);
            } catch (versionError) {
                formData.append('extension_version', 'unknown');
            }
            formData.append('page_url', window.location.origin + window.location.pathname);
            formData.append('user_agent', navigator.userAgent);
            if (diagnostics) formData.append('diagnostics', diagnostics);

            // Web3Forms configuration
            formData.append('subject', `Focus Grade Calculator - New Feedback [${category || 'Other'}]`);

            // Send to Web3Forms API
            fetch('https://api.web3forms.com/submit', {
                method: 'POST',
                body: formData
            })
            .then(response => {
                if (response.ok) {
                    resolve();
                } else {
                    throw new Error(`Web3Forms HTTP ${response.status}`);
                }
            })
            .catch(error => {
                // Covers both HTTP-status failures above and network-level fetch
                // rejections (offline, DNS failure, CORS, etc.)
                reject(error);
            });

        } catch (error) {
            reject(error);
        }
    });
}

// Removed all auto-initialization calls to prevent feedback box from opening automatically
// The feedback system will only initialize when the popup is actually created

/**
 * Sets up new features showcase functionality - opens modal popup
 */
function setupNewFeaturesSection() {
    try {
        const newFeaturesBtn = document.getElementById('fgs-new-features-btn');

        if (newFeaturesBtn) {
            newFeaturesBtn.addEventListener('click', openNewFeaturesModal);
        }
        document.getElementById('fgs-actions-btn')?.addEventListener('click', openActionsModal);
    } catch (error) {
        logError(error);
    }
}

/**
 * Semester grade lookup: pick two quarter grades, see the semester grade for every exam grade.
 * Needs nothing from the page, so it works on any Focus grades page.
 */
function openSemesterLookup() {
    try {
        const letters = Object.keys(BCPS_QUARTER_POINTS);
        // ponytail: chips carry no id/label on purpose, so the diagnostics click log never records a picked grade
        const group = (key, label) => `
            <div class="fgs-lookup-group">
                <span class="fgs-lookup-label">${label}</span>
                <div class="fgs-lookup-chips" data-key="${key}">${letters.map((letter) => `<button type="button" class="fgs-lookup-chip" data-grade="${letter}">${letter}<small>${(key === 'exam' ? BCPS_EXAM_POINTS : BCPS_QUARTER_POINTS)[letter]}</small></button>`).join('')}</div>
            </div>`;
        openCardModal('🧮 Semester Grade Lookup', `
            ${group('q1', 'Quarter 1 or 3')}
            ${group('q2', 'Quarter 2 or 4')}
            ${group('exam', 'Exam <em>if you have it</em>')}
            <div id="fgs-lookup-result"></div>
            <p class="fgs-lookup-note">Points needed: A 28 · B+ 24.5 · B 20 · C+ 16.5 · C 12 · D+ 8.5 · D 5. You must also pass 2 of the 3 (BCPS Policy 4000). Classes with a state EOC exam and exempt exams are graded differently.</p>
        `, 'fgs-modal-slim');

        const picked = { q1: '', q2: '', exam: '' };
        const result = document.getElementById('fgs-lookup-result');
        const points = (value) => +value.toFixed(1);
        const grade = (letter) => `<strong class="fgs-lookup-grade" data-letter="${letter[0]}">${letter}</strong>`;
        const render = () => {
            document.querySelectorAll('.fgs-lookup-chip').forEach((chip) => {
                chip.setAttribute('aria-pressed', picked[chip.parentElement.dataset.key] === chip.dataset.grade);
            });
            if (!picked.q1 || !picked.q2) {
                result.innerHTML = '<div class="fgs-lookup-empty">Tap both quarter grades to see your semester grade.</div>';
                return;
            }
            // Consecutive exam grades that give the same semester grade become one row
            const rows = [];
            letters.forEach((exam) => {
                const analysis = bcpsSemesterAnalysis({ q1: picked.q1, q2: picked.q2, s1Exam: exam });
                const last = rows[rows.length - 1];
                if (last && last.semester === analysis.semesterLetter) last.exams.push(exam);
                else rows.push({ semester: analysis.semesterLetter, exams: [exam], failsRule: !analysis.passesTwoOfThree });
                rows[rows.length - 1].points = analysis.totalPoints;
            });
            const best = rows[0].semester;
            const worst = rows[rows.length - 1].semester;
            const mine = rows.find((row) => row.exams.includes(picked.exam));
            const headline = mine ? grade(mine.semester)
                : best === worst ? grade(best)
                : `${grade(worst)}<span class="fgs-lookup-to">to</span>${grade(best)}`;
            const quarterPoints = [BCPS_QUARTER_POINTS[picked.q1], BCPS_QUARTER_POINTS[picked.q2]];
            const sum = mine
                ? `${quarterPoints.join(' + ')} + ${BCPS_EXAM_POINTS[picked.exam]} = <strong>${points(quarterPoints[0] + quarterPoints[1] + BCPS_EXAM_POINTS[picked.exam])}</strong> of 32 points`
                : `${quarterPoints.join(' + ')} = <strong>${points(quarterPoints[0] + quarterPoints[1])}</strong> points before the exam`;
            // Highest total in the row first; the lowest is the last exam grade in it
            const range = (row) => {
                const high = points(quarterPoints[0] + quarterPoints[1] + BCPS_EXAM_POINTS[row.exams[0]]);
                const low = points(row.points);
                return high === low ? `${low} pts` : `${low} to ${high} pts`;
            };
            const caption = mine ? `with a ${picked.exam} on the exam`
                : best === worst ? 'whatever you get on the exam'
                : 'depending on your exam';
            const examLabel = (row, index) => {
                const lowest = row.exams[row.exams.length - 1];
                if (rows.length === 1) return 'Any grade';
                if (row.exams.length === 1) return lowest;
                return index === rows.length - 1 ? `${row.exams[0]} or lower` : `${lowest} or better`;
            };
            result.innerHTML = `
                <div class="fgs-lookup-final">
                    <span class="fgs-lookup-label">Semester grade</span>
                    <div class="fgs-lookup-headline">${headline}</div>
                    <span class="fgs-lookup-caption">${caption}</span>
                    <div class="fgs-lookup-sum">${sum}</div>
                </div>
                <div class="fgs-lookup-head"><span>Exam grade</span><span>Points · Semester grade</span></div>
                ${rows.map((row, index) => `
                    <div class="fgs-lookup-row${row === mine ? ' fgs-lookup-picked' : ''}">
                        <span>${examLabel(row, index)}${row.failsRule ? '<small>fewer than 2 of 3 passed</small>' : ''}</span>
                        <span class="fgs-lookup-points">${range(row)}</span>
                        ${grade(row.semester)}
                    </div>`).join('')}`;
        };
        document.querySelector('.fgs-modal-slim .fgs-new-features-modal-body').addEventListener('click', (event) => {
            const chip = event.target.closest('.fgs-lookup-chip');
            if (!chip) return;
            const key = chip.parentElement.dataset.key;
            // Tapping the chosen exam grade again clears it
            picked[key] = key === 'exam' && picked.exam === chip.dataset.grade ? '' : chip.dataset.grade;
            render();
        });
        render();
    } catch (error) {
        logError(error);
    }
}

/**
 * Opens a modal over the page; modalClass adds a size variant. Closes on ×, a click outside, or Escape (content-main.js).
 */
function openCardModal(title, bodyHTML, modalClass = '') {
    try {
        const backdropId = 'fgs-new-features-backdrop';
        const existingBackdrop = document.getElementById(backdropId);
        if (existingBackdrop) {
            existingBackdrop.remove();
        }

        const backdrop = document.createElement('div');
        backdrop.id = backdropId;
        backdrop.className = 'fgs-new-features-backdrop';

        const modal = document.createElement('div');
        modal.className = `fgs-new-features-modal ${modalClass}`;
        modal.innerHTML = `
            <div class="fgs-new-features-modal-header">
                <span>${title}</span>
                <button class="fgs-new-features-close" aria-label="Close">×</button>
            </div>
            <div class="fgs-new-features-modal-body">
                ${bodyHTML}
            </div>
        `;

        backdrop.appendChild(modal);
        document.body.appendChild(backdrop);

        const closeBtn = modal.querySelector('.fgs-new-features-close');

        const closeModal = () => {
            backdrop.removeEventListener('click', backdropHandler);
            if (closeBtn) closeBtn.removeEventListener('click', closeHandler);
            backdrop.remove();
        };

        const closeHandler = (event) => {
            event.preventDefault();
            closeModal();
        };

        const backdropHandler = (event) => {
            if (event.target === backdrop) {
                closeModal();
            }
        };

        backdrop.addEventListener('click', backdropHandler);
        if (closeBtn) closeBtn.addEventListener('click', closeHandler);

    } catch (error) {
        logError(error);
    }
}

/** "✨ New" button: what changed in this version */
function openNewFeaturesModal() {
    openCardModal("✨ What's New in Focus Grade Calculator", `
    <div class="fgs-features-grid">
        <!-- MAIN FEATURE - Top 50% of screen -->
        <div class="fgs-feature-card fgs-feature-main">
            <div class="fgs-feature-badge-container">
                <span class="fgs-feature-badge fgs-badge-fixed">FIXED</span>
            </div>
            <div class="fgs-feature-icon">🛠️</div>
            <h3 class="fgs-feature-title">Hypothetical Grades Fixed for Midterms</h3>
            <p class="fgs-feature-description">Thanks for the reports! Your hypothetical grade now shows up every time, including for the first score you change after switching classes. Sorting or filtering the table no longer loses your changes.</p>
            <div class="fgs-feature-tags">
                <span class="fgs-feature-tag">Weighted classes</span>
                <span class="fgs-feature-tag">Switching classes</span>
                <span class="fgs-feature-tag">v${(() => { try { return chrome.runtime.getManifest().version; } catch (_) { return ''; } })()}</span>
            </div>
        </div>

        <div class="fgs-feature-card fgs-feature-main">
            <div class="fgs-feature-badge-container">
                <span class="fgs-feature-badge fgs-badge-new">NEW</span>
            </div>
            <div class="fgs-feature-icon">🧮</div>
            <h3 class="fgs-feature-title">Semester Grade Lookup</h3>
            <p class="fgs-feature-description">Tap your two quarter grades and see your semester grade for every exam grade, right inside Focus. You don't need the Bee-Man calculator anymore. Find it on the main menu.</p>
        </div>

        <!-- SECONDARY FEATURE - Bottom left 25% -->
        <div class="fgs-feature-card fgs-feature-secondary">
            <div class="fgs-feature-badge-container">
                <span class="fgs-feature-badge fgs-badge-new">TIP</span>
            </div>
            <div class="fgs-feature-icon">🚫</div>
            <h3 class="fgs-feature-title">Remove an Assignment</h3>
            <p class="fgs-feature-description">Click any score, then type <strong>x</strong> or press the <strong>X</strong> button to leave that assignment out of your grade. Click ↺ to bring it back. See everything else under 💡 What can I do?</p>
        </div>

        <!-- SECONDARY FEATURE - Bottom right 25% -->
        <div class="fgs-feature-card fgs-feature-secondary">
            <div class="fgs-feature-badge-container">
                <span class="fgs-feature-badge fgs-badge-new">NEW</span>
            </div>
            <div class="fgs-feature-icon">🐛</div>
            <h3 class="fgs-feature-title">Better Bug Reports</h3>
            <p class="fgs-feature-description">Bug reports can include diagnostics (what the extension detected and the buttons you clicked) so problems get fixed faster. Never your grades or names, and you can uncheck it.</p>
            <div class="fgs-feature-tags">
                <span class="fgs-feature-tag">Optional</span>
                <span class="fgs-feature-tag">No grades sent</span>
            </div>
        </div>
    </div>
    `);
}

/** "💡 What can I do?" button: one row per action; click a row to see how, with an example */
function openActionsModal() {
    const cell = (html) => `<span class="fgs-demo-cell">${html}</span>`;
    const typing = (value) => cell(`<span class="fgs-demo-input">${value}</span> / 10`);
    const changed = cell('<b class="fgs-demo-red">9</b> / 10 <span class="fgs-demo-btn">↺</span>');
    const excluded = cell('<i>X</i> / 10 <span class="fgs-demo-btn fgs-demo-grey">↺</span>');
    const arrow = '<span class="fgs-demo-arrow">→</span>';
    const actions = [
        ['🚫', 'Exclude an assignment', 'Click its points, type <strong>x</strong>, and press Enter. It stops counting toward your grade.',
            cell('7 / 10') + arrow + typing('x') + arrow + excluded],
        ['✏️', 'Change a score', 'Click its points, type a new score, and press Enter. Percent and grade work the same way.',
            cell('7 / 10') + arrow + typing('9') + arrow + changed],
        ['↺', 'Put a score back', 'Click the ↺ next to a score you changed or excluded.',
            changed + arrow + cell('7 / 10')],
        ['📝', 'Add an assignment', 'Fill in the points in the Grade Calc window and click Add Assignment. It shows up at the top of the table.',
            '<span class="fgs-demo-input">18</span><span class="fgs-demo-input">20</span><span class="fgs-demo-btn fgs-demo-blue">Add Assignment</span>' + arrow + cell('<span class="fgs-demo-link">Hypothetical 1</span> 18 / 20')],
        ['🗑️', 'Delete one you added', 'Point at its row in the table and click the red X.',
            cell('<span class="fgs-demo-link">Hypothetical 1</span> <span class="fgs-demo-btn">X</span>') + arrow + cell('<s>Hypothetical 1</s>')],
        ['↶', 'Undo a change', 'Click Undo, or press Ctrl+Z (⌘Z on Mac). Reset All clears everything at once.',
            changed + arrow + '<span class="fgs-demo-btn fgs-demo-blue">↶ Undo</span>' + arrow + cell('7 / 10')]
    ];
    openCardModal('💡 What can I do?', actions.map(([icon, title, how, demo], i) => `
        <details class="fgs-action" name="fgs-actions"${i === 0 ? ' open' : ''}>
            <summary><span class="fgs-action-icon">${icon}</span>${title}</summary>
            <p>${how}</p>
            <div class="fgs-demo" aria-hidden="true">${demo}</div>
        </details>`).join(''), 'fgs-modal-slim');
}

// Make functions globally available
window.setupFeedbackSystem = setupFeedbackSystem;
window.setupNewFeaturesSection = setupNewFeaturesSection;