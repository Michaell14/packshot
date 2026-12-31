# Architecture

Packshot is a static web app plus an optional local MCP server. There is no backend: projects and media stay in the browser.

```
packages/core     Project schema (zod), animation, timeline, devices, templates, commands. Pure, no DOM.
apps/studio       Vite app with three pages: site (/), editor (/editor/), templates (/templates/)
  src/engine      Renderer. Knows nothing about React or the store.
  src/harness.ts  A bare page around the engine, for the scripts below
  src/store       Zustand editor state. Every project change goes through `commit`.
  src/editor      Editor UI
  src/lib         Storage, files, fonts, notices
  src/site        Landing page and template gallery
  src/ui          Design tokens and control kit
  offline         The service worker
packages/mcp      stdio MCP server, talks to an open editor over a local WebSocket
apps/extension    Chrome extension (Manifest V3)
scripts           Headless rendering, gallery pictures, measuring speed, sample screens
tests/e2e         Playwright tests of whole tasks in the editor
```

## Rules

- One document. Anything visible is described by the `Project` JSON in `packages/core/src/schema.ts`. No hidden state in the engine or UI. New fields need a default so old files load.
- 1 world unit is 100 mm. Devices are true to scale and face +Z.
- Camera pan and focus distance are in frame radii (`DeviceInfo.radius` of the first device), so swapping hardware keeps the composition.
- Angles are degrees in the document, radians only inside maths.
- Any numeric or colour field can be animated by path through `shot.tracks`. UI code gets this for free from `NumberRow` and `ColorRow` in `src/editor/controls.tsx`.

## Rendering

`Engine` draws on demand. A change triggers one realtime frame (4x MSAA, HDR, filtered lens blur). Once nothing has changed for a moment, it spends idle time accumulating jittered sub-samples of the same moment into a float buffer: aperture position, sub-pixel offset, light position and, for video, shutter time. The average is a reference-quality image with real depth of field, area shadows and motion blur. The editor stops at 64. Between the 4th and the 20th sample the average fades in over the realtime frame, because fewer look worse than it. `LensBlur` is the whole lens blur of a realtime frame. In a sub-sample it only closes the gap to the neighbouring lens positions, so few samples show no ghosts. Exports use the same path with a fixed sample count: 16, 64 or 256 for a picture, 1 to 64 for a frame of a film. From 48 samples on they leave out multisampling: the jitter covers the pixel instead, and `lighting/pixel.ts` keeps shading in its middle. A change of the grade or of a layer in front keeps the average and only runs the finish again.

Another plain colour behind the devices comes down like new paper (`Engine.unroll`, `pipeline/paper.ts`). The picture before and the one after are drawn once each, and for 280 ms a single pass puts the hem of the sheet between them. Where the two hardly differ something stands in front of the paper, so the hem passes behind it without a mask. It only ever happens on the canvas, any other change ends it, and an export never sees it.

A frame that is too large for the working buffers is developed in tiles (`pipeline/tiles.ts`). Bloom is measured once on a small version of the whole frame, so tiles meet without a seam, and layers in front go over the finished frame.

`withLens` (in `engine/uniforms.ts`) patches materials so each vertex shifts by its own circle of confusion. Every material in the scene must come from `MaterialKit` or be wrapped in `withLens`, otherwise it stays sharp when everything else blurs.

Without a spot somebody chose, the lens is on what a photographer would pick: the display nearest the camera and the middle of the frame, or the rear lenses seen from behind (`engine/auto-focus.ts`). Every piece of glass in the picture has a price, and those close to the lowest one share the focus, so it passes from one to the next instead of jumping.

`GroundShadow` flattens casters onto the ground along many light directions and averages them in ground space: soft key shadow in red, ambient occlusion in green. A moving device gets eight directions and a smaller map, a resting one 96. Each is only added where its shadow can reach, and drawn without the details of a device that are too small to show in it. `Contact` adds the last few millimetres, the dark line where a device touches the ground, from a height map of its underside. Every device has a part of that map to itself, so a watch next to a television keeps a fine line. Neither depends on the camera, so orbiting never recomputes them. A black shadow colour means automatic: the surface's own colour in less light.

