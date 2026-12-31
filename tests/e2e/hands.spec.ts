import { readFile } from 'node:fs/promises'
import { type Locator, test } from '@playwright/test'
import { SAMPLES, expect, lightweight, openEditor } from './helpers'

/** Types into a number the way hands do: the first digit opens the field. */
async function setNumber(number: Locator, value: string) {
  await number.focus()
  await number.pressSequentially(value)
  await number.press('Enter')
}

test('a screenshot becomes a lit phone film and a picture, by keyboard and names alone', async ({ page }) => {
  await lightweight(page)
  // The smallest window that still has both panels: the picture between them costs a third as much to draw.
  await page.setViewportSize({ width: 800, height: 560 })
  await openEditor(page)

  const subject = page.getByRole('complementary', { name: 'Subject' })
  const studio = page.getByRole('complementary', { name: 'Studio' })
  const timeline = page.getByRole('contentinfo', { name: 'Timeline' })
  const playhead = timeline.getByRole('slider', { name: 'Playhead' })

  await test.step('import a screenshot', async () => {
    const chooser = page.waitForEvent('filechooser')
    await subject.getByRole('button', { name: 'Replace' }).press('Enter')
    await (await chooser).setFiles(`${SAMPLES}/seating-plan.webp`)
    await expect(subject.getByText('seating-plan.webp')).toBeVisible()
  })

  await test.step('put it on another phone, in another finish', async () => {
    await subject.getByRole('button', { name: /^Change model/ }).press('Enter')
    await expect(page.getByRole('searchbox', { name: 'Search devices' })).toBeFocused()
    await page.keyboard.type('s26 ultra')
    await page.keyboard.press('Enter')
    await expect(subject.getByRole('button', { name: 'Change model: Galaxy S26 Ultra' })).toBeFocused()
    const white = subject.getByRole('radio', { name: 'White', exact: true })
    await white.press('Space')
    await expect(white).toBeChecked()
  })

  await test.step('light and backdrop', async () => {
    const rig = studio.getByRole('button', { name: /^Rig/ })
    await rig.press('Enter')
    const chosen = page.getByRole('radio', { name: 'Overcast', exact: true })
    await chosen.press('Space')
    await expect(chosen).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(rig).toHaveAccessibleName('Rig: Overcast')
    await expect(rig).toBeFocused()

    const colour = studio.getByRole('button', { name: /^Colour 1: / })
    const before = await colour.getAttribute('aria-label')
    await studio.getByRole('group', { name: 'Gradients' }).getByRole('button', { name: 'Dusk' }).press('Enter')
    await expect(colour).not.toHaveAccessibleName(before!)
  })

  await test.step('a focus area makes the camera move', async () => {
    await page.keyboard.press('3')
    await page.getByRole('button', { name: 'Add area' }).press('Enter')
    await expect(page.getByRole('button', { name: 'Area 1 on Galaxy S26 Ultra' })).toBeVisible()
    await expect(page.getByRole('radio', { name: 'Video', exact: true })).toBeChecked()
    await expect(timeline.getByRole('button', { name: /^Camera/ })).toBeVisible()
  })

  await test.step('two keys warm the light', async () => {
    const temperature = studio.getByRole('spinbutton', { name: 'Temperature' })
    await studio.getByRole('button', { name: 'Add keyframe: Temperature' }).press('Enter')
    await expect(studio.getByRole('button', { name: 'Remove keyframe: Temperature' })).toBeVisible()
    await playhead.press('End')
    await setNumber(temperature, '3200')
    await expect(temperature).toHaveAttribute('aria-valuetext', '3200 K')
    await playhead.press('Home')
    await expect(temperature).toHaveAttribute('aria-valuetext', '6500 K')
  })

  await test.step('export a picture', async () => {
    const open = page.getByRole('button', { name: 'Export', exact: true })
    await open.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Export' })
    await dialog.getByRole('radio', { name: 'Image', exact: true }).press('Space')

    // In full size there is time to think again.
    const start = dialog.getByRole('button', { name: 'Export image' })
    await start.press('Enter')
    await dialog.getByRole('button', { name: 'Cancel' }).press('Escape')
    await dialog.getByRole('button', { name: 'Stop export' }).press('Enter')
    await expect(page.getByText('Export stopped, no file was written.')).toBeAttached()
    await expect(start).toBeFocused()

    await dialog.getByRole('radio', { name: 'Custom' }).press('Space')
    await setNumber(dialog.getByRole('spinbutton', { name: 'Width' }), '320')
    await dialog.getByRole('radio', { name: 'Draft' }).press('Space')
    await expect(dialog.getByText('320 × 200')).toBeVisible()

    // An export may take as long as the test does.
    const download = page.waitForEvent('download', { timeout: 0 })
    await start.press('Enter')
    const file = await download
    expect(file.suggestedFilename()).toMatch(/\.png$/)
    const png = await readFile(await file.path())
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 200])

    await expect(page.getByText(/^Exported .+ It is in the downloads of this browser\.$/)).toBeAttached()
    await dialog.getByRole('button', { name: 'Done' }).press('Enter')
    await expect(dialog).toBeHidden()
    await expect(open).toBeFocused()
  })
})

