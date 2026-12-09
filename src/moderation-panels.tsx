import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from './client'
import { reportReasons } from './content'

type ModerationCase = {
  id: string; post_id: string; post_created_at: number; post_deleted: number
  state: 'pending' | 'confirmed' | 'cleared' | 'revoked'
  auto_hidden_at: number | null; rule: keyof typeof reportReasons | null; explanation: string | null
  confirmed_at: number | null; appealed_at: number | null; appeal_result: 'accepted' | 'rejected' | null
  appeal_explanation: string | null; appeal_resolved_at: number | null
  revoked_at: number | null; revocation_source: 'appeal' | 'admin' | null; revocation_reason: string | null
  notice_at: number; seen_at: number | null; restriction_until: number | null; restriction_explanation: string | null
}
type CasePage<T = ModerationCase> = { items: T[]; next: number | null }
const labels = {
  pending: '通報による一時非表示・確認待ち',
  confirmed: '違反確定（＋1アウト）',
  cleared: '一時措置の確認終了（0アウト）',
  revoked: '違反判定を取り消し（集計対象外）',
}
const date = (timestamp: number) => new Date(timestamp).toLocaleString('ja-JP')

function CaseFacts({ item }: { item: ModerationCase }) {
  return <>
    <p>投稿日時：{date(item.post_created_at)}{item.post_deleted ? '（削除済み）' : ''}</p>
    <p className="fine">投稿ID：<code>{item.post_id}</code></p>
    {item.auto_hidden_at !== null && <p>自動非表示：{date(item.auto_hidden_at)}</p>}
    {item.state === 'pending' && <p>確認中のため、違反は確定していません。アウトに数えません。</p>}
    {item.confirmed_at !== null && <p>違反確定：{date(item.confirmed_at)}</p>}
    {item.rule && <p>違反項目：{reportReasons[item.rule]}</p>}
    {item.explanation && <p className="admin-case-copy">判断理由：{item.explanation}</p>}
    {item.appealed_at !== null && <p>異議申立て：{item.appeal_result === 'accepted' ? '認容' : item.appeal_result === 'rejected' ? '棄却' : '確認待ち'}</p>}
    {item.restriction_until !== null && <p>
      {item.restriction_until > Date.now() ? '投稿制限の期限' : '投稿制限は期限切れ'}：{date(item.restriction_until)}
    </p>}
    {item.restriction_explanation && <p className="admin-case-copy">投稿制限の理由：{item.restriction_explanation}</p>}
    {item.appeal_explanation && item.appeal_explanation !== item.revocation_reason &&
      <p className="admin-case-copy">異議申立てへの回答：{item.appeal_explanation}</p>}
    {item.revoked_at !== null && item.revoked_at !== undefined && <p>
      取り消し：{date(item.revoked_at)}（{item.revocation_source === 'appeal' ? '異議申立てを認容' : '管理者の再確認'}）
    </p>}
    {item.revocation_reason && <p className="admin-case-copy">取り消し理由：{item.revocation_reason}</p>}
  </>
}

export function MyModeration({ onSeen }: { onSeen: () => void }) {
  const [data, setData] = useState<CasePage>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function load(offset = 0) {
    const page = await api<CasePage>(`mine/moderation?offset=${offset}`)
    setData(previous => ({ ...page, items: offset ? [...previous?.items ?? [], ...page.items] : page.items }))
  }
  useEffect(() => { void load().catch(error => setMessage(error.message)) }, [])
  async function run(operation: () => Promise<unknown>, success = '') {
    setBusy(true)
    try { await operation(); setMessage(success) }
    catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }
  return <section className="posts-page moderation-history">
    <a className="text-link" href="#mine">自分の投稿に戻る</a>
    <h1>投稿のお知らせ・違反履歴</h1>
    <p>通報による一時非表示は、違反確定やアカウント処分ではありません。</p>
    <p role="status">{message}</p>
    {data && !data.items.length && <p>投稿に関するお知らせはありません。</p>}
    <div className="admin-case-list">{data?.items.map(item => <details className="admin-case" key={item.id}>
      <summary><ChevronRight size={17} aria-hidden /><span>{item.seen_at === null && '未読 · '}{labels[item.state]} · {date(item.notice_at)}</span></summary>
      <div className="admin-case-content">
        <CaseFacts item={item} />
        {item.seen_at === null && <button className="button secondary" disabled={busy} onClick={() => void run(async () => {
          await api(`mine/moderation/${item.id}/seen`, 'POST', { noticeAt: item.notice_at })
          setData(previous => previous && ({ ...previous, items: previous.items.map(row => row.id === item.id ? { ...row, seen_at: item.notice_at } : row) }))
          onSeen()
        })}>既読にする</button>}
        {(item.state === 'pending' || item.state === 'confirmed') && item.appealed_at === null &&
          <form className="form" onSubmit={event => {
            event.preventDefault()
            const text = new FormData(event.currentTarget).get('text')
            void run(async () => { await api(`mine/moderation/${item.id}/appeal`, 'POST', { text }); await load() }, '申立てを受け付けました。')
          }}>
            <label>再確認を求める理由<textarea name="text" maxLength={1200} required /></label>
            <button className="button secondary" disabled={busy}>{item.state === 'confirmed' ? '異議を申し立てる' : '一時非表示の再確認を依頼する'}</button>
          </form>}
      </div>
    </details>)}</div>
    {data?.next != null && <button className="button secondary" disabled={busy}
      onClick={() => void run(() => load(data.next!))}>もっと見る</button>}
  </section>
}

