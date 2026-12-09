import { adminSectionLabels, defaultReportSort, reportQueueLabels, reportQueues, submissionNotificationMaxAttempts,
  submissionNotificationWindowMs, type AdminSection, type ReportQueue, type ReportSort } from './admin-sections'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Clock, Cloud, ExternalLink, Fingerprint, Flag, Ghost, History, Mail, LogIn, Plus, Settings, Share2, Trash2 } from 'lucide-react'
import { api, ApiError, auth, type Config, type ModerationMatch, type Viewer } from './client'
import { AdminAppeals, ReportDecisionHistory, ReportModeration, type ReportUndoBatch } from './moderation-panels'
import { categories, limits, reportReasons, type Card, type OwnPost, type Post } from './content'
import { AiBadge, BakuProfile, BiteIcon, Category, CloudShape, Modal, ReleasedCloud, Turnstile } from './ui'

function Notice({ text }: { text: string }) {
  return text ? <p className="form-message" role="status">{text}</p> : null
}

function completeHttpsUrl(value: string) {
  const trimmed = value.trim()
  if (!trimmed || /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) || trimmed.startsWith('//')) return trimmed
  return `https://${trimmed}`
}

function tagOffsets(value: string) {
  const offsets: { start: number; end: number }[] = []
  let cursor = 0
  for (const tag of value.split(/[,、]/u)) {
    const trimmed = tag.trim()
    if (trimmed) {
      const start = cursor + tag.indexOf(trimmed)
      offsets.push({ start, end: start + trimmed.length })
    }
    cursor += tag.length + 1
  }
  return offsets
}

function focusPostField(
  match: ModerationMatch,
  title: HTMLInputElement | null,
  body: HTMLTextAreaElement | null,
  tags: HTMLInputElement | null,
) {
  const field = match.field === 'title' ? title : match.field === 'body' ? body : tags
  if (!field) return
  let start = match.start
  let end = match.end
  if (match.field === 'tags' && match.tagIndex !== undefined) {
    const offset = tagOffsets(tags?.value ?? '')[match.tagIndex]
    if (offset && start !== undefined && end !== undefined) {
      start += offset.start
      end += offset.start
    } else {
      start = undefined
      end = undefined
    }
  } else if (start !== undefined && end !== undefined) {
    const trimOffset = field.value.length - field.value.trimStart().length
    start += trimOffset
    end += trimOffset
  }
  field.focus()
  if (start !== undefined && end !== undefined) field.setSelectionRange(start, end)
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  function clear() { setMessage('') }
  async function run(action: () => Promise<unknown>, success = '') {
    setBusy(true)
    setMessage('')
    try { await action(); setMessage(success) } catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }
  return { busy, message, run, clear }
}

function requireSuccess(result: { error?: unknown }, message: string) {
  if (result.error) throw new Error(message)
}

async function registerPasskey(message: string, createSession = false) {
  const result = await auth.passkey.addPasskey({ createSession })
  if (result.error && 'code' in result.error && result.error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') {
    throw new Error('選択した保存先にはすでにパスキーが登録されています。別の保存先を選んでください。')
  }
  requireSuccess(result, message)
}

function Source({ url }: { url: string }) {
  return <a className="source" href={url} target="_blank" rel="noopener noreferrer">
    <ExternalLink size={15} />情報源を見る<span>{new URL(url).hostname}</span>
  </a>
}

function parsePostTags(value: string | null | undefined): string[] {
  if (!value) return []
  const tags: unknown = JSON.parse(value)
  return Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === 'string') : []
}

function AdminPostTaxonomy({ category, tags }: { category: string | null; tags: string[] }) {
  return <div className="admin-taxonomy">
    <div className="admin-taxonomy-field">
      <span className="admin-taxonomy-label">カテゴリ</span>
      <span className="admin-category-chip">{category || '不明'}</span>
    </div>
    <div className="admin-taxonomy-field">
      <span className="admin-taxonomy-label">タグ</span>
      <span className="admin-tag-list">
        {tags.length ? tags.map((tag, index) => <span className="admin-tag-chip" key={`${tag}-${index}`}>{tag}</span>)
          : <span className="admin-taxonomy-empty">なし</span>}
      </span>
    </div>
  </div>
}

const adminPostKindLabels = { ai: 'AI生成', official: '公式投稿', member: 'ユーザー投稿' }

function AdminPostTitle({ kind, title }: { kind: string | null; title: string }) {
  const known = kind === 'ai' || kind === 'official' || kind === 'member' ? kind : null
  return <span className="admin-case-title">
    {known && <span className="admin-badge admin-post-kind" data-kind={known}>{adminPostKindLabels[known]}</span>}
    <strong>{title}</strong>
  </span>
}

function reportHideDeadline(report: { post_status: string | null; post_hide_at: number | null }) {
  if (report.post_status === null) return { label: '対象投稿なし', dateLabel: null, date: null, expired: true }
  if (report.post_status === 'deleted') return { label: '投稿は削除済み', dateLabel: null, date: null, expired: true }
  if (report.post_status === 'hidden') return { label: '管理者による非公開', dateLabel: null, date: null, expired: true }
  if (report.post_status === 'report_hidden') {
    const date = report.post_hide_at === null ? null : new Date(report.post_hide_at).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })
    return { label: '通報による自動非表示済み', dateLabel: '非表示日時', date, expired: true }
  }
  if (report.post_hide_at !== null) {
    const date = new Date(report.post_hide_at).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })
    if (report.post_hide_at <= Date.now()) return { label: '公開期限到来', dateLabel: '期限日時', date, expired: true }
  }
  if (report.post_hide_at === null) return { label: '非表示期限なし', dateLabel: null, date: null, expired: false }
  const date = new Date(report.post_hide_at).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })
  return { label: '通報による自動非表示予定', dateLabel: '予定日時', date, expired: false }
}


type PostDetail = Post & { canReport: boolean; biteCounts: { named: number; anonymous: number } }

function BiteCounts({ named, anonymous }: { named: number; anonymous: number }) {
  return <div className="bite-counts">
    <span title="名のあるパクつき"><BakuProfile size={16} aria-hidden /><span className="sr-only">名のあるパクつき </span>{named}</span>
    <span title="名もなきパクつき"><Ghost size={16} aria-hidden /><span className="sr-only">名もなきパクつき </span>{anonymous}</span>
  </div>
}

