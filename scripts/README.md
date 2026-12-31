# Scripts

These run the real engine in a headless Chromium. Fetch it once with `npx playwright install chromium`. Without a graphics card, keep sizes and sample counts small.

| Script | What it is for |
| --- | --- |
| `shot.mjs` | One picture, or a list of them, from a device name or a [project as JSON](../docs/PROJECT-FORMAT.md). `npm run shot` is the same |
| `templates.mjs` | A look at templates while you work on them, and the films of the gallery. Needs `ffmpeg` |
| `site-wall.mjs` | The pictures of the templates for the gallery and the website, each in up to three sizes. Needs `ffmpeg` |
| `site-formats.mjs` | The picture on the website that takes every format. Needs `ffmpeg` |
| `site.mjs` `site-*.mjs` | Everything else the website shows. The top of each script says what it makes. Most need `ffmpeg` |
| `site-check.mjs` | Goes through the website as a visitor does, tries what can be tried, and follows every link. Run it after a change to the website |
| `bench.mjs` | What a picture costs, and whether a change made it dearer. See [Speed](../docs/ARCHITECTURE.md#speed) |
| `shaders.mjs` | Whether every shader compiles and draws. Run it after a change to a shader, a new preset, surface or device, or an update of three |
| `samples/build.mjs` | The sample screens that ship with the studio, from the pages in `samples/screens`. Needs Node 22.18 and `ffmpeg` |

These need no browser:

| Script | What it is for |
| --- | --- |
| `to-template.mjs` | The source of a template, from a file you saved in the editor. See [Add a template](../CONTRIBUTING.md#add-a-template) |
| `check-build.mjs` | Whether everything that the pages of a build name is in it. Run it after `npm run build` |
| `notices.mjs` `policy.mjs` `offline.mjs` | Steps of `npm run build`: the licences of all packages, the content security policy, and what the editor keeps for work without a connection |
| `pack.mjs` | The files of a release: studio, extension and MCP server. Run it after `npm run build`. `npm run pack` is the same |

## Pictures

```bash
npm run shot -- --device iphone-17-pro out.png --yaw 30 --pitch 10 --samples 32
npm run shot -- project.json out.png --w 1200 --h 800 --samples 16 --t 1.5
npm run shot -- batch.json
```

With `--device`:

| | |
| --- | --- |
| Camera | `--yaw` `--pitch` `--roll` `--zoom` `--panX` `--panY` `--lens` `--blur` |
| Device | `--finish` `--look real\|clay\|glass` `--landscape` `--lid` `--unfold` `--strap` `--tilt` |
| Screen | `--media /samples/tide-chart.webp`, or `--fill '#15161a'` for a plain colour |
| Scene | `--rig` `--light` (turns the rig) `--set` `--bg` |

Always: `--w` 1200, `--h` 800, `--samples` 16, `--t` seconds, `--shot` index of the shot from 0, `--shutter` seconds for motion blur. `batch.json` is a list of `{ "out", "project", "w", "h", "samples", "t", "shot", "shutter" }`.

## Gallery

```bash
node scripts/templates.mjs crown field-kit --out /tmp/look --w 900 --samples 12
node scripts/templates.mjs sundial --out /tmp/look --t 0,2,4,6
node scripts/site-wall.mjs
node scripts/templates.mjs --films
```

The first two are for looking. The third renders the pictures that are missing or only drafts, with `--force` all of them. The last renders every film. Both write to `apps/studio/public/templates`, which can take hours without a graphics card, and go on where they were stopped. For the films, add `--since packages/core/src` then, or those that are finished are rendered again. It skips every film that is newer than that folder.

## Shaders

```bash
node scripts/shaders.mjs --only "set water,backdrop mirrored"
node scripts/shaders.mjs --list
node scripts/shaders.mjs
```

A finished build does not ask whether a shader compiled. What is drawn with a broken one is just missing from the picture. This script asks, for every set and surface, backdrop, light, device, layer, blur, effect and transition, in the preview and in exports.

`--only` takes the cases whose name has all of the words, and more such lists after a comma. All of them take about four minutes without a graphics card. For a fault you get the error of the compiler, the line in the source, and the project it came up in, which `shot.mjs` can draw. GitHub runs it for every pull request.