With no set, `shadowCatcher` darkens the backdrop itself instead of laying grey over it. Animated backdrops that read as a wall rather than a floor get their shadow from `WallShadow`, on an invisible plane behind the devices. Those that are water or open sky bring a ground to stand on instead, a pond or a dark mirror (`setOf` in `engine/sets/index.ts`). These two mirror the scene, which means drawing it a second time (`sets/kit/reflection.ts`). A dark mirror is faint enough for a realtime frame to do that at about a third of its height and without antialiasing. Sub-samples take half.

A wall is never one flat tone. `lighting/wall-light.ts` puts the spot of a lamp behind the devices: its middle shows the colour as picked and the edges of the frame are darker. Backdrop and painted sets ask the same function, so they stay one surface. Each rig describes its spot next to its panels and lamps in `lighting/rigs.ts`.

What a device mirrors has three layers. The rig is a neutral studio, filtered once. `lighting/room.ts` swaps the walls of that studio for the backdrop, the floor and the shadow in the picture. `lighting/sheen.ts` hangs one graduated card of light where the screen mirrors it into the camera, and a second one for the other half of a foldable (`panels` in `DeviceModel`). `lensLamp` in `light-shader.ts` adds a small lamp that only camera lenses see.

`Occlusion` measures how much of the studio a surface sees from depth maps around the subject. It only runs while sub-samples accumulate. Every pixel sends out a few rays per sub-sample, where its diffuse light comes from and around its mirror direction, and the map that looks along a ray most closely tells whether it gets out. Every sub-sample replaces one map, and the last ones lead back to the first, so the next picture finds them in place.

Metal edges are rounded by a few tenths of a millimetre, which is less than a pixel in most pictures. Four samples would hit such a line here and miss it there, and leave a row of dashes. So `measureEdges` finds the roundings of a device, all but those of its keys, when it is built and stores with each vertex how wide its edge is and which way it can grow. The vertex shader widens an edge to one pixel, and the fragment shader gives it the share of that pixel it really covers and the face behind it the rest (`lighting/fine-edges.ts`). With more than 32 sub-samples half a pixel or less will do, which keeps the line as fine and bright as it is. Up close nothing changes.

A stage has exactly two lights, a key and a hemisphere fill. Switching one off sets its intensity to zero, because a changed light count recompiles every material. `adoptMaterials` (in `engine/lighting/light-shader.ts`) patches materials right before they are first compiled with what three does not offer: colour temperature, a gobo in the key light, softer shadows, occlusion and light from screens. Devices and sets do not need to know. Unlit ground shaders join in by pasting `GOBO_PARS` and `GLOW_PARS` and adding their uniforms.

The `studio` set has lamps, stands and a camera around its table, and somebody who orbits would soon have one of them before the lens. `Aside` (`sets/studio/aside.ts`) rolls them out of the frame, just far enough, as long as the picture is one of the devices. In a picture that takes in the studio they stand in their places and only make way for the devices. Light and shadows stay where they are.

Colour is linear and premultiplied until the grade pass. The `natural` tone curve is the identity up to 0.8, so screenshots keep their exact colours. `photo`, the look of a new shot, has a shoulder and deeper shadows. Screens and backdrops pass through its inverse first (`pipeline/film.ts`), so they still come out as `natural` would show them.

Backdrop, devices, sets and layers are plug-ins behind the interfaces in `engine/contracts.ts`, each loaded on demand.

Refining a still starts after a short pause without changes and has one batch of work on the graphics card at a time (`Engine.batch`), so the next key or drag never waits for a picture nobody will see.

Nothing half finished is ever drawn. `Engine.rehearse` checks a shot before its frame: modules and media have to be there, devices are built one per animation frame, and `Warmup` has every shader compiled at once, off the main thread where the browser can. Until all of that is done the last picture stays on the canvas, at its old size. Missing files hold it up for 1.5 seconds at most, and never while something plays or is dragged. A material that is drawn outside of the scene, such as a depth pass, joins in through `ahead` (`pipeline/fullscreen.ts`); every `Fullscreen` pass does so by itself. The first picture asks for no more shaders than it draws with. A pass that most pictures do without is wrapped in `seldom`, and `Pipeline.expect` names those that a shot needs after all. Once the graphics card is through with that picture, the passes that only sub-samples use (`atRest`) are compiled together before the first of them. The remaining ones and whatever is hidden in the scene follow one by one between the sub-samples (`Warmup.another`), so the first click on something else finds them ready. A material that takes another shader later on says so with `remade`, or the next draw would wait for it. What the first picture then waits for is mostly the size of the device shader, not the number of programs: a driver compiles a function again for every place that calls it, so `lighting/light-shader.ts` calls the light and the reflection lookups once, in loops that run once or twice. Shader errors are only read in development, because asking for them stops the page once per program. `scripts/shaders.mjs` reads them for everything the catalogue has.

