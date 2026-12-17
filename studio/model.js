import { z } from 'zod'
import { migrationSchema } from './Migration.js'
export const uid = () => 'f' + crypto.randomUUID().replaceAll('-', '').slice(0, 12)
const str = z.string().max(200000),
  id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,90}$/)
const image = z.string().max(2400000)
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/)
const font = z.enum(['serif', 'sans'])
// Keys belong to one section. Its original elements and collection fields
// share this namespace with any additional text, image or button boxes.
const builtInKeys = new Set(['title', 'body', 'image', 'action'])
const ownKey = (key) => !Object.hasOwn(Object.prototype, key)
const box = z.object({
  id: id.refine(
    (key) => ownKey(key) && !builtInKeys.has(key) && !/^(?:item|m)_/.test(key),
    'This element name is reserved. Give the element its own identifier.',
  ),
  type: z.enum(['text', 'image', 'button']),
  text: str.default(''),
  image: image.default(''),
  alt: str.default(''),
  action: str.default(''),
})
const boxes = z
  .array(box)
  .refine(
    (entries) => new Set(entries.map((entry) => entry.id)).size === entries.length,
    'Two elements in this section have the same identifier. Make a new copy of one of them.',
  )
// A mobile record key can be m_item_<item id>_<field id>, with two 91-character IDs.
const frameKey = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,189}$/)
  .refine(ownKey)
const frame = z
  .object({
    x: z.number().min(0).max(96),
    y: z.number().min(0).max(5000),
    h: z.number().min(0).max(5000),
    w: z.number().min(4).max(100),
    size: z.number().min(0.5).max(3),
    color,
    align: z.enum(['left', 'center', 'right']),
    bold: z.boolean(),
    italic: z.boolean(),
    layer: z.number().min(0).max(100),
    hidden: z.boolean(),
    font,
    radius: z.number().min(0).max(100),
    fit: z.enum(['cover', 'contain']),
    ratio: z.number().min(0.15).max(6),
  })
  .partial()
const field = z.object({ id, label: str, type: z.enum(['text', 'image', 'link', 'date']) })
const record = z.object({
  id,
  values: z.record(id, image),
  action: z.string(),
  translationSource: z.string().optional(),
})
const collection = z.object({
  id,
  name: str,
  fields: z.array(field),
  items: z.array(record),
  archive: z.boolean(),
  byDate: z.boolean().optional(),
  search: z.boolean().optional(),
})
const action = z.object({
  id,
  label: str,
  url: str,
  status: z.enum(['open', 'closed', 'waitlist']),
  until: str,
  fallback: str,
  checked: z.boolean(),
})
const section = z.object({
  id,
  type: z.enum(['hero', 'text', 'collection', 'photo', 'banner', 'links', 'faq']),
  title: str,
  body: str,
  image,
  alt: str,
  action: str,
  collection: str,
  eventId: id.optional(),
  collectionId: id.optional(),
  layout: z.enum(['left', 'right', 'center', 'grid', 'list']),
  tone: z.enum(['paper', 'white', 'accent', 'tint']),
  size: z.number().min(0.5).max(2),
  start: str,
  end: str,
  hidden: z.boolean(),
  space: z.enum(['tight', 'normal', 'airy']).optional(),
  boxes: boxes.optional(),
  frames: z.record(frameKey, frame).optional(),
})
const page = z.object({ id, name: str, path: str, description: str, sections: z.array(section) })
export const schema = z.object({
  version: z.literal(1),
  logo: image.optional(),
  name: str,
  accent: color,
  font,
  paper: color,
  navAction: str,
  pages: z.array(page).min(1),
  collections: z.array(collection),
  actions: z.array(action),
  redirects: z.array(z.object({ from: str, to: str })),
  notes: z.array(str),
  migration: migrationSchema.optional(),
})
export function block(type = 'text', changes = {}) {
  return {
    id: uid(),
    type,
    title: '',
    body: '',
    image: '',
    alt: '',
    action: '',
    collection: '',
    layout: 'left',
    tone: 'paper',
    size: 1,
    start: '',
    end: '',
    hidden: false,
    ...changes,
  }
}
export function blank(name = 'Untitled site') {
  return {
    version: 1,
    name,
    accent: '#164e3c',
    paper: '#faf7ec',
    font: 'serif',
    navAction: '',
    pages: [{ id: uid(), name: 'Home', path: '/', description: '', sections: [] }],
    collections: [],
    actions: [],
    redirects: [],
    notes: [],
  }
}
export function newAction(label, url = '') {
  return {
    id: uid(),
    label,
    url,
    status: 'open',
    until: '',
    fallback: 'Registration has closed',
    checked: false,
  }
}
