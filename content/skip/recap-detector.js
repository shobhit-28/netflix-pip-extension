// Finds Netflix's "Skip Recap" button. Registered with skip-manager.js.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const S = NPIP.selectors;

  (NPIP.skipDetectors ||= []).push({
    type: 'recap',
    setting: 'skipRecap',
    find: () => NPIP.netflix.findButton(S.SKIP_RECAP, S.SKIP_RECAP_TEXT),
  });
})();
