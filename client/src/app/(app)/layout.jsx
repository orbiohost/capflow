import { AppShell } from '@/components/AppShell';

// Every signed-in page (projects, usage, billing, settings) shares the sidebar shell
export default function AppLayout({ children }) {
  return <AppShell>{children}</AppShell>;
}
