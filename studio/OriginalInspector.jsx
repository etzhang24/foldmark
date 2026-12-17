import React, { useEffect, useRef, useState } from 'react'
import { Btn, I } from './ui.jsx'
import { readPicture } from './data.js'
import { cleanCanvas, retainFrame } from './canvasEdit.js'
import { destination } from './preserve.js'
import css from './inspectorOriginal.css'

// Selection comes from the preview document. Never mount its nodes or markup
// in this document. Separate text nodes keep emphasis, links and icons intact.
const identities = new WeakMap()
const editedParts = new WeakSet()
let nextKey = 0
function key(node) {
  if (!identities.has(node)) identities.set(node, ++nextKey)
  return identities.get(node)
}

function parts(el) {
  const walker = el.ownerDocument.createTreeWalker(el, 4)
  const texts = []
  let node
  while ((node = walker.nextNode())) {
    if ((!node.data.trim() && !editedParts.has(node)) || node.parentElement.closest(
      'script,style,noscript,template,svg,video,select,textarea,[hidden],[data-fm-canvas-ui]'
    )) continue
    texts.push(node)
    if (texts.length > 40) break
  }
  return texts
}

function TextParts({ el, nodes, commit }) {
  const [index, move] = useState(0)
  const pos = Math.min(index, nodes.length - 1)
  const node = nodes[pos]
  if (!node || nodes.length > 40) return <small>Choose a line of text on the page to edit its wording.</small>
  return <div className="oiStack">
    <div className="oiLine">
      <span>Text</span>
      {nodes.length > 1 && <div className="oiLine">
        <Btn i="back" label="Previous text" disabled={!pos} onClick={() => move(pos - 1)} />
        <small>{pos + 1} of {nodes.length}</small>
        <Btn i="arrow" label="Next text" disabled={pos + 1 >= nodes.length} onClick={() => move(pos + 1)} />
      </div>}
    </div>
    <EditablePart key={key(node)} node={node} el={el} commit={commit}/>
  </div>
}

function EditablePart({ node, el, commit }) {
  // Keep the original boundaries around inline formatting. A temporarily
  // blank node is retained while the writer replaces the previous wording.
  const [bounds] = useState(() => [node.data.match(/^\s*/)[0], node.data.match(/\s*$/)[0]])
  const value = node.data.startsWith(bounds[0]) && node.data.endsWith(bounds[1])
    ? node.data.slice(bounds[0].length, node.data.length - bounds[1].length) : node.data
  return <textarea aria-label="Text" value={value} rows={Math.max(2, Math.min(6, Math.ceil(value.length / 28)))}
    onChange={e => {
      if (!el.contains(node)) return
      editedParts.add(node)
      node.data = bounds[0] + e.currentTarget.value + bounds[1]
      commit()
    }} />
}

function Color({ label, value, change }) {
  const nums = value?.match(/[.\d]+/g)
  const hex = nums?.length >= 3 && nums[3] !== '0' && /^rgba?\(/.test(value)
    ? '#' + nums.slice(0,3).map(x => Math.round(+x).toString(16).padStart(2, '0')).join('') : ''
  return <label className="oiStack">
    {label}
    <span className="oiColor">
      <input type="color" aria-label={label} value={hex || '#ffffff'} onChange={e => change(e.target.value)} />
      {hex || 'Clear'}
    </span>
  </label>
}

function NumberBox({ label, value, set, min = 0, max = 2000 }) {
  const [pending, edit] = useState(null)
  const current = Math.round(parseFloat(value))
  return <label className="oiStack">
    {label}
    <input type="number" min={min} max={max} step="1" inputMode="numeric" placeholder="Auto"
      value={pending ?? (Number.isFinite(current) ? current : '')}
      onBlur={() => edit(null)}
      onChange={e => {
        const text = e.currentTarget.value
        edit(text)
        if (text && Number.isFinite(+text) && +text >= min && +text <= max) set(+text + 'px')
      }} />
  </label>
}

function LinkControl({ link, source, commit }) {
  const href = link.getAttribute('href') || ''
  const [draft, update] = useState(null)
  const value = draft ?? href
  const trimmed = value.trim()
  const candidate = /^[\w.-]+\.[a-z]{2,}(?:[/?#].*)?$/i.test(trimmed) ? 'https://' + trimmed : trimmed
  const url = destination(candidate, source)
  function apply() {
    if (draft === null || (trimmed && !url)) return
    if (url) link.setAttribute('href', url)
    else link.removeAttribute('href')
    update(null)
    commit()
  }
  return <div className="oiStack">
    <label className="oiStack">Link destination
      <input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} value={value}
        placeholder="https://yourwebsite.org" onChange={e => update(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); apply() }
          if (e.key === 'Escape') update(null)
        }} onBlur={apply}/>
    </label>
    {trimmed && !url ? <small role="alert" className="oiWarn">Enter a public HTTPS address, email link or phone link. The previous link is still in use.</small>
      : draft !== null && <small>Press Enter to save the link.</small>}
  </div>
}

