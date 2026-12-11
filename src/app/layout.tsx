import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Makes the preview image a full web address, which LinkedIn and WhatsApp need.
  metadataBase: new URL(process.env.APP_URL || "http://localhost:3000"),
  title: { default: "Demo Dental Clinic, Kuala Lumpur · AI assistant demo", template: "%s · Dental Support Assistant" },
  // What a shared link shows (the image is src/app/opengraph-image.png).
  openGraph: {
    type: "website",
    siteName: "Dental Support Assistant",
    title: "Dental Support Assistant: your clinic's front desk, open 24/7",
    description:
      "Answers patients in Bahasa Malaysia, English and Chinese from your clinic's own price list and policies, books appointments, and passes anything unsure to your staff. Try the demo clinic.",
  },
  twitter: { card: "summary_large_image" },
  description:
    "An AI front desk for dental clinics in Malaysia: answers patients in Bahasa Malaysia, English and Chinese from the clinic's own documents, books appointments, and hands off to staff when unsure.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
