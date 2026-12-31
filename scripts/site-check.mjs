#!/usr/bin/env node
// Walks through the website as visitors do and stops at what has once been broken: words that come back over the
// editor, links to another scene than the one on show, buttons under something invisible, a header that starts too
// early, an end that cannot be seen whole, files that are missing, pages that scroll sideways. It also tries what the
// page asks people to try: a screenshot dropped, pasted and chosen, marks, the corner, the large pictures. And it sees
// that nothing is loaded before it is needed, and that a thumb on a slider still scrolls.
//
//   node scripts/site-check.mjs                                 builds the site and checks that
//   node scripts/site-check.mjs --url http://127.0.0.1:4173     checks one that is being served
//   node scripts/site-check.mjs corner links                    only the checks with these words in their names
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { inflateRawSync } from 'node:zlib'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

const root = resolve(import.meta.dirname, '..')
const studio = join(root, 'apps/studio')
const { values, positionals } = parseArgs({ allowPositionals: true, options: { url: { type: 'string' } } })

const WINDOWS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844, touch: true },
]
const WIDTHS = [320, 360, 390, 768, 844, 1024, 1280, 1440, 1920, 2560]

/** Windows whose layouts differ in what lies on what. */
const LAYOUTS = [...[1024, 1280, 1440, 1920].map((width) => ({ width, height: Math.round(width / 1.6) })), WINDOWS[1], { width: 844, height: 340, touch: true }]
const LOOKS = [[390, 664], [768, 1024], [844, 340], [1280, 720]].map(([width, height]) => ({ width, height, touch: width < 1000 }))
const ENDS = [[1440, 900], [1280, 640], [1024, 768], [1920, 1080], [2560, 1440]].map(([width, height]) => ({ width, height }))

const ROOMS = [[1440, 900], [1440, 790], [1280, 720], [1920, 1080], [1366, 650]].map(([width, height]) => ({ width, height }))
const PHONES = [[390, 664], [390, 844]].map(([width, height]) => ({ width, height, touch: true }))
const TABLET = { width: 768, height: 1024, touch: true }
/** Upright and so narrow for their height that an editor as high as the window leaves the words no room. */
const TALL = [[600, 960], [800, 1280], [1080, 1920]].map(([width, height]) => ({ width, height }))
const LOW = [[720, 450], [844, 390], [1280, 700], [1536, 790]].map(([width, height]) => ({ width, height }))
/** Pages that somebody has enlarged to two, three and four times their size. */
const ENLARGED = [[720, 450], [427, 341], [360, 225], [320, 256]].map(([width, height]) => ({ width, height }))

/** Everything of the opening catches up with the scroll within this time, on a slow machine too. */
const SETTLE = 1500

/** Opens a page in a window. What else there is in `view` goes to the browser, for example `javaScriptEnabled`. */
async function open(browser, { width, height, touch = false, ...more }, path = '', before = () => {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, ...more })
  const page = await context.newPage()
  page.setDefaultTimeout(60_000)
  await page.addInitScript(before)
  const wrong = []
  page.on('pageerror', (e) => wrong.push(e.message))
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && wrong.push(m.text()))
  page.on('response', (r) => r.status() >= 400 && wrong.push(`${r.status()} ${new URL(r.url()).pathname}`))
  await page.goto(`${url}${path}`, { waitUntil: 'load' })
  await page.waitForTimeout(2 * SETTLE)
  return { page, wrong, close: () => context.close() }
}

/** Scrolls to a share of the opening, and a few pixels on. */
async function go(page, share, pixels = 0) {
  await page.evaluate(
    ([share, pixels]) => {
      const take = document.querySelector('#take')
      scrollTo({ top: share * (take.offsetHeight - innerHeight) + pixels, behavior: 'instant' })
    },
    [share, pixels],
  )
  await page.waitForTimeout(SETTLE)
}

/** Scrolls to a part of the page, and waits until the browser has caught up. */
async function show(page, selector, block = 'center') {
  await page.locator(selector).first().evaluate((el, block) => el.scrollIntoView({ block, behavior: 'instant' }), block)
  await page.waitForTimeout(SETTLE)
}

const seen = (page, selector) => page.evaluate((s) => Number(getComputedStyle(document.querySelector(s)).opacity), selector)

async function playhead(page, seconds) {
  await page.evaluate((seconds) => {
    const input = document.querySelector('.playhead')
    input.value = String((Number(input.max) * seconds) / 7)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, seconds)
  await page.waitForTimeout(SETTLE)
}

/** A screenshot in one colour, of a phone unless it says otherwise. */
const screenshot = (page, colour = '#c02040', [width, height] = [590, 1278]) =>
  page.evaluate(
    ([colour, width, height]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const c = canvas.getContext('2d')
      c.fillStyle = colour
      c.fillRect(0, 0, width, height)
      return canvas.toDataURL('image/png').split(',')[1]
    },
    [colour, width, height],
  )

/** A colour that is nowhere in the opening, and how much of a picture on the page has it. */
const MAGENTA = '#d020d0'
const magentaIn = (page, source) =>
  page.evaluate(async (source) => {
    const image = source.startsWith('data:') ? Object.assign(new Image(), { src: source }) : document.querySelector(source)
    await image.decode?.()
    const [w, h] = [400, 400]
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')
    c.drawImage(image, 0, 0, w, h)
    const { data } = c.getImageData(0, 0, w, h)
    let count = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] < 90 && data[i + 2] > 150) count++
    return count / (w * h)
  }, source)

/** Chooses a file with something that asks for one. */
async function choose(page, selector, base64) {
  const chooser = page.waitForEvent('filechooser')
  await page.locator(selector).click()
  await (await chooser).setFiles({ name: 'mine.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') })
}

/** Lets go of a file over the page, or pastes it. */
const hand = (page, how, data, over = 'body') =>
  page.evaluate(
    ([how, data, over]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const files = new DataTransfer()
      files.items.add(new File([bytes], 'mine.png', { type: 'image/png' }))
      const more = { bubbles: true, cancelable: true }
      const target = document.querySelector(over)
      if (how === 'paste') return void target.dispatchEvent(new ClipboardEvent('paste', { ...more, clipboardData: files }))
      for (const type of how) target.dispatchEvent(new DragEvent(type, { ...more, dataTransfer: files }))
    },
    [how, data, over],
  )
/** The visitor's own picture is what hangs beside the photograph. */
const isWorn = (page) => page.waitForFunction(() => document.querySelector('.print-flat img').src.startsWith('blob:'))

const projectIn = (address) => JSON.parse(inflateRawSync(Buffer.from(address.split('#project=')[1], 'base64url')))

/** What the link opens, after a hand has reached for it. */
async function projectOf(link) {
  await link.focus()
  const page = link.page()
  const el = await link.elementHandle()
  await page.waitForFunction((a) => a.href.includes('#project='), el)
  const href = await link.evaluate((a) => a.href)
  return { address: href.split('#')[0], project: projectIn(href) }
}

/** Waits until a door opens what it should. A file is stored for the studio first, and packing takes a moment too. */
async function opens(page, selector, right, what) {
  for (let n = 0; n < 60; n++) {
    const { project } = await projectOf(page.locator(selector))
    if (right(project)) return project
    await page.waitForTimeout(250)
  }
  assert.fail(`${selector} does not open ${what}`)
}
/** With its size, or the studio could not cut it. */
const hasOwn = ({ assets: [asset] }) => asset.name === 'mine.png' && asset.width > 0 && asset.height > 0
/** The first picture of the page and not the film that begins with it, whose name would be the one of everything they make. */
const isPicture = ({ assets: [{ src }], name = 'Untitled', shots: [{ set, tracks = {} }] }) =>
  name === (src ? 'Untitled' : 'mine') && set.id === 'studio' && !Object.keys(tracks).length