type ReportDecisionEvent = {
  id: string; happened_at: number | null; report_count: number | null
  kind: 'accepted' | 'rejected' | 'unknown' | 'undone' | 'reopened'; reason: string | null
}

const decisionEventLabels = {
  accepted: '通報を受理',
  rejected: '違反なし・却下',
  unknown: '対応済み（結果未記録）',
  undone: '対応を取り消し',
  reopened: '管理者確認待ちに戻した',
}

export function ReportDecisionHistory({ reportId }: { reportId: string }) {
  const [data, setData] = useState<CasePage<ReportDecisionEvent>>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function load(offset = 0) {
    setBusy(true)
    setMessage('')
    try {
      const page = await api<CasePage<ReportDecisionEvent>>(`admin/moderation/reports/${reportId}/decisions?offset=${offset}`)
      setData(old => ({ ...page, items: offset ? [...old?.items ?? [], ...page.items] : page.items }))
    } catch (error) {
      setMessage((error as Error).message)
    } finally { setBusy(false) }
  }
  return <details className="admin-case report-decision-history" onToggle={event => {
    if (event.currentTarget.open && !data && !busy && !message) void load()
  }}>
    <summary><ChevronRight size={17} aria-hidden /><strong>対応履歴</strong></summary>
    <div className="admin-case-content">
      {busy && <p className="fine" role="status">対応履歴を読み込んでいます…</p>}
      {message && <>
        <p role="alert">{message}</p>
        <button className="button secondary" type="button" disabled={busy}
          onClick={() => void load(data?.next ?? 0)}>読み直す</button>
      </>}
      {data && !data.items.length && <p className="fine">この投稿の通報対応はまだありません。</p>}
      {data && data.items.length > 0 && <ol className="report-decision-events">
        {data.items.map(item => <li key={item.id}>
          <div className="admin-case-meta">
            <strong>{decisionEventLabels[item.kind]}</strong>
            {item.report_count !== null && <span>通報 {item.report_count}件</span>}
            {item.happened_at !== null ? <time dateTime={new Date(item.happened_at).toISOString()}>
              {date(item.happened_at)}
            </time> : <span>日時未記録</span>}
          </div>
          {item.reason && <p className="admin-case-copy"><strong>{item.kind === 'undone' ? '取り消し理由：' : '判断理由：'}</strong>{item.reason}</p>}
        </li>)}
      </ol>}
      {data?.next != null && !message && <button className="button secondary" type="button" disabled={busy}
        onClick={() => void load(data.next!)}>過去の対応をもっと見る</button>}
    </div>
  </details>
}

export type ReportUndoBatch = {
  id: string; count: number; outcome: 'accepted' | 'rejected' | 'unknown'; decidedAt: number | null
  willRepublish: number; willRevoke: number; willLiftRestriction: number
}

const reportOutcomeLabels = { accepted: '受理', rejected: '違反なし・却下', unknown: '結果未記録' }

