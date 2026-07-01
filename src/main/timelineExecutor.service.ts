import { BrowserWindow } from 'electron';
import { randomUUID as uuid } from 'crypto';
import * as path from 'path';
import * as fs from 'fs';
import { Timeline, Track, Clip } from '../shared/types/timeline';
import { Transition } from '../shared/types/transition';
import { MediaManifest } from './projectStore.service';
import { search } from './mediaIndex.service';
import { EDIT_ACTIONS } from './services/director.service';
import { probeVideo } from './services/ffmpeg.service';

// ── State ──────────────────────────────────────────────────────────────────

let _timeline: Timeline = {
  id: uuid(),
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
    },
  ],
};

let _transitions: Transition[] = [];
let _manifest: MediaManifest = { assets: {} };
let _projectDir: string | null = null;
let _mainWindow: BrowserWindow | null = null;

interface HistorySnapshot {
  timeline: Timeline;
  transitions: Transition[];
}

let _undoStack: HistorySnapshot[] = [];
let _redoStack: HistorySnapshot[] = [];

export function pushUndo() {
  _undoStack.push(structuredClone({
    timeline: _timeline,
    transitions: _transitions
  }));
  if (_undoStack.length > 50) {
    _undoStack.shift();
  }
  _redoStack.length = 0;
}

export function undo() {
  const prev = _undoStack.pop();
  if (!prev) return;
  _redoStack.push(structuredClone({
    timeline: _timeline,
    transitions: _transitions
  }));
  _timeline = prev.timeline;
  _transitions = prev.transitions;
  broadcast();
}

export function redo() {
  const next = _redoStack.pop();
  if (!next) return;
  _undoStack.push(structuredClone({
    timeline: _timeline,
    transitions: _transitions
  }));
  _timeline = next.timeline;
  _transitions = next.transitions;
  broadcast();
}

// ── Setup ──────────────────────────────────────────────────────────────────

export function setMainWindow(win: BrowserWindow) {
  _mainWindow = win;
}

// ── Broadcast ─────────────────────────────────────────────────────────────

function broadcast() {
  if (!_mainWindow || _mainWindow.isDestroyed()) return;
  _mainWindow.webContents.send('timeline:updated', {
    timeline: _timeline,
    transitions: _transitions,
  });
}

// ── Read / Write manifest & project dir ────────────────────────────────────

export function getMediaManifest(): MediaManifest {
  return _manifest;
}

export function setMediaManifest(manifest: MediaManifest): void {
  _manifest = manifest;
}

export function getProjectDir(): string | null {
  return _projectDir;
}

export function setProjectDir(dir: string | null): void {
  _projectDir = dir;
}

// ── Read ───────────────────────────────────────────────────────────────────

export function getTimeline(): Timeline {
  return _timeline;
}

export function getTransitions(): Transition[] {
  return _transitions;
}

// ── Timeline mutations ─────────────────────────────────────────────────────

export function setTimeline(t: Timeline, opts?: { silent?: boolean }) {
  _timeline = { ...t };
  if ((t as any).transitions) {
    _transitions = [...(t as any).transitions];
    delete (t as any).transitions;
  }
  if (!opts?.silent) {
    broadcast();
  }
}

export function addTrack(type: 'video' | 'audio', name?: string): Track {
  pushUndo();
  const track: Track = {
    id: uuid(),
    name: name ?? (type === 'video' ? `Video ${_timeline.tracks.filter(t => t.type === 'video').length + 1}` : `Audio ${_timeline.tracks.filter(t => t.type === 'audio').length + 1}`),
    type,
    clips: [],
    muted: false,
    hidden: false,
    solo: false,
    locked: false,
    syncLocked: false,
    collapsed: false,
    trackOpacity: 1,
    blendMode: 'normal',
    color: type === 'video' ? '#6366f1' : '#10b981',
  };
  _timeline = { ..._timeline, tracks: [..._timeline.tracks, track] };
  broadcast();
  return track;
}

export function removeTrack(trackId: string) {
  pushUndo();
  _timeline = { ..._timeline, tracks: _timeline.tracks.filter(t => t.id !== trackId) };
  broadcast();
}

export function reorderTrack(trackId: string, newIndex: number) {
  pushUndo();
  const tracks = [..._timeline.tracks];
  const idx = tracks.findIndex(t => t.id === trackId);
  if (idx !== -1) {
    const [track] = tracks.splice(idx, 1);
    tracks.splice(newIndex, 0, track);
    _timeline = { ..._timeline, tracks };
    broadcast();
  }
}

export function groupSelectedTracks(trackIds: string[]) {
  pushUndo();
  const folderTrackId = `track-group-${uuid()}`;
  const validIds = trackIds.filter(id => _timeline.tracks.some(t => t.id === id));
  
  const folderTrack: Track = {
    id: folderTrackId,
    name: 'Track Group',
    type: 'video',
    muted: false,
    hidden: false,
    syncLocked: false,
    locked: false,
    clips: [],
    isGroup: true,
    groupedTrackIds: validIds,
  };

  const tracks = _timeline.tracks.filter(t => !validIds.includes(t.id));
  const firstIdx = _timeline.tracks.findIndex(t => validIds.includes(t.id));
  const newTracks = [...tracks];
  newTracks.splice(firstIdx === -1 ? 0 : firstIdx, 0, folderTrack);

  _timeline = { ..._timeline, tracks: newTracks };
  broadcast();
}

