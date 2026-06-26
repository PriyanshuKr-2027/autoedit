import { create } from 'zustand';
import { toast } from 'sonner';

export interface MediaAsset {
  id: string;
  name: string;
  path: string;
  mediaType: 'video' | 'audio' | 'image';
  duration: number; // in seconds
  fps: number;
  sourceWidth: number;
  sourceHeight: number;
  thumbnailUrl?: string;
  thumbnailBase64?: string;
  // Source type for manifest serialization
  sourceType?: 'external' | 'project';
  relativePath?: string;
  // Original File object — only available for browser-imported assets (blob: path)
  fileRef?: File;
}

interface MediaState {
  assets: MediaAsset[];
  viewMode: 'grid' | 'list';
  activeTab: 'library' | 'stock' | 'captions' | 'voiceover';
  searchQuery: string;
  indexingAssets: Record<string, { stage: string; pct: number }>;
  setViewMode: (mode: 'grid' | 'list') => void;
  setActiveTab: (tab: 'library' | 'stock' | 'captions' | 'voiceover') => void;
  setSearchQuery: (query: string) => void;
  addAsset: (asset: MediaAsset) => void;
  setAssets: (assets: MediaAsset[]) => void;
  importAssets: (filesOrPaths: (string | File)[]) => Promise<void>;
  setIndexingAsset: (assetId: string, status: { stage: string; pct: number } | null) => void;
}

function getBrowserMediaMetadata(objectUrl: string, mediaType: 'video' | 'audio' | 'image'): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve) => {
    if (mediaType === 'image') {
      const img = new Image();
      img.onload = () => {
        resolve({ duration: 0, width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => {
        resolve({ duration: 0, width: 1920, height: 1080 });
      };
      img.src = objectUrl;
    } else if (mediaType === 'video') {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => {
        resolve({
          duration: video.duration || 10,
          width: video.videoWidth || 1920,
          height: video.videoHeight || 1080
        });
      };
      video.onerror = () => {
        resolve({ duration: 10, width: 1920, height: 1080 });
      };
      video.src = objectUrl;
    } else if (mediaType === 'audio') {
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        resolve({ duration: audio.duration || 10, width: 0, height: 0 });
      };
      audio.onerror = () => {
        resolve({ duration: 10, width: 0, height: 0 });
      };
      audio.src = objectUrl;
    } else {
      resolve({ duration: 0, width: 0, height: 0 });
    }
  });
}

