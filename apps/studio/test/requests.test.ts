import { BRIDGE_CLOSE, type EditorMessage, type Recording, createProject, newNonce, proofOf } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Engine } from '@/engine'

vi.mock('@/lib/media', () => ({
  importFile: vi.fn(async (file: File, name: string) => ({
    id: `media-${name}`,
    kind: 'image',
    name,
    mime: file.type,
    src: '',
    width: 1200,
    height: 800,
    duration: 0,
    bytes: file.size,
  })),
  downloadMedia: vi.fn(),
  storeHeld: async () => true,
}))
vi.mock('@/editor/templates/keep', () => ({ keepTemplate: vi.fn(async () => {}) }))
vi.mock('@/editor/project-actions', () => ({
  initPersistence: () => Promise.resolve(),
  listProjects: async () => [{ id: 'old', name: 'Spring film', updated: 0 }],
}))
vi.mock('@/lib/autosave', () => ({ startWith: vi.fn(), openStored: vi.fn(async () => true) }))
vi.mock('@/editor/formats', () => ({ planForCanvas: () => Promise.resolve([]) }))
vi.mock('@/editor/connect/render', () => ({
  renderPreview: vi.fn(async () => ({ file: new File(['x'], 'preview.png'), summary: 'Seen.' })),
  renderImage: vi.fn(),
  renderVideo: vi.fn(),
}))

vi.mock('@/editor/overlays/look-through', () => ({ lookThrough: vi.fn() }))
vi.mock('@/editor/songs/files', () => ({ songFile: vi.fn(async () => new File(['x'], 'song.wav', { type: 'audio/wav' })) }))

vi.stubGlobal('WebSocket', { OPEN: 1 })
vi.stubGlobal('addEventListener', () => {})
vi.stubGlobal('location', { hash: '', origin: 'http://localhost' })

const { Requests } = await import('@/editor/connect/requests')
const { answerTo, useConnect } = await import('@/editor/connect/session')
const { renderVideo } = await import('@/editor/connect/render')
const { lookThrough } = await import('@/editor/overlays/look-through')
const { importFile } = await import('@/lib/media')
const { engineFailed, setEngine } = await import('@/store/engine')
const { composeWith, useEditor } = await import('@/store/store')
const { keepTemplate } = await import('@/editor/templates/keep')
const { openStored, startWith } = await import('@/lib/autosave')
const { saveOwnTemplate } = await import('@/lib/own-templates')
const { keepFonts } = await import('@/lib/own-fonts')

/** Workers of the page, whose timers run at any pace the test likes. */
const workers: { onmessage(): void; onerror(): void; posted: number[]; ended: boolean }[] = []
vi.stubGlobal(
  'Worker',
  class {
    onmessage = () => {}
    onerror = () => {}
    posted: number[] = []
    ended = false
    constructor() {
      workers.push(this)
    }
    postMessage = (ms: number) => void this.posted.push(ms)
    terminate = () => void (this.ended = true)
  },
)

/** The end of the socket that the AI tool holds. */
function connect() {
  const sent: EditorMessage[] = []
  const socket = {
    readyState: 1,
    bufferedAmount: 0,
    send: (data: unknown) => void (typeof data === 'string' && sent.push(JSON.parse(data))),
  }
  const requests = new Requests(socket as unknown as WebSocket)
  let id = 0
  return {
    requests,
    sent,
    ask: (name: string, input: Record<string, unknown> = {}) => {
      requests.receive({ type: 'request', id: ++id, op: 'command', name, input })
      return id
    },
    look: () => {
      requests.receive({ type: 'request', id: ++id, op: 'preview', input: {} })
      return id
    },
    film: () => {
      requests.receive({ type: 'request', id: ++id, op: 'video', input: {} })
      return id
    },
    answer: (of: number) =>
      vi.waitFor(() => {
        const found = sent.find((m) => (m.type === 'result' || m.type === 'error') && m.id === of)
        if (!found) throw new Error('no answer yet')
        return found as Extract<EditorMessage, { type: 'result' | 'error' }>
      }),
  }
}

const fakeEngine = (over: Partial<Record<keyof Engine, unknown>> = {}) =>
  ({
    busy: false,
    setView: vi.fn(),
    survey: vi.fn(async () => () => ({ center: [0, 0, 0], normal: [0, 0, 1], up: [0, 1, 0], width: 1, height: 1 })),
    ...over,
  }) as unknown as Engine

