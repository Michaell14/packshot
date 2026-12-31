import type { DeviceBuilder } from '../contracts'
import { buildBrowser } from './flat/browser'
import { buildCard } from './flat/card'
import { buildSlab } from './flat/slab'
import { buildTv } from './flat/tv'

const builders: Record<string, DeviceBuilder> = { browser: buildBrowser, card: buildCard, tv: buildTv }

/** Presentation surfaces. Anything without a builder of its own is a slab cut to `info.size`. */
export const build: DeviceBuilder = (ctx, finish) => (builders[ctx.info.id] ?? buildSlab)(ctx, finish)
