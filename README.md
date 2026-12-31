# Packshot

Packshot is a free, open source 3D studio in your browser. It puts a screenshot or recording of your app on a phone, laptop, watch or display, lights it, and renders the result as a photograph or a short film.

![A laptop with a sound mixer on its screen, open on a grey boulder in front of an ochre wall](docs/images/field-kit.webp)

<sub>One screenshot, rendered in a browser tab. This is the template Field kit.</sub>

- **The device is a 3D model, not a picture of one.** Its lenses, seams and keys are still there in a macro shot. Depth of field, soft shadows and motion blur come from many exposures of the scene, up to 256 for a picture, not from filters.
- **You are the photographer.** Camera, lens, focus, light, place, words and hardware are yours to change, and nearly every value can move, which makes a film of it.
- **It runs on your computer.** No account, no upload, no watermark, and an [MIT licence](LICENSE).
- **An AI tool can direct it.** Claude Code, Claude Desktop and Cursor work in the editor you have open and can see the pictures they make.

**[Open the studio](https://michaell14.github.io/packshot/editor/)** · [Website](https://michaell14.github.io/packshot/) · [Start](#start) · [What it does](#what-it-does) · [Claude and Cursor](#use-it-with-claude-code-claude-desktop-and-cursor) · [Chrome extension](#the-chrome-extension) · [Guide](docs/GUIDE.md) · [Limits](#limits)

## One screenshot, three pictures

<p align="center">
  <img src="apps/studio/public/samples/tide-chart.webp" height="340" alt="The screenshot: a tide chart app with a coastal map and a curve of the water level">
  &nbsp;
  <img src="docs/images/sand-and-sky.webp" height="340" alt="The same screen on a phone standing in rippled sand under an open sky">
  &nbsp;
  <img src="docs/images/store-set.webp" height="340" alt="The same screen on a phone under the headline Know the water before you go">
  &nbsp;
  <img src="docs/images/tide-glide.webp" height="340" alt="The same app from very close, with the edge of the phone out of focus">
</p>

On the left the screenshot as it came. Then a story, a store page in a size the App Store takes, and a frame of a vertical film.

## Pictures

| | | |
| :---: | :---: | :---: |
| ![A closed flip phone seen from below, two camera lenses in front](docs/images/two-lenses.webp) | ![A foldable phone standing open like a book, half of it in shadow](docs/images/half-in-shadow.webp) | ![A phone lying on a poster that says PAID in huge letters](docs/images/printed-word.webp) |
| Up close, with real depth of field. Cameras, seams and buttons are modelled. | One hard light from the side, and half of the foldable stays in the dark. | Words can lie behind the device, in 14 fonts or your own. |

| | |
| :---: | :---: |
| ![The side of a watch, close enough to count the teeth of its crown](docs/images/crown.webp) | ![An orange phone on its side in fresh snow under a blue sky](docs/images/first-snow.webp) |
| A watch at macro distance. | Snow, sun and a long shadow, for an app in landscape. |

All of these are templates. Open one, drop your own screenshot on it, and change what you like. The apps on the screens are made up.

## A film

![The camera starts close on one corner of a laptop screen and pulls back until the whole laptop stands on a desk](docs/images/turn-the-dial.webp)

A recording on a laptop. Mark the parts of the screen that matter, or let Packshot find them in the recording, and it plans the camera move between them. You can also set keyframes yourself.

## The editor

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/editor-light.webp">
  <img src="docs/images/editor-dark.webp" alt="The editor: the screenshot and its device on the left, the picture in the middle, a plan of the studio and the camera on the right">
</picture>

What is in the picture is on the left, the studio around it on the right. In video mode the timeline comes up below. It works on a phone too.

## What it does

![All 26 devices on one sheet of paper that turns from morning to night: watches and phones, then tablets and laptops, then displays and a television](docs/images/devices.webp)

**Devices.** iPhone, Galaxy, Pixel, two folding phones, iPad, MacBook, an ultrabook, Apple Watch, Pixel Watch, displays and a TV, true to size and in several finishes. Any of them can also be plain clay or clear glass. There are frameless slabs, a card and a browser window too.

**Light and place.** Studio lights such as softboxes, strips and a ring, or sun, golden hour and moonlight, with the shadow of a window or leaves in them. Sets of stone, sand, water, wood and plaster. Backdrops in a colour, a gradient, your own image or slow moving patterns.

**Camera.** Orbit by dragging, choose a lens from 12 to 400 mm, double-click where the focus should be. A small plan shows the studio from above, with camera, lamps and focus to drag.

**Film.** Several shots with transitions, ready camera moves, keyframes with curves for nearly every value, scrolling pages, the sound of your recording, and music: four pieces that come with it, or your own. The cuts can go on its beat. A film can loop without a jump, and end on a card with the name of your app.

**Words.** Headlines, glass labels and logos, in front of the device or behind it. In a film each has its own time to come and go.

**Formats.** Switch the canvas from wide to square to story and the picture is laid out again for each. In a tall one a laptop comes close enough to read. One export can save several of them, or all eight sizes a launch needs.

**Export.** PNG, JPEG, WebP and AVIF up to 16384 pixels a side, MP4, WebM and numbered PNGs up to 4K and 60 frames a second, and GIF up to 1280 pixels on its longer side. With transparency where the format has it.

Your files stay on your computer, because Packshot has no server to send them to. If you connect an AI tool, the previews it asks for go to the model you use.

## Start

Open <https://michaell14.github.io/packshot/editor/> in Chrome, Edge or Firefox and drop a screenshot on the picture. There is nothing to install, and your files stay on your computer. The [guide](docs/GUIDE.md) goes on from there.

To run your own copy, or to change something in it, you need [Node](https://nodejs.org) 22.12 or later:

```bash
git clone https://github.com/Michaell14/packshot.git
cd packshot
npm install
npm run dev
```

Without git, the **Code** button at the top of the repository has a ZIP file. The last two lines go into the folder it unpacks to.

It opens at <http://127.0.0.1:5173/editor/>. The browser keeps your projects by address, so those of the website are not there. To put Packshot on a server of your own, see [docs/HOSTING.md](docs/HOSTING.md).

## Use it with Claude Code, Claude Desktop and Cursor

An AI tool can direct the editor while you watch: pick a device, set the light, look at the result, export. It works through a small [MCP](https://modelcontextprotocol.io) server on your computer, and every change it makes is one undo step for you.

Build the server once, from a copy of this repository. It needs [Node](https://nodejs.org) 22.12 or later:

```bash
git clone https://github.com/Michaell14/packshot.git
cd packshot
npm install
npm run build -w packshot-mcp
```

Without git, unpack the ZIP file from the **Code** button and run the last two lines in its folder.

**Claude Code**, still in that folder:

```bash
claude mcp add --scope user packshot -- node "$PWD/packages/mcp/dist/index.js"
```

**Claude Desktop** (Settings, Developer, Edit Config) and **Cursor** (`~/.cursor/mcp.json`), with the full path to your copy. Quit the app completely afterwards and open it again:

```json
{
  "mcpServers": {
    "packshot": {
      "command": "node",
      "args": ["/path/to/packshot/packages/mcp/dist/index.js"]
    }
  }
}
```

In a new session, ask for something:

> Put screenshot.png on an iPhone and light it like a product photo.

The tool answers with a link to the editor on the website. Open it and choose **Allow**. Your browser may then ask whether the page can access other apps on this device, or your local network. Allow that too: the server is one of them. If you run your own copy of the editor, [tell the server its address](packages/mcp/README.md#set-up) first. Files are looked for, and saved, in the folder where Claude Code was started, or in Downloads if a desktop app gives no folder. The [server's README](packages/mcp/README.md) lists its tools and settings, and what it refuses to do.

## The Chrome extension

It captures the page you are looking at, all of it, one element or a recording of the tab, in the layout of a phone, tablet, laptop or desktop, and opens it on a fitting device in the editor.

It is not on the Chrome Web Store yet, so you need a copy of this repository: a clone, or the ZIP file from the **Code** button. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick `apps/extension` in it. See the [extension's README](apps/extension/README.md).

## How it is built

1. TypeScript throughout, React for the interface, [three.js](https://threejs.org) on WebGL 2 for the scene.
2. One JSON document describes everything you can see. Editor, renderer, templates, exports and AI tools share it. You can [write one by hand](docs/PROJECT-FORMAT.md).
3. Devices are code, not downloaded models: outlines and edge profiles in millimetres.
4. Light comes from modelled studio lamps, and the devices mirror the room they stand in.
5. While you work the picture is drawn at once. When you pause it is refined from 64 exposures.
6. An export runs the same renderer with up to 256 exposures per picture.
7. Screenshots keep their colours: whatever the tone curve does to the scene is undone on the screens first.
8. The browser's own encoders write the films, through [Mediabunny](https://mediabunny.dev).
9. Projects and media live in the browser's storage. There is no backend.
10. The MCP server and the editor talk over a WebSocket that never leaves your computer.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the long version, and [CONTRIBUTING.md](CONTRIBUTING.md) says how to add a device, a light or a template.

## Limits

- **Browser.** Packshot needs WebGL 2. It is developed in Chromium, which Chrome and Edge are built on, and was tried from the first drop to the finished film in Firefox as well. Safari itself has never been tried, neither on the Mac nor on iPhone or iPad. Its relative WebKitGTK works, pasting included. By what it supports, Safari 17.4 or later opens the editor and writes PNG, JPEG, GIF and MP4. Recordings may not work on iPhone and iPad. For anything that matters use Chrome, Edge or Firefox.
- **Graphics.** It uses the graphics card. Without one it still works, but a finished picture can take minutes and a film hours. The export dialog tells you before you start.
- **Formats.** A browser can only write what it has an encoder for, and the export dialog offers what yours has.

  | Format | Works in |
  | --- | --- |
  | PNG, JPEG, GIF, numbered PNGs | every browser that runs the editor |
  | WebP | Chrome, Edge and Firefox. Safari only reads it, so you get PNG |
  | AVIF | Chrome and Edge. Firefox ignores the quality you set, so it offers WebP instead |
  | MP4 | browsers with an H.264 encoder, which Chrome, Edge and Firefox have. Some Linux builds of Chromium do not. In Safari films are silent before version 26 |
  | HEVC, AV1, WebM | depends on browser, system and size |

- **Long films.** Chrome and Edge write an export straight to disk. Other browsers keep it in memory until it is done.
- **Storage.** Projects stay in the browser they were made in. Clear its site data and they are gone, so save a project file of work you want to keep. Safari does that by itself when you have not opened the site for a week.
- **Your own models.** You cannot load a 3D model of your own. New devices are [added in code](CONTRIBUTING.md#add-a-device).

## Licence

[MIT](LICENSE). Bundled fonts and textures have licences of their own, listed in [docs/CREDITS.md](docs/CREDITS.md). What you make with Packshot is yours.

Device names and trademarks belong to their owners. They are used here only to say which hardware a model represents. Packshot is not affiliated with, sponsored by or endorsed by Apple, Samsung, Google or any other manufacturer, and its models carry no logos.
