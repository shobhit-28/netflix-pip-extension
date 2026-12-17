// Runs in the page's MAIN world (see manifest), not the extension's isolated
// world, because Netflix's player API is a page global (window.netflix).
//
// Why: setting video.currentTime directly makes Netflix stop with an error
// (M7375). Seeking has to go through Netflix's own player.
//
// Protocol (strings only, so the data crosses worlds intact):
//   extension -> page: document event 'npip:command', detail = JSON
//                      { action: 'seek', ms } | { action: 'play' } | { action: 'pause' }
//                      | { action: 'getVideoMetadata' } | { action: 'getBuildId' }
//                      | { action: 'getSubtitleState' }
//                      | { action: 'setSubtitleTrack', trackId }
//   page -> extension: document event 'npip:command-result', detail = JSON
//                      { action, ok, value?, error? }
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

  // Netflix's metadata for what's playing, trimmed to plain data:
  //   { type: 'show' | 'movie', id, title,
  //     seasons: [{ seq, episodes: [{ id, seq, title }] }] }
  // or null if the player hasn't got it. Parsed in netflix-player.js.
  function trimVideo(video) {
    if (!video?.type) return null;
    return {
      type: video.type,
      id: video.id != null ? String(video.id) : '',
      title: typeof video.title === 'string' ? video.title : '',
      seasons: (video.seasons || []).map((season) => ({
        seq: season.seq,
        episodes: (season.episodes || []).map((ep) => ({
          id: Number(ep.episodeId ?? ep.id),
          seq: ep.seq,
          title: typeof ep.title === 'string' ? ep.title : '',
        })),
      })),
    };
  }

  function getVideoMetadata() {
    const state = window.netflix?.appContext?.state?.playerApp?.getState?.();
    const metadata = state?.videoPlayer?.videoMetadata;
    if (!metadata) return null;
    const watchId = Number(location.pathname.match(/^\/watch\/(\d+)/)?.[1]);
    const entries = metadata[watchId] ? [metadata[watchId]] : Object.values(metadata);
    for (const entry of entries) {
      const video = trimVideo(
        entry?._metadata?.video || entry?.getMetadata?.()?._metadata?.video || entry?.video,
      );
      if (video) return video;
    }
    return null;
  }

  // Version id of Netflix's web app, part of its API URLs.
  const getBuildId = () =>
    window.netflix?.reactContext?.models?.serverDefs?.data?.BUILD_IDENTIFIER || null;

  // Subtitle tracks, as plain data:
  //   { id, lang, name, off (the "Off" entry), forced (forced narrative) }
  const describeTrack = (t) => ({
    id: t.trackId,
    lang: t.bcp47 || '',
    name: t.displayName || '',
    off: Boolean(t.isNoneTrack),
    forced: Boolean(t.isForcedNarrative),
  });

  function run({ action, ms, trackId }) {
    if (action === 'getVideoMetadata') return getVideoMetadata();
    if (action === 'getBuildId') return getBuildId();
    const player = getPlayer();
    if (!player) throw new Error('Netflix player API not found');
    switch (action) {
      case 'getSubtitleState': {
        const current = player.getTimedTextTrack?.();
        const tracks = player.getTimedTextTrackList?.() || [];
        return {
          current: current ? describeTrack(current) : null,
          tracks: tracks.map(describeTrack),
        };
      }
      case 'setSubtitleTrack': {
        const track = (player.getTimedTextTrackList?.() || []).find((t) => t.trackId === trackId);
        if (!track) throw new Error(`subtitle track ${trackId} not found`);
        player.setTimedTextTrack(track);
        return;
      }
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
      const value = run(command);
      result = { action: command.action, ok: true, value };
    } catch (err) {
      result = { action: command.action, ok: false, error: String(err?.message || err) };
    }
    document.dispatchEvent(
      new CustomEvent('npip:command-result', { detail: JSON.stringify(result) }),
    );
  });
})();
