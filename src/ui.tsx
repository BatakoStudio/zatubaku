import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react'
import { createLucideIcon, CircleHelp, FlaskConical, Leaf, PawPrint, Sparkles, Star, Utensils, X } from 'lucide-react'

export const BakuProfile = createLucideIcon('BakuProfile', [
  ['path', { d: 'M4 19v-4a7 7 0 0 1 3-5.7L6.5 7a2 2 0 0 1 3.8-1.2l.8 2.2h1a6 6 0 0 1 5.6 3.8l1.2 3.1a2 2 0 0 0 2 1.1 2 2 0 0 1-.4 4h-2.6a6 6 0 0 1-4.6-2.1L12 16', key: 'outline' }],
  ['path', { d: 'M13.5 12h.01', key: 'eye' }],
])


const icons = { 動物: PawPrint, 宇宙: Star, 科学: FlaskConical, 植物: Leaf, 食べ物: Utensils }
const colors: Record<string, string> = { 動物: 'mint', 宇宙: 'lilac', 科学: 'peach', 植物: 'mint', 食べ物: 'peach' }

export function AiBadge() {
  return <span className="ai-badge" role="img" aria-label="AI生成" title="AI生成"><Sparkles size={13} aria-hidden /></span>
}

export function Category({ name }: { name: string }) {
  const Icon = icons[name as keyof typeof icons] ?? CircleHelp
  return <span className={`category ${colors[name] ?? 'lilac'}`}><Icon size={13} aria-hidden />{name}</span>
}

export function Modal({ title, children, onClose, cloud = false, peeker = false, animation }: {
  title: string; children: ReactNode; onClose: () => void; cloud?: boolean; peeker?: boolean; animation?: 'bite' | 'release'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    if (cloud) heading.current?.focus({ preventScroll: true })
    return () => dialog?.close()
  }, [cloud])
  return <dialog ref={ref} className={`modal${cloud ? ' cloud-modal' : ''}${peeker ? ' cloud-with-peeker' : ''}${animation === 'bite' ? ' cloud-bitten' : ''}${animation === 'release' ? ' cloud-releasing' : ''}`} aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    {peeker && <CloudPeeker />}
    {cloud && <div className="modal-cloud-outline" aria-hidden>
      <CloudShape variant={3} />
      <CloudShape variant={1} />
    </div>}
    <div className="modal-content">
      {!cloud && <button className="icon-button modal-close" aria-label="閉じる" onClick={onClose}><X size={22} /></button>}
      <h2 id="modal-title" ref={heading} tabIndex={cloud ? -1 : undefined}>{title}</h2>
      {children}
    </div>
    {peeker && <CloudPeeker front />}
    {animation === 'bite' && <CloudMist />}
    {animation === 'release' && <ReleasedCloud title={title} />}
  </dialog>
}

