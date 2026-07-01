import { Timeline, Clip, Track } from '../../shared/types/timeline';
import { Overlay } from '../../shared/types/overlay';
import { sample } from '../../shared/utils/keyframeInterpolator';
import { useTimelineStore } from '../store/timelineStore';
import { useMediaStore } from '../store/mediaStore';
import { getCachedFrame, cacheFrame } from './frameCache';

function getRgbaColor(hex: string, opacity: number): string {
  if (!hex) return 'transparent';
  if (hex.startsWith('rgba') || hex.startsWith('hsla')) return hex;
  let cleanHex = hex.replace('#', '');
  if (cleanHex.length === 3) {
    cleanHex = cleanHex.split('').map(c => c + c).join('');
  }
  const r = parseInt(cleanHex.substring(0, 2), 16);
  const g = parseInt(cleanHex.substring(2, 4), 16);
  const b = parseInt(cleanHex.substring(4, 6), 16);
  return `rgba(${isNaN(r) ? 0 : r}, ${isNaN(g) ? 0 : g}, ${isNaN(b) ? 0 : b}, ${opacity})`;
}

function formatFileUrl(filePath: string): string {
  if (!filePath) return '';
  if (filePath.startsWith('media://') || filePath.startsWith('data:') || filePath.startsWith('blob:')) {
    return filePath;
  }
  if (filePath.startsWith('file://')) {
    return filePath.replace('file://', 'media://');
  }
  const normalized = filePath.replace(/\\/g, '/');
  if (/^[a-zA-Z]:/.test(normalized)) {
    return `media:///${normalized}`;
  }
  if (normalized.startsWith('/')) {
    return `media://${normalized}`;
  }
  return `media:///${normalized}`;
}

function parseTextShadow(shadowStr: string) {
  if (!shadowStr) return null;
  const firstShadow = shadowStr.split(',')[0].trim();
  const parts = firstShadow.split(/\s+(?![^(]*\))/);
  let color = '#000000';
  const lengths: number[] = [];
  
  for (const part of parts) {
    if (part.includes('(') || part.startsWith('#') || isNaN(parseFloat(part))) {
      color = part;
    } else {
      lengths.push(parseFloat(part));
    }
  }
  
  if (lengths.length < 2) return null;
  return {
    offsetX: lengths[0],
    offsetY: lengths[1],
    blur: lengths.length >= 3 ? lengths[2] : 0,
    color
  };
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if ((ctx as any).roundRect) {
    (ctx as any).roundRect(x, y, w, h, r);
  } else {
    if (w < 2 * r) r = w / 2;
    if (h < 2 * r) r = h / 2;
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}

// Cache map storing loaded media elements (or loading promises)
export const mediaElementCache = new Map<
  string,
  HTMLVideoElement | HTMLImageElement | Promise<HTMLVideoElement | HTMLImageElement | null>
>();

// ─── Overlay logo image cache ─────────────────────────────────────────────────
const logoImageCache = new Map<string, HTMLImageElement | Promise<HTMLImageElement | null>>();
function getLogoImage(path: string): HTMLImageElement | null {
  const cached = logoImageCache.get(path);
  if (cached instanceof HTMLImageElement) return cached;
  if (cached instanceof Promise) return null;
  const promise: Promise<HTMLImageElement | null> = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { logoImageCache.set(path, img); resolve(img); };
    img.onerror = () => { logoImageCache.delete(path); resolve(null); };
    img.src = path;
  });
  logoImageCache.set(path, promise);
  return null;
}

// ─── Overlay rendering helpers ────────────────────────────────────────────────
/**
 * Build a CSS filter string from all active color-grade and blur overlays on a clip.
 * Applied via ctx.filter before drawImage so the effect is baked into the drawn pixels.
 */
