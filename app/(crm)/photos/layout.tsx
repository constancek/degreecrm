import type { Metadata, Viewport } from "next";

/** Photos installs on a phone's home screen as its own app ("Job Photos", purple camera) that opens on Take photos. */
export const metadata: Metadata = {
  manifest: "/photos.webmanifest",
  icons: {
    icon: [
      { url: "/icons/photos.svg", type: "image/svg+xml" },
      { url: "/icons/photos-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/icons/photos-180.png",
  },
  appleWebApp: { capable: true, title: "Job Photos", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#6d28d9" };

export default function PhotosLayout({ children }: LayoutProps<"/photos">) {
  return children;
}