function UndoReportDecision({ reportId, batches, onChanged }: {
  reportId: string; batches: ReportUndoBatch[]; onChanged: (message: string) => void
}) {
  const [selection, setSelection] = useState(batches[0].id)
  const [step, setStep] = useState<'closed' | 'reason' | 'review'>('closed')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const batch = batches.find(item => item.id === selection) ?? batches[0]
  useEffect(() => { if (step === 'review') heading.current?.focus() }, [step])

  async function undo() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api<{ reopened: number; republished: boolean; revoked: boolean }>(
        `admin/moderation/reports/${reportId}/undo`, 'POST', { batchId: batch.id, explanation: reason.trim() })
      onChanged(`対応を取り消し、通報${result.reopened}件を管理者確認待ちに戻しました。`
        + (result.republished ? '投稿も再公開しました。' : '')
        + (result.revoked ? '紐づく違反判定を取り消し、本人に通知しました。' : ''))
    } catch (error) {
      setError((error as Error).message)
    } finally { setBusy(false) }
  }

  return <section className="form moderation-decision" aria-label="通報対応を取り消す">
    {step === 'closed' && <button className="button secondary" type="button" onClick={() => setStep('reason')}>対応を取り消す</button>}
    {step === 'reason' && <form className="form" onSubmit={event => {
      event.preventDefault()
      if (!reason.trim()) { setError('取り消し理由を入力してください。'); return }
      setError('')
      setStep('review')
    }}>
      {batches.length > 1 && <label>取り消す対応<select value={selection} onChange={event => setSelection(event.currentTarget.value)}>
        {batches.map(item => <option key={item.id} value={item.id}>
          {item.decidedAt === null ? '日時不明' : date(item.decidedAt)} · {reportOutcomeLabels[item.outcome]} · {item.count}件
        </option>)}
      </select></label>}
      <label>{batch.willRevoke ? '取り消し理由（投稿者に通知）' : '取り消し理由（管理者の記録）'}
        <textarea aria-label="取り消し理由" required maxLength={1200} value={reason}
          onChange={event => setReason(event.currentTarget.value)} />
      </label>
      <div className="detail-actions">
        <button className="button secondary" type="button" onClick={() => { setError(''); setStep('closed') }}>キャンセル</button>
        <button className="button primary">取り消し内容を確認する</button>
      </div>
    </form>}
    {step === 'review' && <div className="admin-case-review form moderation-confirmation">
      <div className="moderation-confirmation-heading">
        <h3 ref={heading} tabIndex={-1}>対応取り消しの確認</h3>
        <button className="text-link moderation-confirmation-back" type="button" disabled={busy}
          onClick={() => { setError(''); setStep('reason') }}>理由の入力に戻る</button>
      </div>
      <p>「{reportOutcomeLabels[batch.outcome]}」で終了した通報{batch.count}件を管理者確認待ちに戻します。</p>
      <p>{batch.willRepublish ? 'この対応で非公開にした投稿を再公開します。' : '投稿の公開状態は変わりません。'}</p>
      {!!batch.willRevoke && <p>この対応で付いたアウトを取り消し、投稿者に通知します。</p>}
      {!!batch.willLiftRestriction && <p>この違反に紐づく投稿制限を解除します。</p>}
      <p className="admin-case-copy"><strong>取り消し理由：</strong>{reason.trim()}</p>
      <div className="moderation-confirmation-submit">
        <button className="button primary" type="button" disabled={busy}
          onClick={() => void undo()}>{busy ? '保存中…' : '対応の取り消しを確定'}</button>
      </div>
    </div>}
    {error && <p role="alert">{error}</p>}
  </section>
}

type ReportContext = CasePage & {
  target: { author_id: string | null; suspended: number; last_suspended_at: number | null;
    restriction_until: number | null; last_confirmed_at: number | null; can_restrict: boolean }
  counts: { recent: number; total: number }
  actions: { action: 'suspend' | 'restore'; created_at: number }[]
}

type ReportDecision = { kind: 'clear' } | {
  kind: 'confirm'; rule?: keyof typeof reportReasons; explanation?: string; restrictionDays?: number
}

