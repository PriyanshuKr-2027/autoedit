import { Track, Timeline } from '../../shared/types/timeline';
import { getClipDrift } from '../../shared/utils/timeline';
import { isTrackVisible } from '../../shared/utils/timelineHeight';
import { flashAnimations } from './cutOperations';
import { useTransitionStore } from '../store/transitionStore';
import { useTimelineStore } from '../store/timelineStore';

export const TRACK_HEIGHT = 64;
export const RULER_HEIGHT = 28;

export function getTrackLayout(tracks: Track[], index: number): { top: number; height: number } {
  let top = RULER_HEIGHT;
  for (let i = 0; i < index; i++) {
    const t = tracks[i];
    if (t && isTrackVisible(t, tracks)) {
      top += (t.collapsed ? 24 : 64);
    }
  }
  const track = tracks[index];
  const height = (track && isTrackVisible(track, tracks)) ? (track.collapsed ? 24 : 64) : 0;
  return { top, height };
}

export function getTotalTracksHeight(tracks: Track[]): number {
  return tracks.reduce((sum, t) => sum + (isTrackVisible(t, tracks) ? (t.collapsed ? 24 : 64) : 0), 0);
}

export function getTrackIndexAtY(tracks: Track[], y: number, scrollY: number): number {
  const targetY = y - RULER_HEIGHT + scrollY;
  let currentY = 0;
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    if (!isTrackVisible(t, tracks)) continue;
    const h = t.collapsed ? 24 : 64;
    if (targetY >= currentY && targetY < currentY + h) {
      return i;
    }
    currentY += h;
  }
  return -1;
}

export const formatTimecode = (frame: number, fps: number): string => {
  const totalSeconds = Math.floor(frame / fps);
  const ss = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mm = totalMinutes % 60;
  const hh = Math.floor(totalMinutes / 60);
  const pad = (num: number) => num.toString().padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
};

interface RenderParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeline: Timeline;
  pixelsPerFrame: number;
  scrollX: number;
  scrollY: number;
  playheadFrame: number;
  selectedClipIds: string[];
  fps: number;
  snapTargetFrame: number | null;
  waveformCache: Record<string, number[]>;
  thumbnailCache: Record<string, Record<number, ImageBitmap>>;
  transitions?: any[];
  lastCutFrame?: number | null;
  lastCutTrackId?: string | null;
}


