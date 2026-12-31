import * as THREE from 'three'
import { Fullscreen, makeTarget } from '../pipeline/fullscreen'
import { readBytes } from './pixels'

/**
 * Converts frames to BT.709 video range on the GPU. Browsers hand canvas
 * pictures to the encoder in full range, which many players show with crushed
 * blacks, and they halve colour resolution carelessly.
 *
 * Planes are packed four bytes to a texel: Y first, then two rows of U and
 * two of V side by side. Alpha takes a second pass.
 */
const PACK = /* glsl */ `
uniform sampler2D tFrame;
uniform ivec2 uSize;
uniform int uStride;
uniform int uRows;
uniform bool uAlpha;
uniform bool uAlphaPass;

vec4 at(int x, int y) {
  ivec2 p = clamp(ivec2(x, y), ivec2(0), uSize - 1);
  return texelFetch(tFrame, ivec2(p.x, uSize.y - 1 - p.y), 0);
}

vec3 straight(vec4 c) {
  return clamp(uAlpha ? (c.a > 0.0 ? c.rgb / c.a : vec3(0.0)) : c.rgb, 0.0, 1.0);
}

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float luma(int x, int y) {
  vec4 c = at(x, y);
  // Colour continues past the edge of the subject, or compression would draw a dark rim around it.
  if (uAlpha && c.a <= 0.0) {
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) c += at(x + i, y + j);
  }
  return (16.0 + 219.0 * dot(straight(c), LUMA)) / 255.0;
}

float chroma(int x, int y, bool red) {
  // Samples sit on the even columns, halfway between two rows.
  vec4 c = vec4(0.0);
  for (int j = 0; j < 2; j++) {
    c += at(x * 2 - 1, y * 2 + j) + 2.0 * at(x * 2, y * 2 + j) + at(x * 2 + 1, y * 2 + j);
  }
  vec3 rgb = straight(uAlpha ? c : c / 8.0);
  float l = dot(rgb, LUMA);
  return (128.0 + 224.0 * (red ? (rgb.r - l) / 1.5748 : (rgb.b - l) / 1.8556)) / 255.0;
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 bytes;
  if (uAlphaPass) {
    for (int i = 0; i < 4; i++) bytes[i] = at(t.x * 4 + i, t.y).a;
  } else if (t.y < uSize.y) {
    for (int i = 0; i < 4; i++) bytes[i] = luma(t.x * 4 + i, t.y);
  } else {
    int row = t.y - uSize.y;
    bool red = row >= uRows;
    if (red) row -= uRows;
    int width = uStride / 2;
    bool right = t.x >= width;
    int x = (right ? t.x - width : t.x) * 4;
    for (int i = 0; i < 4; i++) bytes[i] = chroma(x + i, row * 2 + (right ? 1 : 0), red);
  }
  outColor = bytes;
}
`

/** The colours the frames are in. */
export const VIDEO_COLOUR: VideoColorSpaceInit = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }

/** Turns rendered frames into frames a video encoder takes as they are. */
export class YuvReader {
  private stride: number
  private rows: number
  private target: THREE.WebGLRenderTarget
  private pass: Fullscreen<Record<string, THREE.IUniform>>

  /** Sides must be even. */
  constructor(
    private renderer: THREE.WebGLRenderer,
    private width: number,
    private height: number,
    private alpha: boolean,
  ) {
    this.stride = Math.ceil(width / 8) * 8
    this.rows = Math.ceil(height / 4)
    this.target = makeTarget(this.stride / 4, height + this.rows * 2, { type: THREE.UnsignedByteType })
    this.pass = new Fullscreen(PACK, {
      tFrame: { value: null },
      uSize: { value: new THREE.Vector2(width, height) },
      uStride: { value: this.stride / 4 },
      uRows: { value: this.rows },
      uAlpha: { value: alpha },
      uAlphaPass: { value: false },
    })
  }

  /** `timestamp` and `duration` are in seconds. Close the frame after use. */
  async read(source: THREE.Texture, timestamp: number, duration: number): Promise<VideoFrame> {
    const { renderer, width, height, stride, rows, target, pass, alpha } = this
    const color = stride * (height + rows * 2)
    const data = new Uint8Array(color + (alpha ? stride * height : 0))
    pass.uniforms.tFrame.value = source
    pass.uniforms.uAlphaPass.value = false
    pass.render(renderer, target)
    await readBytes(renderer, target, height + rows * 2, data)
    if (alpha) {
      pass.uniforms.uAlphaPass.value = true
      pass.render(renderer, target)
      await readBytes(renderer, target, height, data.subarray(color))
    }
    const layout = [
      { offset: 0, stride },
      { offset: stride * height, stride: stride / 2 },
      { offset: stride * (height + rows), stride: stride / 2 },
    ]
    if (alpha) layout.push({ offset: color, stride })
    return new VideoFrame(data, {
      format: alpha ? 'I420A' : 'I420',
      codedWidth: width,
      codedHeight: height,
      timestamp: Math.round(timestamp * 1e6),
      duration: Math.round(duration * 1e6),
      layout,
      colorSpace: VIDEO_COLOUR,
    })
  }

  dispose() {
    this.target.dispose()
    this.pass.dispose()
  }
}
