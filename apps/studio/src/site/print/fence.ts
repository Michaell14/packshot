/**
 * Resolves within a millisecond or two of the moment the GPU is done, and leaves the page free until then. Reading a
 * pixel would tell the same and stop everything on a slow machine for a second.
 */
export async function finished(gl: WebGL2RenderingContext) {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  gl.flush()
  const { port1, port2 } = new MessageChannel()
  const turn = () => new Promise<void>((resolve) => ((port1.onmessage = () => resolve()), port2.postMessage(0)))
  do await turn()
  while (fence && !gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED)
  port1.close()
  gl.deleteSync(fence)
}

const frame = () => new Promise<number>(requestAnimationFrame)

/**
 * Resolves in the first frame after the GPU has done everything it was given.
 * Without it a slow machine takes orders much faster than it carries them out,
 * and the page hangs at the end of a long queue. Returns the frames it took.
 */
export async function caughtUp(gl: WebGL2RenderingContext): Promise<number> {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  gl.flush()
  let frames = 0
  do {
    await frame()
    frames++
  } while (fence && !gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED)
  gl.deleteSync(fence)
  return frames
}
