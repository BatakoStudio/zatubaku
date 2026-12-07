import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowUpRight, ChevronRight, Cloud, ExternalLink, Fingerprint, Flag, Ghost, History, Mail, LogIn, Plus, Settings, Share2, Trash2 } from 'lucide-react'
import { api, auth, type Config, type Viewer } from './client'
import { categories, limits, reportReasons, type Card, type OwnPost, type Post } from './content'
import { BakuProfile, BiteIcon, Category, CloudShape, Modal, ReleasedCloud, Turnstile } from './ui'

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
      <PageHeading icon={<Plus size={25} />} title="振る舞った雑学">短くて分かりやすい、身近な雑学を投稿できます。</PageHeading>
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

const adminPostStatuses: Record<string, string> = {
  draft: '下書き', public: '公開中', hidden: '非公開', deleted: '削除済み',
}

type AdminData = {
  posts: { id: string; title: string; body: string; source: string; kind: string; status: string; author_id: string | null; hide_at: number | null }[]
  reports: { id: string; post_id: string; reason: keyof typeof reportReasons; active: number }[]
  claims: { id: string; post_link: string; email: string; details: string; created_at: number; notified_at: number | null; notification_attempts: number }[]
  inquiries: { id: string; email: string; subject: string; body: string; created_at: number; completed_at: number | null; notified_at: number | null; notification_attempts: number }[]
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
          <p className="fine">{claim.notified_at !== null ? '通知済み' : claim.notification_attempts >= 5 || claim.created_at <= Date.now() - 23 * 3_600_000 ? '通知停止・未送信' : '通知待ち'}</p>
          <button className="button danger" disabled={action.busy} onClick={() => setConfirmation({
            action: 'close_claim', id: claim.id, text: '対応済みの申出と連絡先を削除しますか？',
          })}>対応済みにして削除</button>
        </div>)}
      </div>
      <div className="panel form admin-panel">
        <h2>お問い合わせ</h2>
        {!data.inquiries.length && <p className="fine">お問い合わせはありません。</p>}
        {data.inquiries.map(inquiry => <details className="admin-row admin-post" key={inquiry.id}>
          <summary>
            <ChevronRight size={16} aria-hidden />
            <span className="admin-post-heading">
              <strong>{inquiry.subject}</strong>
              <span className="admin-post-meta">
                <span>{inquiry.completed_at === null ? '未対応' : '対応済み'}</span>
                <time dateTime={new Date(inquiry.created_at).toISOString()}>{new Date(inquiry.created_at).toLocaleString('ja-JP')}</time>
                <span>{inquiry.notified_at !== null ? '通知済み' : inquiry.notification_attempts >= 5 || inquiry.created_at <= Date.now() - 23 * 3_600_000 ? '通知失敗' : '通知待ち'}</span>
              </span>
            </span>
          </summary>
          <div className="admin-record">
            <p className="fine">受付番号 {inquiry.id}</p>
            <a className="text-link" href={`mailto:${inquiry.email}`}>{inquiry.email}</a>
            <p className="article-body">{inquiry.body}</p>
            {inquiry.completed_at !== null && <p className="fine">対応完了 {new Date(inquiry.completed_at).toLocaleString('ja-JP')}</p>}
            <div className="detail-actions">
              <button className="button secondary" disabled={action.busy}
                onClick={() => change(inquiry.completed_at === null ? 'complete_inquiry' : 'reopen_inquiry', inquiry.id)}>
                {inquiry.completed_at === null ? '対応済みにする' : '未対応に戻す'}
              </button>
              {inquiry.completed_at !== null && <button className="button danger" disabled={action.busy} onClick={() => setConfirmation({
                action: 'delete_inquiry', id: inquiry.id, text: '対応済みのお問い合わせと返信先を削除しますか？',
              })}>削除</button>}
            </div>
          </div>
        </details>)}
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
    ['サービスの利用', 'Zatubakuは、Batako Studioが運営する雑学の閲覧・投稿サービスです。投稿者は、投稿に必要な権利を有するものとし、投稿内容を本サービス内で表示・保存・配信することを運営に許諾します。'],
    ['投稿の取り扱い', '運営は、本規約や投稿ガイドラインへの違反、または権利侵害のおそれがあると判断した場合、投稿の公開制限や削除などの措置を行うことがあります。内容を確認するため、一時的に公開を制限する場合もあります。'],
    ['禁止事項', '虚偽と知りながら情報を投稿する行為、他人の権利を侵害する行為、他人の個人情報を本人の同意なく掲載する行為、嫌がらせ、スパムや宣伝を目的とする投稿、不正なアクセスを禁止します。違反に対して投稿の公開制限やアカウント停止を行うことがあります。'],
    ['利用の終了', '利用者は、所定の手続きによりアカウントを削除し、サービスの利用を終了できます。取得した情報の取り扱いは、プライバシーポリシーに従います。'],
  ] },
  privacy: { title: 'プライバシーポリシー', sections: [
    ['取得する情報', 'サービスの利用に伴い、メールアドレスなどの登録情報、認証に必要な情報、投稿など利用者が提供する情報、利用履歴、IPアドレスなどのアクセスに関する情報を取得します。'],
    ['利用目的', '取得した情報は、サービスの提供・維持・改善、必要なお知らせ、お問い合わせや権利侵害の申出への対応、不正利用の防止のために利用します。'],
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
    ['AIの利用範囲', 'Zatubaku公式では、AIを活用して雑学を作成・公開することがあります。AI生成記事にはその旨と情報源を表示します。'],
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
