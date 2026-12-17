// Builds the settings form used by both the popup and the options page, from
// one description of every setting. Saves on change and stays in sync with
// changes made elsewhere (the other page, or the CC button in PiP).
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});

  // type 'toggle' (boolean) or 'select'. `requires`: disabled unless that
  // setting is on. `detail`: longer help, shown on the options page only.
  const SECTIONS = [
    {
      title: 'Picture-in-Picture',
      items: [
        {
          key: 'autoPip',
          type: 'toggle',
          label: 'Open PiP when you leave Netflix',
          detail:
            'Works when you switch tabs while a video plays. Chrome doesn’t allow ' +
            'it when you switch to another window or app.',
        },
        {
          key: 'exitPipOnReturn',
          type: 'toggle',
          label: 'Close PiP when you come back',
          detail: 'Only closes PiP the extension opened, not one you opened yourself.',
        },
        {
          key: 'pipMode',
          type: 'select',
          label: 'PiP window',
          options: [
            ['document', 'Custom'],
            ['native', 'Chrome standard'],
          ],
          detail:
            'Custom has a seek bar, ±10s, speed and next episode buttons, and subtitles. Chrome’s standard ' +
            'window has none of these; use it if the custom one doesn’t play.',
        },
      ],
    },
    {
      title: 'Subtitles',
      items: [
        {
          key: 'pipSubtitles',
          type: 'toggle',
          label: 'Show subtitles in PiP',
          detail:
            'If Netflix subtitles are off, they’re turned on while PiP is open. ' +
            'Needs the custom PiP window. Also toggled by CC (or C) in PiP.',
        },
        {
          key: 'keepSubtitlesAfterPip',
          type: 'toggle',
          label: 'Keep them on after PiP closes',
          requires: 'pipSubtitles',
          detail:
            'Off: subtitles turned on just for PiP are switched off again. ' +
            'Subtitles you turned on in Netflix are never changed.',
        },
      ],
    },
    {
      title: 'Skipping',
      items: [
        { key: 'skipIntro', type: 'toggle', label: 'Skip intros' },
        { key: 'skipRecap', type: 'toggle', label: 'Skip recaps' },
        {
          key: 'skipCredits',
          type: 'toggle',
          label: 'Skip credits to the next episode',
          detail: 'Never for movies or the last episode of a series.',
        },
        {
          key: 'creditsSkipDelay',
          type: 'select',
          label: 'Wait before skipping credits',
          requires: 'skipCredits',
          options: [
            ['0', 'No wait'],
            ['5', '5 seconds'],
            ['10', '10 seconds'],
            ['20', '20 seconds'],
          ],
          detail: 'Lets the start of the credits play before moving on.',
        },
      ],
    },
  ];

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c != null));
    return node;
  }

  function buildItem(item, { details }) {
    const id = `setting-${item.key}`;
    let input;
    if (item.type === 'select') {
      input = el(
        'select',
        { id },
        ...item.options.map(([value, text]) => el('option', { value, textContent: text })),
      );
    } else {
      input = el('input', { id, type: 'checkbox', className: 'switch', role: 'switch' });
    }
    input.dataset.key = item.key;

    const text = el(
      'span',
      { className: 'setting-text' },
      el('span', { className: 'setting-label', textContent: item.label }),
      details && item.detail ? el('span', { className: 'setting-detail', textContent: item.detail }) : null,
    );
    const row = el('label', { className: `setting setting-${item.type}`, htmlFor: id }, text, input);
    return { row, input };
  }

  // Renders into `container`. options.details: show the longer help texts.
  async function mount(container, { details = false } = {}) {
    const inputs = new Map();
    for (const section of SECTIONS) {
      const list = el('div', { className: 'section-items' });
      for (const item of section.items) {
        const { row, input } = buildItem(item, { details });
        inputs.set(item.key, { input, row, item });
        list.append(row);
      }
      container.append(
        el('section', { className: 'section' }, el('h2', { textContent: section.title }), list),
      );
    }

    function apply(settings) {
      for (const { input, row, item } of inputs.values()) {
        if (item.type === 'select') input.value = settings[item.key];
        else input.checked = Boolean(settings[item.key]);
        const disabled = Boolean(item.requires) && !settings[item.requires];
        input.disabled = disabled;
        row.classList.toggle('disabled', disabled);
      }
    }

    container.addEventListener('change', (e) => {
      const key = e.target.dataset?.key;
      if (!key) return;
      const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      NPIP.storage.setSettings({ [key]: value });
    });

    apply(await NPIP.storage.getSettings());
    NPIP.storage.onSettingsChanged(apply);
  }

  NPIP.settingsForm = { mount };
})();
