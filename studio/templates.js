import { uid, blank, block, newAction } from './model.js'
import { localDay } from './data.js'
import { safeLink } from './release.js'
import { newEventList, isEvent } from './events.js'

const norm = (value) =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
export { norm as normalizeName }

export function makePage(name, site, kind = inferred(name)) {
  const slug = norm(name).replace(/ /g, '-')
  if (!slug || slug.length > 90)
    throw new Error('Choose a short page name with letters or numbers.')
  const path = '/' + slug
  if (
    site.pages.some(
      (p) => norm(p.name) === norm(name) || p.path.replace(/\/$/, '').toLowerCase() === path,
    ) ||
    site.redirects.some((r) => r.from.replace(/\/$/, '').toLowerCase() === path)
  )
    throw new Error('That page name or address is already in use. Try another name.')
  const page = {
    id: uid(),
    path,
    name,
    description: '',
    sections: [block('hero', { title: name })],
  }
  if (kind === 'volunteer') {
    page.description = 'Learn how to volunteer, what to bring and how to sign up.'
    page.sections = [
      block('hero', { title: 'Volunteer with us', body: 'Find a shift that fits your schedule.' }),
      block('text', {
        title: 'Before you arrive',
        body: 'Check your meeting point and what to bring before you leave home.',
        tone: 'tint',
      }),
      block('links', {
        title: 'Sign up for a shift',
        body: 'Choose a date and tell us how you’d like to help.',
      }),
    ]
    const destination = site.actions.filter(
      (a) =>
        /^(?:volunteer(?: sign[ -]?up)?|sign up to volunteer)$/i.test(a.label.trim()) &&
        a.status === 'open' &&
        (!a.until || a.until >= localDay()) &&
        safeLink(a.url, site) &&
        a.url !== '/',
    )
    if (destination.length === 1) page.sections[2].action = destination[0].id
  }
  return page
}

export function attachVolunteerSignup(page, site) {
  const section = page.sections.find((s) => s.type === 'links' && s.title === 'Sign up for a shift')
  if (!section || section.action) return
  const action = newAction('Sign up for a shift')
  site.actions.push(action)
  section.action = action.id
}

export const layouts = [
  ['auto', 'Choose from page name'],
  ['plain', 'Simple page'],
  ['volunteer', 'Volunteer signups'],
  ['events', 'Events calendar'],
  ['resources', 'Resource directory · English & Spanish'],
  ['services', 'Services & appointments'],
  ['team', 'Staff directory'],
  ['give', 'Donations'],
]
export function inferred(name) {
  const n = name.trim().toLowerCase()
  if (/^volunteer(s|ing)?$/.test(n)) return 'volunteer'
  if (/^(events?|calendar|workshops?)$/.test(n)) return 'events'
  if (/^(resources?|referrals?|directory)$/.test(n)) return 'resources'
  if (/^(our )?(services?|appointments?)$/.test(n)) return 'services'
  if (/^(our )?(team|staff)$/.test(n)) return 'team'
  if (/^(donate|give|donations?)$/.test(n)) return 'give'
  return 'plain'
}
const lists = {
  resources: ['Resources', 'Resource', 'Description', 'Descripción (Spanish)', 'Phone', 'Website'],
  services: ['Services', 'Service', 'Price', 'Description', 'Photo'],
  team: ['Staff', 'Name', 'Role', 'Biography', 'Photo'],
}
function directory(kind) {
  const [name, ...labels] = lists[kind]
  return {
    id: uid(),
    name,
    items: [],
    archive: false,
    search: kind === 'resources',
    fields: labels.map((label) => ({
      id: uid(),
      label,
      type: label === 'Photo' ? 'image' : label === 'Website' ? 'link' : 'text',
    })),
  }
}

// Add all page dependencies to the same undoable change. Let staff fill in the
// actual service links instead of guessing a donation account or booking page.
export function addPage(draft, name, template = 'auto') {
  const kind = template === 'auto' ? inferred(name) : template
  const page = makePage(name.trim(), draft, kind)
  if (kind === 'volunteer') {
    attachVolunteerSignup(page, draft)
  } else {
    const action = (label) => {
      const a = newAction(label)
      draft.actions.push(a)
      return a.id
    }
    if (kind === 'give') {
      page.description = 'Support ' + draft.name + ' and learn how to give.'
      page.sections[0].action = action('Donate')
      page.sections.push(block('text', { title: 'How your gift helps', tone: 'white' }))
    } else if (kind === 'events' || Object.hasOwn(lists, kind)) {
      const c =
        (kind === 'events' && draft.collections.find(isEvent)) ||
        (kind === 'events' ? newEventList() : directory(kind))
      if (!draft.collections.includes(c)) draft.collections.push(c)
      page.description = {
        resources:
          'Search community services and contact information. Busca servicios y datos de contacto.',
        services: 'Explore services, prices and booking options.',
        team: 'Meet the team at ' + draft.name + '.',
        events: 'Find upcoming dates, locations and signup details.',
      }[kind]
      page.sections = [
        block('collection', {
          title: name.trim(),
          collection: c.id,
          layout: kind === 'team' ? 'grid' : 'list',
          tone: 'white',
        }),
      ]
      if (kind === 'services')
        page.sections.push(
          block('links', { title: 'Book a visit', action: action('Book an appointment') }),
        )
    }
  }
  draft.pages.push(page)
  return page
}
export function starter(name, kind) {
  const d = blank(name)
  const home = d.pages[0]
  home.sections.push(block('hero', { title: name }))
  if (kind === 'nonprofit') {
    addPage(d, 'Events')
    addPage(d, 'Volunteer')
    d.navAction = addPage(d, 'Give').sections[0].action
    home.sections.push(
      block('collection', {
        title: 'Coming up',
        collection: d.collections[0].id,
        layout: 'list',
        tone: 'white',
      }),
    )
  }
  if (kind === 'business') {
    const services = addPage(d, 'Services')
    d.navAction = services.sections[1].action
    home.sections.push(block('text', { title: 'Hours & location', tone: 'white' }))
  }
  return d
}