## Devices

Devices are code, not imported models: a 2D outline swept through an edge profile (`engine/devices/kit/geometry.ts`). That keeps a phone at a few kilobytes, gives analytic normals that hold up in macro shots, and avoids licensing questions. No logos or wordmarks are modelled.

## Editor

- `store/store.ts` holds the project and the undo history. `setValues` writes any number of paths as one undo step, and writes keyframes instead of values where a field is animated or recording is on.
- An interaction that writes more than once, such as a drag, is a `Step` (`store/step.ts`): one undo step, and `cancel` takes back only what it wrote itself. `Gesture` is a step that also keeps the canvas live. A step sets fields only in the shot it began in, and what goes on by itself, such as a glide of the camera, arrives before an undo or another shot (`whileUnderway`). Drags follow the pointer with `holdPointer` (`ui/press.ts`), which reports when Escape or the system called them off.
- `ui` is the kit every panel is built from. A number is shown and read through a `unit` (`ui/number.ts`), so what a field shows is what it understands when typed. Which unit a value of a shot has is in `editor/units.ts`, for the panels, the timeline and the readouts alike: apertures, stops, millimetres. How a moment is written is in `editor/timeline/clock.ts`, for the website as well. What is stored does not change with it. A group of buttons takes `useRove`: one tab stop, arrow keys inside.
- The studio from above (`editor/studio/plan`) is drawn from the document alone: `geometry.ts` puts devices and the edges of the picture to scale and the camera on a logarithmic one, `lamps.ts` reads the lamps out of the rigs the engine lights with. Only the distance of the automatic focus comes from the last frame.
- `editor/viewport` owns the canvas and camera gestures, `editor/timeline` keyframes, shots and music, `editor/overlays` handles and focus areas, `editor/intake` everything that brings media in: drop, paste, capture and the browser extension, `editor/shots` the strip under a still picture and what people do with whole shots. Shots nobody named count up in the order of the film (`core/names.ts`). Its pictures, and those along the bars of the timeline, are drawn by the same engine, only once the picture on the canvas is finished, which then stays as it is (`editor/shots/idle.ts`). A move somebody points at in the menu is played by the engine alone (`timeline/rehearse.ts`), and the project only hears of it when it is chosen. A rig, a set, a finish or a look under the pointer is tried the same way (`viewport/trial.ts`), and the studio from above follows both. What happens in a recording is found by comparing small pictures of it (`overlays/moments.ts`). The beats of the music come from `core/rhythm.ts`, and `core/on-beat.ts` moves all cuts to them at once.
- A file makes a good picture by itself. `intake/inspect.ts` looks at it, `intake/landing.ts` deals files out to devices and shots, and `intake/place.ts` commits that as one step and says what happened. Which device suits a size (`suit.ts`), how pose and camera follow another device (`swap.ts`) and how it takes the place of the one before (`exchange.ts`) are decided in core, so a dropped file, the model picker and AI tools give the same result. `exchangeDevice` remembers the picture somebody began with, so trying one model after another neither shrinks nor shifts it. A device somebody picked by hand is never exchanged.
- A website and a phone screenshot can share one picture. `core/together.ts` decides which devices go together and stands the phone in front of the laptop. The notice after a drop offers it, it never happens unasked. Notices about a picture wait until that picture is on the canvas (`intake/shown.ts`).
- The field `fit` of a text holds the words its size was chosen for, such as those of a template. Other words are set to about the same room when they are drawn (`engine/layers/fit.ts`): a longer line breaks first and then shrinks, not below 60 %, unless the words are as large as a poster. The size in the document stays as it was, so shorter words get it back.
- The bundled sample screens exist in more than one shape. A sample with `of` in `core/samples.ts` is another one drawn again for another screen. `fitSamples` (`core/bundled.ts`) shows the version closest to the device it is on, and after a change of device a different sample where none comes close. The first one comes back with its device, in the fit it had, unless somebody chose or placed another since. It never touches media somebody brought, or a sample they cropped or moved.
- What the first picture does not need goes through `later` (`editor/later.ts`): its own chunk, loaded when shown or once the page is idle after the first picture. Shared libraries are split by the groups in `vite.config.ts`. Import fflate only from modules that load on demand, and mediabunny only through `engine/media/reading.ts` and `engine/export/writing.ts`, so playing a video does not load what writes one. The page of the editor names the files of the app up front (`preloadApp` in `vite.config.ts`), and `main.tsx` asks for the devices on show as soon as the project is open.
- A look is backdrop, set, light, camera, effects and finish. `applyLook` (`core/look.ts`) carries any of them from one shot to others, with the keyframes on them. `applyTemplate` and `applyTemplateLook` (`core/templates/apply.ts`) put a template to use without losing what is the person's. A device makes way for the hardware their picture was made for, in the place and the share of the frame the designer gave it (`takePlace` in `core/swap.ts`). In a film it is whole in the picture all along, for which the camera begins closer to where it ends up, unless the film goes close to a detail or is about the same kind of device. A gradient that was painted down to the end of the ground still ends there with other hardware, a phone that was turned, another camera and in another format, all along a film: `core/skyline.ts` works out where that is, with the numbers of the water set. It does not up close, where the hardware is the subject, nor where several devices share a shot, which are the design. A picture takes a place there only when their shapes roughly agree, or when nothing somebody brought comes closer (`templates/places.ts`); what has no place is left out, and the notice says so. Words somebody wrote take the first texts of the template, in order, set in its type (`templates/words.ts`), and a device picked by hand stays when it is of the same kind. `sampleTexts` finds words nobody has replaced yet, which the notice after a template, the export dialog and the AI tools mention.
- How a picture sits on a screen it was not made for is decided once, in `seated` (`core/seat.ts`), for a dropped file, a template, a change of device and the AI tools alike. A little too wide, it is shown whole below the notch and its first and last calm row go on to the edges (`extend`). A phone picture on a wide screen stands on ground of its own colour with round corners (`inset`), and on the open display of a foldable it fills a pane on either side of the fold, the second one further down the page (`split`), unless the page is so short that both would show the same. Anything else fills the screen (`cover`) with the part where most happens. The colours, calm rows and busy parts are read once when a file comes in (`lib/glance.ts`), and `screenColor` in the engine clamps to what is shown, so none of it costs a texture read.
- The gallery draws templates with the person's own screen in a worker (`editor/templates/preview`), which runs the whole engine on an offscreen canvas. The page only hands over media and fonts. Without a graphics card it draws nothing but the two pictures somebody has to choose between.
- Every colour picker starts with `ColourShelf`: the colours of the project, of the screenshot and the saved ones (`lib/brand.ts`). A text names a font family. Files for it are assets of kind `font`, known to the browser under the name `fontFace` gives them, so they can never replace a font of the editor itself.
- On phones and upright tablets both panels and the timeline become one sheet (`editor/Sheet.tsx`), under the picture or beside it when the phone lies on its side. `usePhone` (`ui/layout.ts`) decides, and its media query is repeated in the CSS modules that depend on it. Popovers open inside the sheet there (`Dock`), and a menu unfolds its second level in place, so what is being changed stays in sight.
- What is added finds its own place: a text or picture where nothing is yet, another device beside the first as the camera sees them (`core/room.ts`). The camera steps back for them only when everything was in the picture before. Panels and commands share this too. Words that a planned camera move would cover are given a time around it (`timeWords` in `core/word-times.ts`), written as the same keyframes the bars in the timeline write.
- A film that loops (`project.loop`) is made in one place: in its last moments `locate` in `core/timeline.ts` answers with the first shot as what comes next, as it is before its start. Preview and export both ask it for their pictures and know nothing of loops. `finished` puts the length of the film on whole frames of a file, so none is there twice. The words of an end card are gone by then, written as keyframes like any other end of a layer. Whatever changes how a film ends or how long its card is goes through `cardLeaves` (`core/end-card.ts`).
- Words on a backdrop stay readable when it changes, whoever changes it: `store/readable.ts` applies the rule of the commands (`core/commands/ink.ts`) to every edit, in the same undo step. A colour somebody chose for words (`colorChosen`) stays, and the panel offers the other. A shadow in a deeper tone of its ground goes along with it (`shadowOn` in `core/tone.ts`), in the panel and in commands. The blur over a person's own screenshot has a limit as well (`core/sharp.ts`).
- `editor/announce.ts` is the one voice for screen readers. What somebody did, and what an undo took back, is worked out by comparing two projects (`editor/describe.ts`). A new field of a shot needs its words in `timeline/names.ts`, and a test fails until it has them. Removing something with the keyboard goes through `editor/keep-place.ts`, which puts the focus on what is left beside it. Elements with `data-region` are the stops of F6.

