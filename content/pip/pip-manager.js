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
// Bus event: 'pip' ({ active, mode? })
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { LOG_PREFIX, PIP_WINDOW_WIDTH } = NPIP.constants;

  // The PiP we opened: { mode, video, window?, placeholder?, stage?,
  // subtitleLayer?, abort }. null when none is open (or the user opened
  // Chrome's native PiP themselves).
  let session = null;
  let entering = null;
  let warnedBlocked = false;

  const isActive = () => Boolean(session) || Boolean(document.pictureInPictureElement);
  const openedByUs = () => Boolean(session);

  // -------------------------------------------------------------------------
  // Document PiP
  // -------------------------------------------------------------------------

  const PIP_CSS = `
    html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
    #npip-stage { position: relative; width: 100%; height: 100%; }
    /* Override Netflix's inline sizing/positioning of the video. */
    #npip-stage video {
      position: absolute !important; inset: 0 !important;
      width: 100% !important; height: 100% !important;
      object-fit: contain !important; transform: none !important;
    }
    #npip-subtitles {
      position: absolute; left: 0; right: 0; bottom: 8%;
      text-align: center; pointer-events: none;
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

  // Moving a playing element between documents can pause it; resume if so.
  function resumeIfPaused(video, wasPlaying) {
    if (!wasPlaying) return;
    setTimeout(() => {
      if (video.paused) video.play().catch(() => {});
    }, 0);
  }

  async function enterDocument(video) {
    const pipWindow = await documentPictureInPicture.requestWindow(windowSize(video));
    try {
      const { stage, subtitleLayer } = buildPipDocument(pipWindow.document);
      const abort = new AbortController();
      NPIP.pipControls.mount(pipWindow.document, stage, video, abort.signal);

      // Move the video, leaving a placeholder where it was.
      const wasPlaying = NPIP.netflix.isPlaying(video);
      const placeholder = document.createComment('netflix-pip placeholder');
      video.before(placeholder);
      stage.prepend(video);
      resumeIfPaused(video, wasPlaying);

      session = { mode: 'document', video, window: pipWindow, placeholder, stage, subtitleLayer, abort };
      pipWindow.addEventListener('pagehide', onDocumentPipClosed, { once: true });
    } catch (err) {
      pipWindow.close();
      throw err;
    }
  }

  // Fires however the window closes: our exit(), the user's close or
  // "back to tab" button, or the page navigating away.
  function onDocumentPipClosed() {
    const s = session;
    if (!s || s.mode !== 'document') return;
    session = null;
    s.abort.abort();

    const wasPlaying = NPIP.netflix.isPlaying(s.video);
    if (s.placeholder.isConnected) {
      s.placeholder.replaceWith(s.video);
      resumeIfPaused(s.video, wasPlaying);
    }
    // If the placeholder is gone, Netflix tore down the player meanwhile;
    // the old video is discarded along with the PiP document.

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
      session.window.close(); // pagehide puts the video back
    } else if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch((err) =>
        console.warn(LOG_PREFIX, 'could not exit PiP', err),
      );
    }
  }

  function init() {
    // If Netflix swaps in a new <video> (e.g. next episode) while ours is in
    // the Document PiP window, the PiP would show a dead player. Close it so
    // the new video plays on the page. (Reopening needs a user gesture.)
    NPIP.bus.on('video', (video) => {
      if (session?.mode === 'document' && video && video !== session.video) {
        console.info(LOG_PREFIX, 'Netflix replaced the video; closing PiP');
        exit();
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
