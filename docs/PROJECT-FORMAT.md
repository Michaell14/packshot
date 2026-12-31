# Project format

A Packshot project is one JSON document. The editor, the renderer, the templates and the AI tools all read and write the same shape, so you can also write one by hand or with a script, for example one picture per language or per release.

The schema is [`packages/core/src/schema.ts`](../packages/core/src/schema.ts). It has every field with its range and default, and it is short enough to read. This page covers what the schema does not tell you, and one complete example.

## Rules

- **Almost everything has a default.** Leave out what you do not care about. Shots, devices, layers, assets and focus areas need an `id`, any text of up to 64 characters. A layer also needs its `type`, an asset its `kind`, a soundtrack its `assetId`, and a focus area its `deviceId` and its place: `x`, `y`, `w` and `h`.
- **Units.** 1 is 100 mm, and devices have their true size. Angles are degrees, time is seconds, colours are `#rrggbb`.
- **The camera looks at the first device.** Moving that device moves the camera with it. To place it in the frame, use `camera.panX` and `camera.panY`. They count in radii of the device, so another model keeps the composition. A positive `panX` moves the frame to the right, and the device to the left.
- **`camera.zoom` of 1** fits the first device in the frame. 1.2 is a product shot, 3 is a macro.
- **Layers** are placed in fractions of the frame from its top left corner, and their size is a fraction of its height.
- **Names** of models, finishes, rigs, sets, surfaces and backdrops are the ids in [`packages/core/src/devices`](../packages/core/src/devices) and [`packages/core/src/presets`](../packages/core/src/presets). An AI tool gets them from `list_devices` and `list_presets`.

## Example

A film of two shots with one of the bundled sample screens. The camera drifts while a headline appears, then a crossfade leads to a close-up.

```json
{
  "version": 1,
  "name": "Tide chart",
  "canvas": { "width": 1920, "height": 1080, "fps": 30 },
  "assets": [
    {
      "id": "chart",
      "kind": "image",
      "name": "Tide chart",
      "src": "samples/tide-chart.webp",
      "mime": "image/webp",
      "width": 1206,
      "height": 2622
    }
  ],
  "shots": [
    {
      "id": "open",
      "name": "Opening",
      "duration": 3,
      "devices": [
        {
          "id": "phone",
          "model": "iphone-17-pro",
          "finish": "deep-blue",
          "screen": { "assetId": "chart" }
        }
      ],
      "camera": { "yaw": -24, "pitch": 6, "zoom": 1.05, "panX": -0.6, "lens": 85 },
      "background": { "type": "color", "color": "#e9c46a" },
      "lighting": { "rig": "sunlight", "shadow": { "opacity": 0.6 } },
      "set": { "id": "cyclorama", "color": "#e9c46a" },
      "effects": { "tone": "photo" },
      "layers": [
        {
          "id": "title",
          "type": "text",
          "text": "High water at 13:41",
          "font": "Bricolage Grotesque",
          "weight": 700,
          "size": 0.13,
          "x": 0.07,
          "y": 0.5,
          "width": 0.36,
          "align": "left",
          "color": "#1d3557"
        }
      ],
      "tracks": {
        "camera.yaw": [
          { "t": 0, "v": -30 },
          { "t": 3, "v": -18 }
        ],
        "layers.title.reveal": [
          { "t": 0.2, "v": 0, "ease": "out" },
          { "t": 1.4, "v": 1 }
        ]
      },
      "transition": { "type": "fade", "duration": 0.5 }
    },
    {
      "id": "detail",
      "name": "Detail",
      "duration": 3,
      "devices": [
        {
          "id": "phone",
          "model": "iphone-17-pro",
          "finish": "deep-blue",
          "screen": { "assetId": "chart" }
        }
      ],
      "camera": { "yaw": 28, "pitch": -8, "zoom": 2.6, "panY": -0.35, "lens": 85 },
      "focus": { "enabled": true, "strength": 8 },
      "background": { "type": "color", "color": "#e9c46a" },
      "lighting": { "rig": "sunlight" },
      "effects": { "tone": "photo" },
      "tracks": {
        "camera.panY": [
          { "t": 0, "v": -0.45, "ease": [0.3, 0, 0.2, 1] },
          { "t": 3, "v": -0.25 }
        ]
      }
    }
  ]
}
```