export function ReportModeration({ reportId, active, hasAuthor, available, hasViolation, postStatus, clearWillRestore, undoBatches, onChanged }: {
  reportId: string; active: number
  hasAuthor: boolean; available: boolean; hasViolation: boolean; postStatus: string | null
  clearWillRestore: boolean; undoBatches: ReportUndoBatch[]; onChanged: (message: string) => void
}) {
  const [data, setData] = useState<ReportContext>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [addRestriction, setAddRestriction] = useState(false)
  const [decision, setDecision] = useState<ReportDecision | null>(null)
  const reviewTitle = useRef<HTMLHeadingElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const clearButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<ReportDecision['kind']>(null)
  const url = `admin/moderation/reports/${reportId}`
  async function load(offset = 0) {
    const page = await api<ReportContext>(`${url}?offset=${offset}`)
    setData(previous => ({ ...page, items: offset ? [...previous?.items ?? [], ...page.items] : page.items }))
  }
  async function run(operation: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try { await operation() }
    catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }
  useEffect(() => { if (hasAuthor) void run(() => load()) }, [reportId, hasAuthor])

  useEffect(() => {
    if (decision) reviewTitle.current?.focus()
    else if (returnFocus.current) {
      (returnFocus.current === 'confirm' ? confirmButton.current : clearButton.current)?.focus()
      returnFocus.current = null
    }
  }, [decision])

  function previewViolation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const rule = form.get('rule') as keyof typeof reportReasons | null
    const explanation = String(form.get('explanation') ?? '').trim()
    if (hasAuthor && !explanation) {
      setMessage('本人に伝える理由を入力してください。')
      return
    }
    setMessage('')
    setDecision({ kind: 'confirm', rule: rule ?? undefined, explanation: explanation || undefined,
      restrictionDays: addRestriction ? Number(form.get('days')) : undefined })
  }

  function saveDecision() {
    if (!decision || busy) return
    void run(async () => {
      if (decision.kind === 'confirm') {
        const { rule, explanation, restrictionDays } = decision
        await api(`${url}/confirm`, 'POST', { rule, explanation, restrictionDays })
        onChanged(hasAuthor ? '違反を確定し、通報をまとめて処理して本人に通知しました。' : '対象投稿を非公開にし、通報をまとめて処理しました。')
      } else {
        await api(`${url}/clear`, 'POST')
        onChanged('通報をまとめて確認済みにしました。')
      }
    })
  }

  const clearVisibility = clearWillRestore ? '投稿を公開に戻します。'
    : postStatus === 'hidden' || postStatus === 'report_hidden' ? '投稿は非公開のままです。'
    : available ? '投稿の公開状態は変わりません。' : '投稿は復元されません。'
  const clearLabel = !available ? '確認を終了する' : hasViolation ? '追加の違反なしで終了' : '違反なしで終了'
  return <section className="admin-case-content moderation-review" aria-label="投稿者の履歴と通報の判断">
    <h3>投稿者の違反・処分履歴</h3>
    {!hasAuthor && <p className="fine">投稿者アカウントがないため、違反・処分履歴はありません。</p>}
    {hasAuthor && !data && (busy ? <p className="fine" role="status">履歴を読み込んでいます…</p>
      : message && <button className="button secondary" type="button" onClick={() => void run(() => load())}>履歴を読み直す</button>)}
    {data && <>
      <p>確定違反：直近90日 {data.counts.recent}件 ／ 全期間 {data.counts.total}件</p>
      <p>投稿制限：{data.target.restriction_until === null ? 'なし' : `${date(data.target.restriction_until)}まで`}
        {data.target.suspended === 1 && ' ／ アカウント停止中'}</p>
      {data.target.last_confirmed_at !== null && <p className="fine">最後の違反確定：{date(data.target.last_confirmed_at)}</p>}
      {data.target.last_suspended_at !== null && <p className="fine">最後のアカウント停止：{date(data.target.last_suspended_at)}</p>}
      {!data.items.length && !data.actions.length && <p className="fine">違反・処分履歴はありません。</p>}
      {(data.items.length > 0 || data.actions.length > 0) && <details>
        <summary>過去の違反・処分の詳細</summary>
        {data.items.map(item => <details key={item.id}>
          <summary>{labels[item.state]} · {date(item.confirmed_at ?? item.notice_at)}</summary>
          <CaseFacts item={item} />
        </details>)}
        {data.actions.length > 0 && <ul>{data.actions.map((item, index) => <li key={index}>
          {date(item.created_at)} {item.action === 'suspend' ? 'アカウント停止' : 'アカウント停止を解除'}
        </li>)}</ul>}
        {data.next !== null && <button className="button secondary" disabled={busy}
          onClick={() => void run(() => load(data.next!))}>履歴をもっと見る</button>}
      </details>}
    </>}
    {undoBatches.length > 0 && <UndoReportDecision key={undoBatches.map(batch => batch.id).join(',')}
      reportId={reportId} batches={undoBatches} onChanged={onChanged} />}
    {active > 0 && <section className="form moderation-decision" aria-label="今回の判断">
      <h3>今回の判断</h3>
      <div hidden={decision !== null}>
        <div className="form">
          {available && !hasViolation && <form className="form" onSubmit={previewViolation}>
            {hasAuthor ? <>
              <label>違反項目<select name="rule" aria-label="違反項目" defaultValue="" required>
                <option value="">違反項目を選んでください</option>
                {Object.entries(reportReasons).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select></label>
              <label>本人に伝える理由<textarea name="explanation" required maxLength={1200} /></label>
              <p className="fine">投稿を非公開にして、違反1件を記録し、本人に通知します。通報者の情報は理由に書かないでください。</p>
              {data?.target.can_restrict && <>
                <label>投稿制限<select aria-label="投稿制限" value={addRestriction ? 'limited' : 'none'}
                  onChange={event => setAddRestriction(event.currentTarget.value === 'limited')}>
                  <option value="none">なし</option><option value="limited">期限付きで適用</option>
                </select></label>
                {addRestriction && <label>制限期間（日）<input type="number" name="days" min={1} max={365} required /></label>}
              </>}
            </> : <p className="fine">違反を確定すると投稿のみ非公開にします。アカウントへの処分はありません。</p>}
            <button ref={confirmButton} className="button danger" disabled={busy || (hasAuthor && !data)}>違反を確定する</button>
          </form>}
          {!available && <p className="fine">投稿内容を確認できないため、新たな違反は確定できません。</p>}
          {hasViolation && <p className="fine">確定済みの違反は変更しません。取り消しは異議申立てへの対応で行います。</p>}
          {available && !hasViolation && <p className="fine">違反なしの場合、通報による一時非表示だけを解除します。</p>}
          <button ref={clearButton} className="button secondary" type="button" disabled={busy || (hasAuthor && !data && available)}
            onClick={() => { setMessage(''); setDecision({ kind: 'clear' }) }}>{clearLabel}</button>
        </div>
      </div>
      {decision && <div className="admin-case-review form moderation-confirmation">
        <div className="moderation-confirmation-heading">
          <h3 ref={reviewTitle} tabIndex={-1}>{decision.kind === 'confirm' ? '違反確定の確認' : `${clearLabel}：確認`}</h3>
          <button className="text-link moderation-confirmation-back" type="button" disabled={busy} onClick={() => {
            returnFocus.current = decision.kind
            setMessage('')
            setDecision(null)
          }}>判断に戻る</button>
        </div>
        {decision.kind === 'confirm' ? <>
          <p>{hasAuthor ? '投稿を非公開にし、違反1件を記録して本人に通知します。' : '投稿を非公開にします。アカウントへの処分はありません。'}</p>
          {decision.rule && <p><strong>違反項目：</strong>{reportReasons[decision.rule]}</p>}
          {decision.explanation && <div><p><strong>本人に伝える理由</strong></p>
            <p className="admin-case-copy">{decision.explanation}</p></div>}
          {hasAuthor && <p><strong>投稿制限：</strong>{decision.restrictionDays ? `${decision.restrictionDays}日` : '追加なし'}</p>}
        </> : <p>新たな違反は記録しません。{clearVisibility}</p>}
        <p className="fine">この投稿の未対応の通報{active}件を確認済みにします。</p>
        <div className="moderation-confirmation-submit">
          <button className={`button ${decision.kind === 'confirm' ? 'danger' : 'primary'}`} type="button"
            disabled={busy} onClick={saveDecision}>{busy ? '保存中…' : 'この内容で確定'}</button>
        </div>
      </div>}
    </section>}
    {message && <p role="alert">{message}</p>}
  </section>
}

