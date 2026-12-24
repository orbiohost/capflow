import { VideoFonts } from '@/components/VideoFonts';

export default function Layout({ children }) {
  return (
    <>
      <VideoFonts />
      {children}
    </>
  );
}