function ImageControl({ el, image, styles, change, commit, select, notify }) {
  const ref = useRef()
  const [busy, wait] = useState(false)
  const graphic = el.localName === 'svg'
  const poster = el.localName === 'video'
  const background = !image && !graphic && !poster
  const alt = image || el
  const attr = image ? 'alt' : 'aria-label'
  async function replace(file) {
    if (!file || busy) return
    wait(true)
    try {
      const src = await readPicture(file)
      if (!el.isConnected || !ref.current) return
      if (image) {
        const picture = image.closest('picture')
        picture?.querySelectorAll('source').forEach(s => s.remove())
        for (const name of ['srcset','sizes','data-src','data-srcset','data-lazy-src','data-lazy-srcset']) image.removeAttribute(name)
        image.setAttribute('src', src)
        image.setAttribute('loading', 'eager')
      } else if (graphic) {
        const replacement = el.ownerDocument.createElement('img')
        for (const name of ['id', 'class', 'width', 'height', 'style']) {
          if (el.hasAttribute(name)) replacement.setAttribute(name, el.getAttribute(name))
        }
        replacement.alt = el.getAttribute('aria-label') || el.querySelector('title')?.textContent || ''
        replacement.src = src
        select(null)
        el.replaceWith(replacement)
        select(replacement)
      } else if (poster) el.setAttribute('poster', src)
      else el.style.setProperty('background-image', 'url("' + src + '")', 'important')
      commit()
    } catch (error) {
      notify(error.message || 'Choose a JPEG, PNG or WebP image.')
    } finally { wait(false) }
  }
  return <div className="oiStack">
    <input hidden type="file" ref={ref} aria-label="Choose replacement image" accept="image/jpeg,image/png,image/webp"
      onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        replace(file)
      }}/>
    <Btn className="border" i="upload" disabled={busy} onClick={() => ref.current.click()}>
      {busy ? 'Preparing image…' : poster ? 'Replace poster' : background ? 'Replace background' : 'Replace image'}
    </Btn>
    {!background && <label className="oiStack">{image ? 'Alt text' : 'Accessible label'}
      <input value={alt.getAttribute(attr) || ''} onChange={e => {
        alt.setAttribute(attr,e.target.value)
        commit()
      }} />
    </label>}
    {(background || image === el) && <label className="oiStack">Image fit
      <select value={background ? styles.backgroundSize : styles.objectFit}
        onChange={e => change(background ? 'background-size' : 'object-fit', e.target.value)}>
        <option value={background ? 'auto' : 'fill'}>Natural size</option>
        <option value="cover">Fill and crop</option>
        <option value="contain">Fit whole image</option>
      </select>
    </label>}
  </div>
}

