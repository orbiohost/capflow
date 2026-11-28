import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { DEFAULT_STYLE, frameSize, readFraming, withoutFraming } from '@capflow/shared';
import * as transcript from './transcript';

const MAX_UNDO_STEPS = 20;

const clone = (segments) => JSON.parse(JSON.stringify(segments));

/** Long videos can zoom further: at max zoom about 10 seconds fill the timeline. */
export const maxZoomFor = (duration) => Math.max(4, Math.min(60, Math.ceil((duration || 0) / 10)));

export const useEditorStore = create((set, get) => {
  /** Apply a transcript edit, recording the previous state for undo. */
  const editSegments = (edit) => {
    const { segments, pastSegments } = get();
    set({
      segments: edit(segments),
      pastSegments: [...pastSegments.slice(-MAX_UNDO_STEPS), clone(segments)],
      futureSegments: [],
      hasUnsavedChanges: true,
    });
  };

  return {
    projectId: null,
    projectTitle: 'Untitled Video',
    videoUrl: null,
    // the light preview copy the worker makes for heavy videos (null if the original is fine)
    previewUrl: null,
    // null | queued | ready | skipped | failed (the worker makes the copy in the background)
    previewStatus: null,
    previewSizeBytes: 0,
    sizeBytes: 0,
    // displayed frame size; drives the preview's aspect ratio (landscape / portrait / square)
    videoWidth: 0,
    videoHeight: 0,
    fps: 30,
    thumbnailUrl: null,
    // the extracted 16 kHz WAV (drives the timeline waveform); null for old / expired projects
    audioUrl: null,
    // what the preview <video> actually plays (a local blob: copy or the network URL)
    playSrc: null,
    duration: 0,
    language: 'auto',

    currentTime: 0,
    isPlaying: false,
    zoomLevel: 1,
    // timeline caption track: one block per caption line ('sentence') or per word ('word')
    captionLaneMode: 'sentence',

    segments: [],
    pastSegments: [],
    futureSegments: [],

    style: { ...DEFAULT_STYLE },
    activePresetId: 'hormozi',

    isSaving: false,
    lastSavedAt: null,
    hasUnsavedChanges: false,

    loadProject: (project) =>
      set({
        projectId: project.id,
        projectTitle: project.title,
        videoUrl: project.videoUrl,
        previewUrl: project.previewUrl || null,
        previewStatus: project.previewStatus || null,
        previewSizeBytes: project.previewSizeBytes || 0,
        sizeBytes: project.sizeBytes || 0,
        videoWidth: project.width || 0,
        videoHeight: project.height || 0,
        fps: project.fps || 30,
        thumbnailUrl: project.thumbnailUrl || null,
        audioUrl: project.audioUrl || null,
        duration: project.duration || 0,
        language: project.language || 'auto',
        segments: project.segments,
        pastSegments: [],
        futureSegments: [],
        style: { ...DEFAULT_STYLE, ...project.style },
        hasUnsavedChanges: false,
      }),

    setLanguage: (language) => set({ language, hasUnsavedChanges: true }),
    setCurrentTime: (time) => set({ currentTime: Math.max(0, time) }),
    /** The browser knows the real frame size once metadata loads (it wins over the stored size). */
    setVideoSize: (width, height) => {
      if (width > 0 && height > 0 && (width !== get().videoWidth || height !== get().videoHeight)) {
        set({ videoWidth: width, videoHeight: height });
      }
    },
    /** The preview copy failed to play: fall back to the original upload. */
    dropPreview: () => set({ previewUrl: null, previewStatus: 'failed' }),
    setPreview: ({ previewStatus, previewPath, previewSizeBytes }) =>
      set({
        previewStatus: previewStatus || null,
        ...(previewPath ? { previewUrl: previewPath, previewSizeBytes: previewSizeBytes || 0 } : {}),
      }),
    setIsPlaying: (isPlaying) => set({ isPlaying }),
    setPlaySrc: (playSrc) => set({ playSrc }),
    setCaptionLaneMode: (captionLaneMode) => {
      set({ captionLaneMode });
      try {
        localStorage.setItem('capflow:caption-lane-mode', captionLaneMode);
      } catch {}
    },
    setZoomLevel: (zoom) => set({ zoomLevel: Math.max(1, Math.min(maxZoomFor(get().duration), zoom)) }),

    undo: () => {
      const { pastSegments, segments, futureSegments } = get();
      if (pastSegments.length === 0) return;
      set({
        segments: pastSegments[pastSegments.length - 1],
        pastSegments: pastSegments.slice(0, -1),
        futureSegments: [clone(segments), ...futureSegments],
        hasUnsavedChanges: true,
      });
    },

    redo: () => {
      const { futureSegments, segments, pastSegments } = get();
      if (futureSegments.length === 0) return;
      set({
        segments: futureSegments[0],
        futureSegments: futureSegments.slice(1),
        pastSegments: [...pastSegments, clone(segments)],
        hasUnsavedChanges: true,
      });
    },

    replaceSegments: (segments) => editSegments(() => segments),
    updateWordText: (id, index, text) => editSegments((s) => transcript.setWordText(s, id, index, text)),
    deleteWord: (id, index) => editSegments((s) => transcript.deleteWord(s, id, index)),
    splitWord: (id, index) => editSegments((s) => transcript.splitWord(s, id, index)),
    mergeWords: (id, index) => editSegments((s) => transcript.mergeWithNextWord(s, id, index)),
    splitSegmentAt: (id, index) => editSegments((s) => transcript.splitSegmentAt(s, id, index)),
    mergeWithNextSegment: (id) => editSegments((s) => transcript.mergeWithNextSegment(s, id)),
    deleteSegment: (id) => editSegments((s) => transcript.deleteSegment(s, id)),
    searchAndReplace: (search, replacement) => {
      if (search) editSegments((s) => transcript.replaceText(s, search, replacement));
    },

    setStyle: (changes) => set((state) => ({ style: { ...state.style, ...changes }, hasUnsavedChanges: true })),
    // A preset changes the caption look only: the video's crop / zoom / position stay as they are
    applyPreset: (presetId, style) =>
      set((state) => ({
        activePresetId: presetId,
        style: { ...DEFAULT_STYLE, ...withoutFraming(style), ...readFraming(state.style) },
        hasUnsavedChanges: true,
      })),

    setSaving: (isSaving) => set({ isSaving }),
    markSaved: () => set({ isSaving: false, lastSavedAt: new Date(), hasUnsavedChanges: false }),
  };
});

/**
 * The exported frame: the source size (9:16 until known) cropped to the chosen aspect ratio,
 * plus the video's zoom and position inside it.
 */
export function useOutputFrame() {
  const { videoWidth, videoHeight, frameAspect, videoZoom, videoOffsetX, videoOffsetY } = useEditorStore(
    useShallow((s) => ({
      videoWidth: s.videoWidth,
      videoHeight: s.videoHeight,
      frameAspect: s.style.frameAspect,
      videoZoom: s.style.videoZoom,
      videoOffsetX: s.style.videoOffsetX,
      videoOffsetY: s.style.videoOffsetY,
    })),
  );
  const known = videoWidth > 0 && videoHeight > 0;
  const srcW = known ? videoWidth : 1080;
  const srcH = known ? videoHeight : 1920;
  const framing = readFraming({ frameAspect, videoZoom, videoOffsetX, videoOffsetY });
  const { width, height } = frameSize(srcW, srcH, framing.frameAspect);
  return { known, srcW, srcH, width, height, aspect: width / height, framing };
}
