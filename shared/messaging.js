// Thin wrappers around chrome.runtime / chrome.tabs messaging.
// Every message has the shape { type, payload }.
(() => {
  const NPIP = (globalThis.NPIP = globalThis.NPIP || {});
  const { LOG_PREFIX } = NPIP.constants;

  // Errors that just mean "nobody is listening right now" (tab has no content
  // script yet, or the extension was reloaded under an old content script).
  const BENIGN_ERRORS = [
    'Receiving end does not exist',
    'Could not establish connection',
    'Extension context invalidated',
    'message port closed',
  ];
  const isBenign = (err) =>
    BENIGN_ERRORS.some((s) => String(err?.message || err).includes(s));

  // False once the extension has been reloaded/removed under this content
  // script. Orphaned scripts should stop doing work when this turns false.
  function isContextValid() {
    try {
      return Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  }

  async function sendToBackground(type, payload) {
    if (!isContextValid()) return undefined;
    try {
      return await chrome.runtime.sendMessage({ type, payload });
    } catch (err) {
      if (!isBenign(err)) console.warn(LOG_PREFIX, 'sendToBackground failed', type, err);
      return undefined;
    }
  }

  async function sendToTab(tabId, type, payload) {
    try {
      return await chrome.tabs.sendMessage(tabId, { type, payload });
    } catch (err) {
      if (!isBenign(err)) console.warn(LOG_PREFIX, 'sendToTab failed', tabId, type, err);
      return undefined;
    }
  }

  // handlers: { [type]: (payload, sender) => value | Promise<value> }
  // A handler's return value (or resolved promise) is sent back as the reply.
  function onMessage(handlers) {
    const listener = (msg, sender, sendResponse) => {
      const handler = msg && handlers[msg.type];
      if (!handler) return false;
      Promise.resolve()
        .then(() => handler(msg.payload, sender))
        .then(sendResponse, (err) => {
          console.error(LOG_PREFIX, 'handler failed', msg.type, err);
          sendResponse(undefined);
        });
      return true; // keep the channel open for the async reply
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }

  NPIP.messaging = { sendToBackground, sendToTab, onMessage, isContextValid };
})();