What a shot needs least is `{ "id": "a", "devices": [{ "id": "b" }] }`. That is an iPhone with an empty screen on light grey.

Words on a backdrop turn dark or light with it when somebody changes it. `"colorChosen": true` on a text says that its colour is meant, and keeps it.

## Movement

`tracks` animates. The key is the path of a field inside the shot, with devices and layers named by their id: `camera.yaw`, `devices.phone.pose.lid`, `devices.phone.screen.scroll`, `layers.title.opacity`, `lighting.rotation`, `background.color`. Any number or colour can move.

The value is a list of keyframes: `t` in seconds from the start of the shot, `v` the value, and `ease` how it gets from here to the next one. `ease` is `linear`, `smooth` (the default, which rests at both keys), `flow` (which runs on through keys that lead the same way), `in`, `out`, `expo`, `back`, `spring`, `hold`, or the four numbers of a CSS `cubic-bezier`.

A transition overlaps two shots. The example lasts 5.5 seconds and not 6.

`loop` on the project is a transition like the ones of shots, and leads from the end of the film into its beginning: `"loop": { "type": "fade", "duration": 0.6 }`. It lies over the end of the last shot, so the film gets no longer. Without it, or with `null`, the film stops there. Recordings fade the same way: the last one goes while up to that many seconds from before `videoStart` of the first come in, or nothing where that begins with the file.

`soundtrack.fadeOut` is in seconds. `null` leaves it to the end of the film: a quarter of it and three seconds at most, or next to nothing where the music of a loop runs on. A `fadeIn` of up to 0.2 s is as short there.

`markers` is a list of seconds of the whole film. The timeline shows them, and things snap to them. They change nothing in the picture.

## Media

| In the document | |
| --- | --- |
| `assets[].src` | Only for the samples that ship with Packshot: `samples/<name>.webp`, or `.mp4` for the four recordings. The list is in [`samples.ts`](../packages/core/src/samples.ts) |
| your own files | An asset without `src`, best with its `width` and `height` in pixels. The file lies beside the document in a `.packshot` file, named after the asset's id |
| `screen.assetId` | The picture or recording on a screen. `screen2` is the cover display of a foldable |
| `background.image.assetId`, `soundtrack.assetId`, an image layer's `assetId` | The other places for media |

For safety the editor ignores any other address in `src`.

## Open it in the editor

**Without files of your own**, name the JSON file `something.packshot` and choose **Open file** in the main menu.

**With files of your own**, make a zip with this content, and name it `something.packshot`:

```
project.json
media/screen.png      for the asset with the id "screen"
media/music.mp3       for the asset with the id "music"
```

Ids of assets may only use letters, digits, `-` and `_` here, because they become file names.

In a shell that is `zip -r something.packshot project.json media`.

The editor always opens a file as a new project. It mends what it can: numbers are brought into range, values it cannot read take their default, keyframes that do not fit their field are dropped, and a shot is left out only when nothing else helps. A script should be stricter, so check the document yourself:

```ts
import { Project } from '@packshot/core'

const project = Project.parse(json) // throws with the path of every field that is wrong
```

`@packshot/core` is a package of this repository. It is TypeScript without a build, so run your script with a tool that bundles or understands TypeScript.

## Render it without the editor

```bash
npm run shot -- project.json out.png --w 1920 --h 1080 --samples 64 --t 1.5
```

This draws the moment at `--t` seconds with the same engine, in a headless Chromium (`npx playwright install chromium` once). On a computer without a graphics card, begin with `--w 800 --h 450 --samples 12`. A list of `{ "out", "project", "w", "h", "samples", "t" }` in one JSON file renders many pictures in one go. It knows the bundled samples, not your own files in a `.packshot`.

## Versions

`version` is 1. New fields get a default, so old projects keep opening. A change that needs more than that raises the version and comes with a migration. A project from a newer version than yours is refused with a message.
