# Packshot capture

A Chrome extension that captures a page and opens the picture or recording on a device in Packshot.
Plain JavaScript, no build step.

## Install

1. Open `chrome://extensions` in Chrome, Edge, Brave or Arc (version 116 or later).
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and pick this folder, `apps/extension`, in your copy of the repository. The ZIP file from the
   **Code** button on GitHub will do.
4. Pin Packshot to the toolbar. `Alt+Shift+K` opens it too, and `chrome://extensions/shortcuts` sets another key.

It is not on the Chrome Web Store yet, so Chrome does not update it. After a change to this folder, press the reload
arrow on its card in `chrome://extensions`.

The extension hands captures to Packshot at <https://michaell14.github.io/packshot/editor/>. If you use another copy,
open **Settings** in the popup. **This computer** is the one that `npm run dev` starts, and any other address can be
entered there. Chrome asks for access to that one address the first time. If you choose Deny, the captures stay in the
popup. Press **Open in Packshot** again and choose Allow, or press **Save** and drop the files on the editor.

The browser keeps projects by address. If you work at `http://localhost:5173/editor/`, enter exactly that under
**Settings**, or captures open beside your projects instead of among them.

## Use

| Choice       | What it captures                                                                   |
| ------------ | ---------------------------------------------------------------------------------- |
| Visible area | What the tab shows now                                                             |
| Full page    | The whole page, or the main scrolling pane of a web app, as one picture             |
| Element      | One element you click. Arrow up takes the one around it, Escape cancels             |
| Record tab   | A video, with or without sound. Stop it from the popup                             |

**Page size** lays the page out for a phone, tablet, laptop or desktop before the picture is taken. The window changes
size for a moment and then goes back.

Captures wait in the popup until you choose **Open in Packshot** or remove them. **Open in Packshot** sends all of them
to the Packshot tab you used last, or opens one. A single capture takes the place of the picture on the device you are
working on, and undo brings the old one back.
**Save** writes them to files and keeps them in the popup too, because Chrome does not tell whether a download worked.

## Permissions

| Permission                | Why                                                                              |
| ------------------------- | -------------------------------------------------------------------------------- |
| `activeTab`, `scripting`  | Capture the tab you are on, only after you click the extension                   |
| `tabCapture`, `offscreen` | Record that tab                                                                  |
| `storage`                 | Remember the editor address and page size                                        |
| Access to one site        | Optional. Asked for when you first open a capture, for the editor address only   |

Nothing is uploaded. Captures stay in the extension's own storage until the editor tab confirms it has every one of them.

## How it works

- `popup.*` and `options.*` are the interface. `background.js` does the work, so closing the popup never stops it.
- `capture.js` takes the pictures and stitches them. `page/page.js` runs in the captured page: it scrolls, settles
  sticky and fixed elements, and puts everything back.
- `offscreen.*` records, because service workers have no MediaRecorder.
- `page/handoff.js` runs in the editor tab and passes files on with `window.postMessage`. The other side is
  `apps/studio/src/editor/intake/extension.ts`.

The hand-off is four messages on the channel `packshot-handoff`: `hello` and `ready` agree on a random nonce, `files`
carries the captures, `done` says how many the editor could read. Both sides only accept messages from their own window
and origin. A picture comes with its `density`, the pixels per point of the screen it was taken on. That is how Packshot
tells a phone from a window that is as many pixels wide.

## Limits

- Chrome does not let extensions work on its own pages or on the Chrome Web Store.
- The page size is a layout size. Sites that check for a phone in the user agent still send their desktop version.
- How sharp a page size comes out depends on your screen. Large sizes on a small screen have fewer pixels.
- Stay on the tab until a full page is captured. Chrome only takes pictures of the tab you see.
- One picture holds up to 16,384 rows of pixels, which is 8,192 of a page on a retina screen. That is as much as Packshot
  shows without making text soft. Pages wider than 2,880 pixels hold more. Longer pages lose their end, and the popup
  says so.
- A full page is scrolled through once before it is captured, 40 screens at most, so that its pictures load. What a page
  adds after that is not in the capture.
- A page that goes to another address or reloads while it is captured gives no picture. Try again when it has settled.