## Formats, sound and export

- A project is laid out for one canvas at a time. When the shape of the canvas changes, `keepComposed` (`core/formats.ts`, called by `commit`) stores where layers and camera were in `shot.compositions` and finds a place for them in the new shape. It starts from the shape the shot was in, which is the last one of the list. One that is clearly closer to the new shape comes first, unless it is out of date: it does not know some of the layers, or has a device where the words are. Going back restores what was there, except that words added since then bring their own framing where the old one has a device in their place. Only place and size belong to a composition, and in `fits` the words each size was chosen for. Everything else is shared. What people move by hand in a format stays with that format, and so does the place other hardware was given in it.
- Which way the camera looks (yaw, pitch and roll) is shared as well, until a format needs a turn of its own. A composition then has these three in its `camera`, with their keyframes, and one without them follows the shot, as all do in older files. There are two ways to get one. `createFit` finds it (`engine/layers/turn.ts`): when the shape changes a lot and a single device would cover less than a third of the frame, the camera goes round by up to 20 degrees, and where no horizon is in the way it rises or leans a little too. It does so only if the device then fills clearly more, the page on it is as easy to read and its lines climb no further, all along a film, and only in sets that look alike from every side. Or somebody turns the camera in a format, which marks it as `turned`. The format a shot was made in is its `home`. Turning the camera there turns it in every other format by as much, but for those that are `turned`. A new project has a size before anybody chose one, so where nobody has turned the camera at home yet, a turn in a format close to it makes that one the home. **Lay out like** gives such a turn up again.
- What a camera move, another device or another shape would push out of the picture or into the words is kept inside by `zoomToKeep` (`core/inside.ts`), from the estimates in `core/coverage.ts`. It only ever steps back, and never touches a detail that filled the frame before.
- Finding that place is `createFit` in `engine/layers/compose.ts`: it projects devices and measures text, and `arrange.ts` decides, with nothing but rectangles, what goes beside, above or below what. `view.ts` measures devices, `angle.ts` turns the camera, `words.ts` sets text, `tall.ts` shares out the height of a tall frame and `page.ts` knows what a page is about. Words that share a left edge, a right edge or a centre at home share it in every format, and the largest of them says where it is (`aligned` in `arrange.ts`). Words that would run into small print in a corner above them start under it (`takenBy`). Camera moves planned from focus areas are planned again by the editor (`editor/formats.ts`), because only the renderer can measure a screen.
- In frames of 4:5 and taller a single wide device comes closer: the first 64 to 78 percent of the width of its page reach from the margin to the edge of the frame, under the words and above a part of the keyboard, and the rest is outside. Pages with Hebrew or Arabic words on the picture lose their left side instead. It stays whole when the page is about its middle (a dialog, a login, a centred headline, which `isCentred` reads from `Asset.detail`), when a focus area lies further over, when the device is a phone, whose letters are large for its width, or folds, when a film steps back to it after it was close to its page (`isBack`), when words lie on it, when a painted horizon holds the camera, when it comes from a frame that was as narrow, when the camera has a planned move to parts of the page, or when the words leave no room. In a film the beginning or the end is composed if it shows the page, or else the moment that shows the most of it, and close-ups keep their framing. What stays whole tries a layout as wide as the frame, turned to be read, low under larger words, and with the keyboard cut off where that gains a lot. It is taken only when it is clearly better. Devices side by side, and a wide one without words, take the width of the frame and stand low in any set, but for a shelf, which hangs in the middle of its wall (`grounded`). How high something is there is measured in the new frame (`widened`), because a camera further above sees it higher.
- Somebody can choose between closer and whole for a format. The choice is in `shot.crops`, apart from `compositions`, because a layout nobody touched is made again after every edit and has to come out the same way. `cropOf` (`core/formats.ts`) says how a device stands and whether there is a choice, `withCrop` makes it, and `pageCut` (`core/coverage.ts`) estimates which part of the page is outside for the answers of commands. A shot from a file without `crops` was laid out before there was a choice, and keeps the layout it was saved with (`holdLayouts` in `lib/project-file.ts`).
- `engine/media/sound.ts` mixes the sound of recordings sample by sample, in step with the frames `screenTiming` shows. The editor plays the same pieces an export writes, so both sound the same. Everything runs at 48 kHz. Where a film loops, the sound of its last shot goes while what the first recording has right before its beginning comes in, and one that ends up where it began runs on.
- Sound codecs work in blocks of about 20 ms and come a few milliseconds late, so left to themselves they make a file longer than its picture. `engine/export/coded-sound.ts` tries out what the codec does, then moves the blocks so that the last one ends with the picture and the rest is skipped at the beginning.
- `editor/export/plan.ts` turns the choices of a person into what this browser and graphics card can really write, with notes that say so. Nothing may fail after the render that could have been known before it. `useJob.ts` runs one export at a time, lets go at once when cancelled and keeps every file that was finished.
- A coded film has a pace (`engine/export/pace.ts`): keyframes are known before the first frame, so the speed of the devices across the picture tells how many bits each moment needs. Encoders share out one rate evenly and leave the words a fast move lands on a smear. `paced.ts` changes the rate of the encoder on the way, after trying on two empty frames whether it can do that, and the estimate of the file adds up the same plan.
- Without motion blur a frame still takes four samples, with the shutter closed. One alone has steps along every edge.
- What would take long comes with advice: `editor/export/quicker.ts` offers the settings that save the most, with the time each of them leaves. The preview shows any moment of the film (`Moment.tsx`).
- Still pictures develop on the page: `onDraft` of an offline render hands over the frame after 1, 2, 4, 8 samples and so on. Several of them hang on one sheet (`editor/export/Sheet.tsx`), which `hang` in `sheet.ts` lays out as large as they fit. The launch kit is a list of places with fixed sizes, `KIT` in `plan.ts`.
- The music in `editor/songs` is a score and a few instruments written out sample by sample. A worker plays it into a WAV file when somebody opens the menu, so it costs no download. Sound past the end is added to the start, which is why it loops without a seam. Every piece is brought to -16 LUFS, measured the way broadcasters do (`loudness` in `band.ts`).
- `engine/layers/fonts.ts` tries a font again when a download fails and never remembers a failure as success. A picture or recording that fails stays empty until somebody asks again, the computer is back online or an export begins. An export waits for all of them. What is still missing is said in words, in the editor (`intake/load-watch.ts`), in the export dialog and on the finished file (`lib/missing-media.ts`, `lib/missing-fonts.ts`).
- An export takes the engine over (`takeOver` in `engine/export/session.ts`) with a project and size of its own. The canvas of the person never changes.

