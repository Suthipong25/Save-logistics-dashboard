import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Save Logistics — Operations & Shipment Control Hub",
  description:
    "ระบบศูนย์ควบคุมสถานะงานขนส่งและโลจิสติกส์ บริษัท เซฟ โลจิสติคส์ (ประเทศไทย) จำกัด (SAVE LOGISTICS (THAILAND) CO., LTD.) · เลขทะเบียนนิติบุคคล 0105566066452",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