beforeEach(() => {
  useEditor.getState().replace(createProject({ name: 'Test' }))
  useEditor.setState({ past: [], future: [] })
  useConnect.setState({ actions: [] })
})

describe('sign of life', () => {
  const waiting = async () => {
    vi.mocked(renderVideo).mockImplementation(() => new Promise(() => {}))
    setEngine(fakeEngine())
    const line = connect()
    line.film()
    await vi.waitFor(() => expect(renderVideo).toHaveBeenCalled())
    const signs = () => line.sent.filter((m) => m.type === 'progress').length
    return { ...line, signs, worker: workers.at(-1)! }
  }

  it('comes from a worker, whose timers keep their pace in a hidden tab, and ends with the connection', async () => {
    const { requests, signs, worker } = await waiting()
    expect(worker.posted).toEqual([15_000])
    const before = signs()
    worker.onmessage()
    expect(signs()).toBe(before + 1)
    expect(worker.posted).toHaveLength(2)
    requests.stop()
    expect(worker.ended).toBe(true)
  })

  it('goes on without one', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { requests, signs, worker } = await waiting()
    const before = signs()
    worker.onerror()
    vi.advanceTimersByTime(30_000)
    expect(signs()).toBe(before + 2)
    requests.stop()
    vi.advanceTimersByTime(30_000)
    expect(signs()).toBe(before + 2)
    vi.useRealTimers()
  })
})