## Saving

`lib/autosave.ts` writes the open project to IndexedDB (`lib/db.ts`) shortly after a change. A web lock gives each project to one tab. A second tab that opens it goes on with a copy under a new id and says so. Browsers without locks notice a foreign write by the revision of the record, and make the copy then. A page that closes cannot wait for the database, so unsaved work goes to local storage at once (`lib/journal.ts`) and the next visit files it. `lib/project-file.ts` reads and writes `.packshot` files and treats every file as hostile. Templates and fonts people keep are records of the same kind with a flag on them, so one index knows every file that is still needed. One bad value never costs a project: `repairProject` in core brings numbers into range, sets back what it cannot read, drops keyframes that do not fit their field and leaves out only the shots that are beyond that. A last project that took the tab down before there was a picture of it stays closed on the next visit, which says so and offers to open it again.

Until somebody types a name, a project goes by the headline in it, and by the first file as long as there is none (`retitled` in `core/title.ts`, called by `commit`). A name that the end card says as well is that of the product, and no headline takes its place. Exported files take theirs from the project and the shot (`core/names.ts`), but never the exact name of a file that came in (`exportTitle`). The list of projects shows its first shot, copied off the canvas while somebody works on it (`editor/shots/project-picture.ts`). When the storage of the browser is full, `lib/unsaved.ts` says so and offers to save a file instead. When the browser clears storage, an open project is stored again and the next visit is told.