const hasSample = ({ assets: [asset] }) => asset.src === 'samples/spending-letter.webp'

/** The picture that a door leaves for the studio to show while it loads. */
async function leaves(page, selector) {
  await page.evaluate(() => addEventListener('click', (e) => e.preventDefault(), { once: true }))
  await page.locator(selector).click()
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('packshot-arriving')) ?? '')
}

/** Moves a finger over something, as a browser on a phone sees it. */
async function swipe(page, selector, dx, dy) {
  const { x, y, width, height } = await page.locator(selector).boundingBox()
  const client = await page.context().newCDPSession(page)
  const point = (k) => [{ x: x + width / 2 + dx * k, y: y + height / 2 + dy * k }]
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) })
  for (let k = 0.1; k <= 1; k += 0.1) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(k) })
    await page.waitForTimeout(16)
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(SETTLE)
}

const checks = {
  async 'the playhead does not bring the first words back'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await go(page, 1)
    for (const seconds of [3, 2, 1, 0]) {
      await playhead(page, seconds)
      assert.equal(await seen(page, '.on-paper'), 0, `the headline is over the editor at ${seconds} s`)
      assert.equal(await seen(page, '.room-words'), 0, `the words of the studio are over the editor at ${seconds} s`)
    }
    for (const back of [100, 200, 300, 400]) {
      await go(page, 1, -back)
      assert.equal(await seen(page, '.on-paper'), 0, `the headline is there ${back} px further up`)
    }
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the chosen paper stays and goes into the links'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    const before = await page.locator('.words [data-scene]').first().getAttribute('href')
    await go(page, 0.53)
    await page.locator('.rolls input').nth(2).evaluate((input) => input.click())
    await page.waitForTimeout(2 * SETTLE)
    const after = await page.locator('.words [data-scene]').first().getAttribute('href')
    assert.notEqual(after, before, 'the link still opens the first paper')
    await go(page, 1)
    const editor = await page.locator('.editor').evaluate((img) => img.currentSrc)
    const paper = await page.locator('.rolls input').nth(2).inputValue()
    assert.match(editor, new RegExp(`-${paper}\\.webp$`), 'the editor shows another paper')
    assert.match(await leaves(page, '.studio-link'), /^data:/, 'the studio opens on a black stage')
    await show(page, '.end')
    await page.waitForFunction((paper) => document.body.dataset.end === paper, paper)
    const last = await page.locator('.end .plate img').evaluate((img) => img.currentSrc)
    assert.ok(last.includes(`-${paper}-`), `the page ends on ${last}`)
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'a screenshot goes on the phone in the first picture, and through every door'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    const said = await page.locator('.scene-picture small').innerText()
    await choose(page, '.try', await screenshot(page, MAGENTA))
    await page.locator('.stage > .own-screen').waitFor()
    assert.equal(await page.evaluate(() => scrollY), 0, 'the page has gone somewhere else')
    assert.match(await page.locator('.scene-picture small').innerText(), /^Scroll/)
    await opens(page, '.scene-picture .button', hasOwn, 'their app')
    assert.ok((await magentaIn(page, await leaves(page, '.scene-picture .button'))) > 0.03, 'the studio opens without their app')
    for (const share of [0.03, 0.2, 0.53]) {
      await go(page, share)
      assert.ok((await magentaIn(page, '.film')) > 0.0005, `their app is not on the phone at ${share} of the opening`)
    }
    await opens(page, '.bar .button', (project) => hasOwn(project) && isPicture(project), 'the opening')
    await go(page, 1)
    assert.ok((await magentaIn(page, '.film')) > 0.0001, 'the editor shows another app')
    await opens(page, '.studio-link', (project) => hasOwn(project) && 'camera.zoom' in project.shots[0].tracks, 'their film')
    await show(page, '.print-view')
    await opens(page, '.bar .button', (project) => hasOwn(project) && project.name === 'mine', 'the photograph')
    await show(page, '.end .button')
    await page.locator('.end .plate .own-screen').waitFor()
    await opens(page, '.end .button', hasOwn, 'their app')
    // And away again.
    await go(page, 0)
    await page.getByRole('button', { name: 'Remove it' }).click()
    await page.locator('.stage > .own-screen').waitFor({ state: 'detached' })
    assert.equal(await page.locator('.scene-picture small').innerText(), said)
    assert.equal(await page.evaluate(() => document.activeElement.className), 'try', 'the focus is lost')
    for (const selector of ['.scene-picture .button', '.studio-link', '.end .button']) {
      await opens(page, selector, hasSample, 'the scene as it was')
    }
    // What packs a project is shared with the editor, whose page is as high as the window.
    assert.ok(await page.evaluate(() => document.body.offsetHeight > 5 * innerHeight), 'the styles of the editor have come along')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'a wide screenshot goes on the laptop, and the page goes there'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await choose(page, '.try', await screenshot(page, MAGENTA, [1440, 900]))
    await isWorn(page)
    await page.waitForFunction(() => {
      const { top, bottom } = document.querySelector('.print-view').getBoundingClientRect()
      return top > 0 && bottom < innerHeight
    })
    assert.match(await page.locator('.drop-note').innerText(), /wide.*laptop/)
    const onLaptop = (project) => hasOwn(project) && project.shots[0].devices[0].model.startsWith('macbook')
    await opens(page, '.bar .button', onLaptop, 'the laptop')
    await go(page, 0)
    assert.equal(await page.locator('.stage > .own-screen').count(), 0)
    assert.match(await page.locator('.scene-picture small').innerText(), /on a laptop/)
    await opens(page, '.scene-picture .button', onLaptop, 'the laptop')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the first screen has one button for the studio'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    const small = page.locator('.bar .button')
    assert.ok(!(await small.isVisible()), 'the header has another')
    await go(page, 0.12)
    assert.ok(await small.isVisible(), 'the header has none further down')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'every picture is there'(browser, view) {
    for (const path of ['', 'templates/']) {
      const { page, wrong, close } = await open(browser, view, path)
      const height = await page.evaluate(() => document.documentElement.scrollHeight)
      for (let y = 0; y < height; y += view.height) {
        await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y)
        await page.waitForTimeout(250)
      }
      assert.deepEqual(wrong, [], `on /${path}`)
      await close()
    }
  },

  async 'nothing is loaded before it is near, and nothing jumps'(browser, view) {
    const watchShifts = () => {
      window.shifts = []
      new PerformanceObserver((list) => {
        for (const { value, hadRecentInput, sources } of list.getEntries())
          if (!hadRecentInput) window.shifts.push([value, sources[0]?.node?.className ?? ''])
      }).observe({ type: 'layout-shift', buffered: true })
    }
    const { page, close } = await open(browser, view, '', watchShifts)
    const early = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map(({ name }) => new URL(name).pathname)
        .filter((path) => /\/(templates|samples|textures|site\/(ask|devices|editor|end|formats|print|wall))\//.test(path)),
    )
    assert.deepEqual(early, [])
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    for (let y = 0; y < height; y += view.height / 2) {
      await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y)
      await page.waitForTimeout(150)
    }
    assert.deepEqual(await page.evaluate(() => window.shifts), [])
    await close()
  },

  async 'the corner of the picture can be pulled'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '.formats-room')
    await page.locator('.formats.is-live').waitFor()
    const corner = page.locator('.formats-corner')
    const says = () => corner.getAttribute('aria-valuetext')
    const before = await says()
    await show(page, '.formats-corner')
    const { x, y, width, height } = await corner.boundingBox()
    await page.mouse.move(x + width / 2, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x - width, y - height * 2, { steps: 5 })
    await page.mouse.up()
    await page.waitForTimeout(SETTLE)
    assert.notEqual(await says(), before, 'the picture has kept its shape')
    await corner.press('Home')
    await page.waitForTimeout(SETTLE)
    const first = await says()
    await corner.press('End')
    await page.waitForTimeout(SETTLE)
    assert.notEqual(await says(), first, 'the keyboard does not change the shape')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'a picture on the wall opens large, and closes again'(browser, view) {
    for (const path of ['', 'templates/']) {
      const { page, wrong, close } = await open(browser, view, path)
      await show(page, '.piece')
      const id = await page.locator('.piece').first().getAttribute('data-id')
      await page.locator('.piece').first().click()
      await page.locator('.look[open]').waitFor()
      assert.equal(new URL(page.url()).hash, `#${id}`)
      const link = await page.locator('.look .button').getAttribute('href')
      assert.ok(link.endsWith(`editor/#open=${id}`), `the large view of ${id} opens ${link}`)
      await page.waitForTimeout(SETTLE)
      await page.keyboard.press('Escape')
      await page.locator('.look[open]').waitFor({ state: 'detached' })
      assert.equal(new URL(page.url()).hash, '')
      assert.equal(await page.evaluate(() => document.activeElement.dataset.id), id, 'the focus is lost')
      assert.deepEqual(wrong, [])
      await close()
    }
  },

  async 'the last words on the wall are as wide as the picture above them'(browser, view) {
    const { page, close } = await open(browser, view)
    for (const width of view.touch ? [360, 390, 430] : [768, 1024, 1100, 1440, 2560]) {
      await page.setViewportSize({ width, height: view.height })
      await page.waitForTimeout(400)
      const [letters, words, above] = await page.evaluate(() => {
        const all = document.querySelector('.all')
        const { left, right, top } = all.getBoundingClientRect()
        const { fontWeight, fontSize, fontFamily, letterSpacing } = getComputedStyle(all)
        const c = document.createElement('canvas').getContext('2d')
        Object.assign(c, { font: `${fontWeight} ${fontSize} ${fontFamily}`, letterSpacing })
        const { actualBoundingBoxLeft, actualBoundingBoxRight } = c.measureText(all.textContent)
        const pictures = [...document.querySelectorAll('.piece')].map((el) => el.getBoundingClientRect())
        const over = pictures.filter((r) => r.bottom < top + 1 && r.left < right && r.right > left)
        const lowest = over.reduce((a, b) => (b.bottom > a.bottom ? b : a))
        return [actualBoundingBoxLeft + actualBoundingBoxRight, right - left, lowest.width]
      })
      assert.ok(Math.abs(letters - words) < words * 0.01, `${letters} px of letters in ${words} px at ${width}`)
      assert.ok(width < 1100 || Math.abs(words - above) < 1, `${words} px of words under ${above} px at ${width}`)
    }
    await close()
  },

  async 'the templates take the screenshot along'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '#print')
    await hand(page, 'paste', await screenshot(page))
    await isWorn(page)
    await page.waitForFunction(() => sessionStorage.getItem('packshot-own'))
    await page.goto(`${url}templates/`, { waitUntil: 'load' })
    await page.waitForTimeout(SETTLE)
    const { project } = await projectOf(page.locator('.bar .button'))
    assert.equal(project.name, 'mine')
    assert.equal(project.assets[0].name, 'mine.png')
    const phone = page.locator('.piece[data-kind="phone"]').first()
    await phone.click()
    const own = page.getByRole('link', { name: 'Open with your screenshot' })
    await own.waitFor()
    assert.ok((await projectOf(own)).project.assets.some(({ name }) => name === 'mine.png'))
    const plain = await page.getByRole('link', { name: 'Open it as it is' }).getAttribute('href')
    assert.ok(plain.endsWith(`#open=${await phone.getAttribute('data-id')}`), `without it the template is ${plain}`)
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'a device on the sheet takes the screenshot along'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '#print')
    await hand(page, 'paste', await screenshot(page))
    await isWorn(page)
    await show(page, '.sheet')
    // One it fits, and one that is much wider, where a phone's screenshot gets a margin.
    for (const model of ['iphone-17', 'macbook-air-13']) {
      await page.locator(`.names a[href="#device-${model}"]`).click()
      const project = await opens(page, '.caption .button', hasOwn, `the screenshot on ${model}`)
      const [{ id, model: made, screen }] = project.shots[0].devices
      assert.equal(made, model, `${id} is another device`)
      assert.equal(screen.assetId, project.assets[0].id, 'the device does not wear the screenshot')
      assert.equal(project.assets.length, 1, 'the sample comes along')
    }
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'a device is still chosen after a visit to another page'(browser, view) {
    // A finger that is only emulated is gone as soon as the page is left. The page would be laid out for a mouse then, and
    // the browser would keep another place.
    const { page, wrong, close } = await open(browser, { ...view, touch: false })
    await show(page, '.sheet')
    await page.locator('.names a[href="#device-macbook-pro-14"]').click()
    await page.waitForTimeout(SETTLE)
    const place = () => page.evaluate(() => [scrollY, document.querySelector('.sheet').scrollLeft].map(Math.round))
    const before = await place()
    await page.goto(`${url}templates/`)
    // Once everything is there the browser goes back to the place once more, and by then the script has been at work.
    await page.route(/\.webp/, (route) => setTimeout(() => route.continue().catch(() => {}), 300))
    await page.goBack({ waitUntil: 'load' })
    await page.locator('.caption', { hasText: 'MacBook Pro 14' }).waitFor()
    await page.waitForTimeout(SETTLE)
    assert.deepEqual(await place(), before, 'the page or the sheet is somewhere else')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the sample never shows between two screenshots'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    // Before there is a camera, their screenshot lies on a picture that hangs there. The one with a laptop takes a moment.
    await page.route(/\/site\/print\/(phone|laptop)-\d/, () => {})
    await page.route(/\/site\/print\/laptop-(wide|tall)/, (route) => setTimeout(() => route.continue(), 600))
    await hand(page, 'paste', await screenshot(page))
    await isWorn(page)
    await show(page, '.print-view')
    await page.evaluate(() => {
      window.bare = 0
      const look = () => {
        const seen = { visibilityProperty: true, opacityProperty: true }
        if (![...document.querySelectorAll('.print-view canvas')].some((c) => c.checkVisibility(seen))) window.bare++
        requestAnimationFrame(look)
      }
      look()
    })
    await hand(page, 'paste', await screenshot(page, MAGENTA, [1440, 900]))
    await page.locator('.print-live.is-wide').waitFor()
    await page.waitForTimeout(SETTLE)
    assert.equal(await page.evaluate(() => window.bare), 0, 'frames without a screenshot of theirs')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the last words are whole after a jump away from them'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
    await page.waitForTimeout(SETTLE)
    await show(page, '#print', 'start')
    assert.equal(await page.locator('.end .words').evaluate((el) => el.style.getPropertyValue('--behind')), '')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'what did not arrive comes once the line is back'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    const files = '**/assets/*.js'
    await page.route(files, (route) => route.abort())
    for (const part of ['.move-marks', '.devices']) await show(page, part)
    assert.equal(await page.locator('.devices.is-live, .move-tools label').count(), 0, 'nothing was lost')
    await page.unroute(files)
    await page.locator('.devices.is-live').waitFor()
    await show(page, '.move-marks')
    await page.locator('.move-tools label').waitFor()
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'where nothing moves the editor has its playhead and its time'(browser, view) {
    for (const [reducedMotion, count] of [['reduce', 1], ['no-preference', 0]]) {
      const { page, wrong, close } = await open(browser, { ...view, reducedMotion })
      const ends = await page.locator('.at-end').evaluateAll((all) => all.filter((el) => el.checkVisibility()).map((el) => el.textContent))
      assert.deepEqual(ends, Array(count).fill('7.00'), `with motion: ${reducedMotion}`)
      assert.deepEqual(wrong, [])
      await close()
    }
  },

  async 'the conversation says how to begin, and its door shows what is behind it'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '.connect')
    assert.match(await page.locator('.connect').innerText(), /Connect AI|mcp/)
    await page.evaluate(() => addEventListener('click', (e) => e.preventDefault()))
    await page.locator('.connect a[href*="editor/"]').click()
    const picture = await page.evaluate(() => JSON.parse(sessionStorage.getItem('packshot-arriving')))
    assert.ok((await page.request.get(picture)).ok(), `the studio would show ${picture}`)
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'every name brings its device into the window, and the link takes it to the studio'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '.sheet')
    await page.locator('.devices.is-live').waitFor()
    const names = page.locator('.names a')
    const [sheet, caption] = ['.sheet', '.caption'].map((s) => page.locator(s))
    const strays = await page.evaluate(() => {
      const [day, bar] = ['.day', '.bar'].map((s) => document.querySelector(s).getBoundingClientRect())
      const spots = [...document.querySelectorAll('.names a')].map(({ hash }) => document.querySelector(hash))
      const outside = spots.filter((spot) => {
        const { left, top, right, bottom, width } = spot.firstElementChild.getBoundingClientRect()
        return left < day.left || right > day.right || top < day.top - 10 || bottom > day.bottom + 10 || width < bar.height / 2
      })
      return outside.map(({ id }) => id)
    })
    assert.deepEqual(strays, [], 'the frames are not on the sheet')
    /** Whether all of the frame round what was chosen is in the window. */
    const inWindow = () =>
      page.waitForFunction(() => {
        const { left, top, right, bottom } = document.querySelector('.is-chosen > a').getBoundingClientRect()
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
      })
    for (const n of [0, 14, (await names.count()) - 1]) {
      const name = names.nth(n)
      await name.click()
      await inWindow()
      assert.equal(await caption.locator('b').innerText(), await name.innerText())
      const { project } = await projectOf(caption.locator('a'))
      const { model } = project.shots[0].devices[0]
      assert.equal(`#device-${model}`, await name.getAttribute('href'), 'the studio opens with another device')
    }
    const last = names.last()
    await last.scrollIntoViewIfNeeded()
    await last.click()
    await caption.waitFor({ state: 'detached' })
    // With the keyboard: on to what can be done with it, and back to its name.
    await last.press('Enter')
    await caption.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.parentElement.className), 'caption')
    await page.keyboard.press('Escape')
    await caption.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement.textContent), await last.innerText(), 'the focus is lost')
    await last.press('Home')
    await page.waitForFunction(() => document.querySelector('.sheet').scrollLeft < 10)
    // The picture itself: pulled with the mouse, or with a finger that does not hold the page up.
    await show(page, '.sheet')
    if (view.touch) {
      const from = await page.evaluate(() => scrollY)
      await swipe(page, '.sheet', 0, -120)
      assert.ok((await page.evaluate(() => scrollY)) > from + 40, 'a finger on the sheet does not scroll the page')
      assert.ok((await sheet.evaluate((el) => el.scrollLeft)) < 10, 'the sheet has moved with the page')
      await swipe(page, '.sheet', -160, 0)
    } else {
      const { x, y, width, height } = await sheet.boundingBox()
      await page.mouse.move(x + width * 0.9, y + height * 0.2)
      await page.mouse.down()
      await page.mouse.move(x + width * 0.4, y + height * 0.2, { steps: 5 })
      await page.mouse.up()
      assert.equal(await caption.count(), 0, 'a pull has also clicked')
    }
    await page.waitForFunction(() => document.querySelector('.sheet').scrollLeft > 100)
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'a screenshot can be dropped and pasted anywhere'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    const data = await screenshot(page)
    await hand(page, ['dragenter', 'dragover'], data)
    await page.locator('[data-drop]').waitFor({ state: 'attached' })
    assert.ok(await page.locator('.drop-note').isVisible(), 'nothing says where the file goes')
    await hand(page, ['drop'], data)
    await isWorn(page)
    await page.locator('.stage > .own-screen').waitFor()
    assert.equal(await page.evaluate(() => scrollY), 0, 'the page has gone somewhere else')
    await show(page, '#ask-title')
    await hand(page, ['dragenter', 'dragover', 'drop'], await screenshot(page, '#2040c0'))
    await page.waitForFunction(() => {
      const { top, bottom } = document.querySelector('.print-view').getBoundingClientRect()
      return top < innerHeight / 2 && bottom > innerHeight / 2
    })
    await page.locator('[data-drop]').waitFor({ state: 'detached' })
    const before = await page.locator('.print-flat img').getAttribute('src')
    await show(page, '#ask-title')
    await hand(page, 'paste', await screenshot(page, '#208040'))
    await page.waitForFunction((before) => document.querySelector('.print-flat img').src !== before, before)
    assert.equal(new URL(page.url()).pathname, new URL(url).pathname, 'the browser has opened the file')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the newest screenshot stays, and a removed one stays away'(browser, view) {
    // The first file takes long to read, and every file takes a while to be stored.
    const { page, wrong, close } = await open(browser, view, '', () => {
      const { decode } = HTMLImageElement.prototype
      const { put } = Cache.prototype
      const after = (ms, what) => new Promise((resolve) => setTimeout(resolve, ms)).then(what)
      let read = 0
      HTMLImageElement.prototype.decode = function () {
        return after(this.src.startsWith('blob:') && !read++ ? 1500 : 0, () => decode.call(this))
      }
      Cache.prototype.put = function (...file) {
        return after(500, () => put.apply(this, file))
      }
    })
    await hand(page, ['drop'], await screenshot(page, '#2040c0', [600, 1300]))
    await hand(page, ['drop'], await screenshot(page))
    await isWorn(page)
    await page.waitForTimeout(2 * SETTLE)
    assert.equal(await page.evaluate(() => document.querySelector('.print-flat img').naturalWidth), 590, 'the older one has won')
    // Taken away while it may still be on its way into the store.
    await hand(page, ['drop'], await screenshot(page, '#208040'))
    await page.locator('.scene-picture small button').evaluate((button) => button.click())
    await page.waitForTimeout(SETTLE)
    await page.reload()
    await page.waitForTimeout(2 * SETTLE)
    assert.equal(await page.locator('.stage > .own-screen').count(), 0, 'it has come back')
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the film shows their app without its 3D layer too'(browser, view) {
    const { page, wrong, close } = await open(browser, view, '', () => {
      const get = HTMLCanvasElement.prototype.getContext
      window.layers = new Set()
      HTMLCanvasElement.prototype.getContext = function (kind, ...more) {
        const context = get.call(this, kind, ...more)
        if (context && kind === 'webgl2') window.layers.add(context)
        return context
      }
    })
    await hand(page, ['drop'], await screenshot(page))
    const app = page.locator('.stage > .own-screen')
    await app.waitFor()
    await go(page, 0.24)
    assert.ok(!(await app.isVisible()), 'it lies on the film although the film has it')
    // Browsers take it away when the graphics card is wanted elsewhere.
    await page.evaluate(() => layers.forEach((context) => context.getExtension('WEBGL_lose_context').loseContext()))
    await app.waitFor({ timeout: 5000 })
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'asking for the full render is answered at once'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '.print-view')
    const [ask, stop] = ['Render it in full', 'Stop'].map((name) => page.locator('.print-state').getByRole('button', { name }))
    // Straight away, before the camera can be ready.
    await ask.click()
    await stop.waitFor({ timeout: 2000 })
    assert.notEqual(await page.locator('.print-status').innerText(), '')
    await stop.click()
    await ask.waitFor()
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'a rendered picture can be taken along until something changes'(browser, view) {
    // The engine takes a minute where there is no graphics card. What comes after it is what is to be seen here.
    const { page, wrong, close } = await open(browser, { ...view, width: 390 })
    const engine = `export class Darkroom { develop = ({ width, height }) => createImageBitmap(new ImageData(width, height)) }`
    await page.route('**/darkroom-*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: engine }))
    await show(page, '.print-view')
    await page.locator('.print-state').getByRole('button', { name: 'Render it in full' }).click()
    const save = page.getByRole('link', { name: 'Save the picture' })
    await save.waitFor({ timeout: 100_000 })
    assert.match(await page.locator('.print-status').innerText(), /^Rendered at \d+ × 1600$/)
    const [file] = await Promise.all([page.waitForEvent('download'), save.click()])
    assert.equal(file.suggestedFilename(), 'packshot.png')
    await page.locator('.print-swatch').nth(2).click()
    await save.waitFor({ state: 'hidden' })
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the phone at the end takes a screenshot into the studio'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '.end .button')
    const phone = page.locator('.end-phone')
    // The words that ask for it.
    await page.locator('.end .own-screen').waitFor()
    assert.equal(await page.locator('.end-own').innerText(), '')
    await choose(page, '.end-phone', await screenshot(page))
    await page.waitForFunction(() => /studio opens/.test(document.querySelector('.end-own').textContent))
    await opens(page, '.end .button', hasOwn, 'their app')
    const { address, project } = await projectOf(page.locator('.end .button'))
    assert.match(address, /editor\/$/)
    assert.ok(isPicture(project), 'the studio opens with a film')
    assert.equal(project.shots[0].devices[0].screen.assetId, project.assets[0].id)
    assert.equal(project.assets[0].name, 'mine.png')
    // Something that is no picture gets an answer, which goes when the next one is good. What was there stays.
    const again = page.waitForEvent('filechooser')
    await phone.click()
    await (await again).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no') })
    await page.waitForFunction(() => /cannot read/.test(document.querySelector('.drop-note').textContent))
    assert.match(await page.locator('.end-own').innerText(), /studio opens/)
    await choose(page, '.end-phone', await screenshot(page, '#2040c0'))
    await page.waitForFunction(() => !document.querySelector('.drop-note').textContent)
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'marks are still there after a visit to the studio'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '.move-marks')
    const marks = page.locator('.move-marks .move-box')
    // They can be drawn as soon as there are buttons.
    await page.locator('.move-tools label').waitFor()
    const before = await marks.count()
    const { x, y, width, height } = await page.locator('.move-marks').boundingBox()
    await page.mouse.move(x + width * 0.62, y + height * 0.62)
    await page.mouse.down()
    await page.mouse.move(x + width * 0.88, y + height * 0.88, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(SETTLE)
    const drawn = await marks.count()
    assert.equal(drawn, before + 1, 'no mark was drawn')
    await page.goto(`${url}templates/`)
    await page.goBack({ waitUntil: 'load' })
    await page.waitForTimeout(2 * SETTLE)
    await show(page, '.move-marks')
    await page.waitForFunction((n) => document.querySelectorAll('.move-marks .move-box').length === n, drawn)
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'a wide screenshot gets a film of its own with the first box'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    await show(page, '.move-marks')
    await page.locator('.move-tools label').waitFor()
    const marks = page.locator('.move-box')
    const sample = await marks.count()
    // A phone does not go on a laptop, and the page says where it went.
    await choose(page, '.move-tools label', await screenshot(page))
    await page.waitForFunction(() => /phone/.test(document.querySelector('.move-tools [role=status]').textContent))
    assert.equal(await marks.count(), sample)
    await choose(page, '.move-tools label', await screenshot(page, MAGENTA, [1440, 900]))
    await page.waitForFunction(() => !document.querySelector('.move-box'))
    assert.match(await page.locator('.move-hint').innerText(), /first box/)
    assert.ok(await page.locator('.move-view video').isVisible(), 'the film has gone before there is another')
    const places = () =>
      page.evaluate(() => ['view', 'plot', 'bench'].map((name) => document.querySelector(`.move-${name}`).getBoundingClientRect().top))
    const before = await places()
    // The photograph further up gets another shape for a laptop. When the browser makes up for that, a fraction is left.
    const stays = async (when) => (await places()).forEach((top, i) => assert.ok(Math.abs(top - before[i]) < 1, `the page moves ${when}`))
    const { x, y, width, height } = await page.locator('.move-marks').boundingBox()
    await page.mouse.move(x + width * 0.1, y + height * 0.2)
    await page.mouse.down()
    await page.mouse.move(x + width * 0.5, y + height * 0.5, { steps: 6 })
    await stays('while a box is drawn')
    await page.mouse.up()
    await stays('when a box has been drawn')
    assert.ok(!(await page.locator('.move-view video').isVisible()), 'it is still the film of the sample')
    const film = (project) => hasOwn(project) && project.shots[0].motion.areas.length === 1 && 'camera.zoom' in project.shots[0].tracks
    await opens(page, '.move-bench a', film, 'their film')
    assert.ok((await magentaIn(page, await leaves(page, '.move-bench a'))) > 0.1, 'the studio opens without their film')
    // A click on the film stops it, and another one goes on.
    const says = () => page.locator('.move-play').innerText()
    const playing = await says()
    await page.locator('.move-view').click()
    assert.notEqual(await says(), playing, 'a click on the film does nothing')
    await page.locator('.print-own button').evaluate((button) => button.click())
    await page.waitForFunction((n) => document.querySelectorAll('.move-box').length === n, sample)
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the picture shows once that it can be pulled, and opens as it is'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    const says = () => page.locator('.formats-corner').getAttribute('aria-valuetext')
    const comes = (name) =>
      page.waitForFunction((name) => document.querySelector('.formats-corner').ariaValueText.startsWith(name), name)
    await show(page, '.formats-room', view.touch ? 'center' : 'end')
    await page.locator('.formats.is-live').waitFor()
    // Not read from the frame, which may be on its way already.
    const first = view.touch ? 'Story' : 'Widescreen'
    await comes('Square')
    await comes('Story')
    await comes(first)
    await page.waitForTimeout(2 * SETTLE)
    assert.ok((await says()).startsWith(first), 'it does so over and over')
    await page.locator('.formats-names').getByRole('button', { name: 'Portrait' }).click()
    await opens(page, '.formats-open', ({ canvas }) => canvas.width === 1440 && canvas.height === 1800, 'the format on show')
    assert.match(await leaves(page, '.formats-open'), /portrait/, 'the studio shows another format first')
    // Not again in this tab.
    await page.reload()
    await page.waitForTimeout(2 * SETTLE)
    await show(page, '.formats-room', view.touch ? 'center' : 'end')
    await page.locator('.formats.is-live').waitFor()
    for (let n = 0; n < 8; n++) {
      assert.ok((await says()).startsWith(first), 'it shows itself again')
      await page.waitForTimeout(300)
    }
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'nothing in the header is cut lengthwise'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    const [from, to] = await page.evaluate(() => {
      const way = document.querySelector('#take').offsetHeight - innerHeight
      return [way * 0.6, way]
    })
    for (let y = from; y <= to; y += 40) {
      await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y)
      await page.waitForTimeout(120)
      const wrong = await page.evaluate(() => {
        const items = [...document.querySelector('.bar').children]
        if (items.some((el) => getComputedStyle(el).mixBlendMode !== 'normal')) return 'blends with what is behind it'
        if (items.at(-1).dataset.on === 'both') return 'has a button in two colours'
        return null
      })
      assert.equal(wrong, null, `${Math.round(y)} px down the header`)
    }
    assert.deepEqual(wrong, [])
    await close()
  },

  async 'the conversation ends on the evening picture'(browser, view) {
    const { page, wrong, close } = await open(browser, view)
    const film = page.locator('.turn.run video')
    await show(page, '.turn.run')
    await show(page, '.turn.run figure')
    const isOver = () => {
      const { ended, classList, currentTime } = document.querySelector('.turn.run video')
      return !classList.contains('on') && (ended || currentTime === 0)
    }
    await page.waitForFunction(isOver)
    await page.locator('.again').click()
    assert.ok(await film.evaluate((el) => el.classList.contains('on')), 'the film does not start again')
    await page.waitForFunction(isOver)
    assert.deepEqual(wrong, [])
    await close()
  },
}