export function Detail({ id, history, me, config, fullPage = false, onClose, onEat, onUneat }: {
  id: string; history: boolean; me: Viewer | null; config: Config; fullPage?: boolean;
  onClose: () => void; onEat: (post: Post) => Promise<void>; onUneat: (post: Post) => Promise<void>;
}) {
  const [post, setPost] = useState<PostDetail>()
  const [error, setError] = useState('')
  const [reporting, setReporting] = useState(false)
  const [reported, setReported] = useState(false)
  const [reason, setReason] = useState('misinformation')
  const [token, setToken] = useState('')
  const [reset, setReset] = useState(0)
  const [animation, setAnimation] = useState<'bite' | 'release'>()
  const action = useAction()
  useEffect(() => {
    let active = true
    void api<PostDetail>('posts/' + encodeURIComponent(id)).then(data => { if (active) setPost(data) })
      .catch((error: Error) => { if (active) setError(error.message) })
    return () => { active = false }
  }, [id, me?.id])

  useEffect(() => {
    if (!animation) return
    const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 180 : animation === 'release' ? 1180 : 940
    const timer = window.setTimeout(onClose, delay)
    return () => window.clearTimeout(timer)
  }, [animation, onClose])

  const title = post?.title ?? '雑学をのぞく'
  const content = <>
    {!post ? <p role="status">{error || '雑学を読み込んでいます…'}</p> : <article>
      <div className="detail-meta"><Category name={post.category} />
        {post.kind === 'ai' && <AiBadge />}
        <span>{post.kind === 'member' ? 'ユーザー投稿' : 'Zatubaku公式'}</span>
      </div>
      <BiteCounts {...post.biteCounts} />
      <p className="article-body" id={fullPage ? 'trivia-body' : undefined}>{post.body}</p>
      {post.tags.length > 0 && <p className="tags">{post.tags.map((tag, index) => <span key={index}>#{tag}</span>)}</p>}
      {post.source && <Source url={post.source} />}
      <div className="detail-actions">
        <button className={history ? "button release-button" : "button bite-button"} disabled={action.busy || !!animation} onClick={() =>
          void action.run(async () => {
            if (history) {
              await onUneat(post)
              setAnimation('release')
              return
            }
            await onEat(post)
            if (fullPage) onClose()
            else setAnimation('bite')
          })}>
          {history ? <ArrowUpRight size={20} aria-hidden /> : <BiteIcon />}{history ? '空に浮かべる' : 'ぱくっ'}
        </button>
      </div>
      <div className="detail-links">
        <button className="detail-link" onClick={() => void action.run(async () => {
          await navigator.clipboard.writeText(`${location.origin}/#post/${id}`)
        }, '雑学へのリンクをコピーしました。')}><Share2 size={14} />共有</button>
        {!fullPage && <a className="detail-link" href={`#post/${id}`}>記事ページで読む</a>}
        {me && post.canReport && !reported && <button className="detail-link" onClick={() => setReporting(!reporting)} aria-expanded={reporting}><Flag size={14} />通報</button>}
      </div>
      {me && post.canReport && reporting && <form className="panel nested form" onSubmit={event => {
        event.preventDefault()
        void action.run(async () => {
          try {
            await api(`posts/${id}/report`, 'POST', { reason, token })
            setReported(true)
            setReporting(false)
          } finally {
            setToken('')
            setReset(previous => previous + 1)
          }
        }, '通報を受け付けました。')
      }}>
        <label>通報理由<select value={reason} onChange={event => setReason(event.target.value)}>
          {Object.entries(reportReasons).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select></label>
        <Turnstile key={reset} siteKey={config.turnstile} action="report" onToken={setToken} />
        <button className="button secondary" disabled={!token || action.busy}>通報を送る</button>
      </form>}
      <Notice text={action.message} />
    </article>}
  </>
  if (fullPage) return <section>
    <a href="#sky" className="button secondary"><ArrowLeft size={16} />雑学の空に戻る</a>
    <PageHeading icon={<Cloud size={26} />} title={title} />
    <div className={animation === 'release' ? 'panel article-panel article-releasing' : 'panel article-panel'}>
      <div className="article-content">{content}</div>
      {animation === 'release' && <ReleasedCloud title={title} />}
    </div>
  </section>
  return <Modal title={title} onClose={onClose} cloud peeker={!history} animation={animation}>{content}</Modal>
}

export function HistoryPanel({ me, guest, revision, onPeek }: {
  me: Viewer | null; guest: string[]; revision: number; onPeek: (id: string) => void;
}) {
  const [items, setItems] = useState<Card[]>([])
  const [total, setTotal] = useState(0)
  const [next, setNext] = useState<string | number | null>(null)
  const [pending, setPending] = useState(true)
  const action = useAction()

  async function fetchPage(cursor?: string | number) {
    if (me) return api<{ items: Card[]; total: number; cursor: string | null }>(
      'history' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''))
    const offset = Number(cursor ?? 0)
    const data = await api<{ items: Card[] }>('guest-history', 'POST', { ids: guest.slice(offset, offset + 50) })
    const byId = new Map(data.items.map(post => [post.id, post]))
    return { items: guest.slice(offset, offset + 50).flatMap(id => byId.get(id) ?? []), total: guest.length,
      cursor: offset + 50 < guest.length ? offset + 50 : null }
  }

  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setPending(true)
    setError('')
    void fetchPage().then(data => {
      if (!active) return
      setItems(data.items)
      setTotal(data.total)
      setNext(data.cursor)
    }).catch((error: Error) => { if (active) { setError(error.message); setItems([]) } })
      .finally(() => { if (active) setPending(false) })
    return () => { active = false }
  }, [me?.id, guest, revision])

  return <section className="history-page">
    <div className="history-heading">
      <PageHeading icon={<History size={23} />} title="お腹のなか">バクが食べた雑学を、もう一度のぞいてみよう。</PageHeading>
      <div className="history-summary">
        <CloudShape variant={5} />
        <span>食べた雑学</span>
        <strong>{total}<small> 件</small></strong>
      </div>
    </div>
    <Notice text={action.message || error} />
    {pending ? <p className="fine" role="status">履歴を読み込んでいます…</p> : items.length > 0 ?
      <ul className="card-list">{items.map(post => <li key={post.id}>
        <button className="panel row-card" onClick={() => onPeek(post.id)}>
          <Cloud className="history-card-icon" size={22} aria-hidden />
          <span className="history-card-title">
            <span className="cloud-category"><Category name={post.category} />{post.kind === 'ai' && <AiBadge />}</span>
            <span>{post.title}</span>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
      </li>)}</ul> : !error && <div className="panel blank"><Cloud size={28} /><p>いま読める雑学はありません。</p></div>}
    {next !== null && <button className="button secondary" disabled={action.busy} onClick={() => void action.run(async () => {
      const data = await fetchPage(next)
      setItems(previous => [...new Map([...previous, ...data.items].map(post => [post.id, post])).values()])
      setTotal(data.total)
      setNext(data.cursor)
    })}>もっと見る</button>}
    {!me && <p className="fine">この端末に履歴を保存しています。ログインすると、別の端末でも履歴を見られます。</p>}
  </section>
}

function PageHeading({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <header className="page-heading"><span>{icon}</span><h1>{title}</h1>{children && <p>{children}</p>}</header>
}

function GoogleButton({ action }: { action: ReturnType<typeof useAction> }) {
  return <button className="button primary" disabled={action.busy} onClick={() => void action.run(async () => {
    requireSuccess(await auth.signIn.social({ provider: 'google', callbackURL: '/#sky', errorCallbackURL: '/#account' }),
      'Google ログインを開始できませんでした。')
  })}><LogIn size={18} />Googleで続ける</button>
}

export function RegistrationPanel({ config, refreshMe, recovery = false }: {
  config: Config; refreshMe: () => Promise<void>; recovery?: boolean
}) {
  const action = useAction()
  const [stage, setStage] = useState<'choice' | 'email' | 'code' | 'passkey' | 'existing' | 'unavailable'>(recovery ? 'email' : 'choice')
  const purpose = recovery ? 'recovery' : 'registration'
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [resendAt, setResendAt] = useState(0)
  const [token, setToken] = useState('')
  const [challenge, setChallenge] = useState(0)
  const autoAttemptedCode = useRef('')

  useEffect(() => {
    if (!resendAt) return
    const timer = window.setTimeout(() => setResendAt(0), Math.max(0, resendAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [resendAt])

  async function sendCode() {
    if (!token) return
    setToken('')
    try {
      await api(purpose + '/send', 'POST', { email, token })
      setResendAt(Date.now() + 60_000)
      setCode('')
      setStage('code')
    } finally {
      setChallenge(value => value + 1)
    }
  }

  function submit(event: FormEvent, work: () => Promise<void>) {
    event.preventDefault()
    if (!action.busy) void action.run(work)
  }

  async function verifyCode() {
    const { status } = await api<{ status: 'verified' | 'existing' | 'unavailable' }>(purpose + '/verify', 'POST', { email, code })
    setStage(status === 'verified' ? 'passkey' : status)
  }

  useEffect(() => {
    if (stage !== 'code' || code.length !== 6) {
      autoAttemptedCode.current = ''
      return
    }
    if (action.busy || autoAttemptedCode.current === code) return
    autoAttemptedCode.current = code
    void action.run(verifyCode)
  }, [code, stage, action.busy])

  return <section className="auth-page">
    <header className="page-heading">
      <h1>{recovery ? 'アカウント復旧' : '新規登録'}</h1>
    </header>
    <div className="panel auth-panel auth-enrollment">
      <Notice text={action.message} />
      {stage === 'choice' && <>
        {config.google && <GoogleButton action={action} />}
        <button type="button" className="button secondary" disabled={!config.emailRegistration || action.busy}
          onClick={() => setStage('email')}>メールアドレスで登録</button>
        {!config.emailRegistration && <p className="fine">メールアドレスでの登録は現在準備中です。</p>}
      </>}
      {stage === 'email' && recovery && !config.recovery && <p>アカウント復旧は現在準備中です。</p>}
      {stage === 'email' && (!recovery || config.recovery) && <form className="form auth-form" onSubmit={event => submit(event, sendCode)}>
        <label>メールアドレス
          <input type="email" autoComplete="email" maxLength={254} required value={email}
            onChange={event => setEmail(event.currentTarget.value)} />
        </label>
        <Turnstile size="compact" key={challenge} siteKey={config.turnstile} action={purpose + '_send'} onToken={setToken} />
        <button className="button primary" disabled={action.busy || !token}>確認コードを送信</button>
      </form>}
      {stage === 'code' && <>
        <form className="form auth-form" onSubmit={event => submit(event, verifyCode)}>
          <p id={`${purpose}-code-hint`}>{email} に送信した6桁のコードを入力してください。有効期限は5分です。</p>
          <label className="code-entry">
            <span>確認コード</span>
            <span className="code-entry-slots">
              <span className="code-entry-display" aria-hidden="true">
                {Array.from({ length: 6 }, (_, index) =>
                  <span className={`code-entry-slot${code[index] ? ' is-filled' : ''}${code.length === index ? ' is-current' : ''}`}
                    key={index}>{code[index] ?? ''}</span>)}
              </span>
              <input className="code-entry-control" type="text" inputMode="numeric" autoComplete="one-time-code" disabled={action.busy}
                pattern="[0-9]{6}" required aria-label="確認コード（6桁）" aria-describedby={`${purpose}-code-hint`}
                autoFocus value={code}
                onClick={event => event.currentTarget.setSelectionRange(code.length, code.length)}
                onChange={event => setCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 6))} />
            </span>
          </label>
          <button type="submit" className="button secondary" disabled={action.busy || code.length !== 6}>確認する</button>
        </form>
        {!resendAt && <Turnstile size="compact" key={challenge} siteKey={config.turnstile} action={purpose + '_send'} onToken={setToken} />}
        <button type="button" className="button secondary" disabled={action.busy || resendAt > 0 || !token}
          onClick={() => void action.run(sendCode)}>確認コードを再送</button>
        {resendAt > 0 && <p className="fine">再送ボタンは送信から60秒後に使えます。</p>}
        <button type="button" className="button control auth-alternate" disabled={action.busy}
          onClick={() => { setToken(''); setStage('email') }}>メールアドレスを変更</button>
      </>}
      {stage === 'passkey' && <>
        <p>メールアドレスを確認しました。10分以内にパスキーを登録してください。</p>
        <button type="button" className="button primary" disabled={action.busy} onClick={() => void action.run(async () => {
          await registerPasskey(
            'パスキーを登録できませんでした。確認から10分を過ぎた場合は、メール確認からやり直してください。', true)
          await refreshMe()
          location.hash = 'sky'
        })}><Fingerprint size={19} />パスキーを登録</button>
        <button type="button" className="button control auth-alternate" disabled={action.busy}
          onClick={() => setStage('email')}>メール確認からやり直す</button>
      </>}
      {stage === 'existing' && <p>このメールアドレスは登録済みです。登録済みの方法でログインしてください。</p>}
      {stage === 'unavailable' && <p>このメールアドレスでは復旧できません。認証済みの登録メールアドレスを確認してください。</p>}
    </div>
    <div className="auth-footer">
      <a href="#account" className="text-link auth-link">ログインページへ</a>
      {stage === 'choice' && <p className="fine">登録前に <a href="#terms">利用規約</a> と <a href="#privacy">プライバシーポリシー</a> をご確認ください。</p>}
    </div>
  </section>
}

export function AccountPanel({ me, config, refreshMe }: { me: Viewer | null; config: Config; refreshMe: () => Promise<void> }) {
  const action = useAction()
  const passkeys = auth.useListPasskeys()
  const [renamingKey, setRenamingKey] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  if (!me) return <section className="auth-page">
    <header className="page-heading">
      <h1>ログイン・新規登録</h1>
      <p>履歴を保存したり、自分の知っている雑学を投稿したりできます。</p>
    </header>
    <div className="panel auth-panel">
      <Notice text={action.message} />
      {config.google && <GoogleButton action={action} />}
      {config.auth && <div className="login-passkey">
        <button className="button secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          requireSuccess(await auth.signIn.passkey(), 'パスキーでログインできませんでした。')
          await refreshMe()
          location.hash = 'sky'
        })}><Fingerprint size={19} aria-hidden />パスキーでログイン</button>
        {config.recovery && <a href="#recover" className="text-link auth-link">パスキーを利用できない方</a>}
      </div>}
      {!config.auth && <p role="status">ログイン機能は現在準備中です。</p>}
      {config.auth && (config.google || config.emailRegistration) &&
        <div className="login-register">
          <a href="#register" className="text-link auth-link">新規登録</a>
        </div>}
    </div>
    <div className="auth-footer">
      <a href="#sky" className="text-link auth-link">ゲストのまま雑学を楽しむ</a>
      <p className="fine">登録前に <a href="#terms">利用規約</a> と <a href="#privacy">プライバシーポリシー</a> をご確認ください。</p>
    </div>
  </section>

  return <section className="auth-page account-page">
    <header className="page-heading">
      <h1>アカウント</h1>
      <p>ログイン方法を管理できます。</p>
    </header>
    <Notice text={action.message} />
    <div className="panel auth-panel">
      <h2>パスキー</h2>
      <p className="fine">端末に応じて、Touch ID、Face ID、端末のPIN、セキュリティキーなどを使用します。</p>
      {passkeys.isPending ? <p role="status">パスキーを確認しています…</p> : passkeys.error ? <p>パスキーを確認できませんでした。</p> : null}
      <ul className="account-passkeys">{(passkeys.data ?? []).map(key => <li key={key.id}>
        {renamingKey === key.id ? <form className="form auth-form" onSubmit={event => {
          event.preventDefault()
          const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
          void action.run(async () => {
            if (!name) throw new Error('名前を入力してください。')
            requireSuccess(await auth.passkey.updatePasskey({ id: key.id, name }), '名前を変更できませんでした。')
            setRenamingKey(null)
          }, 'パスキーの名前を変更しました。')
        }}>
          <label>パスキーの名前<input name="name" required defaultValue={key.name ?? ''} /></label>
          <button type="submit" className="button primary" disabled={action.busy}>保存する</button>
          <button type="button" className="button secondary" disabled={action.busy}
            onClick={() => setRenamingKey(null)}>キャンセル</button>
        </form> : <>
          <span>{key.name || 'パスキー'}</span>
          <div className="account-passkey-actions">
            <button type="button" className="button control" disabled={action.busy}
              onClick={() => setRenamingKey(key.id)}>名前を変更</button>
            <button type="button" className="button control" disabled={action.busy || (!me.googleLinked && passkeys.data?.length === 1)} onClick={() => void action.run(async () => {
              requireSuccess(await auth.passkey.deletePasskey({ id: key.id }),
                '削除できませんでした。パスキーだけでログインする場合は、少なくとも1件の登録が必要です。')
            }, 'パスキーを削除しました。')}><Trash2 size={16} aria-hidden />削除</button>
          </div>
        </>}
      </li>)}</ul>
      <button className="button secondary" disabled={action.busy} onClick={() => void action.run(async () => {
        await registerPasskey('登録できませんでした。ログインし直してお試しください。')
      }, 'パスキーを登録しました。')}><Plus size={16} />パスキーを登録</button>
      {me.googleLinked && <button type="button" className="button control" disabled={action.busy || !passkeys.data?.length}
        onClick={() => void action.run(async () => {
          await api('me/google', 'DELETE')
          await refreshMe()
        }, 'Google連携を解除しました。')}>Google連携を解除</button>}
      {((me.googleLinked && !passkeys.data?.length && !passkeys.isPending) ||
        (!me.googleLinked && passkeys.data?.length === 1)) && <p className="fine">最後のログイン方法は削除できません。</p>}
    </div>
    <div className="panel auth-panel account-session">
      <button className="button secondary" disabled={action.busy} onClick={() => void action.run(async () => {
        requireSuccess(await auth.signOut(), 'ログアウトできませんでした。')
        await refreshMe()
        location.hash = 'sky'
      })}>ログアウト</button>
      <button className="button danger" onClick={() => setConfirmDelete(true)}>アカウントの削除</button>
    </div>
    {confirmDelete && <Modal title="アカウントを削除しますか？" onClose={() => setConfirmDelete(false)}>
      <p>ログイン情報、食べた履歴を削除し、投稿は取り下げます。この操作は取り消せません。</p>
      <Notice text={action.message} />
      <button className="button danger" disabled={action.busy} onClick={() => void action.run(async () => {
        requireSuccess(await auth.deleteUser(), '削除できませんでした。ログインし直してお試しください。')
        await refreshMe()
        setConfirmDelete(false)
        location.hash = 'sky'
      })}>削除する</button>
    </Modal>}
  </section>
}

