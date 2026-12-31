import type { MetalOptions } from '../../materials'
import { milky } from '../kit/oxide'

export interface Skin extends MetalOptions {
  /** Strength of the clear oxide on top of the dyed metal. */
  oxide: number
}

/** How one colourway is painted. Colours are what the part looks like in neutral light. */
export interface LaptopFinish {
  id: string
  body: Skin
  /** Metal of the deck when it differs from the shell, for example a brushed keyboard frame. */
  deck?: Skin
  trackpad: { color: string; roughness: number }
  keys: {
    cap: string
    legend: string
    /** Backlight strength behind the legends. */
    glow?: number
    /** Metal ring around the fingerprint reader. */
    ring: string
    /** Floor and walls of the keyboard well. */
    well: string
  }
  feet: { color: string; roughness: number }
  /** Inset of a magnetic charging port. */
  contact: string
}

/**
 * Fine bead blast under a hard anodised skin. Black and midnight are dense
 * enough to look like bare metal. The clear skin mirrors white light over any
 * dye, so these get little of it, or a blue deck under a softbox turns grey.
 */
const dark = (color: string): Skin => ({ color, roughness: 0.38, grain: 0.22, oxide: 0.2 })
const light = (color: string, dye?: number): Skin => ({
  roughness: 0.42,
  grain: 0.22,
  oxide: 0.3,
  ...milky(color, dye),
})

type Metal = Pick<LaptopFinish, 'body' | 'deck' | 'trackpad'>

/** Shell, deck and trackpad in one colour. A light deck lies flat under the lamps, so it is made darker. */
const black = (color: string): Metal => ({ body: dark(color), trackpad: { color, roughness: 0.4 } })
const pastel = (color: string): Metal => {
  const deck = light(color, 0.72)
  return { body: light(color), deck, trackpad: { color: deck.color, roughness: 0.38 } }
}

const brushed = (color: string): Skin => ({ color, roughness: 0.36, brushed: 0.7, grain: 0.05, oxide: 0.3 })

const RUBBER = { color: '#19191a', roughness: 0.62 }
const BLACK_KEYS = { cap: '#0c0d0e', legend: '#e9e9ea', glow: 0.08, ring: '#4a4b4e' }

const PRO: LaptopFinish[] = [
  {
    id: 'space-black',
    ...black('#3b393c'),
    keys: { ...BLACK_KEYS, well: '#101112' },
    feet: RUBBER,
    contact: '#131314',
  },
  {
    id: 'silver',
    ...pastel('#e3e4e5'),
    keys: { ...BLACK_KEYS, well: '#101112' },
    feet: RUBBER,
    contact: '#1b1b1d',
  },
]

const air = (id: string, color: string, metal = pastel(color)): LaptopFinish => ({
  id,
  ...metal,
  keys: { ...BLACK_KEYS, cap: '#14181f', well: color },
  feet: { color: '#1d2027', roughness: 0.62 },
  contact: color,
})

/** Light caps catch the full key light, so they are painted darker than they look in a picture. */
const neo = (id: string, color: string, cap: string, foot: string): LaptopFinish => ({
  id,
  ...pastel(color),
  keys: { cap, legend: '#484848', ring: color, well: color },
  feet: { color: foot, roughness: 0.6 },
  contact: color,
})

const ultrabook = (id: string, color: string, deck: string): LaptopFinish => ({
  id,
  body: light(color),
  deck: brushed(deck),
  trackpad: { color: deck, roughness: 0.34 },
  keys: { ...BLACK_KEYS, cap: '#17181a', well: '#141517' },
  feet: RUBBER,
  contact: '#131314',
})

export const LAPTOP_FINISHES: Record<string, LaptopFinish[]> = {
  'macbook-pro-14': PRO,
  'macbook-pro-16': PRO,
  'macbook-air-13': [
    air('sky-blue', '#c8d8e0'),
    air('silver', '#e3e4e6'),
    air('starlight', '#f0e4d3'),
    air('midnight', '#323e52', black('#323e52')),
  ],
  'macbook-neo': [
    neo('citrus', '#dfdc8c', '#cfcda0', '#f5f381'),
    neo('silver', '#dcdde0', '#c6c7ca', '#d2d4d7'),
    neo('blush', '#e6d0cf', '#d4c1c0', '#f6cccb'),
    neo('indigo', '#576278', '#707a97', '#636d89'),
  ],
  'ultrabook-14': [
    ultrabook('graphite', '#6d7075', '#64676c'),
    ultrabook('frost', '#dfe1e3', '#d3d5d8'),
    ultrabook('moss', '#6f7a6c', '#667163'),
  ],
}