type AdminAppeal = ModerationCase & {
  appeal_text: string; post_title: string | null; post_body: string | null; can_republish: number
}
type AppealHandling = 'open' | 'completed' | 'all'
type AppealDecision = { result: 'accepted' | 'rejected'; explanation: string }
type AdminAppealPage = CasePage<AdminAppeal> & { pendingCount: number }

const appealOutcome = { accepted: '申立てを認めた', rejected: '申立てを退けた' }
const appealKind = (item: AdminAppeal) => item.confirmed_at === null ? '一時非表示の再確認依頼' : '違反判定への異議申立て'
const appealsPageSize = 30

function AppealDecisionForm({ item, busy, onSave }: {
  item: AdminAppeal; busy: boolean; onSave: (decision: AppealDecision) => void
}) {
  const [decision, setDecision] = useState<AppealDecision | null>(null)
  const [formError, setFormError] = useState('')
  const reviewTitle = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (decision) reviewTitle.current?.focus() }, [decision])
  const confirmed = item.state === 'confirmed'
  const activeRestriction = (item.restriction_until ?? 0) > Date.now()

  return <section className="form appeal-decision" aria-label="今回の判断">
    <div hidden={decision !== null}>
      <form className="form" onSubmit={event => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        const result = values.get('result')
        const explanation = String(values.get('explanation') ?? '').trim()
        if (!explanation) { setFormError('本人に伝える理由を入力してください。'); return }
        if (result !== 'accepted' && result !== 'rejected') return
        setFormError('')
        setDecision({ result, explanation })
      }}>
        <h4>今回の判断</h4>
        <label>再確認の結果<select name="result" aria-label="再確認の結果" defaultValue="" required disabled={busy}>
          <option value="">選択してください</option>
          <option value="accepted">{confirmed ? '申立てを認め、違反を取り消す' : '再確認依頼を認める'}</option>
          <option value="rejected">申立てを退ける</option>
        </select></label>
        <label>本人に伝える理由<textarea name="explanation" required maxLength={1200} disabled={busy} /></label>
        {formError && <p role="alert">{formError}</p>}
        <button className="button secondary" disabled={busy}>判断内容を確認する</button>
      </form>
    </div>
    {decision && <div className="admin-case-review form moderation-confirmation">
      <div className="moderation-confirmation-heading">
        <h3 ref={reviewTitle} tabIndex={-1}>再確認結果の確認</h3>
        <button className="text-link moderation-confirmation-back" type="button" disabled={busy}
          onClick={() => setDecision(null)}>判断に戻る</button>
      </div>
      <p>{decision.result === 'accepted' ? '申立てを認めて、本人に通知します。' : '申立てを退けて、本人に理由を通知します。'}</p>
      {decision.result === 'accepted' && confirmed && <>
        <p>違反1件を取り消します。{activeRestriction ? 'この違反に紐づく投稿制限も解除します。' : ''}</p>
        <p>{item.can_republish ? '投稿を再公開します。' : '投稿の公開状態は変わりません。'}</p>
      </>}
      {decision.result === 'accepted' && !confirmed && <p className="fine">この操作では、通報の対応状態や投稿の公開状態は変わりません。</p>}
      <p className="admin-case-copy"><strong>本人に伝える理由：</strong>{decision.explanation}</p>
      <div className="moderation-confirmation-submit">
        <button className="button primary" type="button" disabled={busy} onClick={() => onSave(decision)}>
          {busy ? '保存中…' : 'この内容で確定'}
        </button>
      </div>
    </div>}
  </section>
}

