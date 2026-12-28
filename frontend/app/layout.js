import './globals.css';
import Nav from '@/components/Nav';

export const metadata = {
  title: { default: 'CampusBook', template: '%s · CampusBook' },
  description: 'Book SST labs and equipment without double bookings.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-indigo-900"
        >
          Skip to content
        </a>
        <Nav />
        <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
          {children}
        </main>
        <footer className="border-t border-slate-200 bg-white px-4 py-4 text-center text-sm text-slate-600">
          CampusBook · UMT School of Systems and Technology
        </footer>
      </body>
    </html>
  );
}
