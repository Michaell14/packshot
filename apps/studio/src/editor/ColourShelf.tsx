import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { MOST_COLOURS, toggleColour, useSavedColours } from '@/lib/brand'
import { useEditor } from '@/store/store'
import { IconButton, Swatches } from '@/ui'
import { projectColours, useScreenColours } from './studio/palette'

/** What every colour picker offers first: the colours of the project, of the screenshot, and the ones people saved. */
export function ColourShelf({ value, onPick }: { value: string; onPick(hex: string): void }) {
  // As they were when the picker opened. The one being changed is among them and would move everything around it.
  const [ofProject] = useState(() => {
    const { project, shotId } = useEditor.getState()
    return projectColours(project, shotId)
  })
  const ofScreen = useScreenColours()
  const saved = useSavedColours((x) => x.colours)
  const has = saved.includes(value)
  const full = !has && saved.length >= MOST_COLOURS
  const shared = { value, onPick }
  return (
    <>
      {ofProject.length > 0 && (
        <Swatches label="Colours of the project" title="In this project" colors={ofProject} {...shared} />
      )}
      {ofScreen?.length !== 0 && (
        <Swatches
          label="Colours from your screenshot"
          title="From your screenshot"
          from="from your screenshot"
          colors={ofScreen}
          {...shared}
        />
      )}
      <Swatches
        label="Saved colours"
        title="Saved"
        // The room for a first row is there from the start, or saving a colour would move the button away.
        colors={saved.length ? saved : null}
        action={
          <IconButton
            label={has ? 'Remove from saved' : full ? 'Remove one first' : 'Save this colour'}
            disabled={full}
            onClick={() => toggleColour(value)}
          >
            {has ? <Minus size={14} /> : <Plus size={14} />}
          </IconButton>
        }
        {...shared}
      />
    </>
  )
}
