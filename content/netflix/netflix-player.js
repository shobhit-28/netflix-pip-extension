// Read-only helpers for Netflix's player. No state; see video-detector.js
// for tracking the current video over time.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const S = NPIP.selectors;

  function isWatchPage() {
    return S.WATCH_PATH.test(location.pathname);
  }

  function findPlayerRoot() {
    for (const selector of S.PLAYER_ROOT) {
      const el = document.querySelector(selector);
      if (el) return el;
    }
    return null;
  }

  // The main video on a watch page, or null. If several <video> elements
  // exist, prefer one with loaded media, then the biggest on screen.
  function findVideo() {
    if (!isWatchPage()) return null;
    const scope = findPlayerRoot() || document;
    const videos = [...scope.querySelectorAll(S.VIDEO)];
    if (videos.length <= 1) return videos[0] || null;

    const score = (v) =>
      (v.readyState > 0 ? 1e9 : 0) + v.clientWidth * v.clientHeight;
    return videos.reduce((best, v) => (score(v) > score(best) ? v : best));
  }

  // "Playing" means the viewer intends playback: buffering still counts.
  function isPlaying(video) {
    return Boolean(video) && !video.paused && !video.ended;
  }

  // Send a command to Netflix's player through netflix-page-bridge.js.
  // Events dispatch synchronously, so the result is known on return.
  // Returns { ok, error? }.
  function sendCommand(command) {
    if (!document.documentElement.dataset.npipBridge) {
      return { ok: false, error: 'page bridge not loaded' };
    }
    let result = { ok: false, error: 'no reply from page bridge' };
    const onResult = (e) => {
      try {
        result = JSON.parse(e.detail);
      } catch {
        /* keep default */
      }
    };
    document.addEventListener('npip:command-result', onResult, { once: true });
    document.dispatchEvent(new CustomEvent('npip:command', { detail: JSON.stringify(command) }));
    document.removeEventListener('npip:command-result', onResult);
    if (!result.ok) console.warn(NPIP.constants.LOG_PREFIX, 'player command failed', command, result.error);
    return result;
  }

  // Prefer Netflix's player API so its UI and state stay in sync; fall back
  // to the element (play/pause on it is safe, unlike seeking).
  function togglePlay(video) {
    if (!video) return;
    const action = video.paused ? 'play' : 'pause';
    if (sendCommand({ action }).ok) return;
    if (action === 'play') video.play().catch(() => {});
    else video.pause();
  }

  // Seek to `seconds` on the video's timeline. Never sets video.currentTime:
  // that crashes Netflix playback.
  function seekTo(video, seconds) {
    if (!video) return false;
    const max = Number.isFinite(video.duration) ? video.duration : Infinity;
    const target = Math.min(Math.max(0, seconds), max);
    return sendCommand({ action: 'seek', ms: target * 1000 }).ok;
  }

  function seekBy(video, deltaSeconds) {
    return video ? seekTo(video, video.currentTime + deltaSeconds) : false;
  }

  NPIP.netflix = {
    isWatchPage,
    findPlayerRoot,
    findVideo,
    isPlaying,
    togglePlay,
    seekTo,
    seekBy,
  };
})();
