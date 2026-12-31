/** Root of the deployed site, whatever path it is served from. */
export const siteRoot = import.meta.env.DEV ? `${location.origin}/` : import.meta.url.replace(/assets\/[^/]*$/, '')

/** Absolute URL for a file in `public/`, given without a leading slash. */
export const publicUrl = (path: string) =>
  /^(https?:|data:|blob:)/.test(path) ? path : new URL(path.replace(/^\//, ''), siteRoot).href
