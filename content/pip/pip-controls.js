// Controls overlaid on the video in the Document PiP window. They appear when
// the mouse moves over the window and fade out after a short idle time
// (they stay while paused or while dragging the seek bar).
//
//   top left    show name, and S1:E3 · episode name
//   centre      back 10s, play/pause, forward 10s
//   bottom      time, seek bar, duration (click: time left), speed,
//               next episode (shows only), CC
//
// Keys: Space play/pause, Left/Right back/forward SEEK_STEP_SECONDS,
//       C subtitles in PiP on/off (the pipSubtitles setting),
//       N next episode, < > slower / faster.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { SEEK_STEP_SECONDS, PLAYBACK_RATES } = NPIP.constants;

  const HIDE_AFTER_MS = 2500;
  // How often to re-read the title (the next episode can start without a new
  // <video>, and Netflix's metadata may arrive after the window opens).
  const TITLE_REFRESH_MS = 3000;

  // Kept while the page is open, so they carry over to the next episode and
  // the next time PiP opens.
  let playbackRate = null; // null: not changed in PiP; leave Netflix's speed alone
  let showRemaining = false;

  const CSS = `
    #npip-controls {
      position: absolute; inset: 0; pointer-events: none;
      color: #fff; font: 500 11px system-ui, sans-serif;
      opacity: 0; transition: opacity .25s;
    }
    body.npip-show #npip-controls { opacity: 1; }
    body.npip-show #npip-controls > * { pointer-events: auto; }
    body:not(.npip-show) { cursor: none; }

    /* Soft shading at the top and bottom so the text stays readable. */
    #npip-controls::before {
      content: ''; position: absolute; left: 0; right: 0; top: 0; height: 56px;
      pointer-events: none; background: linear-gradient(rgba(0,0,0,.55), transparent);
    }
    #npip-controls::after {
      content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 64px;
      pointer-events: none; background: linear-gradient(transparent, rgba(0,0,0,.55));
    }

    #npip-controls, #npip-controls * { box-sizing: border-box; }
    #npip-controls button {
      display: flex; align-items: center; justify-content: center;
      flex: none; padding: 0; margin: 0;
      border: 0; color: inherit; background: none; cursor: pointer;
    }
    #npip-controls svg { display: block; width: 100%; height: 100%; }

    /* Top left: what's playing */
    .npip-title {
      position: absolute; left: 10px; right: 10px; top: 7px; z-index: 1;
      text-shadow: 0 1px 2px rgba(0,0,0,.6); line-height: 1.3;
    }
    .npip-title:empty { display: none; }
    .npip-title b, .npip-title span {
      display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    }
    .npip-title b { font-size: 12px; font-weight: 600; }
    .npip-title span { opacity: .8; }

    /* Centre: playback buttons */
    .npip-center {
      position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
      display: flex; align-items: center; gap: clamp(10px, 6vmin, 28px);
    }
    /* Bare icons, no circles or borders. A soft shadow keeps them readable
       on bright scenes. */
    #npip-controls .npip-center button {
      width: clamp(24px, 11vmin, 34px); height: clamp(24px, 11vmin, 34px);
      opacity: .9; transition: opacity .15s, transform .15s;
      filter: drop-shadow(0 1px 3px rgba(0,0,0,.6));
    }
    #npip-controls .npip-center button.npip-play { width: clamp(30px, 14vmin, 44px); height: clamp(30px, 14vmin, 44px); }
    #npip-controls .npip-center button:hover { opacity: 1; transform: scale(1.1); }

    /* Bottom: time, seek bar, duration, CC */
    .npip-bottom {
      position: absolute; left: 0; right: 0; bottom: 0; z-index: 1;
      display: flex; align-items: center; gap: 8px; padding: 0 8px 6px 10px;
    }
    .npip-time { font-variant-numeric: tabular-nums; opacity: .9; }
    #npip-seek {
      --pct: 0%;
      flex: 1; min-width: 0; width: auto; height: 14px; margin: 0; background: none; cursor: pointer;
      -webkit-appearance: none; appearance: none;
    }
    #npip-seek::-webkit-slider-runnable-track {
      height: 3px; border-radius: 2px;
      background: linear-gradient(to right, #e50914 var(--pct), rgba(255,255,255,.35) var(--pct));
    }
    #npip-seek::-webkit-slider-thumb {
      -webkit-appearance: none; width: 10px; height: 10px; margin-top: -3.5px;
      border-radius: 50%; background: #e50914; border: 0;
      transition: transform .15s;
    }
    #npip-seek:hover::-webkit-slider-thumb { transform: scale(1.3); }
    .npip-duration { cursor: pointer; }
    #npip-controls .npip-speed {
      min-width: 30px; height: 20px; padding: 0 2px;
      font: 600 11px system-ui, sans-serif; font-variant-numeric: tabular-nums;
      opacity: .75;
    }
    #npip-controls .npip-speed.npip-on { opacity: 1; color: #fff; }
    #npip-controls .npip-ep { width: 20px; height: 20px; opacity: .85; }
    #npip-controls .npip-ep[hidden] { display: none; }
    #npip-controls .npip-speed:hover, #npip-controls .npip-ep:hover { opacity: 1; }
    #npip-controls .npip-cc { width: 24px; height: 20px; opacity: .55; }
    .npip-cc.npip-on { opacity: 1; }
    .npip-cc.npip-on rect { fill: rgba(255,255,255,.15); }
  `;

  // Thin line icons, 24x24.
  const ICONS = {
    play: '<path d="M8 5.8v12.4a.6.6 0 0 0 .9.5l9.7-6.2a.6.6 0 0 0 0-1L8.9 5.3a.6.6 0 0 0-.9.5z" fill="currentColor"/>',
    pause:
      '<rect x="7" y="5.5" width="2.6" height="13" rx=".8" fill="currentColor"/>' +
      '<rect x="14.4" y="5.5" width="2.6" height="13" rx=".8" fill="currentColor"/>',
    back:
      '<path d="M5 12a7 7 0 1 0 2.05-4.95" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M5.2 4.3v3.2h3.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      `<text x="12" y="15.2" text-anchor="middle" font-size="7" font-weight="600" fill="currentColor" font-family="system-ui, sans-serif">${SEEK_STEP_SECONDS}</text>`,
    forward:
      '<path d="M19 12a7 7 0 1 1-2.05-4.95" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M18.8 4.3v3.2h-3.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      `<text x="12" y="15.2" text-anchor="middle" font-size="7" font-weight="600" fill="currentColor" font-family="system-ui, sans-serif">${SEEK_STEP_SECONDS}</text>`,
    next:
      '<path d="M6 6.2v11.6a.6.6 0 0 0 .9.5l8.2-5.8a.6.6 0 0 0 0-1L6.9 5.7a.6.6 0 0 0-.9.5z" fill="currentColor"/>' +
      '<rect x="16.2" y="5.5" width="2.2" height="13" rx=".7" fill="currentColor"/>',
    cc:
      '<rect x="2.5" y="5.5" width="19" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
      '<text x="12" y="15" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" font-family="system-ui, sans-serif">CC</text>',
  };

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

  function iconButton(doc, icon, label, className = '') {
    const button = el(doc, 'button', { className, title: label });
    button.setAttribute('aria-label', label);
    setIcon(button, icon);
    return button;
  }

  function setIcon(button, icon) {
    // Static markup from ICONS above; no page data goes in here.
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
  }

  // Builds the controls into `stage` and binds them to `video`. Listeners are
  // removed when `signal` aborts (PiP closed).
  function mount(doc, stage, video, signal) {
    if (!doc.getElementById('npip-controls-style')) {
      doc.head.append(el(doc, 'style', { id: 'npip-controls-style', textContent: CSS }));
    }

    // Centre
    const back = iconButton(doc, 'back', `Back ${SEEK_STEP_SECONDS}s (←)`);
    const play = iconButton(doc, 'pause', 'Play/Pause (Space)', 'npip-play');
    const forward = iconButton(doc, 'forward', `Forward ${SEEK_STEP_SECONDS}s (→)`);
    const center = el(doc, 'div', { className: 'npip-center' });
    center.append(back, play, forward);

    // Bottom
    const current = el(doc, 'span', { className: 'npip-time', textContent: '0:00' });
    const seek = el(doc, 'input', { id: 'npip-seek', type: 'range', min: 0, max: 0, step: 1, value: 0 });
    seek.setAttribute('aria-label', 'Seek');
    const duration = el(doc, 'span', {
      className: 'npip-time npip-duration',
      textContent: '0:00',
      title: 'Show time left / total',
    });
    const speed = el(doc, 'button', { className: 'npip-speed', title: 'Speed (< >)' });
    const next = iconButton(doc, 'next', 'Next episode (N)', 'npip-ep');
    next.hidden = true;
    const cc = iconButton(doc, 'cc', 'Subtitles in PiP (C)', 'npip-cc');
    const bottom = el(doc, 'div', { className: 'npip-bottom' });
    bottom.append(current, seek, duration, speed, next, cc);

    // Top
    const titleBox = el(doc, 'div', { className: 'npip-title' });

    const controls = el(doc, 'div', { id: 'npip-controls' });
    controls.append(titleBox, center, bottom);
    stage.append(controls);

    const { netflix } = NPIP;
    const body = doc.body;
    let dragging = false;
    let hideTimer = null;

    const on = (target, type, fn, opts = {}) => target.addEventListener(type, fn, { signal, ...opts });

    // --- Show / hide --------------------------------------------------------
    const keepVisible = () => video.paused || dragging;
    function show() {
      body.classList.add('npip-show');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!keepVisible()) body.classList.remove('npip-show');
      }, HIDE_AFTER_MS);
    }
    function hide() {
      clearTimeout(hideTimer);
      if (!keepVisible()) body.classList.remove('npip-show');
    }
    on(doc, 'pointermove', show);
    on(doc, 'pointerdown', show);
    on(doc.documentElement, 'pointerleave', hide);
    signal.addEventListener('abort', () => clearTimeout(hideTimer), { once: true });

    // --- Display ------------------------------------------------------------
    const updatePlay = () => {
      setIcon(play, video.paused ? 'play' : 'pause');
      play.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
      body.classList.toggle('npip-paused', video.paused);
      if (video.paused) body.classList.add('npip-show');
      else show(); // start the fade-out timer again
    };
    const setPosition = (seconds) => {
      const max = Number(seek.max) || 0;
      seek.value = Math.floor(seconds);
      seek.style.setProperty('--pct', `${max ? (seconds / max) * 100 : 0}%`);
      current.textContent = formatTime(seconds);
    };
    const totalSeconds = () => (Number.isFinite(video.duration) ? video.duration : 0);
    // Total, or "-time left" from the shown position (follows the seek drag).
    const updateDurationText = () => {
      const total = totalSeconds();
      const at = dragging ? Number(seek.value) : video.currentTime;
      duration.textContent = showRemaining ? `-${formatTime(total - at)}` : formatTime(total);
    };
    const updateDuration = () => {
      seek.max = Math.floor(totalSeconds());
      updateDurationText();
    };
    const updateTime = () => {
      if (!dragging) setPosition(video.currentTime);
      if (showRemaining) updateDurationText();
    };
    const updateSpeed = () => {
      const rate = video.playbackRate || 1;
      speed.textContent = `${rate}×`;
      speed.classList.toggle('npip-on', rate !== 1);
      speed.setAttribute('aria-label', `Speed ${rate}×`);
    };
    const updateCc = () => {
      const isOn = NPIP.state.settings.pipSubtitles;
      cc.classList.toggle('npip-on', isOn);
      cc.setAttribute('aria-pressed', String(isOn));
    };

    // Show name and episode, also used as the window's title.
    let shownTitle = null;
    const updateTitle = () => {
      const info = netflix.getTitleInfo();
      const hasNext = info?.type === 'show' && info.isLastEpisode === false;
      next.hidden = !hasNext;
      // Tooltip like "Next: S1:E8 · Identity Crisis (N)"
      const labelEpisode = (button, word, ep, key) => {
        if (!ep) return;
        const label = `${word}: S${ep.season}:E${ep.episode}` + (ep.title ? ` · ${ep.title}` : '');
        button.title = `${label} (${key})`;
        button.setAttribute('aria-label', label);
      };
      if (hasNext) labelEpisode(next, 'Next', info.next, 'N');

      const playing = netflix.describePlaying(info);
      const key = playing ? `${playing.title}\n${playing.detail}` : '';
      if (key === shownTitle) return;
      shownTitle = key;
      titleBox.replaceChildren();
      if (playing) {
        titleBox.append(el(doc, 'b', { textContent: playing.title, title: playing.title }));
        if (playing.detail) {
          titleBox.append(el(doc, 'span', { textContent: playing.detail, title: playing.detail }));
        }
      }
      doc.title = playing
        ? [playing.title, playing.detail].filter(Boolean).join(' · ')
        : 'Netflix PiP';
    };
    const titleTimer = setInterval(updateTitle, TITLE_REFRESH_MS);
    signal.addEventListener('abort', () => clearInterval(titleTimer), { once: true });
    on(video, 'loadedmetadata', updateTitle);
    // Netflix's episode list arrived from its API (see netflix-player.js).
    const offTitleInfo = NPIP.bus.on('title-info', updateTitle);
    signal.addEventListener('abort', offTitleInfo, { once: true });
    on(video, 'ratechange', updateSpeed);
    // Netflix may reset the speed when it loads new media; put ours back.
    const applySpeed = () => {
      if (playbackRate && video.playbackRate !== playbackRate) video.playbackRate = playbackRate;
    };
    on(video, 'loadedmetadata', applySpeed);

    for (const type of ['play', 'pause', 'ended']) on(video, type, updatePlay);
    for (const type of ['loadedmetadata', 'durationchange']) on(video, type, updateDuration);
    for (const type of ['timeupdate', 'seeked']) on(video, type, updateTime);
    const unsubscribe = NPIP.bus.on('settings', updateCc);
    signal.addEventListener('abort', unsubscribe, { once: true });

    // --- Input --------------------------------------------------------------
    // Saved as a setting, so it sticks for the next PiP too.
    const toggleSubtitles = () =>
      NPIP.storage.setSettings({ pipSubtitles: !NPIP.state.settings.pipSubtitles });

    on(play, 'click', () => netflix.togglePlay(video));
    on(back, 'click', () => netflix.seekBy(video, -SEEK_STEP_SECONDS));
    on(forward, 'click', () => netflix.seekBy(video, SEEK_STEP_SECONDS));
    on(cc, 'click', toggleSubtitles);

    // Speed: step through PLAYBACK_RATES (click), or up/down (keys).
    const setSpeed = (rate) => {
      playbackRate = rate;
      applySpeed();
    };
    const sortedRates = [...PLAYBACK_RATES].sort((a, b) => a - b);
    const stepSpeed = (dir) => {
      const i = sortedRates.indexOf(playbackRate ?? video.playbackRate);
      const j = Math.min(Math.max((i < 0 ? sortedRates.indexOf(1) : i) + dir, 0), sortedRates.length - 1);
      setSpeed(sortedRates[j]);
    };
    on(speed, 'click', () => {
      const i = PLAYBACK_RATES.indexOf(playbackRate ?? video.playbackRate);
      setSpeed(PLAYBACK_RATES[(i + 1) % PLAYBACK_RATES.length]);
    });

    const goNext = () => {
      if (!next.hidden) netflix.playNextEpisode();
    };
    on(next, 'click', goNext);

    on(duration, 'click', () => {
      showRemaining = !showRemaining;
      updateDurationText();
    });
    // Clicking the video itself toggles play, like most players.
    on(stage, 'click', (e) => {
      if (e.target === stage || e.target === video) netflix.togglePlay(video);
    });

    // Show the target time while dragging; seek once, on release.
    on(seek, 'input', () => {
      dragging = true;
      setPosition(Number(seek.value));
      if (showRemaining) updateDurationText();
    });
    on(seek, 'change', () => {
      dragging = false;
      netflix.seekTo(video, Number(seek.value));
      show();
    });

    on(doc, 'keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code === 'Space') netflix.togglePlay(video);
      else if (e.code === 'ArrowLeft') netflix.seekBy(video, -SEEK_STEP_SECONDS);
      else if (e.code === 'ArrowRight') netflix.seekBy(video, SEEK_STEP_SECONDS);
      else if (e.code === 'KeyC') toggleSubtitles();
      else if (e.code === 'KeyN') goNext();
      else if (e.key === '>') stepSpeed(1);
      else if (e.key === '<') stepSpeed(-1);
      else return;
      e.preventDefault(); // don't also move a focused slider/button
      show();
    });

    updateTitle();
    applySpeed();
    updateSpeed();
    updateDuration();
    updateTime();
    updatePlay();
    updateCc();
  }

  NPIP.pipControls = { mount, formatTime };
})();