const reviewStateLabels: Record<string, string> = {
  queued: '審査待ち', running: '審査中', approved: '合格', rejected: '修正が必要',
  held: '判定保留', failed: '審査エラー', superseded: '新しい版に更新済み',
  generated: '生成済み', skipped: '実行見送り',
}

export function PostsPanel() {
  const [posts, setPosts] = useState<OwnPost[]>([])
  const [edit, setEdit] = useState<OwnPost | 'new' | null>(null)
  const [next, setNext] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<OwnPost | null>(null)
  const [moderationMatches, setModerationMatches] = useState<ModerationMatch[]>([])
  const [limitOverrideSubmission, setLimitOverrideSubmission] = useState<{
    path: string
    method: 'POST' | 'PUT'
    body: {
      title: string; body: string; category: string; tags: string[]; source: string
      status: 'public'; requestId: string
    }
  } | null>(null)
  const action = useAction()
  const request = useRef<{ data: string; id: string } | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const tagsRef = useRef<HTMLInputElement>(null)
  async function load(offset = 0) {
    const result = await api<{ items: OwnPost[]; next: number | null }>(`mine?offset=${offset}`)
    setPosts(previous => offset ? [...previous, ...result.items] : result.items)
    setNext(result.next)
  }
  useEffect(() => { void action.run(() => load()) }, [])
  const current = edit === 'new' ? null : edit
  const values = current?.review && current.review.state !== 'approved' ? current.review.payload : current

  useEffect(() => {
    if (moderationMatches[0]) {
      focusPostField(moderationMatches[0], titleRef.current, bodyRef.current, tagsRef.current)
    }
  }, [moderationMatches])

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setModerationMatches([])
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const publishing = submitter?.value === 'public'
    const form = event.currentTarget
    const body = form.elements.namedItem('body') as HTMLTextAreaElement
    const source = form.elements.namedItem('source') as HTMLInputElement
    body.required = publishing
    source.required = publishing
    source.value = completeHttpsUrl(source.value)
    if (!form.reportValidity()) return
    const data = new FormData(event.currentTarget)
    const payload = {
      title: String(data.get('title')), body: String(data.get('body')), category: String(data.get('category')),
      tags: String(data.get('tags')).split(/[,、]/).map(tag => tag.trim()).filter(Boolean),
      source: String(data.get('source')), status: publishing ? 'public' : 'draft',
    }
    const serialized = JSON.stringify([current?.id, payload])
    if (request.current?.data !== serialized) request.current = { data: serialized, id: crypto.randomUUID() }
    const requestId = request.current.id
    void action.run(async () => {
      try {
        await api(current ? `mine/${current.id}` : 'mine', current ? 'PUT' : 'POST', { ...payload, requestId })
      } catch (error) {
        if (error instanceof ApiError && error.code === 'POST_TEXT_MODERATION') {
          setModerationMatches(error.matches)
        }
        if (error instanceof ApiError && error.code === 'REVIEW_SUBMISSION_LIMIT' && error.canOverrideReviewLimit) {
          setLimitOverrideSubmission({
            path: current ? `mine/${current.id}` : 'mine',
            method: current ? 'PUT' : 'POST',
            body: { ...payload, status: 'public', requestId },
          })
        }
        throw error
      }
      setLimitOverrideSubmission(null)
      request.current = null
      setEdit(null)
      await load()
    }, payload.status === 'draft' ? '下書きを保存しました。' : '公開審査に提出しました。')
  }

  return <section className="posts-page">
    <div className="posts-heading">
      <PageHeading icon={<Plus size={25} />} title="振る舞った雑学">短くて分かりやすい、身近な雑学を投稿できます。</PageHeading>
      {!edit && <button className="button primary" onClick={() => {
        setModerationMatches([])
        action.clear()
        setEdit('new')
      }}><Plus size={18} aria-hidden />新しい雑学</button>}
    </div>
    <p><a className="text-link" href="#mine/moderation">投稿のお知らせ・違反履歴</a></p>
    <Notice text={action.message} />
    {edit ? <form className="panel form post-editor" key={current?.id ?? 'new'} noValidate onSubmit={save}
      onChange={() => { setLimitOverrideSubmission(null); action.clear() }}>
      <h2>{current ? '雑学を編集' : '雑学を投稿'}</h2>
      {current?.status === 'public' && <p className="post-editor-note fine">
        公開中の内容は審査が終わるまで表示されます。提出した更新内容は合格後に反映されます。
      </p>}
      <label>タイトル<input ref={titleRef} name="title" required maxLength={limits.title} defaultValue={values?.title}
        aria-invalid={moderationMatches.some(match => match.field === 'title') || undefined}
        aria-describedby={moderationMatches.some(match => match.field === 'title') ? 'post-moderation-feedback' : undefined}
        onChange={() => { setModerationMatches([]); setLimitOverrideSubmission(null); action.clear() }} /></label>
      <label>本文（公開時に必須）<textarea ref={bodyRef} name="body" rows={7} maxLength={limits.body} defaultValue={values?.body}
        aria-invalid={moderationMatches.some(match => match.field === 'body') || undefined}
        aria-describedby={moderationMatches.some(match => match.field === 'body') ? 'post-moderation-feedback' : undefined}
        onChange={() => { setModerationMatches([]); setLimitOverrideSubmission(null); action.clear() }} /></label>
      <label>カテゴリ<select name="category" defaultValue={values?.category}>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>タグ（読点またはカンマで区切る。5個まで）<input ref={tagsRef} name="tags" defaultValue={values?.tags.join('、')} maxLength={104}
        aria-invalid={moderationMatches.some(match => match.field === 'tags') || undefined}
        aria-describedby={moderationMatches.some(match => match.field === 'tags') ? 'post-moderation-feedback' : undefined}
        onChange={() => { setModerationMatches([]); setLimitOverrideSubmission(null); action.clear() }} /></label>
      <label>情報源（公開時に必須）<input name="source" type="url" placeholder="example.com" maxLength={400} defaultValue={values?.source}
        onBlur={event => { event.currentTarget.value = completeHttpsUrl(event.currentTarget.value) }} /></label>
      {moderationMatches.length > 0 && <div id="post-moderation-feedback" className="moderation-feedback" role="alert">
        <p>該当箇所をすべて見直してください。</p>
        <ul>{moderationMatches.map((match, index) => {
          const fieldKey = `${match.field}:${match.tagIndex ?? ''}`
          const occurrence = moderationMatches.slice(0, index + 1)
            .filter(item => `${item.field}:${item.tagIndex ?? ''}` === fieldKey).length
          const label = match.field === 'title' ? 'タイトル'
            : match.field === 'body' ? '本文'
              : match.tagIndex === undefined ? 'タグ' : `タグ ${match.tagIndex + 1}`
          return <li key={`${match.field}-${match.tagIndex ?? ''}-${match.start ?? ''}-${index}`}>
            <button type="button" className="moderation-location-link" onClick={() =>
              focusPostField(match, titleRef.current, bodyRef.current, tagsRef.current)}>
              {label}の{occurrence}箇所目へ移動
            </button>
          </li>
        })}</ul>
      </div>}
      <div className="detail-actions">
        <button className="button primary" value="public" disabled={action.busy}>審査に提出する</button>
        {limitOverrideSubmission && <button type="button" className="button secondary" disabled={action.busy}
          onClick={() => void action.run(async () => {
            const submission = limitOverrideSubmission
            await api(submission.path, submission.method, {
              ...submission.body, devReviewLimitOverride: true,
            })
            setLimitOverrideSubmission(null)
            request.current = null
            setEdit(null)
            await load()
          }, '審査に提出しました（開発用の上限超過）。')}>
          開発用：上限を超えて再提出
        </button>}
        {current?.status !== 'public' && <button className="button secondary" value="draft" disabled={action.busy}>下書き保存</button>}
        <button type="button" className="button control" onClick={() => {
          setModerationMatches([])
          setLimitOverrideSubmission(null)
          action.clear()
          setEdit(null)
        }}>キャンセル</button>
      </div>
    </form> : <>
      {!action.busy && !posts.length && <div className="blank panel">まだ投稿がありません。</div>}
      {posts.length > 0 && <ul className="card-list">{posts.map(post => {
        const moderated = post.status === 'hidden' || (post.hideAt !== null && post.hideAt <= Date.now())
        const reviewContent = post.review && post.review.state !== 'approved' ? post.review.payload : null
        const waitingForReview = post.review && ['queued', 'running'].includes(post.review.state)
        const autoHidden = post.hiddenReason === 'report_timeout' || (post.status === 'public' && moderated)
        const statusLabel = autoHidden ? '通報による一時非表示・確認待ち' : moderated ? '非公開'
          : post.status === 'public' ? '公開中' : waitingForReview ? '審査中' : '下書き'
        return <li className="panel post-card" key={post.id}>
          <div className="detail-meta"><Category name={post.category} />
            <span className="post-status-badge" data-status={moderated ? 'hidden' : post.status}>{statusLabel}</span>
            {post.status === 'public' && waitingForReview && <span className="post-status-badge" data-status="reviewing">更新審査中</span>}
          </div>
          <details className="post-live-content">
            <summary>
              <ChevronRight size={18} aria-hidden />
              <h2>{post.title}</h2>
            </summary>
            <div className="post-live-content-body">
              <p>{post.body}</p>
              <div className="tags">
                <Category name={post.category} />
                {post.tags.map(tag => <span key={tag}>{tag}</span>)}
              </div>
              {post.source && <Source url={post.source} />}
            </div>
          </details>
          {post.review && post.review.state !== 'approved' && <details className="post-submission-preview"
            data-state={post.review.state}>
            <summary>
              <span className="post-submission-label">審査提出版</span>
              <span className="post-submission-heading">
                <strong>
                  {waitingForReview ? post.status === 'public' ? '更新の審査状況：' : '審査状況：' : '審査結果：'}
                  {reviewStateLabels[post.review.state] ?? post.review.state}
                </strong>
              </span>
              <ChevronRight size={17} aria-hidden />
            </summary>
            <div className="post-submission-content">
              {post.status === 'public' && <p className="post-submission-note">
                審査完了までは現在の公開内容が表示され、合格後に更新内容へ切り替わります。
              </p>}
              {post.review.state === 'rejected' && post.review.reason && <p className="post-review-reason">{post.review.reason}</p>}
              {reviewContent && <div className="post-review-content">
                <h3 className="post-review-title">{reviewContent.title}</h3>
                <p>{reviewContent.body}</p>
                <div className="tags">
                  <Category name={reviewContent.category} />
                  {reviewContent.tags.map(tag => <span key={tag}>{tag}</span>)}
                </div>
                {reviewContent.source && <Source url={reviewContent.source} />}
              </div>}
            </div>
          </details>}
          <BiteCounts {...post.biteCounts} />
          {post.moderationReason && <p className="fine">{post.moderationReason}
            {!moderated && post.hideAt ? ` · 非公開予定 ${new Date(post.hideAt).toLocaleString('ja-JP')}` : ''}</p>}
          <div className="detail-actions">
            {post.status === 'public' && !moderated && <a className="button secondary" href={`#post/${post.id}`}>公開ページを見る</a>}
            {autoHidden && <a className="button secondary" href="#mine/moderation">非表示のお知らせを確認</a>}
            <button className="button secondary" disabled={moderated || post.hideAt !== null} onClick={() => {
              setModerationMatches([])
              action.clear()
              setEdit(post)
            }}>編集</button>
            <button className="button control" onClick={() => setDeleting(post)}><Trash2 size={16} />削除</button>
          </div>
        </li>
      })}</ul>}
      {next !== null && <button className="button secondary" onClick={() => void action.run(() => load(next))}>もっと見る</button>}
    </>}
    {deleting && <Modal title="投稿を削除しますか？" onClose={() => setDeleting(null)}>
      <p>{deleting.title}</p><Notice text={action.message} />
      <button className="button danger" disabled={action.busy} onClick={() => void action.run(async () => {
        await api(`mine/${deleting.id}`, 'DELETE')
        setDeleting(null)
        await load()
      }, '投稿を削除しました。')}>削除する</button>
    </Modal>}
  </section>
}

