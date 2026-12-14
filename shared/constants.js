// Shared constants. Loaded as a classic script in both the content-script
// world (via manifest) and the service worker (via importScripts), so
// everything hangs off a single global namespace: globalThis.NPIP.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});

  NPIP.constants = Object.freeze({
    NETFLIX_URL_PATTERN: 'https://www.netflix.com/*',

    // Message types exchanged between the service worker and content scripts.
    MSG: Object.freeze({
      // content -> background: content script loaded; reply carries focus state.
      CONTENT_READY: 'npip:content-ready',
      // content -> background: ask for this tab's current focus state.
      GET_FOCUS_STATE: 'npip:get-focus-state',
      // background -> content: the tab gained or lost focus.
      FOCUS_CHANGED: 'npip:focus-changed',
    }),

    // Why a Netflix tab lost focus.
    BLUR_REASON: Object.freeze({
      TAB_SWITCH: 'tab-switch', // another tab became active in the same window
      WINDOW_SWITCH: 'window-switch', // another Chrome window was focused
      BROWSER_BLUR: 'browser-blur', // Chrome lost focus (other app, PiP window, minimise)
    }),

    DEFAULT_SETTINGS: Object.freeze({
      autoPip: true, // enter PiP when Netflix loses focus while playing
      exitPipOnReturn: true, // leave PiP when Netflix regains focus
      // 'document': custom Document PiP window (room for subtitles/controls).
      // 'native': Chrome's built-in video PiP. Document falls back to native
      // if it is unavailable or fails.
      pipMode: 'document',
      pipSubtitles: true, // render subtitles inside the PiP window
      keepNetflixSubtitles: true, // leave Netflix's own subtitle setting untouched
      skipIntro: true,
      skipRecap: true,
      skipCredits: true, // only when a next episode exists; never movies/finales
    }),

    // Focus events often arrive in bursts (e.g. on macOS switching windows
    // fires WINDOW_ID_NONE then the new window). Wait this long to settle.
    FOCUS_DEBOUNCE_MS: 150,

    // Netflix's DOM changes constantly (subtitles, controls). Re-check for the
    // video at most this often after a burst of mutations.
    VIDEO_CHECK_DELAY_MS: 250,

    // Initial width of the Document PiP window; height follows the video's
    // aspect ratio.
    PIP_WINDOW_WIDTH: 480,

    // How far the PiP back/forward buttons and arrow keys jump.
    SEEK_STEP_SECONDS: 10,

    LOG_PREFIX: '[Netflix PiP]',
  });
})();
