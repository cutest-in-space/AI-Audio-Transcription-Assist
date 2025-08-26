import type { Metadata } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import './globals.css'
import React from 'react'
import { I18nProvider } from '@/hooks/use-i18n'
import { LanguageToggle } from '@/components/language-toggle'

export const metadata: Metadata = {
  title: 'Audio Processing Tool | 音频处理工具',
  description: 'Advanced audio processing tool with VAD technology for splitting audio files and merging SRT subtitles | 使用先进的VAD检测技术分割音频文件并合并SRT字幕的音频处理工具',
  generator: 'Audio Processing Tool',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <style>{`
html {
  font-family: ${GeistSans.style.fontFamily};
  --font-sans: ${GeistSans.variable};
  --font-mono: ${GeistMono.variable};
}
        `}</style>
      </head>
      <body>
        <I18nProvider>
          <LanguageToggle />
          {children}
        </I18nProvider>
      </body>
    </html>
  )
}