function CloudPeeker({ front = false }: { front?: boolean }) {
  if (!front) return <svg className="cloud-peeker" viewBox="0 0 166 136" aria-hidden focusable="false">
    <path d="M153 105c-3-21-15-33-35-38-19-6-49 3-59 22l-9 26 100 5Z" fill="#413448" stroke="#271e33" strokeWidth="3" />
    <path d="M110 68c-8 3-11 10-10 19 1 10 6 20 13 29l22 2c-6-11-9-22-7-34l2-15Z" fill="#f3e8db" />
  </svg>
  return <svg className="cloud-peeker-front" viewBox="0 0 166 136" aria-hidden focusable="false">
    <g className="peeker-paws">
      <path d="M76 78c-10-5-18 6-20 18-2 5-3 13 1 16 6 5 16 1 20-6 5-8 8-23-1-28Zm44 11c-7-8-16 2-18 12-2 5-3 13 1 17 5 5 14 4 19-1 6-7 7-20-2-28Z"
        fill="#50435b" stroke="#33263c" strokeWidth="2.3" />
      <path d="m61 108 2-2m3 4 2-2m39 6 2-2m3 4 2-2" stroke="#d0afc4" fill="none" strokeWidth="1.4" strokeLinecap="round" />
    </g>
    <g className="peeker-head">
      <path d="M72 48C58 43 52 30 55 19c3-9 11-10 16-2 5 7 5 14 9 23m13-2c4-14 10-22 17-20 8 3 5 16-2 27" fill="#494054" stroke="#2b2235" strokeWidth="3" />
      <path d="M65 36c-5-6-6-14-3-15 3 0 6 5 8 13m33 1c2-5 4-8 6-8 2 1 0 5-2 9" fill="#c797a9" />
      <path className="peeker-jaw" d="M33 75c3-6 12-5 19-4 8-2 16-1 22 4 0 7-8 16-20 20-10 4-20 2-22-5-1-4 3-7 9-7-6-2-9-4-8-8Z" fill="#292137" />
      <path d="M117 62c1-20-18-32-38-29-18 1-31 12-38 25-4 7-10 14-21 16-7 1-9 8-5 12 5 5 17 5 28 1 7-2 14-8 20-10 10 7 18 10 27 10 13-1 28-11 27-25Z"
        fill="#50445d" stroke="#2b2235" strokeWidth="3" />
      <path d="M59 54q5-4 11 0m-46 27 3-1" fill="none" stroke="#f7eaf6" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="63" cy="55" r="1.45" fill="#f7eaf6" />
      <ellipse cx="76" cy="65" rx="8" ry="4" fill="#dc96ae" opacity=".72" />
    </g>
  </svg>
}

function CloudMist() {
  return <div className="cloud-mist" aria-hidden>
    {Array.from({ length: 26 }, (_, index) => {
      const angle = index * 2.39996
      const x = Math.cos(angle)
      const y = Math.sin(angle)
      const distance = 9 + index % 7 * 1.8
      return <span key={index} style={{
        '--mist-x': `${50 + x * (27 + index % 4 * 4)}%`,
        '--mist-y': `${50 + y * (27 + index % 5 * 4)}%`,
        '--mist-dx': `${x * distance}vmin`,
        '--mist-dy': `${y * distance}vmin`,
        '--mist-size': `${15 + index % 8 * 7}px`,
        '--mist-delay': index % 3 === 0 ? '.40s' : '.13s',
      } as CSSProperties} />
    })}
  </div>
}

const cloudPaths = [
  'M51 129C21 129 7 111 10 91C13 74 28 65 44 64C47 41 66 29 84 31C91 10 111 2 131 10C143 14 150 25 154 33C166 22 183 24 194 38C208 33 224 44 228 60C248 63 256 80 251 100C247 119 229 130 206 130Z',
  'M56 130C32 132 13 124 8 108C0 88 16 66 36 65C41 49 57 39 73 40C76 19 94 8 113 11C133 11 146 23 150 41C163 31 182 34 191 42C208 32 228 45 230 59C253 65 260 83 253 102C247 121 236 132 209 132Z',
  'M52 128C23 128 6 114 8 93C10 76 19 66 38 62C43 42 61 33 78 38C88 24 101 21 117 25C125 8 147 3 165 9C177 14 186 26 189 37C206 38 220 46 226 64C244 66 253 79 251 97C250 116 235 128 207 130Z',
  'M54 132C26 132 9 118 8 98C7 78 20 66 39 63C42 43 57 31 75 33C80 16 96 8 113 9C130 10 142 17 151 31C164 20 183 23 197 34C215 34 228 46 229 66C246 70 254 83 251 101C248 119 234 132 205 132Z',
  'M53 130C25 131 9 119 8 97C8 83 17 70 34 62C33 41 53 26 72 29C86 30 95 41 98 42C106 21 133 15 151 27C159 17 174 11 188 17C201 23 207 35 206 45C222 45 232 55 234 69C246 73 254 84 249 103C245 121 229 129 207 131Z',
  'M48 130C25 129 8 117 8 98C8 80 18 66 35 64C41 50 54 45 66 46C69 31 83 24 98 27C104 9 124 4 143 10C158 14 168 26 171 38C188 29 208 38 213 53C228 50 242 58 246 73C259 86 253 108 243 118C233 129 218 131 202 131Z',
  'M52 129C22 130 9 119 8 98C6 80 19 66 37 64C41 45 55 37 70 37C84 17 102 16 119 24C129 7 150 4 168 12C184 19 189 30 191 41C206 37 220 48 223 61C247 64 256 82 251 101C246 120 231 130 205 130Z',
  'M50 130C28 130 9 116 8 98C7 80 19 64 37 62C40 47 50 38 65 37C68 19 87 9 103 12C121 14 130 25 132 37C146 25 164 27 177 39C189 26 207 31 219 43C227 51 229 57 228 64C248 67 255 86 251 100C248 120 230 130 207 130Z',
]

