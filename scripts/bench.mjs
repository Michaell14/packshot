#!/usr/bin/env node
// Measures what a picture costs, with the real engine in headless Chromium.
//
//   node scripts/bench.mjs                                    every scene
//   node scripts/bench.mjs phone laptop                       some of them, a template id works too
//   node scripts/bench.mjs phone --without occlusion,glow     what a feature costs: the scene with and without it
//   node scripts/bench.mjs phone --passes                     each render pass of a realtime frame and of a sub-sample
//   node scripts/bench.mjs --build /tmp/before                keeps a build of this tree ...
//   node scripts/bench.mjs phone --against /tmp/before        ... to compare a later one with
//
// Options: --w 900 --h 600   --pairs 5   --frames 4   --measure orbit,turn,play,sample,bake   --dist <build>   --headed
//
//   orbit   realtime frame while the camera turns        sample  one sub-sample of the resting picture
//   turn    realtime frame while the first device turns  bake    one of the 96 light directions of a ground shadow
//   play    realtime frame of a film
//
// Times are CPU time of the GPU process. Without a graphics card that process does all the drawing, so they stand
// for shader work and pixels, and other programs hardly disturb them. On a real card use --headed and read the
// column "wall" of a quiet machine. Whatever is compared takes turns, and the median of the differences counts.
//
// Every switch in SWITCHES reaches into the engine of the harness page from outside. The engine knows nothing of it.
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { build as bundle } from 'esbuild'
import { build, preview } from 'vite'

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    w: { type: 'string', default: '900' },
    h: { type: 'string', default: '600' },
    pairs: { type: 'string', default: '5' },
    frames: { type: 'string', default: '4' },
    measure: { type: 'string' },
    without: { type: 'string' },
    against: { type: 'string' },
    dist: { type: 'string' },
    build: { type: 'string' },
    passes: { type: 'boolean' },
    headed: { type: 'boolean' },
  },
})

const root = resolve(import.meta.dirname, '..')
const studio = join(root, 'apps/studio')
const app = { assets: [{ id: 'app', kind: 'image', src: '/samples/tide-chart.webp' }] }
const site = { assets: [{ id: 'site', kind: 'image', src: '/samples/lamp-site.webp' }] }
const phone = { model: 'iphone-17-pro', screen: { assetId: 'app' } }

const SCENES = {
  phone: { ...app, shots: [{ devices: [phone], camera: { yaw: 28, pitch: 12 }, background: { color: '#ffffff' } }] },
  blur: {
    ...app,
    shots: [
      {
        devices: [{ ...phone, rotation: [-72, 0, 0] }],
        camera: { yaw: -34, pitch: 28, zoom: 1.3, lens: 85 },
        focus: { enabled: true, strength: 7.5 },
        background: { color: '#ffffff' },
      },
    ],
  },
  laptop: {
    ...site,
    shots: [
      {
        devices: [{ model: 'macbook-pro-14', screen: { assetId: 'site' } }],
        camera: { yaw: 30, pitch: 18 },
        lighting: { rig: 'window', gobo: { pattern: 'window' } },
        set: { id: 'floor', surface: 'oak' },
      },
    ],
  },
  pair: {
    assets: [...app.assets, ...site.assets],
    shots: [
      {
        devices: [
          { model: 'macbook-air-13', screen: { assetId: 'site' } },
          { ...phone, position: [1.7, 0, 1], rotation: [0, -18, 0], grounded: true },
        ],
        camera: { yaw: -18, pitch: 10 },
        background: { type: 'animated', animated: { preset: 'aurora' } },
      },
    ],
  },
}
/** The heaviest one in the gallery: most draws, triangles and memory. */
const TEMPLATE = 'class-photo'

