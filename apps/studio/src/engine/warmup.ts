import * as THREE from 'three'
import { allDevices } from './lighting/casters'
import { geometry, spare, unseen } from './pipeline/fullscreen'

/** Milliseconds between two looks at the compiler, for those who wait. */
const LOOK = 10
/** Milliseconds of a frame to spend on asking the driver about programs that are ready. */
const SHARE = 6

type Program = THREE.WebGLProgram & { isReady(): boolean }

/** Programs that were waited for already. */
const compiled = new WeakSet<Program>()

/**
 * Three has a material of its own for shadow maps, and picks its program before it has looked at the lights. All it
 * knows by then is that one of them casts a shadow. Here it finds the same without having to wait for it.
 */
const caster = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }))
class Lamp extends THREE.Light {
  override castShadow = true
}
const shade = new THREE.Scene().add(new Lamp())

/** What a camera sees of a scene, for a compiler that otherwise takes in all of it. */
class Shown extends THREE.Object3D {
  constructor(
    private scene: THREE.Scene,
    private camera: THREE.Camera,
  ) {
    super()
  }

  override traverse(callback: (o: THREE.Object3D) => void) {
    this.scene.traverseVisible((o) => o.layers.test(this.camera.layers) && callback(o))
  }

  /** Lights are looked for with this one, and come with the scene already. */
  override traverseVisible() {}
}

/**
 * Has the shaders of a scene compiled before anything is drawn with them.
 *
 * A draw waits for its own program and stops the page while it does, so a new
 * device would freeze it once per material. Handed over together the driver
 * compiles them side by side and out of the way. The first picture asks for
 * nothing but what it draws. The rest follows in the first pause, before
 * somebody gets to use it.
 */
export class Warmup {
  private waiting: Program[]
  /** For browsers that cannot say whether a program is ready: a mark behind all of them. */
  private fence: WebGLSync | null = null
  private gl: WebGL2RenderingContext
  private whole = false

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.Camera,
  ) {
    renderer.compile(new Shown(scene, camera), camera, scene)
    renderer.compile(caster, camera, shade)
    for (const material of unseen) renderer.compile(new THREE.Mesh(geometry, material), allDevices, scene)
    unseen.clear()
    this.waiting = (renderer.info.programs as Program[]).filter((p) => !compiled.has(p))
    this.gl = renderer.getContext() as WebGL2RenderingContext
    if (!this.waiting.length || renderer.extensions.has('KHR_parallel_shader_compile')) return
    this.fence = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    this.gl.flush()
  }

  /** Whether all of it can be drawn without a pause. Ask once per frame, as every look takes in some programs. */
  get done(): boolean {
    const { gl, fence } = this
    if (fence) {
      if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return false
      gl.deleteSync(fence)
      this.fence = null
    }
    // A device that was taken away took its programs along.
    this.waiting = this.waiting.filter((p) => p.usedTimes > 0)
    const start = performance.now()
    while (this.waiting.length && performance.now() - start < SHARE) {
      const next = this.waiting.findIndex((p) => p.isReady())
      if (next < 0) break
      const [program] = this.waiting.splice(next, 1)
      // A draw would do the same for all of them at once, and some browsers only wait for the compiler here.
      program.getUniforms()
      compiled.add(program)
    }
    return !this.waiting.length
  }

  /** Has one more thing compiled that the picture did without. False once there is nothing left. */
  another(): boolean {
    const { renderer, scene } = this
    const [pass] = spare
    if (pass) {
      spare.delete(pass)
      renderer.compile(new THREE.Mesh(geometry, pass), allDevices, scene)
    } else if (this.whole) return false
    else renderer.compile(scene, this.camera)
    this.whole ||= !pass
    return true
  }

  async finished() {
    while (!this.done) await new Promise((ok) => setTimeout(ok, LOOK))
  }
}
