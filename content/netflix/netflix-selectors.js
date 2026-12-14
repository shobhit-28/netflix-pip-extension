// Everything that depends on Netflix's page structure lives here, so it can
// be fixed in one place when Netflix changes its markup.
//
// Selectors are tried in order; the first match wins. They are best guesses
// and must be checked against the live player (DevTools > Elements).
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});

  NPIP.selectors = Object.freeze({
    // Playback pages look like /watch/81234567. Browse pages also contain
    // <video> elements (trailers in the billboard and hover previews), so
    // videos are only taken from watch pages.
    WATCH_PATH: /^\/watch\/\d+/,

    // Container of the main player. Narrows the search for <video>.
    PLAYER_ROOT: ['[data-uia="watch-video"]', '.watch-video', '[data-uia="player"]'],

    VIDEO: 'video',
  });
})();
