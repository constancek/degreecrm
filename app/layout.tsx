import type { Metadata } from "next";
import { JetBrains_Mono, Montserrat, Onest, Syne } from "next/font/google";
import "./globals.css";
import { iconsFor } from "@/lib/app-icons";

// Terrazzo (Hallmark): Syne heads, Onest body, JetBrains Mono for codes. Montserrat stays for Bulldog's heads.
const syne = Syne({ variable: "--font-syne", subsets: ["latin"], weight: ["700"] });
const onest = Onest({ variable: "--font-onest", subsets: ["latin"], weight: ["400", "500", "700"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], weight: ["500"] });
const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"], weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "Degree of Comfort", template: "%s | Degree of Comfort" },
  robots: { index: false, follow: false },
  icons: iconsFor("service"),
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${syne.variable} ${onest.variable} ${jetbrains.variable} ${montserrat.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