export function addClip(trackId: string, clipData: Partial<Clip>): Clip {
  pushUndo();
  const track = _timeline.tracks.find((t) => t.id === trackId);
  if (!track) throw new Error(`Track with ID ${trackId} not found`);
  
  const start = clipData.startFrame ?? 0;
  const duration = clipData.durationFrames ?? 150;
  if (hasOverlap(track, start, duration)) {
    throw new Error(`Overlap detected on track ${track.name} at frame ${start}`);
  }

  const clip: Clip = {
    id: uuid(),
    mediaRef: '',
    mediaType: 'video',
    startFrame: 0,
    durationFrames: 150,
    trimStartFrame: 0,
    speed: 1,
    opacity: 1,
    volume: 1,
    fadeInFrames: 0,
    fadeOutFrames: 0,
    transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
    crop: { x: 0, y: 0, width: 1, height: 1 },
    ...clipData,
  };

  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t =>
      t.id === trackId
        ? { ...t, clips: [...t.clips, clip].sort((a, b) => a.startFrame - b.startFrame) }
        : t
    ),
  };
  broadcast();
  return clip;
}

export function removeClip(clipId: string) {
  pushUndo();
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => ({
      ...t,
      clips: t.clips.filter(c => c.id !== clipId),
    })),
  };
  broadcast();
}

export function moveClip(clipId: string, newStartFrame: number, newTrackId?: string) {
  pushUndo();
  const timeline = _timeline;
  let mainClip: Clip | null = null;
  let mainTrackId = '';
  for (const t of timeline.tracks) {
    const found = t.clips.find((c) => c.id === clipId);
    if (found) {
      mainClip = found;
      mainTrackId = t.id;
      break;
    }
  }
  if (!mainClip) throw new Error(`Clip with ID ${clipId} not found`);

  const targetTrackId = newTrackId || mainTrackId;
  const delta = newStartFrame - mainClip.startFrame;

  const movingClips: { clip: Clip; currentTrackId: string; targetTrackId: string; targetStartFrame: number }[] = [];
  const linkGroupId = mainClip.linkGroupId;

  if (linkGroupId) {
    for (const t of timeline.tracks) {
      for (const c of t.clips) {
        if (c.linkGroupId === linkGroupId) {
          movingClips.push({
            clip: c,
            currentTrackId: t.id,
            targetTrackId: c.id === clipId ? targetTrackId : t.id,
            targetStartFrame: c.startFrame + delta,
          });
        }
      }
    }
  } else {
    movingClips.push({
      clip: mainClip,
      currentTrackId: mainTrackId,
      targetTrackId,
      targetStartFrame: newStartFrame,
    });
  }

  const movingClipIds = new Set(movingClips.map((mc) => mc.clip.id));
  for (const mc of movingClips) {
    const targetTrack = timeline.tracks.find((t) => t.id === mc.targetTrackId);
    if (!targetTrack) throw new Error(`Target track ${mc.targetTrackId} not found`);

    const end = mc.targetStartFrame + mc.clip.durationFrames;
    for (const other of targetTrack.clips) {
      if (movingClipIds.has(other.id)) continue;
      const otherEnd = other.startFrame + other.durationFrames;
      if (mc.targetStartFrame < otherEnd && end > other.startFrame) {
        throw new Error(`Overlap detected on track ${targetTrack.name} at frame ${mc.targetStartFrame}`);
      }
    }
  }

  let updatedTracks = timeline.tracks.map((t) => ({
    ...t,
    clips: t.clips.filter((c) => !movingClipIds.has(c.id)),
  }));

  updatedTracks = updatedTracks.map((t) => {
    const clipsToAdd = movingClips
      .filter((mc) => mc.targetTrackId === t.id)
      .map((mc) => ({
        ...mc.clip,
        startFrame: mc.targetStartFrame,
      }));
    return {
      ...t,
      clips: [...t.clips, ...clipsToAdd].sort((a, b) => a.startFrame - b.startFrame),
    };
  });

  _timeline = {
    ..._timeline,
    tracks: updatedTracks,
  };
  broadcast();
}

export function trimClip(clipId: string, edge: 'start' | 'end', newFrame: number) {
  pushUndo();
  let targetClip: Clip | null = null;
  let parentTrack: Track | null = null;
  for (const t of _timeline.tracks) {
    const found = t.clips.find((c) => c.id === clipId);
    if (found) {
      targetClip = found;
      parentTrack = t;
      break;
    }
  }
  if (!targetClip || !parentTrack) throw new Error(`Clip ${clipId} not found`);

  let proposedStart = targetClip.startFrame;
  let proposedDuration = targetClip.durationFrames;

  if (edge === 'start') {
    const delta = newFrame - targetClip.startFrame;
    proposedStart = newFrame;
    proposedDuration = targetClip.durationFrames - delta;
  } else {
    proposedDuration = newFrame - targetClip.startFrame;
  }

  if (hasOverlap(parentTrack, proposedStart, proposedDuration, clipId)) {
    throw new Error(`Trim causes overlap at frame ${proposedStart}`);
  }

  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => ({
      ...t,
      clips: t.clips.map(c => {
        if (c.id !== clipId) return c;
        if (edge === 'start') {
          const delta = newFrame - c.startFrame;
          return {
            ...c,
            startFrame: newFrame,
            trimStartFrame: c.trimStartFrame + delta,
            durationFrames: c.durationFrames - delta,
          };
        } else {
          return { ...c, durationFrames: newFrame - c.startFrame };
        }
      }),
    })),
  };
  broadcast();
}

