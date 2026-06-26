import { Track } from '../types/timeline';

export function isTrackVisible(track: Track, tracks: Track[]): boolean {
  const parentGroup = tracks.find(t => t.isGroup && t.groupedTrackIds?.includes(track.id));
  if (parentGroup && parentGroup.collapsed) {
    return false;
  }
  return true;
}

export function getTrackHeight(track: Track): number {
  if (track.collapsed) {
    return 24;
  }
  return 64; // Default TRACK_HEIGHT is 64
}

export function getTrackTop(trackIndex: number, tracks: Track[]): number {
  let top = 0;
  for (let i = 0; i < trackIndex; i++) {
    const t = tracks[i];
    if (isTrackVisible(t, tracks)) {
      top += getTrackHeight(t);
    }
  }
  return top;
}

export function getTimelineTotalHeight(tracks: Track[]): number {
  let total = 0;
  for (const track of tracks) {
    if (isTrackVisible(track, tracks)) {
      total += getTrackHeight(track);
    }
  }
  return total;
}