export function CloudShape({ variant }: { variant: number }) {
  const fill = useId()
  return <svg className="cloud-shape" viewBox="0 0 260 140" preserveAspectRatio="none" aria-hidden focusable="false">
    <defs><linearGradient id={fill} x2="0" y2="1">
      <stop stopColor="var(--cloud-highlight, #fffbff)" />
      <stop offset="1" stopColor="var(--cloud-base, #d6cbf0)" />
    </linearGradient></defs>
    <path d={cloudPaths[variant]} fill={`url(#${fill})`} stroke="#fff" strokeOpacity=".56" strokeWidth="1.4" />
  </svg>
}

export function ReleasedCloud({ title }: { title: string }) {
  return <div className="released-cloud" aria-hidden>
    <CloudShape variant={3} />
    <span>{title}</span>
  </div>
}

const stars = Array.from({ length: 126 }, (_, i) => ({
  x: (i * 137.508) % 1000,
  y: (21 + i * 83.19 + i * i * 19.17) % 620,
  radius: i % 17 === 0 ? 1.9 : i % 5 === 0 ? 1.15 : .63,
  opacity: .18 + (i % 9) * .082,
}))

export function BiteIcon() {
  return <svg className="bite-icon" viewBox="0 0 32 32" width="31" height="31" fill="none" aria-hidden>
    <path d="M24.5 11.7a4 4 0 0 0-2.6 5.1 3 3 0 0 0 4.6 2.4 6 6 0 0 1-6 5.7H8.4a5.4 5.4 0 0 1-.6-10.8 6.4 6.4 0 0 1 9.9-4.4 4.8 4.8 0 0 1 6.8 2Z"
      fill="#fff6d8" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="m26 5 1.5 1.5M30 10l-1.8 1.2M28 15.5l1.5.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
}

