import { useEditor } from '@/store/store'
import { followRow } from '../keep-place'
import { addDevice } from './edit'

/** What a shot without a device is offered. The plus has all of them. */
export const FIRST_DEVICES = [
  { name: 'Phone', model: 'iphone-17-pro' },
  { name: 'Tablet', model: 'ipad-pro-11' },
  { name: 'Laptop', model: 'macbook-pro-14' },
  { name: 'Watch', model: 'apple-watch-ultra-3' },
] as const

export const addFirst = (model: string) =>
  followRow('device', () => useEditor.getState().selection.deviceId, () => addDevice(model))
