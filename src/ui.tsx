import { useEffect, useRef, type ReactNode } from 'react'
import { CircleHelp, Cloud, FlaskConical, Leaf, PawPrint, Sparkles, Star, Utensils, X } from 'lucide-react'

const icons = { 動物: PawPrint, 宇宙: Star, 科学: FlaskConical, 植物: Leaf, 食べ物: Utensils }
const colors: Record<string, string> = { 動物: 'mint', 宇宙: 'lilac', 科学: 'peach', 植物: 'mint', 食べ物: 'peach' }

export function Category({ name }: { name: string }) {
  const Icon = icons[name as keyof typeof icons] ?? CircleHelp
  return <span className={`category ${colors[name] ?? 'lilac'}`}><Icon size={13} aria-hidden />{name}</span>
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} className="modal" aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="modal-content">
      <button className="icon-button modal-close" aria-label="閉じる" onClick={onClose}><X size={22} /></button>
      <h2 id="modal-title">{title}</h2>
      {children}
    </div>
  </dialog>
}

export function Landscape({ eating }: { eating: boolean }) {
  return <div className="landscape" aria-hidden>
    <div className="hill hill-back" /><div className="hill hill-left" /><div className="hill hill-right" />
    <Cloud className="sky-cloud sky-one" /><Cloud className="sky-cloud sky-two" />
    <Sparkles className="sky-star star-one" /><Sparkles className="sky-star star-two" />
    <span className="sky-dot dot-one" /><span className="sky-dot dot-two" /><span className="sky-dot dot-three" />
    <span className="grass grass-left">⌞╵</span><span className="grass grass-right">╵⌟</span>
    <div className={`mascot ${eating ? 'munch' : ''}`}>
      <img src="/baku.svg" alt="" width="300" height="215" />
      {eating && <span className="crumbs"><Sparkles size={29} /></span>}
    </div>
  </div>
}

interface TurnstileWidget {
  render(element: HTMLElement, options: {
    sitekey: string; action: string; callback: (token: string) => void;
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

export function Turnstile({ siteKey, action, onToken }: { siteKey: string; action: string; onToken: (token: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const message = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!siteKey) return
    let active = true
    let widget: string | undefined
    getTurnstile().then(turnstile => {
      if (ref.current && active) widget = turnstile.render(ref.current, {
        sitekey: siteKey, action, callback: onToken,
        'expired-callback': () => onToken(''), 'error-callback': () => onToken(''),
      })
    }).catch(() => { if (active && message.current) message.current.textContent = '確認機能を読み込めませんでした。' })
    return () => {
      active = false
      if (widget !== undefined) window.turnstile?.remove(widget)
    }
  }, [action, onToken, siteKey])
  return <><div ref={ref} /><p ref={message} role="status">{siteKey ? '' : '確認機能は現在準備中です。'}</p></>
}
