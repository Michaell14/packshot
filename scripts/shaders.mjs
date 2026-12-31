#!/usr/bin/env node
// Has every shader of the engine compiled, and draws a tiny picture with each, in headless Chromium.
//
//   node scripts/shaders.mjs                       all of them
//   node scripts/shaders.mjs --only "set water"    cases whose name has these words, more lists after a comma
//   node scripts/shaders.mjs --list                the names
//
// A build does not ask whether a shader compiled, because asking stops the page. What is drawn with a broken one is
// then simply missing from the picture. This asks, after a realtime frame and after a finished one, and also reports
// what WebGL and three complain about. Cases come from the catalogue, so a new preset or device is in without a change
// here. A number behind a name says how many shaders it was the first to need.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { createServer } from 'vite'

const { values: options } = parseArgs({ options: { only: { type: 'string' }, list: { type: 'boolean' } } })

const root = resolve(import.meta.dirname, '..')
const studio = join(root, 'apps/studio')
const SIZE = { width: 96, height: 64 }

/* ------------------------------------------------------------------ cases */

const ASSETS = [
  { id: 'screen', kind: 'image', src: '/samples/tide-chart.webp' },
  { id: 'film', kind: 'video', src: '/samples/tide-scrub.mp4' },
]
/** The cheapest device there is. What stands on a set makes no difference to its shader. */
const PANE = { id: 'device', model: 'slab', screen: { assetId: 'screen' } }
/** These have a material of their own and take no other. */
const FIXED_SETS = ['none', 'studio', 'water']

/** Every option of a field in the project format that has a fixed list of them. */
const choices = (field) => field.unwrap().options

/**
 * Names with what is to be drawn, a shot or several, and what the engine has to do besides: one of `WORK`, or
 * `variant` for another look of the case before.
 */
function* cases(core) {
  const { ANIMATED_PRESETS, DEVICES, RIG_PRESETS, SET_PRESETS, SURFACE_PRESETS } = core
  const { Background, DeviceInstance, Effects, Focus, Lighting, Transition } = core
  const camera = { yaw: 24, pitch: 16 }

  for (const { id } of SET_PRESETS)
    for (const [i, surface] of (FIXED_SETS.includes(id) ? ['matte'] : SURFACE_PRESETS.map((s) => s.id)).entries())
      yield [`set ${id} ${surface}`, { camera, set: { id, surface, reflection: 0.5 } }, i && 'variant']
  // Lamps and stands only come into the picture from far away.
  yield ['set studio wide', { camera: { ...camera, zoom: 0.2 }, set: { id: 'studio' }, lighting: { rig: 'studio' } }]

  for (const kind of choices(Background.shape.gradient.unwrap().shape.kind))
    yield [`backdrop gradient ${kind}`, { background: { type: 'gradient', gradient: { kind } } }]
  const photo = { type: 'image', image: { assetId: 'screen' } }
  yield ['backdrop image', { background: photo }]
  yield ['backdrop image blurred', { background: { ...photo, blur: 0.5 } }]
  yield ['backdrop transparent', { background: { type: 'transparent' } }]
  for (const { id, colors } of ANIMATED_PRESETS) {
    const background = { type: 'animated', animated: { preset: id, colors } }
    yield [`backdrop ${id}`, { camera, background }]
    yield [`backdrop ${id} mirrored`, { camera, background, set: { id: 'floor', surface: 'acrylic', reflection: 1 } }]
  }

  for (const { id, key } of RIG_PRESETS) yield [`rig ${id}`, { camera, lighting: { rig: id, key } }]
  for (const pattern of choices(Lighting.shape.gobo.unwrap().shape.pattern))
    yield [`light ${pattern}`, { camera, lighting: { rig: 'sunlight', gobo: { pattern } }, set: { id: 'floor' } }]

  const looks = choices(DeviceInstance.shape.look).filter((look) => look !== 'real')
  for (const { id: model, finishes, screen2 } of DEVICES) {
    const screen = { assetId: 'screen', glow: 2 }
    const device = { ...PANE, model, screen, ...(screen2 && { screen2: screen }) }
    const styles = [...finishes.map(({ id }) => [id, { finish: id }]), ...looks.map((look) => [look, { look }])]
    for (const [i, [name, style]] of styles.entries())
      yield [`device ${model} ${name}`, { camera, devices: [{ ...device, ...style }] }, i && 'variant']
  }
  yield ['device with film', { devices: [{ ...PANE, screen: { assetId: 'film' } }] }]

  const layers = {
    text: { type: 'text', text: 'Shade', size: 0.3 },
    glass: { type: 'glass', w: 0.8, h: 0.4 },
    image: { type: 'image', assetId: 'screen', size: 0.6, radius: 0.2, shadow: 0.5 },
  }
  for (const [name, layer] of Object.entries(layers))
    for (const depth of ['front', 'behind'])
      for (const blur of [0, 0.6])
        yield [`layer ${name} ${depth}${blur ? ' blurred' : ''}`, { layers: [{ id: 'layer', depth, blur, ...layer }] }]

  for (const mode of choices(Focus.shape.mode))
    yield [`blur ${mode}`, { camera, focus: { enabled: true, mode, strength: 12, blades: 6 }, set: { id: 'floor' } }]
  for (const tone of choices(Effects.shape.tone))
    yield [`tone ${tone}`, { effects: { tone }, background: { type: 'animated' } }]
  const on = { enabled: true, amount: 1 }
  const effects = { bloom: { enabled: true, strength: 1 }, halation: on, grain: on, vignette: on, chromatic: on }
  yield ['effects', { effects }]

  // The picture is taken in the middle of the change from one shot to the next.
  for (const type of choices(Transition.shape.type).filter((t) => t !== 'cut'))
    yield [`transition ${type}`, [{ duration: 1, transition: { type, duration: 1 } }, { background: { color: '#1b2a4a' } }]]

  const all = { effects, background: photo, layers: Object.entries(layers).map(([id, layer]) => ({ id, ...layer })) }
  yield ['preview at rest', all, 'rest']
  yield ['preview new paper', {}, 'unroll']
  yield ['export', { ...all, focus: { enabled: true } }, 'export']
}

