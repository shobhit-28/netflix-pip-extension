// Helpers for Netflix's player: finding elements and controlling playback.
// No state; see video-detector.js for tracking the video over time.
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

  // Id of the title being watched (changes per episode), or null.
  function currentWatchId() {
    return location.pathname.match(/^\/watch\/(\d+)/)?.[1] || null;
  }

  // Rendered on the page (not display:none or detached). Works in background
  // tabs too, since layout is still computed there.
  function isVisible(el) {
    return Boolean(el?.isConnected) && el.getClientRects().length > 0;
  }

  // First visible button matching one of `selectors`, else the first visible
  // button whose text or aria-label matches `textPattern`. Searches the
  // player only. Returns null off watch pages.
  function findButton(selectors, textPattern) {
    if (!isWatchPage()) return null;
    const scope = findPlayerRoot() || document;
    for (const selector of selectors) {
      for (const el of scope.querySelectorAll(selector)) {
        if (isVisible(el)) return el;
      }
    }
    if (!textPattern) return null;
    for (const el of scope.querySelectorAll('button, [role="button"]')) {
      const label = el.getAttribute('aria-label') || el.textContent || '';
      if (textPattern.test(label) && isVisible(el)) return el;
    }
    return null;
  }

  // The main video on a watch page, or null. If several <video> elements
  // exist, prefer one with loaded media, then the biggest on screen.
  // `exclude`: a WeakSet of elements to skip (old videos handed back to
  // the page after a swap; see pip-manager.js).
  function findVideo(exclude) {
    if (!isWatchPage()) return null;
    const scope = findPlayerRoot() || document;
    const videos = [...scope.querySelectorAll(S.VIDEO)].filter((v) => !exclude?.has(v));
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
  // Returns { ok, value?, error? }.
  function sendCommand(command, { quiet = false } = {}) {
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
    if (!result.ok && !quiet) console.warn(NPIP.constants.LOG_PREFIX, 'player command failed', command, result.error);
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

  // --- What's playing -----------------------------------------------------
  //
  // getTitleInfo() returns
  //   { type: 'movie', id, title }
  //   { type: 'show', id, title, isLastEpisode: true | false | null (unknown),
  //     season?, episode?, episodeTitle?, next?: { season, episode, title } }
  // or null if Netflix's data can't be read (yet). id is the show's or movie's.
  //
  // Source: the player's own state (via the page bridge). If that lacks the
  // episode list, Netflix's metadata API, fetched once per episode in the
  // background; until it arrives, the answer may be partial or null.

  // Turn trimmed metadata (see netflix-page-bridge.js) into title info.
  function parseTitleInfo(video, watchId) {
    if (!video?.type) return null;
    if (video.type !== 'show') return { type: video.type, id: video.id, title: video.title };
    const episodes = (video.seasons || []).flatMap((season, si) =>
      (season.episodes || []).map((ep, ei) => ({
        id: Number(ep.id),
        season: Number(season.seq) || si + 1,
        episode: Number(ep.seq) || ei + 1,
        title: ep.title || '',
      })),
    );
    const info = { type: 'show', id: video.id, title: video.title, isLastEpisode: null };
    const index = episodes.findIndex((ep) => ep.id === watchId);
    if (index < 0) return info;
    const current = episodes[index];
    const next = episodes[index + 1];
    info.isLastEpisode = !next;
    info.season = current.season;
    info.episode = current.episode;
    if (current.title) info.episodeTitle = current.title;
    if (next) info.next = { season: next.season, episode: next.episode, title: next.title };
    return info;
  }

  // Same shape as the bridge's trimVideo, from the API's JSON.
  function trimApiVideo(video) {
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

  const RETRY_FETCH_MS = 30000;
  // watchId -> { video?, pending?, failedAt? }
  const fetched = new Map();

  async function fetchMetadata(watchId) {
    const entry = { pending: true };
    fetched.set(watchId, entry);
    const buildId = sendCommand({ action: 'getBuildId' }, { quiet: true }).value;
    const bases = ['release', buildId].filter(Boolean);
    for (const base of bases) {
      try {
        const res = await fetch(
          `/nq/website/memberapi/${base}/metadata?movieid=${watchId}`,
          { credentials: 'include' },
        );
        if (!res.ok) continue;
        const video = trimApiVideo((await res.json())?.video);
        if (!video) continue;
        fetched.set(watchId, { video });
        NPIP.bus?.emit('title-info');
        return;
      } catch {
        /* try the next URL */
      }
    }
    fetched.set(watchId, { failedAt: Date.now() });
    console.info(NPIP.constants.LOG_PREFIX, 'could not load Netflix’s episode list');
  }

  function getTitleInfo() {
    const watchId = Number(currentWatchId());
    if (!watchId) return null;

    const live = sendCommand({ action: 'getVideoMetadata' }, { quiet: true });
    const fromPlayer = live.ok ? parseTitleInfo(live.value, watchId) : null;
    if (fromPlayer && (fromPlayer.type !== 'show' || fromPlayer.isLastEpisode !== null)) {
      return fromPlayer;
    }

    const entry = fetched.get(watchId);
    if (entry?.video) return parseTitleInfo(entry.video, watchId) || fromPlayer;
    if (!entry || (entry.failedAt && Date.now() - entry.failedAt > RETRY_FETCH_MS)) {
      fetchMetadata(watchId);
    }
    return fromPlayer;
  }

  // Go to the next episode the way a viewer would: the "Next Episode" button
  // over the credits if it's showing, else the ⏭ button in Netflix's control
  // bar. That bar only exists after mouse movement over the player, so fake
  // some and wait briefly for it. Resolves true if a button was clicked.
  async function playNextEpisode() {
    const seamless = findButton(S.NEXT_EPISODE);
    if (seamless) {
      seamless.click();
      return true;
    }
    const root = findPlayerRoot();
    for (let i = 0; i < 10; i++) {
      const button = findButton(S.NEXT_EPISODE_CONTROL);
      if (button) {
        button.click();
        return true;
      }
      if (root) {
        const rect = root.getBoundingClientRect();
        const at = { clientX: rect.left + rect.width / 2 + (i % 2), clientY: rect.top + rect.height / 2 };
        root.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, ...at }));
        root.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, ...at }));
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    console.warn(NPIP.constants.LOG_PREFIX, 'could not find Netflix’s next episode button');
    return false;
  }

  // What to show as the title of what's playing:
  //   { title: 'Show name', detail: 'S1:E3 · Episode name' } (detail may be '')
  //   null if unknown. Uses Netflix's metadata, else the player's title text.
  function describePlaying(info = getTitleInfo()) {
    if (info?.title) {
      if (info.type !== 'show' || !info.episode) return { title: info.title, detail: '' };
      const code = `S${info.season}:E${info.episode}`;
      return { title: info.title, detail: info.episodeTitle ? `${code} · ${info.episodeTitle}` : code };
    }
    const el = document.querySelector(S.VIDEO_TITLE);
    const title = el?.querySelector('h4')?.textContent.trim();
    if (!title) return null;
    const detail = [...el.querySelectorAll('span')]
      .map((s) => s.textContent.trim())
      .filter(Boolean)
      .join(' · ');
    return { title, detail };
  }

  // { current: track | null, tracks: track[] } or null if unavailable, where
  // track = { id, lang, name, off, forced } (see netflix-page-bridge.js).
  function getSubtitleState() {
    const result = sendCommand({ action: 'getSubtitleState' });
    return result.ok ? result.value ?? null : null;
  }

  function setSubtitleTrack(trackId) {
    return sendCommand({ action: 'setSubtitleTrack', trackId }).ok;
  }

  // Current subtitle lines as Netflix draws them on the page (line breaks
  // kept, styling dropped). Empty when nothing is shown.
  function readSubtitleLines() {
    const root = S.TIMEDTEXT.map((sel) => document.querySelector(sel)).find(Boolean);
    if (!root) return [];
    const lines = [];
    let line = '';
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) line += child.nodeValue;
        else if (child.nodeName === 'BR') {
          lines.push(line);
          line = '';
        } else walk(child);
      }
    };
    // Each text container is a separate block (e.g. top and bottom captions).
    const blocks = root.querySelectorAll(S.TIMEDTEXT_BLOCK);
    for (const block of blocks.length ? blocks : [root]) {
      walk(block);
      lines.push(line);
      line = '';
    }
    return lines.map((l) => l.trim()).filter(Boolean);
  }

  NPIP.netflix = {
    isWatchPage,
    currentWatchId,
    isVisible,
    findButton,
    findPlayerRoot,
    findVideo,
    isPlaying,
    togglePlay,
    seekTo,
    seekBy,
    getTitleInfo,
    describePlaying,
    playNextEpisode,
    getSubtitleState,
    setSubtitleTrack,
    readSubtitleLines,
  };
})();
