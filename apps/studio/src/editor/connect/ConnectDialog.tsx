import { readPairing } from '@packshot/core'
import { type FormEvent, useState } from 'react'
import { storage } from '@/lib/storage'
import { useEditor } from '@/store/store'
import { Button, Dialog, Segmented, TextInput } from '@/ui'
import { Copyable } from './Copyable'
import s from './connect.module.css'
import { allowOffer, connect, disconnect, settle, useConnect, takeBack } from './session'
import { BUILD_FIRST, EXAMPLE, HOW_TO_BUILD, SETUPS, type ToolId } from './setup'

/** Everything up to the connection. From then on the latest actions are shown beside the picture. */
export function ConnectDialog() {
  const status = useConnect((x) => x.status)
  const offer = useConnect((x) => x.offer)
  const moved = useConnect((x) => x.moved)
  const close = () => {
    settle()
    useEditor.getState().open(null)
  }
  const [step, content] = offer
    ? ['offer', <Offer onDecline={close} />]
    : moved
      ? ['moved', <Moved name={moved.tab.name} />]
      : status === 'connecting'
        ? ['connecting', <Connecting />]
        : ['guide', <Guide />]
  return (
    <Dialog open onClose={close} title="Connect AI" width={520} description="Let an AI tool on this computer direct the editor.">
      {/* The button that led to a step is gone, so focus moves to what it brought about. */}
      <div key={step} className={s.step} tabIndex={-1} ref={focus}>
        {content}
      </div>
    </Dialog>
  )
}

const focus = (el: HTMLElement | null) => el?.focus({ preventScroll: true })

/* ----------------------------------------------------------------- offer */

/** Shown when a pairing link was opened. Nothing has connected yet. */
function Offer({ onDecline }: { onDecline(): void }) {
  const other = useConnect((x) => x.other)
  return (
    <div className={s.offer}>
      <h3>{other ? `Let an AI tool direct "${other.name}"?` : 'Let an AI tool direct this editor?'}</h3>
      <p>
        It can change {other ? 'the project that is open in your other tab' : 'this project'}, open your other projects,
        look at previews and save exports to its working folder. What it looks at goes to the AI model you use. You see
        every change as it happens and can undo it.
      </p>
      <p>Only allow this if you just asked your AI tool to connect.</p>
      <div className={s.buttons}>
        <Button onClick={onDecline}>Not now</Button>
        {other && <Button onClick={() => allowOffer({ here: true })}>Use this tab</Button>}
        <Button variant="solid" onClick={() => allowOffer()}>
          Allow
        </Button>
      </div>
    </div>
  )
}

function Connecting() {
  return (
    <div className={s.live}>
      <div className={s.state}>
        <i className={s.dot} data-busy />
        <strong role="status">Connecting to your AI tool</strong>
        <Button onClick={disconnect}>Cancel</Button>
      </div>
      <p className={s.quiet}>If your browser asks whether this page may access other apps on this device, or your local network, allow it.</p>
    </div>
  )
}

/* ----------------------------------------------------------------- moved */

/** Milliseconds after which a tab that should have closed is still there because the browser keeps it. */
const STAYS = 400

/** The other tab has the connection now, and this one has nothing left to do. */
function Moved({ name }: { name: string }) {
  const client = useConnect((x) => x.client)
  const [stays, setStays] = useState(false)
  const leave = () => {
    window.close()
    setTimeout(() => setStays(true), STAYS)
  }
  return (
    <div className={s.offer}>
      <h3 role="status">{`${client} is connected to "${name}"`}</h3>
      <p>
        {stays
          ? 'Your browser leaves closing this tab to you. The project is in the other one.'
          : 'Go to that tab to watch it work. This one is not needed any more.'}
      </p>
      <div className={s.buttons}>
        <Button onClick={takeBack}>Use this tab</Button>
        <Button variant="solid" disabled={stays} onClick={leave}>
          Close this tab
        </Button>
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- guide */

function Guide() {
  const problem = useConnect((x) => x.problem)
  const again = useConnect((x) => x.again)
  const [tool, setTool] = useState<ToolId>(() => {
    const saved = storage.get('ai-tool')
    return SETUPS.find((x) => x.id === saved)?.id ?? 'claude-code'
  })
  const setup = SETUPS.find((x) => x.id === tool)!
  const choose = (id: ToolId) => {
    setTool(id)
    storage.set('ai-tool', id)
  }
  return (
    <>
      <p className={s.lead}>
        Your AI tool can place screenshots, move the camera and export while you watch. It runs on your computer and
        talks to this tab.
      </p>
      {problem && (
        <div className={s.problem} role="alert">
          <p>{problem}</p>
          {again && <Button onClick={() => connect(again)}>Try again</Button>}
        </div>
      )}
      <ol className={s.steps}>
        <li>
          <h3>Add Packshot to your tool</h3>
          <Segmented
            label="AI tool"
            value={tool}
            onChange={choose}
            options={SETUPS.map((x) => ({ value: x.id, label: x.name }))}
          />
          {BUILD_FIRST && (
            <p>
              The server is not on npm yet.{' '}
              {HOW_TO_BUILD ? (
                <a href={HOW_TO_BUILD} target="_blank" rel="noreferrer">
                  Build it once
                </a>
              ) : (
                'Build it once in your copy of Packshot, as packages/mcp/README.md says there'
              )}
              , then put the path of your copy in place of /path/to/packshot.
            </p>
          )}
          <Copyable text={setup.config} label="Copy setup" code />
          <p>{setup.hint}</p>
        </li>
        <li>
          <h3>Ask it for a shot</h3>
          <Copyable text={EXAMPLE} label="Copy example" />
        </li>
        <li>
          <h3>Open the link it gives you</h3>
          <PasteLink />
        </li>
      </ol>
    </>
  )
}

/** For people who have the editor open already and do not want another tab. */
function PasteLink() {
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const pairing = readPairing(text)
    setWrong(!pairing)
    if (pairing) connect(pairing)
  }
  return (
    <form onSubmit={submit}>
      <div className={s.paste}>
        <TextInput
          aria-label="Connection link"
          aria-invalid={wrong}
          placeholder="Or paste it here to use this tab"
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setWrong(false)
          }}
        />
        <Button type="submit" disabled={!text.trim()}>
          Connect
        </Button>
      </div>
      {wrong && <p role="alert">That is not a connection link. It ends in #connect= and a code.</p>}
    </form>
  )
}
