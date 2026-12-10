import NextAuth from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import GitHub from 'next-auth/providers/github'
import Google from 'next-auth/providers/google'
import { db } from './lib/db'
import { verifyPassword } from './lib/password'

const providers = [
  Credentials({
    name: 'credentials',
    credentials: {
      email: { label: 'Email', type: 'email' },
      password: { label: 'Password', type: 'password' },
    },
    async authorize(credentials) {
      if (!credentials?.email || !credentials?.password) return null
      const email = String(credentials.email).toLowerCase().trim()
      try {
        const user = await db.user.findUnique({
          where: { email },
          select: { id: true, name: true, email: true, image: true, passwordHash: true },
        })
        // Accounts without a password (OAuth-only, or created before passwords
        // were stored) cannot sign in with a password.
        if (!user?.passwordHash) return null
        if (!(await verifyPassword(String(credentials.password), user.passwordHash))) return null
        return { id: user.id, name: user.name, email: user.email, image: user.image }
      } catch {
        return null
      }
    },
  }),
]

if (process.env.GITHUB_CLIENT_ID) {
  providers.push(GitHub({ clientId: process.env.GITHUB_CLIENT_ID, clientSecret: process.env.GITHUB_CLIENT_SECRET }))
}
if (process.env.GOOGLE_CLIENT_ID) {
  providers.push(Google({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }))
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
    async jwt({ token, user, account }) {
      if (user) {
        token.id = user.id
        // OAuth users: make sure a database user exists and use its id
        if (account && account.provider !== 'credentials' && user.email) {
          try {
            const dbUser = await db.user.upsert({
              where: { email: user.email.toLowerCase() },
              update: { image: user.image ?? undefined },
              create: {
                email: user.email.toLowerCase(),
                name: user.name || user.email.split('@')[0],
                image: user.image,
                emailVerified: new Date(),
              },
              select: { id: true },
            })
            token.id = dbUser.id
          } catch { /* keep provider id; ensureUser() repairs on first write */ }
        }
      }
      return token
    },
    async session({ session, token }) {
      if (session.user && token.id) session.user.id = token.id
      return session
    },
  },
})
