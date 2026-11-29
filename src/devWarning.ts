function isDevEnvironment(): boolean {
  try {
    return process.env.NODE_ENV !== 'production'
  } catch {
    return false
  }
}

const shownWarnings = new Set<string>()

export function warnOnceInDev(message: string): void {
  if (shownWarnings.has(message) || !isDevEnvironment()) return
  shownWarnings.add(message)
  console.warn(`[grid] ${message}`)
}
