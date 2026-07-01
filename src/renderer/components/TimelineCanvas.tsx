import React, { useRef, useEffect, useState } from 'react';
import { useTimelineStore } from '../store/timelineStore';
import { Clip, Track } from '../../shared/types/timeline';
import { useMediaStore } from '../store/mediaStore';
import { toast } from 'sonner';
import { drawTimeline, RULER_HEIGHT, TRACK_HEIGHT, getTrackLayout, getTotalTracksHeight, getTrackIndexAtY } from '../utils/timelineRenderer';
import { hitTest } from '../utils/hitTest';
import { SnapEngine } from '../utils/snapEngine';
import { getClipDrift } from '../../shared/utils/timeline';
import { useTransitionStore } from '../store/transitionStore';
import { useLayoutStore } from '../store/layoutStore';
import { useMotionGraphicStore } from '../store/motionGraphicStore';
import TransitionPicker from './TransitionPicker';
import * as ContextMenu from '@radix-ui/react-context-menu';
import { XfadeTransition } from '../../shared/types/transition';
import {
  splitAtPlayhead,
  splitAtInOutPoints,
  rippleCut,
  extractClip,
  liftClip,
  duplicateClip,
  selectAllOnTrack,
  selectToEnd,
  flashAnimations,
  setOnFlashCallback,
  triggerFlash
} from '../utils/cutOperations';

