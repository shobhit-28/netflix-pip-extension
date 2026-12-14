// Playback controls inside the Document PiP window: seek bar with times,
// back/forward buttons and play/pause, plus keyboard shortcuts:
//   Space        play / pause
//   Left/Right   back / forward SEEK_STEP_SECONDS
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { SEEK_STEP_SECONDS } = NPIP.constants;

  const CSS = `
    #npip-controls {
      position: absolute; left: 0; right: 0; bottom: 0;
      padding: 18px 12px 8px;
      background: linear-gradient(transparent, rgba(0,0,0,.85));
      color: #fff; font: 12px system-ui, sans-serif;
      opacity: 0; transition: opacity .2s;
    }
    body:hover #npip-controls, body.npip-paused #npip-controls,
    body.npip-dragging #npip-controls { opacity: 1; }
    .npip-row { display: flex; align-items: center; gap: 8px; }
    .npip-progress { margin-bottom: 6px; }
    .npip-time { font-variant-numeric: tabular-nums; min-width: 3.2em; }
    .npip-time:last-child { text-align: right; }
    #npip-seek { flex: 1; margin: 0; accent-color: #e50914; cursor: pointer; }
    .npip-buttons { justify-content: center; gap: 14px; }
    .npip-buttons button {
      font: 600 13px system-ui, sans-serif; color: #fff;
      background: rgba(255,255,255,.15); border: 0; border-radius: 4px;
      min-width: 44px; padding: 5px 10px; cursor: pointer;
    }
    .npip-buttons button:hover { background: rgba(255,255,255,.3); }
  `;

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
    const s = Math.floor(seconds % 60);
    const m = Math.floor((seconds / 60) % 60);
    const h = Math.floor(seconds / 3600);
    const ss = String(s).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  function el(doc, tag, props = {}) {
    return Object.assign(doc.createElement(tag), props);
  }

  // Builds the controls into `stage` and binds them to `video`. Everything is
  // removed from the video when `signal` aborts (PiP closed).
  function mount(doc, stage, video, signal) {
    const style = el(doc, 'style', { textContent: CSS });
    doc.head.append(style);

    const current = el(doc, 'span', { className: 'npip-time', textContent: '0:00' });
    const seek = el(doc, 'input', { id: 'npip-seek', type: 'range', min: 0, max: 0, step: 1, value: 0 });
    seek.setAttribute('aria-label', 'Seek');
    const duration = el(doc, 'span', { className: 'npip-time', textContent: '0:00' });

    const back = el(doc, 'button', { textContent: `↺ ${SEEK_STEP_SECONDS}`, title: `Back ${SEEK_STEP_SECONDS}s (←)` });
    const play = el(doc, 'button', { title: 'Play/Pause (Space)' });
    const forward = el(doc, 'button', { textContent: `${SEEK_STEP_SECONDS} ↻`, title: `Forward ${SEEK_STEP_SECONDS}s (→)` });

    const progressRow = el(doc, 'div', { className: 'npip-row npip-progress' });
    progressRow.append(current, seek, duration);
    const buttonRow = el(doc, 'div', { className: 'npip-row npip-buttons' });
    buttonRow.append(back, play, forward);
    const controls = el(doc, 'div', { id: 'npip-controls' });
    controls.append(progressRow, buttonRow);
    stage.append(controls);

    const { netflix } = NPIP;
    let dragging = false;

    // --- Display ------------------------------------------------------------
    const updatePlay = () => {
      play.textContent = video.paused ? '▶' : '❚❚';
      play.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
      doc.body.classList.toggle('npip-paused', video.paused);
    };
    const updateDuration = () => {
      const d = Number.isFinite(video.duration) ? video.duration : 0;
      seek.max = Math.floor(d);
      duration.textContent = formatTime(d);
    };
    const updateTime = () => {
      if (dragging) return;
      seek.value = Math.floor(video.currentTime);
      current.textContent = formatTime(video.currentTime);
    };

    const on = (target, type, fn) => target.addEventListener(type, fn, { signal });
    for (const type of ['play', 'pause', 'ended']) on(video, type, updatePlay);
    for (const type of ['loadedmetadata', 'durationchange']) on(video, type, updateDuration);
    for (const type of ['timeupdate', 'seeked']) on(video, type, updateTime);

    // --- Input --------------------------------------------------------------
    on(play, 'click', () => netflix.togglePlay(video));
    on(back, 'click', () => netflix.seekBy(video, -SEEK_STEP_SECONDS));
    on(forward, 'click', () => netflix.seekBy(video, SEEK_STEP_SECONDS));

    // Show the target time while dragging; seek once, on release.
    on(seek, 'input', () => {
      dragging = true;
      doc.body.classList.add('npip-dragging');
      current.textContent = formatTime(Number(seek.value));
    });
    on(seek, 'change', () => {
      dragging = false;
      doc.body.classList.remove('npip-dragging');
      netflix.seekTo(video, Number(seek.value));
    });

    on(doc, 'keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code === 'Space') netflix.togglePlay(video);
      else if (e.code === 'ArrowLeft') netflix.seekBy(video, -SEEK_STEP_SECONDS);
      else if (e.code === 'ArrowRight') netflix.seekBy(video, SEEK_STEP_SECONDS);
      else return;
      e.preventDefault(); // don't also move a focused slider/button
    });

    updatePlay();
    updateDuration();
    updateTime();
  }

  NPIP.pipControls = { mount, formatTime };
})();
