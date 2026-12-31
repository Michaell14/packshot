import { type Page, test } from '@playwright/test'
import { expect, lightweight, openEditor } from './helpers'

/**
 * Every box of the interface sits on whole pixels. A fraction in one row moves
 * all rows below it, and blurs their letters and hairlines a little.
 */
const fractions = (page: Page) =>
  page.evaluate(() => {
    const off = (v: number) => Math.abs(v - Math.round(v)) > 0.02
    const found = new Set<string>()
    for (const part of document.querySelectorAll('header, aside, [role=toolbar]')) {
      for (const el of part.querySelectorAll('*')) {
        // What is inside a drawing or a line of text goes by its own measure.
        if ((el.closest('svg') && el.tagName !== 'svg') || getComputedStyle(el).display === 'inline') continue
        const { top, height, width } = el.getBoundingClientRect()
        if (!width || !height || !(off(top) || off(height))) continue
        const inner = [...el.children].some((c) => off(c.getBoundingClientRect().height))
        if (!inner) found.add(`${el.tagName} "${(el.textContent ?? '').slice(0, 30)}" at ${top}, ${height} high`)
      }
    }
    return [...found].slice(0, 12)
  })

/** How much longer and wider the page is than its window. Anything but zero is a scrollbar beside the editor. */
const excess = (page: Page) =>
  page.evaluate(() => {
    const { scrollHeight, scrollWidth } = document.scrollingElement!
    return [scrollWidth - innerWidth, scrollHeight - innerHeight]
  })

/** Everything with a value on the page that a screen reader cannot read out, or that lies beyond its own ends. */
const unreadable = (page: Page) =>
  page.evaluate(() => {
    const numbers = document.querySelectorAll('[role=spinbutton], [role=slider], [role=separator], [role=progressbar]')
    return [...numbers].flatMap((el) => {
      const read = (what: string) => {
        const text = el.getAttribute(`aria-value${what}`)
        return text === null ? null : Number(text || Number.NaN)
      }
      const [min, now, max] = [read('min'), read('now'), read('max')]
      const strange = [min, now, max].some((v) => v !== null && !Number.isFinite(v))
      const beyond = now !== null && ((min !== null && now < min) || (max !== null && now > max))
      return strange || beyond ? [`${el.getAttribute('aria-label')}: ${min} to ${max}, at ${now}`] : []
    })
  })

/** Unfolds every section of both panels. */
async function openAll(page: Page) {
  for (const panel of ['Subject', 'Studio']) {
    const more = page.getByRole('complementary', { name: panel }).getByRole('button', { name: 'More', exact: true })
    while (await more.count()) await more.first().click()
  }
}

test('the panels sit on whole pixels, open and closed', async ({ page }) => {
  await lightweight(page)
  // Sections open without a movement to wait for.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openEditor(page)

  for (const size of [{ width: 1440, height: 900 }, { width: 1180, height: 760 }, { width: 1024, height: 640 }]) {
    await page.setViewportSize(size)
    await expect.poll(() => fractions(page), { message: `closed at ${size.width}` }).toEqual([])
    expect(await excess(page), `beside the page at ${size.width}`).toEqual([0, 0])
  }

  await openAll(page)
  await expect.poll(() => fractions(page), { message: 'open' }).toEqual([])
  expect(await excess(page), 'beside the open panels').toEqual([0, 0])

  for (const name of ['Templates', 'Connect AI', 'Export']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.getByRole('dialog', { name })).toBeVisible()
    expect(await excess(page), `behind ${name}`).toEqual([0, 0])
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name })).toBeHidden()
  }
})

test('the way out of the export dialog is in sight in every window, and the choices scroll above it', async ({ page }) => {
  await lightweight(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openEditor(page)
  const dialog = page.getByRole('dialog', { name: 'Export' })
  // The second one is a window of 1280 by 800 at a zoom of 200 %.
  for (const size of [{ width: 1280, height: 720 }, { width: 640, height: 400 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size)
    await page.keyboard.press('e')
    const out = dialog.getByRole('button', { name: 'Export image' })
    await expect(out, `at ${size.width}`).toBeFocused()
    await expect(out, `at ${size.width}`).toBeInViewport({ ratio: 1 })

    const last = dialog.getByRole('switch', { name: 'Transparent background' })
    await last.focus()
    await expect(last, `at ${size.width}`).toBeInViewport({ ratio: 1 })
    const [above, below] = [await last.boundingBox(), await out.boundingBox()]
    expect(above!.y + above!.height, `at ${size.width}`).toBeLessThanOrEqual(below!.y)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }
})

test('every number of the editor can be read out, and lies between its ends', async ({ page }) => {
  await lightweight(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openEditor(page)
  const subject = page.getByRole('complementary', { name: 'Subject' })
  const studio = page.getByRole('complementary', { name: 'Studio' })
  const check = async (where: string) => {
    await openAll(page)
    expect(await unreadable(page), where).toEqual([])
  }
  await check('a phone')

  for (const [group, kinds] of Object.entries({
    'Blur type': ['Radial', 'Motion', 'Tilt', 'Lens'],
    'Focus on': ['Point', 'Manual', 'Auto'],
    Backdrop: ['Moving', 'Image', 'None', 'Colour', 'Gradient'],
    Shape: ['Radial', 'Conic', 'Mesh'],
  })) {
    for (const kind of kinds) {
      const choice = studio.getByRole('radiogroup', { name: group }).getByRole('radio', { name: new RegExp(`^${kind}`) })
      await choice.click()
      await check(`${group}: ${kind}`)
    }
  }
  for (const off of ['Focus', 'Key light', 'Shadow']) await studio.getByRole('switch', { name: off, exact: true }).click()
  await check('without focus, light and shadow')

  for (const layer of ['Text', 'Glass']) {
    await subject.getByRole('button', { name: 'Add layer' }).click()
    await page.getByRole('menuitem', { name: layer }).click()
    await check(`a layer: ${layer}`)
  }
  await page.getByRole('radio', { name: 'Video', exact: true }).click()
  await page.getByRole('button', { name: 'Animate' }).click()
  await page.getByRole('menuitem', { name: 'Camera' }).click()
  await page.getByRole('menuitem', { name: 'Orbit' }).click()
  await check('a film')
})
