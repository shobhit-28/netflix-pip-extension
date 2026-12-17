// Clicks Netflix's skip buttons as they appear.
//
// Each detector (intro-detector.js, recap-detector.js, later credits) adds
// itself to NPIP.skipDetectors as:
//   { type, setting, find(): Element | null, shouldSkip?(button): boolean }
//
// Rules:
//   - only while the video plays, and only if the detector's setting is on
//     (a show's own setting, from the popup, wins over the general one)
//   - each skip happens once per episode: if you seek back into the intro
//     on purpose, it is not skipped again
//   - if the button is still there after a click, retry a few times
//
// Works while the video is in the PiP window: Netflix keeps drawing its
// skip buttons in the tab.
//
// Bus event: 'skip' ({ type, watchId })
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { LOG_PREFIX, SKIP_CHECK_DELAY_MS, SKIP_RETRY_MS, SKIP_MAX_ATTEMPTS } = NPIP.constants;

  // `${watchId}:${type}` -> { attempts, lastAt, done }
  // done: we clicked and the button went away, so this skip is finished.
  const records = new Map();
  let checkTimer = null;

  function click(detector, button, record, key, watchId) {
    record.attempts += 1;
    record.lastAt = Date.now();
    records.set(key, record);
    button.click();
    console.info(
      LOG_PREFIX,
      `skipping ${detector.type}` + (record.attempts > 1 ? ` (attempt ${record.attempts})` : ''),
    );
    NPIP.bus.emit('skip', { type: detector.type, watchId });
    // If the click didn't take, nothing may change in the DOM to wake us.
    setTimeout(scheduleCheck, SKIP_RETRY_MS + 50);
  }

  function check() {
    checkTimer = null;
    if (!NPIP.messaging.isContextValid()) return;
    const watchId = NPIP.netflix.currentWatchId();
    if (!watchId) return;
    const { settings, showRules } = NPIP.state;
    const playing = NPIP.video.isPlaying();

    // This show's own settings, looked up only if any show has some.
    let rules;
    const isOn = (key) => {
      if (!showRules || !Object.keys(showRules).length) return settings[key];
      if (rules === undefined) {
        const id = NPIP.netflix.getTitleInfo()?.id;
        rules = (id && showRules[id]) || null;
      }
      return NPIP.storage.effectiveSetting(settings, rules, key);
    };

    for (const detector of NPIP.skipDetectors || []) {
      const key = `${watchId}:${detector.type}`;
      const record = records.get(key);
      const button = detector.find();

      if (!button) {
        if (record && !record.done) record.done = true; // our click worked
        continue;
      }
      if (!playing || !isOn(detector.setting)) continue;
      if (record?.done) continue; // already skipped once this episode
      if (record && record.attempts >= SKIP_MAX_ATTEMPTS) continue;
      if (record && Date.now() - record.lastAt < SKIP_RETRY_MS) continue;
      if (detector.shouldSkip && !detector.shouldSkip(button)) continue;

      click(detector, button, record || { attempts: 0, lastAt: 0, done: false }, key, watchId);
    }
  }

  function scheduleCheck() {
    if (checkTimer === null) checkTimer = setTimeout(check, SKIP_CHECK_DELAY_MS);
  }

  function init() {
    // Skip buttons are added, or shown via class/style changes.
    new MutationObserver(scheduleCheck).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    });
    // Resume after a pause, or a setting switched on: check right away.
    NPIP.bus.on('playback', scheduleCheck);
    NPIP.bus.on('settings', scheduleCheck);
    NPIP.bus.on('show-rules', scheduleCheck);
    scheduleCheck();
  }

  // For detectors that want another look later (e.g. after a wait).
  function checkAfter(ms) {
    setTimeout(scheduleCheck, ms);
  }

  NPIP.skip = { init, checkAfter };
})();
