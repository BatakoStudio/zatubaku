import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Cloud, Cookie, History, List, Moon, Pause, Play, Plus, Shuffle, Sparkles, Sun, UserRound } from 'lucide-react'
import { api, readGuestIds, saveGuestIds, type Config, type FeedResponse, type Viewer } from './client'
import type { Card, Post } from './content'
import { Category, Landscape } from './ui'
import { AccountPanel, AdminPanel, Detail, HistoryPanel, Policies, PostsPanel, RightsPanel } from './panels'

const guestConfig: Config = { auth: false, google: false, turnstile: '' }
const cloudCount = 5

function currentRoute() {
  return location.hash.slice(1) || 'sky'
}

export function App() {
  const [route, setRoute] = useState(currentRoute)
  const [me, setMe] = useState<Viewer | null>()
  const [config, setConfig] = useState(guestConfig)
  const [guest, setGuest] = useState(readGuestIds)
  const [eaten, setEaten] = useState<string[]>([])
  const [feed, setFeed] = useState<Card[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [position, setPosition] = useState(0)
  const [loading, setLoading] = useState(true)
  const [feedError, setFeedError] = useState('')
  const [notice, setNotice] = useState('')
  const [eating, setEating] = useState(false)
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hovered, setHovered] = useState(false)
  const [list, setList] = useState(false)
  const [dark, setDark] = useState(() => {
    try { return (localStorage.getItem('zatubaku-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark' }
    catch { return false }
  })
  const [peek, setPeek] = useState<{ id: string; from: string }>()
  const request = useRef(0)
  const eatingTimer = useRef<number>(undefined)
  const skyRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const onHash = () => { setRoute(currentRoute()); setPeek(undefined) }
    const onStorage = (event: StorageEvent) => { if (event.key === 'zatubaku-eaten' || event.key === null) setGuest(readGuestIds()) }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('storage', onStorage)
      clearTimeout(eatingTimer.current)
    }
  }, [])

  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])

  const refreshMe = useCallback(async () => {
    const data = await api<{ user: Viewer | null }>('me')
    setMe(data.user)
  }, [])

  useEffect(() => {
    void api<Config>('config').then(setConfig).catch(() => {})
    void refreshMe().catch(() => setMe(null))
  }, [refreshMe])

  const loadFeed = useCallback(async (after?: string) => {
    const run = ++request.current
    setLoading(true)
    setFeedError('')
    const hidden = new Set(me ? eaten : guest)
    let next = after ?? null
    try {
      // A bounded walk skips guest-local history without uploading IDs or polling.
      for (let attempt = 0; attempt < 3; attempt++) {
        const batch: FeedResponse = await api<FeedResponse>(`feed${next ? '?cursor=' + encodeURIComponent(next) : ''}`)
        if (run !== request.current) return
        next = batch.cursor
        const items = batch.items.filter(post => !hidden.has(post.id))
        if (items.length || !next) {
          setFeed(items)
          setPosition(0)
          setCursor(next)
          return
        }
      }
      setFeed([])
      setPosition(0)
      setCursor(next)
    } catch (error) {
      if (run === request.current) setFeedError((error as Error).message)
    } finally {
      if (run === request.current) setLoading(false)
    }
  }, [eaten, guest, me])

  const viewer = me === undefined ? undefined : me?.id ?? null
  const loadedFor = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (viewer === undefined || loadedFor.current === viewer) return
    loadedFor.current = viewer
    void loadFeed()
  }, [viewer, loadFeed])

  const hidden = new Set(me ? eaten : guest)
  const available = feed.filter(post => !hidden.has(post.id))
  const offset = available.length ? position % available.length : 0
  const clouds = available.slice(offset).concat(available.slice(0, offset)).slice(0, list ? 12 : cloudCount)
  const frozen = paused || hovered || Boolean(peek) || route !== 'sky'

  useEffect(() => {
    if (frozen || list || available.length <= cloudCount) return
    const timer = window.setTimeout(() => setPosition(previous => previous + 1), 19_000)
    return () => clearTimeout(timer)
  }, [available.length, frozen, list, position])

  function toggleTheme() {
    setDark(!dark)
    try { localStorage.setItem('zatubaku-theme', dark ? 'light' : 'dark') } catch { /* Storage may be blocked. */ }
  }

  function updateGuest(ids: string[]) {
    setGuest(ids)
    try { saveGuestIds(ids) } catch { setNotice('端末への保存ができなかったため、履歴はこの画面を閉じるまで保持されます。') }
  }

  async function eat(post: Post) {
    setNotice('ひとくち、いただきました！')
    if (me) {
      try {
        await api(`history/${post.id}`, 'PUT')
        setEaten(previous => [...previous, post.id])
      } catch (error) { setNotice(''); throw error }
    } else {
      await api<Post>(`posts/${post.id}`)
      updateGuest([...new Set([post.id, ...guest])])
    }
    setEating(true)
    clearTimeout(eatingTimer.current)
    eatingTimer.current = window.setTimeout(() => setEating(false), 1100)
    closePeek()
  }

  async function uneat(post: Post) {
    if (me) {
      await api(`history/${post.id}`, 'DELETE')
      setEaten(previous => previous.filter(id => id !== post.id))
    } else updateGuest(guest.filter(id => id !== post.id))
    setFeed(previous => [post, ...previous.filter(item => item.id !== post.id)])
    setPosition(0)
    setNotice('雑学を空に戻しました。')
    closePeek()
  }

  async function importGuest() {
    const ids = guest.slice(0, 50)
    if (!ids.length) return
    await api('history/import', 'POST', { ids })
    updateGuest(guest.filter(id => !ids.includes(id)))
    setEaten(previous => [...new Set([...previous, ...ids])])
    setNotice('端末の履歴を登録しました。')
  }

  function closePeek() {
    setPeek(undefined)
    if (route.startsWith('post/')) location.hash = 'sky'
  }

  const articleId = route.startsWith('post/') ? route.slice(5) : undefined
  const atSky = route === 'sky'
  const countLabel = !me && guest.length > 0 ? guest.length : null
  return <>
    <a className="skip" href="#main-content" onClick={event => {
      event.preventDefault()
      document.getElementById('main-content')?.focus()
    }}>本文へ移動</a>
    <header className="topbar">
      <div className="topbar-inner">
        <a className="brand" href="#sky" aria-label="Zatubaku ホーム">
          <span className="brand-mark"><img src="/baku.svg" width="42" height="32" alt="" /></span>
          <span>Zatubaku<span className="brand-kana">ザツバク</span></span>
        </a>
        <nav aria-label="メインメニュー">
          <a className={atSky ? 'nav-active' : ''} href="#sky" aria-current={atSky ? 'page' : undefined}><Cloud size={19} />雑学の空</a>
          <a className={route === 'history' ? 'nav-active' : ''} href="#history" aria-current={route === 'history' ? 'page' : undefined}>
            <History size={18} />お腹のなか{countLabel !== null && <span className="count-badge">{countLabel}</span>}
          </a>
        </nav>
        <div className="header-actions">
          <button className="icon-button theme-button" onClick={toggleTheme} aria-label={dark ? 'ライトモード' : 'ダークモード'}>
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <a className="account-link" href="#account">
            {me ? <span className={`profile-avatar ${me.avatar}`}><img src="/baku.svg" alt="" width="23" height="16" /></span> : <UserRound size={17} />}
            <span>{me ? 'アカウント' : 'ログイン'}</span>
          </a>
        </div>
      </div>
    </header>

    <main id="main-content" tabIndex={-1}>
      {atSky ? <div className="home">
        <section className="intro">
          <h1>雑学を、<span>ばくばく。</span></h1>
          <p>空に浮かぶ雑学をつかまえて、バクと一緒にひとくち。</p>
        </section>
        <section ref={skyRef} aria-label="雑学の雲" className={`sky ${list ? 'sky-list' : ''} ${frozen ? 'frozen' : ''}`}
          onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
          onFocusCapture={() => setHovered(true)} onBlurCapture={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setHovered(false)
          }}>
          <Landscape eating={eating} />
          <div className="sky-label"><span /> 雑学の空</div>
          {!loading && clouds.length > 0 && <div className="clouds">
            {clouds.map(post => <div className="cloud-position" key={post.id}>
              <button className="trivia-cloud" aria-label={`${post.category}、${post.title}を覗く`}
                onClick={() => setPeek({ id: post.id, from: 'sky' })}>
                <Category name={post.category} />
                <span className="cloud-title">{post.title}</span>
              </button>
            </div>)}
          </div>}
          {(loading || feedError || clouds.length === 0) && <div className="sky-status" role="status">
            <Cloud size={28} aria-hidden />
            <strong>{loading ? '雲を探しています…' : feedError ||
              (cursor ? '次の空に雑学があるかも。' : 'いま見つかる雑学は、ぜんぶ食べました！')}</strong>
            {!loading && <button className="button secondary" onClick={() => void loadFeed(feedError ? undefined : cursor ?? undefined)}>
              {feedError ? 'もう一度試す' : cursor ? '次の空へ' : '空を見にいく'}
            </button>}
          </div>}
          <p className={`mascot-note ${eating ? 'eating-note' : ''}`}>{eating ? 'もぐもぐ！' : 'きみの「へぇ！」が、だいこうぶつ。'}</p>
        </section>
        <div className="sky-controls">
          <div className="sky-tools">
            <button className="button control" aria-pressed={paused} onClick={() => setPaused(!paused)}>
              {paused ? <Play size={16} /> : <Pause size={16} />}{paused ? '動きを再開' : '動きを止める'}
            </button>
            <button className="button control" aria-pressed={list} onClick={() => setList(!list)}>
              {list ? <Cloud size={17} /> : <List size={17} />}{list ? '雲を表示' : 'リスト表示'}
            </button>
          </div>
          <button className="button secondary" disabled={loading}
            onClick={() => void loadFeed(cursor ?? undefined)}><Shuffle size={16} />雲を入れ替える</button>
        </div>
        <div className="how-to" aria-label="遊び方">
          <span><Cloud size={17} />雲をえらぶ</span><ArrowRight size={14} aria-hidden />
          <span><Sparkles size={17} />雑学をのぞく</span><ArrowRight size={14} aria-hidden />
          <span><Cookie size={17} />バクとたべる</span>
        </div>
      </div> : <div className="inner-page" key={route}>
        {articleId !== undefined && <Detail key={articleId} id={articleId} fullPage
          history={hidden.has(articleId)} me={me ?? null} config={config} onClose={closePeek} onEat={eat} onUneat={uneat} />}
        {route === 'history' && <HistoryPanel me={me ?? null} guest={guest} revision={eaten.length} onPeek={id => setPeek({ id, from: 'history' })} importGuest={importGuest} />}
        {route === 'account' && <AccountPanel me={me ?? null} config={config} refreshMe={refreshMe} />}
        {route === 'mine' && (me ? <PostsPanel /> : <LoginLink />)}
        {route === 'admin' && (me?.admin ? <AdminPanel /> : <LoginLink />)}
        {route === 'rights' && <RightsPanel config={config} />}
        {['terms', 'privacy', 'guidelines', 'ai'].includes(route) && <Policies page={route} />}
        {articleId === undefined && !['history', 'account', 'mine', 'admin', 'rights', 'terms', 'privacy', 'guidelines', 'ai'].includes(route) &&
          <section><h1>ページが見つかりません</h1><a className="button primary" href="#sky">雑学の空に戻る</a></section>}
      </div>}
    </main>

    <footer className="footer">
      <span>© Batako Studio</span>
      <nav aria-label="サービス情報">
        {me && <a href="#mine"><Plus size={14} />投稿する</a>}
        <a href="#terms">利用規約</a><a href="#privacy">プライバシー</a><a href="#guidelines">投稿ガイドライン</a>
        <a href="#rights">権利侵害の申出</a><a href="#ai">AI生成について</a>
      </nav>
    </footer>
    <div className={notice ? 'toast' : 'sr-only'} role="status" onAnimationEnd={() => setNotice('')}>{notice}</div>
    {peek && <Detail key={peek.id} id={peek.id} history={peek.from === 'history'} me={me ?? null} config={config}
      onClose={closePeek} onEat={eat} onUneat={uneat} />}
  </>
}

function LoginLink() {
  return <section><h1>ログインが必要です</h1><a className="button primary" href="#account">ログインへ</a></section>
}