export function RightsPanel({ config }: { config: Config }) {
  const action = useAction()
  const [token, setToken] = useState('')
  const [reset, setReset] = useState(0)
  const [submitted, setSubmitted] = useState(false)
  return <section>
    <PageHeading icon={<Flag size={25} />} title="権利侵害の申出">著作権やプライバシーなどの権利侵害を、ログインせずに申し出ることができます。</PageHeading>
    <Notice text={action.message} />
    {!submitted && <form className="panel form" onSubmit={event => {
      event.preventDefault()
      const values = Object.fromEntries(new FormData(event.currentTarget))
      void action.run(async () => {
        try {
          await api('rights', 'POST', { ...values, token })
          setSubmitted(true)
        } finally {
          setToken('')
          setReset(previous => previous + 1)
        }
      }, '申出を受け付けました。')
    }}>
      <label>該当する雑学のURL（記事の「共有」からコピー）<input name="postLink" type="url" maxLength={400} required /></label>
      <label>返信先メールアドレス<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <label>問題のある箇所、侵害されている権利、侵害と考える理由<textarea name="details" rows={6} minLength={10} maxLength={1500} required /></label>
      <Turnstile key={reset} siteKey={config.turnstile} action="rights" onToken={setToken} />
      <button className="button primary" disabled={!token || action.busy}>申出を送る</button>
    </form>}
  </section>
}

export function ContactPanel({ config }: { config: Config }) {
  const action = useAction()
  const [submitted, setSubmitted] = useState(false)
  const [requestId] = useState(() => crypto.randomUUID())
  const [token, setToken] = useState('')
  const [challenge, setChallenge] = useState(0)
  return <section>
    <PageHeading icon={<Mail size={25} />} title="お問い合わせ">サービスや個人情報の取り扱いについてのお問い合わせを受け付けています。</PageHeading>
    <Notice text={action.message} />
    {submitted ? <div className="panel form" role="status">
      <p>お問い合わせを受け付けました。</p>
      <p className="fine">運営が内容を確認し、必要に応じて返信先メールアドレスへご連絡します。</p>
      <a href="#sky" className="text-link">雑学の空へ</a>
    </div> : !config.contact ? <p role="status">お問い合わせは現在準備中です。</p> : <form className="panel form" onSubmit={event => {
      event.preventDefault()
      if (action.busy || !token) return
      const data = new FormData(event.currentTarget)
      void action.run(async () => {
        try {
          await api('contact', 'POST', { id: requestId, email: data.get('email'), subject: data.get('subject'), body: data.get('body'), token })
          setSubmitted(true)
        } finally {
          setToken('')
          setChallenge(previous => previous + 1)
        }
      })
    }}>
      <label>返信先メールアドレス<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <label>件名<input name="subject" maxLength={100} required /></label>
      <label>お問い合わせ内容<textarea name="body" rows={7} maxLength={3000} required /></label>
      <p className="fine">送信された情報は、お問い合わせへの対応のために利用します。個人情報の取り扱いは<a href="#privacy">プライバシーポリシー</a>をご確認ください。</p>
      <Turnstile key={challenge} siteKey={config.turnstile} action="contact" onToken={setToken} />
      <button className="button primary" disabled={action.busy || !token}>送信する</button>
    </form>}
  </section>
}

const adminArticleStates: Record<string, string> = {
  draft: '下書き', public: '公開中', hidden: '管理者による非公開',
  report_hidden: '通報による自動非表示済み', report_scheduled: '通報による自動非表示予定', deleted: '削除済み',
  queued: '審査待ち', running: '審査中', approved: '審査合格', rejected: '審査不合格', held: '審査保留', failed: '審査エラー',
  generation_queued: '生成待ち', generation_running: '生成中', generation_failed: '生成失敗', generation_skipped: '生成見送り', generation_generated: '生成済み',
}

type AdminData = {
  posts: { id: string; title: string; body: string; source: string; kind: string; status: string; author_id: string | null; hide_at: number | null; can_publish: number | null; has_review: number;
    has_article: number; review_state: string | null; review_reason: string | null; review_error: string | null;
    review_model: string | null; generation_model: string | null; generation_error: string | null;
    generation_state: string | null; created_at: number; activity_at: number;
    review_title: string | null; review_body: string | null; review_source: string | null
    category: string; tags: string; review_category: string | null; review_tags: string | null }[]
  reports: {
    id: string; post_id: string; report_count: number; active: number
    reasons: string; accepted: number; rejected: number; resolved_at: number | null; created_at: number; first_report_at: number
    post_title: string | null; post_body: string | null; post_kind: string | null
    post_status: string | null; author_id: string | null; post_category: string | null
    post_tags: string | null; post_source: string | null; post_hide_at: number | null; has_violation: number; violation_revoked: number; clear_will_restore: number; undo_batches: string | null
  }[]
  claims: { id: string; post_link: string; email: string; details: string; created_at: number; completed_at: number | null; notified_at: number | null; notification_attempts: number }[]
  inquiries: { id: string; email: string; subject: string; body: string; created_at: number; completed_at: number | null; notified_at: number | null; notification_attempts: number }[]
  settings: { name: string; value: number }[]
  authors: { author_id: string }[]
  pendingCounts?: Partial<Record<AdminSection, number>>
  reportQueueCounts?: Record<ReportQueue, number>
  appealPendingCount?: number
  next: number | null
}

type AiData = {
  config: { daily_count: number; generation_model: string; review_model: string }
  counts: Record<'attempts' | 'generated' | 'published' | 'rejected' | 'pending' | 'errors', number>
  usage: { calls: number; neurons: number }
  models: Record<'generation' | 'review', string[]>
  candidates: Record<'generation' | 'review', string[]>
}

type AiPurpose = 'generation' | 'review'

