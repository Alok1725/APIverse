import { auth } from './auth'
import { NextResponse } from 'next/server'

// Catalog, monitoring and change feeds are public. Features that spend
// resources (AI generation, the request proxy) or hold personal data need an account.
const PROTECTED_ROUTES = ['/dashboard', '/compose', '/playground', '/admin']
const AUTH_ROUTES = ['/signin', '/signup']

export default auth((req) => {
  const { nextUrl } = req
  const isLoggedIn = !!req.auth
  const path = nextUrl.pathname

  if (AUTH_ROUTES.some((r) => path.startsWith(r)) && isLoggedIn) {
    return NextResponse.redirect(new URL('/dashboard', nextUrl))
  }

  if (PROTECTED_ROUTES.some((r) => path.startsWith(r)) && !isLoggedIn) {
    return NextResponse.redirect(new URL(`/signin?callbackUrl=${encodeURIComponent(path)}`, nextUrl))
  }

  return NextResponse.next()
})

export const config = {
  matcher: ['/dashboard/:path*', '/compose/:path*', '/playground/:path*', '/admin/:path*', '/signin', '/signup'],
}
