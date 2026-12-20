import type { Metadata } from "next";
import type { Viewport } from "next";
import { Inter, Noto_Sans_Thai } from "next/font/google";
import type { ReactNode } from "react";
import "./styles.css";
import "./responsive.css";
import "./member-features.css";
// Back-office styles load only under /AdminConsole (app/AdminConsole/layout.tsx).

// Inter draws Latin text first in many member styles (prices, numbers, the PPA wordmark), so it is
// preloaded with Noto Sans Thai: a late Inter would swap in visibly on the first visit.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const notoSansThai = Noto_Sans_Thai({
  variable: "--font-aura",
  subsets: ["thai", "latin"],
  display: "swap",
});

// The member app runs inside LINE. Added to an iPhone home screen from Safari it shows the PPA icon and
// opens as a normal Safari page (not a separate web app), where "เปิดใน LINE" hands over to the LINE app.
export const metadata: Metadata = {
  title: "PPA Power Play",
  description: "LINE LIFF booking, membership, wallet and rewards app for PPA Power Play.",
  icons: {
    icon: [
      { url: "/app-icons/member-32.png", sizes: "32x32", type: "image/png" },
      { url: "/app-icons/member-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/app-icons/member-180.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { capable: false, title: "PPA" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="th" className={`${inter.variable} ${notoSansThai.variable}`}>
      <body>{children}</body>
    </html>
  );
}