Media is stored once, under a fingerprint of its bytes, and assets are named after it. What does not fit is held in memory for as long as the tab lives, and every save tries again, so a dropped file is always usable at once. Media that no project, template, font or undo step needs any more is removed by `cleanUp`, and only by the one open tab: another could be about to use a file it has not listed yet.

Recordings, and large videos that have to be rewritten when they come in, go to the private disk space of the browser while they grow (`lib/scratch.ts`), or to memory where there is none. Every visit has a folder of its own, and the only open tab removes what a crash left behind.

## Commands and AI tools

`packages/core/src/commands` holds pure functions from a project to a project, with a schema and a sentence that says what changed. The MCP server offers them as tools and sends each call to the open editor, which applies it through `commit`, so everything an AI does can be undone.

Whoever calls them sees no picture, so the sentence also says what a person would notice at once: a layer on a device, words that are hard to read, a device cut off by the edge, a jump at a cut, and where there is room (`commands/placement.ts`, `commands/ink.ts`). These are estimates from `core/coverage.ts`. It says only what is new, never what was so before.

The link from `open_editor` carries a token that the server makes up when it starts. Server and editor each prove that they know it before anything else is said (`commands/protocol.ts`), and neither ever sends it. The editor works through requests one after the other (`editor/connect/requests.ts`): each is one undo step, a waiting one reports what it waits for, and a cancelled one changes nothing. What a command cannot know from the project the editor works out before and hands over in its context: where parts of a screen are (`measures`), and the moments of a recording (`finds`).

