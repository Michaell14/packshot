import type { Canvas } from '@packshot/core'
import type { ReactNode } from 'react'
import type { Bitrate, StillFormat, VideoFormat } from '@/engine/export'
import { Field, Scrub, Segmented, Select, Toggle, unit } from '@/ui'
import { percent } from '../controls'
import s from './export.module.css'
import { type FilmPlan, isCoded, NAMES, type StillSupport } from './plan'
import { fpsOptions, type ImageSettings, largestWidth, setVideo, sizeLabel, type VideoSettings, videoFps } from './settings'

const pixels = unit(' px', { whole: true })

export const Note = ({ children }: { children: ReactNode }) => (
  <p className={s.note} role="status">
    {children}
  </p>
)

interface ImageChoicesProps {
  canvas: Canvas
  shots: number
  settings: ImageSettings
  support: StillSupport
  /** Every picture has a size of its own, so there is none to choose. */
  sized: boolean
  onChange(change: Partial<ImageSettings>): void
}

export function ImageChoices({ canvas, shots, settings, support, sized, onChange }: ImageChoicesProps) {
  const { scope, format, scale, width, detail, quality, transparent } = settings
  const widest = largestWidth(canvas)
  const scales = (['1', '2', '3', '4'] as const).filter((k) => k === '1' || canvas.width * Number(k) <= widest)
  const formats: StillFormat[] = ['png', 'jpeg']
  if (support.webp !== false) formats.push('webp')
  if (support.avif) formats.push('avif')
  return (
    <>
      {shots > 1 && (
        <Field label="Shots">
          <Segmented
            label="Shots"
            value={scope}
            onChange={(v) => onChange({ scope: v })}
            options={[
              { value: 'shot', label: 'This frame' },
              { value: 'all', label: `All ${shots}` },
            ]}
          />
        </Field>
      )}
      <Field label="Format">
        <Segmented
          label="Format"
          value={format}
          onChange={(v) => onChange({ format: v })}
          options={formats.map((f) => ({ value: f, label: NAMES[f] }))}
        />
      </Field>
      {format !== 'png' && (
        <Scrub
          label="Quality"
          value={quality}
          onChange={(v) => onChange({ quality: v })}
          min={0.4}
          max={1}
          reset={0.92}
          format={percent}
        />
      )}
      {!sized && (
        <Field label="Size">
          <Segmented
            label="Size"
            value={scale}
            onChange={(v) => onChange({ scale: v })}
            options={[...scales.map((k) => ({ value: k, label: `${k}×` })), { value: 'custom' as const, label: 'Custom' }]}
          />
        </Field>
      )}
      {!sized && scale === 'custom' && (
        <Scrub
          label="Width"
          value={Math.min(width, widest)}
          onChange={(v) => onChange({ width: v })}
          min={320}
          max={Math.min(widest, 8192)}
          hardMin={16}
          hardMax={widest}
          step={1}
          curve={2}
          reset={canvas.width}
          format={pixels}
        />
      )}
      <Field label="Detail">
        <Segmented
          label="Detail"
          value={detail}
          onChange={(v) => onChange({ detail: v })}
          options={[
            { value: 'draft', label: 'Draft' },
            { value: 'high', label: 'High' },
            { value: 'ultra', label: 'Ultra' },
          ]}
        />
      </Field>
      {format !== 'jpeg' && (
        <Toggle label="Transparent background" checked={transparent} onChange={(v) => onChange({ transparent: v })} />
      )}
    </>
  )
}

interface VideoChoicesProps {
  canvas: Canvas
  settings: VideoSettings
  plan: FilmPlan
}

export function VideoChoices({ canvas, settings, plan }: VideoChoicesProps) {
  const { size, gifSize, bitrate, samples, transparent, sound } = settings
  const { format, codec, codecs, works, hasSound } = plan
  const coded = isCoded(format)
  return (
    <>
      <Field label="Format">
        <Segmented<VideoFormat>
          label="Format"
          value={format}
          onChange={(v) => setVideo({ format: v })}
          options={[
            { value: 'mp4', label: 'MP4' },
            { value: 'webm', label: 'WebM' },
            { value: 'gif', label: 'GIF' },
            { value: 'png', label: 'PNGs', title: 'PNG sequence in a zip' },
          ]}
        />
      </Field>
      <Field label="Size">
        {format === 'gif' ? (
          <Segmented
            label="Size"
            value={gifSize}
            onChange={(v) => setVideo({ gifSize: v })}
            options={(['480', '640', '960', '1280'] as const).map((v) => ({ value: v, label: v }))}
          />
        ) : (
          <Segmented
            label="Size"
            value={size}
            onChange={(v) => setVideo({ size: v })}
            options={(['720', '1080', '1440', '2160'] as const).map((v) => ({ value: v, label: sizeLabel(canvas, v) }))}
          />
        )}
      </Field>
      <Field label="Frame rate">
        <Segmented
          label="Frame rate"
          value={videoFps(canvas, settings)}
          onChange={(v) => setVideo(format === 'gif' ? { gifFps: v } : { fps: v })}
          options={fpsOptions(format).map((v) => ({ value: v, label: v }))}
        />
      </Field>
      {coded && (
        <>
          <Field label="Quality">
            <Segmented<Bitrate>
              label="Quality"
              value={bitrate}
              onChange={(v) => setVideo({ bitrate: v })}
              options={[
                { value: 'compact', label: 'Compact' },
                { value: 'high', label: 'High' },
                { value: 'master', label: 'Master' },
              ]}
            />
          </Field>
          <Field label="Codec">
            <Select
              label="Codec"
              value={codec}
              onChange={(v) => setVideo({ codec: v })}
              options={codecs.map((c) => ({
                value: c,
                label: works && !works.includes(c) ? `${NAMES[c]} (not available here)` : NAMES[c],
              }))}
            />
          </Field>
        </>
      )}
      <Field label="Motion blur">
        <Select
          label="Motion blur"
          value={samples}
          onChange={(v) => setVideo({ samples: v })}
          options={[
            { value: '1', label: 'Off, fastest' },
            { value: '8', label: '8 samples' },
            { value: '16', label: '16 samples' },
            { value: '32', label: '32 samples' },
            { value: '64', label: '64 samples, slowest' },
          ]}
        />
      </Field>
      {hasSound && coded && <Toggle label="Sound" checked={sound} onChange={(v) => setVideo({ sound: v })} />}
      {format !== 'mp4' && (
        <Toggle label="Transparent background" checked={transparent} onChange={(v) => setVideo({ transparent: v })} />
      )}
    </>
  )
}