function buildClipFilterString(overlays: Overlay[]): string {
  const parts: string[] = [];

  for (const ov of overlays) {
    if (!ov.enabled) continue;

    if (ov.type === 'color-grade' && ov.colorGrade) {
      const cg = ov.colorGrade;
      // brightness: CSS brightness() takes 1.0 as 100%, our range is -100..100
      const brightness = 1 + cg.brightness / 100;
      // contrast: CSS contrast() takes 1.0 as 100%
      const contrast = 1 + cg.contrast / 100;
      // saturation: CSS saturate() takes 1.0 as 100%
      const saturation = Math.max(0, 1 + cg.saturation / 100);
      // fade / lift: approximate with brightness + a tiny sepia for film look
      const fadeSepia = cg.fade / 200; // up to 0.5 sepia for max fade
      // temperature: sepia approximation — warm temps tilt toward orange
      // Use hue-rotate for temperature: positive = warm (+orange), negative = cool (+blue)
      // sepia + hue-rotate combo
      const tempHue = cg.temperature * 0.5; // -50deg to +50deg hue shift

      parts.push(`brightness(${brightness.toFixed(3)})`);
      parts.push(`contrast(${contrast.toFixed(3)})`);
      parts.push(`saturate(${saturation.toFixed(3)})`);
      if (Math.abs(cg.temperature) > 1) {
        // Positive temp (warm): slight sepia + hue shift toward orange
        // Negative temp (cool): hue shift toward blue
        parts.push(`hue-rotate(${tempHue.toFixed(1)}deg)`);
        if (cg.temperature > 0) {
          parts.push(`sepia(${(cg.temperature / 300).toFixed(3)})`);
        }
      }
      if (Math.abs(cg.tint) > 1) {
        // Tint positive = magenta/pink, negative = green
        // Approximate with hue-rotate in the opposite direction
        parts.push(`hue-rotate(${(-cg.tint * 0.3).toFixed(1)}deg)`);
      }
      if (cg.fade > 0) {
        parts.push(`sepia(${(cg.fade / 200).toFixed(3)})`);
      }
      if (cg.sharpen > 0) {
        // No CSS sharpen filter; skip (handled in export via unsharp)
      }
    }

    if (ov.type === 'blur' && ov.blur) {
      const bl = ov.blur;
      if (bl.type === 'gaussian' || bl.type === 'tilt-shift' || bl.type === 'motion') {
        const sigPx = (bl.strength / 100) * 20; // 0-100 → 0-20px
        parts.push(`blur(${sigPx.toFixed(1)}px)`);
      }
    }

    if (ov.type === 'duotone' && ov.duotone) {
      // B&W + sepia-ish approximation for preview
      parts.push(`grayscale(1)`);
      parts.push(`sepia(${(ov.duotone.contrast / 150).toFixed(3)})`);
    }
  }

  return parts.length > 0 ? parts.join(' ') : 'none';
}

/**
 * Draw post-draw overlay effects (vignette, letterbox, scanlines, logo, PiP).
 * ctx is already transformed (translated to clip center, rotated).
 * pixelW / pixelH are the clip's screen dimensions in pixels.
 */
