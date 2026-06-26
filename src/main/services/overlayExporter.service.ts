import { Clip } from '../../shared/types/timeline';
import { Overlay } from '../../shared/types/overlay';

let tempLabelCounter = 0;
function getTempLabel(prefix: string): string {
  return `${prefix}_ov_${tempLabelCounter++}`;
}

function toEven(n: number): number {
  return n % 2 === 0 ? n : n + 1;
}

function hexToN(hex: string): { r: number; g: number; b: number } {
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean.split('').map((c) => c + c).join('');
  }
  const r = parseInt(clean.substring(0, 2), 16) / 255;
  const g = parseInt(clean.substring(2, 4), 16) / 255;
  const b = parseInt(clean.substring(4, 6), 16) / 255;
  return {
    r: isNaN(r) ? 0 : r,
    g: isNaN(g) ? 0 : g,
    b: isNaN(b) ? 0 : b,
  };
}

/**
 * Builds FFmpeg filter graph parts to apply all active overlays on a clip.
 * Returns the filter lines and the final output label to chain into the next step.
 */
export function buildOverlayFilters(
  clip: Clip,
  inputLabel: string,
  fps: number,
  outW: number,
  outH: number,
  finalOutputLabel?: string
): { filters: string[]; outputLabel: string } {
  const filters: string[] = [];
  let currentLabel = inputLabel;

  if (!clip.overlays || clip.overlays.length === 0) {
    return { filters, outputLabel: currentLabel };
  }

  const activeOverlays = clip.overlays.filter((o) => o.enabled);
  if (activeOverlays.length === 0) {
    return { filters, outputLabel: currentLabel };
  }

  // Ensure currentLabel is wrapped in brackets if it isn't already
  if (!currentLabel.startsWith('[')) {
    currentLabel = `[${currentLabel}]`;
  }

  activeOverlays.forEach((overlay, index) => {
    const isLast = index === activeOverlays.length - 1;
    const nextLabel = isLast && finalOutputLabel ? finalOutputLabel : getTempLabel(`overlay_${overlay.type}`);

    // ─── 1. COLOR GRADE OVERLAY ──────────────────────────────────────────────
    if (overlay.type === 'color-grade' && overlay.colorGrade) {
      const cg = overlay.colorGrade;
      const subFilters: string[] = [];

      // A. Brightness, Contrast, Saturation
      const b = cg.brightness || 0;
      const c = cg.contrast || 0;
      const s = cg.saturation || 0;
      if (b !== 0 || c !== 0 || s !== 0) {
        subFilters.push(
          `eq=brightness=${(b / 100).toFixed(3)}:contrast=${(1 + c / 100).toFixed(3)}:saturation=${(1 + s / 100).toFixed(3)}`
        );
      }

      // B. Temperature and Tint (using colorbalance)
      const t = cg.temperature || 0;
      const tint = cg.tint || 0;
      if (t !== 0 || tint !== 0) {
        // Temperature affects red (warm) and blue (cool)
        // Tint affects red/blue (magenta) and green
        const r = (t / 200 + tint / 200).toFixed(3);
        const g = (-tint / 200).toFixed(3);
        const bl = (-t / 200 + tint / 200).toFixed(3);
        subFilters.push(`colorbalance=rm=${r}:gm=${g}:bm=${bl}`);
      }

      // C. Highlights, Shadows, and Cinematic Fade (using curves)
      const f = cg.fade || 0;
      const sh = cg.shadows || 0;
      const hl = cg.highlights || 0;
      if (f !== 0 || sh !== 0 || hl !== 0) {
        const blackPointY = (f / 100 * 0.1).toFixed(3);
        const shadowPointY = (0.25 + (sh / 100) * 0.1).toFixed(3);
        const highlightPointY = (0.75 + (hl / 100) * 0.1).toFixed(3);
        subFilters.push(
          `curves=all='0/${blackPointY} 0.25/${shadowPointY} 0.75/${highlightPointY} 1/1'`
        );
      }

      // D. Sharpen (using unsharp)
      const shp = cg.sharpen || 0;
      if (shp > 0) {
        subFilters.push(
          `unsharp=luma_msize_x=5:luma_msize_y=5:luma_amount=${(shp / 100).toFixed(2)}`
        );
      }

      if (subFilters.length > 0) {
        filters.push(`${currentLabel}${subFilters.join(',')}[${nextLabel}]`);
        currentLabel = `[${nextLabel}]`;
      }
    }

    // ─── 2. LUT OVERLAY (with Dry/Wet intensity blend) ───────────────────────
    else if (overlay.type === 'lut' && overlay.lut && overlay.lut.cubePath) {
      const intensity = overlay.lut.intensity !== undefined ? overlay.lut.intensity : 1.0;
      const splitLabel1 = getTempLabel('lutsplit1');
      const splitLabel2 = getTempLabel('lutsplit2');
      const luttedLabel = getTempLabel('lutted');

      // Escaping path for FFmpeg windows environment
      const escapedPath = overlay.lut.cubePath.replace(/\\/g, '/').replace(/:/g, '\\\\:');

      // Split current stream
      filters.push(`${currentLabel}split[${splitLabel1}][${splitLabel2}]`);

      // Apply LUT on wet branch
      filters.push(`[${splitLabel2}]lut3d=file='${escapedPath}':interp=trilinear[${luttedLabel}]`);

      // Blend wet branch back onto dry branch
      filters.push(
        `[${splitLabel1}][${luttedLabel}]blend=all_expr='A*(1-${intensity})+B*${intensity}'[${nextLabel}]`
      );
      currentLabel = `[${nextLabel}]`;
    }

    // ─── 3. VIGNETTE OVERLAY ─────────────────────────────────────────────────
    else if (overlay.type === 'vignette' && overlay.vignette) {
      const vig = overlay.vignette;
      const strength = vig.strength !== undefined ? vig.strength : 50;
      // vignette filter: strength is mapped to angle
      filters.push(`${currentLabel}vignette=angle=PI/4*${strength / 100}[${nextLabel}]`);
      currentLabel = `[${nextLabel}]`;
    }

    // ─── 4. BLUR OVERLAY ─────────────────────────────────────────────────────
    else if (overlay.type === 'blur' && overlay.blur) {
      const blr = overlay.blur;
      const strength = blr.strength !== undefined ? blr.strength : 20;

      if (blr.type === 'motion') {
        // Approximate motion blur by mixing consecutive frames
        filters.push(`${currentLabel}tmix=frames=3[${nextLabel}]`);
      } else {
        // Gaussian blur
        filters.push(`${currentLabel}gblur=sigma=${(strength / 5).toFixed(2)}[${nextLabel}]`);
      }
      currentLabel = `[${nextLabel}]`;
    }

    // ─── 5. CHROMA KEY OVERLAY ───────────────────────────────────────────────
    else if (overlay.type === 'chroma-key' && overlay.chromaKey) {
      const ck = overlay.chromaKey;
      const color = ck.color || '0x00ff00';
      const similarity = ((ck.threshold || 20) / 100).toFixed(3);
      const blend = ((ck.smoothness || 10) / 100).toFixed(3);

      filters.push(`${currentLabel}chromakey=${color}:${similarity}:${blend}[${nextLabel}]`);
      currentLabel = `[${nextLabel}]`;
    }

    // ─── 6. DUOTONE OVERLAY ──────────────────────────────────────────────────
    else if (overlay.type === 'duotone' && overlay.duotone) {
      const duo = overlay.duotone;
      const shadow = hexToN(duo.shadowColor || '#000000');
      const highlight = hexToN(duo.highlightColor || '#ffffff');

      // Curves mapping: shadows (x=0) map to shadow color, highlights (x=1) map to highlight color
      filters.push(
        `${currentLabel}curves=r='0/${shadow.r.toFixed(3)} 1/${highlight.r.toFixed(3)}':g='0/${shadow.g.toFixed(3)} 1/${highlight.g.toFixed(3)}':b='0/${shadow.b.toFixed(3)} 1/${highlight.b.toFixed(3)}'[${nextLabel}]`
      );
      currentLabel = `[${nextLabel}]`;
    }

    // ─── 7. NOISE / film GRAIN OVERLAY ──────────────────────────────────────
    else if (overlay.type === 'noise-grain' && overlay.grain) {
      const grain = overlay.grain;
      const strength = grain.strength || 10;
      // noise filter: alls represents strength of luma/chroma noise, allf=t represents temporal noise (grain)
      const formattedStrength = Math.round(strength / 2);
      filters.push(`${currentLabel}noise=alls=${formattedStrength}:allf=t[${nextLabel}]`);
      currentLabel = `[${nextLabel}]`;
    }

    // ─── 8. LOGO / WATERMARK OVERLAY (loads file directly inside graph) ──────
    else if (overlay.type === 'logo-watermark' && overlay.logoWatermark) {
      const lw = overlay.logoWatermark;
      if (lw.imagePath) {
        const escapedPath = lw.imagePath.replace(/\\/g, '/').replace(/:/g, '\\\\:');
        const scale = lw.scale || 0.3;
        const logoLabel = getTempLabel('logo');

        let overlayPos = 'x=10:y=10';
        if (lw.position === 'top-right') {
          overlayPos = 'x=W-w-10:y=10';
        } else if (lw.position === 'bottom-left') {
          overlayPos = 'x=10:y=H-h-10';
        } else if (lw.position === 'bottom-right') {
          overlayPos = 'x=W-w-10:y=H-h-10';
        } else if (lw.position === 'center') {
          overlayPos = 'x=(W-w)/2:y=(H-h)/2';
        } else if (lw.position === 'custom') {
          overlayPos = `x=${(lw.x || 0.1) * outW}:y=${(lw.y || 0.1) * outH}`;
        }

        // Movie filter reads the logo asset directly, scales it, then composites it
        filters.push(
          `movie='${escapedPath}',scale=iw*${scale}:-1[${logoLabel}];${currentLabel}[${logoLabel}]overlay=${overlayPos}[${nextLabel}]`
        );
        currentLabel = `[${nextLabel}]`;
      }
    }

    // ─── 9. PICTURE IN PICTURE OVERLAY (PiP) ─────────────────────────────────
    else if (overlay.type === 'picture-in-picture' && overlay.pictureInPicture) {
      const pip = overlay.pictureInPicture;
      if (pip.sourceClipId) {
        const safeSrcId = pip.sourceClipId.replace(/[^a-zA-Z0-9]/g, '_');
        const scale = pip.scale || 0.25;
        const pipW = toEven(Math.round(scale * outW));
        const pipH = toEven(Math.round(scale * outH));

        let pipX = '10';
        let pipY = '10';
        if (pip.position === 'top-right') {
          pipX = 'W-w-10';
          pipY = '10';
        } else if (pip.position === 'bottom-left') {
          pipX = '10';
          pipY = 'H-h-10';
        } else if (pip.position === 'bottom-right') {
          pipX = 'W-w-10';
          pipY = 'H-h-10';
        }

        const pipScaledLabel = getTempLabel('pip_scaled');

        // Scales the source clip track stream [v_safeSrcId] and overlays it onto the current label
        filters.push(
          `[v${safeSrcId}]scale=${pipW}:${pipH}[${pipScaledLabel}];${currentLabel}[${pipScaledLabel}]overlay=${pipX}:${pipY}[${nextLabel}]`
        );
        currentLabel = `[${nextLabel}]`;
      }
    }
  });

  return { filters, outputLabel: currentLabel };
}
