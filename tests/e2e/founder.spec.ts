import { readFile } from 'node:fs/promises'
import { type Download, type Page, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { SAMPLES, dropFile, dropFiles, expect, lightweight, openEditor } from './helpers'

const BRAND = '#c5532d'
/** What a button with that colour is called: the words for it, then its code. */
const BRANDED = /C5532D/

const subjectOf = (page: Page) => page.getByRole('complementary', { name: 'Subject' })
const studioOf = (page: Page) => page.getByRole('complementary', { name: 'Studio' })

/** Opens the export dialog and chooses the smallest thing worth looking at. */
async function exportSmall(page: Page, button: string, choose = async () => {}): Promise<Download> {
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Export' })
  await choose()
  await dialog.getByRole('radio', { name: 'Draft' }).click()
  await dialog.getByRole('radio', { name: 'Custom' }).click()
  const width = dialog.getByRole('spinbutton', { name: 'Width' })
  await width.fill('160')
  await width.press('Enter')
  // An export may take as long as the test does.
  const download = page.waitForEvent('download', { timeout: 0 })
  await dialog.getByRole('button', { name: button }).click()
  const file = await download
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toBeHidden()
  return file
}

/** Size of a picture and the colour in its top left corner, where there is nothing but backdrop. */
const seen = (page: Page, png: Uint8Array) =>
  page.evaluate(async (data) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const { width, height } = picture
    const g = new OffscreenCanvas(width, height).getContext('2d')!
    g.drawImage(picture, 0, 0)
    return { size: [width, height], corner: [...g.getImageData(4, 4, 1, 1).data.slice(0, 3)] }
  }, Buffer.from(png).toString('base64'))

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]))

test('buttons on the picture answer to a click, and the picture to a drag', async ({ page }) => {
  await lightweight(page)
  await openEditor(page)
  const picture = page.getByRole('application', { name: /^Picture/ })
  const turn = studioOf(page).getByRole('spinbutton', { name: 'Turn', exact: true }).first()

  // The picture catches the pointer for the camera, and must not do that to its buttons.
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose file' }).click()
  await (await chooser).setFiles(`${SAMPLES}/calm-site.webp`)
  await expect(subjectOf(page).getByText('calm-site.webp')).toBeVisible()

  const before = await turn.inputValue()
  const box = (await picture.boundingBox())!
  await page.mouse.move(box.x + 30, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + 110, box.y + 30, { steps: 4 })
  await page.mouse.up()
  await expect(turn).not.toHaveValue(before)
})

test('a founder turns a website screenshot into a launch card', async ({ page }) => {
  await lightweight(page)
  await openEditor(page)
  const subject = subjectOf(page)
  const studio = studioOf(page)
  const backdrop = studio.getByRole('button', { name: /^Colour: / }).first()

  await test.step('the screenshot lands on a laptop by itself', async () => {
    await dropFile(page, `${SAMPLES}/calm-site.webp`, 'image/webp')
    await expect(page.getByText(/^Shown on a MacBook/)).toBeVisible()
    await expect(subject.getByRole('button', { name: /^Change model: MacBook/ })).toBeVisible()
    await expect(subject.getByText('calm-site.webp')).toBeVisible()
  })

  await test.step('a template takes it along', async () => {
    await page.getByRole('button', { name: 'Templates' }).click()
    const dialog = page.getByRole('dialog', { name: 'Templates' })
    await dialog.getByRole('searchbox', { name: 'Search templates' }).fill('link card')
    await dialog.getByRole('button', { name: 'Blue link card' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: 'Canvas size: 1200 by 630' })).toBeVisible()
    await expect(subject.getByText('calm-site.webp')).toBeVisible()
  })

  await test.step('with words and a colour of her own', async () => {
    await subject.getByRole('button', { name: /^Review code/ }).click()
    await subject.getByRole('textbox', { name: 'Text' }).fill('Quiet\nis a\nfeature')
    await expect(subject.getByRole('button', { name: 'Quiet is a feature', exact: true })).toBeVisible()
    await backdrop.click()
    const hex = page.getByRole('dialog', { name: 'Colour' }).getByRole('textbox', { name: 'Hex colour' })
    await hex.fill(BRAND)
    await hex.press('Enter')
    await page.keyboard.press('Escape')
    await expect(backdrop).toHaveAccessibleName(BRANDED)
  })

  await test.step('the file on disk has that colour and the shape of a link card', async () => {
    const file = await exportSmall(page, 'Export image')
    expect(file.suggestedFilename()).toMatch(/\.png$/)
    const { size, corner } = await seen(page, await readFile(await file.path()))
    expect(size).toEqual([160, 84])
    expect(distance(corner, rgb(BRAND))).toBeLessThan(60)
  })
})

