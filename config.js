/**
 * GD3 "Marketing the Hook" — Student Mobile Webapp Configuration
 *
 * SETUP:
 * 1. After deploying `teacher-tools/apps-script-hook-backend.gs` as a Google Apps Script
 *    Web App, paste ONLY your `/exec` Web App URL below.
 * 2. IMPORTANT: Never put your instructor PIN or any student creator names in this file.
 *    Scoring is strictly instructor-only.
 */
window.HOOK_CONFIG = {
  studyTitle: 'GD3 Hook Test — First 3 Seconds',
  hookDurationSec: 3.0,
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbykGalMOWn-gMSXwB9urb9meedsA4dHWmklvm9cuC45YrKcAzplym34AA_SBp7ufSLFUw/exec',
  // Round 1 uses pure Left (+0) / Right (+1) swiping.
  // Round 2 will enable the tap Super Like (+1 additional bonus) feature.
  enableSuperLike: false,
  videos: [
    { id: 'H01', label: 'Hook 01', src: 'assets/hook-01.mp4', durationSec: 5 },
    { id: 'H02', label: 'Hook 02', src: 'assets/hook-02.mp4', durationSec: 8 },
    { id: 'H03', label: 'Hook 03', src: 'assets/hook-03.mp4', durationSec: 4 },
    { id: 'H04', label: 'Hook 04', src: 'assets/hook-04.mp4', durationSec: 5 },
    { id: 'H05', label: 'Hook 05', src: 'assets/hook-05.mp4', durationSec: 3 },
    { id: 'H06', label: 'Hook 06', src: 'assets/hook-06.mp4', durationSec: 5 },
    { id: 'H07', label: 'Hook 07', src: 'assets/hook-07.mp4', durationSec: 9 },
    { id: 'H08', label: 'Hook 08', src: 'assets/hook-08.mp4', durationSec: 6 },
    { id: 'H09', label: 'Hook 09', src: 'assets/hook-09.mp4', durationSec: 8 },
    { id: 'H10', label: 'Hook 10', src: 'assets/hook-10.mp4', durationSec: 5 }
  ]
};
