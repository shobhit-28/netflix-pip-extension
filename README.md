<p align="center">
  <img src="assets/logo.png" alt="Netflix PiP logo" width="128" height="128">
</p>

<h1 align="center">Netflix PiP</h1>

<p align="center">
  A Chrome extension that pops Netflix into a floating window when you switch tabs,
  with subtitles, real controls, and automatic intro, recap and credits skipping.
</p>

---

## Features

**Picture-in-Picture**
- Opens automatically when you switch away from a playing Netflix tab, and closes when you come back.
- A custom PiP window with:
  - the show name and episode (`S1:E7 · Full Disclosure`)
  - play/pause and ±10 seconds
  - a seek bar, plus the total time or the time left (click the time to switch)
  - playback speed (0.75× to 2×)
  - a next-episode button
  - subtitles on/off
- **Subtitles inside PiP.** Netflix's subtitles are mirrored into the window. Chrome's standard PiP can't show them.
- Keeps playing into the next episode without closing the window.
- Closing the window with ✕ pauses the video. "Back to tab" keeps it playing.

**Skipping**
- Skips intros and recaps once per episode. If you seek back on purpose, it leaves them alone.
- Skips end credits to the next episode, but **only when a next episode exists**. It never skips credits on movies or a series finale.
- An optional wait before skipping credits, so the start of the credits can play.
- **Per-show settings.** Keep the credits for one show and skip them everywhere else, straight from the popup while you watch.

## Install

The extension isn't on the Chrome Web Store yet. Installing it takes about a minute:

1. Download `netflix-pip-<version>.zip` from the [latest release](https://github.com/shobhit-28/netflix-pip-extension/releases/latest).
2. Unzip it somewhere it can stay, for example `Documents/netflix-pip`. Chrome loads the extension from that folder, so don't delete it.
3. Open `chrome://extensions` in Chrome (116 or later).
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and choose the unzipped folder, the one that contains `manifest.json`.
6. Refresh any Netflix tabs that are already open.

**Updating:** download the new zip and unzip it over the old folder. Then click the reload button on the extension's card in `chrome://extensions`, and refresh Netflix. Your settings are kept.

**From source:** clone the repository and choose its folder in step 5.

## Setup: allow automatic PiP

Chrome only lets a page open PiP on its own when you **switch tabs**, and only if automatic picture-in-picture is allowed for Netflix:

1. On netflix.com, click the site controls icon to the left of the address bar.
2. Open **Site settings**.
3. Set **Automatic picture-in-picture** to **Allow**.

Chrome may ask in the PiP window the first time instead. Choose to allow it there.

## Using it

Play something on Netflix and switch to another tab. The video moves into a floating window. Hover over the window to show the controls.

### Keys in the PiP window

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> | Play / pause |
| <kbd>←</kbd> <kbd>→</kbd> | Back / forward 10 seconds |
| <kbd>N</kbd> | Next episode |
| <kbd>&lt;</kbd> <kbd>&gt;</kbd> | Slower / faster |
| <kbd>C</kbd> | Subtitles on / off |

### Settings

Click the toolbar icon for quick toggles. **Help and setup** opens the full settings page, which explains every option.

| Setting | Default | What it does |
| --- | --- | --- |
| Open PiP when you leave Netflix | On | Opens PiP when you switch tabs while a video plays. |
| Close PiP when you come back | On | Closes the PiP the extension opened when you return to the tab. |
| PiP window | Custom | **Custom** has the controls and subtitles above. **Chrome standard** is Chrome's built-in player, with neither. |
| Show subtitles in PiP | On | Turns Netflix's subtitles on while PiP is open if they were off. |
| Keep them on after PiP closes | Off | When off, subtitles turned on just for PiP are switched off again. Subtitles you turned on yourself are never changed. |
| Skip intros / recaps | On | Clicks Netflix's skip buttons for you. |
| Skip credits to the next episode | On | Only when there is a next episode. |
| Wait before skipping credits | No wait | 5, 10 or 20 seconds of credits first. |

**Per-show settings.** While an episode is playing, the popup shows a **This show** section. Changes there apply to that show only and are marked *this show only*. Click **Use my general settings** to undo them. The settings page lists every show that has its own settings.

Settings sync across your Chrome profile.

## Limitations

These come from Chrome or Netflix, not from the extension:

- **Only tab switches open PiP automatically.** Switching to another window or app can't open it, because Chrome requires a user action.
- **Chrome's bar at the top of the PiP window can't be hidden.** It's part of Chrome's security UI.
- **Resizing.** Chrome doesn't let a PiP window keep its shape while you drag its edge. While you drag, the whole video stays visible with black bars. Your next click or key press in the window snaps it to the video's shape.
- **No previous-episode button.** Netflix's player has no "previous" control, and switching episodes any other way makes Netflix reload the page, which closes PiP.
- **Netflix changes its page.** The extension relies on Netflix's page structure and internal player data. A Netflix update can break a feature until the selectors in [`content/netflix/netflix-selectors.js`](content/netflix/netflix-selectors.js) are updated.

## Privacy

The extension has no servers, no analytics and no tracking. It only runs on `netflix.com`. It reads Netflix's own episode data from netflix.com to know what's playing and whether a next episode exists. Your settings are stored in Chrome's sync storage.

## How it works

Plain JavaScript, Manifest V3, no build step and no dependencies.

```
manifest.json
background.js                 Service worker: tracks whether the Netflix tab has focus
shared/                       Constants, settings storage, messaging, the settings form and its styles
content/
  content.js                  Entry point: event bus, shared state, starts the modules below
  video-detector.js           Finds Netflix's <video> and notices when it's replaced
  focus-manager.js            Decides when to open and close PiP
  netflix/
    netflix-page-bridge.js    Runs in the page to use Netflix's player API (seek, subtitles, metadata)
    netflix-player.js         Helpers built on the bridge and the page
    netflix-selectors.js      Every Netflix-specific selector, in one place
  pip/
    pip-manager.js            Opens Document PiP and moves the video into it
    pip-controls.js           Controls and title overlay in the PiP window
    subtitle-renderer.js      Mirrors Netflix's subtitles into PiP
  skip/                       Intro, recap and credits detectors, and the skip logic
popup/                        Toolbar popup
options/                      Settings and help page
assets/                       Logo and icons
scripts/package.sh            Builds the release zip
```

A few details:

- **PiP** uses Chrome's [Document Picture-in-Picture API](https://developer.chrome.com/docs/web-platform/document-picture-in-picture). Netflix's own `<video>` element is moved into the PiP window and put back when it closes. The window opens automatically through Chrome's `enterpictureinpicture` media session action, which Chrome triggers on a tab switch.
- **Seeking and subtitles** go through Netflix's player API in the page's own JavaScript context. Setting `video.currentTime` directly makes Netflix stop with an error.
- **Next episode.** When Netflix loads the next episode's video, the extension moves the new video into the open PiP window instead of closing it.

### Building a release

```sh
./scripts/package.sh
```

This writes `dist/netflix-pip-<version>.zip` with only the files Chrome needs. The version comes from `manifest.json`, so bump it there before each release. Then attach the zip to a new GitHub release.

### Debugging

Open DevTools on a Netflix tab and filter the console for `[Netflix PiP]`. The extension logs what it does and why it skips something, for example why PiP didn't open or why credits weren't skipped.

## License

[MIT](LICENSE) © 2026 Shobhit Raj

## Disclaimer

This is an independent personal project. It is not affiliated with, endorsed by or connected to Netflix, Inc. "Netflix" is a trademark of Netflix, Inc. and is used here only to describe what the extension works with.
