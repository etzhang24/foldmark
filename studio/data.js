import { blank, block, uid, newAction } from './model.js'

export const localDay = (date = new Date()) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
function soon(plus) {
  const d = new Date()
  d.setDate(d.getDate() + plus)
  return localDay(d)
}
export const example = () => {
  const site = blank('Eastbank Garden')
  site.logo = 'sprout'
  const [programs, give, signup] = [
    newAction('Explore programs', '/programs'),
    newAction('Donate', '/give'),
    newAction('Join us', 'mailto:hello@example.org'),
  ]
  site.actions = [programs, give, signup]
  site.navAction = give.id
  const rows = (name, fields, data, archive = false) => ({
    id: uid(),
    name,
    archive,
    fields: fields.map(([id, label, type = 'text']) => ({ id, label, type })),
    items: data.map(({ action = '', ...values }) => ({ id: uid(), values, action })),
  })
  const programsList = rows(
    'Programs',
    [
      ['name', 'Program'],
      ['image', 'Photo', 'image'],
      ['summary', 'Description'],
    ],
    [
      {
        name: 'Grow your own',
        image: 'plants',
        summary:
          'From a tray of seeds to your first tomato. Learn the basics with a garden steward.',
      },
      {
        name: 'Garden stories',
        image: 'book',
        summary: 'Pull up a blanket for Saturday read-alouds under the sycamores.',
      },
      {
        name: 'Community plots',
        image: 'tools',
        summary: 'Share a raised bed with a neighbor. Tools, soil and seeds are on us.',
      },
    ],
  )
  const board = rows(
    'Board members',
    [
      ['name', 'Name'],
      ['role', 'Role'],
    ],
    [
      { name: 'Elena Chen', role: 'Chair' },
      { name: 'Leonard Hill', role: 'Treasurer' },
      { name: 'Nina Brooks', role: 'Secretary' },
    ],
  )
  const events = rows(
    'Events',
    [
      ['name', 'Event'],
      ['date', 'Date', 'date'],
      ['where', 'Details'],
    ],
    [
      {
        name: 'Volunteer morning',
        date: soon(8),
        where: '9 am · Meet at the main gate',
        action: signup.id,
      },
      { name: 'Compost clinic', date: soon(16), where: '11 am · Potting shed', action: signup.id },
      { name: 'Neighborhood potluck', date: soon(-5), where: '12 pm · East lawn' },
    ],
    true,
  )
  site.collections = [programsList, events, board]
  const list = (c, tone = 'white', layout = 'list') =>
    block('collection', { title: c.name, collection: c.id, layout, tone })
  site.pages[0].description = 'Grow food and meet your neighbors at Eastbank Garden in Brooklyn.'
  site.pages[0].sections = [
    block('hero', {
      title: 'A garden for everyone.',
      body: 'We’re a community garden in Brooklyn growing fresh food and bringing neighbors together.',
      image: 'park',
      alt: 'Neighbors tending vegetables in a city garden',
      action: programs.id,
    }),
    list(programsList, 'white', 'grid'),
    list(events, 'paper'),
  ]
  const page = (name, path, description, sections) => ({
    id: uid(),
    name,
    path,
    description,
    sections,
  })
  site.pages.push(
    page('Programs', '/programs', 'Free classes and community plots at Eastbank Garden.', [
      list(programsList, 'paper', 'grid'),
      block('text', {
        title: 'Join a work day',
        body: 'Our volunteer crew meets by the main gate. We’ll bring the tools. Wear shoes that can get muddy.',
        action: signup.id,
        tone: 'white',
      }),
    ]),
    page('Events', '/events', 'Upcoming events in the garden.', [
      list(events),
      block('text', {
        title: 'Visiting the garden',
        body: 'The entrance next to the tool shed has a step-free path and accessible seating.',
      }),
    ]),
    page('Our team', '/team', 'Meet the Eastbank Garden board.', [
      block('text', {
        title: 'Meet our neighbors',
        body: 'Our volunteer board cares for the land and keeps the garden open to everyone.',
      }),
      list(board, 'white', 'grid'),
    ]),
    page('Give', '/give', 'Support garden projects or donate materials.', [
      block('text', {
        title: 'Help the garden grow',
        body: 'Your gifts cover seeds, tools and free workshops. Contact us about making a contribution.',
        action: signup.id,
      }),
      block('text', {
        title: 'Donate supplies',
        body: 'We welcome clean hand tools and unopened seed packets. Get in touch before dropping them off.',
        action: signup.id,
        tone: 'white',
      }),
    ]),
  )
  site.notes = [
    'Eastbank Garden is a sample project. Replace its example contact address before sharing.',
  ]
  return site
}
export const formats = {
  hero: 'Hero',
  text: 'Text',
  collection: 'Collection',
  photo: 'Photo',
  banner: 'Announcement',
  links: 'Call to action',
  faq: 'Question',
}
export const find = (items, id) => items.find((i) => i.id === id)
export const expired = (date, day) => !!date && date < day
export const inactive = (sec, day) => sec.hidden || expired(sec.end, day) || sec.start > day
export const archived = (c, it, day) =>
  c.archive && expired(it.values[c.fields.find((f) => f.type === 'date')?.id], day)
export const pathName = (n) =>
  '/' +
  n
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
export const firstText = (c) => c.fields.find((f) => f.type === 'text')?.id
export const uses = (site, id) =>
  site.pages.filter(
    (p) =>
      p.sections.some(
        (s) =>
          s.collection === id ||
          s.action === id ||
          s.boxes?.some((b) => b.action === id) ||
          find(site.collections, s.collection)?.items.some((i) => i.action === id),
      ) || site.navAction === id,
  )
export const reorder = (arr, i, j) => {
  if (i >= 0 && j >= 0 && i < arr.length && j < arr.length) arr.splice(j, 0, ...arr.splice(i, 1))
}
export const clone = (s) => structuredClone(s)
export function saveFile(name, bytes, type = 'application/json') {
  const a = document.createElement('a'),
    url = URL.createObjectURL(new Blob([bytes], { type }))
  a.download = name
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export async function readPicture(file) {
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 16000000)
    throw Error('Choose a PNG, JPEG or WebP under 16 MB.')
  const img = await createImageBitmap(file)
  const scale = Math.min(1, 1540 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.floor(img.width * scale))
  c.height = Math.max(1, Math.floor(img.height * scale))
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  img.close()
  const value = c.toDataURL('image/webp', 0.85)
  if (value.length > 2350000) throw Error('Please try a smaller image.')
  return value
}
