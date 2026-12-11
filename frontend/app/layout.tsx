import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/components/auth/auth-provider";
import { VerifyEmailBanner } from "@/components/auth/verify-email-banner";
import { SiteHeader } from "@/components/layout/site-header";
import { NotificationsBell } from "@/components/notifications/notifications-bell";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "GIU Travel", template: "%s · GIU Travel" },
  description:
    "Search and book flights and hotels, plan itineraries with a budget, and share trips on the travel blog.",
};

/**
 * Static on purpose: it never reads cookies, so each page picks its own
 * rendering (static, ISR or dynamic, spec section 9). The navbar loads the
 * user in the browser; protected areas check it on the server in their layout.
 * The notifications bell (GEN-01, Member 6) is a Client Component too, shown
 * only to a signed-in user.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} min-h-screen antialiased`}>
        <AuthProvider>
          <SiteHeader notifications={<NotificationsBell />} />
          <VerifyEmailBanner />
          <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
          <Toaster richColors position="top-center" />
        </AuthProvider>
      </body>
    </html>
  );
}