export function drawTimeline({
  ctx,
  width,
  height,
  timeline,
  pixelsPerFrame,
  scrollX,
  scrollY,
  playheadFrame,
  selectedClipIds,
  fps,
  snapTargetFrame,
  waveformCache,
  thumbnailCache,
  transitions: _transitions = [],
  lastCutFrame = null,
  lastCutTrackId = null,
}: RenderParams) {
  const tracks = timeline.tracks;

  // 1. Clear Canvas
  ctx.fillStyle = '#111113';
  ctx.fillRect(0, 0, width, height);

  const anySolo = tracks.some((t) => t.solo);

  // 2. Draw Track Backgrounds and Dividers
  tracks.forEach((track, index) => {
    const layout = getTrackLayout(tracks, index);
    const trackTop = layout.top - scrollY;
    const currentTrackHeight = layout.height;
    if (trackTop + currentTrackHeight < RULER_HEIGHT || trackTop > height) return;

    ctx.fillStyle = track.type === 'video' ? '#1f1f26' : '#1a1a20';
    ctx.fillRect(0, trackTop, width, currentTrackHeight);

    ctx.strokeStyle = '#2d2d35';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, trackTop + currentTrackHeight - 0.5);
    ctx.lineTo(width, trackTop + currentTrackHeight - 0.5);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${track.type === 'video' ? 'V' : 'A'}${index + 1}`, 6, trackTop + currentTrackHeight / 2);

    if (anySolo && !track.solo) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(0, trackTop, width, currentTrackHeight);
    }
  });

  // 3. Draw Clips
  tracks.forEach((track, trackIndex) => {
    const layout = getTrackLayout(tracks, trackIndex);
    const trackTop = layout.top - scrollY;
    const currentTrackHeight = layout.height;
    if (trackTop + currentTrackHeight < RULER_HEIGHT || trackTop > height) return;

    const sortedClips = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
    sortedClips.forEach((clip, clipIndex) => {
      const clipLeft = (clip.startFrame - scrollX) * pixelsPerFrame;
      const clipWidth = clip.durationFrames * pixelsPerFrame;
      const clipRight = clipLeft + clipWidth;

      if (clipRight < 0 || clipLeft > width) return;

      const cuttingClipId = useTimelineStore.getState().cuttingClipId;
      const isCutting = cuttingClipId?.split(',').includes(clip.id);

      ctx.save();
      if (track.hidden) {
        ctx.globalAlpha = ctx.globalAlpha * 0.4;
      }
      if (isCutting) {
        ctx.globalAlpha = ctx.globalAlpha * 0.5;
      }
      const flashStart = flashAnimations.get(clip.id);
      if (flashStart !== undefined) {
        const elapsed = performance.now() - flashStart;
        if (elapsed < 200) {
          ctx.globalAlpha = ctx.globalAlpha * (0.5 + 0.5 * (elapsed / 200));
        }
      }

      const isSelected = selectedClipIds.includes(clip.id);

      let clipColor = '#4f46e5'; 
      let selectedColor = '#3b82f6'; 
      if (clip.mediaType === 'audio') {
        clipColor = '#059669'; 
        selectedColor = '#10b981';
      } else if (clip.mediaType === 'image') {
        clipColor = '#7c3aed'; 
        selectedColor = '#8b5cf6';
      } else if (clip.mediaType === 'text') {
        clipColor = '#b45309'; 
        selectedColor = '#f59e0b';
      } else if (clip.mediaType === 'motionGraphic') {
        clipColor = '#5b21b6'; 
        selectedColor = '#7c3aed'; 
      }

      const activeColor = isSelected ? selectedColor : clipColor;

      const paddingY = 2;
      const clipHeight = currentTrackHeight - paddingY * 2;
      const clipY = trackTop + paddingY;

      if (clip.mediaType === 'motionGraphic') {
        const x = clipLeft;
        const y = clipY;
        const w = clipWidth;
        const h = clipHeight;

        ctx.fillStyle = isSelected ? '#7c3aed' : '#5b21b6';
        ctx.fillRect(x, y, w, h);

        // Dot pattern overlay
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        for (let dx = 0; dx < w; dx += 8) {
          for (let dy = 0; dy < h; dy += 8) {
            ctx.beginPath();
            ctx.arc(x + dx, y + dy, 1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.fillStyle = activeColor;
        ctx.fillRect(clipLeft, clipY, clipWidth, clipHeight);
      }

      if (isSelected) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = clip.mediaType === 'motionGraphic' ? 2 : 1.5;
        ctx.strokeRect(clipLeft + 0.75, clipY + 0.75, clipWidth - 1.5, clipHeight - 1.5);
      }

      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(clipLeft, clipY, 4, clipHeight);
      ctx.fillRect(clipRight - 4, clipY, 4, clipHeight);

      // Draw fade-in handles and ramp
      const fadeInPx = (clip.fadeInFrames ?? 0) * pixelsPerFrame;
      const drawWIn = Math.min(clipWidth, Math.max(4, fadeInPx));
      
      // Draw fade-in triangle (pointing right: top-left corner)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.beginPath();
      ctx.moveTo(clipLeft, clipY);
      ctx.lineTo(clipLeft, clipY + 16);
      ctx.lineTo(clipLeft + drawWIn, clipY);
      ctx.closePath();
      ctx.fill();

      // Draw fade-in line if fadeInPx > 0
      if (fadeInPx > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(clipLeft, clipY + clipHeight);
        ctx.lineTo(clipLeft + Math.min(clipWidth, fadeInPx), clipY);
        ctx.stroke();
      }

      // Draw fade-out handles and ramp
      const fadeOutPx = (clip.fadeOutFrames ?? 0) * pixelsPerFrame;
      const drawWOut = Math.min(clipWidth, Math.max(4, fadeOutPx));

      // Draw fade-out triangle (pointing left: top-right corner)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.beginPath();
      ctx.moveTo(clipRight, clipY);
      ctx.lineTo(clipRight, clipY + 16);
      ctx.lineTo(clipRight - drawWOut, clipY);
      ctx.closePath();
      ctx.fill();

      // Draw fade-out line if fadeOutPx > 0
      if (fadeOutPx > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(clipRight, clipY + clipHeight);
        ctx.lineTo(clipRight - Math.min(clipWidth, fadeOutPx), clipY);
        ctx.stroke();
      }

      // Render Waveform / Thumbnail inside the clip bounds
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipLeft, clipY, clipWidth, clipHeight);
      ctx.clip();

      if (clip.mediaType === 'audio') {
        const samples = waveformCache[clip.id];
        if (samples) {
          ctx.fillStyle = 'rgba(16, 185, 129, 0.7)'; // emerald with opacity
          const startX = Math.max(0, clipLeft);
          const endX = Math.min(width, clipRight);
          for (let x = Math.floor(startX); x < Math.ceil(endX); x += 2) {
            const pct = (x - clipLeft) / clipWidth;
            const sampleIdx = Math.floor(pct * samples.length);
            const amplitude = samples[sampleIdx] || 0;
            
            const barHeight = amplitude * (clipHeight - 8);
            const barY = clipY + (clipHeight - barHeight) / 2;
            ctx.fillRect(x, barY, 1, barHeight);
          }
        } else {
          // Loading indicator
          ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
          ctx.font = '9px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Loading Waveform...', clipLeft + clipWidth / 2, clipY + clipHeight / 2);
        }
      } else if (clip.mediaType === 'video') {
        // Render thumbnail strip
        // Spaced every 64px
        const thumbHeight = 36;
        const thumbWidth = 64;
        const thumbY = clipY + (clipHeight - thumbHeight) / 2;

        const numThumbs = Math.ceil(clipWidth / thumbWidth);
        for (let i = 0; i < numThumbs; i++) {
          const thumbX = clipLeft + i * thumbWidth;
          if (thumbX + thumbWidth < 0 || thumbX > width) continue;

          const frame = clip.startFrame + (i * thumbWidth) / pixelsPerFrame;
          const roundedF = Math.round(frame);
          const bitmap = thumbnailCache[clip.id]?.[roundedF];

          if (bitmap) {
            ctx.drawImage(bitmap, thumbX, thumbY, thumbWidth, thumbHeight);
          } else {
            // Dark placeholder rect
            ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
            ctx.fillRect(thumbX, thumbY, thumbWidth, thumbHeight);
            
            ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.font = '8px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('...', thumbX + thumbWidth / 2, thumbY + thumbHeight / 2);
          }
        }
      }
      ctx.restore();

      // Render clip name overlay (on top of waveform/thumbnail)
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipLeft + 8, clipY, clipWidth - 16, clipHeight);
      ctx.clip();

      if (clip.mediaType === 'motionGraphic') {
        const labelText = clip.name || clip.motionGraphicData?.name || 'Graphic';
        ctx.font = 'bold 9px sans-serif';
        const labelWidth = ctx.measureText(labelText).width;

        // Semi-transparent dark pill background for readability
        ctx.fillStyle = 'rgba(24, 24, 27, 0.65)'; // bg-zinc-900/65
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(clipLeft + 8, clipY + (clipHeight - 16) / 2, labelWidth + 24, 16, 4);
        } else {
          ctx.rect(clipLeft + 8, clipY + (clipHeight - 16) / 2, labelWidth + 24, 16);
        }
        ctx.fill();

        // Draw sparkle
        ctx.fillStyle = '#ffffff';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('✦', clipLeft + 12, clipY + clipHeight / 2);

        // Draw label text
        ctx.font = 'bold 9px sans-serif';
        ctx.fillText(labelText, clipLeft + 24, clipY + clipHeight / 2);
      } else {
        ctx.font = 'bold 9px sans-serif';
        const textWidth = ctx.measureText(clip.name || '').width;

        // Semi-transparent dark pill background for readability
        ctx.fillStyle = 'rgba(24, 24, 27, 0.65)'; // bg-zinc-900/65
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(clipLeft + 8, clipY + (clipHeight - 16) / 2, textWidth + 10, 16, 4);
        } else {
          ctx.rect(clipLeft + 8, clipY + (clipHeight - 16) / 2, textWidth + 10, 16);
        }
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(clip.name || '', clipLeft + 13, clipY + clipHeight / 2);
      }

      if (track.locked) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.fillRect(clipLeft, clipY, clipWidth, clipHeight);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.font = '10px sans-serif';
        ctx.fillText('🔒', clipLeft + 6, clipY + clipHeight / 2);
      }

      ctx.restore();

      // Draw volume keyframes (overlaid on top of waveform/name)
      if (clip.mediaType === 'audio' && clip.volumeTrack?.keyframes && clip.volumeTrack.keyframes.length > 0) {
        ctx.save();
        // Clip to clip bounds horizontally
        ctx.beginPath();
        ctx.rect(clipLeft, clipY, clipWidth, clipHeight);
        ctx.clip();

        const keyframes = clip.volumeTrack.keyframes;

        // 1. Draw connecting line
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let i = 0; i < keyframes.length; i++) {
          const kf = keyframes[i];
          const x_kf = clipLeft + kf.frame * pixelsPerFrame;
          const y_kf = clipY + clipHeight * (1 - kf.value / 2);
          if (i === 0) {
            ctx.moveTo(x_kf, y_kf);
          } else {
            ctx.lineTo(x_kf, y_kf);
          }
        }
        ctx.stroke();

        // 2. Draw diamond markers
        keyframes.forEach((kf) => {
          const x_kf = clipLeft + kf.frame * pixelsPerFrame;
          const y_kf = clipY + clipHeight * (1 - kf.value / 2);

          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 1;

          ctx.beginPath();
          ctx.moveTo(x_kf, y_kf - 4);
          ctx.lineTo(x_kf + 4, y_kf);
          ctx.lineTo(x_kf, y_kf + 4);
          ctx.lineTo(x_kf - 4, y_kf);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        });

        ctx.restore();
      }

      // Render drift badge if non-zero drift
      const drift = getClipDrift(clip, timeline);
      if (drift !== 0) {
        ctx.save();
        ctx.font = 'bold 9px sans-serif';
        const badgeText = `≠${drift > 0 ? '+' : ''}${drift}f`;
        const badgeTextWidth = ctx.measureText(badgeText).width;
        const badgeWidth = badgeTextWidth + 8;
        const badgeHeight = 14;
        const badgeX = clipRight - badgeWidth - 6;
        const badgeY = clipY + 4;

        // Draw red pill
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 3);
        } else {
          ctx.rect(badgeX, badgeY, badgeWidth, badgeHeight);
        }
        ctx.fill();

        // Draw text
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, badgeX + badgeWidth / 2, badgeY + badgeHeight / 2);
        ctx.restore();
      }
      ctx.restore();

      // Check transition overlap zones after drawing each clip
      const nextClip = sortedClips[clipIndex + 1];
      if (nextClip) {
        const transition = useTransitionStore.getState().getTransitionBetween(clip.id, nextClip.id);
        if (transition) {
          // 1. Compute the overlap rect
          const overlapStartX = (nextClip.startFrame - scrollX) * pixelsPerFrame;
          const overlapEndX = (clip.startFrame + clip.durationFrames - scrollX) * pixelsPerFrame;
          const overlapWidth = overlapEndX - overlapStartX;
          const trackY = trackTop;

          // 2. Draw diagonal stripe pattern over the overlap zone
          ctx.save();
          ctx.beginPath();
          ctx.rect(overlapStartX, trackY + 4, overlapWidth, currentTrackHeight - 8);
          ctx.clip();
          
          ctx.strokeStyle = 'rgba(255,255,255,0.15)';
          ctx.lineWidth = 6;
          for (let i = -currentTrackHeight; i < overlapWidth + currentTrackHeight; i += 10) {
            ctx.beginPath();
            ctx.moveTo(overlapStartX + i, trackY + 4);
            ctx.lineTo(overlapStartX + i + currentTrackHeight, trackY + currentTrackHeight - 4);
            ctx.stroke();
          }
          ctx.restore();

          // 3. Draw transition label centered in the overlap zone
          ctx.save();
          ctx.font = '10px Inter';
          ctx.fillStyle = 'rgba(255,255,255,0.7)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(transition.type, overlapStartX + overlapWidth / 2, trackY + currentTrackHeight / 2 + 4);
          ctx.restore();
        }
      }
    });
  });

  // 3.5 Draw Link Group Connection Lines
  if (timeline.linkGroups) {
    Object.values(timeline.linkGroups).forEach((group) => {
      const groupClipIds = Object.keys(group.originalRelativeOffset);
      const isGroupSelected = groupClipIds.some((cid) => selectedClipIds.includes(cid));
      if (!isGroupSelected) return;

      const groupClipsWithPos: { x: number; y: number; startFrame: number }[] = [];
      tracks.forEach((track, trackIndex) => {
        const layout = getTrackLayout(tracks, trackIndex);
        const trackTop = layout.top - scrollY;
        const currentTrackHeight = layout.height;
        track.clips.forEach((clip) => {
          if (clip.linkGroupId === group.id) {
            const clipLeft = (clip.startFrame - scrollX) * pixelsPerFrame;
            const clipWidth = clip.durationFrames * pixelsPerFrame;
            const clipCenterX = clipLeft + clipWidth / 2;
            const paddingY = 2;
            const clipHeight = currentTrackHeight - paddingY * 2;
            const clipY = trackTop + paddingY;
            const clipCenterY = clipY + clipHeight / 2;

            groupClipsWithPos.push({
              x: clipCenterX,
              y: clipCenterY,
              startFrame: clip.startFrame,
            });
          }
        });
      });

      if (groupClipsWithPos.length > 1) {
        groupClipsWithPos.sort((a, b) => a.startFrame - b.startFrame);

        ctx.save();
        ctx.strokeStyle = 'rgba(59, 130, 246, 0.4)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(groupClipsWithPos[0].x, groupClipsWithPos[0].y);
        for (let i = 1; i < groupClipsWithPos.length; i++) {
          ctx.lineTo(groupClipsWithPos[i].x, groupClipsWithPos[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  // 3.6 Draw After-split visual (white vertical cut line)
  if (lastCutFrame !== undefined && lastCutFrame !== null && lastCutTrackId) {
    const trackIndex = tracks.findIndex(t => t.id === lastCutTrackId);
    if (trackIndex !== -1) {
      const layout = getTrackLayout(tracks, trackIndex);
      const trackTop = layout.top - scrollY;
      const trackHeight = layout.height;
      const cutX = (lastCutFrame - scrollX) * pixelsPerFrame;

      if (cutX >= 0 && cutX <= width) {
        ctx.save();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cutX, trackTop + 4);
        ctx.lineTo(cutX, trackTop + trackHeight - 4);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 4. Draw Ruler Background
  ctx.fillStyle = '#1a1a1f';
  ctx.fillRect(0, 0, width, RULER_HEIGHT);

  ctx.strokeStyle = '#2d2d35';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, RULER_HEIGHT - 0.5);
  ctx.lineTo(width, RULER_HEIGHT - 0.5);
  ctx.stroke();

  // 5. Draw Ruler Ticks and Labels
  const tickSpacing = getTickSpacing(pixelsPerFrame, fps);
  const startFrame = Math.floor(scrollX);
  const endFrame = startFrame + Math.ceil(width / pixelsPerFrame) + 1;

  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  for (let frame = Math.floor(startFrame / tickSpacing.tickStep) * tickSpacing.tickStep; frame <= endFrame; frame += tickSpacing.tickStep) {
    if (frame < 0) continue;
    const x = (frame - scrollX) * pixelsPerFrame;
    const isMajor = frame % tickSpacing.majorStep === 0;

    ctx.strokeStyle = isMajor ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, RULER_HEIGHT - (isMajor ? 10 : 5));
    ctx.lineTo(x, RULER_HEIGHT - 1);
    ctx.stroke();

    if (isMajor) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.fillText(formatTimecode(frame, fps), x, 4);
    }
  }

  // 6. Draw Snap Guide Line
  if (snapTargetFrame !== null) {
    const snapX = (snapTargetFrame - scrollX) * pixelsPerFrame;
    if (snapX >= 0 && snapX <= width) {
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(snapX, RULER_HEIGHT);
      ctx.lineTo(snapX, height);
      ctx.stroke();
      ctx.setLineDash([]); 
    }
  }

  // 7. Draw Playhead Vertical Line
  const playheadX = (playheadFrame - scrollX) * pixelsPerFrame;
  if (playheadX >= 0 && playheadX <= width) {
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playheadX, RULER_HEIGHT);
    ctx.lineTo(playheadX, height);
    ctx.stroke();

    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.moveTo(playheadX - 5, 0);
    ctx.lineTo(playheadX + 5, 0);
    ctx.lineTo(playheadX + 5, 10);
    ctx.lineTo(playheadX, 16);
    ctx.lineTo(playheadX - 5, 10);
    ctx.closePath();
    ctx.fill();
  }
}

function getTickSpacing(pixelsPerFrame: number, fps: number) {
  const minSpacing = 16;
  const candidateSteps = [1, 2, 5, 10, 15, 30, 60, 150, 300, 900];
  
  for (const step of candidateSteps) {
    if (step * pixelsPerFrame >= minSpacing) {
      let majorStep = step * 5;
      if (step === 1) majorStep = fps;
      else if (step === 2) majorStep = fps;
      else if (step === 5) majorStep = fps;
      else if (step === 10) majorStep = fps;
      else if (step === 15) majorStep = fps * 2;
      else if (step === 30) majorStep = fps * 5;
      else if (step === 60) majorStep = fps * 10;
      else if (step === 150) majorStep = fps * 30;
      return { tickStep: step, majorStep };
    }
  }
  return { tickStep: 900, majorStep: 4500 };
}
