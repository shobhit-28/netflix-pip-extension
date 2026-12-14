// Runs in the page's MAIN world (see manifest), not the extension's isolated
// world, because Netflix's player API is a page global (window.netflix).
//
// Why: setting video.currentTime directly makes Netflix stop with an error
// (M7375). Seeking has to go through Netflix's own player.
//
// Protocol (strings only, so the data crosses worlds intact):
//   extension -> page: document event 'npip:command', detail = JSON
//                      { action: 'seek', ms } | { action: 'play' } | { action: 'pause' }
//   page -> extension: document event 'npip:command-result', detail = JSON
//                      { action, ok, error? }
// The bridge marks itself ready with <html data-npip-bridge="1">.
(() => {
  if (document.documentElement.dataset.npipBridge) return;
  document.documentElement.dataset.npipBridge = '1';

  function getPlayer() {
    const videoPlayer = window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
    if (!videoPlayer) return null;
    const ids = videoPlayer.getAllPlayerSessionIds?.() || [];
    // Prefer the session of the main watch player over e.g. previews.
    const id = ids.find((s) => String(s).includes('watch')) || ids[ids.length - 1];
    return id ? videoPlayer.getVideoPlayerBySessionId(id) : null;
  }

  function run({ action, ms }) {
    const player = getPlayer();
    if (!player) throw new Error('Netflix player API not found');
    switch (action) {
      case 'seek':
        player.seek(Math.max(0, Math.round(ms)));
        return;
      case 'play':
        player.play();
        return;
      case 'pause':
        player.pause();
        return;
      default:
        throw new Error(`unknown action ${action}`);
    }
  }

  document.addEventListener('npip:command', (event) => {
    let command = {};
    let result;
    try {
      command = JSON.parse(event.detail);
      run(command);
      result = { action: command.action, ok: true };
    } catch (err) {
      result = { action: command.action, ok: false, error: String(err?.message || err) };
    }
    document.dispatchEvent(
      new CustomEvent('npip:command-result', { detail: JSON.stringify(result) }),
    );
  });
})();
