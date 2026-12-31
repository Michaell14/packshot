import type { ScreenSettings } from '@packshot/core'
import { create } from 'zustand'

export type Crop = ScreenSettings['crop']

interface IntakeState {
  /** Screen being cropped, with an optional starting frame. */
  cropping: { deviceId: string; screen?: 'screen' | 'screen2'; start?: Crop } | null
  /** Live picture of the window or tab being recorded. */
  stream: MediaStream | null
  /** A finished recording, waiting to be trimmed. */
  take: Blob | null
}

/** Dialogs that `Intake` shows on behalf of the rest of the editor. */
export const useIntake = create<IntakeState>()(() => ({ cropping: null, stream: null, take: null }))
