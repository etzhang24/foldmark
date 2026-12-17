import React, { useRef, useEffect, useState } from 'react'
import { readPicture } from './data.js'
import { photo } from './Public.jsx'
const paths = {
  folder: 'M3 6h7l2 2h9v12H3z',
  file: 'M5 3h9l5 5v13H5ZM14 3v6h5',
  home: 'm3 10 9-7 9 7v10h-7v-6h-4v6H3Z',
  plus: 'M5 12h14M12 5v14',
  close: 'M6 6l12 12M18 6 6 18',
  up: 'm5 15 7-7 7 7',
  down: 'm5 9 7 7 7-7',
  right: 'm9 5 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  send: 'M12 20V4m-7 7 7-7 7 7',
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 1 1 0 12',
  redo: 'm16 4 5 5-5 5m5-5H10a6 6 0 1 0 0 12',
  desktop: 'M3 4h18v13H3ZM9 21h6m-3-4v4',
  tablet: 'M5 2h14v20H5zM11 19h2',
  phone: 'M6 2h12v20H6zM11 19h2',
  eye: 'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  pages: 'M8 3h12v14H8zM4 7v14h12',
  database: 'M3 6c0-5 18-5 18 0S3 11 3 6v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',
  style: 'M12 21a9 9 0 1 1 9-9q0 3-4 3h-3q-2 0-1 3t-1 3ZM7 11h1m1-4h1m4 0h1m1 4h1',
  hero: 'M3 4h18v16H3zM3 9h18M12 9v11',
  collection: 'M3 3h7v7H3zM14 3h7v7h-7ZM3 14h7v7H3zM14 14h7v7h-7Z',
  text: 'M4 8V4h16v4m-8-4v16m-4 0h8',
  photo: 'M3 4h18v16H3zM3 18l6-6 4 4 3-3 5 5M15 9h1',
  link: 'm9 15 6-6m-4-2 2-2a4.24 4.24 0 1 1 6 6l-3 3m-3 3-2 2a4.24 4.24 0 1 1-6-6l3-3',
  banner: 'M3 9h5l12-5v16L8 15H3zm5 0v6m-3 0 2 5h3l-2-5',
  faq: 'M3 4h18v13H9l-6 4ZM8 8h8m-8 5h4',
  check: 'm4 13 5 5 11-12',
  history: 'M3 5v6h6M3 11a9 9 0 1 1 2 7M12 7v6l4 2',
  trash: 'M3 6h18M9 3h6M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  copy: 'M8 8h12v13H8zM4 16V3h11',
  download: 'M12 3v12m-6-6 6 6 6-6M3 16v5h18v-5',
  upload: 'M12 15V3m-6 6 6-6 6 6M3 16v5h18v-5',
  builder: 'M3 8l9-5 9 5-9 5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  menu: 'M4 6h16M4 12h16M4 18h16',
  settings: 'M3 7h12m4 0h2M3 17h3m4 0h11M15 4h4v6h-4zM6 14h4v6H6z',
  edit: 'M4 16 16 4l4 4L8 20H4zm10-10 4 4',
  warning: 'M12 3 2 21h20Zm0 6v5m0 3v.1',
  dots: 'M5 12h.3m6.7 0h.3m6.7 0h.3',
  grip: 'M9 6v.2m0 6v.2m0 6v.2M15 6v.2m0 6v.2m0 6v.2',
}
export function I({ n, size = 16 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={['dots', 'grip'].includes(n) ? 3 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[n] || paths.link} />
    </svg>
  )
}
export function Logo() {
  return (
    <svg width="30" height="29" viewBox="0 0 32 30" aria-hidden="true">
      <path d="M2 8 24 1l6 5-22 7v15l-6-5Z" fill="#254eea" />
      <path d="M10 14.5 26 9v6l-16 5.3zm0 8 11-3.7v5.9L10 28.4z" fill="#254eea" />
    </svg>
  )
}
export function Btn({ i, label, children, className = '', ...props }) {
  return (
    <button
      type="button"
      className={'btn ' + className + (!children ? ' icon' : '')}
      title={label}
      aria-label={label}
      {...props}
    >
      {i && <I n={i} />}
      {children}
    </button>
  )
}
export function Field({
  label,
  value,
  set,
  type = 'text',
  options,
  placeholder,
  children,
  ...props
}) {
  const Tag = options ? 'select' : type === 'area' ? 'textarea' : 'input'
  return (
    <label className="field">
      <span>{label}</span>
      {children || (
        <Tag
          type={Tag === 'input' ? type : undefined}
          value={value ?? ''}
          onChange={(e) => set(e.target.value)}
          placeholder={placeholder}
          {...props}
        >
          {options?.map((x) =>
            Array.isArray(x) ? (
              <option key={x[0]} value={x[0]}>
                {x[1]}
              </option>
            ) : (
              <option key={x} value={x}>
                {x}
              </option>
            ),
          )}
        </Tag>
      )}
    </label>
  )
}
export function Picture({ label = 'Image', value, set, alert }) {
  const ref = useRef()
  return (
    <div className="picture">
      <span>{label}</span>
      {photo(value) && <img alt="" src={photo(value)} />}
      <div className="row">
        <input
          ref={ref}
          type="file"
          hidden
          accept="image/jpeg,image/webp,image/png"
          aria-label={label}
          onChange={async (e) => {
            const f = e.currentTarget.files[0]
            e.currentTarget.value = ''
            if (f)
              try {
                set(await readPicture(f))
              } catch (err) {
                alert(err.message)
              }
          }}
        />
        <Btn className="border" i="upload" onClick={() => ref.current.click()}>
          {value ? 'Replace' : 'Upload'}
        </Btn>
        {value && <Btn className="danger" i="trash" label="Remove image" onClick={() => set('')} />}
      </div>
    </div>
  )
}
export function Modal({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="modal">
        <div className="row between">
          <h2>{title}</h2>
          <Btn i="close" label="Close" onClick={close} />
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Check({ value, set, children }) {
  return (
    <label className="check">
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} />
      {children}
    </label>
  )
}
