import {
  type Project,
  TEMPLATES,
  type Template,
  applyTemplateLook,
  deviceInfo,
  leftOut,
  ownWords,
  ownWork,
  pictureName,
  retitled,
  sampleTexts,
  wishesOf,
} from '@packshot/core'
import { useOwnTemplates } from '@/lib/own-templates'
import { report } from '@/lib/notices'
import { useEditor } from '@/store/store'
import { announce } from '../announce'
import { type Size, inFormat, pickedSize } from '../formats'
import { offerUndo } from '../offer-undo'
import { addLayer, isPicked, pick } from '../subject/edit'
import { editText } from '../viewport/layer-box'
import { standInWith } from './arriving'
import { posterUrl } from './Print'
import { usePreviews } from './preview/previews'
import { mineOf, takenKey, wholeOf } from './scenes'

/** What the last template was applied to, for as long as nobody changes the result. */
let last: { from: Project; to: Project } | undefined

/** What a template is applied to. Trying one after another always starts from what the person had. */
export function origin(): Project {
  const { project } = useEditor.getState()
  return last?.to === project ? last.from : project
}

const settled = (from: Project) => {
  last = { from, to: useEditor.getState().project }
}

const wordsIn = ({ shots }: Project) => new Set(shots.flatMap((s) => s.layers.flatMap((l) => (l.type === 'text' ? [l.text] : []))))
const devicesIn = ({ shots }: Project) => shots.flatMap((s) => s.devices)

/** Puts what the person has into a template: their pictures, their words, the devices and the size they chose. */
export function takeWhole(template: Template) {
  const from = origin()
  const size = pickedSize(from)
  const to = retitled(from, wholeOf(template, from))
  if (!size) return arrive(template, from, to)
  const { project } = useEditor.getState()
  inFormat(to, size).then(
    // Unless they went on with something else while it was laid out.
    (fitted) => useEditor.getState().project === project && arrive(template, from, fitted),
    (error) => report(error, 'This template could not be opened.'),
  )
}

function arrive(template: Template, from: Project, to: Project) {
  // Their choice counts for the next picture and the next template too.
  const chosen = new Set(devicesIn(from).filter(isPicked).map((d) => d.model))
  for (const device of devicesIn(to)) if (chosen.has(device.model)) pick(device)
  useEditor.getState().replace(to)
  announce(`${template.name}. ${useEditor.getState().mode === 'video' ? 'A film, the timeline is open.' : 'A picture.'}`)
  settled(from)
  const drawn = usePreviews.getState().pictures[takenKey(template, mineOf(from))]
  standInWith(drawn ?? posterUrl(template), () => tellWhole(template, from, to))
}

const resized = ({ canvas: a }: Project, { canvas: b }: Project) => a.width !== b.width || a.height !== b.height

/** Which of their pictures a template left out, or what it would still like to have. */
function aboutPictures(template: Template, from: Project, to: Project): string {
  const [missing, ...more] = leftOut(from, to)
  if (more.length) return ` ${more.length + 1} of your pictures are not in this one.`
  if (missing) return ` Your ${pictureName(missing)} is not in this one.`
  const { open, suits } = wishesOf(template, from)
  if (!open.length) return ''
  const [{ on, picture }] = open
  if (!suits) return ` It was made for a ${picture}.`
  return ` The ${on} wants a ${picture.startsWith(on) ? 'picture of its own' : picture}.`
}

/** Says what is there now, and what became of the pictures and the words. */
function tellWhole(template: Template, from: Project, to: Project) {
  const { width, height } = to.canvas
  const size = pickedSize(from) ? ' in your size' : resized(from, to) ? `, ${width} × ${height}` : ''
  const name = `${template.name}${size}.${aboutPictures(template, from, to)}`
  const headline = ownWords(from, TEMPLATES)[0]?.words[0]
  const said = wordsIn(to)
  const [first] = sampleTexts(to.shots, TEMPLATES)
  if (first) {
    const write = () => {
      useEditor.getState().selectShot(first.shotId)
      editText(first.layer.id)
    }
    const text = headline && said.has(headline) ? 'Some of its words are samples.' : 'Its words are samples.'
    return offerUndo('template', `This is ${name} ${text}`, [{ label: 'Write your own', onSelect: write }])
  }
  if (!headline || said.has(headline)) return offerUndo('template', `This is ${name}`)
  const add = () => void addLayer('text', undefined, { text: headline })
  offerUndo('template', `This is ${name} It has no place for your headline.`, [{ label: 'Add it anyway', onSelect: add }])
}

/** Gives the person's shots the look of a template. */
export function takeLook(template: Template) {
  const from = origin()
  const to = applyTemplateLook(template, from)
  useEditor.getState().commit(() => to)
  settled(from)
  const { length } = to.shots
  offerUndo('template', `${length > 1 ? `Your ${length} shots have` : 'Your shot has'} the look of ${template.name}.`)
}

/** What a whole template does with the work somebody has done. */
export interface Taken {
  /** What of theirs is in it, in words: "your picture". */
  kept: string[]
  /** What it replaces: "your animation". */
  lost: string[]
  /** The size it gives the picture, when that is another one than now. */
  size: Size | null
}

/** Weighs a whole template against the work of a person. Null when there is nothing to think about. */
export function weigh(template: Template, from: Project): Taken | null {
  const { words, moves } = ownWork(from, [...TEMPLATES, ...(useOwnTemplates.getState().templates ?? [])])
  const to = wholeOf(template, from)
  const [before, after] = [from.shots.length, to.shots.length]
  if (!words.length && !moves && after >= before) return null

  const own = ownWords(from, TEMPLATES).flatMap((w) => w.words)
  const said = wordsIn(to)
  const stays = own.filter((w) => said.has(w))
  const pictures = new Set(devicesIn(to).map((d) => d.screen.assetId))
  const { length } = from.assets.filter((a) => !a.src && pictures.has(a.id))
  const models = new Set(devicesIn(to).map((d) => d.model))
  const gone = devicesIn(from).find((d) => isPicked(d) && !models.has(d.model))
  const other = resized(from, to)
  const stay = !!pickedSize(from)
  return {
    size: other && !stay ? to.canvas : null,
    kept: [
      ...(length ? [length > 1 ? 'your pictures' : 'your picture'] : []),
      ...(stays.length ? [stays.length > 1 ? 'your words' : 'your headline'] : []),
      ...(other && stay ? ['your size'] : []),
    ],
    lost: [
      ...(stays.length < own.length ? [stays.length ? 'the rest of your text' : 'your text'] : []),
      ...(gone ? [`the ${deviceInfo(gone.model).name}`] : []),
      ...(moves ? ['your animation'] : []),
      ...(after < before ? [after === 1 ? `all but one of your ${before} shots` : `${before - after} of your ${before} shots`] : []),
    ],
  }
}
