import { LINKS } from '@packshot/core'
import type { Page } from './parts'

const FOLDER: Record<Page['name'], string> = { landing: '', gallery: 'templates/', editor: 'editor/' }

/** Where a link is shared, the picture next to it needs a whole address. There is none before the site is published. */
const picture = ({ name }: Page) =>
  LINKS.studio &&
  `
    <meta property="og:url" content="${LINKS.studio}${FOLDER[name]}" />
    <meta property="og:image" content="${LINKS.studio}site/share.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="A deep blue iPhone on butter yellow paper, beside the words Product photography for software." />
    <meta name="twitter:card" content="summary_large_image" />`

/** What a chat or a social network shows of a page when somebody shares its link. */
export const social = (page: Page) => `<meta property="og:type" content="website" />
    <meta property="og:site_name" content="Packshot" />
    <meta property="og:title" content="${page.title}" />
    <meta property="og:description" content="${page.description}" />${picture(page)}`

/** All that the page of the editor asks for. */
export const PARTS = { social }
