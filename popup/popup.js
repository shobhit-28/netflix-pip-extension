// Toolbar popup: quick toggles for every setting, plus skip settings for
// just the show playing in the current tab.
const { MSG, SHOW_SETTING_KEYS } = NPIP.constants;

const SHOW_LABELS = {
  skipIntro: 'Skip intros',
  skipRecap: 'Skip recaps',
  skipCredits: 'Skip credits',
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

// What the active tab is playing ({ id, type, title }), or null.
async function nowPlaying() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: MSG.GET_NOW_PLAYING });
  } catch {
    return null; // not a Netflix tab, or the page needs a refresh
  }
}

async function mountShowSection(container, show) {
  const keys = SHOW_SETTING_KEYS.filter((k) => show.type === 'show' || k !== 'skipCredits');
  const inputs = {};
  const list = el('div', { className: 'section-items' });
  for (const key of keys) {
    const id = `show-${key}`;
    const input = el('input', { id, type: 'checkbox', className: 'switch', role: 'switch' });
    input.dataset.key = key;
    const tag = el('span', { className: 'setting-tag', textContent: 'this show only' });
    const text = el(
      'span',
      { className: 'setting-text' },
      el('span', { className: 'setting-label', textContent: SHOW_LABELS[key] }),
      tag,
    );
    list.append(el('label', { className: 'setting setting-toggle', htmlFor: id }, text, input));
    inputs[key] = { input, tag };
  }
  const reset = el('button', { className: 'link-button', textContent: 'Use my general settings' });
  const section = el(
    'section',
    { className: 'section show-section' },
    el('h2', { textContent: 'This show' }),
    el('p', { className: 'show-title', textContent: show.title }),
    list,
    el('div', { className: 'show-reset' }, reset),
  );
  container.prepend(section);

  let rules = null;
  let settings = await NPIP.storage.getSettings();
  const render = () => {
    for (const key of keys) {
      const own = typeof rules?.[key] === 'boolean';
      inputs[key].input.checked = NPIP.storage.effectiveSetting(settings, rules, key);
      inputs[key].tag.hidden = !own;
    }
    reset.hidden = !keys.some((k) => typeof rules?.[k] === 'boolean');
  };

  list.addEventListener('change', (e) => {
    const key = e.target.dataset?.key;
    if (key) NPIP.storage.setShowRules(show.id, show.title, { [key]: e.target.checked });
  });
  reset.addEventListener('click', () => NPIP.storage.clearShowRules(show.id));

  rules = (await NPIP.storage.getAllShowRules())[show.id] || null;
  render();
  NPIP.storage.onShowRulesChanged((all) => {
    rules = all[show.id] || null;
    render();
  });
  NPIP.storage.onSettingsChanged((next) => {
    settings = next;
    render();
  });
}

const container = document.getElementById('settings');
NPIP.settingsForm.mount(container);
nowPlaying().then((show) => {
  if (show?.id) mountShowSection(container, show);
});

document.getElementById('open-options').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});