function applyPostDrawOverlays(
  ctx: CanvasRenderingContext2D,
  overlays: Overlay[],
  pixelW: number,
  pixelH: number,
  canvasWidth: number,
  canvasHeight: number,
  clips: Clip[]
) {
  for (const ov of overlays) {
    if (!ov.enabled) continue;
    ctx.save();
    ctx.globalAlpha = ov.opacity;

    if (ov.type === 'vignette' && ov.vignette) {
      const vg = ov.vignette;
      // Radial gradient from transparent center to vignette color at edges
      const vigW = pixelW * (1 + (100 - vg.size) / 100);
      const vigH = pixelH * (1 + (100 - vg.size) / 100);
      const rx = vigW / 2;
      const ry = vigH / 2;
      // Use elliptical gradient by scaling ctx
      ctx.save();
      if (rx > 0 && ry > 0) {
        const grad = ctx.createRadialGradient(0, 0, Math.min(rx, ry) * (vg.size / 100) * 0.5, 0, 0, Math.max(rx, ry));
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, vg.color + Math.round(vg.strength / 100 * 255).toString(16).padStart(2, '0'));
        ctx.fillStyle = grad;
        ctx.fillRect(-pixelW / 2, -pixelH / 2, pixelW, pixelH);
      }
      ctx.restore();
    }

    if (ov.type === 'letterbox') {
      // 2.39:1 widescreen bars. Bar height = (clipH - clipW/2.39) / 2
      const targetAspect = 2.39;
      const clipAspect = pixelW / pixelH;
      if (clipAspect < targetAspect) {
        // clip is taller than 2.39:1 — draw top/bottom bars
        const barH = (pixelH - pixelW / targetAspect) / 2;
        ctx.fillStyle = '#000000';
        ctx.fillRect(-pixelW / 2, -pixelH / 2, pixelW, barH);
        ctx.fillRect(-pixelW / 2, pixelH / 2 - barH, pixelW, barH);
      }
    }

    if (ov.type === 'scanlines') {
      // Horizontal scanlines every 2px
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      const step = Math.max(2, Math.round(pixelH / 270)); // ~270 lines across height
      for (let y = -pixelH / 2; y < pixelH / 2; y += step * 2) {
        ctx.fillRect(-pixelW / 2, y, pixelW, step);
      }
    }

    if (ov.type === 'color-burn') {
      // Multiply blend — draw a semi-transparent dark overlay
      ctx.globalCompositeOperation = 'color-burn';
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(-pixelW / 2, -pixelH / 2, pixelW, pixelH);
    }

    if (ov.type === 'logo-watermark' && ov.logoWatermark && ov.logoWatermark.imagePath) {
      const lw = ov.logoWatermark;
      const logo = getLogoImage(lw.imagePath);
      if (logo) {
        const logoW = pixelW * lw.scale;
        const logoH = (logo.naturalHeight / logo.naturalWidth) * logoW;
        const margin = pixelW * 0.02;
        let lx = 0, ly = 0;
        switch (lw.position) {
          case 'top-left':     lx = -pixelW / 2 + margin;       ly = -pixelH / 2 + margin; break;
          case 'top-right':    lx = pixelW / 2 - logoW - margin; ly = -pixelH / 2 + margin; break;
          case 'bottom-left':  lx = -pixelW / 2 + margin;       ly = pixelH / 2 - logoH - margin; break;
          case 'bottom-right': lx = pixelW / 2 - logoW - margin; ly = pixelH / 2 - logoH - margin; break;
          case 'center':       lx = -logoW / 2;                  ly = -logoH / 2; break;
          case 'custom':       lx = (lw.x ?? 0.85) * pixelW - pixelW / 2; ly = (lw.y ?? 0.85) * pixelH - pixelH / 2; break;
        }
        ctx.drawImage(logo, lx, ly, logoW, logoH);
      }
    }

    if (ov.type === 'picture-in-picture' && ov.pictureInPicture && ov.pictureInPicture.sourceClipId) {
      const pip = ov.pictureInPicture;
      const sourceClip = clips.find((c) => c.id === pip.sourceClipId);
      if (sourceClip && (sourceClip.mediaType === 'video' || sourceClip.mediaType === 'image')) {
        const media = sourceClip.mediaType === 'video'
          ? (mediaElementCache.get(sourceClip.mediaRef) as HTMLVideoElement | undefined)
          : (mediaElementCache.get(sourceClip.mediaRef) as HTMLImageElement | undefined);
        if (media && !(media instanceof Promise)) {
          const pipW = pixelW * pip.scale;
          const pipH = pixelH * pip.scale;
          const margin = pixelW * 0.02;
          let px = 0, py = 0;
          switch (pip.position) {
            case 'top-left':     px = -pixelW / 2 + margin;       py = -pixelH / 2 + margin; break;
            case 'top-right':    px = pixelW / 2 - pipW - margin;  py = -pixelH / 2 + margin; break;
            case 'bottom-left':  px = -pixelW / 2 + margin;       py = pixelH / 2 - pipH - margin; break;
            case 'bottom-right': px = pixelW / 2 - pipW - margin;  py = pixelH / 2 - pipH - margin; break;
          }
          // Optional shadow
          if (pip.shadow) {
            ctx.shadowColor = 'rgba(0,0,0,0.5)';
            ctx.shadowBlur = pixelW * 0.01;
          }
          // Border radius clip
          if (pip.borderRadius > 0) {
            const r = pip.borderRadius * (pixelW / 1920);
            ctx.save();
            ctx.beginPath();
            if ((ctx as any).roundRect) {
              (ctx as any).roundRect(px, py, pipW, pipH, r);
            } else {
              ctx.rect(px, py, pipW, pipH);
            }
            ctx.clip();
            ctx.drawImage(media as any, px, py, pipW, pipH);
            ctx.restore();
          } else {
            ctx.drawImage(media as any, px, py, pipW, pipH);
          }
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          // Border
          if (pip.borderColor && pip.borderWidth) {
            ctx.strokeStyle = pip.borderColor;
            ctx.lineWidth = pip.borderWidth;
            ctx.strokeRect(px, py, pipW, pipH);
          }
        }
      }
    }

    ctx.restore();
  }
}