export const useMediaStore = create<MediaState>((set, get) => ({
  assets: [],
  viewMode: 'grid',
  activeTab: 'library',
  searchQuery: '',
  indexingAssets: {},
  setViewMode: (mode) => set({ viewMode: mode }),
  setActiveTab: (tab) => set({ activeTab: tab }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  addAsset: (asset) => set((state) => ({ assets: [...state.assets, asset] })),
  setAssets: (assets) => set({ assets }),
  setIndexingAsset: (assetId, status) => set((state) => {
    const next = { ...state.indexingAssets };
    if (status === null) {
      delete next[assetId];
    } else {
      next[assetId] = status;
    }
    return { indexingAssets: next };
  }),
  importAssets: async (filesOrPaths) => {
    try {
      let newAssets: MediaAsset[] = [];

      if (window.api && typeof window.api.importMedia === 'function') {
        const stringPaths = filesOrPaths
          .map((item) => (typeof item === 'string' ? item : (item as any).path))
          .filter(Boolean);
        const probedAssets = await window.api.importMedia(stringPaths);

        newAssets = probedAssets.map((probed) => ({
          id: probed.id,
          name: probed.name,
          path: probed.path,
          mediaType: probed.mediaType,
          duration: probed.duration,
          fps: probed.fps,
          sourceWidth: probed.sourceWidth,
          sourceHeight: probed.sourceHeight,
          thumbnailBase64: probed.thumbnailBase64,
          sourceType: 'external',
        }));

        set((state) => ({ assets: [...state.assets, ...newAssets] }));

        // Index video assets
        for (const asset of newAssets) {
          if (asset.mediaType === 'video') {
            // Index with empty transcript — real captions are generated via the Captions tab
            await window.api.indexTranscript(asset.id, []);

            // Check if model is downloaded before running visual indexing
            const hasModel = await window.api.checkModel();
            if (hasModel) {
              get().setIndexingAsset(asset.id, { stage: 'Visual Indexing', pct: 0 });
              
              // Run indexing in background
              window.api.indexAsset(asset.id, asset.path)
                .then((res) => {
                  console.log(`Successfully indexed visual frames for ${asset.id}:`, res);
                  get().setIndexingAsset(asset.id, null);
                })
                .catch((err) => {
                  console.error(`Failed to index visual frames for ${asset.id}:`, err);
                  toast.error(`Failed to index visual frames: ${err.message || err}`);
                  get().setIndexingAsset(asset.id, null);
                });
            }
          }
        }
      } else {
        // Fallback for non-Electron environments (dev mocking and browser drag-and-drop)
        console.log('window.api.importMedia not available, importing assets for browser:', filesOrPaths);

        newAssets = await Promise.all(
          filesOrPaths.map(async (item) => {
            if (item instanceof File) {
              const name = item.name;
              const ext = name.split('.').pop()?.toLowerCase();
              const objectUrl = URL.createObjectURL(item);

              let mediaType: 'video' | 'audio' | 'image' = 'video';
              if (ext && ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg'].includes(ext)) {
                mediaType = 'audio';
              } else if (ext && ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'].includes(ext)) {
                mediaType = 'image';
              }

              let duration = mediaType === 'image' ? 0 : 10;
              let width = mediaType === 'audio' ? 0 : 1920;
              let height = mediaType === 'audio' ? 0 : 1080;

              try {
                const meta = await getBrowserMediaMetadata(objectUrl, mediaType);
                duration = meta.duration;
                width = meta.width;
                height = meta.height;
              } catch (e) {
                console.error('Failed to resolve browser metadata for file:', name, e);
              }

              return {
                id: `asset-${Math.random().toString(36).substring(2, 9)}`,
                name,
                path: objectUrl,
                mediaType,
                duration,
                fps: 30,
                sourceWidth: width,
                sourceHeight: height,
                sourceType: 'external' as const,
                fileRef: item, // Keep original File reference for Groq transcription
              };
            } else {
              const name = item.split(/[\\\/]/).pop() || item;
              const ext = name.split('.').pop()?.toLowerCase();

              let mediaType: 'video' | 'audio' | 'image' = 'video';
              if (ext && ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg'].includes(ext)) {
                mediaType = 'audio';
              } else if (ext && ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'].includes(ext)) {
                mediaType = 'image';
              }

              return {
                id: `asset-${Math.random().toString(36).substring(2, 9)}`,
                name,
                path: item,
                mediaType,
                duration: mediaType === 'image' ? 0 : 0, // Unknown without ffprobe — will be updated on Electron import
                fps: 30,
                sourceWidth: 1920,
                sourceHeight: 1080,
                sourceType: 'external' as const,
              };
            }
          })
        );

        set((state) => ({ assets: [...state.assets, ...newAssets] }));
      }

      // FPS Ratcheting: Automatically adjust the project frame rate settings
      // to match the frame rate of the newly imported file if it is higher than current
      try {
        const { useTimelineStore } = await import('./timelineStore');
        const timelineState = useTimelineStore.getState();
        const currentTimeline = timelineState.timeline;
        const currentFps = currentTimeline.fps || 30;

        let highestImportedFps = currentFps;
        for (const asset of newAssets) {
          if (asset.mediaType === 'video' && asset.fps && asset.fps > highestImportedFps) {
            highestImportedFps = asset.fps;
          }
        }

        if (highestImportedFps > currentFps) {
          const roundedFps = Math.round(highestImportedFps);
          timelineState.updateTimelineFps(roundedFps);
          toast.success(`Raised project frame rate to ${roundedFps} FPS to match imported media`);
        }
      } catch (fpsErr) {
        console.error('Failed to run FPS ratcheting:', fpsErr);
      }
    } catch (err: any) {
      console.error('Failed to import assets:', err);
      toast.error(`Failed to import assets: ${err.message || err}`);
    }
  },
}));
