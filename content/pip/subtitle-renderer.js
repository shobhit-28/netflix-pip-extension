// Shows subtitles inside the Document PiP window.
//
// Chrome's PiP doesn't show Netflix's subtitles, because Netflix draws them
// as page elements over the video, not into the video. While the video is in
// PiP, Netflix keeps drawing them on the (hidden) page, so we copy that text
// into the PiP window whenever it changes.
//
// If Netflix's subtitles are off, there is nothing to copy, so a track is
// switched on through Netflix's player while PiP is open, and switched back
// afterwards (unless `keepSubtitlesAfterPip`). Netflix's own subtitle choice
// is otherwise left alone: turning PiP subtitles off never turns off
// subtitles you enabled in Netflix.
//
// Not available in native PiP mode: Chrome's own PiP window can't show them.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { LOG_PREFIX } = NPIP.constants;

  const CSS = `
    #npip-subtitles {
      position: absolute; left: 4%; right: 4%; bottom: 6%;
      display: flex; flex-direction: column; align-items: center; gap: .15em;
      pointer-events: none; transition: bottom .2s;
      font: 600 clamp(13px, 6.5vh, 42px)/1.25 system-ui, sans-serif;
      color: #fff; text-align: center;
    }
    /* Move up out of the way of the controls while they are visible. */
    body.npip-show #npip-subtitles { bottom: 40px; }
    #npip-subtitles[hidden] { display: none; }
    #npip-subtitles span {
      background: rgba(0,0,0,.6); padding: .05em .4em; border-radius: 3px;
      text-shadow: 0 0 3px #000; white-space: pre-wrap;
    }
  `;

  // { layer, observer, lastText, restoreTrackId } while Document PiP is open.
  let active = null;

  // ---------------------------------------------------------------------------
  // Netflix subtitle track
  // ---------------------------------------------------------------------------

  const isShowing = (track) => Boolean(track) && !track.off && !track.forced;

  // Browser language first, then English, then anything.
  function pickTrack(tracks) {
    const usable = tracks.filter(isShowing);
    const prefix = (lang) => lang.toLowerCase().split('-')[0];
    const browser = prefix(navigator.language || 'en');
    return (
      usable.find((t) => prefix(t.lang) === browser) ||
      usable.find((t) => prefix(t.lang) === 'en') ||
      usable[0] ||
      null
    );
  }

  // Switch Netflix subtitles on if they are off, remembering how to undo it.
  function ensureNetflixSubtitlesOn() {
    const state = NPIP.netflix.getSubtitleState();
    if (!state) {
      console.info(LOG_PREFIX, "can't read Netflix's subtitle tracks; turn subtitles on in Netflix");
      return;
    }
    if (isShowing(state.current)) return; // already on: copy what Netflix shows

    const track = pickTrack(state.tracks);
    if (!track) {
      console.info(LOG_PREFIX, 'this title has no subtitles');
      return;
    }
    const undoId = state.current?.id ?? state.tracks.find((t) => t.off)?.id;
    if (NPIP.netflix.setSubtitleTrack(track.id)) {
      active.restoreTrackId = undoId ?? null;
      console.info(LOG_PREFIX, `turned on ${track.name || track.lang} subtitles for PiP`);
    }
  }

  function restoreNetflixSubtitles() {
    if (active?.restoreTrackId == null) return;
    if (NPIP.netflix.setSubtitleTrack(active.restoreTrackId)) {
      console.info(LOG_PREFIX, 'switched Netflix subtitles back');
    }
    active.restoreTrackId = null;
  }

  // ---------------------------------------------------------------------------
  // Copying text into the PiP window
  // ---------------------------------------------------------------------------

  function render() {
    if (!active) return;
    const lines = NPIP.netflix.readSubtitleLines();
    const text = lines.join('\n');
    if (text === active.lastText) return;
    active.lastText = text;
    const doc = active.layer.ownerDocument;
    active.layer.replaceChildren(
      ...lines.map((line) => Object.assign(doc.createElement('span'), { textContent: line })),
    );
  }

  function show() {
    if (!active || active.observer) return;
    ensureNetflixSubtitlesOn();
    active.observer = new MutationObserver(render);
    active.observer.observe(NPIP.netflix.findPlayerRoot() || document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    active.layer.hidden = false;
    render();
  }

  function hide() {
    if (!active) return;
    active.observer?.disconnect();
    active.observer = null;
    active.layer.hidden = true;
    active.layer.replaceChildren();
    active.lastText = '';
    restoreNetflixSubtitles(); // PiP subtitles off: undo what we switched on
  }

  // ---------------------------------------------------------------------------
  // PiP lifecycle
  // ---------------------------------------------------------------------------

  function onPipOpened() {
    const layer = NPIP.pip.subtitleLayer;
    if (!layer) {
      if (NPIP.state.settings.pipSubtitles) {
        console.info(LOG_PREFIX, 'subtitles are only available in Document PiP mode');
      }
      return;
    }
    const doc = layer.ownerDocument;
    doc.head.append(Object.assign(doc.createElement('style'), { textContent: CSS }));
    active = { layer, observer: null, lastText: '', restoreTrackId: null };
    if (NPIP.state.settings.pipSubtitles) show();
    else layer.hidden = true;
  }

  function onPipClosed() {
    if (!active) return;
    active.observer?.disconnect();
    if (!NPIP.state.settings.keepSubtitlesAfterPip) restoreNetflixSubtitles();
    active = null;
  }

  // After a video swap Netflix may have rebuilt its player, so watch the
  // new one (and make sure subtitles are still on for the new episode).
  function onPipVideoSwapped() {
    if (!active?.observer) return;
    active.observer.disconnect();
    active.observer = null;
    show();
  }

  function init() {
    NPIP.bus.on('pip', ({ active: open }) => (open ? onPipOpened() : onPipClosed()));
    NPIP.bus.on('pip-video', onPipVideoSwapped);
    NPIP.bus.on('settings', (settings, changedKeys) => {
      if (!active || !changedKeys.includes('pipSubtitles')) return;
      if (settings.pipSubtitles) show();
      else hide();
    });
  }

  NPIP.subtitles = { init };
})();
