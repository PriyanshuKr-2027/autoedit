import { create } from 'zustand';
import { MotionGraphic, MotionGraphicElement } from '../../shared/types/motionGraphic';
import { useTimelineStore } from './timelineStore';

interface MotionGraphicState {
  graphics: Record<string, MotionGraphic>;
  selectedElementId: string | null;
  editingGraphicId: string | null;

  setSelectedElementId: (id: string | null) => void;
  setEditingGraphicId: (id: string | null) => void;

  createGraphic: (clipId: string, name?: string, elements?: MotionGraphicElement[]) => MotionGraphic;
  updateElement: (graphicId: string, elementId: string, patch: Partial<MotionGraphicElement>) => void;
  addElement: (graphicId: string, element: MotionGraphicElement) => void;
  removeElement: (graphicId: string, elementId: string) => void;
  reorderElements: (graphicId: string, fromIndex: number, toIndex: number) => void;
}

export const useMotionGraphicStore = create<MotionGraphicState>((set) => ({
  graphics: {},
  selectedElementId: null,
  editingGraphicId: null,

  setSelectedElementId: (id) => set({ selectedElementId: id }),
  setEditingGraphicId: (id) => set({ editingGraphicId: id }),

  createGraphic: (clipId, name, elements) => {
    const defaultGraphic: MotionGraphic = {
      id: clipId,
      name: name || 'Lower Third',
      elements: elements || [],
    };

    set((state) => {
      const updatedGraphics = {
        ...state.graphics,
        [clipId]: defaultGraphic,
      };
      return { graphics: updatedGraphics };
    });

    // Sync to Timeline Store
    useTimelineStore.getState().updateClipProperty(clipId, 'motionGraphicData', defaultGraphic);

    return defaultGraphic;
  },

  updateElement: (graphicId, elementId, patch) => {
    set((state) => {
      const graphic = state.graphics[graphicId];
      if (!graphic) return {};

      const updatedElements = graphic.elements.map((el) => {
        if (el.id === elementId) {
          const updatedEl = { ...el, ...patch };
          if (patch.text && el.text) {
            updatedEl.text = { ...el.text, ...patch.text };
          }
          if (patch.shape && el.shape) {
            updatedEl.shape = { ...el.shape, ...patch.shape };
          }
          if (patch.icon && el.icon) {
            updatedEl.icon = { ...el.icon, ...patch.icon };
          }
          if (patch.entryAnimation && el.entryAnimation) {
            updatedEl.entryAnimation = { ...el.entryAnimation, ...patch.entryAnimation };
          }
          if (patch.loopAnimation && el.loopAnimation) {
            updatedEl.loopAnimation = { ...el.loopAnimation, ...patch.loopAnimation };
          }
          if (patch.exitAnimation && el.exitAnimation) {
            updatedEl.exitAnimation = { ...el.exitAnimation, ...patch.exitAnimation };
          }
          return updatedEl;
        }
        return el;
      });

      const updatedGraphic = { ...graphic, elements: updatedElements };

      // Sync to Timeline Store
      setTimeout(() => {
        useTimelineStore.getState().updateClipProperty(graphicId, 'motionGraphicData', updatedGraphic);
      }, 0);

      return {
        graphics: {
          ...state.graphics,
          [graphicId]: updatedGraphic,
        },
      };
    });
  },

  addElement: (graphicId, element) => {
    set((state) => {
      const graphic = state.graphics[graphicId];
      if (!graphic) return {};

      // Assign a default zIndex based on array length
      const newElement = {
        ...element,
        zIndex: element.zIndex ?? graphic.elements.length,
      };

      const updatedGraphic = {
        ...graphic,
        elements: [...graphic.elements, newElement],
      };

      // Sync to Timeline Store
      setTimeout(() => {
        useTimelineStore.getState().updateClipProperty(graphicId, 'motionGraphicData', updatedGraphic);
      }, 0);

      return {
        graphics: {
          ...state.graphics,
          [graphicId]: updatedGraphic,
        },
        selectedElementId: element.id, // Auto-select newly added element
      };
    });
  },

  removeElement: (graphicId, elementId) => {
    set((state) => {
      const graphic = state.graphics[graphicId];
      if (!graphic) return {};

      const updatedGraphic = {
        ...graphic,
        elements: graphic.elements.filter((el) => el.id !== elementId),
      };

      // Sync to Timeline Store
      setTimeout(() => {
        useTimelineStore.getState().updateClipProperty(graphicId, 'motionGraphicData', updatedGraphic);
      }, 0);

      return {
        graphics: {
          ...state.graphics,
          [graphicId]: updatedGraphic,
        },
        selectedElementId: state.selectedElementId === elementId ? null : state.selectedElementId,
      };
    });
  },

  reorderElements: (graphicId, fromIndex, toIndex) => {
    set((state) => {
      const graphic = state.graphics[graphicId];
      if (!graphic) return {};

      const elements = [...graphic.elements];
      const [removed] = elements.splice(fromIndex, 1);
      elements.splice(toIndex, 0, removed);

      // Re-assign zIndex values based on the new array order
      const updatedElements = elements.map((el, index) => ({
        ...el,
        zIndex: index,
      }));

      const updatedGraphic = {
        ...graphic,
        elements: updatedElements,
      };

      // Sync to Timeline Store
      setTimeout(() => {
        useTimelineStore.getState().updateClipProperty(graphicId, 'motionGraphicData', updatedGraphic);
      }, 0);

      return {
        graphics: {
          ...state.graphics,
          [graphicId]: updatedGraphic,
        },
      };
    });
  },
}));

