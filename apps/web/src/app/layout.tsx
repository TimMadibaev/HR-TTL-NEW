import type { Metadata } from 'next';
import '@fontsource/fira-sans/400.css';
import '@fontsource/fira-sans/500.css';
import '@fontsource/fira-sans/600.css';
import '@fontsource/fira-sans/700.css';
import '@fortawesome/fontawesome-svg-core/styles.css';
import './globals.css';
import { OrganizationBrandProvider } from '@/components/organization-brand';

export const metadata: Metadata = {
  title: { default: 'TTL HR', template: '%s · TTL HR' },
  description: 'Кадровая система TTL',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>
        <a className="skip-link" href="#main-content">Перейти к содержимому</a>
        <OrganizationBrandProvider>{children}</OrganizationBrandProvider>
      </body>
    </html>
  );
}
