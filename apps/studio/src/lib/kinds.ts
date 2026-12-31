import type { TemplateCategory } from '@packshot/core'

/** Kinds of templates, in the order and by the names that the website and the editor both offer them. */
export const KINDS: { id: 'all' | TemplateCategory; name: string }[] = [
  { id: 'all', name: 'Everything' },
  { id: 'phone', name: 'Phones' },
  { id: 'tablet', name: 'Tablets' },
  { id: 'laptop', name: 'Laptops' },
  { id: 'display', name: 'Displays' },
  { id: 'watch', name: 'Watches' },
  { id: 'flat', name: 'Flat screens' },
  { id: 'multi', name: 'Several devices' },
]
