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

    // Skip buttons Netflix overlays on the player. data-uia attributes don't
    // depend on the interface language, so they come first; the text patterns
    // are an English-only fallback, matched against a button's text or
    // aria-label.
    SKIP_INTRO: ['[data-uia="player-skip-intro"]'],
    SKIP_INTRO_TEXT: /^\s*skip\s+intro\s*$/i,
    SKIP_RECAP: ['[data-uia="player-skip-recap"]', '[data-uia="player-skip-preplay"]'],
    SKIP_RECAP_TEXT: /^\s*skip\s+recap\s*$/i,

    // "Next Episode" button Netflix shows over the credits (the -draining
    // variant is the one with the countdown). No text fallback on purpose:
    // the player's always-present "next episode" control has the same label,
    // and clicking that mid-episode would be wrong.
    NEXT_EPISODE: [
      '[data-uia="next-episode-seamless-button"]',
      '[data-uia="next-episode-seamless-button-draining"]',
    ],

    // The "next episode" button in the player's control bar. Netflix only
    // renders the control bar after mouse movement over the player.
    NEXT_EPISODE_CONTROL: ['[data-uia="control-next"]'],

    // Where Netflix draws subtitles on the page, and each positioned block
    // of text inside it.
    TIMEDTEXT: ['.player-timedtext', '[data-uia="player-timedtext"]'],
    TIMEDTEXT_BLOCK: '.player-timedtext-text-container',
    // Title shown in the player's controls bar: <h4>Show</h4><span>E3</span><span>Name</span>
    VIDEO_TITLE: '[data-uia="video-title"]',
  });
})();