export function splitClip(clipId: string, atFrame: number): [Clip, Clip] {
  pushUndo();
  let targetClip: Clip | null = null;
  let parentTrack: Track | null = null;
  for (const t of _timeline.tracks) {
    const found = t.clips.find((c) => c.id === clipId);
    if (found) {
      targetClip = found;
      parentTrack = t;
      break;
    }
  }
  if (!targetClip || !parentTrack) throw new Error(`Clip ${clipId} not found`);

  if (atFrame <= targetClip.startFrame || atFrame >= targetClip.startFrame + targetClip.durationFrames) {
    throw new Error(`Split frame ${atFrame} is out of bounds for clip [${targetClip.startFrame}, ${targetClip.startFrame + targetClip.durationFrames}]`);
  }

  const duration1 = atFrame - targetClip.startFrame;
  const duration2 = (targetClip.startFrame + targetClip.durationFrames) - atFrame;

  const clip1: Clip = {
    ...targetClip,
    durationFrames: duration1,
  };

  const clip2: Clip = {
    ...targetClip,
    id: uuid(),
    startFrame: atFrame,
    durationFrames: duration2,
    trimStartFrame: targetClip.trimStartFrame + duration1 * targetClip.speed,
    name: targetClip.name ? `${targetClip.name} (Part 2)` : undefined,
  };

  const localSplitFrame = atFrame - targetClip.startFrame;
  const splitTrack = <T>(track: any, isSecondPart: boolean): any => {
    if (!track || !track.keyframes) return undefined;
    const keyframes = track.keyframes.map((k: any) => ({ ...k }));
    if (isSecondPart) {
      return {
        keyframes: keyframes
          .filter((k: any) => k.frame >= localSplitFrame)
          .map((k: any) => ({ ...k, frame: k.frame - localSplitFrame })),
      };
    } else {
      return {
        keyframes: keyframes.filter((k: any) => k.frame < localSplitFrame),
      };
    }
  };

  if (targetClip.opacityTrack) {
    clip1.opacityTrack = splitTrack(targetClip.opacityTrack, false);
    clip2.opacityTrack = splitTrack(targetClip.opacityTrack, true);
  }
  if (targetClip.positionTrack) {
    clip1.positionTrack = splitTrack(targetClip.positionTrack, false);
    clip2.positionTrack = splitTrack(targetClip.positionTrack, true);
  }
  if (targetClip.scaleTrack) {
    clip1.scaleTrack = splitTrack(targetClip.scaleTrack, false);
    clip2.scaleTrack = splitTrack(targetClip.scaleTrack, true);
  }
  if (targetClip.rotationTrack) {
    clip1.rotationTrack = splitTrack(targetClip.rotationTrack, false);
    clip2.rotationTrack = splitTrack(targetClip.rotationTrack, true);
  }
  if (targetClip.volumeTrack) {
    clip1.volumeTrack = splitTrack(targetClip.volumeTrack, false);
    clip2.volumeTrack = splitTrack(targetClip.volumeTrack, true);
  }

  const newTracks = _timeline.tracks.map((t) => {
    if (t.id === parentTrack!.id) {
      const idx = t.clips.findIndex((c) => c.id === clipId);
      const updatedClips = [...t.clips];
      updatedClips.splice(idx, 1, clip1, clip2);
      return { ...t, clips: updatedClips };
    }
    return t;
  });

  _timeline = {
    ..._timeline,
    tracks: newTracks,
  };
  broadcast();

  return [clip1, clip2];
}

export function rippleDelete(clipId: string) {
  pushUndo();
  let mainClip: Clip | null = null;
  for (const t of _timeline.tracks) {
    const found = t.clips.find((c) => c.id === clipId);
    if (found) {
      mainClip = found;
      break;
    }
  }
  if (!mainClip) return;

  const linkGroupId = mainClip.linkGroupId;
  const clipsToDelete: Clip[] = [];
  if (linkGroupId) {
    _timeline.tracks.flatMap((t) => t.clips).forEach((c) => {
      if (c.linkGroupId === linkGroupId) {
        clipsToDelete.push(c);
      }
    });
  } else {
    clipsToDelete.push(mainClip);
  }

  const clipIdsToDelete = new Set(clipsToDelete.map((c) => c.id));

  const newTracks = _timeline.tracks.map((track) => {
    const deletedClipOnTrack = track.clips.find((c) => clipIdsToDelete.has(c.id));
    const isSyncLocked = track.syncLocked;

    let filteredClips = track.clips.filter((c) => !clipIdsToDelete.has(c.id));

    if (deletedClipOnTrack) {
      const start = deletedClipOnTrack.startFrame;
      const duration = deletedClipOnTrack.durationFrames;
      filteredClips = filteredClips.map((c) => {
        if (c.startFrame >= start) {
          return {
            ...c,
            startFrame: Math.max(0, c.startFrame - duration),
          };
        }
        return c;
      });
    } else if (isSyncLocked) {
      const start = mainClip!.startFrame;
      const duration = mainClip!.durationFrames;
      filteredClips = filteredClips.map((c) => {
        if (c.startFrame >= start) {
          return {
            ...c,
            startFrame: Math.max(0, c.startFrame - duration),
          };
        }
        return c;
      });
    }

    return {
      ...track,
      clips: filteredClips,
    };
  });

  _timeline = {
    ..._timeline,
    tracks: newTracks,
  };
  broadcast();
}

