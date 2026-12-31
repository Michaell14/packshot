export interface PhoneFinish {
  frame: string
  back: string
  /** Antenna plastic. */
  band: string
  /** Glass deck, where it differs from the back. */
  deck?: string
  /** Lens rings, where they differ from the frame. */
  trim?: string
}

type Finishes = Record<string, PhoneFinish>

const PRO_18: Finishes = {
  black: { frame: '#313133', back: '#2b2b2d', band: '#29292b' },
  silver: { frame: '#f5f5f4', back: '#e9e9e8', band: '#bcbcbb' },
  glacier: { frame: '#e2edfa', back: '#cad8ec', band: '#a3b1cb' },
  burgundy: { frame: '#64182d', back: '#551c2b', band: '#582737' },
}

const PRO_17: Finishes = {
  silver: { frame: '#f5f4f3', back: '#ebebea', band: '#bcbbb9' },
  'cosmic-orange': { frame: '#fb8c36', back: '#f58540', band: '#ea935c' },
  'deep-blue': { frame: '#3a4978', back: '#374571', band: '#3a4769' },
}

/**
 * Colours of every finish, keyed by the ids in the catalogue. Set so that the
 * back matches the swatch in the catalogue when it faces the camera under the
 * softbox rig. These are what a surface reflects, so they sit a little above it.
 */
export const PHONE_FINISHES: Record<string, Finishes> = {
  'iphone-18-pro': PRO_18,
  'iphone-18-pro-max': PRO_18,
  'iphone-17-pro': PRO_17,
  'iphone-17-pro-max': PRO_17,
  'iphone-17': {
    black: { frame: '#58595c', back: '#3e4142', band: '#4a4c4e', deck: '#2c2e30' },
    white: { frame: '#e6e5e3', back: '#f5f4f3', band: '#d6d5d3', deck: '#dcdbd9' },
    'mist-blue': { frame: '#a9bcd8', back: '#b0c4e4', band: '#b6c3d6', deck: '#7f97ba' },
    sage: { frame: '#aebd96', back: '#c1cda4', band: '#bdc7aa', deck: '#83966a' },
    lavender: { frame: '#d2c7de', back: '#e2d3ed', band: '#d3c9dc', deck: '#bfadcc' },
  },
  'iphone-air': {
    'space-black': { frame: '#4b4c50', back: '#1f2022', band: '#3b3c3f', deck: '#1a1b1d' },
    'cloud-white': { frame: '#e8e7e4', back: '#f5f5f4', band: '#cfcfcd', deck: '#eaeae9' },
    'light-gold': { frame: '#e9dcc3', back: '#f5efdf', band: '#d9cfb8', deck: '#eae3d3' },
    'sky-blue': { frame: '#cbdceb', back: '#e0edf6', band: '#bfcbd6', deck: '#d3e0ea' },
  },
  'galaxy-s26-ultra': {
    'cobalt-violet': { frame: '#797c9f', back: '#4a4a66', band: '#54577a', trim: '#8d90ae' },
    'sky-blue': { frame: '#c5d2e0', back: '#c8d9e6', band: '#aebbc9', trim: '#b9c4cf' },
    black: { frame: '#54575d', back: '#272a2f', band: '#3c3f45', trim: '#6a6d73' },
    white: { frame: '#dcdde0', back: '#f4f5f6', band: '#bfc0c4', trim: '#c6c7ca' },
    'silver-shadow': { frame: '#bfc0c4', back: '#a4a5a8', band: '#9b9ca0', trim: '#b0b1b5' },
    'pink-gold': { frame: '#ecd8cb', back: '#ecdbce', band: '#cdbcb1', trim: '#d3bfb1' },
  },
  'pixel-10-pro': {
    moonstone: { frame: '#c2c7d3', back: '#808493', band: '#9197a6', deck: '#aab0bf' },
    jade: { frame: '#f0e4ca', back: '#dae5c8', band: '#cdc5ae', deck: '#e0d5bf' },
    porcelain: { frame: '#f3e7d7', back: '#f1ede6', band: '#d5cabb', deck: '#ecdfcd' },
    obsidian: { frame: '#73777a', back: '#222323', band: '#4c4f51', deck: '#6d6f73' },
  },
}