test('a website and its phone app end up in one picture, named after what came in', async ({ page }) => {
  await lightweight(page)
  await openEditor(page)

  await test.step('two files become two shots, and one click puts both into one', async () => {
    await dropFiles(page, ['calm-site', 'money-owed'].map((name) => `${SAMPLES}/${name}.webp`), 'image/webp')
    const both = page.getByRole('button', { name: 'Put both in one picture' })
    await both.click()
    await expect(both).toBeHidden()
    await expect(subjectOf(page).getByRole('button', { name: /^More for (MacBook|iPhone)/ })).toHaveCount(2)
  })

  await test.step('the file carries the name of the first one', async () => {
    const file = await exportSmall(page, 'Export image')
    expect(file.suggestedFilename()).toMatch(/^calm-site.*\.png$/i)
  })
})

test('a designer gives three screens one look, reloads and takes all of them along', async ({ page }) => {
  await lightweight(page)
  await openEditor(page)
  const subject = subjectOf(page)
  const studio = studioOf(page)
  const shots = page.getByRole('group', { name: 'Shots' }).getByRole('button', { name: /, \d of \d$/ })
  const backdrop = studio.getByRole('button', { name: /^Colour: / }).first()
  const screens = ['money-owed', 'parcel-wall', 'seating-plan'].map((name) => `${name}.webp`)

  await test.step('every file becomes a shot, in order', async () => {
    await dropFiles(page, screens.map((name) => `${SAMPLES}/${name}`), 'image/webp')
    await expect(page.getByText(/^3 files are now 3 shots/)).toBeVisible()
    await expect(shots).toHaveCount(3)
    for (const [i, name] of screens.entries()) {
      await shots.nth(i).click()
      await expect(subject.getByText(name)).toBeVisible()
    }
  })

  await test.step('one of them in a brand colour, then all', async () => {
    await studio.getByRole('radio', { name: 'Colour', exact: true }).click()
    await backdrop.click()
    const picker = page.getByRole('dialog', { name: 'Colour' })
    await picker.getByRole('textbox', { name: 'Hex colour' }).fill(BRAND)
    await picker.getByRole('textbox', { name: 'Hex colour' }).press('Enter')
    await picker.getByRole('button', { name: 'Save this colour' }).click()
    await expect(picker.getByRole('group', { name: 'Saved colours' }).getByRole('button', { name: BRANDED })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Use this look in all shots' }).first().click()
    await page.getByRole('button', { name: 'Use in 2 other shots' }).click()
    await expect(page.getByText('2 other shots have this look now.')).toBeVisible()
    await shots.first().click()
    await expect(backdrop).toHaveAccessibleName(BRANDED)
  })

  await test.step('undo takes it back in one step, redo returns it', async () => {
    // The message about the look offers an undo of its own.
    const bar = page.getByRole('banner')
    await bar.getByRole('button', { name: 'Undo' }).click()
    await shots.first().click()
    await expect(backdrop).toBeHidden()
    await bar.getByRole('button', { name: 'Redo' }).click()
    await shots.first().click()
    await expect(backdrop).toHaveAccessibleName(BRANDED)
  })

  await test.step('a reload right after a change loses nothing', async () => {
    await page.getByRole('textbox', { name: 'Project name' }).fill('Autumn case study')
    await page.keyboard.press('Enter')
    await page.reload()
    await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue('Autumn case study')
    await expect(shots).toHaveCount(3)
    await expect(subject.getByText(screens[0])).toBeVisible()
    await expect(backdrop).toHaveAccessibleName(BRANDED)
  })

  await test.step('all three in one file named after the project', async () => {
    const all = () => page.getByRole('radio', { name: 'All 3' }).click()
    const file = await exportSmall(page, 'Export 3 images', all)
    expect(file.suggestedFilename()).toBe('Autumn case study.zip')
    const pictures = Object.values(unzipSync(await readFile(await file.path())))
    expect(pictures).toHaveLength(3)
    for (const png of pictures) {
      const { size, corner } = await seen(page, png)
      expect(size).toEqual([160, 100])
      expect(distance(corner, rgb(BRAND))).toBeLessThan(60)
    }
  })
})
