import React from 'react'
import { Logo, Btn, I } from './ui.jsx'
import garden from './park.svg'

export function Welcome({ start, skip, bring, project, create }) {
  return (
    <div className="welcome">
      <div className="welcomeBody">
        <header>
          <span className="brand">
            <span className="mark">
              <Logo />
              <b>Foldmark</b>
            </span>
          </span>
          <span>Columbia Software Solutions</span>
        </header>
        <main>
          <section>
            <div className="caption">
              <i /> Website editor
            </div>
            <h1>
              A custom website
              <br />
              your team can run.
            </h1>
            <p>
              Update an event, change a photo or post an announcement right on your site. Switch to
              Design when you want to rearrange the page.
            </p>
            <div className="startRow">
              <Btn className="primary" onClick={skip}>
                {project ? 'Resume editing' : 'Open editor'} <I n="arrow" size={18} />
              </Btn>
              <Btn className="border" onClick={bring}>
                Open or import a site
              </Btn>
            </div>
            <div className="welcomeNote">
              {project ? (
                <>
                  Current draft · <b>{project}</b>
                </>
              ) : (
                'Try Eastbank Garden, a fictional nonprofit. No sign-in required.'
              )}
            </div>
            <div className="welcomeChoices">
              <button onClick={()=>location.assign(location.pathname+'?import=1')}>Keep original layout</button>
              <button onClick={start}>Start guided tour</button>
              <button onClick={create}>Create a new site</button>
            </div>
          </section>
          <figure aria-hidden="true">
            <img src={garden} alt="" />
            <figcaption>
              Eastbank Garden<span>Brooklyn, NY</span>
            </figcaption>
          </figure>
        </main>
        <footer>
          <span>Drafts save in this browser. You choose when to share.</span>
          <button onClick={skip}>
            {project ? 'Continue editing' : 'Explore the sample'} <I n="arrow" />
          </button>
        </footer>
      </div>
    </div>
  )
}

export function Tour({
  step,
  changed,
  example,
  next,
  make,
  apply,
  trySearch,
  finish,
  stop,
  returnHome,
  returnSearch,
  proposing,
}) {
  const [title, copy, action, handler] =
    step === 1 && returnHome
      ? [
          'Let’s start on the homepage.',
          'Return to the sample to edit its headline.',
          'Go to Home',
          returnHome,
        ]
      : step === 1
        ? [
            'Change the headline',
            changed
              ? 'Try dragging the blue grip to move the headline. Drag the corner to resize it.'
              : 'Select “A garden for everyone.” and type your own words, or try ours.',
            changed ? 'Next' : 'Use example',
            changed ? next : example,
          ]
        : step === 2 && proposing
          ? [
              'Check the proposal',
              'One change adds search to both Home and Programs.',
              'Apply & preview',
              apply,
            ]
          : step === 2
            ? [
                'Help visitors find a program',
                'Try the Builder request “Make Programs searchable”. You’ll see the change before you keep it.',
                'Preview change',
                make,
              ]
            : returnSearch
              ? [
                  'See the visitor view',
                  'Open Programs to try the new search box.',
                  'Go to Programs',
                  returnSearch,
                ]
              : [
                  'Try the new search',
                  'Enter “stories” in the search box below to find Garden stories.',
                  'Review & save',
                  finish,
                ]
  return (
    <section className="tour" aria-label="Guided tour">
      <div className="tourText" aria-live="polite">
        <div>
          <span className="stepno">{step} of 4</span>
          <b>{title}</b>
        </div>
        <p>{copy}</p>
      </div>
      <div className="row">
        {step === 3 && !returnSearch && (
          <Btn className="border" onClick={trySearch}>
            Try “stories”
          </Btn>
        )}
        <Btn className="primary" onClick={handler}>
          {action}
          <I n="arrow" />
        </Btn>
      </div>
      <Btn className="exitTour" label="Exit tour" i="close" onClick={stop} />
    </section>
  )
}
