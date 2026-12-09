import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Cloud, Ghost, History, NotebookPen, Plus, Settings } from 'lucide-react'
import { api, getGuestId, readGuestIds, saveGuestIds, type Config, type FeedResponse, type Viewer } from './client'
import { MyModeration } from './moderation-panels'
import { getAdminSection } from './admin-sections'
import type { Card, Post } from './content'
import { CloudStream } from './cloud-stream'
import { BakuProfile, BellyContours, Landscape, StarField } from './ui'
import { AccountPanel, AdminPanel, ContactPanel, Detail, HistoryPanel, Policies, PostsPanel, RegistrationPanel, RightsPanel } from './panels'

const guestConfig: Config = { auth: false, google: false, emailRegistration: false, recovery: false, contact: false, turnstile: '' }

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
  const [loading, setLoading] = useState(true)
  const [feedError, setFeedError] = useState('')
  const [notice, setNotice] = useState('')
  const [bite, setBite] = useState<number | null>(null)
  const [peek, setPeek] = useState<{ id: string; from: string }>()
  const request = useRef(0)
  const biteTimer = useRef<number>(undefined)

  useEffect(() => {
    const onHash = () => { setRoute(currentRoute()); setPeek(undefined) }
    const onStorage = (event: StorageEvent) => { if (event.key === 'zatubaku-eaten' || event.key === null) setGuest(readGuestIds()) }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('storage', onStorage)
      clearTimeout(biteTimer.current)
    }
  }, [])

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
    if (!after) { setFeed([]); setCursor(null) }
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
          setFeed(previous => after ? [...new Map([...previous, ...items].map(item => [item.id, item])).values()] : items)
          setCursor(next)
          return
        }
      }
      setCursor(next)
    } catch (error) {
      if (run === request.current) setFeedError((error as Error).message)
    } finally {
      if (run === request.current) setLoading(false)
    }
  }, [eaten, guest, me])

  useEffect(() => {
    if (!me) return
    const refreshNotices = () => { void refreshMe().catch(() => {}) }
    window.addEventListener('focus', refreshNotices)
    return () => window.removeEventListener('focus', refreshNotices)
  }, [me?.id, refreshMe])

  const viewer = me === undefined ? undefined : me?.id ?? null
  useEffect(() => {
    if (!viewer || !guest.length) return
    let active = true
    const ids = guest.slice(0, 50)
    void api('history/import', 'POST', { ids, guestId: getGuestId() }).then(() => {
      if (!active) return
      const imported = new Set(ids)
      const remaining = [...new Set([...guest, ...readGuestIds()])].filter(id => !imported.has(id))
      saveGuestIds(remaining)
      setGuest(remaining)
      setEaten(previous => [...new Set([...previous, ...ids])])
    }).catch(() => {
      if (active) setNotice('端末の履歴を取り込めませんでした。ページを開き直すと再試行します。')
    })
    return () => { active = false }
  }, [viewer, guest])

  const loadedFor = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (route !== 'sky') { loadedFor.current = undefined; return }
    if (viewer === undefined || loadedFor.current === viewer) return
    loadedFor.current = viewer
    void loadFeed()
  }, [route, viewer, loadFeed])

  const excluded = me ? eaten : guest
  const hidden = useMemo(() => new Set(excluded), [excluded])
  const available = useMemo(() => feed.filter(card => !hidden.has(card.id)), [feed, hidden])
  const loadNext = useCallback(() => {
    if (cursor && !loading && !feedError) void loadFeed(cursor)
  }, [cursor, loading, feedError, loadFeed])

  function updateGuest(ids: string[]) {
    setGuest(ids)
    try { saveGuestIds(ids); return true } catch {
      setNotice('端末への保存ができなかったため、履歴はこの画面を閉じるまで保持されます。')
      return false
    }
  }

  async function eat(post: Post) {
    let saved = true
    if (me) {
      await api(`history/${post.id}`, 'PUT')
      setEaten(previous => [...previous, post.id])
    } else {
      await api(`guest-bites/${post.id}`, 'PUT', { guestId: getGuestId() })
      saved = updateGuest([...new Set([post.id, ...guest])])
    }
    if (saved) setNotice('ぱくっ！ 雑学がお腹のなかに入りました。')
    if (!peek) {
      setBite(previous => (previous ?? 0) + 1)
      clearTimeout(biteTimer.current)
      biteTimer.current = window.setTimeout(() => setBite(null), 1200)
    }
  }

  async function uneat(post: Post) {
    let saved = true
    if (me) {
      await api(`history/${post.id}`, 'DELETE')
      setEaten(previous => previous.filter(id => id !== post.id))
    } else {
      await api(`guest-bites/${post.id}`, 'DELETE', { guestId: getGuestId() })
      saved = updateGuest(guest.filter(id => id !== post.id))
    }
    setFeed(previous => [post, ...previous.filter(item => item.id !== post.id)])
    if (saved) setNotice('雑学が空に浮かびました。')
  }

  function closePeek() {
    setPeek(undefined)
    if (route.startsWith('post/')) location.hash = 'sky'
  }

  const articleId = route.startsWith('post/') ? route.slice(5) : undefined
  const adminSection = getAdminSection(route)
  const ownPosts = route === 'mine' || route === 'mine/moderation'
  const atSky = route === 'sky'
  const inBelly = route === 'history'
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
          {me && <a className={ownPosts ? 'nav-active' : ''} href="#mine" aria-current={ownPosts ? 'page' : undefined}>
            <NotebookPen size={18} />振る舞った雑学{Boolean(me.moderationUnread) && <span className="count-badge" aria-label={`投稿のお知らせ未読 ${me.moderationUnread}件`}>{me.moderationUnread}</span>}
          </a>}
          {me?.admin && <a className={adminSection ? 'nav-active' : ''} href="#admin" aria-current={adminSection ? 'page' : undefined}>
            <Settings size={18} />運用管理
          </a>}
        </nav>
        <div className="header-actions">
          <a className="account-link" href="#account">
            {me ? <BakuProfile size={20} aria-hidden /> : <Ghost size={20} aria-hidden />}
            <span>{me ? 'アカウント' : 'ログイン'}</span>
          </a>
        </div>
      </div>
    </header>

    <main id="main-content" tabIndex={-1}>
      {atSky ? <div className="home">
        <section className="intro">
          <h1>雑学を、<span>バクバク。</span></h1>
          <p>空に浮かぶ雑学をつかまえて、バクと一緒にひとくち。</p>
        </section>
        <section aria-label="雑学の雲" className="sky">
          <Landscape bite={bite} />
          <CloudStream key={viewer ?? 'guest'} cards={available}
            nextPage={cursor && !loading && !feedError ? loadNext : undefined}
            onPick={id => setPeek({ id, from: 'sky' })} />
          {!available.length && <div className="sky-status" role="status">
            <p>{loading || (cursor && !feedError) ? '雲を探しています…' : feedError || 'いま見つかる雲は、ぜんぶ食べました。'}</p>
            {!loading && feedError && <button className="sky-retry" onClick={() => void loadFeed(cursor ?? undefined)}>もう一度試す</button>}
          </div>}
        </section>
      </div> : <div className={inBelly ? 'inner-sky belly-sky' : 'inner-sky'} key={route}>
        <StarField />
        <div className={inBelly ? 'inner-page belly-chamber' : 'inner-page'}>
          {inBelly && <BellyContours />}
          {articleId !== undefined && <Detail key={articleId} id={articleId} fullPage
            history={hidden.has(articleId)} me={me ?? null} config={config} onClose={closePeek} onEat={eat} onUneat={uneat} />}
          {inBelly && <HistoryPanel me={me ?? null} guest={guest} revision={eaten.length} onPeek={id => setPeek({ id, from: 'history' })} />}
          {route === 'account' && <AccountPanel me={me ?? null} config={config} refreshMe={refreshMe} />}
          {route === 'register' && (me ? <AccountPanel me={me} config={config} refreshMe={refreshMe} />
            : <RegistrationPanel config={config} refreshMe={refreshMe} />)}
          {route === 'recover' && (me ? <AccountPanel me={me} config={config} refreshMe={refreshMe} />
            : <RegistrationPanel config={config} refreshMe={refreshMe} recovery />)}
          {route === 'mine' && (me ? <PostsPanel /> : <LoginLink />)}
          {route === 'mine/moderation' && (me ? <MyModeration onSeen={() => { void refreshMe().catch(() => {}) }} /> : <LoginLink />)}
          {adminSection && (me === undefined ? <p role="status">ログイン状態を確認しています…</p>
            : me?.admin ? <AdminPanel key={adminSection} section={adminSection} />
              : me ? <section><h1>管理者権限が必要です</h1><a className="button primary" href="#sky">雑学の空に戻る</a></section>
                : <LoginLink />)}
          {route === 'rights' && <RightsPanel config={config} />}
          {route === 'contact' && <ContactPanel config={config} />}
          {['terms', 'privacy', 'guidelines', 'ai'].includes(route) && <Policies page={route} />}
          {articleId === undefined && !adminSection && !ownPosts && !['history', 'account', 'register', 'recover', 'rights', 'contact', 'terms', 'privacy', 'guidelines', 'ai'].includes(route) &&
            <section><h1>ページが見つかりません</h1><a className="button primary" href="#sky">雑学の空に戻る</a></section>}
        </div>
        {inBelly && <a href="#sky" className="belly-exterior" aria-label="お腹の外に出て雑学の空へ">
          <span><Cloud size={18} aria-hidden />雑学の空へ</span>
        </a>}
      </div>}
    </main>

    <footer className="footer">
      <span>© Batako Studio</span>
      <nav aria-label="サービス情報">
        {me && <a href="#mine"><Plus size={14} />投稿する</a>}
        <a href="#terms">利用規約</a><a href="#privacy">プライバシー</a><a href="#guidelines">投稿ガイドライン</a>
        <a href="#contact">お問い合わせ</a><a href="#rights">権利侵害の申出</a><a href="#ai">AI生成について</a>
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
