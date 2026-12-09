export const adminSections = ['content', 'reports', 'appeals', 'claims', 'inquiries', 'accounts', 'settings'] as const
export type AdminSection = typeof adminSections[number]

export const adminSectionLabels: Record<AdminSection, string> = {
  content: 'コンテンツ',
  reports: '通報',
  appeals: '異議申立て',
  claims: '権利侵害の申出',
  inquiries: 'お問い合わせ',
  accounts: 'アカウント',
  settings: '運用設定',
}

export function getAdminSection(route: string): AdminSection | undefined {
  if (route === 'admin') return 'reports'
  return adminSections.find(section => route === `admin/${section}`)
}

export const submissionNotificationWindowMs = 23 * 3_600_000
export const submissionNotificationMaxAttempts = 5

export const reportSorts = ['oldest', 'newest', 'resolved'] as const
export type ReportSort = typeof reportSorts[number]

export function defaultReportSort(handling: string): ReportSort {
  return handling === 'needs_review' ? 'oldest' : handling === 'all' ? 'newest' : 'resolved'
}

export const reportQueues = ['member', 'editorial'] as const
export type ReportQueue = typeof reportQueues[number]
export const reportQueueLabels: Record<ReportQueue, string> = {
  member: 'ユーザー投稿',
  editorial: '公式・AI投稿',
}
