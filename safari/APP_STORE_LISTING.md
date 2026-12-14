# Mac App Store listing — paste-ready

Fill these into App Store Connect after the first archive is uploaded.

## App information
- **Name** (30 max): Focus Grade Calculator
- **Subtitle** (30 max): What-if grades and GPA
- **Bundle ID**: com.sebofion.FocusGradeCalculator
- **SKU**: focus-grade-calculator-mac
- **Primary category**: Education
- **Secondary category**: Productivity
- **Age rating**: 4+ (answer "None" to every content question)
- **Price**: Free
- **Content rights**: does not contain third-party content

## Version 1.7.6

**Promotional text** (170 max)
See what your grade would be before the test comes back. Add what-if assignments, edit scores, and project your GPA right inside your Focus gradebook.

**Description**
Focus Grade Calculator is a Safari extension for students whose school uses the Focus Student Information System. It adds a small calculator to your gradebook page so you can answer "what do I need on this test?" in seconds.

What you can do:
• Add what-if assignments and watch your class grade update instantly
• Click any score in the gradebook to change it and see the effect
• Works with weighted and unweighted classes, detected automatically
• Undo, redo, and reset any change. Nothing is saved to Focus.
• Project your semester GPA from your current grades
• Simulate credit forgiveness
• Pick from nine themes

Private by design: every calculation happens in your browser. Your grades never leave your device. The only thing ever sent is feedback you choose to type and submit.

How to turn it on:
1. Open the app once after installing.
2. In Safari, go to Settings > Extensions and enable Focus Grade Calculator.
3. Allow it on focusschoolsoftware.com.
4. Open a class in your Focus gradebook and click the extension icon in the toolbar.

The GPA calculator uses the Broward County Public Schools formula. Hypothetical grades are estimates and may differ slightly from your official grade.

Focus Grade Calculator is an independent student project. It is not affiliated with or endorsed by Focus School Software or any school district.

**Keywords** (100 max)
grades,gpa,focus,gradebook,what if,calculator,student,school,semester,weighted,bcps,broward

**Support URL**: https://github.com/SebastianLeonD/FocusGradebook_extension
**Marketing URL** (optional): leave empty, or the project site once it is hosted
**Privacy Policy URL**: https://sebastianleond.github.io/FocusGradebook_extension/privacy-policy.html
**Copyright**: 2026 <your name as it appears on the developer account>

## Screenshots
Mac needs 1 to 10 at 1280x800, 1440x900, 2560x1600 or 2880x1800.
`Pictures:videos/1.jpg`, `2.jpg`, `3.png`, `4.png` and `site/assets/calc2.jpg`, `gpa.png`, `gpa-result.png` are already 1280x800.
The two checked (`Pictures:videos/3.png`, `site/assets/gpa-result.png`) show only the Focus page and the calculator, no browser toolbar, so they are usable as they are. They show real grades and the school name; they are the same images already public on the Chrome Web Store.

## App Review information
**Sign-in required**: No (the app itself has no login)

**Notes**
This is a Safari Web Extension. The containing app only explains how to enable the extension.

The extension runs only on gradebook pages of the Focus Student Information System (https://*.focusschoolsoftware.com), which require a student account issued by a school district. We cannot provide a demo account because accounts belong to real students. A screen recording of the full flow is at: <link to the tutorial video>

To see what can be tested without an account: enable the extension in Safari > Settings > Extensions, then click its toolbar icon on any page. It shows a guide explaining which Focus page to open.

The extension reads grades shown on the page and calculates locally. It sends nothing to any server unless the user types and submits the optional feedback form.

## App Privacy questionnaire
Recommended answers (conservative: declares the optional feedback form).

- **Do you collect data from this app?** Yes
- **User Content > Other User Content**: collected. Purpose: App Functionality. Linked to the user: No. Used for tracking: No.
- **Diagnostics > Other Diagnostic Data**: collected (extension version, browser user agent, page domain and path sent with feedback; plus, when the "Include diagnostics" box is checked, the page structure with scores masked and a log of recent clicks inside the extension). Purpose: App Functionality. Linked to the user: No. Used for tracking: No.
- Everything else: not collected.

Apple allows leaving optional feedback forms undeclared when the user can see exactly what is sent. The form also sends the page address and browser version without showing them, so declaring is the safer reading.

## Export compliance
Already answered in the build (`ITSAppUsesNonExemptEncryption = NO`): the app uses only the system's HTTPS.