function AiOperations({ onRun }: { onRun: () => Promise<void> }) {
  const [data, setData] = useState<AiData>()
  const [settings, setSettings] = useState<AiData['config']>()
  const [probeModels, setProbeModels] = useState<Record<AiPurpose, string>>({ generation: '', review: '' })
  const [probeResult, setProbeResult] = useState<{ purpose: AiPurpose; result: string } | null>(null)
  const action = useAction()
  async function load() {
    const result = await api<AiData>('admin/ai')
    setData(result)
    setSettings(current => current ?? result.config)
    setProbeModels(current => ({
      generation: current.generation || result.config.generation_model,
      review: current.review || result.config.review_model,
    }))
  }
  useEffect(() => { void action.run(load) }, [])
  function run(task: 'generation' | 'review') {
    void action.run(async () => {
      await api('admin/ai/run', 'POST', { task })
      await Promise.all([load(), onRun()])
    }, task === 'generation' ? 'AI生成を1件受け付けました。' : '審査待ちの処理を開始しました。')
  }
  const settingsChanged = Boolean(data && settings && (
    settings.daily_count !== data.config.daily_count
      || settings.generation_model !== data.config.generation_model
      || settings.review_model !== data.config.review_model
  ))
  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings) return
    void action.run(async () => {
      await api('admin/ai', 'POST', { action: 'save', config: settings })
      setData(current => current ? { ...current, config: settings } : current)
    }, 'AI運用設定を保存しました。')
  }
  function probeModel(purpose: AiPurpose) {
    const model = probeModels[purpose]
    if (!model) return
    setProbeResult(null)
    void action.run(async () => {
      const { result } = await api<{ result: string }>('admin/ai/probe', 'POST', { model, purpose })
      setProbeResult({ purpose, result })
    })
  }
  function probeMessage(result: string) {
    const messages: Record<string, string> = {
      passed: '検証成功。応答と出力形式を確認しました。',
      binding_unavailable: 'Workers AIバインディングがありません。',
      unavailable: '検証枠がありません。AI使用量上限や優先処理をご確認ください。',
      unexpected_decision: 'テスト審査が合格判定になりませんでした。',
      invalid_fields: 'モデルの出力が必要な項目を満たしていません。',
      invalid_json: 'モデルの応答をJSONとして読み取れませんでした。',
      empty_response: 'モデルから有効な応答がありませんでした。',
      truncated_response: 'モデルの応答が途中で切れました。',
      model_unavailable: 'モデルが利用できないか、リクエストに対応していません。',
      provider_budget: 'Workers AIの利用上限に達しました。',
      provider_timeout: 'Workers AIがタイムアウトしました。',
      provider_busy: 'Workers AIが混雑しています。',
      model_response_or_request_failed: 'モデルの応答またはリクエストの検証に失敗しました。',
    }
    return messages[result] ?? `検証に失敗しました（${result}）。`
  }
  return <div className="panel form admin-panel">
    <h2>AI運用</h2>
    <Notice text={action.message} />
    <div className="detail-actions">
      <button className="button primary" disabled={!data || action.busy} onClick={() => run('generation')}>今すぐ生成</button>
      <button className="button secondary" disabled={!data || action.busy} onClick={() => run('review')}>審査待ちを処理</button>
      <button className="button secondary" disabled={action.busy} onClick={() => void action.run(load)}>最新の状況を取得</button>
    </div>
    {!data && action.busy && <p className="fine" role="status">AI運用状況を読み込んでいます…</p>}
    {data && <>
      <p className="fine">本日（UTC） · 生成試行 {data.counts.attempts} / {data.config.daily_count} · 生成成功 {data.counts.generated} · 公開 {data.counts.published} · 不合格 {data.counts.rejected} · 審査待ち・審査中 {data.counts.pending} · 審査エラー {data.counts.errors}</p>
      <p className="fine">AI使用量（推定） · {data.usage.calls}回 · {data.usage.neurons} Neurons</p>
      {settings && <form className="form ai-settings" onSubmit={saveSettings}>
        <div className="form">
          <label>1日の生成試行件数<input name="count" type="number" min={0} max={24}
            value={settings.daily_count} disabled={action.busy} required
            onChange={event => setSettings({ ...settings, daily_count: Number(event.currentTarget.value) })} /></label>
        </div>
        {(['generation', 'review'] as const).map(purpose => {
          const field = purpose === 'generation' ? 'generation_model' : 'review_model'
          const selected = settings[field]
          const options = data.models[purpose]
          const currentAvailable = options.includes(selected)
          return <div className="form" key={purpose}>
            <label>{purpose === 'generation' ? '生成モデル' : '審査モデル'}<select name={field}
              value={currentAvailable ? selected : ''} disabled={!options.length || action.busy} required
              onChange={event => setSettings({ ...settings, [field]: event.currentTarget.value })}>
              {!currentAvailable && <option value="" disabled>{options.length ? '利用可能なモデルを選択' : '利用可能なモデルなし'}</option>}
              {options.map(model => <option key={model}>{model}</option>)}
            </select></label>
            {!currentAvailable && <p className="fine">現在の設定 · {selected}（選択対象外）</p>}
          </div>
        })}
        <details className="ai-probe">
          <summary><ChevronRight aria-hidden="true" size={17} /><span>モデルの手動検証</span></summary>
          <div className="ai-probe-content">
            <p className="fine">候補モデルにテストリクエストを送り、応答形式を確認します。</p>
            <div className="ai-probe-grid">
              {(['generation', 'review'] as const).map(purpose => (
                <div className="ai-probe-row" key={purpose}>
                  <label>{purpose === 'generation' ? '生成モデル' : '審査モデル'}
                    <select value={probeModels[purpose]} disabled={!data.candidates[purpose].length || action.busy}
                      onChange={event => {
                        setProbeModels({ ...probeModels, [purpose]: event.currentTarget.value })
                        setProbeResult(current => current?.purpose === purpose ? null : current)
                      }}>
                      {data.candidates[purpose].map(model => <option key={model} value={model}>{model}</option>)}
                    </select>
                  </label>
                  <button className="button secondary ai-probe-button" type="button"
                    disabled={!probeModels[purpose] || action.busy}
                    onClick={() => probeModel(purpose)}>検証</button>
                </div>
              ))}
            </div>
            {probeResult && <p className="ai-probe-result fine" data-state={probeResult.result === 'passed' ? 'success' : 'error'}
              role="status">{probeResult.purpose === 'generation' ? '生成モデル' : '審査モデル'}: {probeMessage(probeResult.result)}</p>}
          </div>
        </details>
        <div className="detail-actions">
          <button className="button primary" disabled={!settingsChanged || action.busy}>設定を保存</button>
        </div>
      </form>}
    </>}
  </div>
}

const adminInboxSections = ['reports', 'appeals', 'claims', 'inquiries'] as const
const adminOtherSections = ['content', 'accounts', 'settings'] as const

const adminPageSize = 30
const defaultReportFilters = {
  reportHandling: 'needs_review',
  reportState: 'all',
  reportSort: defaultReportSort('needs_review'),
}


type AdminConfirmation = { action: string; id: string; text: string; confirmLabel?: string }

