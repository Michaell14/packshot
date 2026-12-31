declare module 'gifenc' {
  export type Palette = [r: number, g: number, b: number][]

  export interface FrameOptions {
    palette?: Palette
    transparent?: boolean
    transparentIndex?: number
    /** Milliseconds. */
    delay?: number
    /** 0 repeats forever. */
    repeat?: number
    dispose?: number
  }

  export interface Encoder {
    writeFrame(index: Uint8Array, width: number, height: number, options?: FrameOptions): void
    finish(): void
    bytes(): Uint8Array<ArrayBuffer>
    readonly stream: { reset(): void }
  }

  export function GIFEncoder(options?: { auto?: boolean }): Encoder
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    colors: number,
    options?: { format?: 'rgb565' | 'rgb444' | 'rgba4444' },
  ): Palette
}
