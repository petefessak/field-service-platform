import type { Metadata } from 'next';
import { ReactNode } from 'react';
import { Shell } from '@/components/Shell';
import { AuthProvider } from '@/lib/auth';
import './globals.css';

export const metadata: Metadata = { title: 'Field Service' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <Shell>{children}</Shell>
        </AuthProvider>
      </body>
    </html>
  );
}