describe('requests of the AI tool', () => {
  it('goes to another project without touching the open one', async () => {
    const { ask, answer } = connect()
    const show = (id: string) => useEditor.getState().replace(createProject({ id, name: id }))
    vi.mocked(startWith).mockImplementationOnce(async (project) => useEditor.getState().replace(project))
    expect(await answer(ask('set_canvas', { project: 'new', name: 'Launch' }))).toMatchObject({ type: 'result' })
    expect(useEditor.getState().project).toMatchObject({ name: 'Launch' })
    vi.mocked(openStored).mockImplementationOnce(async (id) => {
      show(id)
      return true
    })
    expect(await answer(ask('set_canvas', { project: 'Spring film' }))).toMatchObject({ type: 'result' })
    expect(useEditor.getState().project.id).toBe('old')
    // Saving failed, so the person has to decide about the open one first.
    expect(await answer(ask('set_canvas', { project: 'new' }))).toMatchObject({ type: 'error' })
    expect(useEditor.getState().project.id).toBe('old')
  })

  it('lays a copy out for the format it is started with, and leaves the original alone', async () => {
    composeWith(() => (shot) => ({ ...shot, camera: { ...shot.camera, zoom: shot.camera.zoom / 2 } }))
    vi.mocked(startWith).mockImplementation(async (project) => useEditor.getState().replace(project, { history: false }))
    const { ask, answer } = connect()
    const { zoom } = useEditor.getState().project.shots[0].camera
    for (const project of ['copy', 'new']) {
      const said = await answer(ask('set_canvas', { project, format: '9:16' }))
      expect(said).toMatchObject({ type: 'result', summary: expect.stringContaining('laid out for the new shape') })
      const { canvas, shots } = useEditor.getState().project
      expect(canvas).toMatchObject({ width: 1080, height: 1920 })
      expect(shots[0]).toMatchObject({ fitted: true, camera: { zoom: zoom / 2 }, compositions: [{ aspect: 1.6, home: true, camera: { zoom } }] })
    }
    vi.mocked(startWith).mockReset()
    composeWith(() => (shot) => shot)
  })

  it('answers in words when something fails that nobody foresaw, and changes nothing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    composeWith(() => () => [].reduce((a) => a))
    const { ask, answer } = connect()
    const before = useEditor.getState().project
    const said = await answer(ask('set_canvas', { format: '1:1' }))
    expect(said).toMatchObject({ type: 'error', message: expect.stringContaining('set_canvas failed inside Packshot') })
    expect(useEditor.getState().project).toBe(before)
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
    composeWith(() => (shot) => shot)
  })

  it('adds media and shows it in one undo step, and leaves the step before alone', async () => {
    const { requests, answer } = connect()
    const before = useEditor.getState().project
    useEditor.getState().commit((p) => void (p.name = 'By hand'))
    const file = new File(['pixels'], 'a.png', { type: 'image/png' })
    requests.receive({
      type: 'request',
      id: 1,
      op: 'command',
      name: 'set_media',
      input: { source: 'x' },
      file: { name: 'a.png', mime: 'image/png', size: file.size },
    })
    const frame = new Uint8Array(4 + file.size)
    new DataView(frame.buffer).setUint32(0, 1)
    requests.receiveChunk(frame)
    expect(await answer(1)).toMatchObject({ type: 'result' })
    expect(useEditor.getState().project.assets).toHaveLength(1)
    expect(useEditor.getState().past).toHaveLength(2)
    useEditor.getState().undo()
    expect(useEditor.getState().project).toMatchObject({ name: 'By hand', assets: [] })
    useEditor.getState().undo()
    expect(useEditor.getState().project).toBe(before)
  })

  it('changes nothing once cancelled, however far it has come', async () => {
    let loaded = () => {}
    const loading = new Promise<void>((ok) => (loaded = ok))
    setEngine(fakeEngine({ survey: () => loading.then(() => () => null) }))
    const { requests, ask, answer } = connect()
    const { project } = useEditor.getState()
    const id = ask('set_camera', { frame: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } })
    await vi.waitFor(() => expect(useConnect.getState().actions[0].state).toBe('running'))
    requests.receive({ type: 'cancel', id })
    loaded()
    expect(await answer(id)).toMatchObject({ type: 'error', message: 'Cancelled.' })
    expect(useEditor.getState().project).toBe(project)
  })

  it('waits for an export of the person, says so, and keeps later requests alive', async () => {
    const engine = fakeEngine({ busy: true })
    setEngine(engine)
    const { look, ask, answer, sent } = connect()
    const first = look()
    const second = ask('update_project', { name: 'Later' })
    expect(sent).toContainEqual({ type: 'progress', id: second, value: 0, label: 'Waiting for the request before this one' })
    await vi.waitFor(() =>
      expect(sent).toContainEqual({ type: 'progress', id: first, value: 0, label: 'Waiting until the editor has finished rendering' }),
    )
    expect(useConnect.getState().actions.map((a) => a.state)).toEqual(['waiting', 'running'])
    ;(engine as { busy: boolean }).busy = false
    expect(await answer(first)).toMatchObject({ type: 'result', summary: 'Seen.' })
    await answer(second)
  })

  it('says how far a film is and how long it takes, and stops when the person says so', async () => {
    setEngine(fakeEngine())
    vi.mocked(renderVideo).mockImplementation((_, __, signal, onProgress) => {
      onProgress({ phase: 'rendering', done: 0.42, frame: 42, frames: 100, remaining: 130 })
      return new Promise((_, fail) => signal.addEventListener('abort', () => fail(signal.reason)))
    })
    const { film, answer, sent } = connect()
    const id = film()
    await vi.waitFor(() =>
      expect(useConnect.getState().actions[0]).toMatchObject({ progress: 0.42, detail: 'Rendering, about 2 min left' }),
    )
    expect(sent).toContainEqual({ type: 'progress', id, value: 0.42, label: 'rendering, about 2 min left' })
    useConnect.getState().actions[0].stop()
    expect(await answer(id)).toMatchObject({ type: 'error', message: expect.stringContaining('The person stopped this') })
    expect(useConnect.getState().actions[0]).toMatchObject({ state: 'failed', detail: 'Stopped' })
  })

  it('stops playback before it renders', async () => {
    setEngine(fakeEngine())
    useEditor.getState().setPlaying(true)
    const { look, answer } = connect()
    await answer(look())
    expect(useEditor.getState().playing).toBe(false)
  })

  it('does what needs no picture when the browser cannot draw', async () => {
    setEngine(null)
    engineFailed()
    const { look, ask, answer } = connect()
    expect(await answer(look())).toMatchObject({ type: 'error', message: expect.stringContaining('cannot draw in 3D') })
    expect(await answer(ask('get_project'))).toMatchObject({ type: 'result' })
  })

  it('knows the templates and fonts of the person', async () => {
    const own = createProject({ shots: [{ background: { type: 'color', color: '#123456' } }] })
    await saveOwnTemplate('House style', own, { poster: 0 })
    const font = { id: 'acme', kind: 'font' as const, name: 'Acme.ttf', font: { family: 'Acme' } }
    await keepFonts(createProject({ assets: [font] }).assets)
    const { ask, answer } = connect()
    expect(await answer(ask('list_presets', { kind: 'templates' }))).toMatchObject({
      summary: expect.stringContaining('House style'),
    })
    await answer(ask('apply_template', { template: 'House style' }))
    await answer(ask('add_text', { text: 'Hello', font: 'acme' }))
    const { project } = useEditor.getState()
    expect(project.shots[0].background.color).toBe('#123456')
    expect(project.shots[0].layers[0]).toMatchObject({ font: 'Acme' })
    expect(project.assets.map((a) => a.id)).toEqual(['acme'])
  })

  it('keeps the project as a template without changing it', async () => {
    const { ask, answer } = connect()
    const before = useEditor.getState().project
    expect(await answer(ask('save_template', { name: 'House style' }))).toMatchObject({ type: 'result' })
    expect(vi.mocked(keepTemplate).mock.lastCall?.[0]).toBe('House style')
    expect(useEditor.getState().project).toBe(before)
  })

  it('says what a format and a headline did to the project', async () => {
    const layers = [{ id: 'words', type: 'text' as const, text: 'See your next\n90 days', x: 0.06, y: 0.5, size: 0.08, align: 'left' as const, width: 0.25 }]
    const camera = { yaw: -26, pitch: 13, zoom: 1.22, panX: -0.5, lens: 70 }
    useEditor.getState().replace(createProject({ name: 'Untitled', shots: [{ devices: [{ model: 'macbook-air-13' }], camera, layers }] }))
    const { ask, answer } = connect()
    expect(await answer(ask('update_layer', { layer: 'words', text: 'Know what comes' }))).toMatchObject({
      summary: expect.stringContaining('The project goes by "Know what comes" now. set_canvas name'),
    })
    expect(await answer(ask('set_canvas', { name: 'Marlow' }))).toMatchObject({ summary: expect.not.stringContaining('goes by') })
    // Laid out by hand for a shape in which there is no room beside the device.
    await answer(ask('set_canvas', { format: '9:16' }))
    await answer(ask('update_layer', { layer: 'words', x: 0.3, y: 0.5 }))
    await answer(ask('set_canvas', { format: '16:9' }))
    expect(await answer(ask('set_canvas', { format: '9:16' }))).toMatchObject({
      summary: expect.stringContaining('The device is under "Know what comes" in this format.'),
    })
  })

  it('never moves the view to measure', async () => {
    const engine = fakeEngine()
    setEngine(engine)
    const { ask, answer } = connect()
    await answer(ask('set_camera', { frame: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } }))
    expect(engine.survey).toHaveBeenCalled()
    expect(engine.setView).not.toHaveBeenCalled()
  })
})