/** A thumb that lands on a slider while the page scrolls must not move it. A tap still does. */
async function thumbScrolls(browser) {
  const { page, wrong, close } = await open(browser, WINDOWS[1])
  const y = () => page.evaluate(() => scrollY)
  const sliders = {
    '.deck .playhead': async () => {
      await go(page, 1)
      await show(page, '.deck .playhead')
    },
    '#print-focus': () => show(page, '#print-focus'),
    '.print-dial': () => show(page, '.print-dial'),
    '.move-playhead': async () => {
      await show(page, '.move-playhead')
      // It runs by itself while the film does.
      await page.locator('.move-bench').getByRole('button', { name: 'Pause' }).click()
    },
  }
  for (const [selector, reach] of Object.entries(sliders)) {
    await reach()
    const el = page.locator(selector)
    const value = () => el.evaluate((el) => el.value ?? el.getAttribute('aria-valuenow'))
    const [before, start] = [await value(), await y()]
    await swipe(page, selector, 0, -160)
    assert.ok(Math.abs((await y()) - start) > 40, `the page does not scroll from ${selector}`)
    assert.equal(await value(), before, `${selector} moves with the page`)
  }
  assert.deepEqual(wrong, [])
  await close()
}

/** What a heading in a Markdown file is called in an address, as GitHub does it. */
const anchors = (markdown) =>
  [...markdown.matchAll(/^#+ (.+)$/gm)].map(([, name]) => name.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-'))

/** Every link leads to something that is there: a page of the site, a template, a project, a file of the repository. */
async function linksLead(browser) {
  const { page: gallery, close: closeGallery } = await open(browser, WINDOWS[0], 'templates/')
  const templates = await gallery.locator('.piece').evaluateAll((all) => all.map((el) => el.dataset.id))
  const { page, close } = await open(browser, WINDOWS[0])
  const linksOf = (page) => page.locator('a[href]').evaluateAll((all) => all.map((a) => a.href))
  const { repository } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const source = repository?.url.replace(/^git\+|\.git$/g, '')
  const dead = []
  for (const href of new Set([...(await linksOf(gallery)), ...(await linksOf(page))])) {
    const [address, hash = ''] = href.split('#')
    if (source && address.startsWith(source)) {
      const file = address.slice(source.length).match(/^\/blob\/main\/(.+)/)?.[1]
      const text = file && (await readFile(join(root, file), 'utf8').catch(() => null))
      if (text === null || (hash && !anchors(text).includes(hash))) dead.push(href)
      continue
    }
    const [what, value] = hash.split('=')
    if (!(await page.request.get(address)).ok()) dead.push(href)
    else if (what === 'open' && !templates.includes(value)) dead.push(href)
    else if (what === 'project') assert.ok(JSON.parse(inflateRawSync(Buffer.from(value, 'base64url'))).shots.length)
  }
  assert.deepEqual(dead, [])
  await close()
  await closeGallery()
}

/** What can be seen of the buttons and links, and what would get a click in the middle of each. */
const covered = (page) =>
  page.evaluate(() => {
    const clear = (el) => {
      for (let at = el; at; at = at.parentElement) if (Number(getComputedStyle(at).opacity) < 0.5) return false
      return getComputedStyle(el).visibility === 'visible'
    }
    // Things in a picture do stand in front of each other. The links on them are there a second time, by name.
    const all = document.querySelectorAll('a[href]:not([aria-hidden]), button, .rolls label, .hands label')
    return [...all].flatMap((el) => {
      // A link that goes over two lines has its middle in neither of them.
      const { left, top, width, height } = el.getClientRects()[0] ?? el.getBoundingClientRect()
      const [x, y] = [left + width / 2, top + height / 2]
      const bar = el.closest('.bar') ? 0 : document.querySelector('.bar').offsetHeight
      if (!width || !height || x < 0 || y < bar || x > innerWidth - 1 || y > innerHeight - 1 || !clear(el)) return []
      const hit = document.elementFromPoint(x, y)
      if (hit && (el.contains(hit) || el.control === hit)) return []
      // On a phone the photograph stays under the header, and what belongs to it passes below.
      if (hit?.closest('.print-view') && !el.closest('.print-view')) return []
      return [`"${el.textContent.trim()}" lies under ${hit?.className || hit?.tagName}`]
    })
  })

/** The middle of a button once it stands still and nothing lies over it. */
const onTop = (selector) => {
  const el = document.querySelector(selector)
  const { left, top, width, height } = el.getBoundingClientRect()
  const place = [left + width / 2, top + height / 2]
  const still = String(place) === el.dataset.place
  el.dataset.place = String(place)
  return still && el.contains(document.elementFromPoint(...place)) && place
}

async function buttonsAnswer(browser, view) {
  const { page, wrong, close } = await open(browser, view)
  for (const share of [0, 0.12, 0.53, 1]) {
    await go(page, share)
    assert.deepEqual(await covered(page), [], `at ${share} of the opening`)
  }
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  const { width } = view
  for (let y = await page.evaluate(() => scrollY + innerHeight); y < height; y += view.height * 0.8) {
    await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y)
    await page.waitForTimeout(300)
    assert.deepEqual(await covered(page), [], `${y} px down in a window of ${width}`)
  }
  assert.deepEqual(wrong, [])
  await close()
  for (const selector of ['.scene-picture .button', '.bar .button', '.end .button']) await opensStudio(browser, view, selector)
}

/** A button looks different under the pointer and different again while it is pressed, on whatever ground it stands. */
async function buttonsMove(browser) {
  const { page, wrong, close } = await open(browser, WINDOWS[0])
  const looks = async (selector, place) => {
    const el = page.locator(selector)
    const colour = () => el.evaluate((el) => getComputedStyle(el).backgroundColor)
    await page.mouse.move(0, WINDOWS[0].height - 1)
    await page.waitForTimeout(400)
    const seen = [await colour()]
    await el.hover()
    await page.waitForTimeout(400)
    seen.push(await colour())
    await page.mouse.down()
    await page.waitForTimeout(400)
    seen.push(await colour())
    // Let go somewhere else, which is no click.
    await page.mouse.move(0, WINDOWS[0].height - 1)
    await page.mouse.up()
    assert.equal(new Set(seen).size, 3, `${selector} ${place} is ${seen.join(', ')}`)
  }
  await looks('.scene-picture .button', 'in the first picture')
  for (const share of [0.12, 0.53, 1]) {
    await go(page, share)
    await looks('.bar .button', `at ${share} of the opening`)
  }
  for (const part of ['.move', '.end']) {
    await show(page, part, 'start')
    await looks('.bar .button', `over ${part}`)
  }
  await looks('.end .button', 'at the end')
  assert.deepEqual(wrong, [])
  await close()
}

/** Whoever skips the opening with the keyboard can still read the header. */
async function skipsBelow(browser, view) {
  for (const path of ['', 'templates/']) {
    const { page, close } = await open(browser, view, path)
    await page.keyboard.press('Tab')
    const [bar, skip] = await page.evaluate(() => [
      document.querySelector('.bar').getBoundingClientRect().bottom,
      document.activeElement.classList.contains('skip') ? document.activeElement.getBoundingClientRect().top : 0,
    ])
    assert.ok(skip >= bar, `on /${path} it begins ${skip} px down and the header ends at ${bar}`)
    await close()
  }
}

/** A picture taken off the wall can be seen whole with everything that belongs to it, and is as wide as a phone. */
async function lookFits(browser, view) {
  const { page, wrong, close } = await open(browser, view, 'templates/#house-of-cards')
  await page.locator('.look[open]').waitFor()
  await page.waitForTimeout(SETTLE)
  const [over, side] = await page.evaluate(() => {
    const look = document.querySelector('.look')
    return [look.scrollHeight - look.clientHeight, look.querySelector('figure').getBoundingClientRect().left]
  })
  assert.equal(over, 0, `the large view scrolls ${over} px`)
  if (view.width < 600) assert.equal(side, 0, `there are ${side} px beside the picture`)
  assert.deepEqual(wrong, [])
  await close()
}

/** On a page of its own, because the walk above has woken the 3D engine. Without a graphics card that takes a minute. */
async function opensStudio(browser, view, selector) {
  const { page, wrong, close } = await open(browser, view)
  if (selector.startsWith('.end')) {
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), selector)
  } else if (selector.startsWith('.bar')) await go(page, 0.12)
  const at = await page.waitForFunction(onTop, selector, { timeout: 20_000 }).catch(() => assert.fail(`${selector} stays covered`))
  const there = page.waitForURL(/\/editor\//, { timeout: 20_000, waitUntil: 'commit' })
  await page.mouse.click(...(await at.jsonValue()))
  await there.catch(() => assert.fail(`${selector} does not open the studio`))
  assert.ok(isPicture(projectIn(page.url())), `${selector} does not open the picture`)
  assert.deepEqual(wrong, [])
  await close()
}

