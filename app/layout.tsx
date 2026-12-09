import type { Metadata } from 'next';
import './globals.css';
import { SiteHeader } from '@/components/public/site-header';

export const metadata: Metadata = {
  title: 'SLAY PLP AWARDS 2026',
  description: 'One community. One year. One beer.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ru"><body><SiteHeader />{children}</body></html>;
}