/** Runs in the page before anything else. Adds up the memory of textures and render buffers. */
function watchMemory() {
  const gl = WebGL2RenderingContext.prototype
  const BYTES = { 0x8229: 1, 0x822b: 2, 0x822d: 2, 0x822f: 4, 0x881a: 8, 0x8814: 16, 0x81a5: 2, 0x88f0: 4, 0x8cad: 8 }
  const held = new Map()
  const bound = {}
  let unit = 0
  const wrap = (name, before) => {
    const real = gl[name]
    gl[name] = function (...args) {
      before(...args)
      return real.apply(this, args)
    }
  }
  const hold = (key, level, format, pixels) => held.set(key, { ...held.get(key), [level]: pixels * (BYTES[format] ?? 4) })
  const at = (target) => bound[`${unit}:${target >= 0x8515 && target <= 0x851a ? 0x8513 : target}`]
  wrap('activeTexture', (u) => (unit = u))
  wrap('bindTexture', (target, t) => (bound[`${unit}:${target}`] = t))
  wrap('bindRenderbuffer', (_, b) => (bound.buffer = b))
  wrap('texImage2D', (target, level, format, w, h) =>
    hold(at(target), `${target}:${level}`, format, typeof h === 'number' ? w * h : 0),
  )
  wrap('texStorage2D', (target, levels, format, w, h) =>
    hold(at(target), 0, format, w * h * (levels > 1 ? 4 / 3 : 1) * (target === 0x8513 ? 6 : 1)),
  )
  wrap('texStorage3D', (target, levels, format, w, h, d) => hold(at(target), 0, format, w * h * d * (levels > 1 ? 4 / 3 : 1)))
  wrap('texImage3D', (target, level, format, w, h, d) => hold(at(target), level, format, w * h * d))
  wrap('generateMipmap', (target) => {
    const base = held.get(at(target)) ?? {}
    held.set(at(target), { ...base, mips: Object.values({ ...base, mips: 0 }).reduce((a, b) => a + b, 0) / 3 })
  })
  wrap('renderbufferStorage', (_, format, w, h) => hold(bound.buffer, 0, format, w * h))
  wrap('renderbufferStorageMultisample', (_, n, format, w, h) => hold(bound.buffer, 0, format, w * h * Math.max(1, n)))
  wrap('deleteTexture', (t) => held.delete(t))
  wrap('deleteRenderbuffer', (b) => held.delete(b))
  window.textureBytes = () => [...held.values()].flatMap(Object.values).reduce((a, b) => a + b, 0)
}