/* ------------------------------------------------------------------- page */

/** Runs in the page once: makes the engine say what goes wrong, and hands out `drawCase`. */
function watch({ width, height }) {
  const engine = window.openEngine()
  const { renderer } = engine
  const gl = renderer.getContext()
  // Nothing but the cases may draw.
  engine.schedule = () => {}
  // Showing the pictures takes longer than drawing them.
  renderer.domElement.style.display = 'none'
  // Neither does anybody look into the reflections. Every rig would take seconds to blur its room.
  const filter = Object.getPrototypeOf(engine.environments.pmrem)
  const { fromScene } = filter
  filter.fromScene = function (...args) {
    return fromScene.call(this, ...args.slice(0, 4), { ...args[4], size: 32 })
  }

  const sources = new Set()
  const shaderSource = gl.shaderSource.bind(gl)
  gl.shaderSource = (shader, text) => {
    sources.add(text)
    shaderSource(shader, text)
  }

  /** Programs that something was drawn with in this case. */
  const used = new Set()
  const useProgram = gl.useProgram.bind(gl)
  gl.useProgram = (program) => {
    used.add(program)
    useProgram(program)
  }

  /** Where the engine keeps the material of a program. Most of them have no name. */
  function placeOf(program) {
    const seen = new Set([window, document, renderer])
    let ring = [['engine', engine]]
    while (ring.length) {
      const next = []
      for (const [path, o] of ring)
        for (const [key, value] of o instanceof Map ? o : Object.entries(o)) {
          if (!value || typeof value !== 'object' || seen.has(value) || ArrayBuffer.isView(value)) continue
          seen.add(value)
          const programs = value.isMaterial && renderer.properties.get(value).programs
          if (programs && [...programs.values()].includes(program)) return `${path}.${key}`
          next.push([`${path}.${key}`, value])
        }
      ring = next
    }
    return ''
  }

  /** Two shaders that do not fit together. There is no line then, only the name of what they do not agree on. */
  function mismatch(handle, shaders) {
    const text = gl.getProgramInfoLog(handle).trim()
    const name = /\b[a-z]+[A-Z]\w*/.exec(text)?.[0]
    const lines = shaders.flatMap((shader) => gl.getShaderSource(shader).split('\n'))
    return { text, line: name && lines.find((line) => line.split(/\W+/).includes(name))?.trim() }
  }

  let faults = []
  /** Programs that were asked, and are in order. */
  const sound = new WeakSet()
  /** What is wrong with the others. */
  const broken = new WeakMap()
  renderer.debug.checkShaderErrors = true
  renderer.debug.onShaderError = (_, handle, ...shaders) => {
    const program = renderer.info.programs.find((p) => p.program === handle)
    const errors = shaders.flatMap((shader, i) => {
      const lines = gl.getShaderSource(shader).split('\n')
      const found = [...(gl.getShaderInfoLog(shader) ?? '').matchAll(/^ERROR: \d+:(\d+): (.*)$/gm)]
      const stage = i ? 'fragment' : 'vertex'
      return found.map(([, n, text]) => ({ text: `${stage} shader, line ${n}: ${text}`, line: lines[n - 1].trim() }))
    })
    const where = [program?.name, program?.type, program && placeOf(program)].filter(Boolean).join(', ')
    broken.set(handle, { where, errors: errors.length ? errors : [mismatch(handle, shaders)] })
    faults.push(broken.get(handle))
  }

  /** Reads what went wrong since the last time. Programs that nothing was drawn with yet are asked too. */
  function check(when) {
    for (const program of renderer.info.programs) {
      if (sound.has(program)) continue
      program.getUniforms()
      if (broken.has(program.program)) continue
      sound.add(program)
      // One user more than there are. Without it three drops a program with its last material and compiles it again
      // for the next one.
      program.usedTimes++
    }
    for (let code = gl.getError(); code; code = gl.getError()) {
      const name = Object.keys(WebGL2RenderingContext).find((k) => WebGL2RenderingContext[k] === code) ?? code
      // Every draw with a broken program is an error too, also in the cases after the one that found it.
      const all = renderer.info.programs.map((p) => p.program).filter((p) => broken.has(p))
      const drawn = all.filter((p) => used.has(p))
      const behind = (drawn.length ? drawn : all).map((p) => broken.get(p))
      const found = behind.length ? behind : [{ where: `WebGL, ${when}`, errors: [{ text: name }] }]
      faults.push(...found.filter((f) => !faults.includes(f)))
    }
  }

  const pause = () => new Promise((ok) => setTimeout(ok, 5))
  /** The realtime path has its shaders compiled by itself, and draws once it has them. */
  async function paint() {
    const until = performance.now() + 30000
    while (engine.dirty) {
      if (performance.now() > until) throw new Error('The realtime frame never came')
      if (!engine.paint()) await pause()
    }
  }

  /** Hands the engine back in any case, or the cases after a fault would find it taken. */
  async function offline(work) {
    const end = engine.beginOffline(width, height)
    try {
      await work()
    } finally {
      end()
    }
  }

  const view = { time: 0.5 }
  const WORK = {
    /** The picture in the editor while it gets finer, on top of the realtime one. */
    rest() {
      engine.options.refine = 8
      engine.refine(8)
      engine.options.refine = 0
    },
    /** Another colour that comes down like a sheet of paper. */
    async unroll(project) {
      engine.setLive(false)
      const [shot] = project.shots
      const next = { ...project, shots: [{ ...shot, background: { ...shot.background, color: '#c23b22' } }] }
      engine.unroll(() => engine.setProject(next))
      await paint()
      engine.setLive(true)
    },
    /** A picture beyond the largest texture, put together from pieces, and a frame for a film with transparency. */
    async export() {
      const { capture } = await import('/src/engine/export/pixels.ts')
      const { YuvReader } = await import('/src/engine/export/yuv.ts')
      const { maxFrame } = engine
      engine.maxFrame = width / 2
      await offline(() =>
        capture(engine, view, width, height, { samples: 4, directions: 4, tilePixels: 1500, onPicture() {} }),
      )
      engine.maxFrame = maxFrame
      const reader = new YuvReader(renderer, width, height, true)
      const frame = await reader.read(engine.underLayers, 0, 1)
      frame.close()
      reader.dispose()
    },
  }

  window.drawCase = async (project, work) => {
    const known = sources.size
    faults = []
    used.clear()
    engine.setLive(true)
    engine.setProject(project)
    engine.setView(view)
    engine.setSize(width, height)
    // WebGL looks at every draw of a variant and then fills no pixels, which takes two seconds per shader in software.
    if (work === 'variant') gl.enable(gl.RASTERIZER_DISCARD)
    else gl.disable(gl.RASTERIZER_DISCARD)
    await engine.prepare()
    await paint()
    check('in the realtime frame')
    if (work in WORK) {
      await WORK[work](project)
      check(`during ${work}`)
    }
    await offline(async () => {
      await engine.seek(view)
      engine.renderOffline(view, { samples: 2, directions: 4 })
    })
    check('in the finished frame')
    // What the picture did without: passes for other effects, and whatever is hidden.
    while (engine.recent[0].shaders(renderer).another());
    check('while compiling the rest')
    return { faults, fresh: sources.size - known }
  }
}