A link opens a new tab, while the project it is meant for may be open in another. Tabs find each other over a `BroadcastChannel` (`editor/connect/tabs.ts`). The new one asks the person, makes sure that the server answers, and hands the pairing to the tab that was used last. The server gives the session to whoever connected last, so nothing is lost when that tab does not follow.

What a preset brings along is data in core: the key light of a rig, the palette of a moving backdrop, the options of a set. Panels and commands both read it through `commands/presets.ts`, so the same pick gives the same picture either way.

Public addresses and the npm name live in `packages/core/src/links.ts` and nowhere else in code. While `LINKS.studio` is empty there is no hosted editor, and the tools point at a local one. While `LINKS.mcpPublished` is false nothing tells people to run the server with `npx`, because the name on npm could be anybody's. While `LINKS.repository` is empty no page links to the source, the guide or the issues, for the same reason: people build and run what they find there.

`npm run build` does three things around Vite. `scripts/notices.mjs` writes the licences of all packages in use to `public/THIRD-PARTY-NOTICES.txt`, and stops when it meets a licence it does not know. `scripts/policy.mjs` puts a content security policy into every finished page. A page that is to load a script, a font or a picture from somewhere else is blocked by it, in a build and not in `npm run dev`. `scripts/offline.mjs` writes the service worker from `apps/studio/offline/worker.js`, which opens the editor without a connection once somebody has used it. With a connection every page comes from the server, so it can never hold an update back. A part of the editor that cannot be loaded says so through `editor/missing-parts.ts`.

## Speed

Speed is a feature. These are the rules:

- At rest nothing is drawn. After 64 samples the page is idle.
- Only what changed is computed again. An orbit takes about 15 passes and leaves shadows, set and environment alone. Moving a device takes about 55, because its shadows are baked anew.
- Dragging a slider compiles no shader.
- Aim for less than 120,000 triangles in a phone and 250,000 in a laptop, with its keys instanced.
- Textures and buffers take 110 to 160 MB for one device in a small window. The template `class-photo` takes about 430 MB and is the one to try after a change to memory.
- Avoid allocating in the render loop, and never rebuild geometry per frame. Dispose of what you create.
- Everything a first picture can do without is loaded later.

Measure before and after a change, and only ever compare within one run:

```bash
node scripts/bench.mjs --build /tmp/before          # before the change
node scripts/bench.mjs phone --against /tmp/before  # after it
node scripts/bench.mjs phone --without occlusion    # what one feature costs
node scripts/bench.mjs phone --passes               # every pass of a frame
```

