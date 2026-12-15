import type { Metadata } from 'next';
import { Instrument_Sans, Instrument_Serif, Literata, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { Toaster } from '@/lib/toast';

// Titles: Instrument Serif · Interface: Instrument Sans · Reading: Literata · Code: JetBrains Mono
const ui = Instrument_Sans({ subsets: ['latin'], variable: '--font-ui', display: 'swap' });
const display = Instrument_Serif({ subsets: ['latin'], weight: '400', style: ['normal', 'italic'], variable: '--font-display', display: 'swap' });
const read = Literata({ subsets: ['latin'], style: ['normal', 'italic'], variable: '--font-read', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono', display: 'swap' });

export const metadata: Metadata = {
  title: 'Echo',
  description: 'Write once, publish everywhere developers read: your blog, Dev.to and Hashnode.',
};

// Applies the saved theme before the first paint so the page never flashes the wrong theme.
const themeScript = `try{var t=localStorage.getItem('echo_theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${ui.variable} ${display.variable} ${read.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}<Toaster /></body>
    </html>
  );
}