/** The header is measured by an observer. The first scroll may come before it has said anything. */
async function lateHeader(browser) {
  const late = () => {
    const Observer = window.ResizeObserver
    window.ResizeObserver = class extends Observer {
      constructor(tell) {
        super((...args) => setTimeout(() => tell(...args), 2500))
      }
    }
  }
  const { page, wrong, close } = await open(browser, WINDOWS[0], '', late)
  await go(page, 0.53)
  await go(page, 1)
  assert.deepEqual(wrong, [])
  await close()
}

/** Who has arrived at the end sees the headline, the button and the phone at once. */
async function endFits(browser, view) {
  const { page, close } = await open(browser, view)
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await page.waitForTimeout(SETTLE)
  const cut = await page.evaluate(() => {
    const bar = document.querySelector('.bar').offsetHeight
    return ['.end h2', '.end .button', '.foot'].filter((s) => {
      const { top, bottom } = document.querySelector(s).getBoundingClientRect()
      return top < bar || bottom > innerHeight + 1
    })
  })
  assert.deepEqual(cut, [], 'cut off at the end of the page')
  await close()
}

/** Whoever comes to the live photograph, by its address or by key, has all of it in the window. */
async function printLands(browser, view) {
  const { page, close } = await open(browser, view, '#print')
  const place = () =>
    page.evaluate(() => {
      const [photo, print, bar] = ['.print-view', '#print', '.bar'].map((s) => document.querySelector(s).getBoundingClientRect())
      return { top: photo.top - bar.bottom, bottom: innerHeight - print.bottom }
    })
  const fits = ({ top, bottom }) => top >= 0 && bottom >= -1
  assert.ok(fits(await place()), `the address leads to ${JSON.stringify(await place())}`)
  await page.evaluate(() => scrollBy({ top: 300, behavior: 'instant' }))
  await page.locator('.print-own input').focus()
  await page.keyboard.press('Tab')
  await page.waitForTimeout(SETTLE)
  assert.ok(fits(await place()), `a key leads to ${JSON.stringify(await place())}`)
  await close()
}

