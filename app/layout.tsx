import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "300条痕迹 · 阅读档案",
  description: "一份可被遇见的阅读档案。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
