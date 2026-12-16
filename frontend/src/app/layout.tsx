import type { Metadata } from "next";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Script from "next/script";
import { ServiceWorkerManager } from "@/components/ServiceWorkerManager";
import "./globals.css";
import "./studio.css";

export const metadata: Metadata = {
  title: "遥星创悦 · AI 视频/图像生成器",
  description: "遥星创悦 · AI 视频/图像生成工作台",
  icons: {
    icon: [
      { url: '/favicon.png', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon.png',
    apple: '/icon-192.png',
  },
  manifest: '/manifest.json',
  other: {
    'theme-color': '#0a0a0b',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <Script
          id="theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var stored = window.localStorage.getItem('theme');
                  var theme = (stored === 'light' || stored === 'dark' || stored === 'system') ? stored : 'dark';
                  var resolved = theme === 'system'
                    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
                    : theme;
                  document.documentElement.setAttribute('data-theme', resolved);
                } catch {
                  document.documentElement.setAttribute('data-theme', 'dark');
                }
              })();
            `,
          }}
        />
        <Script
          id="locale-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var stored = window.localStorage.getItem('nova-locale');
                  var locale = (stored === 'zh-CN' || stored === 'en')
                    ? stored
                    : (((navigator.languages && navigator.languages[0]) || navigator.language || 'zh-CN').toLowerCase().indexOf('zh') === 0 ? 'zh-CN' : 'en');
                  document.documentElement.lang = locale;
                } catch {}
              })();
            `,
          }}
        />
        <Script
          id="wide-mode-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var stored = window.localStorage.getItem('nova-wide-mode');
                  var wide = stored === 'enabled' && window.innerWidth >= 1280;
                  if (wide) {
                    document.documentElement.setAttribute('data-wide-mode', '');
                  }
                } catch {}
              })();
            `,
          }}
        />
      </head>
      <body
        className="antialiased min-h-screen bg-background text-foreground"
      >
        <div id="app-boot-loader" className="nova-launch" aria-hidden="true" suppressHydrationWarning>
          <img src="/favicon.png" width={84} height={84} alt="" fetchPriority="high" />
          <div className="nova-launch-wordmark">遥星创悦</div>
          <div className="nova-launch-hint">正在加载工作台…</div>
        </div>
        <noscript>
          <style>{`#app-boot-loader{display:none}`}</style>
        </noscript>
        <TooltipProvider>
          <ServiceWorkerManager />
          <ErrorBoundary>
            <main>
              {children}
            </main>
          </ErrorBoundary>
        </TooltipProvider>
      </body>
    </html>
  );
}