// Keep ID references scoped to a copied group, including SVG clip paths.
function duplicateNode(el) {
  const clone = cleanCanvas(el.cloneNode(true))
  const children = [clone, ...clone.querySelectorAll('*')]
  const ids = new Map()
  for (const child of children) {
    if (!child.id) continue
    const id = 'fm-' + crypto.randomUUID()
    ids.set(child.id, id)
    child.id = id
  }
  if (ids.size) for (const child of children) {
    for (const attr of child.attributes) {
      let value = attr.value
      if (['aria-labelledby','aria-describedby','aria-controls','for','headers'].includes(attr.name))
        value = value.split(/\s+/).map(x => ids.get(x) || x).join(' ')
      if (['href','xlink:href'].includes(attr.name) && value.startsWith('#') && ids.has(value.slice(1)))
        value = '#' + ids.get(value.slice(1))
      if (value.includes('url('))
        value = value.replace(/url\(#([^)]+)\)/g, (match,id) => ids.has(id) ? 'url(#' + ids.get(id) + ')' : match)
      if (value !== attr.value) attr.value = value
    }
  }
  return clone
}

function Controls({ el, commit, select, notify, source }) {
  const [, rerender] = useState(0)
  const [confirming, confirm] = useState(false)
  useEffect(() => {
    let frame
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => rerender(n => n + 1))
    })
    observer.observe(el, { characterData:true, childList:true, subtree:true, attributes:true })
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [el])
  if (!el.isConnected) return null
  const styles = el.ownerDocument.defaultView?.getComputedStyle(el)
  if (!styles) return null
  const image = el.localName === 'img' ? el : el.localName === 'picture' ? el.querySelector('img') : null
  const media = !!image || ['svg','video'].includes(el.localName)
  const hasPhoto = media || styles.backgroundImage.includes('url(')
  const link = el.closest('a')
  const nodes = media ? [] : parts(el)
  const isText = !!nodes.length || /^(p|h[1-6]|button|span|strong|em|a|li|small)$/.test(el.localName)
  const kind = image ? 'Image' : el.localName === 'svg' ? 'Graphic' : el.localName === 'video' ? 'Video' :
    /^h[1-6]$/.test(el.localName) ? 'Heading' : link ? 'Link' : el.localName === 'button' ? 'Button' :
    isText && nodes.length <= 2 ? 'Text' : 'Section'
  const unit = image?.closest('picture') || el
  const parent = unit.parentElement
  const parentOk = parent && !['body','html'].includes(parent.localName)
  function save() { rerender(n => n + 1); commit() }
  function change(property, value) {
    if (property === 'width') {
      if (media) retainFrame(el)
      if (styles.display === 'inline' && !media) el.style.setProperty('display','inline-block','important')
      el.style.setProperty('box-sizing','border-box','important')
      el.style.setProperty('max-width','100%','important')
    }
    el.style.setProperty(property, value, 'important')
    save()
  }
  // A text run may be an inline span inside a heading. Alignment belongs to
  // its containing block, so applying it to the span alone would have no effect.
  let alignTarget = el
  while (alignTarget.parentElement && alignTarget.parentElement !== el.ownerDocument.body &&
      ['inline','contents'].includes(el.ownerDocument.defaultView.getComputedStyle(alignTarget).display)) {
    alignTarget = alignTarget.parentElement
  }
  const textAlign = el.ownerDocument.defaultView.getComputedStyle(alignTarget).textAlign
  const bold = parseFloat(styles.fontWeight) >= 600
  const italic = styles.fontStyle === 'italic'
  const alignment = textAlign === 'start' ? 'left' : textAlign === 'end' ? 'right' : textAlign
  return <>
    <div className="oiLine oiHeader">
      <b><I n={media ? 'photo' : link ? 'link' : isText ? 'text' : 'pages'} />{kind}</b>
      {parentOk && <Btn i="up" onClick={() => select(parent)}>Parent</Btn>}
      <Btn i="close" label="Deselect" onClick={() => select(null)} />
    </div>
    {hasPhoto && <ImageControl el={el} image={image} styles={styles} change={change} commit={save} select={select} notify={notify}/>}
    {isText && <TextParts el={el} nodes={nodes} commit={save}/>}
    {link && <LinkControl link={link} source={source} commit={save}/>}
    {isText && <div className="oiGroup">
      <div className="oiLine oiToggles">
        <Btn label="Bold" aria-pressed={bold} onClick={() => change('font-weight',bold ? '400' : '700')}><strong>B</strong></Btn>
        <Btn label="Italic" aria-pressed={italic} onClick={() => change('font-style',italic ? 'normal' : 'italic')}><em>I</em></Btn>
        <span/>
        {['left','center','right'].map(a =>
          <Btn key={a} label={'Align ' + a} aria-pressed={alignment === a} onClick={() => { alignTarget.style.setProperty('text-align', a, 'important'); save() }}>
            <svg width="17" height="17" aria-hidden="true" viewBox="0 0 16 16">
              <path stroke="currentColor" strokeWidth="1.5" d={'M1 3h14M1 13h14M' + ({left:1,center:4,right:7})[a] + ' 8h8'}/>
            </svg>
          </Btn>)}
      </div>
      <div className="oiPair">
        <NumberBox label="Size (px)" value={styles.fontSize} min={5} max={360} set={v => change('font-size', v)}/>
        <Color label="Text color" value={styles.color} change={v => change('color', v)}/>
      </div>
    </div>}
    <div className="oiGroup">
      <div className="oiPair">
        <NumberBox label="Width (px)" value={styles.width} min={8} max={4000} set={v => change('width', v)}/>
        <Color label="Background" value={styles.backgroundColor} change={v => change('background-color', v)}/>
      </div>
      <div className="oiPair">
        <NumberBox label="Padding (px)" value={styles.paddingTop} set={v => change('padding',v)}/>
        <NumberBox label="Corners (px)" value={styles.borderTopLeftRadius} set={v => change('border-radius',v)}/>
      </div>
      <div className="oiPair">
        <NumberBox label="Space above" value={styles.marginTop} min={-1000} set={v => change('margin-top',v)}/>
        <NumberBox label="Space below" value={styles.marginBottom} min={-1000} set={v => change('margin-bottom',v)}/>
      </div>
    </div>
    <div className="oiGroup">
      {confirming ? <>
        <small>Remove this {kind.toLowerCase()} and its contents?</small>
        <div className="oiLine">
          <Btn className="border" onClick={() => confirm(false)}>Cancel</Btn>
          <Btn i="trash" className="danger" onClick={() => {
            select(null)
            unit.remove()
            commit()
          }}>Remove</Btn>
        </div>
      </> : <div className="oiLine">
        <Btn className="border" i="copy" onClick={() => {
          const clone = duplicateNode(unit)
          unit.after(clone)
          select(image ? clone.querySelector('img') || clone : clone)
          commit()
          clone.scrollIntoView({block:'nearest'})
        }}>Duplicate</Btn>
        <Btn i="trash" className="danger" onClick={() => confirm(true)}>Delete</Btn>
      </div>}
    </div>
  </>
}

export function OriginalInspector(props) {
  const {el} = props
  if (!el || ['body','html','head'].includes(el.localName)) return null
  return <div className="oi"><style>{css}</style><Controls key={key(el)} {...props}/></div>
}
