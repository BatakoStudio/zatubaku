export const adminSections = ['content', 'reports', 'claims', 'inquiries', 'accounts', 'settings'] as const
export type AdminSection = typeof adminSections[number]

export const adminSectionLabels: Record<AdminSection, string> = {
  content: 'コンテンツ',
  reports: '通報',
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
