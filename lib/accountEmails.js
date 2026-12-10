/**
 * Account emails: verify the address, reset the password, and "you already
 * have an account" (sign-up never reveals whether an address is registered).
 * Each address gets at most 3 of these an hour, so the forms can't be used to
 * flood someone's inbox.
 */
import { sendEmail, emailHtml, emailEnabled, appUrl } from '@/monitor/lib/notify.js'
import { rateLimit } from './rateLimit'

const FOOTER = 'You get this because someone used this address on APIverse. If it wasn’t you, ignore this email: nothing changes.'

async function send(to, subject, heading, lines, link, linkLabel) {
  if (!emailEnabled()) {
    console.warn('[account email] email delivery is not configured; not sent:', subject)
    return false
  }
  const allowed = await rateLimit(`account-email:${to}`, 3, 3600)
  if (!allowed.ok) return false
  await sendEmail({
    to,
    subject,
    text: `${lines.join('\n\n')}${link ? `\n\n${linkLabel}: ${link}` : ''}\n\n${FOOTER}`,
    html: emailHtml({ heading, lines, link, linkLabel, footer: FOOTER }),
  })
  return true
}

export const sendVerifyEmail = (to, token) =>
  send(to, 'Confirm your email for APIverse', 'Confirm your email',
    ['Click the button to confirm this address and finish creating your APIverse account.', 'The link works for 24 hours.'],
    appUrl(`/verify-email?t=${token}`), 'Confirm email')

export const sendResetEmail = (to, token) =>
  send(to, 'Reset your APIverse password', 'Reset your password',
    ['Someone asked to reset the password for this APIverse account. Click the button to choose a new one.', 'The link works for 1 hour and only once. Resetting signs you out everywhere.'],
    appUrl(`/reset-password?t=${token}`), 'Choose a new password')

export const sendAlreadyRegisteredEmail = (to, hasPassword) =>
  send(to, 'You already have an APIverse account', 'You already have an account',
    [
      'Someone tried to create an APIverse account with this address, but it already has one.',
      hasPassword
        ? 'Sign in with your password. If you forgot it, use “Forgot password?” on the sign-in page.'
        : 'This account signs in with GitHub or Google. You can also set a password with “Forgot password?” on the sign-in page.',
    ],
    appUrl('/signin'), 'Sign in')