test('everything on the plan can be dragged, and the keys go on working after it', async ({ page }) => {
  await lightweight(page)
  await openEditor(page)
  const plan = page.getByRole('group', { name: 'The studio from above' })
  await plan.scrollIntoViewIfNeeded()

  for (const name of ['Lights', 'Focus', 'Camera', 'Key light', 'Camera height', 'Key light height']) {
    await test.step(name, async () => {
      const grip = plan.getByRole('slider', { name, exact: true })
      const before = await grip.getAttribute('aria-valuetext')
      const box = (await grip.locator(name === 'Lights' ? 'ellipse' : 'line, circle, path').last().boundingBox())!
      // The circle of the lights is held at its left end, where no lamp and no paper is.
      const [x, y] = [box.x + (name === 'Lights' ? 0 : name === 'Focus' ? 4 : box.width / 2), box.y + box.height / 2]
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 6, y - 14, { steps: 3 })
      await page.mouse.up()
      await expect(grip).not.toHaveAttribute('aria-valuetext', before!)
      await expect(grip).toBeFocused()
      await page.keyboard.press('ControlOrMeta+z')
      await expect(grip).toHaveAttribute('aria-valuetext', before!)
    })
  }
})

test('whatever is removed by keyboard, the focus stays beside it and the change is said', async ({ page }) => {
  await lightweight(page)
  await openEditor(page)
  const said = (words: string | RegExp) => expect(page.getByRole('status').filter({ hasText: words }).first()).toBeAttached()

  await test.step('a device', async () => {
    await page.getByRole('button', { name: 'Change model: iPhone 17 Pro' }).press('d')
    await said('iPhone 17 Pro duplicated, 2 devices')
    const copy = page.getByRole('button', { name: 'Change model: iPhone 17 Pro, 2 of 2' })
    await expect(copy).toBeFocused()
    await copy.press('Delete')
    await said('iPhone 17 Pro deleted, 1 device')
    await expect(page.getByRole('button', { name: 'Change model: iPhone 17 Pro', exact: true })).toBeFocused()
  })

  await test.step('the last step that can be redone', async () => {
    await page.keyboard.press('ControlOrMeta+z')
    const redo = page.getByRole('button', { name: 'Redo' })
    await redo.press('Enter')
    await expect(redo).toBeDisabled()
    await expect(redo).toBeFocused()
  })

  await test.step('shots and keyframes', async () => {
    await page.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name: 'Image' }).press('ArrowRight')
    const timeline = page.getByRole('contentinfo', { name: 'Timeline' })
    await timeline.getByRole('button', { name: 'Add shot' }).press('Enter')
    await said('Shot 2 added')
    await timeline.getByRole('button', { name: /^Shot 2,/ }).press('Delete')
    await said('Shot 2 deleted')
    await expect(timeline.getByRole('button', { name: /^Shot 1,/ })).toBeFocused()

    await page.getByRole('button', { name: 'Add keyframe: Height' }).press('Enter')
    const row = timeline.getByRole('button', { name: /^Select all keyframes: Camera height/ })
    await row.press('Enter')
    await row.press('Delete')
    await expect(timeline.getByRole('button', { name: 'Animate' })).toBeFocused()
  })

  await test.step('the panels', async () => {
    await page.keyboard.press('ControlOrMeta+\\')
    await said('Only the picture. Escape brings the rest back.')
    await page.keyboard.press('Escape')
    await said('Everything is back.')
  })
})

test('a finish shows in the picture while the pointer rests on it, and stays only after a click', async ({ page }) => {
  await lightweight(page)
  await openEditor(page)
  const orange = page.getByRole('radio', { name: 'Cosmic orange' })
  const picture = page.getByRole('application', { name: /^Picture/ })
  const undo = page.getByRole('button', { name: 'Undo' })
  // Once it is finished, nothing changes by itself any more.
  let before = await picture.screenshot()
  const settled = async () => {
    const now = await picture.screenshot()
    const same = now.equals(before)
    before = now
    return same
  }
  await expect.poll(settled).toBe(true)

  await orange.hover()
  await expect.poll(async () => (await picture.screenshot()).equals(before)).toBe(false)
  await expect(orange).not.toBeChecked()
  await expect(undo).toBeDisabled()

  await orange.click()
  await expect(orange).toBeChecked()
  await undo.click()
  await expect(orange).not.toBeChecked()
  await expect(undo).toBeDisabled()
})
