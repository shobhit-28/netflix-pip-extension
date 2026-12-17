// Options page: every setting, with explanations, and the shows that have
// their own skip settings (set from the popup while watching).
NPIP.settingsForm.mount(document.getElementById('settings'), { details: true });

const SHOW_LABELS = { skipIntro: 'intros', skipRecap: 'recaps', skipCredits: 'credits' };

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

// e.g. "Skips intros · Keeps credits"
function describeRules(rules) {
  const skips = [];
  const keeps = [];
  for (const [key, word] of Object.entries(SHOW_LABELS)) {
    if (rules[key] === true) skips.push(word);
    if (rules[key] === false) keeps.push(word);
  }
  return [
    skips.length ? `Skips ${skips.join(', ')}` : '',
    keeps.length ? `Keeps ${keeps.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function renderShowRules(all) {
  const list = document.getElementById('show-rules');
  const entries = Object.entries(all)
    .map(([id, rules]) => ({ id, rules, summary: describeRules(rules) }))
    .filter((e) => e.summary)
    .sort((a, b) => (a.rules.title || '').localeCompare(b.rules.title || ''));

  if (!entries.length) {
    list.replaceChildren(
      el('p', {
        className: 'empty',
        textContent:
          'None yet. While watching, open the extension’s popup to change skipping for that show only.',
      }),
    );
    return;
  }
  list.replaceChildren(
    ...entries.map(({ id, rules, summary }) => {
      const remove = el('button', { className: 'link-button', textContent: 'Remove' });
      remove.addEventListener('click', () => NPIP.storage.clearShowRules(id));
      return el(
        'div',
        { className: 'setting' },
        el(
          'span',
          { className: 'setting-text' },
          el('span', { className: 'setting-label', textContent: rules.title || `Title ${id}` }),
          el('span', { className: 'setting-detail', textContent: summary }),
        ),
        remove,
      );
    }),
  );
}

NPIP.storage.getAllShowRules().then(renderShowRules);
NPIP.storage.onShowRulesChanged(renderShowRules);

