// Finds Netflix's "Skip Intro" button. Registered with skip-manager.js.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const S = NPIP.selectors;

  (NPIP.skipDetectors ||= []).push({
    type: 'intro',
    setting: 'skipIntro',
    find: () => NPIP.netflix.findButton(S.SKIP_INTRO, S.SKIP_INTRO_TEXT),
  });
})();