export function setClipProperty(clipId: string, property: string, value: unknown) {
  pushUndo();
  let isDurationOrStartFrameChange = false;
  if (property === 'startFrame' || property === 'durationFrames') {
    isDurationOrStartFrameChange = true;
  }

  if (isDurationOrStartFrameChange) {
    let targetClip: Clip | null = null;
    let parentTrack: Track | null = null;
    for (const t of _timeline.tracks) {
      const found = t.clips.find((c) => c.id === clipId);
      if (found) {
        targetClip = found;
        parentTrack = t;
        break;
      }
    }
    if (targetClip && parentTrack) {
      const proposedStart = property === 'startFrame' ? (value as number) : targetClip.startFrame;
      const proposedDuration = property === 'durationFrames' ? (value as number) : targetClip.durationFrames;
      if (hasOverlap(parentTrack, proposedStart, proposedDuration, clipId)) {
        throw new Error(`Property update causes overlap at frame ${proposedStart}`);
      }
    }
  }

  const newTracks = _timeline.tracks.map((t) => ({
    ...t,
    clips: t.clips.map((c) => {
      if (c.id !== clipId) return c;
      const updated = { ...c } as any;
      if (property.includes('.')) {
        const parts = property.split('.');
        let current = updated;
        for (let i = 0; i < parts.length - 1; i++) {
          current[parts[i]] = { ...current[parts[i]] };
          current = current[parts[i]];
        }
        current[parts[parts.length - 1]] = value;
      } else {
        updated[property] = value;
      }
      return updated;
    }),
  }));

  _timeline = {
    ..._timeline,
    tracks: newTracks,
  };
  broadcast();
}

export function setTrackProperty(trackId: string, property: string, value: unknown) {
  pushUndo();
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t =>
      t.id === trackId ? { ...t, [property]: value } : t
    ),
  };
  broadcast();
}

export function addTransition(t: Transition) {
  pushUndo();
  _transitions = [..._transitions.filter(x => !(x.betweenClipA === t.betweenClipA && x.betweenClipB === t.betweenClipB)), t];
  broadcast();
}

export function removeTransition(transitionId: string) {
  pushUndo();
  _transitions = _transitions.filter(t => t.id !== transitionId);
  broadcast();
}

export function addKeyframe(clipId: string, property: string, frame: number, value: any, interpolation: 'linear' | 'hold' | 'smooth' = 'linear') {
  pushUndo();
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(track => ({
      ...track,
      clips: track.clips.map(clip => {
        if (clip.id !== clipId) return clip;
        const trackName = `${property}Track`;
        let kTrack = (clip as any)[trackName];
        if (!kTrack) {
          kTrack = { keyframes: [] };
        } else {
          kTrack = { keyframes: [...kTrack.keyframes] };
        }
        const existingIdx = kTrack.keyframes.findIndex((k: any) => k.frame === frame);
        const newKf = { frame, value, interpolation };
        if (existingIdx >= 0) {
          kTrack.keyframes[existingIdx] = newKf;
        } else {
          kTrack.keyframes.push(newKf);
          kTrack.keyframes.sort((a: any, b: any) => a.frame - b.frame);
        }
        return { ...clip, [trackName]: kTrack };
      })
    }))
  };
  broadcast();
}

export function removeKeyframe(clipId: string, property: string, frameIndex: number) {
  pushUndo();
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(track => ({
      ...track,
      clips: track.clips.map(clip => {
        if (clip.id !== clipId) return clip;
        const trackName = `${property}Track`;
        const kTrack = (clip as any)[trackName];
        if (kTrack && kTrack.keyframes[frameIndex]) {
          const keyframes = [...kTrack.keyframes];
          keyframes.splice(frameIndex, 1);
          return { ...clip, [trackName]: { keyframes } };
        }
        return clip;
      })
    }))
  };
  broadcast();
}

export function addOverlay(clipId: string, overlayData: any) {
  pushUndo();
  const overlayId = `overlay-${Math.random().toString(36).substring(2, 9)}`;
  const newOverlay = {
    id: overlayId,
    enabled: true,
    opacity: 1.0,
    ...overlayData,
  };
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => ({
      ...t,
      clips: t.clips.map(c => {
        if (c.id !== clipId) return c;
        const overlays = [...(c.overlays || []), newOverlay];
        return { ...c, overlays };
      })
    }))
  };
  broadcast();
  return newOverlay;
}

export function removeOverlay(clipId: string, overlayId: string) {
  pushUndo();
  _timeline = {
    ..._timeline,
    tracks: _timeline.tracks.map(t => ({
      ...t,
      clips: t.clips.map(c => {
        if (c.id !== clipId) return c;
        const overlays = (c.overlays || []).filter(o => o.id !== overlayId);
        return { ...c, overlays };
      })
    }))
  };
  broadcast();
}

