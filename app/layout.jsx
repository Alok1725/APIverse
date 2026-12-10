import './globals.css'
import { Geist, Geist_Mono } from 'next/font/google'
import Providers from '@/components/Providers'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' })

export const metadata = {
  title: {
    default: 'APIverse: find, monitor and track the APIs you depend on',
    template: '%s · APIverse',
  },
  description: 'A catalog of popular developer APIs with live health monitoring, SDK release tracking, breaking-change alerts, and tools to try and combine them.',
  keywords: ['API', 'API monitoring', 'API status', 'breaking changes', 'API catalog', 'developer tools'],
  openGraph: {
    title: 'APIverse',
    description: 'Live health and release tracking for the APIs you depend on.',
    type: 'website',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0b0b0c' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  ],
}

// Applies the saved theme before paint, so there is no flash
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geist.variable} ${geistMono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
