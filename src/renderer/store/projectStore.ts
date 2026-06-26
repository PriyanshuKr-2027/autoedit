import { create } from 'zustand';
import { useTimelineStore } from './timelineStore';
import { useTransitionStore } from './transitionStore';
import { useMediaStore, MediaAsset } from './mediaStore';
import { ElectronMediaManifest, ManifestAsset } from '../types/electron';
import { toast } from 'sonner';

interface ProjectState {
  projectDir: string | null;
  projectName: string;
  isDirty: boolean;

  setProjectDir: (dir: string | null) => void;
  setProjectName: (name: string) => void;
  setIsDirty: (dirty: boolean) => void;

  /** Build the manifest from current mediaStore assets */
  buildManifest: () => ElectronMediaManifest;

  /** Save current project to its existing projectDir */
  saveProject: () => Promise<void>;

  /** Prompt the user for a new directory and save */
  saveProjectAs: () => Promise<void>;

  /** Show open dialog, load the project, and hydrate the stores */
  openProject: () => Promise<void>;

  /** Reset the project to an empty project */
  newProject: () => void;
}

function buildProjectName(dir: string): string {
  const base = dir.replace(/\\/g, '/').split('/').pop() || 'Untitled Project';
  // Remove the .clipai extension if present
  return base.endsWith('.clipai') ? base.slice(0, -7) : base;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projectDir: null,
  projectName: 'Untitled Project',
  isDirty: false,

  setProjectDir: (dir) => {
    set({ projectDir: dir, projectName: dir ? buildProjectName(dir) : 'Untitled Project' });
    if (window.api && typeof window.api.syncProjectDir === 'function') {
      window.api.syncProjectDir(dir);
    }
  },

  setProjectName: (name) => set({ projectName: name }),

  setIsDirty: (dirty) => set({ isDirty: dirty }),

  buildManifest: (): ElectronMediaManifest => {
    const assets = useMediaStore.getState().assets;
    const manifestAssets: Record<string, ManifestAsset> = {};

    for (const asset of assets) {
      manifestAssets[asset.id] = {
        source:
          asset.sourceType === 'project' && asset.relativePath
            ? { type: 'project', relativePath: asset.relativePath }
            : { type: 'external', absolutePath: asset.path },
        name: asset.name,
        mediaType: asset.mediaType,
        sourceWidth: asset.sourceWidth ?? 0,
        sourceHeight: asset.sourceHeight ?? 0,
        duration: asset.duration,
        fps: asset.fps ?? 0,
        thumbnailBase64: asset.thumbnailBase64,
      };
    }

    return { assets: manifestAssets };
  },

  saveProject: async () => {
    const { projectDir, buildManifest } = get();
    if (!projectDir) {
      // No saved path yet — fall through to saveAs
      return get().saveProjectAs();
    }

    const timeline = useTimelineStore.getState().timeline;
    const transitions = useTransitionStore.getState().transitions;
    const timelineToSave = { ...timeline, transitions };
    const manifest = buildManifest();

    try {
      await window.api.projectSave(projectDir, timelineToSave, manifest);
      set({ isDirty: false });
    } catch (err: any) {
      console.error('Failed to save project:', err);
      toast.error(`Failed to save project: ${err.message || err}`);
    }
  },

  saveProjectAs: async () => {
    const { buildManifest } = get();
    const timeline = useTimelineStore.getState().timeline;
    const transitions = useTransitionStore.getState().transitions;
    const timelineToSave = { ...timeline, transitions };
    const manifest = buildManifest();

    try {
      const newPath = await window.api.projectSaveAs(timelineToSave, manifest);
      if (newPath) {
        set({
          projectDir: newPath,
          projectName: buildProjectName(newPath),
          isDirty: false,
        });
      }
    } catch (err: any) {
      console.error('Failed to save project as:', err);
      toast.error(`Failed to save project as: ${err.message || err}`);
    }
  },

  openProject: async () => {
    try {
      const result = await window.api.projectOpen();
      if (!result) return;

      const { timeline, manifest, projectDir } = result;

      // Hydrate the timeline store
      useTimelineStore.getState().setTimeline(timeline);

      // Hydrate transitions
      if (timeline.transitions) {
        useTransitionStore.setState({ transitions: timeline.transitions });
      } else {
        useTransitionStore.setState({ transitions: [] });
      }

      // Reconstruct media assets from the manifest
      const restoredAssets: MediaAsset[] = Object.entries(manifest.assets).map(
        ([id, asset]) => ({
          id,
          name: asset.name,
          path:
            asset.source.type === 'external'
              ? asset.source.absolutePath
              : `${projectDir}/${asset.source.relativePath}`,
          mediaType: asset.mediaType,
          duration: asset.duration,
          fps: asset.fps,
          sourceWidth: asset.sourceWidth,
          sourceHeight: asset.sourceHeight,
          thumbnailBase64: asset.thumbnailBase64,
          sourceType: asset.source.type,
          relativePath: asset.source.type === 'project' ? asset.source.relativePath : undefined,
        })
      );

      useMediaStore.getState().setAssets(restoredAssets);

      set({
        projectDir,
        projectName: buildProjectName(projectDir),
        isDirty: false,
      });
    } catch (err: any) {
      console.error('Failed to open project:', err);
      toast.error(`Failed to open project: ${err.message || err}`);
    }
  },

  newProject: () => {
    // Reset timeline
    const emptyTimeline = {
      id: 'timeline-main',
      width: 1920,
      height: 1080,
      fps: 30,
      tracks: [
        {
          id: 'track-v1',
          name: 'Video 1',
          type: 'video',
          muted: false,
          hidden: false,
          syncLocked: false,
          locked: false,
          clips: [],
        },
        {
          id: 'track-a1',
          name: 'Audio 1',
          type: 'audio',
          muted: false,
          hidden: false,
          syncLocked: false,
          locked: false,
          clips: [],
        }
      ],
    };
    useTimelineStore.getState().setTimeline(emptyTimeline);
    useMediaStore.getState().setAssets([]);
    set({
      projectDir: null,
      projectName: 'Untitled Project',
      isDirty: false,
    });
  },
}));

// Subscribe to timeline changes to mark the project as dirty
useTimelineStore.subscribe((state, prevState) => {
  if (state.timeline !== prevState.timeline) {
    useProjectStore.getState().setIsDirty(true);
  }
});

// Subscribe to media assets changes to rebuild and sync the manifest
useMediaStore.subscribe((state, prevState) => {
  if (state.assets !== prevState.assets) {
    const manifest = useProjectStore.getState().buildManifest();
    if (window.api && typeof window.api.syncManifest === 'function') {
      window.api.syncManifest(manifest);
    }
  }
});
