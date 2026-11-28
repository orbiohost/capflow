import { api } from '@/lib/api';

// Every request the editor makes, in one place.
export const editorApi = {
  getProject: (projectId) => api(`/api/projects/${projectId}`).then((d) => d.project),

  saveProject: (projectId, changes) =>
    api(`/api/projects/${projectId}`, {
      method: 'PUT',
      body: {
        title: changes.title,
        transcript: { segments: changes.segments },
        styleConfig: changes.style,
        language: changes.language,
      },
    }),

  // re-run transcription; pass a language and/or engine to switch them
  retryTranscription: (projectId, language, engine) =>
    api(`/api/projects/${projectId}/retry`, {
      method: 'POST',
      body: { ...(language ? { language } : {}), ...(engine ? { engine } : {}) },
    }),

  // target: "en" | "hi" | "hinglish"
  translateCaptions: (projectId, target) =>
    api(`/api/projects/${projectId}/translate`, { method: 'POST', body: { target } }),

  startRender: (projectId, settings, style, segments) =>
    api('/api/render', {
      method: 'POST',
      body: { projectId, options: settings, styleConfig: style, transcript: { segments } },
    }).then((d) => d.job),

  // Is the editor's smooth-playback copy ready yet?
  getPreviewStatus: (projectId) => api(`/api/projects/${projectId}/preview`),

  getJob: (jobId) => api(`/api/jobs/${jobId}`).then((d) => d.job),

  listPresets: () => api('/api/presets').then((d) => d.presets),

  savePreset: (name, style) => api('/api/presets', { method: 'POST', body: { name, style } }),
};