describe('looking for the moments of a recording', () => {
  const take = { id: 'take', kind: 'video', name: 'take.mp4', mime: 'video/mp4', width: 1206, height: 2622, duration: 8 } as const
  const area = { id: 'area_1', deviceId: '', x: 0, y: 0.6, w: 1, h: 0.3, hold: 1, at: 2, still: false }

  /** `look` stands in for what reads the pictures. */
  const find = (look: typeof lookThrough) => {
    const shots = [{ devices: [{ screen: { assetId: 'take' } }], duration: 8 }]
    useEditor.getState().replace(createProject({ assets: [take], shots }))
    useEditor.setState({ past: [], future: [] })
    vi.mocked(lookThrough).mockImplementation(look)
    const engine = fakeEngine()
    setEngine(engine)
    const line = connect()
    return { ...line, engine, id: line.ask('auto_motion', { find: true }) }
  }
  const found = ({ shot, device }: Recording, count = 1) => ({
    shot,
    found: Array.from({ length: count }, (_, i) => ({ ...area, id: `area_${i}`, deviceId: device.id, at: 2 + 3 * i })),
    hidden: 0,
  })
  const shot = () => useEditor.getState().project.shots[0]

  it('says how far it is, once for each percent, and films them in one undo step', async () => {
    const { id, sent, answer } = find(async (recording, _, onProgress) => {
      for (const share of [0.1, 0.101, 0.102, 0.5]) onProgress(share)
      return found(recording, 2)
    })
    expect(await answer(id)).toMatchObject({ type: 'result', summary: expect.stringContaining('Found 2 moments in "take.mp4"') })
    const looking = sent.flatMap((m) => (m.type === 'progress' && m.label === 'Looking through the recording' ? [m.value] : []))
    expect(looking).toEqual([0, 0.1, 0.5])
    expect(shot().motion.areas.map((a) => a.at)).toEqual([2, 5])
    expect(shot().motion.areas[0]).not.toHaveProperty('still')
    expect(shot().duration).toBe(8)
    expect(useEditor.getState().past).toHaveLength(1)
  })

  it('changes nothing when there are none, and does not measure for it', async () => {
    const { id, answer, engine } = find(async (recording) => found(recording, 0))
    expect(await answer(id)).toMatchObject({ type: 'result', summary: expect.stringContaining('nothing was changed') })
    expect(engine.survey).not.toHaveBeenCalled()
    expect(useEditor.getState().past).toHaveLength(0)
  })

  it('stops at once when nobody waits for it any more', async () => {
    let looking: AbortSignal | undefined
    const { id, answer, requests } = find((_, signal) => {
      looking = signal
      return new Promise(() => {})
    })
    await vi.waitFor(() => expect(looking).toBeDefined())
    requests.receive({ type: 'cancel', id })
    expect(await answer(id)).toMatchObject({ type: 'error', message: 'Cancelled.' })
    expect(looking!.aborted).toBe(true)
    expect(useEditor.getState().past).toHaveLength(0)
  })

  it('does not film a shot that the person changed meanwhile', async () => {
    const { id, answer } = find(async (recording) => {
      useEditor.getState().commit((p) => void (p.shots[0].duration = 4))
      return found(recording)
    })
    expect(await answer(id)).toMatchObject({ type: 'error', message: expect.stringContaining('was changed while') })
    expect(shot().motion.areas).toHaveLength(0)
  })

  it('says so when the browser cannot read it', async () => {
    const { id, answer } = find(async () => {
      throw new Error('No decoder')
    })
    expect(await answer(id)).toMatchObject({ type: 'error', message: expect.stringContaining('cannot look through "take.mp4"') })
  })
})