/** A wide screenshot dropped on the first picture goes on another device, and the page to where that will hang. */
async function wideLands(browser, view) {
  const { page, close } = await open(browser, view)
  await hand(page, ['dragover', 'drop'], await screenshot(page, MAGENTA, [1440, 900]), '#take')
  await page.locator('#print.is-wide').waitFor()
  await page.waitForTimeout(2 * SETTLE)
  const [photo, bar] = await page.evaluate(() =>
    ['.print-view', '.bar'].map((s) => document.querySelector(s).getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })),
  )
  assert.ok(photo.top >= bar.bottom && photo.bottom <= view.height + 1, `the photograph is at ${JSON.stringify(photo)}`)
  await close()
}

/** On a tablet and a tall screen the words about the editor stand beside it, and end where it does. */
async function wordsBeside(browser, view) {
  const { page, close } = await open(browser, view)
  if (view.reducedMotion) await show(page, '.window', 'start')
  else await go(page, 1)
  const { reach, editor, words } = await page.evaluate(() => {
    const [editor, words] = ['.screen', '.tab-words'].map((s) => document.querySelector(s).getBoundingClientRect())
    const lines = [...document.querySelectorAll('.tab-words :is(h2, p)')].filter((el) => el.offsetWidth).map((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().right
    })
    return { reach: Math.max(...lines), editor: editor.toJSON(), words: words.toJSON() }
  })
  assert.ok(reach < editor.left - 8, `the words reach to ${reach}, and the editor begins at ${editor.left}`)
  for (const edge of ['top', 'bottom']) assert.ok(Math.abs(words[edge] - editor[edge]) < 2, `their ${edge} is at ${words[edge]}, not ${editor[edge]}`)
  await close()
}

