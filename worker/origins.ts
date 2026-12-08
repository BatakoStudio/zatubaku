type OriginConfig = { APP_ORIGINS?: string; APP_ORIGIN?: string }

export function configuredOrigins(config: OriginConfig, allowMultiple = false): [URL, ...URL[]] {
  const configured = config.APP_ORIGINS?.trim()
  if (!configured) return [new URL(config.APP_ORIGIN || 'http://localhost:5173')]
  const entries = configured.split(',')
  const parse = (entry: string) => {
    const text = entry.trim()
    const url = URL.parse(text)
    const loopback = url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (!url || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
      || url.hostname.includes('*') || (text !== url.origin && text !== url.origin + '/')) {
      throw new Error('APP_ORIGINS must contain explicit HTTPS or loopback HTTP origins.')
    }
    return url
  }
  return [parse(entries[0]), ...allowMultiple ? entries.slice(1).map(parse) : []]
}

export function requestOrigin(origins: [URL, ...URL[]], requestedUrl: string): URL | undefined {
  if (origins.length === 1) return origins[0]
  const { origin } = new URL(requestedUrl)
  return origins.find(allowed => allowed.origin === origin)
}
