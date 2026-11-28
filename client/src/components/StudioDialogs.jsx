'use client';

import { createContext, useContext, useState } from 'react';
import { rememberTemplate } from '@/features/captions/pendingTemplate';
import { UploadModal } from '@/features/dashboard/components/UploadModal';
import { TemplatesDialog } from '@/features/templates/components/TemplatesDialog';

// The template picker and the upload dialog, openable from anywhere inside the app shell
// null outside the shell, so callers can fall back to the public pages
const StudioContext = createContext(null);
export const useStudio = () => useContext(StudioContext);

export function StudioDialogsProvider({ children }) {
  const [templatesOpen, setTemplatesOpen] = useState(false);
  // false, or { file }: the video already picked (home page drop area), if any
  const [upload, setUpload] = useState(false);

  // accepts a File, { file }, or nothing (also a click event, when used as onClick)
  const openUpload = (arg) => {
    if (arg instanceof File) return setUpload({ file: arg });
    const opts = arg && !arg.nativeEvent ? arg : {};
    setUpload({ file: opts.file instanceof File ? opts.file : null });
  };

  // picking a template goes straight to the upload step with it applied
  const choose = (template) => {
    rememberTemplate(template.id);
    setTemplatesOpen(false);
    setUpload({ file: null });
  };

  return (
    <StudioContext.Provider value={{ openTemplates: () => setTemplatesOpen(true), openUpload }}>
      {children}
      <TemplatesDialog open={templatesOpen} onOpenChange={setTemplatesOpen} onChoose={choose} />
      {upload && (
        <div className="font-apple text-white">
          <UploadModal initialFile={upload.file} onClose={() => setUpload(false)} />
        </div>
      )}
    </StudioContext.Provider>
  );
}
