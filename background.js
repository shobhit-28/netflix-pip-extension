// Netflix PiP service worker.
//
// Job: tell each Netflix tab whether it is focused, meaning it is the active
// tab of the focused Chrome window. A content script can't see that on its
// own: document.visibilityState stays "visible" when the user moves to
// another Chrome window or app and the Netflix window is still on screen.
//
// The worker can be shut down at any moment, so state lives in
// chrome.storage.session, never in module variables alone.

importScripts('shared/constants.js', 'shared/storage.js', 'shared/messaging.js');

const { MSG, BLUR_REASON, NETFLIX_URL_PATTERN, FOCUS_DEBOUNCE_MS, LOG_PREFIX } =
  NPIP.constants;
const { sendToTab, onMessage } = NPIP.messaging;

const NONE = chrome.windows.WINDOW_ID_NONE;
const STATE_KEY = 'focusState';

// ---------------------------------------------------------------------------
// Session state: { focusedWindowId: number, tabs: { [tabId]: boolean } }
// `tabs` records the focus state last sent to each Netflix tab.
// ---------------------------------------------------------------------------

async function loadState() {
  const { [STATE_KEY]: state } = await chrome.storage.session.get(STATE_KEY);
  if (state) return state;
  // First run in this browser session: ask Chrome which window has focus.
  let focusedWindowId = NONE;
  try {
    const win = await chrome.windows.getLastFocused();
    if (win?.focused) focusedWindowId = win.id;
  } catch {
    /* no windows */
  }
  return { focusedWindowId, tabs: {} };
}

const saveState = (state) => chrome.storage.session.set({ [STATE_KEY]: state });

// ---------------------------------------------------------------------------
// Focus evaluation
// ---------------------------------------------------------------------------

function blurReason(tab, focusedWindowId) {
  if (!tab.active) return BLUR_REASON.TAB_SWITCH;
  if (focusedWindowId === NONE) return BLUR_REASON.BROWSER_BLUR;
  return BLUR_REASON.WINDOW_SWITCH;
}

// Recompute focus for every Netflix tab and notify the ones that changed.
async function evaluate() {
  const state = await loadState();
  const netflixTabs = await chrome.tabs.query({ url: NETFLIX_URL_PATTERN });
  const nextTabs = {};

  await Promise.all(
    netflixTabs.map(async (tab) => {
      const focused = tab.active && tab.windowId === state.focusedWindowId;
      nextTabs[tab.id] = focused;
      if (state.tabs[tab.id] === focused) return; // no change

      const payload = focused
        ? { focused: true }
        : { focused: false, reason: blurReason(tab, state.focusedWindowId) };
      console.debug(LOG_PREFIX, 'tab', tab.id, payload);
      await sendToTab(tab.id, MSG.FOCUS_CHANGED, payload);
    }),
  );

  // Tabs that were closed or left Netflix drop out of nextTabs.
  state.tabs = nextTabs;
  await saveState(state);
}

// All reads/writes of session state go through one queue so they never
// interleave (a focus write landing in the middle of evaluate(), etc.).
let queue = Promise.resolve();
function enqueue(task) {
  const result = queue.then(task);
  queue = result.catch((err) => console.error(LOG_PREFIX, err));
  return result;
}

// Coalesce bursts of events into one evaluation.
let debounceTimer = null;
function scheduleEvaluate() {
  clearTimeout(debounceTimer);
  // Errors are already logged by enqueue(); don't report them twice.
  debounceTimer = setTimeout(() => enqueue(evaluate).catch(() => {}), FOCUS_DEBOUNCE_MS);
}

// Store window focus right away, so the debounced evaluate() reads the
// latest value.
function recordFocusedWindow(windowId) {
  enqueue(async () => {
    const state = await loadState();
    state.focusedWindowId = windowId;
    await saveState(state);
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Browser events (listeners must be registered at the top level of the
// worker so Chrome can wake it for them)
// ---------------------------------------------------------------------------

chrome.windows.onFocusChanged.addListener((windowId) => {
  recordFocusedWindow(windowId);
  scheduleEvaluate();
});

chrome.tabs.onActivated.addListener(scheduleEvaluate);
chrome.tabs.onRemoved.addListener(scheduleEvaluate);
chrome.tabs.onAttached.addListener(scheduleEvaluate);
chrome.tabs.onDetached.addListener(scheduleEvaluate);
chrome.tabs.onReplaced.addListener(scheduleEvaluate);
chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  // A tab navigating to or away from Netflix changes the set of tabs to track.
  if (changeInfo.url) scheduleEvaluate();
});

// ---------------------------------------------------------------------------
// Messages from content scripts
// ---------------------------------------------------------------------------

async function focusStateFor(tabId) {
  const state = await loadState();
  const tab = await chrome.tabs.get(tabId);
  const focused = tab.active && tab.windowId === state.focusedWindowId;
  // Record what the tab now knows so evaluate() only sends real changes.
  state.tabs[tabId] = focused;
  await saveState(state);
  return focused
    ? { focused: true }
    : { focused: false, reason: blurReason(tab, state.focusedWindowId) };
}

// Queued behind pending evaluations, so the reply and any FOCUS_CHANGED
// message can't contradict each other.
const replyWithFocusState = (_payload, sender) =>
  sender.tab ? enqueue(() => focusStateFor(sender.tab.id)) : undefined;

onMessage({
  [MSG.CONTENT_READY]: replyWithFocusState,
  [MSG.GET_FOCUS_STATE]: replyWithFocusState,
});

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await NPIP.storage.ensureDefaults();
  if (reason === 'install' || reason === 'update') {
    console.info(
      LOG_PREFIX,
      `${reason}ed. Reload any open Netflix tabs so the content script is injected.`,
    );
  }
});

chrome.runtime.onStartup.addListener(() => {
  // New browser session: session storage is empty, so the next evaluate()
  // rebuilds state from scratch.
  scheduleEvaluate();
});
