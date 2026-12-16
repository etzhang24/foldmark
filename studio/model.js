import { z } from 'zod'
export const uid = () => 'f' + crypto.randomUUID().replaceAll('-', '').slice(0, 12)
const str = z.string().max(200000),
  id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,90}$/)
const image = z.string().max(2400000)
const field = z.object({ id, label: str, type: z.enum(['text', 'image', 'link', 'date']) })
const record = z.object({ id, values: z.record(id, image), action: z.string() })
const collection = z.object({
  id,
  name: str,
  fields: z.array(field),
  items: z.array(record),
  archive: z.boolean(),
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
  layout: z.enum(['left', 'right', 'center', 'grid', 'list']),
  tone: z.enum(['paper', 'white', 'accent', 'tint']),
  size: z.number().min(0.5).max(2),
  start: str,
  end: str,
  hidden: z.boolean(),
  space: z.enum(['tight', 'normal', 'airy']).optional(),
})
const page = z.object({ id, name: str, path: str, description: str, sections: z.array(section) })
export const schema = z.object({
  version: z.literal(1),
  logo: image.optional(),
  name: str,
  accent: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  font: z.enum(['serif', 'sans']),
  paper: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  navAction: str,
  pages: z.array(page).min(1),
  collections: z.array(collection),
  actions: z.array(action),
  redirects: z.array(z.object({ from: str, to: str })),
  notes: z.array(str),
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
