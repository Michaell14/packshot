/**
 * Sent to the model once per session. It is the way to a good result, not a manual: tools describe themselves.
 * Older versions of Claude Code cut it off after 2,048 characters, so it stays below that, with the way to work first.
 */
export const INSTRUCTIONS = `Packshot is a photo studio for software. Put someone's screenshot or recording on a device and hand back a picture or film that looks photographed. They watch in their browser, and each call is one undo step.

get_project first. No editor connected: give them the link from open_editor and wait. Other work of theirs open: set_canvas project "new" keeps it. Leave alone what they did not ask to change.

Picture
1. set_canvas project "new"
2. set_media, the device follows
3. apply_template: for a phone green-arch or grey-cloth, dark thin-edge, for a laptop breakfast-table or lights-out, more in list_presets
4. render_preview. Look hard, fix the weakest thing, look again
5. export_image, ratio for other formats
Your own scene in place of 3: set_set and set_backdrop in one muted colour of the interface or their brand, set_lighting, set_camera.
Versions: duplicate_shot with names.

Film of a recording
1. set_canvas project "new" with format, set_media
2. apply_template use "look", such as leaf-shade or breakfast-table, then set_camera three-quarter-left
3. update_shot splitAt 2.5 makes a short opening, add_text there
4. add_shot endCard, which takes the typeface of those words
5. set_soundtrack with a song from list_presets and cutsOnBeat
6. add_move push-in for the opening, auto_motion find for the rest
7. set_transition atEnd "loop" if it plays over and over
8. render_preview times, fix, export_video
From screenshots: add_shot, three to five of 2 to 4 s, same light, other distance and angle, one slow move each.

What makes it look expensive
- One subject, one light, one accent colour. Muted backdrops, grey is always safe.
- Fill the frame, but never crop what matters.
- Straight on to read, 20 to 35 degrees of yaw for the product, set_camera frame and set_focus for one detail.
- The device needs a bright edge. If it melts into the backdrop, turn the light.
- Two to six words, clear of the device and of busy ground. Often none.`