The scenes are `phone`, `blur`, `laptop` and `pair`, and the id of a template works as well. The times are CPU time of the browser's GPU process, which does all the drawing where there is no graphics card. They tell which of two versions costs more, not how fast it is on a real card. Use at least five `--pairs`, the default. With `--headed` on a computer with a card, read the column `wall`.

## Add something

Every catalogue entry is data in core and a builder in the engine, joined by an id. Commands, panels and AI tools take new entries over by themselves, and tests go through all of them.

**A finish.** A line in the catalogue, one with its colours in the engine, and a picture for the device picker, see [CONTRIBUTING.md](../CONTRIBUTING.md#add-a-finish).

**A device.** An entry in its family's file in `packages/core/src/devices`: id, name, pixels of the screen, finishes, outer size in millimetres, framing centre and radius. Then its measurements in the family's `specs.ts` in `apps/studio/src/engine/devices`, and materials for its finishes. A plain slab needs only the entry. A new family also needs a line in `engine/devices/index.ts` and a builder that returns a `DeviceModel`: screens with materials from `kit.screen()`, a cheap `setPose`, and a `setFinish` that keeps the geometry.

**A light rig.** An entry in `packages/core/src/presets/lighting.ts` with the key light it was made for, and one in `engine/lighting/rigs.ts` with its walls, panels and flags, what glass should mirror (`sheen`), how the light falls on the wall (`pool`) and how much of it the edges of dark metal keep (`outline`). Balance it so that a white object reads close to white and the exposure does not change between rigs.

**A set.** An entry in `packages/core/src/presets/sets.ts`, a class on top of `StageModel` (`engine/sets/kit/stage-set.ts`), and its loader in `engine/sets/index.ts`. If it stands in front of the backdrop, name it in `INDOORS` (`engine/lighting/wall-light.ts`). If it covers the backdrop, name it in `GROUNDS` (`editor/studio/BackdropSection.tsx`), so that the panel can say so.

**A surface.** An entry in `SURFACE_PRESETS` (`packages/core/src/presets/sets.ts`) and one in `engine/sets/kit/surfaces.ts`, with its textures in `apps/studio/public/textures` and their origin in [CREDITS.md](CREDITS.md).

**A moving backdrop.** An entry in `packages/core/src/presets/backgrounds.ts` and a function `shade` in GLSL in `engine/backgrounds/presets`. It takes its colours from `base` and `accent`. `shares` says how much of the picture each colour fills, which decides between dark and light words on it (`core/ink.ts`): render it once per colour with that one white and the others black, and compare the light in the pictures. Time only reaches it as `uPhase`, which goes round once per loop, so motion built from whole multiples of it repeats without a jump.

Rigs, sets, surfaces and backdrops need a small picture for the panel:

```bash
node apps/studio/src/editor/studio/thumbs/render.mjs    # those that have none
```

The device picker shows every model in every finish, drawn by the engine at one scale. After a new device or finish:

```bash
node apps/studio/src/editor/subject/devices/render.mjs    # those that have none
```

**A template.** An entry in the file of its collection in `packages/core/src/templates`, and its place in the lists of `templates/index.ts`, where no two neighbours share a colour. `scripts/to-template.mjs` writes the entry from a file saved in the editor, and the whole way is in [CONTRIBUTING.md](../CONTRIBUTING.md#add-a-template). Try it with a dark, a light and a wide screenshot of your own, and with long words, before you call it done.

**A command.** A `defineCommand` in a file of `packages/core/src/commands`, which joins the list in `packages/core/src/commands.ts`. It takes a project and returns a new one, with a sentence for the person and errors that say how to fix the call. The server offers it as a tool after `npm run build -w packshot-mcp`. There are 40 tools, and some clients stop offering any beyond that, which a test guards. So extend a command before you add one.

## Try a render

```bash
npm run shot -- --device iphone-17-pro out.png --yaw 30 --pitch 10 --samples 32
```

The same script takes a [project as JSON](PROJECT-FORMAT.md) or a list of pictures. `node apps/studio/src/editor/studio/thumbs/render.mjs` redoes the small pictures in the panels, and `scripts/samples/build.mjs` the sample screens.

`scripts/templates.mjs` renders the pictures of the gallery. With `--films` it writes a short silent clip per film template next to its picture. A run that was stopped goes on with the frames it already has.

```bash
node scripts/templates.mjs --films --since packages/core/src/templates
```
