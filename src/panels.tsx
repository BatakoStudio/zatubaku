import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowUpRight, ChevronRight, Cloud, createLucideIcon, ExternalLink, Fingerprint, Flag, Ghost, History, LogIn, Plus, Settings, Share2, Trash2 } from 'lucide-react'
import { api, auth, type Config, type Viewer } from './client'
import { avatarNames, categories, limits, reportReasons, type Card, type OwnPost, type Post } from './content'
import { BiteIcon, Category, CloudShape, Modal, ReleasedCloud, Turnstile } from './ui'

function Notice({ text }: { text: string }) {
  return text ? <p className="form-message" role="status">{text}</p> : null
}

function completeHttpsUrl(value: string) {
  const trimmed = value.trim()
  if (!trimmed || /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) || trimmed.startsWith('//')) return trimmed
  return `https://${trimmed}`
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function run(action: () => Promise<unknown>, success = '') {
    setBusy(true)
    setMessage('')
    try { await action(); setMessage(success) } catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }
  return { busy, message, run }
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

const BakuProfile = createLucideIcon('BakuProfile', [
  ['path', { d: 'M4 19v-4a7 7 0 0 1 3-5.7L6.5 7a2 2 0 0 1 3.8-1.2l.8 2.2h1a6 6 0 0 1 5.6 3.8l1.2 3.1a2 2 0 0 0 2 1.1 2 2 0 0 1-.4 4h-2.6a6 6 0 0 1-4.6-2.1L12 16', key: 'outline' }],
  ['path', { d: 'M13.5 12h.01', key: 'eye' }],
])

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
        <span>{post.kind === 'ai' ? 'AI生成 · Zatubaku公式' : post.kind === 'official' ? 'Zatubaku公式' : 'ユーザー投稿'}</span>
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
          <span className="history-card-title"><Category name={post.category} /><span>{post.title}</span></span>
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
        <form className="form auth-form" onSubmit={event => submit(event, async () => {
          const { status } = await api<{ status: 'verified' | 'existing' | 'unavailable' }>(purpose + '/verify', 'POST', { email, code })
          setStage(status === 'verified' ? 'passkey' : status)
        })}>
          <p>{email} に送信した6桁のコードを入力してください。有効期限は5分です。</p>
          <label>確認コード
            <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              required value={code} onChange={event => setCode(event.currentTarget.value)} />
          </label>
          <button type="submit" className="button primary" disabled={action.busy}>確認する</button>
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
      <p>プロフィールとログイン方法を管理できます。</p>
    </header>
    <Notice text={action.message} />
    <form key={me.id} className="panel auth-panel form auth-form" onSubmit={event => {
      event.preventDefault()
      const values = new FormData(event.currentTarget)
      void action.run(async () => {
        await api('me', 'PATCH', { name: values.get('name'), avatar: values.get('avatar') })
        await refreshMe()
      }, 'プロフィールを保存しました。')
    }}>
      <h2>プロフィール</h2>
      <label>表示名<input name="name" defaultValue={me.name} maxLength={30} required /></label>
      <label>プロフィール画像<select name="avatar" defaultValue={me.avatar}>
        {Object.entries(avatarNames).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <button className="button primary" disabled={action.busy}>保存する</button>
      <nav className="account-links" aria-label="アカウント管理">
        <a className="text-link auth-link" href="#mine">自分の投稿を管理</a>
        {me.admin && <a className="text-link auth-link" href="#admin">運用管理</a>}
      </nav>
    </form>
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
      <p>プロフィール、ログイン情報、食べた履歴を削除し、投稿は取り下げます。この操作は取り消せません。</p>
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

export function PostsPanel() {
  const [posts, setPosts] = useState<OwnPost[]>([])
  const [edit, setEdit] = useState<OwnPost | 'new' | null>(null)
  const [next, setNext] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<OwnPost | null>(null)
  const action = useAction()
  async function load(offset = 0) {
    const result = await api<{ items: OwnPost[]; next: number | null }>(`mine?offset=${offset}`)
    setPosts(previous => offset ? [...previous, ...result.items] : result.items)
    setNext(result.next)
  }
  useEffect(() => { void action.run(() => load()) }, [])
  const current = edit === 'new' ? null : edit

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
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
    void action.run(async () => {
      await api(current ? `mine/${current.id}` : 'mine', current ? 'PUT' : 'POST', payload)
      setEdit(null)
      await load()
    }, payload.status === 'draft' ? '下書きを保存しました。' : '雑学を公開しました。')
  }

  return <section className="posts-page">
    <div className="posts-heading">
      <PageHeading icon={<Plus size={25} />} title="自分の投稿">耳で聞いても伝わる、短くて身近な雑学を投稿できます。</PageHeading>
      {!edit && <button className="button primary" onClick={() => setEdit('new')}><Plus size={18} aria-hidden />新しい雑学</button>}
    </div>
    <Notice text={action.message} />
    {edit ? <form className="panel form post-editor" key={current?.id ?? 'new'} noValidate onSubmit={save}>
      <h2>{current ? '雑学を編集' : '雑学を投稿'}</h2>
      <label>タイトル<input name="title" required maxLength={limits.title} defaultValue={current?.title} /></label>
      <label>本文（公開時に必須）<textarea name="body" rows={7} maxLength={limits.body} defaultValue={current?.body} /></label>
      <label>カテゴリ<select name="category" defaultValue={current?.category}>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>タグ（読点またはカンマで区切る。5個まで）<input name="tags" defaultValue={current?.tags.join('、')} maxLength={104} /></label>
      <label>情報源（公開時に必須）<input name="source" type="url" placeholder="example.com" maxLength={400} defaultValue={current?.source}
        onBlur={event => { event.currentTarget.value = completeHttpsUrl(event.currentTarget.value) }} /></label>
      <div className="detail-actions">
        <button className="button primary" value="public" disabled={action.busy}>公開する</button>
        <button className="button secondary" value="draft" disabled={action.busy}>下書き保存</button>
        <button type="button" className="button control" onClick={() => setEdit(null)}>キャンセル</button>
      </div>
    </form> : <>
      {!action.busy && !posts.length && <div className="blank panel">まだ投稿がありません。</div>}
      {posts.length > 0 && <ul className="card-list">{posts.map(post => {
        const moderated = post.status === 'hidden' || (post.hideAt !== null && post.hideAt <= Date.now())
        return <li className="panel post-card" key={post.id}>
          <div className="detail-meta"><Category name={post.category} />
            <span>{moderated ? '非公開' : post.status === 'draft' ? '下書き' : '公開中'}</span>
          </div>
          <h2>{post.title}</h2>
          <BiteCounts {...post.biteCounts} />
          {post.moderationReason && <p className="fine">{post.moderationReason}
            {!moderated && post.hideAt ? ` · 非公開予定 ${new Date(post.hideAt).toLocaleString('ja-JP')}` : ''}</p>}
          <div className="detail-actions">
            <button className="button secondary" disabled={moderated || post.hideAt !== null} onClick={() => setEdit(post)}>編集</button>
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
      <label>該当箇所と侵害されている権利<textarea name="details" rows={6} minLength={10} maxLength={1500} required /></label>
      <Turnstile key={reset} siteKey={config.turnstile} action="rights" onToken={setToken} />
      <button className="button primary" disabled={!token || action.busy}>申出を送る</button>
    </form>}
  </section>
}

const adminPostStatuses: Record<string, string> = {
  draft: '下書き', public: '公開中', hidden: '非公開', deleted: '削除済み',
}

type AdminData = {
  posts: { id: string; title: string; body: string; source: string; kind: string; status: string; author_id: string | null; hide_at: number | null }[]
  reports: { id: string; post_id: string; reason: keyof typeof reportReasons; active: number }[]
  claims: { id: string; post_link: string; email: string; details: string }[]
  settings: { name: string; value: number }[]
  next: number | null
}

export function AdminPanel() {
  const [data, setData] = useState<AdminData>()
  const [offset, setOffset] = useState(0)
  const [confirmation, setConfirmation] = useState<{ action: string; id: string; text: string } | null>(null)
  const action = useAction()
  async function load(page = offset) {
    setData(await api<AdminData>(`admin?offset=${page}`))
    setOffset(page)
  }
  useEffect(() => { void action.run(() => load()) }, [])

  function change(operation: string, id: string, value?: boolean) {
    void action.run(async () => {
      await api('admin', 'POST', { action: operation, id, value })
      setConfirmation(null)
      await load()
    }, '変更を保存しました。')
  }

  return <section className="admin-page">
    <PageHeading icon={<Settings size={24} />} title="運用管理" />
    <Notice text={action.message} />
    {!data && action.busy && <p className="fine" role="status">運用情報を読み込んでいます…</p>}
    {data && <>
      <div className="panel form admin-panel admin-switches">
        <h2>機能の利用設定</h2>
        {[
          ['member_posts', 'ユーザー投稿', 'ユーザーからの雑学投稿を受け付けます。'],
          ['registrations', 'メールでの新規登録', 'メールアドレスを使ったアカウント登録を受け付けます。'],
          ['ai', 'AI下書き生成', 'AIによる雑学の下書き作成を行います。'],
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
      <form className="panel form admin-panel admin-account" onSubmit={event => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        const operation = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        if (operation?.value === 'restore') change('restore', String(values.get('id')))
        else setConfirmation({ action: 'suspend', id: String(values.get('id')), text: 'このアカウントを停止しますか？' })
      }}>
        <h2>アカウント停止</h2>
        <label>ユーザーID<input name="id" required list="author-ids" />
          <datalist id="author-ids">{[...new Set(data.posts.flatMap(post => post.author_id ?? []))].map(id => <option key={id}>{id}</option>)}</datalist>
        </label>
        <div className="detail-actions"><button className="button danger" value="suspend" disabled={action.busy}>停止</button>
          <button className="button secondary" value="restore" disabled={action.busy}>停止解除</button></div>
      </form>
      <div className="panel form admin-panel">
        <h2>投稿</h2>
        {!data.posts.length && <p className="fine">投稿はありません。</p>}
        {data.posts.map(post => <details className="admin-row admin-post" key={post.id}>
          <summary>
            <ChevronRight size={16} aria-hidden />
            <span className="admin-post-heading">
              <strong>{post.title || '取り下げられた投稿'}</strong>
              <span className="admin-post-meta">
                <span className="admin-badge" data-status={post.status}>{adminPostStatuses[post.status] ?? post.status}</span>
                {post.kind === 'ai' && <span>AI生成</span>}
                {post.hide_at !== null && <span>公開期限 {new Date(post.hide_at).toLocaleString('ja-JP')}</span>}
              </span>
            </span>
          </summary>
          <p className="article-body">{post.body}</p>{post.source && <Source url={post.source} />}
          <div className="detail-actions">
            <button className="button secondary" disabled={action.busy || post.status === 'deleted'} onClick={() => change('hide', post.id)}>非公開</button>
            <button className="button secondary" disabled={action.busy || post.status === 'deleted' || !post.source}
              onClick={() => change('publish', post.id)}>{post.status === 'draft' ? '公開' : '再公開・通報を解除'}</button>
            <button className="button danger" disabled={action.busy || post.status === 'deleted'} onClick={() => setConfirmation({
              action: 'delete', id: post.id, text: 'この投稿を削除しますか？',
            })}>削除</button>
          </div>
        </details>)}
      </div>
      <div className="panel form admin-panel">
        <h2>通報</h2>
        {!data.reports.length && <p className="fine">通報はありません。</p>}
        {data.reports.map(report => <div className="admin-row admin-record" key={report.id}>
          <strong>{reportReasons[report.reason]}</strong><p className="fine">投稿ID {report.post_id}</p>
          <button className="button secondary" onClick={() => change('dismiss', report.id)} disabled={action.busy || !report.active}>
            {report.active ? '通報を却下' : '対応済み'}
          </button>
        </div>)}
      </div>
      <div className="panel form admin-panel">
        <h2>権利侵害の申出</h2>
        {!data.claims.length && <p className="fine">申出はありません。</p>}
        {data.claims.map(claim => <div className="admin-row admin-record" key={claim.id}>
          <a className="text-link" href={claim.post_link} rel="noopener noreferrer" target="_blank">{claim.post_link}</a>
          <p className="fine">{claim.email}</p><p className="article-body">{claim.details}</p>
          <button className="button danger" disabled={action.busy} onClick={() => setConfirmation({
            action: 'close_claim', id: claim.id, text: '対応済みの申出と連絡先を削除しますか？',
          })}>対応済みにして削除</button>
        </div>)}
      </div>
      {(offset > 0 || data.next !== null) && <div className="detail-actions admin-pagination">
        {offset > 0 && <button className="button secondary" disabled={action.busy} onClick={() => void action.run(() => load(Math.max(0, offset - 30)))}>前のページ</button>}
        {data.next !== null && <button className="button secondary" disabled={action.busy} onClick={() => void action.run(() => load(data.next!))}>次のページ</button>}
      </div>}
    </>}
    {confirmation && <Modal title={confirmation.text} onClose={() => setConfirmation(null)}>
      <Notice text={action.message} />
      <button className="button danger" disabled={action.busy} onClick={() => change(confirmation.action, confirmation.id)}>確定する</button>
    </Modal>}
  </section>
}

const policyContent: Record<string, { title: string; sections: [string, string][] }> = {
  terms: { title: '利用規約', sections: [
    ['サービスの利用', 'Zatubakuは、Batako Studioが運営する雑学の閲覧・投稿サービスです。投稿者は、投稿に必要な権利を持ち、Zatubakuでの表示・保存・配信に使うことを許可するものとします。'],
    ['通報と公開制限', '通常の通報は1人で72時間後、2人で24時間後、3人以上で即時に公開を停止します。著作権侵害、プライバシー侵害、誹謗中傷の通報は即時停止の対象です。運営が内容を確認し、公開制限を解除する場合があります。'],
    ['禁止事項', '虚偽の情報、権利侵害、個人情報の無断掲載、嫌がらせ、スパム、不正なアクセスを禁止します。違反に対して投稿の公開制限やアカウント停止を行うことがあります。'],
    ['アカウント削除', '設定からアカウントを削除すると、認証情報、プロフィール、食べた履歴が削除され、投稿は非公開になります。削除後のデータの扱いはプライバシーポリシーをご確認ください。'],
  ] },
  privacy: { title: 'プライバシーポリシー', sections: [
    ['取得する情報', 'アカウント登録には認証済みのメールアドレスが必要です。Googleログインでは認証に必要な識別子も取得します。パスキーでは公開鍵などの認証情報を保存します。指紋や顔のデータは端末側で処理されます。'],
    ['利用目的', '認証、プロフィール、投稿と履歴、通報対応、不正利用防止に必要な情報を扱います。未ログイン時の食べた履歴と表示設定はブラウザーに保存します。'],
    ['外部サービス', 'Cloudflareでサービスを配信し、メール登録時の確認コード送信、権利侵害の申出、通報にTurnstileを利用します。Googleでログインする場合はGoogleの認証サービスを、メールアドレスで新規登録する場合は確認コードの送信にResendを利用します。'],
    ['削除・保存', 'アカウント削除時は認証情報、プロフィール、食べた履歴を削除し、投稿本文を消去します。通報と運用記録は利用者への紐付けを解除できる形で保持します。権利侵害の申出と返信先は対応完了後に削除します。'],
  ] },
  guidelines: { title: '投稿ガイドライン', sections: [
    ['耳で聞いて分かる文章に', '身近な題材を選び、結論と理由を短い文章で伝えましょう。図を見なくても内容を理解できる文章を歓迎します。'],
    ['情報源を確認する', '主張を裏付ける公的機関や専門機関などのページを記載してください。情報源を確認し、文章は自分の言葉で書いてください。'],
    ['投稿できない内容', '権利侵害、個人情報の無断掲載、誹謗中傷、不適切な表現、宣伝目的の投稿は公開を制限することがあります。'],
  ] },
  ai: { title: 'AI生成コンテンツについて', sections: [
    ['AIの利用範囲', 'Zatubaku公式は、確認した情報源をもとにAIで記事の下書きを作ることがあります。AI生成記事にはその旨と情報源を表示します。'],
    ['公開と訂正', 'AIが生成した原稿は下書きとして扱い、運営が根拠と内容の一致を確認してから公開します。誤りを見つけた場合は記事の通報機能をご利用ください。'],
  ] },
}

export function Policies({ page }: { page: string }) {
  const policy = policyContent[page]
  return <article><PageHeading icon={<Cloud size={26} />} title={policy.title} />
    <div className="panel form">{policy.sections.map(([title, content]) => <section key={title}>
      <h2>{title}</h2><p>{content}</p>
    </section>)}
      <a href="#rights" className="text-link">権利侵害の申出窓口</a>
    </div>
    <a href="#sky" className="button secondary"><ArrowLeft size={16} />雑学の空へ</a>
  </article>
}
