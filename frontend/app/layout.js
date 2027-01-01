import './globals.css';
import AppShell from '@/components/AppShell';

export const metadata = {
  title: { default: 'CampusBook', template: '%s · CampusBook' },
  description: 'Book SST labs and equipment at UMT without double bookings.',
};

export const viewport = { themeColor: '#13204a' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
