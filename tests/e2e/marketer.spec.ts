import { join } from 'node:path'
import { type Download, test } from '@playwright/test'
import { patience } from './patience'
import { SAMPLES, apart, clickTrack, dropFile, expect, lightweight, openEditor, startServer, watch } from './helpers'

/** As short as three shots can be and still be told apart: a cut after every 14 of its 42 frames. */
const LENGTH = 0.7
const CUTS = [14 / 60, 28 / 60]
const FPS = 24

test('a recording becomes a film with a headline, music and three camera moves, for three formats', async ({ page }) => {
  // Seconds with a graphics card, and minutes on a busy computer without one.
  test.slow()
  await lightweight(page)
  await openEditor(page)

  const subject = page.getByRole('complementary', { name: 'Subject' })
  const timeline = page.getByRole('contentinfo', { name: 'Timeline' })
  const playhead = timeline.getByRole('slider', { name: 'Playhead' })
  const shots = timeline.getByRole('group', { name: 'Shots' }).getByRole('button', { name: /^letter-sort[^,]*, [\d.]+ s/ })

  await test.step('dropping it picks a fitting device and a film as long as the recording', async () => {
    await dropFile(page, `${SAMPLES}/letter-sort.mp4`, 'video/mp4')
    await expect(page.getByText(/^Shown on a MacBook/)).toBeVisible()
    await expect(page.getByRole('radio', { name: 'Video', exact: true })).toBeChecked()
    await expect(shots).toHaveAccessibleName(/, 6 s$/)
    await page.keyboard.press('Space')
    await expect(timeline.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  })

  await test.step('cut to length, and into three shots', async () => {
    const length = timeline.getByRole('spinbutton', { name: 'Length' })
    await length.fill(String(LENGTH))
    await length.press('Enter')
    await expect(shots).toHaveAccessibleName(/, 0\.7 s, /)
    await playhead.press('Home')
    for (const _ of CUTS) {
      await playhead.press('Shift+ArrowRight')
      for (let frame = 10; frame < 14; frame++) await playhead.press('ArrowRight')
      await timeline.getByRole('button', { name: 'Split at playhead' }).click()
    }
    await expect(shots).toHaveCount(3)
  })

  await test.step('a camera move for each', async () => {
    for (const [i, move] of ['Slow push in', 'Orbit', 'Reveal from macro'].entries()) {
      await shots.nth(i).click()
      await timeline.getByRole('button', { name: 'Animate' }).click()
      await page.getByRole('menuitem', { name: 'Camera' }).click()
      await page.getByRole('menuitem', { name: move }).click()
      // It is played once, and stops by itself.
      await expect(page.getByRole('status').filter({ hasText: `${move} added` }).first()).toBeAttached()
      await expect(timeline.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    }
  })

  await test.step('a headline in the last one', async () => {
    await subject.getByRole('button', { name: 'Text', exact: true }).click()
    await subject.getByRole('textbox', { name: 'Text' }).fill('Every letter answered')
    await expect(subject.getByRole('button', { name: 'Every letter answered', exact: true })).toBeVisible()
  })

  await test.step('music', async () => {
    const chooser = page.waitForEvent('filechooser')
    await timeline.getByRole('button', { name: 'Add music' }).click()
    await page.getByRole('button', { name: 'Choose a file' }).click()
    const track = { name: 'beat.wav', mimeType: 'audio/wav', buffer: clickTrack(2, [0.1, 0.35, 0.9]) }
    await (await chooser).setFiles(track)
    await expect(timeline.getByText('beat.wav')).toBeVisible()
  })

  const files: Download[] = []
  await test.step('one export for wide, square and tall', async () => {
    await page.getByRole('button', { name: /^Canvas size/ }).click()
    await page.getByRole('option', { name: /^Widescreen/ }).click()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Export' })
    await dialog.getByRole('button', { name: '1:1' }).click()
    await dialog.getByRole('button', { name: '9:16' }).click()
    page.on('download', (file) => files.push(file))
    await dialog.getByRole('button', { name: 'Export 3 videos' }).click()
    await expect(dialog.getByText('3 files')).toBeVisible({ timeout: 180_000 * patience })
    await expect.poll(() => files.length).toBe(3)
  })

  await test.step('every film has its shape, its length, its cuts and its music on the beat', async () => {
    const shapes = [16 / 9, 1, 9 / 16]
    // The last two frames of a shot and the first of the next, each in its middle.
    const around = CUTS.flatMap((cut) => [-1.5, -0.5, 0.5].map((n) => (Math.ceil(cut * FPS) + n) / FPS))
    for (const [i, file] of files.entries()) {
      const film = await watch(page, file, around)
      expect(film.width / film.height).toBeCloseTo(shapes[i], 1)
      expect(film.duration).toBeCloseTo(LENGTH, 1)
      for (const cut of [0, 1]) {
        const [before, last, first] = film.pictures.slice(cut * 3, cut * 3 + 3)
        expect(apart(last, first)).toBeGreaterThan(2 * apart(before, last))
      }
      expect(film.beats).toHaveLength(2)
      // Less than half a frame off. Compressed sound begins a few milliseconds around the tick.
      for (const [n, tick] of [0.1, 0.35].entries()) expect(Math.abs(film.beats[n] - tick)).toBeLessThan(0.02)
    }
  })
})

test('an AI tool puts the film on a laptop, adds a phone shot, changes the light and exports', async ({ page, baseURL }) => {
  test.slow()
  await lightweight(page)
  await openEditor(page)
  const ai = await startServer(`${baseURL}/editor/`)
  try {
    const link = /http\S+#connect=\S+/.exec(await ai.call('open_editor'))![0]
    await page.getByRole('button', { name: 'Connect AI' }).click()
    const dialog = page.getByRole('dialog', { name: 'Connect AI' })
    const connect = async (link: string) => {
      await dialog.getByRole('textbox', { name: 'Connection link' }).fill(link)
      await dialog.getByRole('button', { name: 'Connect', exact: true }).click()
    }
    // A tool that was started again has the port it had, and another code.
    await connect(link.replace(/[^.]+$/, 'x'.repeat(22)))
    await expect(dialog.getByText('That link is from before your AI tool was started again')).toBeVisible()
    await connect(link)
    await expect(dialog.getByRole('status')).toHaveText('e2e is connected')

    await ai.call('set_device', { model: 'macbook-pro-14' })
    await ai.call('set_media', { source: `${SAMPLES}/letter-sort.mp4` })
    await ai.call('set_lighting', { rig: 'golden' })
    await ai.call('update_shot', { duration: 0.5 })
    await ai.call('add_shot', { model: 'iphone-17-pro', duration: 0.5, name: 'On the phone' })
    await expect(dialog.getByRole('list', { name: 'Latest actions' }).getByText('Add shot')).toBeVisible()

    const state = await ai.call('get_project')
    expect(state).toContain('MacBook Pro 14')
    expect(state).toContain('On the phone')

    // Four frames, because every frame of an assistant's film is blended from many.
    const said = await ai.call('export_video', { path: 'launch.mp4', width: 160, fps: 4, sound: false })
    expect(said).toContain('launch.mp4')
    const film = await watch(page, join(ai.folder, 'launch.mp4'), [0.375, 0.625])
    expect(film.width).toBe(160)
    expect(film.duration).toBeCloseTo(1, 1)
    expect(apart(film.pictures[0], film.pictures[1])).toBeGreaterThan(5)

    // Every request is one step the person can take back.
    await dialog.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('button', { name: /^On the phone/ })).toHaveCount(0)
  } finally {
    await ai.stop()
  }
})