/** On a phone the photograph is in the window with whatever changes it. */
async function printStays(browser, view) {
  const { page, close } = await open(browser, view, '#print')
  await page.locator('.print-paper').waitFor()
  for (const tool of ['paper', 'lamp', 'focus', 'out']) {
    await page.evaluate((tool) => {
      const { bottom } = document.querySelector(`.print-${tool}`).getBoundingClientRect()
      scrollBy({ top: bottom - innerHeight + 8, behavior: 'instant' })
    }, tool)
    await page.waitForTimeout(200)
    const [photo, bar, it] = await page.evaluate(
      (all) => all.map((s) => document.querySelector(s).getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })),
      ['.print-view', '.bar', `.print-${tool}`],
    )
    assert.ok(photo.top >= bar.bottom - 1, `the photograph goes behind the header when the ${tool} is there`)
    assert.ok(photo.bottom <= it.top + 1, `the photograph covers the ${tool}`)
  }
  await close()
}

/** In a low window the words stand between the screenshot and the photograph. */
async function ownIsFree(browser, view) {
  const { page, close } = await open(browser, view, '#print')
  await page.locator('.print-own label').waitFor()
  const free = await page.evaluate(() => {
    const [button, photo] = ['.print-own label', '.print-view'].map((s) => document.querySelector(s).getBoundingClientRect())
    return photo.left - button.right
  })
  assert.ok(free > 0, `the photograph covers ${-free} px of the button for their own`)
  await close()
}

