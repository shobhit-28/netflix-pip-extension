// Content-script entry point. Loaded last (see manifest), after every module
// has attached itself to globalThis.NPIP.
//
// It:
//   - sets up NPIP.bus and NPIP.state, then starts the feature modules
//   - registers this tab with the service worker and gets the initial focus state
//   - passes focus changes and settings changes to the modules via NPIP.bus
(() => {
  const NPIP = globalThis.NPIP;
  const { MSG, LOG_PREFIX } = NPIP.constants;
  const { sendToBackground, onMessage, isContextValid } = NPIP.messaging;

  // Guard against double injection into the same isolated world.
  if (NPIP.started) return;
  NPIP.started = true;

  // --- Tiny event bus --------------------------------------------------------
  // Events: 'focus' ({ focused, reason? }), 'settings' (settings, changedKeys),
  // 'show-rules' (per-show settings changed),
  // 'video' / 'playback' (video-detector.js), 'pip' (pip-manager.js),
  // 'title-info' (Netflix's episode list arrived; netflix-player.js)
  const listeners = new Map();
  NPIP.bus = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event).delete(fn);
    },
    emit(event, ...args) {
      for (const fn of listeners.get(event) || []) {
        try {
          fn(...args);
        } catch (err) {
          console.error(LOG_PREFIX, `listener for "${event}" failed`, err);
        }
      }
    },
  };

  // --- Shared runtime state ---------------------------------------------------
  NPIP.state = {
    focus: { focused: !document.hidden }, // best guess until background replies
    settings: { ...NPIP.constants.DEFAULT_SETTINGS },
    showRules: {}, // { [showId]: { title, skipIntro?, ... } } (see storage.js)
  };

  function applyFocus(focusState) {
    if (!focusState) return;
    const prev = NPIP.state.focus;
    NPIP.state.focus = focusState;
    if (prev.focused !== focusState.focused || prev.reason !== focusState.reason) {
      console.info(LOG_PREFIX, 'focus', focusState);
      NPIP.bus.emit('focus', focusState);
    }
  }

  // --- Wiring ----------------------------------------------------------------
  onMessage({
    [MSG.FOCUS_CHANGED]: (payload) => {
      applyFocus(payload);
      return true;
    },
    // For the popup's "this show" settings. null off watch pages.
    [MSG.GET_NOW_PLAYING]: () => {
      if (!NPIP.netflix.isWatchPage()) return null;
      const info = NPIP.netflix.getTitleInfo();
      return info?.id ? { id: info.id, type: info.type, title: info.title } : null;
    },
  });

  NPIP.storage.onSettingsChanged((settings, changedKeys) => {
    NPIP.state.settings = settings;
    NPIP.bus.emit('settings', settings, changedKeys);
  });
  NPIP.storage.onShowRulesChanged((rules) => {
    NPIP.state.showRules = rules;
    NPIP.bus.emit('show-rules', rules);
  });

  async function init() {
    NPIP.state.settings = await NPIP.storage.getSettings();
    NPIP.state.showRules = await NPIP.storage.getAllShowRules();
    NPIP.bus.emit('settings', NPIP.state.settings, Object.keys(NPIP.state.settings));

    // Feature modules (order matters: PiP and focus logic use the detector).
    NPIP.video.init();
    NPIP.pip.init();
    NPIP.subtitles.init();
    NPIP.focusManager.init();
    NPIP.skip.init();

    applyFocus(await sendToBackground(MSG.CONTENT_READY));

    // If the worker missed an event, re-sync when the page becomes visible.
    document.addEventListener('visibilitychange', async () => {
      if (!isContextValid()) return;
      applyFocus(await sendToBackground(MSG.GET_FOCUS_STATE));
    });

    console.info(LOG_PREFIX, 'content script ready', NPIP.state);
  }

  init().catch((err) => console.error(LOG_PREFIX, 'init failed', err));
})();