// ── Helpers ────────────────────────────────────────────────────────────────

function hasOverlap(
  track: { clips: { id: string; startFrame: number; durationFrames: number }[] },
  startFrame: number,
  durationFrames: number,
  excludeClipId: string | null = null
): boolean {
  const end = startFrame + durationFrames;
  for (const clip of track.clips) {
    if (clip.id === excludeClipId) continue;
    const clipEnd = clip.startFrame + clip.durationFrames;
    if (startFrame < clipEnd && end > clip.startFrame) {
      return true;
    }
  }
  return false;
}

function parseTimeToFrames(timeStr: string, fps: number): number {
  const parts = timeStr.split(':').map(Number);
  let seconds = 0;
  if (parts.length === 3) {
    seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 2) {
    seconds = parts[0] * 60 + parts[1];
  } else if (parts.length === 1) {
    seconds = parts[0];
  }
  return Math.round(seconds * fps);
}

function findTrackByClipId(clipId: string): Track | undefined {
  return _timeline.tracks.find(t => t.clips.some(c => c.id === clipId));
}

export function findClipById(timeline: Timeline, clipId: string): { clip: Clip; track: Track } | null {
  for (const track of timeline.tracks) {
    const clip = track.clips.find(c => c.id === clipId);
    if (clip) return { clip, track };
  }
  return null;
}

export function findMostRecentOrLongestClip(timeline: Timeline): Clip | null {
  let bestClip: Clip | null = null;
  let maxDuration = -1;

  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.mediaType === 'video') {
        if (clip.durationFrames > maxDuration) {
          maxDuration = clip.durationFrames;
          bestClip = clip;
        } else if (clip.durationFrames === maxDuration && bestClip) {
          if (clip.startFrame > bestClip.startFrame) {
            bestClip = clip;
          }
        }
      }
    }
  }

  if (!bestClip) {
    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        if (clip.durationFrames > maxDuration) {
          maxDuration = clip.durationFrames;
          bestClip = clip;
        } else if (clip.durationFrames === maxDuration && bestClip) {
          if (clip.startFrame > bestClip.startFrame) {
            bestClip = clip;
          }
        }
      }
    }
  }

  return bestClip;
}

// ── Shared Audio/Video file import helpers ─────────────────────────────────

export async function addClipFromFile(
  filePath: string,
  atTime: number,
  durationSeconds: number
): Promise<Clip> {
  const fps = _timeline.fps || 30;
  const startFrame = Math.round(atTime * fps);
  const durationFrames = Math.round(durationSeconds * fps);
  const assetName = path.basename(filePath);

  let assetId = '';
  for (const [id, a] of Object.entries(_manifest.assets)) {
    if (a.source.type === 'external' && a.source.absolutePath === filePath) {
      assetId = id;
      break;
    }
  }

  if (!assetId) {
    assetId = `asset-${Math.random().toString(36).substring(2, 9)}`;
    let width = 1920;
    let height = 1080;
    let duration = durationSeconds;
    try {
      const info = await probeVideo(filePath);
      width = info.width || 1920;
      height = info.height || 1080;
      duration = info.duration || durationSeconds;
    } catch (e) {
      console.error('[addClipFromFile] Failed to probe video, using defaults:', e);
    }

    _manifest.assets[assetId] = {
      source: { type: 'external', absolutePath: filePath },
      name: assetName,
      mediaType: 'video',
      sourceWidth: width,
      sourceHeight: height,
      duration,
      fps,
    };
  }

  let track = _timeline.tracks.find((t) => t.type === 'video');
  if (!track) {
    track = addTrack('video', 'Video 1');
  }

  const clip: Clip = {
    id: uuid(),
    name: assetName,
    mediaRef: assetId,
    mediaType: 'video',
    startFrame,
    durationFrames,
    trimStartFrame: 0,
    speed: 1.0,
    opacity: 1.0,
    volume: 1.0,
    fadeInFrames: 0,
    fadeOutFrames: 0,
    transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
    crop: { x: 0, y: 0, width: 1, height: 1 },
  };

  return addClip(track.id, clip);
}

export async function addAudioClipFromFile(
  filePath: string,
  atTime: number,
  options: { volume?: number; fadeInFrames?: number; fadeOutFrames?: number } = {}
): Promise<Clip> {
  const fps = _timeline.fps || 30;
  const startFrame = Math.round(atTime * fps);
  const assetName = path.basename(filePath);

  let assetId = '';
  for (const [id, a] of Object.entries(_manifest.assets)) {
    if (a.source.type === 'external' && a.source.absolutePath === filePath) {
      assetId = id;
      break;
    }
  }

  let duration = 30;
  if (!assetId) {
    assetId = `asset-${Math.random().toString(36).substring(2, 9)}`;
    try {
      const info = await probeVideo(filePath);
      duration = info.duration || 30;
    } catch (e) {
      console.error('[addAudioClipFromFile] Failed to probe audio, using defaults:', e);
    }

    _manifest.assets[assetId] = {
      source: { type: 'external', absolutePath: filePath },
      name: assetName,
      mediaType: 'audio',
      sourceWidth: 0,
      sourceHeight: 0,
      duration,
      fps,
    };
  }

  const durationFrames = Math.round(duration * fps);

  let track = _timeline.tracks.find((t) => t.type === 'audio');
  if (!track) {
    track = addTrack('audio', 'Audio 1');
  }

  const clip: Clip = {
    id: uuid(),
    name: assetName,
    mediaRef: assetId,
    mediaType: 'audio',
    startFrame,
    durationFrames,
    trimStartFrame: 0,
    speed: 1.0,
    opacity: 1.0,
    volume: options.volume ?? 1.0,
    fadeInFrames: options.fadeInFrames ?? 0,
    fadeOutFrames: options.fadeOutFrames ?? 0,
    transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
    crop: { x: 0, y: 0, width: 1, height: 1 },
  };

  return addClip(track.id, clip);
}