function HungryBaku() {
  return <g className="moon-baku">
    <path d="M104 155c-12 2-30-3-31-11-1-5 5-8 8-5" fill="none" stroke="#35313e" strokeWidth="6" strokeLinecap="round" />
    <g className="baku-body">
      <path d="M101 153c-3-22 15-39 45-39 27 0 49 8 62 27 13 20 3 42-18 48-23 6-66 2-80-10-8-7-11-17-9-26Z"
        fill="#302c3b" stroke="#251f30" strokeWidth="3" />
      <path d="M132 116c-9 6-16 18-18 31s3 28 13 40c13 4 30 5 47 4-9-10-15-23-13-36 1-13 6-25 11-38-12-4-27-5-40-1Z"
        fill="#f2e8d5" />
      <path d="M123 138c2-7 6-13 12-16M149 120c5 0 9 1 13 2" fill="none" stroke="#fff7eb" strokeOpacity=".77" strokeWidth="2" strokeLinecap="round" />
      <path d="M174 126c9 2 17 6 24 12" fill="none" stroke="#746575" strokeOpacity=".55" strokeWidth="2.5" strokeLinecap="round" />
    </g>
    <path d="M117 163c-9-6-19-1-19 7-1 7 6 8 9 13 1 5-6 13-3 18 4 6 12 3 16-4 6-10 5-28-3-34Z"
      fill="#393242" stroke="#251f30" strokeWidth="2.1" />
    <path d="m108 198 2-2m4 3 2-4" fill="none" stroke="#ae92a0" strokeLinecap="round" strokeWidth="1.3" />
    <path d="M182 173c-12 3-16 10-14 16 1 5 7 6 10 9 4 5-4 12 1 16 6 5 13-1 17-7 8-12 0-33-14-34Z"
      fill="#3b3445" stroke="#251f30" strokeWidth="2.1" />
    <path d="m182 210 2-3m4 2 2-3" fill="none" stroke="#ae92a0" strokeLinecap="round" strokeWidth="1.3" />
    <path d="M176 170c-4-16-1-32 13-41 10-6 24-6 29 3 5 8-3 17-10 25l-13 21Z" fill="#302c3b" stroke="#251f30" strokeWidth="2.3" />
    <g transform="translate(0 -9) rotate(-12 189 153)">
      <g className="baku-face">
        <g className="baku-ear">
          <path d="M190 141c-11-6-14-16-11-21 4-6 13 0 18 15Z" fill="#342d3d" stroke="#251f30" strokeWidth="2" />
          <path d="M188 134c-4-3-6-7-5-9 2-2 5 2 8 7Z" fill="#b78889" />
        </g>
        <path d="M208 137c-1-9 2-15 7-15 5 0 7 7 6 16Z" fill="#40354a" stroke="#251f30" strokeWidth="2" />
        <path className="baku-jaw" d="M214 167c8-2 14 1 24 3 4 1 8 0 10 3 2 4-1 8-7 10-11 3-21 0-29-7Z" fill="#262233" />
        <path d="M184 154c1-16 13-24 29-22 16 1 25 12 29 24 2 4 5 6 11 7 4 2 5 7 3 10-4 7-17 8-25 3-3-2-6-6-8-7-10 6-24 7-33 0-4-4-7-10-6-15Z"
          fill="#40384b" stroke="#251f30" strokeWidth="2.5" />
        <path d="M209 146q4-4 9-3" fill="none" stroke="#e4c3bd" strokeWidth="1.6" strokeLinecap="round" />
        <g className="hungry-eye">
          <ellipse cx="215" cy="151" rx="5.6" ry="4.4" fill="#fff0d7" />
          <ellipse cx="217" cy="150.5" rx="2.6" ry="3.25" fill="#282033" />
          <circle cx="218" cy="149" r=".85" fill="#fff8eb" />
        </g>
        <ellipse cx="216" cy="161" rx="7" ry="3.8" fill="#c89094" opacity=".72" />
        <path d="M250 168q-1-1.5-3-1" fill="none" stroke="#d6b8b7" strokeWidth="1.5" strokeLinecap="round" />
        <path className="hungry-lick" d="M242 177q5 3 9-1" fill="none" stroke="#edafbc" strokeWidth="2.1" strokeLinecap="round" />
      </g>
    </g>
    <g className="baku-belly-paw">
      <path d="M198 173c-7-3-18 1-19 6-1 6 3 10 8 11 5 2 12-3 18-3 5-1 9 4 14 2 4-2 5-6 2-9-5-5-17-4-23-7Z" fill="#4f4057" stroke="#2d2638" strokeWidth="1.8" />
      <path d="m187 182 3-1m-2 4 3-1" fill="none" stroke="#c0a4ad" strokeLinecap="round" strokeWidth="1.2" />
    </g>
    <g className="baku-sniff" fill="none" stroke="#e9d9ef" strokeWidth="1.5" strokeLinecap="round">
      <path d="M261 144q8-6 14-2m-11 8q9-4 14-1" />
    </g>
    <g className="hungry-rumble" fill="none" stroke="#775580" strokeWidth="2" strokeLinecap="round">
      <path d="M132 152q-5 4 0 8m7-11q-6 7 0 13m7-10q-4 4 0 8" />
    </g>
    <g className="hungry-dream" fill="#f9e9d9">
      <circle cx="261" cy="153" r="1.7" /><circle cx="269" cy="143" r="2.5" /><circle cx="277" cy="131" r="3.3" />
      <path d="M275 118c-5-1-7-5-5-9 1-3 4-4 6-4 3-7 12-8 15-2 5-2 10 1 10 5 4 0 6 3 4 6-2 4-7 5-12 5Z" />
      <path d="m307 94 1.2 3.8 3.8 1.2-3.8 1.2-1.2 3.8-1.2-3.8-3.8-1.2 3.8-1.2Z" fill="#f9d597" />
    </g>
  </g>
}

