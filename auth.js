import NextAuth, { CredentialsSignin } from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import GitHub from 'next-auth/providers/github'
import Google from 'next-auth/providers/google'
import { db } from './lib/db'
import { verifyPassword } from './lib/password'
import { rateLimit, clientKey } from './lib/rateLimit'
import { acceptSecondFactor } from './lib/mfa'
import { pendingSignups } from './lib/authTokens'

// Reasons shown on the sign-in page (they reveal nothing an attacker could use:
// "unverified" is only reported after the correct password)
class TooManyAttempts extends CredentialsSignin { code = 'rate_limited' }
class EmailNotVerified extends CredentialsSignin { code = 'unverified' }

// How often a session re-reads the account (sign-out after a password reset); default 5 minutes
const RECHECK_MS = Number(process.env.AUTH_RECHECK_SECONDS || 300) * 1000

const providers = [
  Credentials({
    name: 'credentials',
    credentials: {
      email: { label: 'Email', type: 'email' },
      password: { label: 'Password', type: 'password' },
    },
    async authorize(credentials, request) {
      if (!credentials?.email || !credentials?.password) return null
      const email = String(credentials.email).toLowerCase().trim()
      // Password guessing: 10 tries per account and 30 per IP every 15 minutes
      const [perAccount, perIp] = await Promise.all([
        rateLimit(`signin:${email}`, 10, 900),
        rateLimit(`signin-ip:${request ? clientKey(request) : 'unknown'}`, 30, 900),
      ])
      if (!perAccount.ok || !perIp.ok) throw new TooManyAttempts()
      const user = await db.user.findUnique({
        where: { email },
        select: { id: true, name: true, email: true, image: true, passwordHash: true, emailVerified: true },
      }).catch(() => null)
      if (!user) return null
      if (!user.emailVerified) {
        // Not confirmed yet: the password lives in the pending sign-up link(s).
        // Say "confirm your email" only to someone who knows one of them.
        for (const p of await pendingSignups(user.id)) {
          if (p.data?.passwordHash && (await verifyPassword(String(credentials.password), p.data.passwordHash))) throw new EmailNotVerified()
        }
        return null
      }
      // Accounts without a password (GitHub/Google only) cannot sign in with one
      if (!user.passwordHash) return null
      if (!(await verifyPassword(String(credentials.password), user.passwordHash))) return null
      return { id: user.id, name: user.name, email: user.email, image: user.image }
    },
  }),
]

if (process.env.GITHUB_CLIENT_ID) {
  providers.push(GitHub({ clientId: process.env.GITHUB_CLIENT_ID, clientSecret: process.env.GITHUB_CLIENT_SECRET }))
}
if (process.env.GOOGLE_CLIENT_ID) {
  providers.push(Google({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }))
}

/**
 * Accounts are matched by email, so a provider must vouch for the address:
 * otherwise someone could add your address, unverified, to a GitHub account
 * and sign in as you. Google says so in the profile; GitHub lists verified
 * addresses at /user/emails.
 */
async function providerVerifiedEmail(account, profile, email) {
  if (!email) return false
  if (account.provider === 'google') return profile?.email_verified === true
  if (account.provider === 'github') {
    try {
      const res = await fetch('https://api.github.com/user/emails', {
        headers: { authorization: `Bearer ${account.access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'APIverse' },
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) return false
      const emails = await res.json()
      return emails.some((e) => e.verified && e.email?.toLowerCase() === email.toLowerCase())
    } catch {
      return false
    }
  }
  return false
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers,
  trustHost: true,
  pages: {
    signIn: '/signin',
    error: '/signin',
  },
  session: { strategy: 'jwt', maxAge: 7 * 24 * 60 * 60 },
  callbacks: {
    async signIn({ account, profile, user }) {
      if (!account || account.provider === 'credentials') return true
      if (await providerVerifiedEmail(account, profile, user?.email)) return true
      return '/signin?error=OAuthEmailUnverified'
    },

    async jwt({ token, user, account, trigger, session }) {
      if (user) {
        token.id = user.id
        // GitHub/Google: find or create the database user (email already verified by the provider)
        if (account && account.provider !== 'credentials' && user.email) {
          const email = user.email.toLowerCase()
          const existing = await db.user.findUnique({ where: { email }, select: { id: true, emailVerified: true, passwordHash: true } })
          if (existing) {
            // An unverified account with this address was not created by its owner
            // (they could never confirm it): drop its password and sessions
            const takeover = !existing.emailVerified
            await db.user.update({
              where: { id: existing.id },
              data: {
                image: user.image ?? undefined,
                ...(takeover ? { emailVerified: new Date(), passwordHash: null, sessionsValidAfter: new Date() } : {}),
              },
            })
            token.id = existing.id
          } else {
            const created = await db.user.create({
              data: { email, name: user.name || email.split('@')[0], image: user.image, emailVerified: new Date() },
              select: { id: true },
            })
            token.id = created.id
          }
        }
        token.signedInAt = Date.now()
        token.checkedAt = Date.now()
        const dbUser = await db.user.findUnique({ where: { id: token.id }, select: { totpEnabledAt: true } }).catch(() => null)
        // Two-factor: the session counts as signed out until the code is entered
        token.mfaPending = !!dbUser?.totpEnabledAt
        return token
      }

      // Second step of sign-in: the client sends the code with update({ mfaCode })
      if (trigger === 'update' && token.mfaPending && session?.mfaCode && token.id) {
        const limit = await rateLimit(`mfa:${token.id}`, 10, 900)
        if (limit.ok && (await acceptSecondFactor(token.id, session.mfaCode))) token.mfaPending = false
        return token
      }

      // Re-read the account now and then: a password reset signs out older sessions
      if (token.id && Date.now() - (token.checkedAt || 0) > RECHECK_MS) {
        const dbUser = await db.user.findUnique({ where: { id: token.id }, select: { sessionsValidAfter: true } }).catch(() => undefined)
        if (dbUser === null) return null // account deleted
        if (dbUser?.sessionsValidAfter && (token.signedInAt || 0) < dbUser.sessionsValidAfter.getTime()) return null
        if (dbUser) token.checkedAt = Date.now()
      }
      return token
    },

    async session({ session, token }) {
      // Waiting for the 2FA code: no user in the session, so every page and API treats it as signed out.
      // user must be set to null: server-side auth() fills a missing user with the raw token.
      if (token.mfaPending) return { expires: session.expires, mfaPending: true, user: null }
      if (session.user && token.id) session.user.id = token.id
      return session
    },
  },
})
