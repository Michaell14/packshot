import { MEDIA_HEAD, sniff } from '@packshot/core'

export { type MediaType, sniff } from '@packshot/core'

export const sniffBlob = async (blob: Blob) => sniff(new Uint8Array(await blob.slice(0, MEDIA_HEAD).arrayBuffer()))
