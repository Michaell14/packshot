# Guide

How to get from a screenshot to a finished picture or film, one task at a time. The editor is at <https://michaell14.github.io/packshot/editor/>. If you run your own copy, start it with `npm run dev` and open <http://127.0.0.1:5173/editor/>.

- [Your first picture](#your-first-picture)
- [Compose the picture](#compose-the-picture)
- [Several shots and formats](#several-shots-and-formats)
- [A film from focus areas](#a-film-from-focus-areas)
- [A film by hand](#a-film-by-hand)
- [Sound](#sound)
- [Templates and your own look](#templates-and-your-own-look)
- [Brand colours and fonts](#brand-colours-and-fonts)
- [Export, and which format to choose](#export-and-which-format-to-choose)
- [When it is slow](#when-it-is-slow)
- [Where projects are stored, and how to move them](#where-projects-are-stored-and-how-to-move-them)
- [Shortcuts](#shortcuts)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="images/editor-light.webp">
  <img src="images/editor-dark.webp" alt="The editor: media, devices and layers on the left, the picture in the middle, camera, focus, backdrop, light, set and effects on the right">
</picture>

What is in the picture is on the left: media, devices, layers. How it is photographed is on the right: camera, focus, backdrop, light, set, effects. Every panel shows what you need most, and **More** opens the rest. Click the title of a section to close it. It then says in one line what is set in it. With <kbd>Alt</kbd> held, a click closes all others. A small dot beside a name marks a value that is no longer the one the rig, set or template came with. Double-click the number to go back to it. <kbd>\</kbd> hides both panels and brings them back.

## Your first picture

1. **Drop a screenshot on the picture.** You can paste it as well, or press **Choose file** on the picture. Packshot reads its size and picks a device that suits it: a phone for a phone screenshot, a laptop for a website. A notice says which one, and offers another way where there is one. If the blur of the scene would make your screen hard to read, it goes down.
2. **Change the device** if you like. Click its name under **Devices** to pick another model, and a round swatch for another finish. Each model takes the place of the one before, so you can try several, and going back brings back the picture you had. A device you picked by hand is not exchanged when you drop the next screenshot.
3. **Drag on the picture** to walk around the device. Scroll to get closer, drag with the right button to move the frame. The tiles under **Camera** jump to a useful angle.
4. **Wait a moment.** While you move, the picture is quick and a little rough. When you stop, it gets finer until the ring under it is full. Judge light and sharpness then.
5. **Export.** Choose **Export** at the top right, then **Export image**.

The project takes its name from your headline, and until there is one from your file. Click the name at the top to give it one of your own, which then stays. Exported files are named after the project. When that is still the name of your screenshot, they get "mockup" or "film" added, so they never replace the original.

If something goes wrong, undo with <kbd>Ctrl</kbd> <kbd>Z</kbd> (<kbd>Cmd</kbd> <kbd>Z</kbd> on a Mac). Everything can be undone.

No screenshot at hand? **Try a sample** and **Capture a window or tab** are the two buttons beside the word Media.

**A few things a dropped file can do**

- A browser window around your screenshot is cut off, and so is an empty border. **Show all of it** in the notice brings it back.
- A picture that is a little wider than the screen is shown whole, and its first and last line go on to the edges. A phone screenshot on a laptop gets a margin in a colour from the picture. **Fit** has the other ways.
- An open foldable shows a phone screenshot in **Two panes**, the start of the page on the left and what comes further down on the right. The display outside is under **Cover screen**. It shows the same as the main one until you give it something of its own.
- A page that is much taller than the screen can scroll in a film. The notice offers **Scroll through it**. A page too long for any graphics card keeps its width, so its text stays sharp, and loses its end.
- A phone screenshot and a website dropped together become two shots. **Put both in one picture** stands the phone in front of the laptop.
- A recording switches to **Video**, and the shot becomes as long as the recording, up to one minute. **Use all** takes the rest.
- An animated GIF, WebP, PNG or AVIF shows its first picture only. Convert it to MP4 to see it move.
- An audio file becomes the music, a font file becomes a font, a `.packshot` file opens as a project.
- A web address of an image can be pasted. Many sites do not allow that. Save the file and drop it instead.

## Compose the picture

**Fill the frame.** Most pictures get better when the device is larger than you first think. It may leave the frame, as long as the part that matters stays in.

**The studio from above.** The drawing at the top of the right panel shows where everything stands: the backdrop, the device, the camera and what it takes in, the plane that is sharp, the lamps. All of it can be dragged, or moved with the arrow keys. The camera comes closer or walks around, the focus moves back and forth, the round lamp is the key light, and the circle turns the whole rig. The small drawing in the corner is the same from the side, for how high the camera and the key light are. While you drag, the value stands beside it. With <kbd>Alt</kbd> it moves slowly, with <kbd>Shift</kbd> in big steps. The rows that say the same in numbers light up. On a phone it is under **Light**.

**Choose a lens like a photographer.** 24 and 35 mm look dramatic up close. 85 mm and longer look calm and flatter. The buttons under **Lens** keep the device the same size.

**Focus.** Double-click the spot that should be sharp. That switches **Focus** on and points it there. **Blur** is an aperture: f/2.8 is soft, f/16 is sharp almost everywhere. The numbers are those of an 85 mm lens that fills the picture with a phone. **Sharp depth**, under **More**, widens the part that stays sharp, in centimetres, which keeps text readable.

**Try before you choose.** Rest the mouse on a rig, a set, a surface, a finish, a gradient or a tone, and the picture shows it, quick and a little rough. Move away and everything is as it was. A click keeps it.

**Light.** Pick a **Rig**, which is a whole studio of lamps, and turn it with **Turn** until an edge of the device catches the light. If the device melts into the backdrop, that is the first thing to try. The key light is measured in stops: +1 is twice as bright, -1 half. **Pattern in the light** throws the shadow of a window, blinds or leaves.

**Backdrop and set.** **Backdrop** is what is behind, **Set** is what the device stands on. Some sets, such as the desk, the water and the dunes, cover the backdrop. **None** as a backdrop leaves the picture transparent. The papers under **Colour** have names, as they do on their rolls, and a new one comes down behind the device. **From your screenshot** offers colours that belong to your app. Words on the backdrop turn black or white with it, as long as you did not choose their colour. If you did, and it is hard to read now, the panel says so and offers the other.

**Text, glass and images.** Add them under **Layers**, and drag them on the picture. Double-click a text there to change its words where they stand. **Behind devices** puts words between the backdrop and the device. A new headline goes where the devices leave room. When there is none the camera steps back. If a device already runs past the edge of the picture, the camera stays, the words lie on the device, and the notice offers **Step the camera back**. A headline that gets longer breaks into two lines and then becomes smaller, so it stays inside its place. Turn off **Shrink to fit** under **More** to keep the size you set. A picture lies on the shot with a soft shadow, a logo with a transparent background without one. A glass layer is a clear shape that bends what is behind it, good as a label under a line of text.

**More than one device.** The plus beside **Devices** adds one next to the first and steps the camera back so that both fit. Click a device on the picture or in the list to work on it. **Stand on the ground**, under **More**, keeps it from floating when you tilt or fold it.

**Look at it alone.** The button at the end of the bar under the picture, or <kbd>Ctrl</kbd> <kbd>\</kbd>, clears everything else away. A film plays there too, with <kbd>Space</kbd>. <kbd>Esc</kbd> brings everything back. Hold <kbd>B</kbd> to see your screenshot as it is, and let go to see what became of it.

**With the keyboard.** Go to the picture with <kbd>Tab</kbd>. The arrow keys walk the camera around, further with <kbd>Shift</kbd>. With <kbd>Alt</kbd> they slide the picture, and <kbd>+</kbd> and <kbd>-</kbd> zoom. When a layer is selected they move the layer, and with the focus tool the spot that is sharp. A screen reader says what is in the picture and what each key did. The [shortcuts](#shortcuts) have the rest.

## Several shots and formats

**Several shots.** Drop several screenshots at once and each gets a shot of its own, sorted by file name. A strip under the picture shows them. Its plus adds more, and you can drag them into order.

**One look for all.** Make one shot look right, then choose **Use this look in all shots**. You pick what to carry over: backdrop, light, set, effects, device finish, camera and focus. Your screenshots and words stay where they are.

**Another format.** Click the size at the top. The list starts with wide, square, portrait and story, and goes on with the exact pixels of the App Store, Product Hunt, YouTube thumbnails, link previews, X headers and LinkedIn covers. Any other size can be typed in below. The picture is laid out again for the new shape, starting from the format you were in or a closer one you worked on, and going back brings back what you had. What you move by hand in one format stays with that format.

**The camera in other formats.** Turn it in the format you began with, and the others turn along. Turn it in another one, and only that one changes. If you went on to nearly the same shape before you first turned it, such as from 16:10 to 16:9, that is the one you began with. **Lay out like**, at the end of the list of sizes, gives up such a turn. In a very different shape the camera may go round a little by itself, so that a single device fills more of the frame.

**Laptops in tall formats.** In a portrait or story picture, a laptop, a display, a browser window or a tablet on its side comes so close that people can read its page on a phone. The far side of the page is outside the picture then. A page with everything in the middle, such as a login, stays whole, and so does one with a focus area on its far side. A film that visits focus areas begins with the whole device, because it comes close by itself, and one that was close to the page ends with the whole device. The button with a laptop beside the size, **Whole device**, shows all of it, and once more brings it closer again. The list of sizes has the same choice as **Closer** and **Whole device**. Each format remembers its own, and an export in that format uses it.

**Many formats at once.** You do not have to switch. The export dialog has **Also as** with 16:9, 1:1, 4:5, 9:16 and, for images, 3:1. At **1×** they have the pixels feeds show, such as 1080 × 1350, whatever your canvas measures, and **2×** doubles them.

**A launch in one go.** **Launch kit** in the export dialog makes eight images at the size each place asks for: post, portrait, story, wide, Product Hunt, link preview, X header and LinkedIn cover. Every one is laid out for its shape and named after its place, and they come in one zip.

**App Store screenshots.** Choose **App Store, iPhone 6.9″** or **App Store, iPad 13″** as the size, make a shot for each screenshot, and export. The dialog is already set to all shots at **1×**, because the store only takes the exact size.

## A film from focus areas

This is the quickest way to show what matters in an app: you mark places on the screen, and the camera visits them.

<img src="images/focus-areas.webp" alt="The editor in video mode with two numbered areas drawn on the screen of the device and the camera move in the timeline">

1. Switch to **Video** at the top. The timeline opens.
2. Choose **Focus areas** under the picture, or press <kbd>3</kbd>.
3. Drag over each part of the screen that the camera should visit, in the order you want. A thin line shows where the screen is, and a drag that begins beside it starts at its edge. The numbers show the order, and you can drag them into another one.
4. Press <kbd>Space</kbd> to play.

**Find the moments.** With a recording on the screen and no areas yet, this button in the bar above the picture looks for up to four places where something happens, and sends the camera there in time. Where a whole new screen comes and stays, or something changes over the whole width, it picks what stands out there. A headline that is there from the start gets time to be read first. It works in your browser, and nothing leaves it. Change the areas it finds as you like, or undo it.

**At the right moment.** In a recording, things happen at a time of their own. Move the playhead to where a menu opens, draw the area, and the camera is there by then. The row **Focus areas** in the timeline has a numbered block for each one: drag a block to change when the camera is there, drag its end to change how long it stays, click it to choose the area on the picture. Where two are close together the camera moves faster, and the block says **Short move**. As long as you draw without moving the playhead, the areas share the film evenly. **Space areas evenly** goes back to that.

The bar above the picture changes the move. **Rest** is how long the camera stays on the chosen area. The button in front is named after the style of the move. It opens a list of styles (Glide, Straight on, Punch, Orbit, Macro drift, Handheld, Flyover), **Fill** for how close it gets, **Drama** for how far it leans, and **Pull back out at the end**, which also makes the shot loop. **Fit shot length to the move** gives the shot the time the move needs.

The move is made of ordinary keyframes, so you can change it by hand in the timeline. What you changed at one area stays when you move another. **Plan the move again** starts over from the areas.

## A film by hand

**Ready moves.** **Animate** in the timeline has camera moves (slow push in, orbit, reveal from macro, dolly zoom, parallax drift), device moves (float, turntable loop, screen scroll) and entrances (rise and settle, lid open, unfold, blur in). Point at a move to see it on your own picture, and click to keep it. The number beside it is how long it takes, and **Length of a move** sets another one. After an entrance the camera drifts on a little, so the rest of the shot is not a still. **Reveal from macro** opens on your focus point or first focus area, or else on the strongest detail of the screen. A frame shows which for a moment, and you can drag it somewhere else. On a ground, **Rise and settle** sets the device down from above. **Remove all animation** takes the focus areas and the focus the moves had set along.

**Words with a time of their own.** Every text, glass and image has a bar in the timeline, over the whole shot at first. Drag the bar to move it, and its ends to change when the layer comes and goes. The small menu at each end says how. A layer comes in with **Cut**, **Fade in**, **Fade and rise** or **From blur**, a text also **Word by word**, and goes out the same ways backwards.

**When the device needs the room.** If the camera brings a device over your words, they go before that, or come in once it has made room. Where the camera comes back in time to read them again, so do they. A notice says when, and offers **Show until the end**, **Show from the start** or **Keep them away**. Words you gave a time yourself stay as they are.

**Your own.** Move the playhead, then click the small diamond beside a number. It fills in: that is a keyframe. Move the playhead again, change the number, and a second one is set for you. To set them for everything you touch, turn on **Record changes as keyframes**, the round button beside the clock. A change late in the shot leaves everything before the last keyframe as it was.

**Curves.** Select a keyframe and press <kbd>Enter</kbd> to choose how the move speeds up and slows down. With three or more in a row, **Flow** passes the ones in the middle without a stop. For a single keyframe you can type its time and value there. To make several slower or faster, select them and drag an end of the frame around them.

**Shots.** **Add shot**, **Duplicate shot** and **Split at playhead** are above the timeline. The round mark between two shots sets the transition: Cut, Crossfade, Dip to colour, Blur, Slide or Zoom through, and **Use for all cuts** gives it to the others too. When you change the length of a shot, a loop and a move that fills it go along. Where keyframes you timed by hand are cut off, a notice says so and offers to fit them in. Hold <kbd>Alt</kbd> while you drag to stretch everything.

**The end.** The round mark at the end of the last shot says what happens there. **Stop** ends the film on its last picture. **Loop** turns the last moment into the beginning, with the same transitions as between shots, so the film goes round without a jump, as a video and as a GIF. A single shot can loop into itself too. The film stays as long as it was. **Add an end card** in the same place adds one more shot in the look of the last one: the name of the project and your first headline, with the device rising from the foot of the picture. Type over the words, they are ordinary text. In a film that loops they leave before the beginning comes back.

**Markers.** Press <kbd>M</kbd>, or the small peg to the left of the time scale, to mark the frame at the playhead, also while the film plays, for example where a voice says the word that matters. Shots, keyframes, focus areas and the bars of layers snap to markers. They stay at their moment of the film when shots change. A click or tap on the time scale close to a marker goes right to it. There, <kbd>M</kbd> or the peg removes it, and <kbd>Shift</kbd> <kbd>M</kbd> removes all.

**Time.** The clock above the timeline shows seconds and, smaller, the frame within the second. Click it to type a time, such as `4.5`, or a number of frames, such as `14f`.

**Recordings.** With a recording on the screen, **Media** has **Start at**, **Speed** and **Loop**. When a shot is too short for its recording, the end of its bar is hatched. As you shorten it, Packshot says how much is cut off and offers to play the recording just fast enough to fit. You can also record straight from Packshot: **Capture a window or tab**, then **Record a video**, then cut the start and end off.

Two rules that rarely fail: one slow move per shot, and shots of two to five seconds.

## Sound

- **Music.** Choose **Add music** at the bottom of the timeline. It has four pieces to listen to and pick from, calm, bright, light and driving, and **Choose a file** for your own. All four are equally loud and go round without a seam, however long the film is. You can also drop an audio file. Drag the wave sideways to choose where the music starts. **Music settings** has volume, fades and **Repeat until the end**. Unless you set **Fade out** yourself, music takes up to three seconds to go at the end of a film. In a film that loops it runs on into the beginning where the film ends on a bar, and **End on a bar of the music**, at the end of the last shot, sees to that.
- **On the beat.** The four pieces show their beats as fine marks in the wave, with a stronger one for each bar. Shots, keyframes, focus areas and the bars of layers snap to them. For a song of your own, choose **Tap the beat** in **Music settings** and tap along while it plays. Then **Put the cuts on the beat** moves every cut to a beat near it. The film keeps its length, no shot gets too short to be seen, and what moves in the shots is fitted. A cut without a beat near enough stays, and a notice says so. The middle of a transition counts as its cut.
- **Sound of a recording.** A recording that has sound is heard from the start. To leave it out, switch off **Sound** under **Media**.
- **In the export.** The dialog has a **Sound** switch when there is something to hear. GIFs and picture sequences are silent.

The four pieces were made for Packshot. Use them anywhere, without naming anyone. For any other track you need the rights.

## Templates and your own look

**Templates** opens the gallery, or press <kbd>T</kbd>. It shows the templates with your own screenshot in them as far as your graphics card allows. A template takes your headline and your second line into its own type, and keeps a device you picked by hand when it is of the same kind. A size you picked yourself stays. Templates that suit your picture come first, and the others say what they were made for. With several pictures, those that suit no screen in a template are left out, and the notice says so.

When it would change more than that, you choose. **The whole template** is its scene, camera and type with your picture and your words. The card says what it replaces, and whether the size changes. **Only its look** takes its backdrop, light, set, effects and finish. Your pictures, words, camera and length stay. Both show what you will get.

**Keep your own.** Main menu (the logo at the top left), **Save as template**. It then waits under **Yours** in the gallery. Your templates stay in this browser.

Where a template has more lines than you wrote, its sample words stay. They are easy to miss. The export dialog names them before you save.

## Brand colours and fonts

**Colours.** Every colour field opens with the colours of the project, the ones found in your screenshot and the ones you saved. **Save this colour** keeps up to 32 of them for all projects in this browser. **Backdrop** also offers some **From your screenshot**.

**Fonts.** Drop a `.ttf`, `.otf`, `.woff` or `.woff2` file, or choose **Add file** in the list of fonts. It is there for all your projects, and a saved project file takes it along. **Installed** lists the fonts on your computer in browsers that allow it. Those do not travel with a project file: on another computer the text falls back to a different font until you add the file.

**Logo.** Drop it as an image layer. A PNG or SVG with transparency works best.

## Export, and which format to choose

| For | Choose |
| --- | --- |
| Website | WebP or AVIF, **2×**. They are far smaller than PNG |
| App Store | The store size as canvas, PNG, **1×** |
| Slides, documents, print | PNG, **2×** to **4×** |
| Your own backdrop | PNG or WebP with **Transparent background** |
| Social media, product pages, video editors | MP4 with H.264 |
| Small film on your own website | MP4 with AV1 or HEVC, plus H.264 for older devices |
| Film with a transparent background | WebM with VP9. It does not play transparent in Safari |
| Chats and places that take no video | GIF, 640 or 960 pixels on the longer side, 15 to 25 frames a second |
| Further editing without any loss | PNGs, a zip of numbered pictures |

Two settings decide how fine an image is. **Size** is the number of pixels. **Detail** is the number of exposures: **Draft** to check something, **High** for almost everything, **Ultra** for strong blur in a large print.

For a film, **Quality** sets the size of the file and **Motion blur** how smooth fast moves look. 16 samples are right for most films. Fast moves get more of the file than calm moments, so words stay readable in **Compact** too.

The dialog knows what your browser can write. Where that is not what you chose, it takes the closest and says so. It also says how large the file will be, and measures how long it will take. With more than one shot, or one that moves, the slider under the preview picks the moment for an image. You can switch to another tab or window while it runs. Keep the tab with the export open. An image develops in front of you, exposure by exposure. When it is done, drag it out of the dialog to wherever it should go, or use **Copy**. Films can only be dragged out in Chrome and Edge.

## When it is slow

Packshot draws everything on your graphics card, so the card decides.

1. **Check that the card is used.** In Chrome, open `chrome://gpu` and look for "WebGL: Hardware accelerated". If it says software, turn on graphics acceleration in the browser's settings under System.
2. **Close other tabs that draw a lot**, such as video calls, maps and other 3D pages.
3. **While you work**, moving is always the quick version. Mirror floors, several devices and blur cost the most.
4. **For a long export** the dialog itself offers what saves the most time, with the time that is left. Fewer samples of motion blur, 30 frames a second in place of 60 and a smaller size help most. Where none of them is enough, the first button does all of them at once.
5. **To check a film**, export it at 720p with motion blur **Off** first.

If the picture stays empty and a message mentions WebGL 2, the browser is too old or blocks the graphics card.

## Where projects are stored, and how to move them

Projects are saved in this browser a moment after every change. **Saved** beside the name says so. You find all of them in the main menu under **Projects**.

That also means:

- **Another browser or computer does not have them.** Choose **Save file** in the main menu to get a `.packshot` file with everything in it, and **Open file** on the other side.
- **Clearing the site data of the browser deletes them.** Save a file of whatever you want to keep.
- **Safari deletes them after a week** in which you have not opened Packshot. In Safari, save a file each time you are done.
- **The address counts.** The website and a copy on your own computer are two places to the browser, each with projects of its own. So are `http://127.0.0.1:5173` and `http://localhost:5173`, although they are the same server. Stay with one. If another program uses port 5173, `npm run dev` takes the next free one, and that is another place again. `npm run dev -- --port 5180` lets you choose. The [server for AI tools](../packages/mcp/README.md#set-up) and the [browser extension](../apps/extension/README.md#install) open the website until you tell them otherwise.
- **A project is open in one tab at a time.** A second tab gets a copy and tells you.
- **When the browser runs out of space**, Packshot says so and offers **Save file**. Delete projects you no longer need to make room.

A `.packshot` file is a zip with a readable document and your media inside. Opening one always makes a new project and never replaces one you have.

**Copy link** puts a whole project into an address. It only works without files of your own, and while Packshot runs on your computer the link opens there only.

## Shortcuts

Press <kbd>?</kbd> in the editor for this list. On a Mac, <kbd>Cmd</kbd> takes the place of <kbd>Ctrl</kbd>, and <kbd>Option</kbd> that of <kbd>Alt</kbd>. If single keys get in your way, for example with voice control, switch off **Shortcuts with a single letter or digit** there.

| Project | |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>Z</kbd> | Undo |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Z</kbd> or <kbd>Ctrl</kbd> <kbd>Y</kbd> | Redo |
| <kbd>Ctrl</kbd> <kbd>O</kbd> | Open file |
| <kbd>Ctrl</kbd> <kbd>S</kbd> | Save file |
| <kbd>T</kbd> | Templates |
| <kbd>E</kbd> | Export |
| <kbd>?</kbd> | Shortcuts |
| <kbd>\</kbd> | Hide or show the panels |
| <kbd>F6</kbd> | Next part of the window |

| Tools | |
| --- | --- |
| <kbd>1</kbd> | Orbit |
| <kbd>2</kbd> | Set focus |
| <kbd>3</kbd> | Focus areas |
| <kbd>F</kbd> | Fit to frame |
| <kbd>Ctrl</kbd> <kbd>\</kbd> | Only the picture, and back |
| <kbd>B</kbd> | Hold to see the screenshot |
| <kbd>Esc</kbd> | Back to orbit, then deselect |

| Picture | |
| --- | --- |
| <kbd>Arrow keys</kbd> | Turn the camera, or move the layer or the focus |
| <kbd>Alt</kbd> <kbd>Arrow keys</kbd> | Slide the picture |
| <kbd>+</kbd> <kbd>-</kbd> | Zoom |
| <kbd>Page Up</kbd> <kbd>Page Down</kbd> | Roll |

| Selection | |
| --- | --- |
| <kbd>D</kbd> | Duplicate |
| <kbd>Backspace</kbd> or <kbd>Delete</kbd> | Delete |

| Timeline | |
| --- | --- |
| <kbd>Space</kbd> | Play or pause |
| <kbd>,</kbd> <kbd>.</kbd> | Previous and next frame |
| <kbd>[</kbd> | Previous shot |
| <kbd>]</kbd> | Next shot |
| <kbd>M</kbd> | Set or remove a marker |
| <kbd>Shift</kbd> <kbd>M</kbd> | Remove all markers |

| In the timeline | |
| --- | --- |
| <kbd>←</kbd> <kbd>→</kbd> | Move by a frame, 10 with Shift |
| <kbd>↑</kbd> <kbd>↓</kbd> | Row of keyframes above and below |
| <kbd>Ctrl</kbd> <kbd>←</kbd> <kbd>Ctrl</kbd> <kbd>→</kbd> <kbd>Page Up</kbd> <kbd>Page Down</kbd> | Previous and next keyframe of the row |
| <kbd>Home</kbd> <kbd>End</kbd> | Start and end |
| <kbd>Alt</kbd> <kbd>←</kbd> <kbd>Alt</kbd> <kbd>→</kbd> | Reorder a shot, or move a focus area |
| <kbd>F2</kbd> | Rename a shot |
| <kbd>Enter</kbd> | Curve of the selected keyframes |
| <kbd>Ctrl</kbd> <kbd>A</kbd> | Select all keyframes |
| <kbd>Ctrl</kbd> <kbd>C</kbd> <kbd>Ctrl</kbd> <kbd>V</kbd> | Copy and paste keyframes |

| With the pointer in the timeline | |
| --- | --- |
| Drag the edge of a shot | Change its length |
| Alt-drag the edge | Stretch the animation too |
| Drag the frame of keyframes | Pull them apart or together |
| Alt-drag a keyframe | Leave a copy |
| Drag across the rows | Select keyframes |
| Ctrl or ⌘ while dragging | Do not snap |

| On a focus area | |
| --- | --- |
| <kbd>Arrow keys</kbd> | Move, further with Shift |
| <kbd>Alt</kbd> <kbd>Arrow keys</kbd> | Resize |
| <kbd>Backspace</kbd> | Delete |

| On the picture | |
| --- | --- |
| Drag | Orbit |
| Right-drag or Space-drag | Pan |
| Scroll or pinch | Zoom to the cursor |
| Alt-drag | Roll |
| Double-click | Focus here |
| Shift while dragging | Keep to one axis |

| In a number | |
| --- | --- |
| Drag sideways | Change |
| Shift while dragging | In big steps |
| Alt while dragging | Slowly |
| Up and down | One step, 10 with Shift |
| Click and type | `1920/2` and `*1.5` work too |
| Double-click | Reset |
| Escape | Take it back |