export function AdminPanel({ section }: { section: AdminSection }) {
  const [data, setData] = useState<AdminData>()
  const [offset, setOffset] = useState(0)
  const pageStart = useRef<HTMLElement>(null)
  const reportHeading = useRef<HTMLHeadingElement>(null)
  const [postKind, setPostKind] = useState('all')
  const [postState, setPostState] = useState('all')
  const [postSort, setPostSort] = useState('updated')
  const [reportHandling, setReportHandling] = useState<string>(defaultReportFilters.reportHandling)
  const [reportQueue, setReportQueue] = useState<ReportQueue>('member')
  const [reportSort, setReportSort] = useState<ReportSort>(defaultReportFilters.reportSort)
  const [reportPostState, setReportPostState] = useState<string>(defaultReportFilters.reportState)
  const [submissionHandling, setSubmissionHandling] = useState('open')
  const [openReport, setOpenReport] = useState<string | null>(null)
  const [reportResult, setReportResult] = useState('')
  const [confirmation, setConfirmation] = useState<AdminConfirmation | null>(null)
  const action = useAction()
  async function load(page = offset, filters?: Partial<{
    kind: string; state: string; sort: string; reportHandling: string; reportState: string; reportSort: ReportSort; reportQueue: ReportQueue
    submissionHandling: string
  }>, retreatIfEmpty = false): Promise<void> {
    const params = new URLSearchParams({ section, offset: String(page) })
    if (section === 'content') {
      params.set('kind', filters?.kind ?? postKind)
      params.set('state', filters?.state ?? postState)
      params.set('sort', filters?.sort ?? postSort)
    }
    if (section === 'reports') {
      params.set('reportHandling', filters?.reportHandling ?? reportHandling)
      params.set('reportQueue', filters?.reportQueue ?? reportQueue)
      params.set('reportState', filters?.reportState ?? reportPostState)
      params.set('reportSort', filters?.reportSort ?? reportSort)
    }
    if (section === 'claims' || section === 'inquiries') {
      params.set(section === 'claims' ? 'claimHandling' : 'inquiryHandling', filters?.submissionHandling ?? submissionHandling)
    }
    const result = await api<AdminData>(`admin?${params}`)
    const rows = { content: result.posts, reports: result.reports, appeals: [], claims: result.claims,
      inquiries: result.inquiries, accounts: result.authors, settings: result.settings }
    if (retreatIfEmpty && page > 0 && !rows[section].length) return load(Math.max(0, page - adminPageSize), filters)
    setData(result)
    setOffset(page)
  }
  useEffect(() => { void action.run(() => load()) }, [])

  const submissionFilter = <div className="article-filters">
    <label>対応状況<select value={submissionHandling} disabled={action.busy} onChange={event => {
      const handling = event.currentTarget.value
      setSubmissionHandling(handling)
      void action.run(() => load(0, { submissionHandling: handling }))
    }}>
      <option value="open">未対応</option>
      <option value="completed">対応済み</option>
      <option value="all">すべて</option>
    </select></label>
  </div>

  function turnPage(page: number) {
    void action.run(async () => {
      setOpenReport(null)
      await load(page)
      pageStart.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
  }

  function change(operation: string, id: string, value?: boolean) {
    void action.run(async () => {
      await api('admin', 'POST', { action: operation, id, value })
      setConfirmation(null)
      await load(offset, undefined, true)
    }, '変更を保存しました。')
  }

  function askConfirmation(value: AdminConfirmation) {
    action.clear()
    setConfirmation(value)
  }

  return <section ref={pageStart} className="admin-page">
    <PageHeading icon={<Settings size={24} />} title="運用管理" />
    <div className="admin-navigation-bar">
      <nav className="admin-section-nav" aria-label="確認待ちの対応">
        {adminInboxSections.map(item => {
          const label = adminSectionLabels[item]
          const count = item === 'appeals' ? data?.appealPendingCount ?? 0 : data?.pendingCounts?.[item] ?? 0
          return <a key={item} className={`button ${item === section ? 'primary' : 'secondary'}`}
            href={`#admin/${item}`} aria-current={item === section ? 'page' : undefined}
            aria-label={count > 0 ? `${label}、${item === 'reports' ? 'ユーザー投稿の確認待ち' : item === 'appeals' ? '確認待ち' : '未対応'} ${count}件` : label}>
            {item === 'claims' ? '権利侵害' : label}
            {count > 0 && <span className="admin-section-count" aria-hidden="true">{count}</span>}
          </a>
        })}
      </nav>
      <details className="admin-other-menu" onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }
      }}>
        <summary className={`button ${adminOtherSections.some(item => item === section) ? 'primary' : 'secondary'}`}>
          その他の管理 <ChevronRight size={15} aria-hidden />
        </summary>
        <nav className="admin-other-links" aria-label="その他の管理">
          {adminOtherSections.map(item => <a key={item} href={`#admin/${item}`}
            aria-current={item === section ? 'page' : undefined} onClick={event => {
              const menu = event.currentTarget.closest('details')
              if (menu) menu.open = false
            }}>{adminSectionLabels[item]}</a>)}
        </nav>
      </details>
    </div>
    <Notice text={action.message} />
    {!data && action.busy && <p className="fine" role="status">運用情報を読み込んでいます…</p>}
    {data && <>
      {section === 'settings' && <>
        <AiOperations onRun={load} />
        <div className="panel form admin-panel admin-switches">
          <h2>機能の利用設定</h2>
          {[
            ['member_posts', 'ユーザー投稿', 'ユーザーからの雑学投稿を受け付けます。'],
            ['registrations', 'メールでの新規登録', 'メールアドレスを使ったアカウント登録を受け付けます。'],
            ['ai', 'AI記事の自動生成', '定期生成し、審査に合格した雑学を公開します。'],
          ].map(([id, label, description]) => {
            const active = (data.settings.find(item => item.name === id)?.value ?? Number(id !== 'ai')) === 1
            return <label className="switch-row" key={id}>
              <input type="checkbox" checked={active} disabled={action.busy}
                onChange={() => change('switch', id, !active)} />
              <span className="switch-copy"><strong>{label}</strong><small>{description}</small></span>
              <span className="switch-track" aria-hidden="true" />
            </label>
          })}
        </div>
      </>}
      {section === 'accounts' && <form className="panel form admin-panel admin-account" onSubmit={event => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        const operation = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        if (operation?.value === 'restore') change('restore', String(values.get('id')))
        else askConfirmation({ action: 'suspend', id: String(values.get('id')), text: 'このアカウントを停止しますか？' })
      }}>
        <h2>アカウント停止</h2>
        <label>ユーザーID<input name="id" required list="author-ids" />
          <datalist id="author-ids">{data.authors.map(({ author_id }) => <option key={author_id}>{author_id}</option>)}</datalist>
        </label>
        <div className="detail-actions"><button className="button danger" value="suspend" disabled={action.busy}>停止</button>
          <button className="button secondary" value="restore" disabled={action.busy}>停止解除</button></div>
      </form>}
      {section === 'content' && <div className="panel form admin-panel">
        <h2>コンテンツ管理</h2>
        <div className="article-filters">
          <label>種別<select value={postKind} disabled={action.busy} onChange={event => {
            const kind = event.currentTarget.value
            setPostKind(kind)
            void action.run(() => load(0, { kind }))
          }}><option value="all">すべて</option><option value="ai">{adminPostKindLabels.ai}</option><option value="member">{adminPostKindLabels.member}</option><option value="official">{adminPostKindLabels.official}</option></select></label>
          <label>状態<select value={postState} disabled={action.busy} onChange={event => {
            const state = event.currentTarget.value
            setPostState(state)
            void action.run(() => load(0, { state }))
          }}>
            <option value="all">すべて</option>
            <optgroup label="公開状態">
              <option value="publication_all">公開状態すべて</option>
              {['draft', 'public', 'hidden', 'report_hidden', 'report_scheduled', 'deleted'].map(value =>
                <option key={value} value={value}>{adminArticleStates[value]}</option>)}
            </optgroup>
            <optgroup label="審査状態">
              <option value="review_all">審査状態すべて</option>
              {['queued', 'running', 'approved', 'rejected', 'held', 'failed'].map(value =>
                <option key={value} value={value}>{adminArticleStates[value]}</option>)}
            </optgroup>
            <optgroup label="生成状態">
              <option value="generation_all">生成状態すべて</option>
              {['generation_queued', 'generation_running', 'generation_failed', 'generation_skipped', 'generation_generated'].map(value =>
                <option key={value} value={value}>{adminArticleStates[value]}</option>)}
            </optgroup>
          </select></label>
          <label>並び順<select value={postSort} disabled={action.busy} onChange={event => {
            const sort = event.currentTarget.value
            setPostSort(sort)
            void action.run(() => load(0, { sort }))
          }}><option value="updated">更新が新しい順</option><option value="newest">作成が新しい順</option><option value="oldest">作成が古い順</option></select></label>
        </div>
        {!data.posts.length && <p className="admin-empty">条件に一致するコンテンツや生成記録はありません。</p>}
        <div className="admin-case-list">
          {data.posts.map(post => {
            const postTags = parsePostTags(post.tags)
            const reviewTags = parsePostTags(post.review_tags)
            const reviewChanged = post.review_title !== post.title || post.review_body !== post.body ||
              post.review_source !== post.source || post.review_category !== post.category ||
              JSON.stringify(reviewTags) !== JSON.stringify(postTags)
            const reportHidden = post.status === 'report_hidden'
            const hideLabel = reportHidden ? '非公開を維持する' : '非公開にする'
            const showPublishNote = Boolean(post.can_publish && post.status !== 'deleted' &&
              (post.status !== 'draft' || post.hide_at !== null))
            const publishLabel = !post.can_publish ? '審査に出す'
              : post.status === 'public' ? (post.hide_at !== null ? '自動非表示の予定を取り消す' : '公開を維持する')
                : post.status === 'draft' ? '公開する' : '再公開する'
            return <details className="admin-case admin-post" key={post.id}>
              <summary>
                <ChevronRight size={17} aria-hidden />
                <span className="admin-case-heading">
                  <span className="admin-case-badges">
                    <span className="admin-badge" data-status={post.status}>{adminArticleStates[post.status] ?? post.status}</span>
                    {post.status === 'public' && post.hide_at !== null && post.hide_at > Date.now() &&
                      <span className="admin-badge" data-status="queued">{adminArticleStates.report_scheduled}</span>}
                    {post.review_state && <span className="admin-badge" data-status={post.review_state}>
                      {adminArticleStates[post.review_state] ?? post.review_state}
                    </span>}
                  </span>
                  <AdminPostTitle kind={post.kind} title={post.title || (post.has_article ? '取り下げられたコンテンツ' : 'コンテンツ未作成のAI生成記録')} />
                  {!!post.has_article && <>
                    <span className="admin-case-summary-copy">{post.body || '本文はありません。'}</span>
                    <AdminPostTaxonomy category={post.category} tags={postTags} />
                  </>}
                </span>
                <time dateTime={new Date(post.activity_at).toISOString()}>{new Date(post.activity_at).toLocaleString('ja-JP')}</time>
              </summary>
              <div className="admin-case-content">
                {!!post.has_article && <div className="admin-field-grid">
                  <div className="admin-field">
                    <span className="admin-case-label">タイトル</span>
                    <p className="admin-case-copy">{post.title || 'タイトルはありません。'}</p>
                  </div>
                  <div className="admin-field admin-field-wide">
                    <span className="admin-case-label">本文</span>
                    <p className="admin-case-copy">{post.body || '本文はありません。'}</p>
                  </div>
                  <div className="admin-field admin-field-wide">
                    <AdminPostTaxonomy category={post.category} tags={postTags} />
                  </div>
                  <div className="admin-field admin-field-wide">
                    <span className="admin-case-label">情報源</span>
                    {post.source
                      ? <p><a className="text-link admin-case-url" href={post.source} rel="noopener noreferrer" target="_blank">{post.source}</a></p>
                      : <p className="admin-case-subtitle">情報源はありません。</p>}
                  </div>
                </div>}
                {post.review_title && reviewChanged && <section className="admin-case-review">
                  <h3>審査に提出された内容</h3>
                  <div className="admin-field-grid">
                    <div className="admin-field">
                      <span className="admin-case-label">タイトル</span>
                      <p className="admin-case-copy">{post.review_title}</p>
                    </div>
                    <div className="admin-field admin-field-wide">
                      <span className="admin-case-label">本文</span>
                      <p className="admin-case-copy">{post.review_body}</p>
                    </div>
                    <div className="admin-field admin-field-wide">
                      <AdminPostTaxonomy category={post.review_category} tags={reviewTags} />
                    </div>
                    <div className="admin-field admin-field-wide">
                      <span className="admin-case-label">情報源</span>
                      {post.review_source
                        ? <p><a className="text-link admin-case-url" href={post.review_source} rel="noopener noreferrer" target="_blank">{post.review_source}</a></p>
                        : <p className="admin-case-subtitle">情報源はありません。</p>}
                    </div>
                  </div>
                </section>}
                <div className="admin-case-meta">
                  {post.hide_at !== null && <span>
                    {post.status === 'report_hidden' ? '自動非表示日時' : post.status === 'public' ? '自動非表示予定日時' : '通報による非表示期限'}
                    {' '}<strong>{new Date(post.hide_at).toLocaleString('ja-JP')}</strong>
                  </span>}
                  {post.generation_model && <span>生成モデル <strong>{post.generation_model}</strong></span>}
                  {post.generation_error && <span>生成エラー <strong>{post.generation_error}</strong></span>}
                  {post.review_model && <span>審査モデル <strong>{post.review_model}</strong></span>}
                  {post.review_reason && <span>{post.review_reason}</span>}
                  {post.review_error && <span>審査エラー <strong>{post.review_error}</strong></span>}
                </div>
                {!!post.has_article && <div className="admin-case-actions">
                  <button className="button secondary" disabled={action.busy || post.status === 'deleted' || post.status === 'hidden'}
                    onClick={() => askConfirmation({
                      action: 'hide', id: post.id, confirmLabel: hideLabel,
                      text: reportHidden ? 'この投稿を、通報が却下されても非公開のままにしますか？'
                        : 'この投稿を非公開にしますか？',
                    })}>{hideLabel}</button>
                  <button className="button secondary" disabled={action.busy || post.status === 'deleted' || (!post.can_publish && !(post.kind === 'ai' && post.status === 'draft' && !post.has_review))}
                    aria-describedby={showPublishNote ? `publish-effect-${post.id}` : undefined}
                    onClick={() => change('publish', post.id)}>{publishLabel}</button>
                  <button className="button danger" disabled={action.busy || post.status === 'deleted'} onClick={() => askConfirmation({
                    action: 'delete', id: post.id, text: 'この投稿を削除しますか？', confirmLabel: '削除する',
                  })}>削除する</button>
                </div>}
                {!!post.has_article && showPublishNote &&
                  <p className="fine" id={`publish-effect-${post.id}`}>未対応の通報がある場合、この操作ですべて却下されます。</p>}
              </div>
            </details>
          })}
        </div>
      </div>}
      {section === 'reports' && <div className="panel form admin-panel">
        <h2 ref={reportHeading} tabIndex={-1}>通報</h2>
        <div className="report-queue-selector" role="group" aria-label="通報の投稿種別">
          {reportQueues.map(queue => {
            const count = data.reportQueueCounts?.[queue] ?? 0
            return <button key={queue} className={`button ${queue === reportQueue ? 'primary' : 'secondary'}`}
              type="button" disabled={action.busy} aria-pressed={queue === reportQueue}
              aria-label={`${reportQueueLabels[queue]}、確認待ち ${count}件`} onClick={() => {
                setOpenReport(null)
                setReportResult('')
                setReportQueue(queue)
                setReportHandling(defaultReportFilters.reportHandling)
                setReportPostState(defaultReportFilters.reportState)
                setReportSort(defaultReportFilters.reportSort)
                void action.run(() => load(0, { ...defaultReportFilters, reportQueue: queue }))
              }}>
              {reportQueueLabels[queue]} <span className="admin-section-count" aria-hidden="true">{count}</span>
            </button>
          })}
        </div>
        <p className="fine">数字は、確認待ちの件数です。</p>
        {reportResult && <p className="fine" role="status">{reportResult}</p>}
        <div className="article-filters">
          <label>対応状態<select value={reportHandling} disabled={action.busy} onChange={event => {
            const handling = event.currentTarget.value
            setOpenReport(null)
            setReportResult('')
            const sort = defaultReportSort(handling)
            setReportHandling(handling)
            setReportSort(sort)
            void action.run(() => load(0, { reportHandling: handling, reportSort: sort }))
          }}>
            <option value="needs_review">管理者確認待ち</option>
            <option value="reviewed">管理者確認済み</option>
            <option value="all">すべて</option>
          </select></label>
          <label>投稿状態<select value={reportPostState} disabled={action.busy} onChange={event => {
            const state = event.currentTarget.value
            setOpenReport(null)
            setReportResult('')
            setReportPostState(state)
            void action.run(() => load(0, { reportState: state }))
          }}>
            <option value="all">すべて</option>
            <option value="report_scheduled">自動非表示予定</option>
            <option value="report_hidden">自動非表示済み</option>
            <option value="hidden">非公開</option>
            <option value="public">公開中</option>
            <option value="deleted">削除済み</option>
            <option value="missing">対象投稿なし</option>
          </select></label>
          <label>並び順<select aria-label="並び順" value={reportSort} disabled={action.busy} onChange={event => {
            const sort = event.currentTarget.value as ReportSort
            setOpenReport(null)
            setReportResult('')
            setReportSort(sort)
            void action.run(() => load(0, { reportSort: sort }))
          }}>
            <option value="oldest">受付が古い順</option>
            <option value="newest">通報が新しい順</option>
            {reportHandling !== 'needs_review' && <option value="resolved">対応が新しい順</option>}
          </select></label>
        </div>
        {!data.reports.length && <p className="admin-empty">{reportHandling === 'needs_review' && reportPostState === 'all'
          ? `${reportQueueLabels[reportQueue]}に確認待ちの通報はありません。` : '条件に一致する通報はありません。'}</p>}
        <div className="admin-case-list">
          {data.reports.map(report => {
            const postTags = parsePostTags(report.post_tags)
            const deadline = reportHideDeadline(report)
            const reasons = Object.entries(JSON.parse(report.reasons) as Record<string, number>)
              .sort((a, b) => b[1] - a[1])
            const undoBatches = JSON.parse(report.undo_batches ?? '[]') as ReportUndoBatch[]
            const open = openReport === report.post_id
            const statusLabel = report.post_status ? (adminArticleStates[report.post_status] ?? report.post_status) : '投稿なし'
            const listTime = reportSort === 'oldest' ? report.first_report_at
              : reportSort === 'resolved' ? report.resolved_at ?? report.created_at : report.created_at
            const listTimeLabel = reportSort === 'resolved' && report.resolved_at !== null ? '対応' : '受付'
            return <details className="admin-case" key={report.post_id} open={open}>
              <summary onClick={event => {
                event.preventDefault()
                setOpenReport(open ? null : report.post_id)
                setReportResult('')
              }}>
                <ChevronRight size={17} aria-hidden />
                <span className="admin-case-heading">
                  <AdminPostTitle kind={report.post_kind} title={report.post_title || '対象の投稿を特定できません'} />
                  <span className="admin-case-badges">
                    <span className="admin-badge" data-status={report.active ? 'rejected' : 'held'}>
                      {report.active ? `確認待ち ${report.active}件` : `対応済み ${report.report_count}件`}
                    </span>
                    <span className="admin-badge" data-status={report.post_status ?? 'failed'}>{statusLabel}</span>
                    {report.has_violation === 1 ? <span className="admin-badge" data-status="rejected">違反確定</span>
                      : report.violation_revoked === 1 && <span className="admin-badge" data-status="held">違反判定を取り消し</span>}
                    {!report.active && undoBatches.some(batch => batch.outcome === 'rejected') && <span className="admin-badge" data-status="held">違反なし</span>}
                    {!report.active && report.accepted > 0 && !report.has_violation && !report.violation_revoked &&
                      <span className="admin-badge" data-status="held">通報を受理</span>}
                  </span>
                  <span className="admin-case-subtitle">{reasons.map(([reason, count]) =>
                    `${reportReasons[reason as keyof typeof reportReasons] ?? reason} ${count}件`).join('・')}</span>
                  {deadline.date && <span className="admin-case-deadline" data-expired={deadline.expired || undefined}>
                    <Clock size={14} aria-hidden />{deadline.dateLabel} · {deadline.date}
                  </span>}
                </span>
                <time dateTime={new Date(listTime).toISOString()}>
                  {listTimeLabel} · {new Date(listTime).toLocaleString('ja-JP')}
                </time>
              </summary>
              {open && <div className="admin-case-content">
                <div className="admin-field-grid">
                  <div className="admin-field admin-field-wide">
                    <span className="admin-case-label">対象の投稿内容</span>
                    <p className="admin-case-copy">{report.post_body || '本文はありません。'}</p>
                  </div>
                  <div className="admin-field admin-field-wide">
                    <AdminPostTaxonomy category={report.post_category} tags={postTags} />
                  </div>
                  <div className="admin-field admin-field-wide">
                    <span className="admin-case-label">情報源</span>
                    {report.post_source
                      ? <p><a className="text-link admin-case-url" href={report.post_source} rel="noopener noreferrer" target="_blank">{report.post_source}</a></p>
                      : <p className="admin-case-subtitle">情報源はありません。</p>}
                  </div>
                </div>
                <div className="admin-case-meta">
                  {!report.active && <span>対応内訳：受理 {report.accepted}件／違反なし・却下 {report.rejected}件
                    {report.report_count > report.accepted + report.rejected && `／未記録 ${report.report_count - report.accepted - report.rejected}件`}</span>}
                  {report.resolved_at !== null && <span>最終対応日時 <strong>{new Date(report.resolved_at).toLocaleString('ja-JP')}</strong></span>}
                </div>
                <ReportDecisionHistory key={report.id} reportId={report.id} />
                <ReportModeration key={report.id} reportId={report.id} hasAuthor={Boolean(report.author_id)}
                  available={report.post_status !== null && report.post_status !== 'deleted'} active={report.active}
                  hasViolation={Boolean(report.has_violation)} postStatus={report.post_status}
                  clearWillRestore={Boolean(report.clear_will_restore)}
                  undoBatches={undoBatches}
                  onChanged={message => {
                    setOpenReport(null)
                    setReportResult(message)
                    void action.run(async () => {
                      await load(offset, undefined, true)
                      reportHeading.current?.focus()
                    })
                  }} />
              </div>}
            </details>
          })}
        </div>
      </div>}
      {section === 'appeals' && <AdminAppeals onPendingCount={appealPendingCount => {
        setData(current => current && current.appealPendingCount !== appealPendingCount ? { ...current, appealPendingCount } : current)
      }} />}
      {section === 'claims' && <div className="panel form admin-panel">
        <h2>権利侵害の申出</h2>
        {submissionFilter}
        {!data.claims.length && <p className="admin-empty">{submissionHandling === 'open'
          ? '未対応の申出はありません。'
          : submissionHandling === 'completed' ? '対応済みの申出はありません。' : '権利侵害の申出はありません。'}</p>}
        <div className="admin-case-list">
          {data.claims.map(claim => {
            const notificationStatus = claim.notified_at !== null
              ? { label: 'メール通知済み', status: 'public', description: '管理者へのメール通知は送信済みです。' }
              : claim.completed_at !== null
                ? { label: '自動再送停止', status: 'failed', description: '対応済みのため、メール通知は再送されません。' }
                : claim.notification_attempts >= submissionNotificationMaxAttempts
                  ? { label: '自動再送停止', status: 'failed', description: 'メール送信が5回失敗したため、自動再送を停止しました。' }
                  : claim.created_at <= Date.now() - submissionNotificationWindowMs
                    ? { label: '自動再送停止', status: 'failed', description: '受付から23時間を過ぎたため、自動通知の対象外です。' }
                    : { label: 'メール通知待ち', status: 'queued', description: '管理者へのメール通知を再試行中です。' }
            return <details className="admin-case" key={claim.id}>
              <summary>
                <ChevronRight size={17} aria-hidden />
                <span className="admin-case-heading">
                  <span className="admin-case-badges">
                    <span className="admin-badge" data-status={claim.completed_at === null ? 'rejected' : 'held'}>
                      {claim.completed_at === null ? '未対応' : '対応済み'}
                    </span>
                  </span>
                  <strong className="admin-case-summary-copy">{claim.details}</strong>
                  <span className="admin-case-subtitle">{claim.email}</span>
                </span>
                <time dateTime={new Date(claim.created_at).toISOString()}>
                  {new Date(claim.created_at).toLocaleString('ja-JP')}
                </time>
              </summary>
              <div className="admin-case-content">
                <a className="admin-case-target" href={claim.post_link} rel="noopener noreferrer" target="_blank">
                  対象コンテンツを開く <ExternalLink size={15} aria-hidden />
                </a>
                <div>
                  <span className="admin-case-label">申出内容</span>
                  <p className="admin-case-copy">{claim.details}</p>
                </div>
                <div className="admin-case-meta">
                  <span>通知状況 <span className="admin-badge" data-status={notificationStatus.status} title={notificationStatus.description}>
                    {notificationStatus.label}
                  </span></span>
                  <span>申出ID <code>{claim.id}</code></span>
                  <span>連絡先 <a className="text-link" href={`mailto:${claim.email}`}>{claim.email}</a></span>
                  {claim.completed_at !== null && <span>対応完了 <strong>{new Date(claim.completed_at).toLocaleString('ja-JP')}</strong></span>}
                </div>
                <div className="admin-case-actions">
                  <button className="button secondary" disabled={action.busy}
                    onClick={() => change(claim.completed_at === null ? 'close_claim' : 'reopen_claim', claim.id)}>
                    {claim.completed_at === null ? '対応済みにする' : '未対応に戻す'}
                  </button>
                </div>
              </div>
            </details>
          })}
        </div>
      </div>}
      {section === 'inquiries' && <div className="panel form admin-panel">
        <h2>お問い合わせ</h2>
        {submissionFilter}
        {!data.inquiries.length && <p className="admin-empty">{submissionHandling === 'open'
          ? '未対応のお問い合わせはありません。'
          : submissionHandling === 'completed' ? '対応済みのお問い合わせはありません。' : 'お問い合わせはありません。'}</p>}
        <div className="admin-case-list">
          {data.inquiries.map(inquiry => {
            const notificationStatus = inquiry.notified_at !== null
              ? { label: 'メール通知済み', status: 'public', description: '管理者へのメール通知は送信済みです。' }
              : inquiry.completed_at !== null
                ? { label: '自動再送停止', status: 'failed', description: '対応済みのため、メール通知は再送されません。' }
                : inquiry.notification_attempts >= submissionNotificationMaxAttempts
                  ? { label: '自動再送停止', status: 'failed', description: 'メール送信が5回失敗したため、自動再送を停止しました。' }
                  : inquiry.created_at <= Date.now() - submissionNotificationWindowMs
                    ? { label: '自動再送停止', status: 'failed', description: '受付から23時間を過ぎたため、自動通知の対象外です。' }
                    : { label: 'メール通知待ち', status: 'queued', description: '管理者へのメール通知を再試行中です。' }
            return <details className="admin-case" key={inquiry.id}>
              <summary>
                <ChevronRight size={17} aria-hidden />
                <span className="admin-case-heading">
                  <span className="admin-case-badges">
                    <span className="admin-badge" data-status={inquiry.completed_at === null ? 'rejected' : 'held'}>
                      {inquiry.completed_at === null ? '未対応' : '対応済み'}
                    </span>
                  </span>
                  <strong>{inquiry.subject}</strong>
                  <span className="admin-case-summary-copy">{inquiry.body}</span>
                  <span className="admin-case-subtitle">{inquiry.email}</span>
                </span>
                <time dateTime={new Date(inquiry.created_at).toISOString()}>
                  {new Date(inquiry.created_at).toLocaleString('ja-JP')}
                </time>
              </summary>
              <div className="admin-case-content">
                <div className="admin-field-grid">
                  <div className="admin-field">
                    <span className="admin-case-label">件名</span>
                    <p className="admin-case-copy">{inquiry.subject}</p>
                  </div>
                  <div className="admin-field admin-field-wide">
                    <span className="admin-case-label">お問い合わせ内容</span>
                    <p className="admin-case-copy">{inquiry.body}</p>
                  </div>
                  <div className="admin-field">
                    <span className="admin-case-label">返信先</span>
                    <p><a className="text-link" href={`mailto:${inquiry.email}`}>{inquiry.email}</a></p>
                  </div>
                </div>
                <div className="admin-case-meta">
                  <span>通知状況 <span className="admin-badge" data-status={notificationStatus.status} title={notificationStatus.description}>
                    {notificationStatus.label}
                  </span></span>
                  <span>受付番号 <code>{inquiry.id}</code></span>
                  {inquiry.completed_at !== null && <span>対応完了 <strong>{new Date(inquiry.completed_at).toLocaleString('ja-JP')}</strong></span>}
                </div>
                <div className="admin-case-actions">
                  <button className="button secondary" disabled={action.busy}
                    onClick={() => change(inquiry.completed_at === null ? 'complete_inquiry' : 'reopen_inquiry', inquiry.id)}>
                    {inquiry.completed_at === null ? '対応済みにする' : '未対応に戻す'}
                  </button>
                  {inquiry.completed_at !== null && <button className="button danger" disabled={action.busy} onClick={() => askConfirmation({
                    action: 'delete_inquiry', id: inquiry.id, text: '対応済みのお問い合わせと返信先を削除しますか？',
                  })}>削除</button>}
                </div>
              </div>
            </details>
          })}
        </div>
      </div>}
      {section !== 'appeals' && (offset > 0 || data.next !== null) && <nav className="admin-pagination" aria-label={`${adminSectionLabels[section]}のページ送り`}>
        <button type="button" className="button secondary" aria-label="前へ" title="前へ"
          disabled={action.busy || offset === 0} onClick={() => turnPage(Math.max(0, offset - adminPageSize))}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <span className="admin-pagination-page" role="status" aria-atomic="true">{Math.floor(offset / adminPageSize) + 1}ページ目</span>
        <button type="button" className="button secondary" aria-label="次へ" title="次へ"
          disabled={action.busy || data.next === null} onClick={() => {
            if (data.next !== null) turnPage(data.next)
          }}>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </nav>}
    </>}
    {confirmation && <Modal title={confirmation.text} onClose={() => setConfirmation(null)}>
      <Notice text={action.message} />
      <button className="button danger" disabled={action.busy} onClick={() => change(confirmation.action, confirmation.id)}>{confirmation.confirmLabel ?? '確定する'}</button>
    </Modal>}
  </section>
}