// ── Search Media Wrapper ───────────────────────────────────────────────────

export async function searchMedia(query: string, mode: 'visual' | 'transcript' | 'both'): Promise<any[]> {
  return search(query, mode);
}

// ── Legacy Agent Mock Steps Executor ────────────────────────────────────────

export async function executeMockStep(step: { type: string; description: string }): Promise<any> {
  const fps = _timeline.fps || 30;
  const desc = step.description;

  console.log(`Executing mock step of type ${step.type}: "${desc}"`);

  switch (step.type) {
    case 'ADD_CAPTION': {
      const textMatch = desc.match(/'([^']+)'/);
      const timeMatches = desc.match(/(\d{2}):(\d{2})/g);

      if (!textMatch || !timeMatches || timeMatches.length < 2) {
        throw new Error(`Could not parse ADD_CAPTION details from: ${desc}`);
      }

      const text = textMatch[1];
      const startFrame = parseTimeToFrames(timeMatches[0], fps);
      const endFrame = parseTimeToFrames(timeMatches[1], fps);
      const duration = endFrame - startFrame;

      let subTrack = _timeline.tracks.find((t) => t.name === 'Subtitles');
      if (!subTrack) {
        subTrack = addTrack('video', 'Subtitles');
      }

      const clip: Clip = {
        id: `clip-${Math.random().toString(36).substring(2, 9)}`,
        name: 'Caption',
        mediaRef: 'text-asset',
        mediaType: 'text',
        startFrame,
        durationFrames: duration,
        trimStartFrame: 0,
        speed: 1.0,
        opacity: 1.0,
        volume: 1.0,
        fadeInFrames: 0,
        fadeOutFrames: 0,
        transform: { centerX: 0.5, centerY: 0.85, width: 0.8, height: 0.15, rotation: 0 },
        crop: { x: 0, y: 0, width: 1, height: 1 },
        textContent: text,
        textStyle: {
          fontFamily: 'Arial',
          fontSize: 48,
          color: '#FFFFFF',
          alignment: 'center',
          bold: true,
          italic: false,
        },
      };

      return addClip(subTrack.id, clip);
    }

    case 'CUT': {
      const timeMatches = desc.match(/(\d{2}):(\d{2})/g);
      if (!timeMatches || timeMatches.length < 2) {
        throw new Error(`Could not parse CUT times from: ${desc}`);
      }

      const startFrame = parseTimeToFrames(timeMatches[0], fps);
      const endFrame = parseTimeToFrames(timeMatches[1], fps);

      let clipToDeleteId: string | null = null;
      for (const t of _timeline.tracks) {
        const trackMentioned = desc.includes(t.name) || desc.includes(t.id);
        if (desc.includes('on') && !trackMentioned) continue;

        for (const c of t.clips) {
          const cEnd = c.startFrame + c.durationFrames;
          if (c.startFrame <= startFrame && cEnd >= endFrame) {
            if (c.startFrame < startFrame) {
              const splitResult = splitClip(c.id, startFrame);
              if (splitResult) {
                const [left, right] = splitResult;
                if (right.startFrame < endFrame && right.startFrame + right.durationFrames > endFrame) {
                  const subSplit = splitClip(right.id, endFrame);
                  if (subSplit) {
                    const [rLeft, rRight] = subSplit;
                    clipToDeleteId = rLeft.id;
                  }
                } else {
                  clipToDeleteId = right.id;
                }
              }
            } else {
              if (c.startFrame + c.durationFrames > endFrame) {
                const splitResult = splitClip(c.id, endFrame);
                if (splitResult) {
                  const [left, right] = splitResult;
                  clipToDeleteId = left.id;
                }
              } else {
                clipToDeleteId = c.id;
              }
            }
            break;
          }
        }
        if (clipToDeleteId) break;
      }

      if (clipToDeleteId) {
        rippleDelete(clipToDeleteId);
        return { success: true, deletedClipId: clipToDeleteId };
      } else {
        console.warn('No clip found covering the cut range.');
        return { success: false, reason: 'No clip found in range' };
      }
    }

    case 'ADD_ZOOM': {
      const scaleMatch = desc.match(/(\d+\.?\d*)x/);
      const timeMatch = desc.match(/(\d{2}):(\d{2})/);

      if (!scaleMatch || !timeMatch) {
        throw new Error(`Could not parse ADD_ZOOM details from: ${desc}`);
      }

      const scale = parseFloat(scaleMatch[1]);
      const targetFrame = parseTimeToFrames(timeMatch[0], fps);

      let targetClip: Clip | null = null;
      for (const t of _timeline.tracks) {
        const trackMentioned = desc.includes(t.name) || desc.includes(t.id);
        if (desc.includes('on') && !trackMentioned) continue;

        for (const c of t.clips) {
          if (targetFrame >= c.startFrame && targetFrame <= c.startFrame + c.durationFrames) {
            targetClip = c;
            break;
          }
        }
        if (targetClip) break;
      }

      if (targetClip) {
        const newW = Math.min(1.0, targetClip.transform.width * scale);
        const newH = Math.min(1.0, targetClip.transform.height * scale);
        setClipProperty(targetClip.id, 'transform.width', newW);
        setClipProperty(targetClip.id, 'transform.height', newH);
        return { success: true, clipId: targetClip.id };
      } else {
        throw new Error(`No clip found at frame ${targetFrame} to apply zoom.`);
      }
    }

    case 'ADD_BROLL': {
      const assetMatch = desc.match(/asset\s+([a-zA-Z0-9_\.-]+)/);
      const timeMatches = desc.match(/(\d{2}):(\d{2})/g);

      if (!assetMatch || !timeMatches || timeMatches.length < 2) {
        throw new Error(`Could not parse ADD_BROLL details from: ${desc}`);
      }

      const assetName = assetMatch[1];
      const startFrame = parseTimeToFrames(timeMatches[0], fps);
      const endFrame = parseTimeToFrames(timeMatches[1], fps);
      const duration = endFrame - startFrame;

      let trackId = 'track-v1';
      const trackMatch = desc.match(/track\s+([a-zA-Z0-9_]+)/);
      if (trackMatch) {
        const nameOrId = trackMatch[1];
        let track = _timeline.tracks.find((t) => t.id === nameOrId || t.name === nameOrId);
        if (!track) {
          track = addTrack('video', nameOrId);
        }
        trackId = track.id;
      }

      let assetId = '';
      for (const [id, a] of Object.entries(_manifest.assets)) {
        if (a.name === assetName) {
          assetId = id;
          break;
        }
      }

      if (!assetId) {
        throw new Error(
          `Asset "${assetName}" not found in manifest. Use search_broll or download_broll to import it first.`
        );
      }

      const clip: Clip = {
        id: `clip-${Math.random().toString(36).substring(2, 9)}`,
        name: assetName,
        mediaRef: assetId,
        mediaType: 'video',
        startFrame,
        durationFrames: duration,
        trimStartFrame: 0,
        speed: 1.0,
        opacity: 1.0,
        volume: 1.0,
        fadeInFrames: 0,
        fadeOutFrames: 0,
        transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
        crop: { x: 0, y: 0, width: 1, height: 1 },
      };

      return addClip(trackId, clip);
    }

    case 'TRANSCODE': {
      console.log('Mock transcoding complete.');
      return { success: true };
    }

    default:
      throw new Error(`Unsupported mock step type: ${step.type}`);
  }
}

