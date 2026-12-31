import { type Asset, changeSong, secondsIn, withSong } from '@packshot/core'
import { LoaderCircle, Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { importFile, pickFiles } from '@/lib/media'
import { report } from '@/lib/notices'
import { useEditor } from '@/store/store'
import { Button } from '@/ui'
import { addAsset } from '../subject/edit'
import { songFile } from './files'
import { type Song, SONGS } from './scores'
import s from './songs.module.css'

type Playing = { song: Song; at: 'loading' | 'playing' } | null

/** Lets one piece at a time be heard, over and over as it would be in a film. */
function usePlayer() {
  const [now, setNow] = useState<Playing>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const wanted = useRef<Song>(null)

  const stop = () => {
    wanted.current = null
    if (audio.current?.src) {
      audio.current.pause()
      URL.revokeObjectURL(audio.current.src)
      audio.current.removeAttribute('src')
    }
    setNow(null)
  }
  useEffect(() => stop, [])

  const toggle = async (song: Song) => {
    const same = wanted.current === song
    stop()
    if (same) return
    wanted.current = song
    useEditor.getState().setPlaying(false)
    setNow({ song, at: 'loading' })
    // Made while the click still counts, because a browser plays nothing that nobody asked for. Safari wants to be asked
    // for a sound in this very moment, although there is none yet.
    const player = (audio.current ??= new Audio())
    player.loop = true
    player.load()
    try {
      const file = await songFile(song)
      if (wanted.current !== song) return
      player.src = URL.createObjectURL(file)
      await player.play()
      if (wanted.current === song) setNow({ song, at: 'playing' })
    } catch (error) {
      if (wanted.current !== song) return
      stop()
      report(error, `${song.name} could not be played.`)
    }
  }
  return { now, toggle }
}

const clock = (seconds: number) => `0:${String(Math.round(seconds)).padStart(2, '0')}`

/** Music to choose from, and the way to one's own. `onDone` is called when there is some. */
export function Songs({ onDone }: { onDone(): void }) {
  const { now, toggle } = usePlayer()
  // One after another while the list is read, so that the one pressed is mostly there already.
  useEffect(() => {
    let open = true
    void (async () => {
      for (const song of SONGS) if (open) await songFile(song).catch(() => {})
    })()
    return () => {
      open = false
    }
  }, [])
  const [adding, setAdding] = useState(false)

  const use = (asset: Asset | undefined, song?: Song) => {
    if (!asset) return
    useEditor.getState().commit((p) => {
      addAsset(p, asset)
      p.soundtrack = song ? withSong(p.soundtrack, asset.id, song) : changeSong(p.soundtrack, asset.id)
    })
    onDone()
  }
  const add = async (song: Song) => {
    const { id } = useEditor.getState().project
    setAdding(true)
    try {
      const asset = await importFile(await songFile(song), song.name)
      if (useEditor.getState().project.id === id) use(asset, song)
    } catch (error) {
      report(error, `${song.name} could not be added.`)
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className={s.songs}>
      <ul aria-label="Music that comes with Packshot">
        {SONGS.map((song, i) => {
          const at = now?.song === song ? now.at : null
          return (
            <li key={song.name} data-playing={at === 'playing' || undefined}>
              <button
                type="button"
                className={s.listen}
                aria-label={at ? `Stop ${song.name}` : `Listen to ${song.name}`}
                autoFocus={!i}
                onClick={() => void toggle(song)}
              >
                {at === 'loading' ? <LoaderCircle size={14} className={s.turning} /> : at ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button type="button" className={s.song} disabled={adding} onClick={() => void add(song)}>
                <span>{song.name}</span>
                <small>{song.mood}</small>
                <time>{clock(secondsIn(song))}</time>
              </button>
            </li>
          )
        })}
      </ul>
      <p>Made for Packshot, free to use anywhere.</p>
      <Button disabled={adding} onClick={() => void pickFiles('audio').then(([asset]) => use(asset))}>
        Choose a file
      </Button>
      <p>An MP3, WAV or M4A you may use.</p>
    </div>
  )
}