export default function TimelineCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Store state
  const timeline = useTimelineStore((state) => state.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
  const clips = useTimelineStore((state) => state.clips);
  const pixelsPerFrame = useTimelineStore((state) => state.pixelsPerFrame);
  const setPixelsPerFrame = useTimelineStore((state) => state.setPixelsPerFrame);
  const scrollX = useTimelineStore((state) => state.scrollX);
  const setScrollX = useTimelineStore((state) => state.setScrollX);
  const scrollY = useTimelineStore((state) => state.scrollY);
  const setScrollY = useTimelineStore((state) => state.setScrollY);
  const playheadFrame = useTimelineStore((state) => state.playheadFrame);
  const setPlayheadFrame = useTimelineStore((state) => state.setPlayheadFrame);
  
  const selectedClipIds = useTimelineStore((state) => state.selectedClipIds);
  const setSelectedClipIds = useTimelineStore((state) => state.setSelectedClipIds);
  const snapTargetFrame = useTimelineStore((state) => state.snapTargetFrame);
  const setSnapTargetFrame = useTimelineStore((state) => state.setSnapTargetFrame);
  const snapEnabled = useTimelineStore((state) => state.snapEnabled);

  const tool = useTimelineStore((state) => state.tool);
  const splitClip = useTimelineStore((state) => state.splitClip);
  const updateClipProperty = useTimelineStore((state) => state.updateClipProperty);
  
  const pushUndoSnapshot = useTimelineStore((state) => state.pushUndoSnapshot);
  const undo = useTimelineStore((state) => state.undo);

  // New store actions and state for context menu & linked clips
  const moveClip = useTimelineStore((state) => state.moveClip);
  const trimClip = useTimelineStore((state) => state.trimClip);
  const linkClips = useTimelineStore((state) => state.linkClips);
  const unlinkClips = useTimelineStore((state) => state.unlinkClips);
  const syncClipsInGroup = useTimelineStore((state) => state.syncClipsInGroup);
  const closeGap = useTimelineStore((state) => state.closeGap);
  const copyClips = useTimelineStore((state) => state.copyClips);
  const pasteClips = useTimelineStore((state) => state.pasteClips);
  const cutClip = useTimelineStore((state) => state.cutClip);
  const setClipSpeed = useTimelineStore((state) => state.setClipSpeed);
  const clipboardClips = useTimelineStore((state) => state.clipboardClips);
  const removeClip = useTimelineStore((state) => state.removeClip);
  const rippleDelete = useTimelineStore((state) => state.rippleDelete);
  const dragKeyframe = useTimelineStore((state) => state.dragKeyframe);
  const addKeyframe = useTimelineStore((state) => state.addKeyframe);
  const removeKeyframe = useTimelineStore((state) => state.removeKeyframe);

  const waveformCache = useTimelineStore((state) => state.waveformCache);
  const thumbnailCache = useTimelineStore((state) => state.thumbnailCache);

  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [cursor, setCursor] = useState('default');
  const [dragOverTimeline, setDragOverTimeline] = useState(false);

  const transitions = useTransitionStore((state) => state.transitions);
  const [activePicker, setActivePicker] = useState<{
    transitionId?: string;
    betweenClipAId: string;
    betweenClipBId: string;
    trackId: string;
    x?: number;
    y?: number;
  } | null>(null);

  const addToast = useLayoutStore((s) => s.addToast);
  const [rawMouseX, setRawMouseX] = useState<number | null>(null);
  const [lastCut, setLastCut] = useState<{ frame: number; trackId: string } | null>(null);
  const [rightClickHit, setRightClickHit] = useState<{
    hit: any;
    clientX: number;
    clientY: number;
    clickedFrame: number;
  } | null>(null);

  const [flashTick, setFlashTick] = useState(0);
  const [razorHoverFrame, setRazorHoverFrame] = useState<number | null>(null);
  const [razorSnapActive, setRazorSnapActive] = useState<boolean>(false);
  const [razorHoveredClipId, setRazorHoveredClipId] = useState<string | null>(null);

  // Setup flash animation callback
  useEffect(() => {
    setOnFlashCallback(() => {
      setFlashTick((t) => t + 1);
    });
    return () => setOnFlashCallback(null);
  }, []);

  // requestAnimationFrame loop during active flash animations
  useEffect(() => {
    if (flashAnimations.size === 0) return;

    let active = true;
    const loop = () => {
      if (!active) return;
      
      let hasRunning = false;
      const now = performance.now();
      for (const [clipId, start] of flashAnimations.entries()) {
        if (now - start >= 200) {
          flashAnimations.delete(clipId);
        } else {
          hasRunning = true;
        }
      }
      
      setFlashTick((t) => t + 1);

      if (hasRunning) {
        requestAnimationFrame(loop);
      }
    };
    
    requestAnimationFrame(loop);
    return () => {
      active = false;
    };
  }, [flashTick]);

  // Drag state machine
  const [dragMode, setDragMode] = useState<'idle' | 'scrub' | 'move' | 'trimLeft' | 'trimRight' | 'fadeDrag' | 'volumeKeyframeDrag'>('idle');
  
  const dragInfo = useRef<any>(null);

  // ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setDimensions({ width, height });
      }
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Redraw canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || dimensions.width === 0 || dimensions.height === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = dimensions.width * dpr;
    canvas.height = dimensions.height * dpr;
    ctx.scale(dpr, dpr);

    drawTimeline({
      ctx,
      width: dimensions.width,
      height: dimensions.height,
      timeline,
      pixelsPerFrame,
      scrollX,
      scrollY,
      playheadFrame,
      selectedClipIds,
      fps: timeline.fps,
      snapTargetFrame,
      waveformCache,
      thumbnailCache,
      transitions,
      lastCutFrame: lastCut?.frame,
      lastCutTrackId: lastCut?.trackId,
    });

    // Razor tool hover feedback
    if (tool === 'razor' && rawMouseX !== null) {
      ctx.save();
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(rawMouseX, RULER_HEIGHT);
      ctx.lineTo(rawMouseX, dimensions.height);
      ctx.stroke();
      ctx.restore();
    }

    // Razor tool clip hover highlight
    if (tool === 'razor' && razorHoveredClipId !== null) {
      let hoveredClip: Clip | null = null;
      let hoveredTrackIndex = -1;
      for (let i = 0; i < timeline.tracks.length; i++) {
        const found = timeline.tracks[i].clips.find((c) => c.id === razorHoveredClipId);
        if (found) {
          hoveredClip = found;
          hoveredTrackIndex = i;
          break;
        }
      }

      if (hoveredClip && hoveredTrackIndex !== -1) {
        const layout = getTrackLayout(timeline.tracks, hoveredTrackIndex);
        const trackTop = layout.top - scrollY;
        const currentTrackHeight = layout.height;
        const clipLeft = (hoveredClip.startFrame - scrollX) * pixelsPerFrame;
        const clipWidth = hoveredClip.durationFrames * pixelsPerFrame;

        // Draw red tint overlay
        ctx.fillStyle = 'rgba(220, 38, 38, 0.15)'; // red-600 with 15% opacity
        ctx.fillRect(clipLeft, trackTop + 4, clipWidth, currentTrackHeight - 8);

        // Thin red border
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.8)';
        ctx.lineWidth = 1;
        ctx.strokeRect(clipLeft + 0.5, trackTop + 4.5, clipWidth - 1, currentTrackHeight - 9);
      }
    }
  }, [dimensions, timeline, pixelsPerFrame, scrollX, scrollY, playheadFrame, selectedClipIds, snapTargetFrame, waveformCache, thumbnailCache, transitions, flashTick, tool, razorHoverFrame, razorSnapActive, razorHoveredClipId, rawMouseX, lastCut]);

  // Escape and T keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dragMode !== 'idle') {
        e.preventDefault();
        undo();
        setDragMode('idle');
        setSnapTargetFrame(null);
        dragInfo.current = null;
        setCursor('default');
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        splitAtPlayhead();
      }
      if (e.key.toLowerCase() === 't') {
        if (selectedClipIds.length === 2) {
          const clipAId = selectedClipIds[0];
          const clipBId = selectedClipIds[1];
          let clipA: Clip | null = null;
          let clipB: Clip | null = null;
          let trackId = '';
          for (const track of timeline.tracks) {
            const foundA = track.clips.find((c) => c.id === clipAId);
            const foundB = track.clips.find((c) => c.id === clipBId);
            if (foundA && foundB) {
              trackId = track.id;
              [clipA, clipB] = foundA.startFrame <= foundB.startFrame ? [foundA, foundB] : [foundB, foundA];
              break;
            }
          }
          if (clipA && clipB) {
            const trans = transitions.find((t) => t.betweenClipA === clipA!.id && t.betweenClipB === clipB!.id);
            const isAdjacent = clipB.startFrame === clipA.startFrame + clipA.durationFrames;
            if (trans || isAdjacent) {
              e.preventDefault();
              setActivePicker({
                transitionId: trans?.id,
                betweenClipAId: clipA.id,
                betweenClipBId: clipB.id,
                trackId,
              });
            }
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dragMode, undo, setSnapTargetFrame, selectedClipIds, timeline.tracks, transitions]);

  // Pointer event down
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const hit = hitTest(x, y, timeline.tracks, pixelsPerFrame, scrollX, scrollY);
    if (hit.type === 'empty') return;

    // Resolve the track associated with the hit
    let hitTrack = null;
    if ('trackId' in hit) {
      hitTrack = timeline.tracks.find((t) => t.id === (hit as any).trackId);
    } else if (hit.type === 'transitionOverlap') {
      hitTrack = timeline.tracks.find((t) => t.clips.some((c) => c.id === hit.clipAId));
    }

    if (hit.type === 'transitionOverlap') {
      const trans = transitions.find((t) => t.betweenClipA === hit.clipAId && t.betweenClipB === hit.clipBId);
      let trackId = '';
      for (const track of timeline.tracks) {
        if (track.clips.some((c) => c.id === hit.clipAId)) {
          trackId = track.id;
          break;
        }
      }
      setActivePicker({
        transitionId: trans?.id,
        betweenClipAId: hit.clipAId,
        betweenClipBId: hit.clipBId,
        trackId,
        x: e.clientX,
        y: e.clientY,
      });
      return;
    }
    if (hit.type === 'transitionCut') {
      setActivePicker({
        betweenClipAId: hit.clipAId,
        betweenClipBId: hit.clipBId,
        trackId: hit.trackId,
        x: e.clientX,
        y: e.clientY,
      });
      return;
    }

    pushUndoSnapshot();
    const snapEngine = new SnapEngine();

    // 1. Ruler scrub
    if (hit.type === 'ruler') {
      setDragMode('scrub');
      const frame = Math.round(hit.frame);
      setPlayheadFrame(frame);
      setCursor('col-resize');
      dragInfo.current = {
        dragClipId: null,
        dragStartFrame: frame,
        originalStartFrames: {},
        originalStartFrame: 0,
        originalDuration: 0,
        snapEngine,
      };
      return;
    }

    const findClip = (clipId: string): Clip | null => {
      for (const t of timeline.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) return found;
      }
      return null;
    };

    const targetClip = ('clipId' in hit) ? findClip((hit as any).clipId) : null;
    if (!targetClip) {
      if (tool === 'pointer') {
        setSelectedClipIds([]);
      }
      undo();
      return;
    }

    // 2. Razor split
    if (tool === 'razor') {
      if (hitTrack?.locked) {
        undo();
        return;
      }
      const splitFrame = razorHoverFrame !== null ? razorHoverFrame : hit.frame;
      try {
        const result = splitClip(targetClip.id, splitFrame);
        if (result && result.length === 2) {
          triggerFlash(result[0].id);
          triggerFlash(result[1].id);

          // Flash cuttingClipId for 200ms
          const store = useTimelineStore.getState();
          store.setCuttingClipId(`${result[0].id},${result[1].id}`);
          setTimeout(() => {
            store.setCuttingClipId(null);
          }, 200);

          // White cut line indicator for 1 second
          setLastCut({ frame: splitFrame, trackId: hitTrack.id });
          setTimeout(() => {
            setLastCut(null);
          }, 1000);
        }
      } catch (err) {
        console.warn(`Failed to split clip ${targetClip.id} via razor tool:`, err);
      }
      setDragMode('idle');
      return;
    }

    // 3. Pointer tools
    if (tool === 'pointer') {
      const isSelected = selectedClipIds.includes(targetClip.id);
      let newSelection = [...selectedClipIds];

      if (e.shiftKey) {
        if (isSelected) {
          newSelection = newSelection.filter((id) => id !== targetClip.id);
        } else {
          newSelection.push(targetClip.id);
        }
        setSelectedClipIds(newSelection);
      } else {
        if (!isSelected) {
          setSelectedClipIds([targetClip.id]);
        }
      }

      // Check if it's Cmd/Ctrl + click on an audio clip body
      if ((e.metaKey || e.ctrlKey) && targetClip.mediaType === 'audio') {
        if (hitTrack?.locked) {
          undo();
          return;
        }
        const relFrame = Math.round(hit.frame - targetClip.startFrame);
        const clampedRelFrame = Math.max(0, Math.min(targetClip.durationFrames, relFrame));
        const trackIndex = timeline.tracks.findIndex((t) => t.id === hit.trackId);
        const trackTop = getTrackLayout(timeline.tracks, trackIndex).top - scrollY;
        const paddingY = 4;
        const clipY = trackTop + paddingY;
        const clipHeight = getTrackLayout(timeline.tracks, trackIndex).height - paddingY * 2;
        const pct = (clipY + clipHeight - y) / clipHeight;
        const value = Math.max(0, Math.min(2, pct * 2));

        // Add keyframe
        addKeyframe(targetClip.id, 'volumeTrack', clampedRelFrame, value);

        // Immediately find its index and start dragging
        const updatedClip = useTimelineStore.getState().clips.find((c) => c.id === targetClip.id);
        const keyframes = updatedClip?.volumeTrack?.keyframes || [];
        const newKfIndex = keyframes.findIndex((k) => k.frame === clampedRelFrame);

        if (newKfIndex !== -1) {
          setDragMode('volumeKeyframeDrag');
          setCursor('ns-resize');
          dragInfo.current = {
            dragClipId: targetClip.id,
            keyframeIndex: newKfIndex,
            originalFrame: clampedRelFrame,
            originalValue: value,
            dragStartFrame: Math.round(hit.frame),
            dragStartY: y,
            clipY,
            clipHeight,
            originalDuration: targetClip.durationFrames,
          };
        }
        return;
      }

      // Check volumeKeyframe hit
      if (hit.type === 'volumeKeyframe') {
        if (hitTrack?.locked) {
          undo();
          return;
        }
        const trackIndex = timeline.tracks.findIndex((t) => t.id === hit.trackId);
        const trackTop = getTrackLayout(timeline.tracks, trackIndex).top - scrollY;
        const paddingY = 4;
        const clipY = trackTop + paddingY;
        const clipHeight = getTrackLayout(timeline.tracks, trackIndex).height - paddingY * 2;
        const kf = targetClip.volumeTrack!.keyframes[hit.keyframeIndex];

        setDragMode('volumeKeyframeDrag');
        setCursor('ns-resize');
        dragInfo.current = {
          dragClipId: targetClip.id,
          keyframeIndex: hit.keyframeIndex,
          originalFrame: kf.frame,
          originalValue: kf.value,
          dragStartFrame: Math.round(hit.frame),
          dragStartY: y,
          clipY,
          clipHeight,
          originalDuration: targetClip.durationFrames,
        };
      }

      // Check fadeIn hit
      else if (hit.type === 'fadeIn') {
        if (hitTrack?.locked) {
          undo();
          return;
        }
        setDragMode('fadeDrag');
        setCursor('ew-resize');
        dragInfo.current = {
          dragClipId: targetClip.id,
          fadeEdge: 'in',
          originalFadeFrames: targetClip.fadeInFrames ?? 0,
          dragStartFrame: Math.round(hit.frame),
          originalDuration: targetClip.durationFrames,
        };
      }

      // Check fadeOut hit
      else if (hit.type === 'fadeOut') {
        if (hitTrack?.locked) {
          undo();
          return;
        }
        setDragMode('fadeDrag');
        setCursor('ew-resize');
        dragInfo.current = {
          dragClipId: targetClip.id,
          fadeEdge: 'out',
          originalFadeFrames: targetClip.fadeOutFrames ?? 0,
          dragStartFrame: Math.round(hit.frame),
          originalDuration: targetClip.durationFrames,
        };
      }

      // Clip move
      else if (hit.type === 'clipBody') {
        if (hitTrack?.locked) {
          undo();
          return;
        }
        setDragMode('move');
        setCursor('grabbing');
        
        const originalStartFrames: Record<string, number> = {};
        const currentSelectedIds = e.shiftKey
          ? (isSelected ? newSelection.filter((id) => id !== targetClip.id) : [...newSelection, targetClip.id])
          : [targetClip.id];
          
        const allMovingIds = new Set<string>(currentSelectedIds);
        currentSelectedIds.forEach((cid) => {
          const clip = clips.find((c) => c.id === cid);
          if (clip?.linkGroupId) {
            clips.forEach((other) => {
              if (other.linkGroupId === clip.linkGroupId) {
                allMovingIds.add(other.id);
              }
            });
          }
        });

        clips.forEach((c) => {
          if (allMovingIds.has(c.id)) {
            originalStartFrames[c.id] = c.startFrame;
          }
        });

        dragInfo.current = {
          dragClipId: targetClip.id,
          dragStartFrame: Math.round(hit.frame),
          originalStartFrames,
          originalStartFrame: targetClip.startFrame,
          originalDuration: targetClip.durationFrames,
          snapEngine,
        };
      }
      
      // Trim left
      else if (hit.type === 'clipTrimLeft') {
        if (hitTrack?.locked) {
          undo();
          return;
        }
        setDragMode('trimLeft');
        setCursor('ew-resize');
        dragInfo.current = {
          dragClipId: targetClip.id,
          dragStartFrame: Math.round(hit.frame),
          originalStartFrames: {},
          originalStartFrame: targetClip.startFrame,
          originalDuration: targetClip.durationFrames,
          snapEngine,
        };
      }
      
      // Trim right
      else if (hit.type === 'clipTrimRight') {
        if (hitTrack?.locked) {
          undo();
          return;
        }
        setDragMode('trimRight');
        setCursor('ew-resize');
        dragInfo.current = {
          dragClipId: targetClip.id,
          dragStartFrame: Math.round(hit.frame),
          originalStartFrames: {},
          originalStartFrame: targetClip.startFrame,
          originalDuration: targetClip.durationFrames,
          snapEngine,
        };
      }
    }
  };

  // Pointer move dragging loop
  useEffect(() => {
    if (dragMode === 'idle') return;

    const handleMouseMove = (e: MouseEvent) => {
      const canvas = canvasRef.current;
      const info = dragInfo.current;
      if (!canvas || !info) return;

      const rect = canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      
      const rawFrame = scrollX + mouseX / pixelsPerFrame;

      const excludeIds = dragMode === 'move' ? selectedClipIds : [info.dragClipId].filter(Boolean) as string[];
      const targets = snapEnabled ? SnapEngine.getSnapTargets(timeline.tracks, playheadFrame, excludeIds) : [];

      const { snappedFrame, isSnapped } = info.snapEngine.snap(rawFrame, targets, pixelsPerFrame);
      const targetFrame = Math.round(snappedFrame);

      setSnapTargetFrame(isSnapped ? targetFrame : null);

      if (dragMode === 'scrub') {
        setPlayheadFrame(targetFrame);
      }
      
      else if (dragMode === 'move') {
        const delta = Math.round(targetFrame - info.dragStartFrame);
        const mainClip = clips.find((c) => c.id === info.dragClipId);
        
        if (mainClip?.linkGroupId) {
          try {
            moveClip(info.dragClipId!, info.originalStartFrame + delta);
          } catch (err) {
            // Ignore overlap errors during interactive dragging
          }
        } else {
          Object.entries(info.originalStartFrames).forEach(([clipId, origStart]) => {
            const newStart = Math.max(0, origStart + delta);
            try {
              updateClipProperty(clipId, 'startFrame', newStart);
            } catch (err) {
              // Ignore overlap errors during interactive dragging
            }
          });
        }
      }
      
      else if (dragMode === 'trimLeft') {
        try {
          trimClip(info.dragClipId!, 'start', targetFrame);
        } catch (err) {
          // Ignore overlap errors during interactive dragging
        }
      }
      
      else if (dragMode === 'trimRight') {
        try {
          trimClip(info.dragClipId!, 'end', targetFrame);
        } catch (err) {
          // Ignore overlap errors during interactive dragging
        }
      }

      else if (dragMode === 'fadeDrag') {
        const delta = Math.round(targetFrame - info.dragStartFrame);
        let newFade = info.originalFadeFrames;
        if (info.fadeEdge === 'in') {
          newFade = info.originalFadeFrames + delta;
        } else {
          newFade = info.originalFadeFrames - delta;
        }
        newFade = Math.max(0, Math.min(Math.floor(info.originalDuration / 2), newFade));
        updateClipProperty(info.dragClipId, info.fadeEdge === 'in' ? 'fadeInFrames' : 'fadeOutFrames', newFade);
      }
      
      else if (dragMode === 'volumeKeyframeDrag') {
        const deltaFrame = Math.round(targetFrame - info.dragStartFrame);
        const newFrame = Math.max(0, Math.min(info.originalDuration, info.originalFrame + deltaFrame));

        const rect = canvas.getBoundingClientRect();
        const mouseY = e.clientY - rect.top;
        const pct = (info.clipY + info.clipHeight - mouseY) / info.clipHeight;
        const newValue = Math.max(0, Math.min(2, pct * 2));

        const newIndex = dragKeyframe(info.dragClipId, 'volumeTrack', info.keyframeIndex, newFrame, newValue);
        info.keyframeIndex = newIndex;
      }
    };

    const handleMouseUp = () => {
      setDragMode('idle');
      setSnapTargetFrame(null);
      dragInfo.current = null;
      setCursor('default');
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragMode, pixelsPerFrame, scrollX, selectedClipIds, timeline.tracks, playheadFrame, setPlayheadFrame, updateClipProperty, setSnapTargetFrame, clips, moveClip, trimClip, dragKeyframe]);

  // Hover cursor feedback
  const handleMouseMoveHover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragMode !== 'idle') return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    setRawMouseX(x);

    const hit = hitTest(x, y, timeline.tracks, pixelsPerFrame, scrollX, scrollY);

    if (tool === 'razor') {
      if (y < RULER_HEIGHT) {
        setCursor('col-resize');
        setRazorHoverFrame(null);
        setRazorSnapActive(false);
        setRazorHoveredClipId(null);
      } else {
        setCursor("url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' style='font-size:16px'><text y='16'>✂</text></svg>\") 8 8, crosshair");
        
        const rawFrame = scrollX + x / pixelsPerFrame;

        const snapEngine = new SnapEngine();
        const targets = snapEnabled ? SnapEngine.getSnapTargets(timeline.tracks, playheadFrame) : [];
        const { snappedFrame, isSnapped } = snapEngine.snap(rawFrame, targets, pixelsPerFrame);

        setRazorHoverFrame(snappedFrame);
        setRazorSnapActive(isSnapped);

        if (hit.type === 'clipBody') {
          setRazorHoveredClipId(hit.clipId);
        } else {
          setRazorHoveredClipId(null);
        }
      }
      return;
    } else {
      setRazorHoverFrame(null);
      setRazorSnapActive(false);
      setRazorHoveredClipId(null);
    }

    if (hit.type === 'clipTrimLeft' || hit.type === 'clipTrimRight' || hit.type === 'fadeIn' || hit.type === 'fadeOut') {
      setCursor('ew-resize');
    } else if (hit.type === 'volumeKeyframe') {
      setCursor('ns-resize');
    } else if (hit.type === 'clipBody') {
      setCursor(tool === 'pointer' ? 'grab' : 'crosshair');
    } else if (hit.type === 'ruler') {
      setCursor('col-resize');
    } else {
      setCursor('default');
    }
  };

  // Wheel events (Scroll/Zoom)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleNativeWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const zoomFactor = e.deltaY < 0 ? 1.15 : 0.85;
        setPixelsPerFrame(pixelsPerFrame * zoomFactor);
      } else {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
          const dx = e.shiftKey ? e.deltaY : e.deltaX;
          const newScrollX = scrollX + Math.round(dx / pixelsPerFrame / 1.5);
          setScrollX(newScrollX);
        } else {
          const newScrollY = scrollY + Math.round(e.deltaY / 2);
          const totalHeight = getTotalTracksHeight(timeline.tracks);
          const maxScrollY = Math.max(0, totalHeight - (dimensions.height - RULER_HEIGHT));
          setScrollY(Math.min(maxScrollY, newScrollY));
        }
      }
    };

    canvas.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleNativeWheel);
    };
  }, [pixelsPerFrame, scrollX, scrollY, dimensions.height, timeline.tracks.length]);

  // Lazy load waveforms and thumbnails for clips in the visible scroll viewport
  useEffect(() => {
    if (dimensions.width === 0) return;

    const startFrame = scrollX;
    const endFrame = scrollX + dimensions.width / pixelsPerFrame;

    const mediaAssets = useMediaStore.getState().assets;
    const generateWaveform = useTimelineStore.getState().generateWaveformForClip;
    const generateThumbnails = useTimelineStore.getState().generateThumbnailsForClip;

    const loadingWaveforms = useTimelineStore.getState().loadingWaveforms;
    const loadingThumbnails = useTimelineStore.getState().loadingThumbnails;

    clips.forEach((clip) => {
      const clipStart = clip.startFrame;
      const clipEnd = clip.startFrame + clip.durationFrames;
      const isVisible = clipStart < endFrame && clipEnd > startFrame;

      if (!isVisible) return;

      const clipName = clip.name || clip.mediaRef;
      const asset = mediaAssets.find((a) => a.name === clipName || a.id === clip.mediaRef);
      const filePath = asset ? asset.path : clipName;

      if (clip.mediaType === 'audio') {
        if (!waveformCache[clip.id] && !loadingWaveforms[clip.id]) {
          generateWaveform(clip.id, filePath);
        }
      } else if (clip.mediaType === 'video') {
        // Find visible frames for thumbnails (spaced every 64px)
        const stepFrames = 64 / pixelsPerFrame;
        const visibleFrameNumbers: number[] = [];

        for (let f = clip.startFrame; f < clipEnd; f += stepFrames) {
          if (f >= startFrame && f <= endFrame) {
            const roundedF = Math.round(f);
            const isCached = thumbnailCache[clip.id]?.[roundedF];
            const isLoading = loadingThumbnails[clip.id]?.[roundedF];
            
            if (!isCached && !isLoading) {
              visibleFrameNumbers.push(roundedF);
            }
          }
        }

        if (visibleFrameNumbers.length > 0) {
          generateThumbnails(clip.id, filePath, visibleFrameNumbers);
        }
      }
    });
  }, [clips, scrollX, pixelsPerFrame, dimensions.width, waveformCache, thumbnailCache]);

  const findAdjacentClipBefore = (clipId: string): Clip | undefined => {
    const track = timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
    if (!track) return undefined;
    const clip = track.clips.find((c) => c.id === clipId);
    if (!clip) return undefined;
    return track.clips.find((c) => c.startFrame + c.durationFrames === clip.startFrame);
  };

  const findAdjacentClipAfter = (clipId: string): Clip | undefined => {
    const track = timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
    if (!track) return undefined;
    const clip = track.clips.find((c) => c.id === clipId);
    if (!clip) return undefined;
    return track.clips.find((c) => c.startFrame === clip.startFrame + clip.durationFrames);
  };

  const handleAddTransition = (type: any, clipAId: string, clipBId: string, trackId: string) => {
    const store = useTimelineStore.getState();
    const transStore = useTransitionStore.getState();
    const clipA = store.clips.find((c) => c.id === clipAId);
    const clipB = store.clips.find((c) => c.id === clipBId);
    if (!clipA || !clipB) return;

    const fps = store.fps || 30;
    const maxFrames = Math.min(clipA.durationFrames, clipB.durationFrames) / 2;
    const durationFrames = Math.min(Math.round(0.5 * fps), maxFrames);

    transStore.addTransition({
      id: `trans-${Math.random().toString(36).substring(2, 9)}`,
      type,
      durationFrames,
      betweenClipA: clipAId,
      betweenClipB: clipBId,
      trackId,
      easing: 'linear',
    });
    addToast(`Added transition: ${type}`, 'success');
  };

  const handleImportClipFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      const paths = files.map((file: any) => file.path || file.name);
      
      const importAssets = useMediaStore.getState().importAssets;
      await importAssets(paths);

      if (rightClickHit) {
        const hit = rightClickHit.hit;
        let targetTrackId = hit.type === 'trackEmpty' ? hit.trackId : undefined;
        if (!targetTrackId && (hit.type === 'empty' || hit.type === 'trackEmpty')) {
          const firstTrack = timeline.tracks[0];
          if (firstTrack) targetTrackId = firstTrack.id;
        }

        if (targetTrackId) {
          const startFrame = Math.round(rightClickHit.clickedFrame);
          const assets = useMediaStore.getState().assets;
          const importedAssets = assets.filter(asset => paths.includes(asset.path));
          
          if (importedAssets.length > 0) {
            const asset = importedAssets[0];
            const duration = asset.duration || 5;
            const fps = timeline.fps || 30;
            const durationFrames = Math.round(duration * fps) || 150;
            
            const newClip: Clip = {
              id: `clip-${Math.random().toString(36).substring(2, 9)}`,
              name: asset.name,
              mediaRef: asset.id,
              mediaType: asset.mediaType,
              startFrame,
              durationFrames,
              trimStartFrame: 0,
              speed: 1.0,
              opacity: 1.0,
              volume: 1.0,
              fadeInFrames: 0,
              fadeOutFrames: 0,
              transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
              crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
            };

            useTimelineStore.getState().addClip(targetTrackId, newClip);
            addToast(`Imported and added clip "${asset.name}"`, 'success');
          }
        }
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const hit = hitTest(x, y, timeline.tracks, pixelsPerFrame, scrollX, scrollY);
    if (hit && 'clipId' in hit) {
      const targetClipId = (hit as any).clipId;
      const targetClip = clips.find((c) => c.id === targetClipId);
      if (targetClip && targetClip.mediaType === 'motionGraphic') {
        useMotionGraphicStore.getState().setEditingGraphicId(targetClip.id);
        setSelectedClipIds([targetClip.id]);
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const hit = hitTest(x, y, timeline.tracks, pixelsPerFrame, scrollX, scrollY);
    const clickedFrame = scrollX + x / pixelsPerFrame;

    if (hit.type === 'ruler') {
      // Do not open context menu on ruler
      e.stopPropagation();
      e.preventDefault();
      return;
    }

    e.preventDefault();

    // Map transitionCut to a clip hit on clipAId
    let targetHit = hit;
    if (hit.type === 'transitionCut') {
      targetHit = {
        type: 'clipBody',
        clipId: hit.clipAId,
        trackId: hit.trackId,
        frame: hit.frame
      };
    }

    if (targetHit.type.startsWith('clip') || targetHit.type === 'fadeIn' || targetHit.type === 'fadeOut' || targetHit.type === 'volumeKeyframe') {
      const clipId = (targetHit as any).clipId;
      if (!selectedClipIds.includes(clipId)) {
        setSelectedClipIds([clipId]);
      }
    }

    setRightClickHit({
      hit: targetHit,
      clientX: e.clientX,
      clientY: e.clientY,
      clickedFrame,
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    try {
      const rawData = e.dataTransfer.getData('text/plain');
      if (!rawData) return;
      const data = JSON.parse(rawData);
      if (data.mediaRef) {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        const dropFrame = Math.max(0, Math.round(scrollX + x / pixelsPerFrame));
        const trackIndex = getTrackIndexAtY(timeline.tracks, y, scrollY);

        if (trackIndex >= 0 && trackIndex < timeline.tracks.length) {
          const track = timeline.tracks[trackIndex];

          // Find the asset in mediaStore to get duration
          const asset = useMediaStore.getState().assets.find((a) => a.id === data.mediaRef);
          const duration = asset ? asset.duration : 5; // fallback 5s
          const fps = timeline.fps || 30;
          const durationFrames = Math.round(duration * fps) || 150;
          const name = asset ? asset.name : 'Dropped Clip';

          const newClip: Clip = {
            id: `clip-${Math.random().toString(36).substring(2, 9)}`,
            name,
            mediaRef: data.mediaRef,
            mediaType: data.type || 'video',
            startFrame: dropFrame,
            durationFrames,
            trimStartFrame: 0,
            speed: 1.0,
            opacity: 1.0,
            volume: 1.0,
            fadeInFrames: 0,
            fadeOutFrames: 0,
            transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
            crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
          };

          useTimelineStore.getState().addClip(track.id, newClip);
          console.log(`Dropped clip ${newClip.name} onto track ${track.name} at frame ${dropFrame}`);
        }
      }
    } catch (err) {
      console.error('Error handling timeline drop:', err);
    }
  };

  const isClipHit = rightClickHit && [
    'clipBody',
    'clipTrimLeft',
    'clipTrimRight',
    'fadeIn',
    'fadeOut',
    'volumeKeyframe'
  ].includes(rightClickHit.hit.type);

  const isTransitionOverlapHit = rightClickHit && rightClickHit.hit.type === 'transitionOverlap';
  const isTrackEmptyHit = rightClickHit && rightClickHit.hit.type === 'trackEmpty';

  const clipId = isClipHit ? (rightClickHit.hit as any).clipId : undefined;
  const trackId = isClipHit
    ? (rightClickHit.hit as any).trackId
    : isTrackEmptyHit
      ? (rightClickHit.hit as any).trackId
      : undefined;

  const clip = isClipHit ? clips.find((c) => c.id === clipId) : undefined;

  const TRANSITION_PRESETS = [
    { type: 'dissolve', label: 'Dissolve' },
    { type: 'fadeblack', label: 'Fade to Black' },
    { type: 'fadewhite', label: 'Fade to White' },
    { type: 'wiperight', label: 'Wipe' },
    { type: 'slideleft', label: 'Slide' },
    { type: 'fade', label: 'Xfade' },
  ] as const;

  return (
    <div
      ref={containerRef}
      className="flex-1 h-full bg-[#111113] overflow-hidden relative transition-all"
      style={{
        outline: dragOverTimeline ? '2px solid #3b82f6' : 'none',
        outlineOffset: '-2px',
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes('Files')) {
          e.dataTransfer.dropEffect = 'copy';
          setDragOverTimeline(true);
        }
      }}
      onDragLeave={() => setDragOverTimeline(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setDragOverTimeline(false);

        const files = Array.from(e.dataTransfer.files).filter((f) =>
          f.type.startsWith('video/') || f.type.startsWith('audio/') || f.type.startsWith('image/')
        );
        if (!files.length) return;

        // Get file paths (Electron gives real paths on drop)
        const filePaths = files.map((f: any) => f.path || f.name).filter(Boolean);
        if (!filePaths.length) {
          console.warn('No file paths available from drop');
          return;
        }

        // Import and place at drop position
        if (!canvasRef.current) return;
        const dropFrame = Math.round(
          (e.clientX - canvasRef.current.getBoundingClientRect().left) / pixelsPerFrame + scrollX
        );

        for (const filePath of filePaths) {
          try {
            let asset;
            if (window.api && typeof window.api.projectImportMedia === 'function') {
              const result = await window.api.projectImportMedia([filePath]);
              if (!result?.[0]) continue;
              asset = result[0];
            } else {
              // Browser dev mode: use mediaStore.importAssets which handles blob: URLs
              await useMediaStore.getState().importAssets([filePath]);
              const allAssets = useMediaStore.getState().assets;
              asset = allAssets[allAssets.length - 1] as any;
              if (!asset) continue;
            }

            // Find or create a track
            const timeline = useTimelineStore.getState().timeline;
            const targetTrack = (timeline?.tracks ?? []).find((t) =>
              t.type === (asset.mediaType === 'audio' ? 'audio' : 'video') && !t.hidden
            );
            
            let trackId = targetTrack?.id;
            if (!trackId) {
              if (window.api && typeof window.api.addTrack === 'function') {
                const newTrack = await window.api.addTrack(asset.mediaType === 'audio' ? 'audio' : 'video');
                trackId = newTrack.id;
              } else {
                const newTrackId = `track-${Math.random().toString(36).substring(2, 9)}`;
                const newTrack: Track = {
                  id: newTrackId,
                  name: asset.mediaType === 'audio' ? 'Audio 1' : 'Video 1',
                  type: asset.mediaType === 'audio' ? 'audio' : 'video',
                  muted: false,
                  hidden: false,
                  syncLocked: false,
                  locked: false,
                  clips: [],
                };
                useTimelineStore.setState((state) => ({
                  timeline: {
                    ...state.timeline,
                    tracks: [...state.timeline.tracks, newTrack],
                  },
                }));
                trackId = newTrackId;
              }
            }

            // Add to timeline at drop position
            if (trackId) {
              useTimelineStore.getState().addClip(trackId, {
                id: crypto.randomUUID ? crypto.randomUUID() : `clip-${Math.random().toString(36).substring(2, 9)}`,
                name: asset.name,
                mediaRef: asset.id,
                mediaType: asset.mediaType,
                startFrame: Math.max(0, dropFrame),
                durationFrames: asset.fps
                  ? Math.round(asset.duration * asset.fps)
                  : Math.round(asset.duration * (timeline?.fps ?? 30)),
                trimStartFrame: 0,
                speed: 1,
                transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
                crop: { x: 0, y: 0, width: 1, height: 1 },
                opacity: 1,
                volume: 1,
                fadeInFrames: 0,
                fadeOutFrames: 0,
              });
            }
            toast.success(`Imported and added clip "${asset.name}"`);
          } catch (err: any) {
            console.error('Failed to import dropped media:', err);
            toast.error('Failed to import dropped media: ' + (err.message || String(err)));
          }
        }
      }}
    >
      {dragOverTimeline && (
        <div
          className="absolute inset-0 pointer-events-none z-50 transition-all"
          style={{ backgroundColor: 'rgba(59,130,246,0.08)' }}
        />
      )}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImportClipFileChange}
        multiple
        className="hidden"
      />

      <ContextMenu.Root onOpenChange={(open) => { if (!open) setRightClickHit(null); }}>
        <ContextMenu.Trigger asChild>
          <canvas
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMoveHover}
            onMouseLeave={() => {
              setRazorHoverFrame(null);
              setRazorSnapActive(false);
              setRazorHoveredClipId(null);
              setRawMouseX(null);
            }}
            onContextMenu={handleContextMenu}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onDoubleClick={handleDoubleClick}
            style={{ width: '100%', height: '100%', display: 'block', cursor }}
          />
        </ContextMenu.Trigger>

        <ContextMenu.Portal>
          <ContextMenu.Content className="bg-zinc-950/95 border border-zinc-800 rounded-md p-1.5 shadow-2xl text-zinc-100 z-50 text-xs backdrop-blur-md w-52 select-none">
            {/* Delete Keyframe option */}
            {rightClickHit && rightClickHit.hit.type === 'volumeKeyframe' && (
              <>
                <ContextMenu.Item
                  onSelect={() => {
                    const hit = rightClickHit.hit as any;
                    removeKeyframe(hit.clipId, 'volumeTrack', hit.keyframeIndex);
                  }}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full text-red-400 hover:text-red-300"
                >
                  Delete Keyframe
                </ContextMenu.Item>
                <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />
              </>
            )}

            {/* 1. CLIP HIT */}
            {isClipHit && clipId && (
              <>
                <ContextMenu.Label className="text-[10px] text-zinc-500 px-2.5 py-1 font-semibold uppercase tracking-wider">
                  Editing
                </ContextMenu.Label>

                <ContextMenu.Item
                  onSelect={() => {
                    const store = useTimelineStore.getState();
                    try {
                      const result = store.splitClip(clipId, playheadFrame);
                      if (result && result.length === 2) {
                        store.setCuttingClipId(`${result[0].id},${result[1].id}`);
                        setTimeout(() => store.setCuttingClipId(null), 200);
                        setLastCut({ frame: playheadFrame, trackId: trackId! });
                        setTimeout(() => setLastCut(null), 1000);
                      }
                    } catch (e) {
                      console.warn('Split at playhead failed:', e);
                    }
                  }}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full"
                >
                  <span>Split at Playhead</span>
                  <span className="text-zinc-500 text-[10px]">Cmd+B</span>
                </ContextMenu.Item>

                <ContextMenu.Item
                  onSelect={() => duplicateClip(clipId)}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  <span>Duplicate</span>
                </ContextMenu.Item>

                <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />

                <ContextMenu.Item
                  onSelect={() => rippleDelete(clipId)}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full text-orange-400 hover:text-orange-300"
                >
                  <span>Ripple Delete</span>
                  <span className="text-zinc-500 text-[10px]">Shift+Del</span>
                </ContextMenu.Item>

                <ContextMenu.Item
                  onSelect={() => extractClip(clipId)}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  <span>Extract Clip</span>
                </ContextMenu.Item>

                <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />

                {/* Speed Submenu */}
                <ContextMenu.Sub>
                  <ContextMenu.SubTrigger className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full">
                    <span>Speed</span>
                    <span className="text-zinc-500 text-[10px]">▶</span>
                  </ContextMenu.SubTrigger>
                  <ContextMenu.Portal>
                    <ContextMenu.SubContent className="bg-zinc-950/95 border border-zinc-800 rounded-md p-1.5 shadow-2xl text-zinc-100 z-50 text-xs backdrop-blur-md w-36 select-none">
                      {[0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((speed) => (
                        <ContextMenu.CheckboxItem
                          key={speed}
                          checked={clip?.speed === speed}
                          onCheckedChange={() => setClipSpeed(clipId, speed)}
                          className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full"
                        >
                          <span>{speed}x</span>
                          {clip?.speed === speed && <span className="text-blue-400">✓</span>}
                        </ContextMenu.CheckboxItem>
                      ))}
                      <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />
                      <ContextMenu.Item
                        onSelect={() => {
                          const currentSpeed = clip?.speed || 1.0;
                          const val = prompt('Enter speed (e.g. 1.25):', currentSpeed.toString());
                          if (val) {
                            const speed = parseFloat(val);
                            if (!isNaN(speed) && speed > 0) {
                              setClipSpeed(clipId, speed);
                            }
                          }
                        }}
                        className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                      >
                        Custom...
                      </ContextMenu.Item>
                    </ContextMenu.SubContent>
                  </ContextMenu.Portal>
                </ContextMenu.Sub>

                <ContextMenu.Item
                  onSelect={() => addToast('Reverse speed functionality is coming soon!', 'info')}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  <span>Reverse</span>
                </ContextMenu.Item>

                <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />

                <ContextMenu.Item
                  onSelect={() => cutClip(clipId)}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full"
                >
                  <span>Cut</span>
                  <span className="text-zinc-500 text-[10px]">Ctrl+X</span>
                </ContextMenu.Item>

                <ContextMenu.Item
                  onSelect={() => copyClips()}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full"
                >
                  <span>Copy</span>
                  <span className="text-zinc-500 text-[10px]">Ctrl+C</span>
                </ContextMenu.Item>

                <ContextMenu.Item
                  disabled={!clipboardClips || clipboardClips.length === 0}
                  onSelect={() => pasteClips()}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full disabled:text-zinc-600 disabled:hover:bg-transparent disabled:hover:text-zinc-600 disabled:cursor-not-allowed"
                >
                  <span>Paste</span>
                  <span className="text-zinc-500 text-[10px]">Ctrl+V</span>
                </ContextMenu.Item>

                <ContextMenu.Item
                  onSelect={() => removeClip(clipId)}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full text-red-400 hover:text-red-300"
                >
                  <span>Delete</span>
                  <span className="text-zinc-500 text-[10px]">Del</span>
                </ContextMenu.Item>

                <ContextMenu.Item
                  onSelect={() => rippleCut(clipId)}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  <span>Ripple Cut</span>
                </ContextMenu.Item>

                {/* original AI Effects Submenu */}
                <ContextMenu.Sub>
                  <ContextMenu.SubTrigger className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full text-blue-400 hover:text-blue-300">
                    <span>✦ AI Effects</span>
                    <span className="text-zinc-500 text-[10px]">▶</span>
                  </ContextMenu.SubTrigger>
                  <ContextMenu.Portal>
                    <ContextMenu.SubContent className="bg-zinc-950/95 border border-zinc-800 rounded-md p-1.5 shadow-2xl text-zinc-100 z-50 text-xs backdrop-blur-md w-44 select-none">
                      <ContextMenu.Item
                        onSelect={async () => {
                          const c = clips.find((cl) => cl.id === clipId);
                          if (!c) return;
                          try {
                            const resolved = await (window as any).api.resolveMediaPath(c.mediaRef);
                            if (!resolved) return;
                            const res = await (window as any).api.effectsFaceZoom({ inputPath: resolved });
                            if (res?.jobId) {
                              const result = await (window as any).api.awaitJob(res.jobId);
                              if (result?.outputPath) {
                                await (window as any).api.importMedia([result.outputPath]);
                              }
                            }
                          } catch (e) { console.error('Face zoom failed', e); }
                        }}
                        className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                      >
                        Auto Face Zoom
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={async () => {
                          const c = clips.find((cl) => cl.id === clipId);
                          if (!c) return;
                          try {
                            const resolved = await (window as any).api.resolveMediaPath(c.mediaRef);
                            if (!resolved) return;
                            const res = await (window as any).api.effectsRemoveSilence({ inputPath: resolved });
                            if (res?.jobId) {
                              const result = await (window as any).api.awaitJob(res.jobId);
                              if (result?.outputPath) {
                                await (window as any).api.importMedia([result.outputPath]);
                              }
                            }
                          } catch (e) { console.error('Remove silence failed', e); }
                        }}
                        className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                      >
                        Remove Silence
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={async () => {
                          const c = clips.find((cl) => cl.id === clipId);
                          if (!c) return;
                          try {
                            const resolved = await (window as any).api.resolveMediaPath(c.mediaRef);
                            if (!resolved) return;
                            const res = await (window as any).api.effectsDenoise({ inputPath: resolved });
                            if (res?.jobId) {
                              const result = await (window as any).api.awaitJob(res.jobId);
                              if (result?.outputPath) {
                                await (window as any).api.importMedia([result.outputPath]);
                              }
                            }
                          } catch (e) { console.error('Denoise failed', e); }
                        }}
                        className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                      >
                        Denoise Audio
                      </ContextMenu.Item>
                      <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />
                      <ContextMenu.Item
                        onSelect={async () => {
                          const c = clips.find((cl) => cl.id === clipId);
                          if (!c) return;
                          try {
                            const resolved = await (window as any).api.resolveMediaPath(c.mediaRef);
                            if (!resolved) return;
                            const res = await (window as any).api.effectsSmartReframe({ inputPath: resolved, targetAspect: '9:16' });
                            if (res?.jobId) {
                              const result = await (window as any).api.awaitJob(res.jobId);
                              if (result?.outputPath) {
                                await (window as any).api.importMedia([result.outputPath]);
                              }
                            }
                          } catch (e) { console.error('Reframe failed', e); }
                        }}
                        className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                      >
                        Reframe to 9:16
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={async () => {
                          const c = clips.find((cl) => cl.id === clipId);
                          if (!c) return;
                          try {
                            const resolved = await (window as any).api.resolveMediaPath(c.mediaRef);
                            if (!resolved) return;
                            const res = await (window as any).api.effectsSmartReframe({ inputPath: resolved, targetAspect: '1:1' });
                            if (res?.jobId) {
                              const result = await (window as any).api.awaitJob(res.jobId);
                              if (result?.outputPath) {
                                await (window as any).api.importMedia([result.outputPath]);
                              }
                            }
                          } catch (e) { console.error('Reframe failed', e); }
                        }}
                        className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                      >
                        Reframe to 1:1
                      </ContextMenu.Item>
                    </ContextMenu.SubContent>
                  </ContextMenu.Portal>
                </ContextMenu.Sub>

                <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />

                {/* Transition Before / After Submenus */}
                {(() => {
                  const adjacentBefore = findAdjacentClipBefore(clipId);
                  const adjacentAfter = findAdjacentClipAfter(clipId);

                  return (
                    <>
                      <ContextMenu.Sub>
                        <ContextMenu.SubTrigger
                          disabled={!adjacentBefore}
                          className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full disabled:text-zinc-600 disabled:hover:bg-transparent disabled:hover:text-zinc-600 disabled:cursor-not-allowed"
                        >
                          <span>Add Transition Before</span>
                          <span className="text-zinc-500 text-[10px]">▶</span>
                        </ContextMenu.SubTrigger>
                        <ContextMenu.Portal>
                          <ContextMenu.SubContent className="bg-zinc-950/95 border border-zinc-800 rounded-md p-1.5 shadow-2xl text-zinc-100 z-50 text-xs backdrop-blur-md w-36 select-none">
                            {TRANSITION_PRESETS.map((t) => (
                              <ContextMenu.Item
                                key={t.type}
                                onSelect={() => handleAddTransition(t.type, adjacentBefore!.id, clipId, trackId!)}
                                className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                              >
                                {t.label}
                              </ContextMenu.Item>
                            ))}
                          </ContextMenu.SubContent>
                        </ContextMenu.Portal>
                      </ContextMenu.Sub>

                      <ContextMenu.Sub>
                        <ContextMenu.SubTrigger
                          disabled={!adjacentAfter}
                          className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex justify-between items-center w-full disabled:text-zinc-600 disabled:hover:bg-transparent disabled:hover:text-zinc-600 disabled:cursor-not-allowed"
                        >
                          <span>Add Transition After</span>
                          <span className="text-zinc-500 text-[10px]">▶</span>
                        </ContextMenu.SubTrigger>
                        <ContextMenu.Portal>
                          <ContextMenu.SubContent className="bg-zinc-950/95 border border-zinc-800 rounded-md p-1.5 shadow-2xl text-zinc-100 z-50 text-xs backdrop-blur-md w-36 select-none">
                            {TRANSITION_PRESETS.map((t) => (
                              <ContextMenu.Item
                                key={t.type}
                                onSelect={() => handleAddTransition(t.type, clipId, adjacentAfter!.id, trackId!)}
                                className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                              >
                                {t.label}
                              </ContextMenu.Item>
                            ))}
                          </ContextMenu.SubContent>
                        </ContextMenu.Portal>
                      </ContextMenu.Sub>
                    </>
                  );
                })()}

                <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />

                {/* Link / Unlink */}
                {selectedClipIds.length > 1 && (
                  <ContextMenu.Item
                    onSelect={() => linkClips(selectedClipIds)}
                    className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                  >
                    Link Selected Clips
                  </ContextMenu.Item>
                )}
                {clip?.linkGroupId && (
                  <>
                    <ContextMenu.Item
                      onSelect={() => unlinkClips([clipId])}
                      className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                    >
                      Unlink Group
                    </ContextMenu.Item>
                    {(() => {
                      const drift = getClipDrift(clip, timeline);
                      if (drift !== 0) {
                        return (
                          <ContextMenu.Item
                            onSelect={() => syncClipsInGroup(clipId)}
                            className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full text-indigo-400 hover:text-indigo-300"
                          >
                            Sync to Linked Clip
                          </ContextMenu.Item>
                        );
                      }
                      return null;
                    })()}
                  </>
                )}

                <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />

                <ContextMenu.Item
                  onSelect={() => selectAllOnTrack(clipId)}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  Select All on Track
                </ContextMenu.Item>

                <ContextMenu.Item
                  onSelect={() => selectToEnd(clipId)}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  Select to End
                </ContextMenu.Item>

                <ContextMenu.Separator className="h-px bg-zinc-800 my-1" />

                <ContextMenu.Item
                  onSelect={() => {
                    setSelectedClipIds([clipId]);
                  }}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  Clip Properties...
                </ContextMenu.Item>
              </>
            )}

            {/* 2. EMPTY TRACK SPACE HIT */}
            {(isTrackEmptyHit || (rightClickHit && rightClickHit.hit.type === 'empty')) && (
              <>
                <ContextMenu.Item
                  onSelect={() => {
                    fileInputRef.current?.click();
                  }}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  Add Clip Here
                </ContextMenu.Item>

                {(() => {
                  let isGap = false;
                  let targetTrackId = trackId;
                  
                  if (!targetTrackId && rightClickHit && rightClickHit.hit.type === 'empty') {
                    const firstTrack = timeline.tracks[0];
                    if (firstTrack) targetTrackId = firstTrack.id;
                  }

                  if (targetTrackId) {
                    const track = timeline.tracks.find((t) => t.id === targetTrackId);
                    if (track) {
                      const sortedClips = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
                      const clickedFrame = rightClickHit!.clickedFrame;
                      if (sortedClips.length > 0) {
                        if (sortedClips[0].startFrame > 0 && clickedFrame >= 0 && clickedFrame < sortedClips[0].startFrame) {
                          isGap = true;
                        } else {
                          for (let i = 0; i < sortedClips.length - 1; i++) {
                            const endA = sortedClips[i].startFrame + sortedClips[i].durationFrames;
                            const startB = sortedClips[i + 1].startFrame;
                            if (endA < startB && clickedFrame >= endA && clickedFrame < startB) {
                              isGap = true;
                              break;
                            }
                          }
                        }
                      }
                    }
                  }

                  return (
                    <ContextMenu.Item
                      disabled={!isGap}
                      onSelect={() => {
                        if (targetTrackId && rightClickHit) {
                          closeGap(targetTrackId, Math.round(rightClickHit.clickedFrame));
                        }
                      }}
                      className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full disabled:text-zinc-600 disabled:hover:bg-transparent disabled:hover:text-zinc-600 disabled:cursor-not-allowed"
                    >
                      Close Gap
                    </ContextMenu.Item>
                  );
                })()}

                <ContextMenu.Item
                  disabled={!clipboardClips || clipboardClips.length === 0}
                  onSelect={() => {
                    if (rightClickHit) {
                      setPlayheadFrame(Math.round(rightClickHit.clickedFrame));
                      pasteClips();
                    }
                  }}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full disabled:text-zinc-600 disabled:hover:bg-transparent disabled:hover:text-zinc-600 disabled:cursor-not-allowed"
                >
                  Paste
                </ContextMenu.Item>
              </>
            )}

            {/* 3. TRANSITION OVERLAP HIT */}
            {isTransitionOverlapHit && (
              <>
                <ContextMenu.Item
                  onSelect={() => {
                    const hit = rightClickHit!.hit as any;
                    const trans = transitions.find((t) => t.betweenClipA === hit.clipAId && t.betweenClipB === hit.clipBId);
                    let trackId = '';
                    for (const track of timeline.tracks) {
                      if (track.clips.some((c) => c.id === hit.clipAId)) {
                        trackId = track.id;
                        break;
                      }
                    }
                    setActivePicker({
                      transitionId: trans?.id,
                      betweenClipAId: hit.clipAId,
                      betweenClipBId: hit.clipBId,
                      trackId,
                      x: rightClickHit!.clientX,
                      y: rightClickHit!.clientY,
                    });
                  }}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full"
                >
                  Edit Transition
                </ContextMenu.Item>

                <ContextMenu.Item
                  onSelect={() => {
                    const hit = rightClickHit!.hit as any;
                    const trans = transitions.find((t) => t.betweenClipA === hit.clipAId && t.betweenClipB === hit.clipBId);
                    if (trans) {
                      useTransitionStore.getState().removeTransition(trans.id);
                    }
                  }}
                  className="hover:bg-zinc-800 hover:text-white px-2.5 py-1.5 rounded cursor-pointer outline-none flex items-center w-full text-red-400 hover:text-red-300"
                >
                  Remove Transition
                </ContextMenu.Item>
              </>
            )}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>

      {activePicker && (
        <TransitionPicker
          transitionId={activePicker.transitionId}
          betweenClipAId={activePicker.betweenClipAId}
          betweenClipBId={activePicker.betweenClipBId}
          trackId={activePicker.trackId}
          x={activePicker.x}
          y={activePicker.y}
          onClose={() => setActivePicker(null)}
        />
      )}
    </div>
  );
}