export async function executePlan(steps: Array<{ type: string; description: string }>): Promise<any[]> {
  const results: any[] = [];
  for (const step of steps) {
    const res = await executeMockStep(step);
    results.push(res);
  }
  return results;
}

// ── Cache & Plan Helpers ───────────────────────────────────────────────────

export async function getIndexedTranscript(mediaRef: string): Promise<any> {
  const { getPaths: getIdxPaths, indexTranscript } = require('./mediaIndex.service');
  const { indexDir } = getIdxPaths();
  const fullPath = path.join(indexDir, `${mediaRef}.transcript_full.json`);
  const standardPath = path.join(indexDir, `${mediaRef}.transcript.json`);

  if (fs.existsSync(fullPath)) {
    const raw = await fs.promises.readFile(fullPath, 'utf-8');
    return JSON.parse(raw);
  } else if (fs.existsSync(standardPath)) {
    const raw = await fs.promises.readFile(standardPath, 'utf-8');
    return JSON.parse(raw);
  }

  const manifest = getMediaManifest();
  const projectDir = getProjectDir() || '';
  let assetPath = '';
  try {
    const { resolveMediaPath: resolvePath } = require('./projectStore.service');
    assetPath = resolvePath(mediaRef, manifest, projectDir);
  } catch (e) {
    console.error('[getIndexedTranscript] Failed to resolve media path:', e);
    return null;
  }

  if (!fs.existsSync(assetPath)) {
    return null;
  }

  const { appEnv: env } = require('./services/appEnv.service');
  const { extractAudio: extAud } = require('./services/ffmpeg.service');
  const { transcribe: trspeech } = require('./services/transcription.service');

  const tempAudio = path.join(env.getTempDir(), `transcribe_${mediaRef}_${Date.now()}.wav`);
  try {
    await extAud(assetPath, tempAudio);
    const res = await trspeech(tempAudio);
    
    const indexSegments = res.segments.map((seg: any) => ({
      text: seg.text,
      startSec: seg.start,
      endSec: seg.end,
    }));
    indexTranscript(mediaRef, indexSegments);

    await fs.promises.writeFile(fullPath, JSON.stringify(res, null, 2), 'utf-8');
    return res;
  } catch (e) {
    console.error('[getIndexedTranscript] Failed dynamic transcription:', e);
    return null;
  } finally {
    try { fs.unlinkSync(tempAudio); } catch {}
  }
}