export function getMediaElement(
  mediaRef: string,
  mediaType: 'video' | 'image'
): HTMLVideoElement | HTMLImageElement | null {
  const cached = mediaElementCache.get(mediaRef);
  if (cached) {
    if (cached instanceof Promise) {
      return null; // Still loading in the background
    }
    return cached;
  }

  // Lazy loading promise
  const promise = (async () => {
    try {
      let resolvedPath = '';
      if ((window as any).api && typeof (window as any).api.resolveMediaPath === 'function') {
        resolvedPath = await (window as any).api.resolveMediaPath(mediaRef);
      } else {
        const assets = useMediaStore.getState().assets;
        const found = assets.find((a) => a.id === mediaRef);
        resolvedPath = found ? found.path : mediaRef;
      }

      if (mediaType === 'image') {
        const img = new Image();
        img.src = formatFileUrl(resolvedPath);
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = (e) => reject(e);
        });
        mediaElementCache.set(mediaRef, img);
        return img;
      } else if (mediaType === 'video') {
        const video = document.createElement('video');
        video.src = formatFileUrl(resolvedPath);
        video.muted = true;
        video.preload = 'auto';
        video.playsInline = true;
        await new Promise<void>((resolve, reject) => {
          video.onloadeddata = () => resolve();
          video.onerror = (e) => reject(e);
        });
        mediaElementCache.set(mediaRef, video);
        return video;
      }
    } catch (err) {
      console.error('Failed to lazily load compositor media element:', mediaRef, err);
      mediaElementCache.delete(mediaRef); // allow retry
      return null;
    }
    return null;
  })();

  mediaElementCache.set(mediaRef, promise);
  return null;
}

