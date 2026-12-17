// Skips end credits by clicking Netflix's "Next Episode" button, but only
// when another episode really follows. Registered with skip-manager.js.
//
// All of these must hold:
//   1. The "Next Episode" button over the credits is showing. Netflix only
//      shows it when there is a next episode, never for movies.
//   2. Netflix's own title data (read via the page bridge) doesn't say this
//      is a movie or the final episode. If that data can't be read, rule 1
//      alone decides.
//   3. The video is near its end, as a guard against clicking mid-episode.
//   4. The button has been showing for creditsSkipDelay seconds (setting),
//      so the start of the credits can play if you want.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const S = NPIP.selectors;
  const { LOG_PREFIX, CREDITS_MAX_REMAINING_SECONDS, CREDITS_MAX_REMAINING_FRACTION } =
    NPIP.constants;

  // Log each "not skipping" reason once per episode, not on every check.
  const logged = new Set();
  function logOnce(message) {
    const key = `${NPIP.netflix.currentWatchId()}:${message}`;
    if (logged.has(key)) return;
    logged.add(key);
    console.info(LOG_PREFIX, message);
  }

  function isNearEnd(video) {
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return false;
    const remaining = video.duration - video.currentTime;
    const limit = Math.max(
      CREDITS_MAX_REMAINING_SECONDS,
      video.duration * CREDITS_MAX_REMAINING_FRACTION,
    );
    return remaining <= limit;
  }

  // watchId -> when the "Next Episode" button was first seen.
  const firstSeen = new Map();

  function waitedLongEnough() {
    const delayMs = (Number(NPIP.state.settings.creditsSkipDelay) || 0) * 1000;
    if (!delayMs) return true;
    const id = NPIP.netflix.currentWatchId();
    if (!firstSeen.has(id)) firstSeen.set(id, Date.now());
    const left = delayMs - (Date.now() - firstSeen.get(id));
    if (left <= 0) return true;
    logOnce(`waiting ${delayMs / 1000}s before skipping credits`);
    NPIP.skip.checkAfter(left + 50);
    return false;
  }

  function shouldSkip() {
    if (!isNearEnd(NPIP.video.current)) {
      logOnce('not skipping credits: "Next Episode" button showed up early in the video');
      return false;
    }
    const info = NPIP.netflix.getTitleInfo();
    if (info?.type === 'movie') {
      logOnce('not skipping credits: this is a movie');
      return false;
    }
    if (info?.isLastEpisode === true) {
      logOnce('not skipping credits: this is the last episode');
      return false;
    }
    if (!info) logOnce('title data unavailable; deciding on credits from the "Next Episode" button');
    return waitedLongEnough();
  }

  (NPIP.skipDetectors ||= []).push({
    type: 'credits',
    setting: 'skipCredits',
    find: () => NPIP.netflix.findButton(S.NEXT_EPISODE),
    shouldSkip,
  });
})();