export async function getCachedBeats(mediaRef: string): Promise<any> {
  const { getPaths: getIdxPaths } = require('./mediaIndex.service');
  const { indexDir } = getIdxPaths();
  const filePath = path.join(indexDir, `${mediaRef}.beats.json`);

  if (fs.existsSync(filePath)) {
    const raw = await fs.promises.readFile(filePath, 'utf-8');
    return JSON.parse(raw);
  }

  const manifest = getMediaManifest();
  const projectDir = getProjectDir() || '';
  let assetPath = '';
  try {
    const { resolveMediaPath: resolvePath } = require('./projectStore.service');
    assetPath = resolvePath(mediaRef, manifest, projectDir);
  } catch (e) {
    return null;
  }

  if (!fs.existsSync(assetPath)) {
    return null;
  }

  const { appEnv: env } = require('./services/appEnv.service');
  const { extractAudio: extAud } = require('./services/ffmpeg.service');
  const { detectBeats: detBeats } = require('./services/music.service');

  const tempAudio = path.join(env.getTempDir(), `beats_${mediaRef}_${Date.now()}.wav`);
  try {
    await extAud(assetPath, tempAudio);
    const res = await detBeats(tempAudio);
    await fs.promises.writeFile(filePath, JSON.stringify(res, null, 2), 'utf-8');
    return res;
  } catch (e) {
    console.error('[getCachedBeats] Failed dynamic beat detection:', e);
    return null;
  } finally {
    try { fs.unlinkSync(tempAudio); } catch {}
  }
}

export async function getCachedScenes(mediaRef: string): Promise<any> {
  const { getPaths: getIdxPaths } = require('./mediaIndex.service');
  const { indexDir } = getIdxPaths();
  const filePath = path.join(indexDir, `${mediaRef}.scenes.json`);

  if (fs.existsSync(filePath)) {
    const raw = await fs.promises.readFile(filePath, 'utf-8');
    return JSON.parse(raw);
  }

  const manifest = getMediaManifest();
  const projectDir = getProjectDir() || '';
  let assetPath = '';
  try {
    const { resolveMediaPath: resolvePath } = require('./projectStore.service');
    assetPath = resolvePath(mediaRef, manifest, projectDir);
  } catch (e) {
    return null;
  }

  if (!fs.existsSync(assetPath)) {
    return null;
  }

  const { appEnv: env } = require('./services/appEnv.service');
  const { extractKeyframes: extKf, probeVideo: probeVid } = require('./services/ffmpeg.service');

  const tempDir = path.join(env.getTempDir(), `scenes_${mediaRef}_${Date.now()}`);
  try {
    await fs.promises.mkdir(tempDir, { recursive: true });
    const keyframeFiles = await extKf(assetPath, tempDir);
    const probe = await probeVid(assetPath);
    const videoDuration = probe.duration || 0;

    const scenes: number[] = [];
    if (keyframeFiles && keyframeFiles.length > 0) {
      for (let i = 0; i < keyframeFiles.length; i++) {
        scenes.push(Number(((i + 1) * (videoDuration / (keyframeFiles.length + 1))).toFixed(2)));
      }
    }
    await fs.promises.writeFile(filePath, JSON.stringify(scenes, null, 2), 'utf-8');
    return scenes;
  } catch (e) {
    console.error('[getCachedScenes] Failed dynamic scene detection:', e);
    return null;
  } finally {
    try {
      const files = await fs.promises.readdir(tempDir);
      for (const file of files) {
        await fs.promises.unlink(path.join(tempDir, file));
      }
      await fs.promises.rmdir(tempDir);
    } catch {}
  }
}

export interface EditPlanContext {
  instruction: string;
  timeline: Timeline;
  targetClipId?: string;
  videoDuration: number;
  fps: number;
  transcript?: any;
  beats?: any;
  scenes?: any;
  availableActions?: Array<{ name: string; description: string; params: string[] }>;
  availableAssets?: Array<{ id: string; name: string; mediaType: string; duration: number }>;
}

export async function proposeEditPlan(
  instruction: string,
  clipId?: string,
  includeContext = true
): Promise<EditPlanContext> {
  const timeline = getTimeline();
  const manifest = getMediaManifest();

  const targetClip = clipId
    ? findClipById(timeline, clipId)?.clip
    : findMostRecentOrLongestClip(timeline);

  const context: EditPlanContext = {
    instruction,
    timeline: timeline,
    targetClipId: targetClip?.id,
    videoDuration: targetClip ? targetClip.durationFrames / timeline.fps : 0,
    fps: timeline.fps,
  };

  if (includeContext && targetClip) {
    const [transcript, beats, scenes] = await Promise.allSettled([
      getIndexedTranscript(targetClip.mediaRef),
      getCachedBeats(targetClip.mediaRef),
      getCachedScenes(targetClip.mediaRef),
    ]);

    context.transcript = transcript.status === 'fulfilled' ? transcript.value : null;
    context.beats = beats.status === 'fulfilled' ? beats.value : null;
    context.scenes = scenes.status === 'fulfilled' ? scenes.value : null;

    context.availableActions = Object.entries(EDIT_ACTIONS).map(([name, def]) => ({
      name,
      description: def.description,
      params: def.params,
    }));

    context.availableAssets = Object.entries(manifest.assets).map(([id, a]) => ({
      id,
      name: a.name,
      mediaType: a.mediaType,
      duration: a.duration,
    }));
  }

  return context;
}