function DreamBite() {
  return <g className="dream-bite" transform="translate(0 -21)">
    <path className="bite-puff" d="M251 169c-8 0-10-10-4-14 2-2 4-2 6-2 3-8 13-9 17-2 6-4 14 1 13 7 5 0 7 4 5 8-2 4-7 5-13 4Z"
      fill="#fff4cf" stroke="#ffe2a8" strokeWidth="1" />
    <path className="bite-remnant" d="M269 151c6-4 14 1 13 7 5 0 7 4 5 8-2 4-7 5-13 4l-9-1c3-1 4-4 3-7 4-4 3-8 1-11Z"
      fill="#fff4cf" stroke="#ffe2a8" strokeWidth="1" />
    <g className="bite-crumbs" fill="#ffe3a7">
      <path d="M265 149l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" />
      <circle cx="278" cy="163" r="2.7" /><circle cx="267" cy="175" r="1.9" /><circle cx="284" cy="153" r="1.7" />
    </g>
  </g>
}

export function StarField() {
  return <svg className="star-field" viewBox="0 0 1000 620" preserveAspectRatio="xMidYMid slice" aria-hidden focusable="false">
      {stars.map((star, i) => <circle key={i} cx={star.x} cy={star.y} r={star.radius} opacity={star.opacity}
        fill={i % 5 === 0 ? '#ffdfa4' : '#ebdfff'} />)}
      <path d="M69 202l29-39 51 18 41-16M765 284l46-26 40 20 10-46" fill="none" stroke="#b8a2ef" strokeOpacity=".23" />
      <path d="M234 411v22m-11-11h22M708 126v22m-11-11h22M900 442v15m-7-7h14M407 78v16m-8-8h16" stroke="#f3dcaf" strokeOpacity=".73" strokeLinecap="round" />
  </svg>
}

export function BellyContours() {
  return <svg className="belly-contours" viewBox="0 0 820 520" preserveAspectRatio="none" aria-hidden focusable="false">
    <g fill="none" strokeLinecap="round">
      <path d="M-42 174C19 108 84 126 149 77 223 22 218-8 334-13m-16 552c177-86 270-3 366-77 62-48 89-92 163-96"
        stroke="#e1b4d6" strokeWidth="22" opacity=".065" />
      <path d="M-40 198C53 106 82 154 169 88 212 57 248 17 315 9M381 551c164-70 214 12 326-72 59-44 106-111 166-93"
        stroke="#edb99c" strokeWidth="2" opacity=".32" />
      <path d="M567-34c65 52 108 26 152 81 57 70 42 124 122 183M-42 345c70 29 50 99 129 118 45 11 64 16 94 60"
        stroke="#b694e3" strokeWidth="3" opacity=".33" />
    </g>
    <g fill="#ffe5ae" opacity=".61">
      <path d="m760 161 2 6 6 2-6 2-2 6-2-6-6-2 6-2Zm-670 218 1.5 4.5 4.5 1.5-4.5 1.5-1.5 4.5-1.5-4.5-4.5-1.5 4.5-1.5Z" />
      <circle cx="690" cy="475" r="3" /><circle cx="100" cy="96" r="2.4" /><circle cx="786" cy="283" r="2" /><circle cx="56" cy="429" r="2.7" />
    </g>
  </svg>
}

