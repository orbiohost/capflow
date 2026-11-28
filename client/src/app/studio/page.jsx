import { redirect } from 'next/navigation';

/** The old Studio projects page is gone: Studio edits live on Home now. Old links land there. */
export default function StudioRedirect() {
  redirect('/dashboard');
}
