import type { Metadata } from "next";
import { Bebas_Neue, Hanken_Grotesk } from "next/font/google";
import "./globals.css";

// Same type system as the Ortus Outreach app: Bebas Neue display + Hanken Grotesk UI.
const display = Bebas_Neue({ variable: "--font-display", weight: "400", subsets: ["latin"] });
const body = Hanken_Grotesk({ variable: "--font-body", weight: ["400", "500", "600"], subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Ortus AI Caller",
  description: "AI follow-up calls for Ortus event invitations",
};

// Apply the saved theme before first paint (same localStorage key as Outreach: 'ortus-theme').
// It's an attribute, not a class: React renders <html className> itself, so a class it
// doesn't know about is wiped the next time the root layout re-renders — which is why the
// theme used to flip on some loads and not others.
const themeScript =
  `try{document.documentElement.dataset.theme=localStorage.getItem('ortus-theme')==='dark'?'dark':'light'}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