/** Runs in the page: draws the first picture and gets the engine ready to be driven by hand. */
async function drive({ project, width, height, time }) {
  const engine = window.openEngine()
  const { renderer } = engine
  const shot = () => project.shots[0]
  const stage = () => engine.stages.get(shot().id)
  const edit = (change) => engine.setProject((project = { ...project, shots: [change(shot()), ...project.shots.slice(1)] }))
  const finish = () => {
    renderer.setRenderTarget(null)
    const gl = renderer.getContext()
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  }
  // Nothing may draw between two readings.
  engine.schedule = () => {}
  engine.setLive(true)
  engine.setProject(project)
  engine.setView({ shotId: shot().id, time })
  engine.setSize(width, height)
  await engine.prepare()
  engine.draw()
  finish()
  stage().shadow.count = 1000

  const spin = ([x, y, z], by) => [x, y + by, z]
  const { yaw } = shot().camera
  const { rotation } = shot().devices[0]
  let now = time
  /** Every measurement starts from the same view, or it would compare different pictures. */
  const home = () => {
    now = time
    edit((s) => ({
      ...s,
      camera: { ...s.camera, yaw },
      devices: s.devices.map((d, i) => (i ? d : { ...d, rotation })),
    }))
  }
  const MOVES = {
    orbit: () => edit((s) => ({ ...s, camera: { ...s.camera, yaw: s.camera.yaw + 1.5 } })),
    turn: () =>
      edit((s) => ({ ...s, devices: s.devices.map((d, i) => (i ? d : { ...d, rotation: spin(d.rotation, 1) })) })),
    play: () => engine.setView({ shotId: shot().id, time: (now += 1 / 30) % shot().duration }),
  }

  let steps = null
  let release = null
  const run = {
    sample(n) {
      for (let i = 0; i < n; i++) steps.next()
    },
    bake: (n) => void stage().bakeShadow(renderer, n, Number.POSITIVE_INFINITY),
  }
  for (const kind of ['orbit', 'turn', 'play'])
    run[kind] = (n) => {
      for (let i = 0; i < n; i++) {
        MOVES[kind]()
        engine.draw()
      }
    }

  /** Undo of each switch that is off. */
  const off = new Map()
  const materials = (visit) =>
    stage().scene.traverse((o) => {
      for (const m of [o.material ?? []].flat()) visit(m)
    })
  const document = (change) => () => {
    const { background, camera, devices, effects, focus, lighting, set } = shot()
    edit(change)
    return () => edit((s) => ({ ...s, background, camera, devices, effects, focus, lighting, set }))
  }
  const replace = (object, key, value) => () => {
    const [owner, own, before] = [object(), Object.hasOwn(object(), key), object()[key]]
    owner[key] = typeof value === 'function' ? value(before, owner) : value
    return () => void (own ? (owner[key] = before) : delete owner[key])
  }
  const SWITCHES = {
    /** Light between parts, only there while the picture rests. */
    occlusion: replace(() => stage().lights, 'occlude', (occlude, lights) => () => occlude.call(lights, null)),
    /** The card that glass mirrors. */
    sheen: document((s) => ({ ...s, lighting: { ...s.lighting, sheen: 0 } })),
    /** Backdrop and ground as devices see them. */
    room: document((s) => ({ ...s, lighting: { ...s.lighting, bounce: 0 } })),
    contact: replace(() => stage().shadow.contact ?? {}, 'render', () => () => {}),
    /** Light from screens. */
    glow: document((s) => ({
      ...s,
      devices: s.devices.map((d) => ({
        ...d,
        screen: { ...d.screen, glow: 0 },
        ...(d.screen2 && { screen2: { ...d.screen2, glow: 0 } }),
      })),
    })),
    blur: document((s) => ({ ...s, focus: { ...s.focus, enabled: false } })),
    bloom: document((s) => ({
      ...s,
      effects: { ...s.effects, bloom: { ...s.effects.bloom, enabled: false }, halation: { ...s.effects.halation, enabled: false } },
    })),
    /** What the ground mirrors. Polished surfaces keep a little. */
    reflection: document((s) => ({ ...s, set: { ...s.set, reflection: 0 } })),
    coat: () => {
      const before = new Map()
      materials((m) => {
        if (!m.clearcoat) return
        before.set(m, m.clearcoat)
        m.clearcoat = 0
        m.needsUpdate = true
      })
      return () => {
        for (const [m, coat] of before) Object.assign(m, { clearcoat: coat, needsUpdate: true })
      }
    },
    /** Shadow map of the key light at half its size. */
    shadowmap: () => {
      const { key } = stage().lights
      const size = (n) => {
        key.shadow.mapSize.set(n, n)
        stage().lights.free()
      }
      const before = key.shadow.mapSize.x
      size(before / 2)
      return () => size(before)
    },
    /** Search for the width of the penumbra, only there in realtime. */
    penumbra: replace(() => stage().lights, 'aim', (aim, lights) => (...args) => {
      aim.apply(lights, args)
      lights.key.shadow.radius = 0
    }),
    msaa: replace(() => engine.pipeline, 'msaa', (_, { single }) => single),
    backdrop: document((s) => ({ ...s, background: { ...s.background, type: 'color' } })),
    set: document((s) => ({ ...s, set: { ...s.set, id: 'none' } })),
  }

  /** Names every material after the place in the engine where it is kept. */
  function names() {
    const found = new Map()
    const look = (o, path, depth) => {
      if (!o || typeof o !== 'object' || depth > 5 || o.isObject3D || o.isTexture || ArrayBuffer.isView(o)) return
      if (o.isMaterial) return void (found.has(o) || found.set(o, path.replace(/\.(material|passes)\b/g, '')))
      for (const [k, v] of Object.entries(o)) if (!/^(renderer|uniforms|scene|project|options)$/.test(k)) look(v, path ? `${path}.${k}` : k, depth + 1)
    }
    look(engine.pipeline, '', 0)
    look(stage(), '', 0)
    look(engine.environments, '', 0)
    return found
  }

  /** Every render call of one `kind`, with its target. */
  function passes(kind) {
    const named = names()
    const { info, shadowMap } = renderer
    const { render } = renderer
    const list = []
    info.autoReset = false
    const count = (name, target, viewport, draw) => {
      const { calls, triangles } = info.render
      draw()
      const { samples = 0, depthBuffer = false, textures = [{}] } = target ?? {}
      const { format = 1023, type = 1009 } = textures[0]
      // Some passes only touch a part of their target. Which part, they decide right before they draw.
      const box = target?.scissorTest ? target.scissor : viewport
      list.push({
        name,
        width: box?.z ?? width,
        height: box?.w ?? height,
        type: `${{ 1022: 'r', 1028: 'r', 1030: 'rg', 1023: 'rgba' }[format] ?? format}${{ 1009: 8, 1016: '16f', 1015: '32f' }[type] ?? type}`,
        samples: Math.max(1, samples),
        targets: textures.length,
        depth: depthBuffer,
        draws: info.render.calls - calls,
        triangles: info.render.triangles - triangles,
      })
    }
    const shadows = shadowMap.render
    shadowMap.render = (lights, ...rest) => {
      const { x: w, y: h } = lights[0]?.shadow.mapSize ?? { x: 0, y: 0 }
      count('key light', { textures: [{ format: 'depth', type: 32 }] }, { z: w, w: h }, () => shadows.call(shadowMap, lights, ...rest))
      if (!list.at(-1).draws) list.pop()
    }
    renderer.render = (scene, camera) => {
      const target = renderer.getRenderTarget()
      const material = scene.overrideMaterial ?? (scene === stage().scene ? null : scene.children[0]?.material)
      const name = material ? (named.get(material) ?? material.type) : camera === stage().camera ? 'SCENE' : 'MIRRORED SCENE'
      let inside = [0, 0]
      count(name, target, target?.viewport, () => {
        const from = list.length
        render.call(renderer, scene, camera)
        inside = list.slice(from).reduce(([d, t], p) => [d + p.draws, t + p.triangles], inside)
      })
      list.at(-1).draws -= inside[0]
      list.at(-1).triangles -= inside[1]
    }
    run[kind](1)
    delete renderer.render
    renderer.render = render
    shadowMap.render = shadows
    info.autoReset = true
    return list
  }

  window.bench = {
    switches: Object.keys(SWITCHES),
    /** Turns features off, and those that are not in the list back on. */
    without(features) {
      for (const [f, undo] of [...off].reverse()) if (off.delete(f)) undo()
      for (const f of features) off.set(f, SWITCHES[f]())
    },
    /** Gets everything out of the way that only happens once. */
    prepare(kind) {
      release?.()
      release = null
      home()
      // Passes for a finished ground shadow, which has a measurement of its own.
      const rest = () => (stage().shadow.count = 1000)
      if (kind === 'sample') {
        rest()
        release = engine.beginOffline(width, height, { canvas: false })
        steps = engine.render({ shotId: shot().id, time }, { samples: 64 })
        while (steps.next().value === 0);
      } else run[kind](1)
      rest()
      finish()
    },
    run(kind, n) {
      const start = performance.now()
      run[kind](n)
      finish()
      return performance.now() - start
    },
    passes,
    state: () => ({ programs: renderer.info.programs.length, textures: window.textureBytes() }),
  }
}

