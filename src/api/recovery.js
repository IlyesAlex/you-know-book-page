// Supabase can return to the configured site URL instead of the requested route.
// Preserve the callback parameters until the auth client has consumed them.
export function recoveryLocation(href, base) {
  const url = new URL(href)
  const hash = new URLSearchParams(url.hash.slice(1))
  if (hash.get('type') !== 'recovery' && url.searchParams.get('type') !== 'recovery') return null
  const path = new URL(base.replace(/\/?$/, '/') + 'reset-password', url.origin).pathname
  if (url.pathname === path) return null
  return path + url.search + url.hash
}
