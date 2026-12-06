export async function fingerprint(title: string) {
  const canonical = title.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '')
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('')
}
