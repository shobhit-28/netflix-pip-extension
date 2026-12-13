// Settings persistence on chrome.storage.sync, merged over defaults.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { DEFAULT_SETTINGS } = NPIP.constants;
  const KEYS = Object.keys(DEFAULT_SETTINGS);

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

  // Write defaults for any keys not yet stored (keeps user choices on update).
  async function ensureDefaults() {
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

  NPIP.storage = { getSettings, setSettings, ensureDefaults, onSettingsChanged };
})();
