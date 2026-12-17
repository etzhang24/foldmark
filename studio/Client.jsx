import React, { useEffect, useRef, useState } from 'react'
import { Btn, I, Logo } from './ui.jsx'
import { importUrl, importFiles } from './import.js'
import { api, local } from './store.js'
import { clientSection, matchesClient } from './pilot.js'

export function ClientEntry({ client, saved, history, open }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const file = useRef()
  useEffect(() => {
    document.title = (client?.name || 'Check your invitation') + ' · Foldmark'
  }, [])
  async function start(copy) {
    if (busy) return
    setError('')
    setBusy(copy ? 'Opening your copy…' : 'Reading your public homepage…')
    try {
      if (copy && (!/\.html?$/i.test(copy.name) ||
        !(await copy.slice(0, 2048).text()).includes('<script id="initial-site" type="application/json"')))
        return setError('Choose the editable HTML copy you downloaded from Foldmark.')
      const site = copy ? await importFiles([copy]) : await importUrl(client.url, api, {
        photos: true,
        progress: (done, total) => setBusy('Preparing photos · ' + done + ' of ' + total),
      })
      if (!matchesClient(site, client)) return setError(copy
        ? 'That file belongs to a different site. Choose the copy for ' + client.name + '.'
        : 'The address of this page has changed. Please let us know by email.')
      const target = clientSection(site, client)
      if (!target && !copy) return setError('We couldn’t find a heading to edit. Please let us know by email.')
      if (target) site.migration.trialSection = target.id
      let versions = history
      if (saved) {
        versions = [{ site: saved, label: 'Before opening another copy', time: new Date().toISOString() }, ...history.slice(0,9)]
        try { await local('versions', versions) }
        catch { return setError('Your browser couldn’t save the previous draft. Resume it and download a copy first.') }
      }
      open(site, versions)
    } catch {
      setError(copy ? 'We couldn’t read this file. Choose the original HTML download from Foldmark.'
        : 'We couldn’t reach your homepage. Try again in a minute or let us know by email. You don’t need to send any files.')
    } finally { setBusy('') }
  }
  return <div className="welcome clientWelcome"><div className="welcomeBody">
    <header>
      <span className="mark"><Logo/><b>Foldmark</b></span>
      <span>Columbia Software Solutions</span>
    </header>
    {!client ? <main><section><h1>Check your invitation</h1><p>We couldn’t match this link to a website. Please open the original link in your email.</p></section></main> :
    <main>
      <section>
        <span className="caption"><i/>{client.name}</span>
        <h1>Try an update on your homepage.</h1>
        <p>Bring the public content from <strong>{new URL(client.url).hostname}</strong> into a draft. Change a heading and see how it reads on a phone.</p>
        <div className="startRow">
          {saved && <Btn disabled={!!busy} className="primary" onClick={() => open(saved, history)}>Resume draft <I n="arrow"/></Btn>}
          <Btn disabled={!!busy} className={saved ? 'border' : 'primary'} onClick={() => start()}>Import homepage <I n="arrow"/></Btn>
          <Btn disabled={!!busy} i="folder" className="border" onClick={() => file.current.click()}>Open saved copy</Btn>
          <input ref={file} hidden type="file" accept=".html,.htm" onChange={e => {
            const copy = e.target.files?.[0]
            e.target.value = ''
            if (copy) start(copy)
          }}/>
        </div>
        <div role="status" className="welcomeNote">{busy || (saved ? 'Opening another copy keeps your last draft in Version history.' : 'About five minutes · No login required')}</div>
        {error && <p className="clientError" role="alert">{error}</p>}
      </section>
      <aside>
        <I n="pages" size={28}/>
        <h2>Your live site stays as it is.</h2>
        <p>Foldmark rebuilds one page in a new layout. Some photos and links may be missing. Forms and donations are off for this test.</p>
        <p>Your draft is saved in this browser. Anyone who uses this browser profile can see it. Use public information only.</p>
      </aside>
    </main>}
    <footer>Foldmark <span aria-hidden="true">/</span> Website editor pilot</footer>
  </div></div>
}

export function ClientBar({ client, title, preview, edit, pickTitle, phone, save, home, feedback, undo, canUndo, explore }) {
  const changed = !!title.trim() && title.trim() !== client.target
  return <>
    <header className="bar pilotHeader">
      <div className="row brand">
        <button className="mark toLanding" onClick={home} aria-label="Back to your invitation">
          <Logo/><b>Foldmark</b><span><I n="back" size={15}/>Home</span>
        </button>
        <span className="sampleFlag">{client.name}<span> · Draft only</span></span>
      </div>
      <div className="row">
        {!preview && <Btn i="undo" label="Undo" disabled={!canUndo} onClick={undo}/>}
        <Btn onClick={feedback}>Feedback</Btn>
        <Btn className="border" onClick={explore}>Full editor</Btn>
      </div>
    </header>
    <section className="tour pilotSteps" aria-label={'Test a homepage update for ' + client.name}>
      <div className="tourText" aria-live="polite">
        <div><span className="stepno">{preview ? 3 : changed ? 2 : 1} of 3</span>
          <b>{preview ? 'Check the phone view' : changed ? 'See how it fits on a phone' : 'Change the outlined heading'}</b></div>
        <p>{preview ? 'Choose Edit to revise it, or save an editable copy. Nothing goes live.'
          : changed ? 'Your changes are in this draft only. Preview them when you’re ready.'
          : 'Choose Edit heading and type your own wording. Use Full editor to change other parts of the page.'}</p>
      </div>
      <div className="row">
        {preview ? <>
          <Btn className="border" onClick={edit}>Edit</Btn>
          <Btn i="download" className="primary" onClick={save}>Download editable copy</Btn>
        </> : <>
          <Btn className={changed ? 'border' : 'primary'} onClick={pickTitle}>Edit heading</Btn>
          <Btn className={changed ? 'primary' : 'border'} disabled={!title.trim()} onClick={phone}>Preview on phone</Btn>
        </>}
      </div>
    </section>
  </>
}
