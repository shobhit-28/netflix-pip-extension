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
      // popup -> content: what's playing in this tab, for per-show settings.
      GET_NOW_PLAYING: 'npip:get-now-playing',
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
      // Show subtitles inside the PiP window. If Netflix's subtitles are off,
      // they are switched on for as long as PiP is open.
      pipSubtitles: true,
      // After PiP closes, keep Netflix subtitles that were switched on for
      // PiP. Off: switch Netflix back to how it was. Netflix subtitles you
      // turned on yourself are never touched either way.
      keepSubtitlesAfterPip: false,
      skipIntro: true,
      skipRecap: true,
      skipCredits: true, // only when a next episode exists; never movies/finales
      // Seconds to let the credits run before skipping them ('0' = right away).
      creditsSkipDelay: '0',
    }),

    // Per-show settings live in chrome.storage.sync under SHOW_KEY_PREFIX +
    // Netflix's show (or movie) id, as { title, skipIntro?, skipRecap?,
    // skipCredits? }. A value present there wins over the general setting.
    SHOW_KEY_PREFIX: 'show:',
    SHOW_SETTING_KEYS: Object.freeze(['skipIntro', 'skipRecap', 'skipCredits']),

    // Playback speeds the PiP speed button cycles through.
    PLAYBACK_RATES: Object.freeze([1, 1.25, 1.5, 1.75, 2, 0.75]),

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

    // Skip buttons: how soon to react after the DOM changes, how long to wait
    // before clicking again if a button is still there, and how many tries.
    SKIP_CHECK_DELAY_MS: 200,
    SKIP_RETRY_MS: 1500,
    SKIP_MAX_ATTEMPTS: 3,

    // Credits are only skipped near the end of an episode: within this many
    // seconds, or this fraction of the runtime, whichever is larger.
    CREDITS_MAX_REMAINING_SECONDS: 300,
    CREDITS_MAX_REMAINING_FRACTION: 0.15,

    LOG_PREFIX: '[Netflix PiP]',
  });
})();
