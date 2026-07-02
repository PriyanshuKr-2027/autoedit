import React, { useMemo } from 'react';
import { useSubtitleStore } from '../store/subtitleStore';
import { useTimelineStore } from '../store/timelineStore';
import { SubtitleSegment, SubtitleStyle } from '../../shared/types/subtitle';
import { resolveEmotionStyle } from '../../shared/utils/emotionStyles';


// ── Active word index calculation ─────────────────────────────────────────────
function getActiveWordIndex(seg: SubtitleSegment, timeSec: number): number {
  if (!seg.words || seg.words.length === 0) {
    // Estimate proportionally
    const words = seg.text.trim().split(/\s+/);
    const duration = seg.endSec - seg.startSec;
    const pos = timeSec - seg.startSec;
    return Math.min(Math.floor((pos / duration) * words.length), words.length - 1);
  }
  return seg.words.findIndex((w) => timeSec >= w.startSec && timeSec <= w.endSec);
}

// ── Apply style to CSS object ─────────────────────────────────────────────────
function buildContainerStyle(
  style: SubtitleStyle,
  canvasHeight: number
): React.CSSProperties {
  let top = '88%';
  if (style.position === 'top') top = '5%';
  else if (style.position === 'center') top = '50%';
  else if (style.position === 'custom' && style.customY !== undefined) {
    top = `${style.customY * 100}%`;
  }

  return {
    position: 'absolute',
    left: '50%',
    top,
    transform: 'translate(-50%, -50%)',
    width: '90%',
    textAlign: style.textAlign || 'center',
    pointerEvents: 'none',
    zIndex: 30,
  };
}

function buildWordStyle(
  style: SubtitleStyle,
  canvasHeight: number,
  isActive: boolean
): React.CSSProperties {
  const scale = style.activeWordScale || 1.1;
  const fontSize = (style.fontSize || 36) * (canvasHeight / 1080);
  const strokeStr = style.strokeColor && style.strokeWidth
    ? `${Array(5).fill(0).map((_, i) => `${-style.strokeWidth!+i*style.strokeWidth!/2}px ${-style.strokeWidth!+i*style.strokeWidth!/2}px 0 ${style.strokeColor}`).join(', ')}`
    : undefined;

  // Build -webkit-text-stroke for modern stroke
  const webkitStroke = style.strokeColor && style.strokeWidth
    ? `${style.strokeWidth}px ${style.strokeColor}`
    : undefined;

  return {
    display: 'inline-block',
    fontFamily: style.fontFamily || 'Inter, sans-serif',
    fontSize: `${fontSize}px`,
    fontWeight: style.fontWeight || 500,
    color: isActive && style.animation === 'word-highlight'
      ? (style.highlightColor || '#FFD700')
      : style.color || '#FFFFFF',
    textShadow: style.textShadow || undefined,
    transform: isActive && style.animation === 'word-highlight'
      ? `scale(${scale})`
      : 'scale(1)',
    transformOrigin: 'center bottom',
    transition: 'transform 0.08s ease-out, color 0.08s ease-out',
    opacity: !isActive && style.animation === 'word-highlight' ? 0.7 : 1.0,
    WebkitTextStroke: webkitStroke,
    padding: '0 2px',
    lineHeight: 1.3,
    whiteSpace: 'nowrap',
  };
}

function buildSegmentBgStyle(style: SubtitleStyle): React.CSSProperties | undefined {
  if (!style.backgroundColor) return undefined;
  const hex = style.backgroundColor;
  const opacity = style.backgroundOpacity ?? 0.75;
  return {
    display: 'inline-block',
    backgroundColor: hex,
    opacity,
    borderRadius: style.borderRadius ? `${style.borderRadius}px` : undefined,
    padding: style.padding ? `${style.padding}px ${style.padding * 1.5}px` : '4px 12px',
  };
}