/** On the way to the editor no words lie on it, and after a turn of the device the film is in its picture again. */
async function turns(browser, view) {
  const { page, wrong, close } = await open(browser, view)
  for (let share = 0.7; share < 0.9; share += 0.02) {
    await go(page, share)
    const over = await page.evaluate(() => {
      const [words, window] = ['.tab-words h2', '.window'].map((s) => document.querySelector(s).getBoundingClientRect())
      return words.right > window.left && words.top < window.bottom
    })
    assert.ok(!over || (await seen(page, '.tab-words')) === 0, `the words lie on the editor at ${share.toFixed(2)}`)
  }
  // The pictures for the other shape come over a line, not from this machine.
  await page.route(/\/site\/(editor|pull)\//, (route) => setTimeout(() => route.continue(), 150))
  await page.setViewportSize({ width: view.height, height: view.width })
  await page.waitForTimeout(2 * SETTLE)
  const [painted, there] = await page.evaluate(() => {
    const film = document.querySelector('.film')
    const { width, height } = film
    const { data } = film.getContext('2d').getImageData(0, 0, width, height)
    /** Whether anything is painted in each of its rows. */
    const rows = Array.from({ length: height }, (_, y) =>
      data.subarray(y * width * 4, (y + 1) * width * 4).some((value, i) => value && i % 4 === 3),
    )
    const [, , , share] = JSON.parse(document.querySelector('#opening').textContent).places.wide.picture
    const high = rows.lastIndexOf(true) + 1 - rows.indexOf(true)
    return [(high * film.clientHeight) / height, share * document.querySelector('.editor').clientHeight]
  })
  assert.ok(Math.abs(painted - there) < 4, `the film is ${painted} px high and its place in the editor ${there}`)
  assert.deepEqual(wrong, [])
  await close()
}

/** Whoever enlarges the page still has all of its first words, in a size to read. */
async function wordsStay(browser, view) {
  const { page, wrong, close } = await open(browser, view)
  assert.ok((await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('h1')).fontSize))) > 20, 'the headline is tiny')
  const scenes = { '.scene-picture': 0, '.scene-room': 0.53, '.scene-tab': 1 }
  const moves = await page.evaluate(() => document.documentElement.classList.contains('motion'))
  for (const [scene, share] of Object.entries(scenes)) {
    if (moves) await go(page, share)
    const cut = await page.evaluate(
      ([scene, moves]) => {
        const room = moves ? innerHeight : document.documentElement.scrollHeight
        const down = moves ? 0 : scrollY
        const words = [...document.querySelectorAll(`${scene} :is(h1, h2, p:not(.act), .act a, .rolls label)`)].filter((el) => el.offsetWidth)
        const [title, papers] = ['h2', '.rolls'].map((s) => document.querySelector(`${scene} ${s}`)?.getBoundingClientRect())
        if (title && papers && title.bottom > papers.top) return 'The title and the papers'
        return words.find((el) => {
          const { left, right, bottom } = el.getBoundingClientRect()
          return left < 0 || right > innerWidth || bottom + down > room || (!moves && el.closest(scene).getBoundingClientRect().bottom < bottom)
        })?.textContent
      },
      [scene, moves],
    )
    assert.equal(cut, undefined, 'cut off')
  }
  assert.deepEqual(wrong, [])
  await close()
}

