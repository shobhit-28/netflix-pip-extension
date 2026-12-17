// Settings persistence on chrome.storage.sync, merged over defaults.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { DEFAULT_SETTINGS, SHOW_KEY_PREFIX, SHOW_SETTING_KEYS } = NPIP.constants;
  const KEYS = Object.keys(DEFAULT_SETTINGS);
  const isShowKey = (k) => k.startsWith(SHOW_KEY_PREFIX);

  async function getSettings() {
    const stored = await chrome.storage.sync.get(KEYS);
    return { ...DEFAULT_SETTINGS, ...stored };
  }

  async function setSettings(patch) {
    const clean = {};
    for (const key of Object.keys(patch)) {
      if (KEYS.includes(key)) clean[key] = patch[key];
    }
    await chrome.storage.sync.set(clean);
  }

  // Write defaults for any keys not yet stored (keeps user choices on update)
  // and remove settings that no longer exist.
  async function ensureDefaults() {
    const all = await chrome.storage.sync.get(null);
    const obsolete = Object.keys(all).filter((k) => !KEYS.includes(k) && !isShowKey(k));
    if (obsolete.length) await chrome.storage.sync.remove(obsolete);

    const stored = await chrome.storage.sync.get(KEYS);
    const missing = {};
    for (const key of KEYS) {
      if (!(key in stored)) missing[key] = DEFAULT_SETTINGS[key];
    }
    if (Object.keys(missing).length) await chrome.storage.sync.set(missing);
  }

  // Calls listener(fullSettings, changedKeys) whenever a setting changes.
  // Returns an unsubscribe function.
  function onSettingsChanged(listener) {
    const handler = async (changes, area) => {
      if (area !== 'sync') return;
      const changedKeys = Object.keys(changes).filter((k) => KEYS.includes(k));
      if (!changedKeys.length) return;
      listener(await getSettings(), changedKeys);
    };
    chrome.storage.onChanged.addListener(handler);
    return () => chrome.storage.onChanged.removeListener(handler);
  }

  // --- Per-show settings ----------------------------------------------------

  // { [showId]: { title, skipIntro?, skipRecap?, skipCredits? } }
  async function getAllShowRules() {
    const all = await chrome.storage.sync.get(null);
    const rules = {};
    for (const [key, value] of Object.entries(all)) {
      if (isShowKey(key)) rules[key.slice(SHOW_KEY_PREFIX.length)] = value;
    }
    return rules;
  }

  // Merge `patch` (e.g. { skipCredits: false }) into a show's rules.
  async function setShowRules(showId, title, patch) {
    const key = SHOW_KEY_PREFIX + showId;
    const current = (await chrome.storage.sync.get(key))[key] || {};
    const next = { ...current, title: title || current.title || '' };
    for (const k of SHOW_SETTING_KEYS) if (typeof patch[k] === 'boolean') next[k] = patch[k];
    await chrome.storage.sync.set({ [key]: next });
  }

  async function clearShowRules(showId) {
    await chrome.storage.sync.remove(SHOW_KEY_PREFIX + showId);
  }

  // The value that applies to this show: its own if set, else the general one.
  function effectiveSetting(settings, showRules, key) {
    return typeof showRules?.[key] === 'boolean' ? showRules[key] : settings[key];
  }

  // Calls listener(allShowRules) whenever any show's rules change.
  function onShowRulesChanged(listener) {
    const handler = async (changes, area) => {
      if (area !== 'sync' || !Object.keys(changes).some(isShowKey)) return;
      listener(await getAllShowRules());
    };
    chrome.storage.onChanged.addListener(handler);
    return () => chrome.storage.onChanged.removeListener(handler);
  }

  NPIP.storage = {
    getSettings,
    setSettings,
    ensureDefaults,
    onSettingsChanged,
    getAllShowRules,
    setShowRules,
    clearShowRules,
    effectiveSetting,
    onShowRulesChanged,
  };
})();
