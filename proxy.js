import { auth } from './auth'
import { NextResponse } from 'next/server'

// Catalog, monitoring and change feeds are public. Features that spend
// resources (AI generation, the request proxy) or hold personal data need an account.
const PROTECTED_ROUTES = ['/dashboard', '/compose', '/playground', '/admin']
const AUTH_ROUTES = ['/signin', '/signup']
const MFA_ROUTE = '/signin/verify'
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Origins this site is served from: configured URLs plus the host the request came in on. */
function ownOrigins(req) {
  const origins = new Set()
  for (const u of [process.env.APP_URL, process.env.NEXT_PUBLIC_APP_URL, process.env.NEXTAUTH_URL]) {
    try { if (u) origins.add(new URL(u).origin) } catch { /* ignore malformed */ }
  }
  for (const host of [req.headers.get('x-forwarded-host'), req.headers.get('host')]) {
    if (host) { origins.add(`https://${host}`); origins.add(`http://${host}`) }
  }
  return origins
}

export default auth((req) => {
  const { nextUrl } = req
  const isLoggedIn = !!req.auth?.user
  const mfaPending = !!req.auth?.mfaPending // signed in, 2FA code not entered yet
  const path = nextUrl.pathname

  // Cross-site request forgery, second layer (the session cookie is already
  // SameSite=Lax): a browser always sends Origin on cross-site POST/PATCH/DELETE,
  // so a state-changing API call from another website is refused. Requests
  // without Origin (curl, mail apps' one-click unsubscribe) are unaffected.
  if (path.startsWith('/api/') && !SAFE_METHODS.has(req.method)) {
    const origin = req.headers.get('origin')
    if (origin && !ownOrigins(req).has(origin)) {
      return NextResponse.json({ error: 'Cross-site request refused' }, { status: 403 })
    }
    return NextResponse.next()
  }

  // Two-factor step: until the code is entered, account pages lead to the code form
  if (path === MFA_ROUTE) {
    if (!mfaPending) return NextResponse.redirect(new URL(isLoggedIn ? '/dashboard' : '/signin', nextUrl))
    return NextResponse.next()
  }
  if (mfaPending && (PROTECTED_ROUTES.some((r) => path.startsWith(r)) || AUTH_ROUTES.includes(path))) {
    return NextResponse.redirect(new URL(`${MFA_ROUTE}?callbackUrl=${encodeURIComponent(AUTH_ROUTES.includes(path) ? '/dashboard' : path)}`, nextUrl))
  }

  if (AUTH_ROUTES.includes(path) && isLoggedIn) {
    return NextResponse.redirect(new URL('/dashboard', nextUrl))
  }

  if (PROTECTED_ROUTES.some((r) => path.startsWith(r)) && !isLoggedIn) {
    return NextResponse.redirect(new URL(`/signin?callbackUrl=${encodeURIComponent(path)}`, nextUrl))
  }

  return NextResponse.next()
})

export const config = {
  // API routes except NextAuth's own (it has its own CSRF token)
  matcher: ['/dashboard/:path*', '/compose/:path*', '/playground/:path*', '/admin/:path*', '/signin', '/signin/verify', '/signup', '/api/((?!auth/).*)'],
}