/** The film and the curves that draw it are one picture. */
async function filmFits(browser, view) {
  const { page, close } = await open(browser, view)
  await show(page, '.move-view')
  const { apart, high, free } = await page.evaluate(() => {
    const [film, plot, bar] = ['.move-view', '.move-plot', '.bar'].map((s) => document.querySelector(s).getBoundingClientRect())
    return { apart: plot.top - film.bottom, high: plot.bottom - film.top, free: innerHeight - bar.height }
  })
  assert.ok(apart >= 0 && apart < 12, `${apart} px between the film and its curves`)
  assert.ok(high <= free, `film and curves are ${high} px high, and there are ${free}`)
  await close()
}

async function noSideways(browser, more = {}) {
  for (const path of ['', 'templates/']) {
    const { page, close } = await open(browser, { ...WINDOWS[0], ...more }, path)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      await page.waitForTimeout(400)
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      assert.equal(over, 0, `/${path} is ${over} px too wide in a window of ${width}`)
    }
    await close()
  }
}

let url = values.url && `${values.url.replace(/\/$/, '')}/`
let temp
let server
let browser
try {
  if (!url) {
    temp = await mkdtemp(join(tmpdir(), 'packshot-check-'))
    const configFile = join(studio, 'vite.config.ts')
    const outDir = join(temp, 'dist')
    await build({ root: studio, configFile, logLevel: 'error', build: { outDir, emptyOutDir: true } })
    execFileSync(process.execPath, [join(root, 'scripts/policy.mjs'), outDir])
    server = await preview({ root: studio, configFile, logLevel: 'error', build: { outDir }, preview: { port: 0 } })
    url = server.resolvedUrls.local[0]
  }
  browser = await chromium.launch()
  const run = async (name, check) => {
    if (positionals.length && !positionals.some((word) => name.includes(word))) return
    try {
      await check()
      console.log(`ok    ${name}`)
    } catch (e) {
      process.exitCode = 1
      console.log(`wrong ${name}\n      ${e.message.split('\n').join('\n      ')}`)
    }
  }
  for (const view of WINDOWS) {
    for (const [name, check] of Object.entries(checks)) await run(`${name}, ${view.width} px`, () => check(browser, view))
  }
  for (const view of LAYOUTS) await run(`every button answers, ${view.width} px`, () => buttonsAnswer(browser, view))
  for (const view of ENDS) await run(`the end fits, ${view.width} × ${view.height}`, () => endFits(browser, view))
  for (const view of LOOKS) await run(`the large view fits, ${view.width} × ${view.height}`, () => lookFits(browser, view))
  for (const view of ROOMS) await run(`the photograph lands whole, ${view.width} × ${view.height}`, () => printLands(browser, view))
  for (const view of [...ROOMS, PHONES[1], LOW[1]]) {
    await run(`a wide screenshot lands whole, ${view.width} × ${view.height}`, () => wideLands(browser, view))
  }
  for (const view of [...TALL, ...TALL.map((v) => ({ ...v, reducedMotion: 'reduce' }))]) {
    await run(`the words stand beside the editor, ${view.width} × ${view.height}${view.reducedMotion ? ', still' : ''}`, () => wordsBeside(browser, view))
  }
  for (const view of PHONES) await run(`the photograph stays, ${view.width} × ${view.height}`, () => printStays(browser, view))
  for (const view of LOW) await run(`the button for their own is free, ${view.width} × ${view.height}`, () => ownIsFree(browser, view))
  for (const view of [WINDOWS[1], TABLET]) await run(`the device can be turned, ${view.width} px`, () => turns(browser, view))
  for (const view of ENLARGED) await run(`an enlarged page has all its words, ${view.width} × ${view.height}`, () => wordsStay(browser, view))
  for (const view of [...ROOMS, ...PHONES, TABLET]) {
    await run(`the film and its curves fit, ${view.width} × ${view.height}`, () => filmFits(browser, view))
  }
  await run('buttons feel the pointer', () => buttonsMove(browser))
  for (const view of WINDOWS) await run(`the way past the opening leaves the header free, ${view.width} px`, () => skipsBelow(browser, view))
  await run('a thumb scrolls past the sliders', () => thumbScrolls(browser))
  await run('the header may be measured late', () => lateHeader(browser))
  await run('all links lead somewhere', () => linksLead(browser))
  await run('nothing scrolls sideways', () => noSideways(browser))
  await run('nothing scrolls sideways without motion', () => noSideways(browser, { reducedMotion: 'reduce' }))
  await run('nothing scrolls sideways without scripts', () => noSideways(browser, { javaScriptEnabled: false }))
} finally {
  await browser?.close()
  await server?.close()
  if (temp) await rm(temp, { recursive: true, force: true })
}