// ── Word-by-word karaoke row ──────────────────────────────────────────────────
function KaraokeRow({
  seg,
  style,
  timeSec,
  canvasHeight,
}: {
  seg: SubtitleSegment;
  style: SubtitleStyle;
  timeSec: number;
  canvasHeight: number;
}) {
  const words = seg.words ? seg.words.map((w) => w.word) : seg.text.trim().split(/\s+/);
  const activeIdx = getActiveWordIndex(seg, timeSec);

  return (
    <div style={{ textAlign: style.textAlign || 'center', lineHeight: 1.4 }}>
      {words.map((word, i) => (
        <span key={i} style={buildWordStyle(style, canvasHeight, i === activeIdx)}>
          {word}{' '}
        </span>
      ))}
    </div>
  );
}

// ── Standard (non-karaoke) text row ──────────────────────────────────────────
function PlainRow({
  seg,
  style,
  canvasHeight,
}: {
  seg: SubtitleSegment;
  style: SubtitleStyle;
  canvasHeight: number;
}) {
  const bgStyle = buildSegmentBgStyle(style);

  const textElem = (
    <span
      style={{
        fontFamily: style.fontFamily || 'Inter, sans-serif',
        fontSize: `${(style.fontSize || 36) * (canvasHeight / 1080)}px`,
        fontWeight: style.fontWeight || 500,
        color: style.color || '#FFFFFF',
        textShadow: style.textShadow || undefined,
        WebkitTextStroke: style.strokeColor && style.strokeWidth
          ? `${style.strokeWidth}px ${style.strokeColor}`
          : undefined,
        letterSpacing: '-0.01em',
      }}
    >
      {seg.text}
    </span>
  );

  if (bgStyle) {
    return <div style={bgStyle}>{textElem}</div>;
  }
  return <div>{textElem}</div>;
}

// ── Main SubtitleRenderer ─────────────────────────────────────────────────────
export default function SubtitleRenderer({
  canvasWidth,
  canvasHeight,
}: {
  canvasWidth: number;
  canvasHeight: number;
}) {
  const tracks = useSubtitleStore((s) => s.tracks);
  const activeTrackId = useSubtitleStore((s) => s.activeTrackId);
  const playheadFrame = useTimelineStore((s) => s.playheadFrame);
  const fps = useTimelineStore((s) => s.fps);

  const timeSec = playheadFrame / fps;

  const activeTrack = activeTrackId ? tracks[activeTrackId] : null;

  const activeSeg = useMemo(() => {
    if (!activeTrack) return null;
    return activeTrack.segments.find(
      (s) => timeSec >= s.startSec && timeSec <= s.endSec
    ) ?? null;
  }, [activeTrack, timeSec]);

  if (!activeTrack || !activeSeg || canvasHeight === 0) return null;

  // Resolve emotion style dynamically
  const baseStyle = activeSeg.style || activeTrack.defaultStyle;
  const style = resolveEmotionStyle(baseStyle, activeSeg.dominantEmotion);

  // Dynamically inject font if needed (e.g. Caveat)
  if (style.fontFamily && style.fontFamily !== 'Inter') {
    const fontId = `font-${style.fontFamily.replace(/\s+/g, '-')}`;
    if (!document.getElementById(fontId)) {
      const link = document.createElement('link');
      link.id = fontId;
      link.rel = 'stylesheet';
      link.href = `https://fonts.googleapis.com/css2?family=${style.fontFamily.replace(/\s+/g, '+')}:wght@400;700&display=swap`;
      document.head.appendChild(link);
    }
  }

  const containerStyle = buildContainerStyle(style, canvasHeight);
  const isKaraoke = style.animation === 'word-highlight';

  return (
    <div style={containerStyle}>
      {isKaraoke ? (
        <KaraokeRow
          seg={activeSeg}
          style={style}
          timeSec={timeSec}
          canvasHeight={canvasHeight}
        />
      ) : (
        <PlainRow
          seg={activeSeg}
          style={style}
          canvasHeight={canvasHeight}
        />
      )}
    </div>
  );
}
