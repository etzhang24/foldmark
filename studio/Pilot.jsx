import React, { useState } from 'react'
import { Btn, I, Logo, Modal } from './ui.jsx'
import { exampleTitle, pilotStep } from './pilot.js'

export function PilotBar({ title, atHome, preview, width, edit, pickTitle, example, phone, save, home, feedback, undo, canUndo, explore }) {
  const step = pilotStep({ title, atHome, preview, width })
  const [number, task, hint, button, handler] = {
    return: [1, 'Return to the homepage', 'Your sample is still here. Go back to the headline to continue.', 'Edit homepage', edit],
    edit: [1, 'Invite neighbors to the garden', 'Type your invitation in the blue outline or try “' + exampleTitle + '”', 'Edit headline', pickTitle],
    preview: [2, 'Check your new headline', 'See how your invitation will look to someone visiting on a phone.', 'Preview on phone', phone],
    download: [3, 'Keep a copy you can edit', 'Check the line breaks, then save the sample to your device. Nothing goes live.', 'Download editable copy', save],
  }[step]
  return <>
    <header className="bar pilotHeader">
      <div className="row brand">
        <button className="mark toLanding" onClick={home} aria-label="Back to Foldmark home">
          <Logo/><b>Foldmark</b><span><I n="back" size={15}/>Home</span>
        </button>
        <span className="sampleFlag">Practice site<span> · Nothing goes live</span></span>
      </div>
      <div className="row">
        {!preview && <Btn i="undo" label="Undo" disabled={!canUndo} onClick={undo}/>}
        <Btn onClick={feedback}>Feedback</Btn>
        <Btn className="border" onClick={explore}>Full editor</Btn>
      </div>
    </header>
    <section className="tour pilotSteps" aria-label="Practice with Eastbank Garden">
      <div className="tourText" aria-live="polite">
        <div><span className="stepno">{number} of 3</span><b>{task}</b></div>
        <p>{hint}</p>
      </div>
      <div className="row">
        {step === 'edit' && <Btn className="border" onClick={example}>Use example</Btn>}
        {step === 'download' && <Btn i="edit" className="border" onClick={edit}>Edit</Btn>}
        <Btn className="primary" onClick={handler}>{button}<I n={step === 'download' ? 'download' : 'arrow'}/></Btn>
      </div>
    </section>
  </>
}

export function PilotFeedback({ client, downloaded, close, explore, home, retry }) {
  const [copied, set] = useState('')
  const questions = 'Where, if anywhere, did you get stuck?\n\nWhat did you expect saving the copy to do?\n\nWhat’s one website update you’d like to handle yourself?'
  return <Modal title={downloaded ? 'Check your downloads' : 'How did it go?'} close={close}>
    {downloaded && <div className="summary">
      {client ? <b>Return to your invitation, choose Open saved copy and select Foldmark-{client.slug}.html.</b>
        : <b>Open Foldmark-editor.html in a browser to keep editing.</b>}
      <p>Nothing was published. If the download was blocked, allow it for this site or skip this step.</p>
      <Btn i="download" className="border" onClick={retry}>Download again</Btn>
    </div>}
    <p>Reply to the person who invited you. A sentence or two is enough. Please leave out names, private details and files.</p>
    <ul className="pilotQuestions">{questions.split('\n\n').map(q=><li key={q}>{q}</li>)}</ul>
    <Btn className="border full" i="copy" onClick={async()=>{
      try { await navigator.clipboard.writeText(questions); set('Copied. Paste the questions into your reply.') }
      catch { set('Select the questions above to copy them.') }
    }}>Copy questions</Btn>
    {copied && <p role="status">{copied}</p>}
    <div className="row end">
      <Btn onClick={home}>{client ? 'Back to invitation' : 'Foldmark home'}</Btn>
      <Btn className="primary" onClick={explore}>Explore the editor <I n="arrow"/></Btn>
    </div>
  </Modal>
}
