# Contributing

Thanks for helping. Two things matter most here: how the picture looks and how fast it feels. A small change that makes one device more true to life is as welcome as a feature.

By taking part you agree to be kind and to assume that others mean well.

## Set up

You need Node 22.12 or later.

```bash
git clone https://github.com/Michaell14/packshot.git
cd packshot
npm install
npm run dev
```

If you want to send your changes back, fork the repository first and clone your fork.

The editor runs at <http://127.0.0.1:5173/editor/>, and shows what you change in the code at once. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before your first change to the renderer.

For the commands that render or test in a browser, fetch one once:

```bash
npx playwright install chromium
```

If Linux then misses a library, `npx playwright install --with-deps chromium` brings it. `scripts/templates.mjs` and the scripts that make thumbnails also need `ffmpeg`.

## Find something to do

Look through the open issues, or start with what bothers you. For anything large, open an issue first and say what you have in mind, so nobody does work that cannot be merged.

Good first changes: [a finish](#add-a-finish) that is missing, [a template](#add-a-template), wrong wording in the editor, a gap in the [guide](docs/GUIDE.md).

## Check your work

```bash
npm run typecheck
npm test
npm run test:e2e
```

The third one drives the editor in a real browser and takes several minutes without a graphics card. On a busy computer, `E2E_PATIENCE=5` gives every step five times as long.

A pull request also has to build. After `npm run build`, `node scripts/check-build.mjs` tells you whether a page asks for a file that is not there, and `E2E_BUILT=1 npm run test:e2e` runs the browser tests on the finished site, as CI does.

**Anything visual needs before and after renders in the pull request.** Use the same command on both versions:

```bash
npm run shot -- --device macbook-pro-14 out.png --yaw 30 --pitch 15 --samples 32
npm run shot -- project.json out.png --w 1200 --h 800 --samples 32
```

Look at them at full size, and up close. Edges, reflections and the line where a device touches the ground show most mistakes.

**Anything in the render loop needs numbers.** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#speed) says how to compare two versions with `scripts/bench.mjs`.

**A shader, surface, set, preset or device** also needs `node scripts/shaders.mjs`, because a finished build says nothing about a shader that is broken. **The website** needs `node scripts/site-check.mjs`, which goes through it as a visitor does.

## Add a finish

1. Add it to its device in `packages/core/src/devices`: an id, a name, and the colour of the swatch.
2. Give it its colours under the same id in `apps/studio/src/engine/devices`: in `finishes.ts` for phones and laptops, in `specs.ts` for tablets, watches, foldables and displays, and in the device's own file under `flat`. Without them the first finish of the device is shown, and a test fails.
3. Render it from the front and the back. Next to its swatch in the editor it should look like the same colour:

   ```bash
   npm run shot -- --device iphone-17-pro --finish my-finish back.png --yaw 200 --pitch 15
   ```

4. Make its picture for the device picker, and add the file to your pull request. This draws every finish that has none, and a test fails without it:

   ```bash
   node apps/studio/src/editor/subject/devices/render.mjs
   ```

## Add a device

1. Add an entry to its family in `packages/core/src/devices`: name, pixels of the screen, finishes, size in millimetres.
2. Add its measurements to `specs.ts` of its family in `apps/studio/src/engine/devices`. Say in a comment where they come from.
3. Render it from the front, the back and the side, and its busiest corner from close by:

   ```bash
   npm run shot -- --device my-device front.png
   npm run shot -- --device my-device back.png --yaw 180
   npm run shot -- --device my-device corner.png --yaw 150 --zoom 4 --panX 0.4 --panY 0.6
   ```

4. Compare with photographs. Proportions, corner radius and the width of the border around the screen matter more than small parts.
5. Make its pictures for the device picker with `node apps/studio/src/editor/subject/devices/render.mjs`, and add them to your pull request.

Work from published dimensions, or measure the device yourself. Do not import CAD files or meshes of a manufacturer, and do not add logos or wordmarks.

## Add a template

A template is a [project](docs/PROJECT-FORMAT.md) with a name and a description, in `packages/core/src/templates`.

1. Build the picture in the editor with one of the sample screens (**Try a sample**, beside the word Media), and choose **Save file** in the main menu.
2. Turn the file into code. This prints the project and leaves out whatever is at its default:

   ```bash
   node scripts/to-template.mjs my-template.packshot
   ```

3. Put it into the file of the collection that fits, with an id, a name and the fields its neighbours have. Write one plain sentence that says what it looks like and what it is good for.
4. Put its id into the order in `templates/index.ts`.
5. Render it to have a look, and try it in the gallery with a dark, a light and a wide screenshot of your own:

   ```bash
   node scripts/templates.mjs my-template --out /tmp/look --w 900 --samples 16
   ```

6. When it is right, render its picture for the gallery and add it to the pull request. `check-build.mjs` refuses a build without it:

   ```bash
   node scripts/site-wall.mjs my-template
   ```

   A film also gets a clip, from `node scripts/templates.mjs my-template --films`.

A template should add a picture the gallery does not have yet: another angle, light or idea, not another colour.

## Add a light, a set, a backdrop or a command

See [Add something](docs/ARCHITECTURE.md#add-something) in the architecture notes.

## House rules

- Everything visible lives in the project document. New fields need a default, so old projects keep opening.
- Materials in the scene come from `MaterialKit`, or lens blur will skip them.
- Third-party assets must be CC0 or similarly free, and listed in [docs/CREDITS.md](docs/CREDITS.md).
- Public addresses and the npm name are written in `packages/core/src/links.ts`. The few files that cannot import them are compared by a test.
- Comments say why. Words in the interface are short, plain and in sentence case.
- No new dependency without a reason in the pull request. What the first picture needs is loaded first, everything else later.

## Licence

Packshot is [MIT](LICENSE) licensed, and so is what you contribute to it.