// Subscribe to Timeline Store to keep graphics and selections in sync
useTimelineStore.subscribe((timelineState) => {
  const selectedClipId = timelineState.selectedClipId;
  const currentEditingId = useMotionGraphicStore.getState().editingGraphicId;

  if (selectedClipId) {
    const selectedClip = timelineState.clips.find((c) => c.id === selectedClipId);
    if (selectedClip && selectedClip.mediaType === 'motionGraphic') {
      if (currentEditingId !== selectedClipId) {
        // Ensure graphic data exists before opening the editor
        if (!selectedClip.motionGraphicData) {
          const defaultGraphic: MotionGraphic = {
            id: selectedClipId,
            name: selectedClip.name || 'Motion Graphic',
            elements: [],
          };
          useMotionGraphicStore.setState((state) => ({
            graphics: {
              ...state.graphics,
              [selectedClipId]: defaultGraphic,
            },
            editingGraphicId: selectedClipId,
          }));
          useTimelineStore.getState().updateClipProperty(selectedClipId, 'motionGraphicData', defaultGraphic);
        } else {
          useMotionGraphicStore.setState({ editingGraphicId: selectedClipId });
        }
      }
    } else {
      if (currentEditingId !== null) {
        useMotionGraphicStore.setState({ editingGraphicId: null, selectedElementId: null });
      }
    }
  } else {
    if (currentEditingId !== null) {
      useMotionGraphicStore.setState({ editingGraphicId: null, selectedElementId: null });
    }
  }

  // Also sync graphic data back to motionGraphicStore graphics Record (for Undo/Redo or project loads)
  const graphicsPatch: Record<string, MotionGraphic> = {};
  let changed = false;

  timelineState.clips.forEach((clip) => {
    if (clip.mediaType === 'motionGraphic' && clip.motionGraphicData) {
      const current = useMotionGraphicStore.getState().graphics[clip.id];
      if (!current || JSON.stringify(current) !== JSON.stringify(clip.motionGraphicData)) {
        graphicsPatch[clip.id] = clip.motionGraphicData;
        changed = true;
      }
    }
  });

  if (changed) {
    useMotionGraphicStore.setState((state) => ({
      graphics: {
        ...state.graphics,
        ...graphicsPatch,
      },
    }));
  }
});