/* ------------------------------------------------------------------- node */

/** Where the engine has a line of GLSL, for errors that count lines in what three made of it. */
async function linesOf() {
  const folder = join(studio, 'src/engine')
  const names = (await readdir(folder, { recursive: true })).filter((n) => n.endsWith('.ts'))
  const files = await Promise.all(names.map(async (n) => [n, (await readFile(join(folder, n), 'utf8')).split('\n')]))
  return (wanted) =>
    files.flatMap(([name, lines]) => {
      const file = relative(root, join(folder, name))
      return lines.flatMap((line, i) => (line.trim() === wanted ? [`${file}:${i + 1}`] : []))
    })
}

const temp = await mkdtemp(join(tmpdir(), 'packshot-shaders-'))
const closers = [() => rm(temp, { recursive: true, force: true })]
let broken = 0
try {
  const file = join(temp, 'core.mjs')
  const entryPoints = [join(root, 'packages/core/src/index.ts')]
  await build({ entryPoints, outfile: file, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
  const core = await import(file)
  const wanted = options.only?.split(',').map((words) => words.trim().split(/\s+/)) ?? [[]]
  const fits = (name) => wanted.some((words) => words.every((w) => name.split(' ').includes(w)))
  const chosen = [...cases(core)].filter(([name]) => fits(name))
  if (!chosen.length) throw new Error(`No case is called ${options.only}. See --list`)
  if (options.list) console.log(chosen.map(([name]) => name).join('\n'))
  else broken = await run(core, chosen)
} finally {
  for (const close of closers.reverse()) await close()
}
process.exit(broken ? 1 : 0)

/** Draws the cases one after the other in one engine, as somebody would who tries them in the editor. */
async function run(core, chosen) {
  const server = await createServer({
    root: studio,
    configFile: join(studio, 'vite.config.ts'),
    logLevel: 'error',
    cacheDir: join(studio, `node_modules/.vite-shot-${process.pid % 4}`),
    server: { port: 5300 + (process.pid % 600), strictPort: false, hmr: false, watch: null, fs: { strict: false } },
  })
  closers.push(() => server.close())
  await server.listen()
  const { chromium } = createRequire(import.meta.url)('playwright')
  const browser = await chromium.launch()
  closers.push(() => browser.close())
  const page = await browser.newPage()
  let heard = new Set()
  page.on('pageerror', (e) => heard.add(`page error: ${e.message}`))
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text())) heard.add(`${m.type()}: ${m.text()}`)
  })
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/harness.html`)
  await page.waitForFunction(() => 'openEngine' in window, null, { timeout: 60000 })
  await page.evaluate(watch, SIZE)

  const find = await linesOf()
  /** The first case with each fault. */
  const known = new Map()
  const start = performance.now()
  let bad = 0
  let shaders = 0
  for (const [name, shots, work] of chosen) {
    const input = { assets: ASSETS, shots: [shots].flat().map((s, i) => ({ id: `shot${i}`, devices: [PANE], ...s })) }
    heard = new Set()
    const from = performance.now()
    const { faults, fresh } = await page
      .evaluate(([project, w]) => window.drawCase(project, w), [core.createProject(input), work])
      .catch((e) => ({ faults: [{ where: 'engine', errors: [{ text: e.message }] }], fresh: 0 }))
    const took = `${Math.round(performance.now() - from)} ms`
    shaders += fresh
    const fault = faults.length + heard.size > 0
    const news = fresh ? `+${fresh}` : ''
    console.log(`${fault ? 'FAULT' : 'ok   '}  ${name.padEnd(48)}${news.padStart(5)}${took.padStart(10)}`)
    if (!fault) continue
    bad++
    // The browser explains WebGL errors a moment later.
    await page.waitForTimeout(200)
    for (const { where, errors } of faults) {
      const text = errors
        .flatMap(({ text, line }) => (line ? [text, `  ${line}`, ...find(line).map((at) => `  in ${at}`)] : [text]))
        .join('\n')
      const before = known.get(where + text)
      known.set(where + text, before ?? name)
      console.log(`${where}\n${before ? `the same as in "${before}"` : text}`.replace(/^/gm, '       '))
    }
    for (const line of [...heard].slice(0, 5)) console.log(line.slice(0, 1500).replace(/^/gm, '       '))
    console.log(`       ${JSON.stringify(input)}`)
  }
  const seconds = Math.round((performance.now() - start) / 1000)
  console.log(`\n${chosen.length} cases, ${shaders} different shaders, ${bad ? `${bad} with faults` : 'no faults'}, ${seconds} s`)
  return bad
}