const policyContent: Record<string, { title: string; sections: [string, string][] }> = {
  terms: { title: '利用規約', sections: [
    ['雑学の内容', '本サービスにはAIを利用して作成した雑学が含まれます。内容の正確性、完全性、信頼性は保証されません。重要な判断に利用する場合は、ご自身で情報をご確認ください。'],
    ['サービスの利用', 'Zatubakuは、Batako Studioが運営する雑学の閲覧・投稿サービスです。投稿者は、投稿に必要な権利を有するものとし、投稿内容を本サービス内で表示・保存・配信することを運営に許諾します。'],
    ['投稿の取り扱い', '運営は、本規約や投稿ガイドラインへの違反、または権利侵害のおそれがあると判断した場合、投稿の公開制限や削除などの措置を行うことがあります。投稿内容をAIで自動審査することがあります。審査結果には誤りが生じる場合があり、内容の確認のため一時的に公開を制限することもあります。'],
    ['禁止事項', '虚偽と知りながら情報を投稿する行為、法令に違反する行為、他人の権利を侵害する行為、他人の個人情報を本人の同意なく掲載する行為、嫌がらせ、スパムや宣伝を目的とする投稿、不正なアクセスを禁止します。違反に対して投稿の公開制限やアカウント停止を行うことがあります。'],
    ['利用の終了', '利用者は、所定の手続きによりアカウントを削除し、サービスの利用を終了できます。取得した情報の取り扱いは、プライバシーポリシーに従います。'],
  ] },
  privacy: { title: 'プライバシーポリシー', sections: [
    ['取得する情報', 'サービスの利用に伴い、メールアドレスなどの登録情報、認証に必要な情報、投稿など利用者が提供する情報、利用履歴、IPアドレスなどのアクセスに関する情報を取得します。'],
    ['利用目的', '取得した情報は、サービスの提供・維持・改善、必要なお知らせ、お問い合わせや権利侵害の申出への対応、不正利用の防止のために利用します。投稿内容の審査には、AIを利用する場合があります。'],
    ['Cookie等の利用', 'サービスの提供や利便性の向上、不正利用の防止のため、Cookie等を利用して利用者の端末に情報を保存・参照することがあります。'],
    ['外部サービスの利用', 'サービスの運営に必要な業務の一部を外部事業者に委託し、その目的に必要な範囲で情報を取り扱うことがあります。また、利用者が外部アカウントによるログインを選択した場合は、本人確認に必要な情報を当該サービスとの間でやり取りします。'],
    ['第三者への提供', '取得した個人情報は、本人の同意がある場合や法令に基づく場合など、法令で認められる場合を除き、第三者に提供しません。'],
    ['保存と削除', '取得した情報は、利用目的に必要な期間保存し、不要になった情報は適切に削除します。アカウント削除後も、不正利用への対応や紛争の解決などに必要な記録を一部保持することがあります。'],
    ['お問い合わせ', '個人情報の取り扱いに関するご質問や、ご自身の情報の開示・訂正・削除などのご相談は、お問い合わせフォームからご連絡ください。ご依頼の内容に応じて、本人確認をお願いする場合があります。'],
  ] },
  guidelines: { title: '投稿ガイドライン', sections: [
    ['分かりやすく、簡潔に', '結論と理由を、短く分かりやすい文章で伝えましょう。'],
    ['情報源を確認する', '主張を裏付ける公的機関や専門機関などのページを記載してください。情報源を確認し、文章は自分の言葉で書いてください。'],
    ['投稿できない内容', '他人の権利を侵害する内容、本人の同意のない他人の個人情報、誹謗中傷や嫌がらせ、差別を助長する内容、スパムや宣伝を目的とする投稿は禁止します。'],
  ] },
  ai: { title: 'AI生成コンテンツについて', sections: [
    ['AIの利用範囲', 'Zatubaku公式では、AIを活用して雑学を作成・公開することがあります。AIを利用した記事には目印を表示します。'],
    ['内容の正確性', 'AI生成コンテンツには、誤りや不正確な情報が含まれる場合があります。運営は、誤りが判明した場合、内容を確認し、必要に応じて訂正や公開停止などの対応を行います。'],
  ] },
}

export function Policies({ page }: { page: string }) {
  const policy = policyContent[page]
  return <article><PageHeading icon={<Cloud size={26} />} title={policy.title} />
    <div className="panel form">{policy.sections.map(([title, content]) => <section key={title}>
      <h2>{title}</h2><p>{content}</p>
      {page === 'privacy' && title === 'お問い合わせ' && <a href="#contact" className="text-link auth-link">お問い合わせフォームへ</a>}
    </section>)}
    </div>
    <a href="#sky" className="button secondary"><ArrowLeft size={16} />雑学の空へ</a>
  </article>
}
