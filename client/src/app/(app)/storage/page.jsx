'use client';

import { StorageBrowser } from '@/features/storage/components/StorageBrowser';

// The user's drive: a folder per project (its media, kept in step with the editor) plus folders
// of their own, whose files can be imported into any project from the editor's Media panel.
export default function StoragePage() {
  return <StorageBrowser />;
}
