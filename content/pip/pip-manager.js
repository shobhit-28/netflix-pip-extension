// Opens and closes Picture-in-Picture for Netflix's video.
//
// Two modes (setting `pipMode`):
//   document: Document Picture-in-Picture. Netflix's own <video> element is
//             moved into a small always-on-top window that we control, which
//             leaves room for our own subtitles (step 5) and controls. A
//             placeholder marks its spot on the page; closing the window puts
//             it back.
//   native:   Chrome's built-in video PiP (video.requestPictureInPicture()).
//
// Both need a user gesture ("transient activation"). Chrome grants one when
// it calls our mediaSession 'enterpictureinpicture' handler on a tab switch
// (see focus-manager.js); otherwise the request is usually refused.
//
// Bus events: 'pip' ({ active, mode? }), 'pip-video' (video) when the video
// shown in the Document PiP window is swapped for a new one.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { LOG_PREFIX, PIP_WINDOW_WIDTH } = NPIP.constants;

  // The PiP we opened: { mode, video, window?, placeholder?, stage?,
  // subtitleLayer?, abort }. null when none is open (or the user opened
  // Chrome's native PiP themselves).
  let session = null;
  let entering = null;
  let warnedBlocked = false;
  // Set while exit() closes the window (you came back to the tab), so the
  // close isn't taken for the user pressing ✕.
  let closingOurselves = false;

  // After the PiP window closes, how long to wait for Chrome to bring the
  // Netflix tab to the front ("back to tab") before deciding it was ✕.
  const BACK_TO_TAB_WAIT_MS = 400;

  const isActive = () => Boolean(session) || Boolean(document.pictureInPictureElement);
  const openedByUs = () => Boolean(session);

  // -------------------------------------------------------------------------
  // Document PiP
  // -------------------------------------------------------------------------

  const PIP_CSS = `
    html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
    #npip-stage { position: relative; width: 100%; height: 100%; }
    /* Override Netflix's inline sizing/positioning of the video. "contain"
       always shows the whole picture, never cropped. If the window's shape
       differs from the video's (after a resize), snapToVideo fixes it. */
    #npip-stage video {
      position: absolute !important; inset: 0 !important;
      width: 100% !important; height: 100% !important;
      object-fit: contain !important; transform: none !important;
    }
  `;

  function buildPipDocument(doc) {
    doc.title = 'Netflix PiP';
    const style = doc.createElement('style');
    style.textContent = PIP_CSS;
    doc.head.append(style);

    const stage = doc.createElement('div');
    stage.id = 'npip-stage';
    const subtitleLayer = doc.createElement('div');
    subtitleLayer.id = 'npip-subtitles';
    stage.append(subtitleLayer);
    doc.body.append(stage);
    return { stage, subtitleLayer };
  }

  function windowSize(video) {
    const ratio =
      video.videoWidth && video.videoHeight ? video.videoHeight / video.videoWidth : 9 / 16;
    return { width: PIP_WINDOW_WIDTH, height: Math.round(PIP_WINDOW_WIDTH * ratio) };
  }

  // Make the window's height match the video's shape for its current width.
  // Chrome only lets a PiP window resize itself right after a click or key
  // press in it (dragging the window edge doesn't count, and there is no way
  // to lock its aspect ratio), so this runs on pointerdown and keydown.
  function snapToVideo(pipWindow, video) {
    if (!video.videoWidth || !video.videoHeight) return;
    const wanted = Math.round((pipWindow.innerWidth * video.videoHeight) / video.videoWidth);
    const diff = wanted - pipWindow.innerHeight;
    if (Math.abs(diff) <= 3) return;
    try {
      pipWindow.resizeBy(0, diff);
    } catch {
      /* NotAllowedError: no user gesture; the next click will do it */
    }
  }

  // Moving a playing element between documents can pause it; resume if so.
  function resumeIfPaused(video, wasPlaying) {
    if (!wasPlaying) return;
    setTimeout(() => {
      if (video.paused) video.play().catch(() => {});
    }, 0);
  }

  // Move `video` from the page into the PiP stage, leaving a placeholder
  // comment where it was so it can be put back. Returns the placeholder.
  function moveIntoPip(video, stage) {
    const wasPlaying = NPIP.netflix.isPlaying(video);
    const placeholder = document.createComment('netflix-pip placeholder');
    video.before(placeholder);
    stage.prepend(video);
    resumeIfPaused(video, wasPlaying);
    return placeholder;
  }

  // (Re)connect the controls and window snapping to the session's current
  // video. Run again when the video is swapped for the next episode's.
  function bindVideo(s) {
    s.videoAbort?.abort();
    s.videoAbort = new AbortController();
    const { signal } = s.videoAbort;
    const video = s.video;

    s.stage.querySelector('#npip-controls')?.remove();
    NPIP.pipControls.mount(s.window.document, s.stage, video, signal);
    s.window.document.addEventListener(
      'pointerdown',
      (e) => {
        // Not while grabbing the seek bar: the window would move under it.
        if (e.target?.id !== 'npip-seek') snapToVideo(s.window, video);
      },
      { capture: true, signal },
    );
    s.window.document.addEventListener('keydown', () => snapToVideo(s.window, video), {
      capture: true,
      signal,
    });
  }

  async function enterDocument(video) {
    const pipWindow = await documentPictureInPicture.requestWindow(windowSize(video));
    try {
      const { stage, subtitleLayer } = buildPipDocument(pipWindow.document);
      const placeholder = moveIntoPip(video, stage);
      session = {
        mode: 'document',
        video,
        window: pipWindow,
        placeholder,
        stage,
        subtitleLayer,
        abort: new AbortController(),
        videoAbort: null,
      };
      bindVideo(session);
      pipWindow.addEventListener('pagehide', onDocumentPipClosed, { once: true });
    } catch (err) {
      session = null;
      pipWindow.close();
      throw err;
    }
  }

  // Netflix created a new <video> (next episode, or after some seeks):
  // show it in the open PiP window instead of the old one. No user gesture is
  // needed because the window is already open.
  function swapVideo(newVideo) {
    const s = session;
    const old = s.video;
    const oldPlaceholder = s.placeholder;

    s.placeholder = moveIntoPip(newVideo, s.stage);
    s.video = newVideo;
    bindVideo(s);

    // Hand the old element back to the page (paused) so Netflix can clean
    // it up as it expects, and stop treating it as the player's video.
    if (!old.paused) old.pause();
    if (oldPlaceholder.isConnected) oldPlaceholder.replaceWith(old);
    else old.remove();
    NPIP.video.retire(old);

    console.info(LOG_PREFIX, 'Netflix loaded a new video; moved it into PiP');
    NPIP.bus.emit('pip-video', newVideo);
  }

  // Fires however the window closes: our exit(), the user's close or
  // "back to tab" button, or the page navigating away.
  function onDocumentPipClosed() {
    const s = session;
    if (!s || s.mode !== 'document') return;
    session = null;
    s.abort.abort();
    s.videoAbort?.abort();

    const wasPlaying = NPIP.netflix.isPlaying(s.video);
    if (s.placeholder.isConnected) {
      s.placeholder.replaceWith(s.video);
      resumeIfPaused(s.video, wasPlaying);
    }
    // If the placeholder is gone, Netflix tore down the player meanwhile;
    // the old video is discarded along with the PiP document.

    // Closed with ✕ while you're elsewhere: pause, like Chrome's own PiP.
    // "Back to tab" shows the Netflix tab, so playback goes on there.
    if (!closingOurselves && wasPlaying) {
      const video = s.video;
      setTimeout(() => {
        if (document.hidden && NPIP.netflix.isPlaying(video)) {
          NPIP.netflix.togglePlay(video);
          console.info(LOG_PREFIX, 'PiP closed with ✕; paused');
        }
      }, BACK_TO_TAB_WAIT_MS);
    }
    closingOurselves = false;

    console.info(LOG_PREFIX, 'PiP closed');
    NPIP.bus.emit('pip', { active: false });
  }

  // -------------------------------------------------------------------------
  // Native PiP
  // -------------------------------------------------------------------------

  async function enterNative(video) {
    video.disablePictureInPicture = false;
    await video.requestPictureInPicture();
    const abort = new AbortController();
    session = { mode: 'native', video, abort };
    video.addEventListener('leavepictureinpicture', onNativePipClosed, {
      once: true,
      signal: abort.signal,
    });
  }

  function onNativePipClosed() {
    if (!session || session.mode !== 'native') return;
    session.abort.abort();
    session = null;
    console.info(LOG_PREFIX, 'PiP closed');
    NPIP.bus.emit('pip', { active: false });
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  function explainBlocked(trigger) {
    if (warnedBlocked) {
      console.debug(LOG_PREFIX, 'PiP blocked (no user gesture)', trigger);
      return;
    }
    warnedBlocked = true;
    console.warn(
      LOG_PREFIX,
      `Chrome blocked PiP (trigger: ${trigger}) because it needs a user gesture. ` +
        'Tab switches can open PiP automatically when Chrome allows ' +
        '"Automatic picture-in-picture" for netflix.com (site settings). ' +
        'Switching to another window or app cannot open PiP.',
    );
  }

  // Returns true if PiP is open afterwards.
  async function enter({ trigger = 'unknown' } = {}) {
    if (entering) return entering;
    if (isActive()) return true;
    const video = NPIP.video.current;
    if (!video) return false;

    entering = (async () => {
      const wantDocument =
        NPIP.state.settings.pipMode === 'document' && 'documentPictureInPicture' in window;
      try {
        if (wantDocument) {
          try {
            await enterDocument(video);
          } catch (err) {
            if (err?.name === 'NotAllowedError') throw err; // native would fail too
            console.warn(LOG_PREFIX, 'Document PiP failed, trying native PiP', err);
            await enterNative(video);
          }
        } else {
          await enterNative(video);
        }
        console.info(LOG_PREFIX, 'PiP opened', { mode: session.mode, trigger });
        NPIP.bus.emit('pip', { active: true, mode: session.mode });
        return true;
      } catch (err) {
        if (err?.name === 'NotAllowedError') explainBlocked(trigger);
        else console.error(LOG_PREFIX, 'could not open PiP', err);
        return false;
      } finally {
        entering = null;
      }
    })();
    return entering;
  }

  async function exit() {
    if (session?.mode === 'document') {
      closingOurselves = true;
      session.window.close(); // pagehide puts the video back
    } else if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch((err) =>
        console.warn(LOG_PREFIX, 'could not exit PiP', err),
      );
    }
  }

  function init() {
    // If Netflix swaps in a new <video> (e.g. next episode) while ours is in
    // the Document PiP window, move the new one into the window so PiP keeps
    // going. (A null video is a transition; the old one stays meanwhile.)
    NPIP.bus.on('video', (video) => {
      if (
        session?.mode === 'document' &&
        video &&
        video !== session.video &&
        video.ownerDocument === document
      ) {
        swapVideo(video);
      }
    });
  }

  NPIP.pip = {
    init,
    enter,
    exit,
    isActive,
    openedByUs,
    // For subtitles (step 5): the layer to draw into while Document PiP is open.
    get subtitleLayer() {
      return session?.subtitleLayer || null;
    },
  };
})();
