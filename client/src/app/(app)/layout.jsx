import { AppShell } from '@/components/AppShell';
import { VideoFonts } from '@/components/VideoFonts';

// Every signed-in page (projects, usage, billing, settings) shares the sidebar shell
export default function AppLayout({ children }) {
  return (
    <>
      <VideoFonts />
      <AppShell>{children}</AppShell>
    </>
  );
}