function renderTrackClips(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  frame: number,
  track: Track,
  fps: number,
  isPlaying: boolean,
  activeVideoClipId?: string | null
) {
  const trackBlendMode = track.blendMode || 'normal';
  const trackOpacity = track.trackOpacity !== undefined ? track.trackOpacity : 1.0;

  for (const clip of track.clips) {
    const clipEnd = clip.startFrame + clip.durationFrames;
    if (frame < clip.startFrame || frame >= clipEnd) continue;

    const localFrame = frame - clip.startFrame;

    // a. Compute sampled transform & opacity
    const sampledPos = sample(clip.positionTrack, localFrame, {
      x: clip.transform.centerX,
      y: clip.transform.centerY,
    });
    const sampledScale = sample(clip.scaleTrack, localFrame, {
      w: clip.transform.width,
      h: clip.transform.height,
    });
    const sampledRot = sample(clip.rotationTrack, localFrame, clip.transform.rotation);
    const sampledOpacity = sample(clip.opacityTrack, localFrame, clip.opacity !== undefined ? clip.opacity : 1.0);

    // b. Convert normalized transform to pixel coordinates
    const pixelW = sampledScale.w * canvasWidth;
    const pixelH = sampledScale.h * canvasHeight;

    const centerPx = sampledPos.x * canvasWidth;
    const centerPy = sampledPos.y * canvasHeight;

    // c. Save, set opacity and blendMode
    ctx.save();
    
    // Set globalAlpha incorporating clip opacity and track opacity
    ctx.globalAlpha = sampledOpacity * trackOpacity;
    
    // Set globalCompositeOperation for track blend mode
    if (trackBlendMode && trackBlendMode !== 'normal') {
      ctx.globalCompositeOperation = trackBlendMode as GlobalCompositeOperation;
    } else {
      ctx.globalCompositeOperation = 'source-over';
    }

    // d. Translate and rotate
    ctx.translate(centerPx, centerPy);
    ctx.rotate((sampledRot * Math.PI) / 180);

    // h. Apply crop using ctx.clip()
    if (clip.crop) {
      const cx = -pixelW / 2 + clip.crop.x * pixelW;
      const cy = -pixelH / 2 + clip.crop.y * pixelH;
      const cw = clip.crop.width * pixelW;
      const ch = clip.crop.height * pixelH;
      ctx.beginPath();
      ctx.rect(cx, cy, cw, ch);
      ctx.clip();
    }

    // e. Render image
    if (clip.mediaType === 'image') {
      const img = getMediaElement(clip.mediaRef, 'image');
      if (img && (typeof HTMLImageElement === 'undefined' || img instanceof HTMLImageElement)) {
        const activeOverlays = clip.overlays?.filter((o) => o.enabled) ?? [];
        const cssFilter = buildClipFilterString(activeOverlays);
        if (cssFilter !== 'none') ctx.filter = cssFilter;
        ctx.drawImage(img, -pixelW / 2, -pixelH / 2, pixelW, pixelH);
        ctx.filter = 'none';
        applyPostDrawOverlays(ctx, clip.overlays ?? [], pixelW, pixelH, canvasWidth, canvasHeight,
          useTimelineStore.getState().clips);
      }
    }
    // f. Render video
    else if (clip.mediaType === 'video') {
      if (activeVideoClipId && clip.id === activeVideoClipId) {
        // Skip drawing the video frame itself since the HTML5 video element underneath handles it.
        // But we still apply post-draw overlays.
        applyPostDrawOverlays(ctx, clip.overlays ?? [], pixelW, pixelH, canvasWidth, canvasHeight,
          useTimelineStore.getState().clips);
      } else {
        const video = getMediaElement(clip.mediaRef, 'video');
        if (video && (typeof HTMLVideoElement === 'undefined' || video instanceof HTMLVideoElement)) {
          const sourceFrame = Math.round(clip.trimStartFrame + localFrame * clip.speed);
          const targetTime = sourceFrame / fps;

          const cachedBitmap = getCachedFrame(clip.mediaRef, sourceFrame);
          if (cachedBitmap) {
            ctx.drawImage(cachedBitmap, -pixelW / 2, -pixelH / 2, pixelW, pixelH);
            ctx.filter = 'none';
            applyPostDrawOverlays(ctx, clip.overlays ?? [], pixelW, pixelH, canvasWidth, canvasHeight,
              useTimelineStore.getState().clips);
          } else {
            // Sync playback of offscreen video
            if (isPlaying) {
              if (video.paused) {
                video.play().catch(() => {});
              }
              if (video.playbackRate !== clip.speed) {
                video.playbackRate = clip.speed;
              }
              const drift = Math.abs(video.currentTime - targetTime);
              if (drift > 0.1) {
                video.currentTime = targetTime;
              }
            } else {
              if (!video.paused) {
                video.pause();
              }
              const drift = Math.abs(video.currentTime - targetTime);
              if (drift > 0.01) {
                video.currentTime = targetTime;
              }
            }

            try {
              ctx.drawImage(video, -pixelW / 2, -pixelH / 2, pixelW, pixelH);
              const drift = Math.abs(video.currentTime - targetTime);
              if (drift < 0.05) {
                cacheFrame(clip.mediaRef, sourceFrame, video);
              }
            } catch (err) {}

            ctx.filter = 'none';
            applyPostDrawOverlays(ctx, clip.overlays ?? [], pixelW, pixelH, canvasWidth, canvasHeight,
              useTimelineStore.getState().clips);
          }
        }
      }
    }
    // g. Render text
    else if (clip.mediaType === 'text') {
      if (clip.textAnimation && clip.textAnimation.preset && clip.textAnimation.preset !== 'none') {
        ctx.restore();
        continue;
      }
      const textStyle = clip.textStyle || {
        fontFamily: 'Inter',
        fontSize: 36,
        color: '#ffffff',
        alignment: 'center',
        bold: false,
        italic: false,
      };

      let fontModifiers = '';
      if (textStyle.italic) fontModifiers += 'italic ';
      const weight = textStyle.fontWeight || (textStyle.bold ? 'bold' : 'normal');
      const scaledSize = textStyle.fontSize * (canvasHeight / 1080);
      ctx.font = `${fontModifiers}${weight} ${scaledSize}px ${textStyle.fontFamily || 'Inter'}`;
      ctx.textAlign = textStyle.alignment || 'center';
      ctx.textBaseline = 'middle';

      // Text Transform
      let text = clip.textContent || '';
      if (textStyle.textTransform === 'uppercase') {
        text = text.toUpperCase();
      } else if (textStyle.textTransform === 'lowercase') {
        text = text.toLowerCase();
      }

      const metrics = ctx.measureText(text);
      const textWidth = metrics.width;
      const textHeight = scaledSize;

      // Handle advanced backgroundStyle
      const bs = textStyle.backgroundStyle;
      if (bs && bs.type !== 'none') {
        const padX = bs.padding !== undefined ? bs.padding * (canvasHeight / 1080) : 8;
        const padY = bs.padding !== undefined ? bs.padding * (canvasHeight / 1080) : 4;
        let rx = -textWidth / 2 - padX;
        if (ctx.textAlign === 'left') rx = -padX;
        if (ctx.textAlign === 'right') rx = -textWidth - padX;
        const ry = -textHeight / 2 - padY;
        const rw = textWidth + padX * 2;
        const rh = textHeight + padY * 2;
        const radius = bs.borderRadius !== undefined ? bs.borderRadius * (canvasHeight / 1080) : 4;

        ctx.save();
        if (bs.type === 'solid') {
          ctx.fillStyle = getRgbaColor(bs.color || '#000000', bs.opacity !== undefined ? bs.opacity : 1.0);
          drawRoundedRect(ctx, rx, ry, rw, rh, radius);
          ctx.fill();
        } else if (bs.type === 'gradient') {
          ctx.fillStyle = bs.color || '#000000';
          drawRoundedRect(ctx, rx, ry, rw, rh, radius);
          ctx.fill();
        } else if (bs.type === 'blur-box') {
          ctx.fillStyle = bs.color || 'rgba(255, 255, 255, 0.1)';
          drawRoundedRect(ctx, rx, ry, rw, rh, radius);
          ctx.fill();
        } else if (bs.type === 'neon-glow') {
          ctx.shadowColor = bs.color || '#00FFE0';
          ctx.shadowBlur = 15 * (canvasHeight / 1080);
          ctx.fillStyle = getRgbaColor(bs.color || '#00FFE0', 0.2);
          drawRoundedRect(ctx, rx, ry, rw, rh, radius);
          ctx.fill();
        } else if (bs.type === 'outline-only') {
          ctx.strokeStyle = bs.color || '#ffffff';
          ctx.lineWidth = 2 * (canvasHeight / 1080);
          drawRoundedRect(ctx, rx, ry, rw, rh, radius);
          ctx.stroke();
        }
        ctx.restore();
      } else if (textStyle.backgroundColor) {
        const padX = 8;
        const padY = 4;
        let rx = -textWidth / 2 - padX;
        if (ctx.textAlign === 'left') rx = -padX;
        if (ctx.textAlign === 'right') rx = -textWidth - padX;
        const ry = -textHeight / 2 - padY;

        ctx.fillStyle = textStyle.backgroundColor;
        ctx.fillRect(rx, ry, textWidth + padX * 2, textHeight + padY * 2);
      }

      ctx.save();
      // Text Shadow
      if (textStyle.textShadow) {
        const parsed = parseTextShadow(textStyle.textShadow);
        if (parsed) {
          ctx.shadowColor = parsed.color;
          ctx.shadowOffsetX = parsed.offsetX * (canvasHeight / 1080);
          ctx.shadowOffsetY = parsed.offsetY * (canvasHeight / 1080);
          ctx.shadowBlur = parsed.blur * (canvasHeight / 1080);
        }
      }

      // Text Stroke (drawn behind fill)
      if (textStyle.strokeWidth && textStyle.strokeColor) {
        ctx.strokeStyle = textStyle.strokeColor;
        ctx.lineWidth = textStyle.strokeWidth * (canvasHeight / 1080);
        ctx.lineJoin = 'round';
        ctx.strokeText(text, 0, 0);
      }

      // Text Fill
      ctx.fillStyle = textStyle.color || '#ffffff';
      ctx.fillText(text, 0, 0);
      ctx.restore();

      // Border Bottom (underline)
      if (textStyle.borderBottom) {
        let lx = -textWidth / 2;
        if (ctx.textAlign === 'left') lx = 0;
        if (ctx.textAlign === 'right') lx = -textWidth;
        const ly = textHeight / 2 + 2; // slightly below baseline
        
        ctx.save();
        ctx.strokeStyle = textStyle.color || '#ffffff';
        ctx.lineWidth = 1 * (canvasHeight / 1080);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + textWidth, ly);
        ctx.stroke();
        ctx.restore();
      }
    }
    // h. Render motion graphics
    else if (clip.mediaType === 'motionGraphic') {
      const data = clip.motionGraphicData;
      if (data && data.elements) {
        // Sort elements by zIndex
        const sortedElements = [...data.elements].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

        for (const el of sortedElements) {
          ctx.save();
          // Spatial properties are normalized relative to the canvas size
          const elX = el.x * canvasWidth;
          const elY = el.y * canvasHeight;
          const elW = el.width * canvasWidth;
          const elH = el.height * canvasHeight;

          ctx.translate(elX, elY);
          ctx.rotate((el.rotation * Math.PI) / 180);
          ctx.globalAlpha = ctx.globalAlpha * (el.opacity ?? 1.0);

          if (el.type === 'shape' && el.shape) {
            const shape = el.shape;
            ctx.fillStyle = shape.fill || '#ffffff';
            ctx.strokeStyle = shape.stroke || 'transparent';
            ctx.lineWidth = (shape.strokeWidth || 0) * (canvasHeight / 1080);

            const rx = -elW / 2;
            const ry = -elH / 2;

            if (shape.kind === 'rectangle') {
              const radius = (shape.borderRadius || 0) * (canvasHeight / 1080);
              drawRoundedRect(ctx, rx, ry, elW, elH, radius);
              ctx.fill();
              if (shape.stroke && shape.strokeWidth) ctx.stroke();
            } else if (shape.kind === 'circle') {
              ctx.beginPath();
              ctx.arc(0, 0, Math.min(elW, elH) / 2, 0, Math.PI * 2);
              ctx.fill();
              if (shape.stroke && shape.strokeWidth) ctx.stroke();
            } else if (shape.kind === 'triangle') {
              ctx.beginPath();
              ctx.moveTo(0, ry);
              ctx.lineTo(elW / 2, ry + elH);
              ctx.lineTo(-elW / 2, ry + elH);
              ctx.closePath();
              ctx.fill();
              if (shape.stroke && shape.strokeWidth) ctx.stroke();
            } else {
              ctx.fillRect(rx, ry, elW, elH);
              if (shape.stroke && shape.strokeWidth) ctx.stroke();
            }
          } else if (el.type === 'text' && el.text) {
            const text = el.text;
            let fontModifiers = '';
            const weight = text.fontWeight || 'normal';
            const scaledSize = (text.fontSize || 36) * (canvasHeight / 1080);
            ctx.font = `${fontModifiers}${weight} ${scaledSize}px ${text.fontFamily || 'Inter'}`;
            ctx.textAlign = text.textAlign || 'center';
            ctx.textBaseline = 'middle';

            const content = text.content || '';
            let tx = 0;
            if (ctx.textAlign === 'left') tx = -elW / 2;
            if (ctx.textAlign === 'right') tx = elW / 2;

            // Draw shadow if present
            if (text.textShadow) {
              const parsed = parseTextShadow(text.textShadow);
              if (parsed) {
                ctx.shadowColor = parsed.color;
                ctx.shadowOffsetX = parsed.offsetX * (canvasHeight / 1080);
                ctx.shadowOffsetY = parsed.offsetY * (canvasHeight / 1080);
                ctx.shadowBlur = parsed.blur * (canvasHeight / 1080);
              }
            }

            // Draw stroke (behind fill)
            if (text.strokeColor && text.strokeWidth) {
              ctx.strokeStyle = text.strokeColor;
              ctx.lineWidth = text.strokeWidth * (canvasHeight / 1080);
              ctx.lineJoin = 'round';
              ctx.strokeText(content, tx, 0);
            }

            // Clear shadow for fill
            ctx.shadowColor = 'transparent';

            // Fill text with gradient or solid color
            if (text.gradientColors && text.gradientColors.length >= 2) {
              const gradient = ctx.createLinearGradient(-elW / 2, 0, elW / 2, 0);
              text.gradientColors.forEach((color, idx) => {
                gradient.addColorStop(idx / (text.gradientColors!.length - 1), color);
              });
              ctx.fillStyle = gradient;
            } else {
              ctx.fillStyle = text.color || '#ffffff';
            }

            ctx.fillText(content, tx, 0);
          } else if (el.type === 'icon' && el.icon) {
            const icon = el.icon;
            ctx.fillStyle = icon.color || '#ffffff';

            const iconSize = (icon.size || 24) * (canvasHeight / 1080);
            ctx.font = `${iconSize}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            let symbol = '✦';
            const name = (icon.name || '').toLowerCase();
            if (name.includes('star')) symbol = '★';
            else if (name.includes('heart')) symbol = '♥';
            else if (name.includes('info')) symbol = 'ℹ';
            else if (name.includes('alert') || name.includes('warn')) symbol = '⚠';
            else if (name.includes('check')) symbol = '✔';
            else if (name.includes('close') || name.includes('x')) symbol = '✖';
            else if (name.includes('gear') || name.includes('setting')) symbol = '⚙';
            else if (name.includes('video') || name.includes('play')) symbol = '▶';
            else if (name.includes('image')) symbol = '🖼';
            else if (name.includes('music') || name.includes('audio')) symbol = '🎵';

            ctx.fillText(symbol, 0, 0);
          } else if (el.type === 'image') {
            // Draw a placeholder frame
            ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
            ctx.lineWidth = 1 * (canvasHeight / 1080);
            ctx.fillRect(-elW / 2, -elH / 2, elW, elH);
            ctx.strokeRect(-elW / 2, -elH / 2, elW, elH);

            ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.font = `${13 * (canvasHeight / 1080)}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Image', 0, 0);
          }

          ctx.restore();
        }
      }
    }

    ctx.restore();
  }
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  frame: number,
  timeline: Timeline,
  activeVideoClipId?: string | null
) {
  // 1. Clear the canvas
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);

  const state = useTimelineStore.getState();
  const isPlaying = state.isPlaying;
  const fps = timeline.fps || 30;

  // Check if any track is soloed
  const anySolo = timeline.tracks.some((t) => t.type === 'video' && t.solo);

  // 2. Render track by track from bottom (index 0) to top
  for (let i = 0; i < timeline.tracks.length; i++) {
    const track = timeline.tracks[i];
    if (track.type !== 'video' || track.hidden) continue;
    if (anySolo && !track.solo) continue; // skip non-soloed tracks

    // Check if it is a child of any group
    const isChild = timeline.tracks.some(
      (t) => t.isGroup && t.groupedTrackIds?.includes(track.id)
    );
    if (isChild) continue;

    if (track.isGroup) {
      // Create offscreen canvas for group folder rendering
      const offscreenCanvas = document.createElement('canvas');
      offscreenCanvas.width = canvasWidth;
      offscreenCanvas.height = canvasHeight;
      const offscreenCtx = offscreenCanvas.getContext('2d');
      
      if (offscreenCtx && track.groupedTrackIds) {
        // Draw child tracks of group onto offscreen canvas
        const childTracks = timeline.tracks.filter(
          (t) => track.groupedTrackIds!.includes(t.id) && t.type === 'video' && !t.hidden
        );
        for (const childTrack of childTracks) {
          if (anySolo && !childTrack.solo) continue;
          renderTrackClips(offscreenCtx, canvasWidth, canvasHeight, frame, childTrack, fps, isPlaying, activeVideoClipId);
        }

        // Composite offscreen group canvas onto main context applying group opacity and blend mode
        ctx.save();
        ctx.globalAlpha = track.trackOpacity !== undefined ? track.trackOpacity : 1.0;
        if (track.blendMode && track.blendMode !== 'normal') {
          ctx.globalCompositeOperation = track.blendMode as GlobalCompositeOperation;
        } else {
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(offscreenCanvas, 0, 0);
        ctx.restore();
      }
    } else {
      // Standalone track
      renderTrackClips(ctx, canvasWidth, canvasHeight, frame, track, fps, isPlaying, activeVideoClipId);
    }
  }
}