describe('songs that come with Packshot', () => {
  it('are played into the project by name, once, and know their beat', async () => {
    vi.mocked(importFile).mockClear()
    vi.mocked(importFile).mockResolvedValue({
      id: 'tram', kind: 'audio', name: 'Night tram', mime: 'audio/wav', src: '', width: 0, height: 0, duration: 23.607, bytes: 1,
    } as Awaited<ReturnType<typeof importFile>>)
    const { ask, answer } = connect()
    expect(await answer(ask('set_soundtrack', { source: 'night tram' }))).toMatchObject({ type: 'result' })
    const { project, past } = useEditor.getState()
    expect(project.soundtrack).toMatchObject({ assetId: 'tram', beat: { tempo: 122, bar: 4 } })
    expect(past).toHaveLength(1)
    await answer(ask('set_soundtrack', { source: 'Night tram', volume: 0.5 }))
    expect(importFile).toHaveBeenCalledTimes(1)
  })
})

describe('undo by the AI tool', () => {
  it('names what it took back', async () => {
    setEngine(fakeEngine())
    const { ask, answer } = connect()
    await answer(ask('set_canvas', { markers: [1, 2] }))
    await answer(ask('set_canvas', { name: 'Spring' }))
    expect(await answer(ask('undo', { steps: 2 }))).toMatchObject({ summary: expect.stringMatching(/^Undid 2 steps: .*markers/) })
    expect(await answer(ask('undo'))).toMatchObject({ summary: 'There is nothing to undo.' })
  })
})

describe('pairing', () => {
  const token = 'a'.repeat(22)

  it('answers only a server that knows the code', async () => {
    const [mine, theirs] = [newNonce(), newNonce()]
    const challenge = async (code: string, nonce = mine) =>
      JSON.stringify({ type: 'challenge', nonce: theirs, proof: await proofOf('server', code, theirs, nonce) })
    expect(await answerTo(await challenge(token), token, mine)).toBe(await proofOf('editor', token, mine, theirs))
    expect(await answerTo(await challenge('b'.repeat(22)), token, mine)).toBeNull()
    // Overheard from an earlier connection.
    expect(await answerTo(await challenge(token, newNonce()), token, mine)).toBeNull()
    expect(await answerTo(JSON.stringify({ type: 'welcome', protocol: 2, client: 'x' }), token, mine)).toBeNull()
    expect(await answerTo(new ArrayBuffer(8), token, mine)).toBeNull()
  })

  it('has a code of its own for a server that stops', () => {
    expect(new Set(Object.values(BRIDGE_CLOSE)).size).toBe(Object.keys(BRIDGE_CLOSE).length)
  })
})