export function AdminAppeals({ onPendingCount }: { onPendingCount: (count: number) => void }) {
  const [data, setData] = useState<AdminAppealPage>()
  const [offset, setOffset] = useState(0)
  const [handling, setHandling] = useState<AppealHandling>('open')
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)

  async function load(page: number, filter: AppealHandling, retreatIfEmpty = false): Promise<void> {
    const result = await api<AdminAppealPage>(`admin/moderation/appeals?handling=${filter}&offset=${page}`)
    if (retreatIfEmpty && page > 0 && !result.items.length) return load(Math.max(0, page - appealsPageSize), filter, true)
    setData(result)
    setOffset(page)
    onPendingCount(result.pendingCount)
  }
  async function run(operation: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try { await operation() }
    catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }
  useEffect(() => { void run(() => load(0, 'open')) }, [])
  function save(id: string, decision: AppealDecision) {
    setMessage('')
    void run(async () => {
      await api(`admin/moderation/appeals/${id}`, 'POST', decision)
      setOpenId(null)
      setMessage('再確認結果を保存し、本人に通知しました。')
      await load(offset, handling, true)
      heading.current?.focus()
    })
  }
  function go(page: number) {
    setOpenId(null)
    void run(async () => { await load(page, handling); heading.current?.focus() })
  }

  return <section className="panel form admin-panel moderation-appeals" aria-label="異議申立て・再確認依頼の一覧">
    <h2 ref={heading} tabIndex={-1}>異議申立て・再確認依頼</h2>
    <div className="article-filters">
      <label>対応状態<select aria-label="異議申立ての対応状態" value={handling} disabled={busy} onChange={event => {
        const filter = event.currentTarget.value as AppealHandling
        setHandling(filter)
        setOpenId(null)
        setOffset(0)
        setData(undefined)
        setMessage('')
        void run(() => load(0, filter))
      }}>
        <option value="open">確認待ち</option>
        <option value="completed">対応済み</option>
        <option value="all">すべて</option>
      </select></label>
    </div>
    {message && <p className="fine" role="status">{message}</p>}
    {error && <div className="form"><p role="alert">{error}</p>
      <button className="button secondary" type="button" disabled={busy} onClick={() => go(offset)}>一覧を読み直す</button>
    </div>}
    {!data && busy && <p className="fine" role="status">申立てを読み込んでいます…</p>}
    {data && !data.items.length && <p className="admin-empty">{handling === 'open'
      ? '確認待ちの申立てはありません。' : handling === 'completed' ? '対応済みの申立てはありません。' : '申立てはありません。'}</p>}
    {data && data.items.length > 0 && <div className="admin-case-list">
      {data.items.map(item => {
        const open = openId === item.id
        const completed = item.appeal_resolved_at !== null
        const timestamp = item.appeal_resolved_at ?? item.appealed_at!
        return <details className="admin-case" key={item.id} open={open}>
          <summary onClick={event => { event.preventDefault(); if (!busy) { setOpenId(open ? null : item.id); setMessage(''); setError('') } }}>
            <ChevronRight size={17} aria-hidden />
            <span className="admin-case-heading">
              <strong>{item.post_title || (item.post_deleted ? '削除済みの投稿' : 'タイトルのない投稿')}</strong>
              <span className="admin-case-badges">
                <span className="admin-badge" data-status={completed ? 'held' : 'queued'}>
                  {completed ? (item.appeal_result ? appealOutcome[item.appeal_result] : '対応済み') : '確認待ち'}
                </span>
                <span className="admin-case-subtitle">{appealKind(item)}</span>
              </span>
            </span>
            <time dateTime={new Date(timestamp).toISOString()}>{completed ? '対応' : '受付'} · {date(timestamp)}</time>
          </summary>
          {open && <div className="admin-case-content">
            <div className="admin-field"><span className="admin-case-label">本人の申立て</span>
              <p className="admin-case-copy">{item.appeal_text}</p>
            </div>
            <details className="appeal-original">
              <summary>対象の投稿と元の判断</summary>
              <div className="form">
                <CaseFacts item={{ ...item, appeal_explanation: null, revocation_reason: null }} />
                {item.post_body && <p className="admin-case-copy">{item.post_body}</p>}
              </div>
            </details>
            {completed ? <div className="admin-field"><span className="admin-case-label">本人に伝えた回答</span>
              <p className="admin-case-copy">{item.appeal_explanation || '理由の記録はありません。'}</p>
            </div> : <AppealDecisionForm item={item} busy={busy} onSave={decision => save(item.id, decision)} />}
          </div>}
        </details>
      })}
    </div>}
    {data && (offset > 0 || data.next !== null) && <nav className="admin-pagination" aria-label="異議申立てのページ送り">
      <button type="button" className="button secondary" aria-label="前へ" disabled={busy || offset === 0}
        onClick={() => go(Math.max(0, offset - appealsPageSize))}><ChevronLeft size={22} aria-hidden /></button>
      <span className="admin-pagination-page" role="status">{Math.floor(offset / appealsPageSize) + 1}ページ目</span>
      <button type="button" className="button secondary" aria-label="次へ" disabled={busy || data.next === null}
        onClick={() => { if (data.next !== null) go(data.next) }}><ChevronRight size={22} aria-hidden /></button>
    </nav>}
  </section>
}
