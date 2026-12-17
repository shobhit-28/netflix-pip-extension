// Keeps track of Netflix's current <video> element and whether it is playing.
//
// Netflix is a single-page app: the video element appears, disappears and may
// be replaced (navigation, next episode) without a page load, so we watch
// the DOM and re-check after changes.
//
// Bus events:
//   'video'    (video | null)  the current video element changed
//   'playback' (playing: bool) the current video started or stopped playing
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { VIDEO_CHECK_DELAY_MS, LOG_PREFIX } = NPIP.constants;

  const MEDIA_EVENTS = ['play', 'playing', 'pause', 'ended', 'emptied', 'loadstart'];

  let current = null;
  // Old elements that must not be picked up again (see retire()).
  const retired = new WeakSet();
  let lastPlaying = false;
  let checkTimer = null;

  function emitPlayback() {
    const playing = NPIP.netflix.isPlaying(current);
    if (playing === lastPlaying) return;
    lastPlaying = playing;
    NPIP.bus.emit('playback', playing);
  }

  function setVideo(video) {
    if (video === current) return;
    MEDIA_EVENTS.forEach((e) => current?.removeEventListener(e, emitPlayback));
    current = video;
    MEDIA_EVENTS.forEach((e) => current?.addEventListener(e, emitPlayback));
    console.info(LOG_PREFIX, video ? 'video found' : 'video gone');
    NPIP.bus.emit('video', current);
    emitPlayback();
  }

  function check() {
    checkTimer = null;
    let video = NPIP.netflix.findVideo(retired);
    // While shown in a Document PiP window, the video is still connected but
    // lives in the PiP document, so the page itself has no video. Keep it.
    if (!video && current?.isConnected && current.ownerDocument !== document) {
      video = current;
    }
    setVideo(video);
  }

  // setTimeout, not requestAnimationFrame: rAF doesn't run in hidden tabs.
  function scheduleCheck() {
    if (checkTimer === null) checkTimer = setTimeout(check, VIDEO_CHECK_DELAY_MS);
  }

  function init() {
    new MutationObserver(scheduleCheck).observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    window.addEventListener('popstate', scheduleCheck);
    check();
  }

  NPIP.video = {
    init,
    get current() {
      return current;
    },
    isPlaying: () => NPIP.netflix.isPlaying(current),
    // Ignore this element from now on (an old video handed back to the page).
    retire: (video) => retired.add(video),
  };
})();