/* ------------------------------------------------------------------ node */

const median = (list) => {
  const s = [...list].sort((a, b) => a - b)
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
/** Half the distance between the quartiles. */
const spread = (list) => {
  const s = [...list].sort((a, b) => a - b)
  const at = (share) => {
    const i = (s.length - 1) * share
    return s[Math.floor(i)] * (1 - (i % 1)) + s[Math.ceil(i)] * (i % 1)
  }
  return (at(0.75) - at(0.25)) / 2
}
const mb = (bytes) => `${Math.round(bytes / 1048576)} MB`

const buildTo = (outDir) =>
  build({
    root: studio,
    configFile: join(studio, 'vite.config.ts'),
    mode: 'harness',
    logLevel: 'error',
    build: { outDir, emptyOutDir: true },
  })

if (options.build) {
  await buildTo(resolve(options.build))
  process.exit(0)
}

const temp = await mkdtemp(join(tmpdir(), 'packshot-bench-'))
const closers = [() => rm(temp, { recursive: true, force: true })]
try {
  const core = join(temp, 'core.mjs')
  await bundle({ entryPoints: [join(root, 'packages/core/src/index.ts')], outfile: core, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' })
  const { TEMPLATES, createProject, locate } = await import(core)
  /** A template shows the moment of its gallery picture, with that shot alone. */
  const scene = (id) => {
    if (SCENES[id]) return { project: createProject(SCENES[id]), time: 0 }
    const template = TEMPLATES.find((t) => t.id === id)
    if (!template) throw new Error(`No scene or template called ${id}`)
    const { assets = [], ...rest } = template.project
    const served = assets.map((a) => (a.src ? { ...a, src: `/${a.src.replace(/^\//, '')}` } : a))
    const project = createProject({ ...rest, assets: served })
    const { shot, t } = locate(project, template.poster ?? 0).from
    return { project: { ...project, shots: [shot] }, time: t }
  }

  const dist = options.dist ? resolve(options.dist) : join(temp, 'dist')
  if (!options.dist) await buildTo(dist)
  const builds = [dist, ...(options.against ? [resolve(options.against)] : [])]
  const urls = []
  // Browsers refuse some ports, the first of them is 6566.
  for (const outDir of builds) {
    const server = await preview({ root: studio, configFile: false, base: './', logLevel: 'error', build: { outDir }, preview: { port: 6200 + (process.pid % 300), host: '127.0.0.1' } })
    closers.push(() => server.close())
    urls.push(`http://127.0.0.1:${server.httpServer.address().port}/harness.html`)
  }

  const { chromium } = createRequire(import.meta.url)('playwright')
  const browser = await chromium.launch({ headless: !options.headed })
  closers.push(() => browser.close())
  const system = await browser.newBrowserCDPSession()
  /** Milliseconds of CPU time so far, of the GPU process and of the pages. */
  const cpu = async () => {
    const { processInfo } = await system.send('SystemInfo.getProcessInfo')
    const of = (type) => processInfo.filter((p) => p.type === type).reduce((sum, p) => sum + p.cpuTime * 1000, 0)
    return { gpu: of('GPU'), page: of('renderer') }
  }

  const size = { width: Number(options.w), height: Number(options.h) }
  const frames = Number(options.frames)
  const off = options.without?.split(',') ?? []

  for (const id of positionals.length ? positionals : [...Object.keys(SCENES), TEMPLATE]) {
    const { project, time } = scene(id)
    const pages = []
    let first = null
    for (const url of urls) {
      const page = await browser.newPage()
      page.on('pageerror', (e) => console.error('page error:', e.message))
      await page.addInitScript(watchMemory)
      await page.goto(url)
      await page.waitForFunction(() => 'openEngine' in window)
      const before = await cpu()
      await page.evaluate(drive, { project, ...size, time })
      const after = await cpu()
      first ??= { gpu: after.gpu - before.gpu, page: after.page - before.page }
      pages.push(page)
    }
    const [page] = pages
    const known = await page.evaluate(() => window.bench.switches)
    const without = off[0] === 'all' ? known : off
    for (const f of without) if (!known.includes(f)) throw new Error(`No switch called ${f}. There are ${known.join(', ')}`)
    /** What takes turns: the scene as it is, without each feature, and in the other build. */
    const runs = [
      { label: id, page, off: [] },
      ...without.map((f) => ({ label: `without ${f}`, page, off: [f] })),
      ...pages.slice(1).map((p) => ({ label: `in ${options.against}`, page: p, off: [] })),
    ]

    const moves = Object.keys(project.shots[0].tracks).length > 0 || project.shots[0].background.type === 'animated'
    const kinds = options.measure?.split(',') ?? (runs.length > 1 ? ['orbit', 'sample'] : ['orbit', 'turn', ...(moves ? ['play'] : []), 'sample', 'bake'])
    console.log(`\n${id}  ${size.width}x${size.height}  first picture ${Math.round(first.gpu)} ms GPU + ${Math.round(first.page)} ms page`)
    for (const kind of kinds) {
      for (const run of runs) run.took = []
      for (let round = 0; round < Number(options.pairs); round++)
        for (const run of round % 2 ? [...runs].reverse() : runs) {
          await run.page.evaluate(([features, k]) => {
            window.bench.without(features)
            window.bench.prepare(k)
          }, [run.off, kind])
          const from = await cpu()
          const wall = await run.page.evaluate(([k, count]) => window.bench.run(k, count), [kind, frames])
          const to = await cpu()
          run.took.push({ gpu: (to.gpu - from.gpu) / frames, page: (to.page - from.page) / frames, wall: wall / frames })
        }
      for (const run of runs) {
        const { gpu, page: script, wall } = Object.fromEntries(['gpu', 'page', 'wall'].map((k) => [k, run.took.map((t) => t[k])]))
        const change = run.took.map((t, i) => t.gpu - runs[0].took[i].gpu)
        const base = median(runs[0].took.map((t) => t.gpu))
        const difference =
          run === runs[0] ? '' : `  ${median(change) > 0 ? '+' : ''}${median(change).toFixed(0)} ±${spread(change).toFixed(0)} ms (${((median(change) / base) * 100).toFixed(0)}%)`
        console.log(
          `  ${kind.padEnd(7)}${run.label.padEnd(24)}${median(gpu).toFixed(0).padStart(6)} ±${spread(gpu).toFixed(0).padEnd(4)} ms GPU${median(script).toFixed(0).padStart(5)} page${median(wall).toFixed(0).padStart(6)} wall${difference}`,
        )
      }
    }

    for (const run of [runs[0], ...runs.slice(1).filter((r) => r.page !== page)]) {
      for (const kind of kinds.filter((k) => k !== 'bake')) {
        const passes = await run.page.evaluate(([features, k]) => {
          window.bench.without(features)
          window.bench.prepare(k)
          return window.bench.passes(k)
        }, [run.off, kind])
        const total = (f) => passes.reduce((sum, p) => sum + f(p), 0)
        console.log(
          `  ${kind.padEnd(7)}${run.label.padEnd(24)}${passes.length} passes, ${total((p) => p.draws)} draws, ${Math.round(total((p) => p.triangles) / 1000)}k triangles, ${(total((p) => p.width * p.height) / 1e6).toFixed(1)} Mpixel`,
        )
        if (options.passes)
          for (const p of passes)
            console.log(
              `    ${p.name.padEnd(38)}${`${p.width}x${p.height}`.padEnd(11)}${`${p.type}${p.targets > 1 ? ` x${p.targets}` : ''}${p.samples > 1 ? ` ${p.samples}x msaa` : ''}${p.depth ? ' +depth' : ''}`.padEnd(24)}${String(p.draws).padStart(4)} draws ${Math.round(p.triangles)} triangles`,
            )
      }
      const { programs, textures } = await run.page.evaluate(() => window.bench.state())
      console.log(`  ${run.label}: ${programs} programs, ${mb(textures)} of textures`)
    }
    for (const p of pages) await p.close()
  }
} finally {
  for (const close of closers.reverse()) await close()
}
