// Decides when to open and close PiP.
//
// Opening:
//   1. Chrome's automatic PiP: we register a mediaSession
//      'enterpictureinpicture' handler. When the user switches tabs while the
//      video plays, Chrome calls it *with* a user gesture, so PiP is allowed.
//      Chrome only does this if "Automatic picture-in-picture" is allowed for
//      the site.
//   2. Focus messages from the service worker (tab, window or app switch).
//      Used as a fallback; Chrome usually refuses PiP here because there is
//      no user gesture, which pip-manager logs.
//
// Closing: when Netflix regains focus, if `exitPipOnReturn` is on, close the
// PiP we opened. A PiP the user opened by hand is left alone.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { LOG_PREFIX } = NPIP.constants;

  let autoPipSupported = true;
  let loggedRegistration = false;

  // Why PiP should not open right now, or null if it should.
  function blockReason() {
    if (!NPIP.messaging.isContextValid()) return 'extension was reloaded; refresh the tab';
    if (!NPIP.state.settings.autoPip) return 'autoPip setting is off';
    if (!NPIP.video.current) return 'no video found';
    if (!NPIP.video.isPlaying()) return 'video is not playing';
    if (NPIP.pip.isActive()) return 'PiP is already open';
    return null;
  }

  function tryAutoEnter(trigger) {
    const reason = blockReason();
    if (reason) {
      console.info(LOG_PREFIX, `not opening PiP (${trigger}): ${reason}`);
      return;
    }
    NPIP.pip.enter({ trigger });
  }

  function onChromeAutoPip() {
    console.info(LOG_PREFIX, "Chrome's automatic PiP handler was called");
    tryAutoEnter('chrome-auto-pip');
  }

  // Register or remove the handler to match the autoPip setting. Re-run when
  // the video changes, in case Netflix resets mediaSession handlers.
  function syncAutoPipHandler() {
    if (!autoPipSupported || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler(
        'enterpictureinpicture',
        NPIP.state.settings.autoPip ? onChromeAutoPip : null,
      );
      if (!loggedRegistration && NPIP.state.settings.autoPip) {
        loggedRegistration = true;
        console.info(LOG_PREFIX, "registered Chrome's automatic PiP handler");
      }
    } catch {
      autoPipSupported = false; // this Chrome doesn't know the action
      console.info(LOG_PREFIX, "Chrome's automatic PiP is not available in this browser");
    }
  }

  function onFocus({ focused, reason }) {
    if (!focused) {
      // On tab switches Chrome's automatic PiP has usually opened PiP already
      // (the worker's message arrives after a short debounce), so this is
      // skipped; otherwise it is a best-effort attempt.
      tryAutoEnter(reason);
    } else if (NPIP.state.settings.exitPipOnReturn && NPIP.pip.openedByUs()) {
      NPIP.pip.exit();
    }
  }

  function init() {
    syncAutoPipHandler();
    NPIP.bus.on('video', syncAutoPipHandler);
    NPIP.bus.on('settings', (_settings, changedKeys) => {
      if (changedKeys.includes('autoPip')) syncAutoPipHandler();
    });
    NPIP.bus.on('focus', onFocus);
  }

  NPIP.focusManager = { init };
})();
