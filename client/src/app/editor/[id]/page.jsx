import { redirect } from 'next/navigation';

/** The caption editor is now part of the Video Studio: old links open the project there. */
export default async function EditorRedirect({ params }) {
  const { id } = await params;
  redirect(`/studio/open/${id}`);
}