export function Landscape({ bite }: { bite: number | null }) {
  return <div className="landscape">
    <StarField />
    <div className="moon-perch">
      <svg className={`crescent ${bite === null ? '' : 'is-biting'}`} viewBox="0 0 284 270" aria-hidden focusable="false">
        <defs>
          <linearGradient id="moon-gold" x2=".65" y2="1">
            <stop stopColor="#fff5ce" /><stop offset=".58" stopColor="#ffe0a0" /><stop offset="1" stopColor="#db9d6b" />
          </linearGradient>
          <clipPath id="moon-edge"><path d="M177 18C109-5 40 36 27 105C12 180 68 245 142 248C211 252 258 209 270 153C248 180 218 194 183 190C133 185 98 146 101 99C103 61 133 28 177 18Z" /></clipPath>
        </defs>
        <path d="M177 18C109-5 40 36 27 105C12 180 68 245 142 248C211 252 258 209 270 153C248 180 218 194 183 190C133 185 98 146 101 99C103 61 133 28 177 18Z"
          fill="url(#moon-gold)" stroke="#fff3cc" strokeWidth="2" />
        <g clipPath="url(#moon-edge)" fill="#b7795f" fillOpacity=".19">
          <ellipse cx="58" cy="121" rx="20" ry="14" transform="rotate(-24 58 121)" /><circle cx="75" cy="83" r="7" />
          <ellipse cx="103" cy="192" rx="22" ry="13" transform="rotate(19 103 192)" /><circle cx="75" cy="169" r="6" />
          <ellipse cx="174" cy="217" rx="15" ry="7" transform="rotate(-13 174 217)" /><circle cx="131" cy="216" r="4" />
        </g>
        <ellipse cx="175" cy="194" rx="53" ry="7" fill="#8f555d" opacity=".22" clipPath="url(#moon-edge)" />
        <HungryBaku />
        {bite !== null && <DreamBite key={bite} />}
      </svg>
      <a className="moon-baku-link" href="#history" aria-label="バクのお腹のなかをのぞく">
        <span aria-hidden>お腹のなか</span>
      </a>
    </div>
  </div>
}

interface TurnstileWidget {
  render(element: HTMLElement, options: {
    sitekey: string; action: string; size?: 'compact'; callback: (token: string) => void;
    'expired-callback': () => void; 'error-callback': () => void;
  }): string
  remove(id: string): void
}

declare global { interface Window { turnstile?: TurnstileWidget } }
let turnstileScript: Promise<TurnstileWidget> | undefined

function getTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  turnstileScript ??= new Promise<TurnstileWidget>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error('確認機能を読み込めませんでした。'))
    script.onerror = () => { script.remove(); reject(new Error('確認機能を読み込めませんでした。')) }
    document.head.appendChild(script)
  }).catch(error => { turnstileScript = undefined; throw error })
  return turnstileScript
}

export function Turnstile({ siteKey, action, size, onToken }: {
  siteKey: string; action: string; size?: 'compact'; onToken: (token: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const message = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!siteKey) return
    let active = true
    let widget: string | undefined
    getTurnstile().then(turnstile => {
      if (ref.current && active) widget = turnstile.render(ref.current, {
        sitekey: siteKey, action, size, callback: onToken,
        'expired-callback': () => onToken(''), 'error-callback': () => onToken(''),
      })
    }).catch(() => { if (active && message.current) message.current.textContent = '確認機能を読み込めませんでした。' })
    return () => {
      active = false
      if (widget !== undefined) window.turnstile?.remove(widget)
    }
  }, [action, onToken, siteKey, size])
  return <><div ref={ref} className="turnstile-widget" /><p ref={message} role="status">{siteKey ? '' : '確認機能は現在準備中です。'}</p></>
}
