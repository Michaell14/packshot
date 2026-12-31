/** A failure whose message is written for the person exporting. */
export class ExportError extends Error {
  override name = 'ExportError'
}
