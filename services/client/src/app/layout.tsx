import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { SkipLink } from "@/components/app/SkipLink";
import AppClientProviders from "@/components/providers/AppClientProviders";
import { FeedbackProvider } from "@/components/providers/FeedbackProvider";
import SerwistClientProvider from "@/components/providers/SerwistClientProvider";
import { AppleSplashScreens } from "@/components/pwa/AppleSplashScreens";
import { ThemeFallback } from "@/components/share/ThemeFallback";
import { APP_PITCH } from "@/components/shell/shell-copy";
import { THEME_COLOR, THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";
// B05 route motion; after globals.css, and its own file (L26).
import "./view-transitions.css";

/**
 * Inter only (KIT § 1 Type), loaded once and exposed as a CSS variable that
 * Tailwind's `font-sans` (and the `font-display` alias, L26) read. A variable
 * font, so no weight list.
 */
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});
/**
 * The browser chrome follows the theme. Static, so the root layout reads no
 * cookie and every route can prerender its shell (Cache Components): the
 * tags carry the OS's pair (Phone, the default), and the pre-paint script
 * rewrites both to the one colour for Dark or Light from the `theme` cookie
 * before first paint, and again when the choice changes.
 */
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  // X21: every route names itself ("Cellars · Cellar Assistant"), through its
  // own `metadata` or `generateMetadata`; `lib/dev-checks/page-titles.test.ts`
  // holds every page.tsx to that. A page sets its own words only — never the
  // suffix — or `{ absolute }` when the app's name is already in them.
  title: { default: "Cellar Assistant", template: "%s · Cellar Assistant" },
  description: APP_PITCH,
  applicationName: "Cellar Assistant",
  // A link to the app itself (START-29). A page with its own `openGraph`
  // (every share page) replaces all of this. No `twitter` here: every page
  // would inherit it, and "summary" would shrink the share pages' cards.
  openGraph: {
    title: "Cellar Assistant",
    description: APP_PITCH,
    siteName: "Cellar Assistant",
    type: "website",
    images: [
      {
        url: "/icons/icon-maskable-512.png",
        width: 512,
        height: 512,
        alt: "Cellar Assistant",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Cellar Assistant",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The choice comes from the `theme` cookie (L9); THEME_SCRIPT sets
    // data-theme-choice and data-theme from it before first paint (Phone
    // resolves the OS's scheme; the precached offline page follows the
    // cookie, L45). The server renders neither: React would patch them back
    // on every router.refresh() (CA-1), and reading the cookie here would
    // make every route request-time, with no static shell (Cache
    // Components). The script adds them before hydration, hence
    // suppressHydrationWarning.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant built from our own tokens, no input.
          dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
        />
        <AppleSplashScreens />
      </head>
      <body className="bg-background font-sans text-foreground">
        {/* H5-122 (FI3-19): a route that answers Next's `__next_error__`
            document (a notFound() or redirect() before the shell) builds
            <html> on the client, and the inline script above never runs;
            this applies the theme there, and leaves a themed page alone. */}
        <ThemeFallback />
        {/* X21: the first Tab stop on every page; each frame's <main> is its target. */}
        <SkipLink />
        <SerwistClientProvider>
          <NuqsAdapter>
            <AppClientProviders>
              <FeedbackProvider>
                <div className="flex h-dvh w-full pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
                  {children}
                </div>
              </FeedbackProvider>
            </AppClientProviders>
          </NuqsAdapter>
          <Analytics />
          <SpeedInsights />
        </SerwistClientProvider>
      </body>
    </html>
  );
}
