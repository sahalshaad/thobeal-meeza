import type { Metadata } from "next";
import { headers } from "next/headers";
import { Alexandria, Aref_Ruqaa } from "next/font/google";
import { SITE, getDir, type Lang } from "@/lib/site";
import { WishlistProvider } from "@/components/WishlistProvider";
import { CartProvider } from "@/components/CartProvider";
import "./globals.css";

const alexandria = Alexandria({
  subsets: ["latin", "arabic"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-alexandria",
  display: "swap",
});

const arefRuqaa = Aref_Ruqaa({
  subsets: ["arabic"],
  weight: ["700"],
  variable: "--font-aref-ruqaa",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: `${SITE.brandEn} | Ready-Made Women's Thobes & Dresses, Qatar`,
  description:
    "Thobe Al-Meeza for Women's Sewing in Al Aziziya, Qatar. Ready-made women's thobes and dresses crafted in-house.",
  icons: { icon: "/favicon.svg" },
  manifest: "/site.webmanifest",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const hdrs = await headers();
  const lang: Lang = hdrs.get("x-lang") === "ar" ? "ar" : "en";

  return (
    <html lang={lang} dir={getDir(lang)} className={`${alexandria.variable} ${arefRuqaa.variable}`}>
      <body>
        <WishlistProvider>
          <CartProvider>{children}</CartProvider>
        </WishlistProvider>
      </body>
    </html>
  );
}
