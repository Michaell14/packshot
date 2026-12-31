# packshot-mcp

Lets Claude, Cursor and other AI tools direct Packshot, the 3D studio for screenshots and recordings. Ask for a shot, watch it happen in your browser, keep working on it by hand.

It is an [MCP](https://modelcontextprotocol.io) server that runs on your computer. It holds no project and renders nothing itself: your open editor does the work, and this server passes requests to it over a local WebSocket.

## Set up

The package is not on npm yet, so build it from a copy of the [repository](https://github.com/Michaell14/packshot) first. You need Node 22.12 or later.

```sh
git clone https://github.com/Michaell14/packshot.git
cd packshot
npm install
npm run build -w packshot-mcp
```

Without git, unpack the ZIP file from the **Code** button of the repository and run the last two lines in its folder. That writes `packages/mcp/dist/index.js`, one file without dependencies. Below, put the full path to your copy in place of `/path/to/packshot`.

**Claude Code**

```sh
claude mcp add --scope user packshot -- node /path/to/packshot/packages/mcp/dist/index.js
```

Without `--scope user` it is only there in the folder where you ran the command. Start a new session, and `/mcp` lists it.

**Claude Desktop** (`claude_desktop_config.json`), **Cursor** (`~/.cursor/mcp.json`) and most other clients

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

In Claude Desktop, Settings, Developer, Edit Config opens that file. Newer versions list local servers in Settings, Desktop app, under Extensions. Quit the app completely after a change, not just its window, and open it again. In Cursor, restart it and check that the server is turned on.

On Windows, write every `\` in a path twice: `C:\\packshot\\packages\\mcp\\dist\\index.js`. If the app cannot find `node`, write the full path to it, which `which node` prints, or `where node` on Windows.

Now ask your AI tool for something, such as "Put this screenshot on an iPhone and light it like a product photo." It answers with a link to the editor at <https://michaell14.github.io/packshot/editor/>. Open it, choose Allow, and leave the tab open. If the editor is open in another tab already, the link offers to use the project in that one.

**Another editor.** If you use the one of your own copy, tell the server its address. `npm run dev` prints it, without the `/editor/` that belongs at the end. In Claude Code, take the first entry out before you add the new one:

```sh
claude mcp remove --scope user packshot
claude mcp add --scope user packshot -e PACKSHOT_EDITOR=http://127.0.0.1:5173/editor/ -- node /path/to/packshot/packages/mcp/dist/index.js
```

In the JSON of the other clients, this goes next to `args`:

```json
"env": { "PACKSHOT_EDITOR": "http://127.0.0.1:5173/editor/" }
```

**Connect AI** in that editor shows both with the right address filled in.

Once the package is published, `npx packshot-mcp` takes the place of `node` and the path, and there is nothing to build. `mcpPublished` in `packages/core/src/links.ts` then turns the snippets under Connect AI in the editor, and the ones on the website, into that. A copy of the editor at another address adds the `PACKSHOT_EDITOR` it needs.

## Tools

| For | Tools |
| --- | --- |
| Connecting | `open_editor` |
| Reading | `get_project` `list_devices` `list_presets` |
| Shots | `set_canvas` `add_shot` `duplicate_shot` `update_shot` `reorder_shots` `delete_shot` `set_transition` `set_soundtrack` `apply_template` `save_template` |
| Subject | `set_device` `add_device` `remove_device` `transform_device` `set_media` `set_screen` |
| Look | `set_camera` `set_focus` `set_backdrop` `set_lighting` `set_set` `set_effects` |
| Layers | `add_text` `add_glass` `add_image` `update_layer` `remove_layer` |
| Motion | `add_move` `auto_motion` `animate` `clear_animation` |
| History | `undo` `redo` |
| Results | `render_preview` `export_image` `export_video` |

Every change is one undo step in the editor. `render_preview` returns a picture, so the model can judge its own work, or up to six at once, to compare versions or follow a move. The longer side gets 960 pixels unless the call asks for another width, and `quick` gives a rougher look in about half the time. In another format the answer says when a device is under the words there. It does not move your view. `set_canvas` also starts a new project, goes on with a copy, or opens another one from your list, and leaves the one before as it was. With `markers` it sets the markers of the timeline, or clears them. In a new project `set_media` picks a device that suits the picture.

`auto_motion` with `find` looks through a recording for up to four moments where something happens and sends the camera there in time, like **Find the moments** in the editor. The answer lists each one with its time and place, or says why there is none. It takes a few seconds, up to a minute on a slow computer, says how far it is, can be cancelled, and goes on in a tab in the background.

`set_soundtrack` takes a file or, by name, one of the songs that come with Packshot, which `list_presets` describes with their tempo, length and mood. With `cutsOnBeat` it moves every cut to a beat of the music. The songs know theirs, for other music pass `beat`. `set_transition` with `allCuts` gives every cut the same transition, and with `atEnd` the film turns into its beginning again. `add_shot` with `endCard` ends it with the name and one line, in the look of the last shot.

The server also tells the model the way to a good picture and a good film, in `packages/mcp/src/guide.ts`. Two things to try: "Put this screenshot on a phone and make it look like a product photo" and "Make a short film of this recording, with music".

Tools answer with what a caller cannot see: that a headline lies on the device and where there is room for it, how long the film is now, or that a camera move brought the device under the words.

Exports are written to the working directory while they render. The name of a file decides its format: `.png` `.jpg` `.webp` `.avif` for pictures, `.mp4` `.webm` `.gif` or `.zip` (numbered PNGs) for films. All three take a `ratio`, such as `9:16`, and lay the project out for it without changing it. In `4:5` and `9:16` a laptop or display may come so close that the far side of its page leaves the picture, and the answer says how much. `9:16 whole` shows all of the device, `9:16 closer` brings it close. With `also` one export saves several formats, `shots` saves a picture of each shot you name, and `quality` goes from a quick `draft` to `best`. The editor shows how far an export is and can stop it.

Images, videos, music and fonts can come from a path on disk, an `https` address or a data URL. An address the server cannot reach, or whose certificate it does not know, is tried once more from the editor tab.

## Settings

Environment variables, all optional.

| Name | Default | |
| --- | --- | --- |
| `PACKSHOT_EDITOR` | `https://michaell14.github.io/packshot/editor/` | Editor that links point to. Its origin may connect. |
| `PACKSHOT_ORIGINS` | none | More origins that may connect, separated by commas. |
| `PACKSHOT_DIR` | the working directory | Where relative paths start and exports go. It has to exist. Downloads when a desktop app starts the server without a useful directory. |
| `PACKSHOT_PORT` | `7421` | First port to try. Several servers can run at once, each takes the next free one. |
| `PACKSHOT_TIMEOUT` | `90` | Seconds without a sign of life before a request is given up. The editor reports every 15 seconds during long work, also from a tab in the background. A value close to that can cut exports short. |

## Security

Any web page can try to reach a port on your computer, so the server refuses everything it does not expect.

- It listens on `127.0.0.1` only and checks the `Host` header, which stops DNS rebinding.
- Only pages from localhost, the editor's origin and `PACKSHOT_ORIGINS` may connect.
- Each start creates a new random code. The editor and the server first prove to each other that they know it, without sending it, and an editor that cannot is disconnected. The code travels in the part of the link after `#`, which browsers do not send to web servers.
- The editor connects only after you choose Allow. Your AI tool can then open your other projects too. One editor is connected at a time.
- Media is read only from files with an image, video, audio or font extension whose contents match. Downloads need `https`, have a size and a time limit and cannot reach private networks.
- Windows network paths such as `\\server\share` are refused outside the working directory, because opening one sends your Windows login to that server.
- Exports stay inside the working directory, also through symbolic links, and replace a file only when asked to with `overwrite`. A file ends in `.part` until it is complete.
- Tools that can fetch a web address or replace a file say so in their annotations, so your AI tool can ask you first.

Previews are sent to the AI model you use, like any image you attach to a conversation.

## When it does not connect

- **The editor says that the link is from before.** Each start of your AI tool makes a new code. Ask it for a new link.
- **The link opens another editor than yours.** It goes to the website unless you name yours. See [Set up](#set-up).
- **Your editor is at another address.** The server only lets pages from this computer and from `PACKSHOT_EDITOR` in. Set that, or add the address to `PACKSHOT_ORIGINS`.
- **The editor speaks of different versions.** Reload its page. If that does not help, the server is the older one. Get the newest copy of the repository, with `git pull` or as a ZIP file, run `npm install` and `npm run build -w packshot-mcp` in it, and restart your AI tool.
- **The browser asks about other apps on this device, or about your local network.** Allow it. The editor needs it to reach the server on your computer. Chrome asks only once. If you chose Block, click the icon left of the address, switch on **Apps on device** and try again.
- **Safari.** It can block a secure page from reaching a local server. Use Chrome or Edge, or run the editor locally.
- **Requests stall.** Browsers slow down hidden tabs. Keep the editor visible in its own window.
- **The computer slept.** The connection is usually still there. If the browser put the tab away meanwhile, bring it to the front: it connects again by itself as long as your AI tool is running.

Two AI tools can run at once. Each starts its own server on its own port and gives you its own link, and one editor tab works with one of them at a time. A link that is opened in a second tab offers to use the project of the first.

## Develop

```sh
npm run build -w packshot-mcp
npx vitest run packages/mcp
```

Build again after every change to `packages/core`, because the bundle holds a copy of it, and restart the AI tool. The editor on the website does not have your change: start your own with `npm run dev` and name it in `PACKSHOT_EDITOR`, see [Set up](#set-up).

Commands live in `packages/core/src/commands` as pure functions on the project. A new one becomes a tool by joining the list in `packages/core/src/commands.ts`. The build bundles all dependencies, so the published package installs nothing else.
