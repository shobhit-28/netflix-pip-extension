// Content-script entry point. Loaded last (see manifest), after every module
// has attached itself to globalThis.NPIP.
//
// For now it:
//   - registers this tab with the service worker and gets the initial focus state
//   - passes focus changes and settings changes to other modules via NPIP.bus
//
// Feature modules (video detection, PiP, skipping) will subscribe to NPIP.bus.
(() => {
  const NPIP = globalThis.NPIP;
  const { MSG, LOG_PREFIX } = NPIP.constants;
  const { sendToBackground, onMessage, isContextValid } = NPIP.messaging;

  // Guard against double injection into the same isolated world.
  if (NPIP.started) return;
  NPIP.started = true;

  // --- Tiny event bus --------------------------------------------------------
  // Events: 'focus' ({ focused, reason? }), 'settings' (settings, changedKeys)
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
  };

  function applyFocus(focusState) {
    if (!focusState) return;
    const prev = NPIP.state.focus;
    NPIP.state.focus = focusState;
    if (prev.focused !== focusState.focused || prev.reason !== focusState.reason) {
      console.debug(LOG_PREFIX, 'focus', focusState);
      NPIP.bus.emit('focus', focusState);
    }
  }

  // --- Wiring ----------------------------------------------------------------
  onMessage({
    [MSG.FOCUS_CHANGED]: (payload) => {
      applyFocus(payload);
      return true;
    },
  });

  NPIP.storage.onSettingsChanged((settings, changedKeys) => {
    NPIP.state.settings = settings;
    NPIP.bus.emit('settings', settings, changedKeys);
  });

  async function init() {
    NPIP.state.settings = await NPIP.storage.getSettings();
    NPIP.bus.emit('settings', NPIP.state.settings, Object.keys(NPIP.state.settings));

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
