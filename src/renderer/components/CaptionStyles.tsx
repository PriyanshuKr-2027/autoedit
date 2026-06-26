import React from 'react';

export type CaptionStyleName =
  | 'NeonPop'
  | 'HinglishFire'
  | 'KaraokeGlow'
  | 'SubtitleClean'
  | 'TikTokBold'
  | 'WhisperFade'
  | 'SocialPop'
  | 'MinimalistLine';

export interface CaptionWordProps {
  word: string;
  isActive: boolean;
  style: CaptionStyleName;
}

// ─── 1. NeonPop ────────────────────────────────────────────────────────────────
// Bright neon colors (cyan/magenta), glow text-shadow, bold, centered
function NeonPop({ word, isActive }: CaptionWordProps) {
  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: "'Outfit', 'Inter', sans-serif",
        fontWeight: 900,
        fontSize: '2.2em',
        letterSpacing: '0.04em',
        color: isActive ? '#00f0ff' : '#ff00cc',
        textShadow: isActive
          ? '0 0 8px #00f0ff, 0 0 20px #00f0ff88, 0 0 40px #00f0ff44'
          : '0 0 6px #ff00cc88',
        transition: 'color 0.12s ease, text-shadow 0.12s ease',
        padding: '0 0.15em',
        textTransform: 'uppercase',
      }}
    >
      {word}
    </span>
  );
}

// ─── 2. HinglishFire ───────────────────────────────────────────────────────────
// Gradient text (orange→red), large font, uppercase
function HinglishFire({ word, isActive }: CaptionWordProps) {
  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: "'Outfit', 'Impact', sans-serif",
        fontWeight: 900,
        fontSize: '2.4em',
        letterSpacing: '0.02em',
        textTransform: 'uppercase',
        padding: '0 0.1em',
        background: isActive
          ? 'linear-gradient(135deg, #ff6a00 0%, #ee0979 100%)'
          : 'linear-gradient(135deg, #ff9a44 0%, #fc6076 100%)',
        WebkitBackgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        backgroundClip: 'text',
        filter: isActive ? 'drop-shadow(0 2px 8px #ff6a0088)' : 'none',
        transition: 'filter 0.12s ease',
        opacity: isActive ? 1 : 0.7,
      }}
    >
      {word}
    </span>
  );
}

// ─── 3. KaraokeGlow ────────────────────────────────────────────────────────────
// Word-by-word highlight in gold, white for inactive
function KaraokeGlow({ word, isActive }: CaptionWordProps) {
  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: "'Inter', sans-serif",
        fontWeight: 700,
        fontSize: '2em',
        letterSpacing: '0.03em',
        color: isActive ? '#ffd700' : '#ffffff',
        textShadow: isActive
          ? '0 0 10px #ffd70099, 0 0 25px #ffd70044'
          : '0 1px 4px rgba(0,0,0,0.7)',
        transition: 'color 0.08s ease, text-shadow 0.08s ease',
        padding: '0 0.12em',
        transform: isActive ? 'scale(1.08)' : 'scale(1)',
        transformOrigin: 'center bottom',
      }}
    >
      {word}
    </span>
  );
}

// ─── 4. SubtitleClean ──────────────────────────────────────────────────────────
// White text, dark semi-transparent background box, bottom of screen
function SubtitleClean({ word, isActive }: CaptionWordProps) {
  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: "'Inter', 'Roboto', sans-serif",
        fontWeight: 500,
        fontSize: '1.7em',
        color: isActive ? '#ffffff' : '#dddddd',
        backgroundColor: 'rgba(0,0,0,0.72)',
        borderRadius: '3px',
        padding: '0.05em 0.3em',
        margin: '0 0.08em',
        transition: 'color 0.1s ease',
        backdropFilter: 'blur(2px)',
      }}
    >
      {word}
    </span>
  );
}

// ─── 5. TikTokBold ─────────────────────────────────────────────────────────────
// Large bold white text, black stroke, centered lower-third
function TikTokBold({ word, isActive }: CaptionWordProps) {
  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: "'Outfit', 'Impact', sans-serif",
        fontWeight: 900,
        fontSize: '2.6em',
        letterSpacing: '0.01em',
        color: isActive ? '#ffffff' : '#f0f0f0',
        WebkitTextStroke: '3px #000000',
        paintOrder: 'stroke fill',
        textShadow: '2px 4px 8px rgba(0,0,0,0.6)',
        padding: '0 0.1em',
        transition: 'color 0.1s ease',
        transform: isActive ? 'scale(1.05)' : 'scale(1)',
        transformOrigin: 'center bottom',
      }}
    >
      {word}
    </span>
  );
}

// ─── 6. WhisperFade ────────────────────────────────────────────────────────────
// Small italic text, low opacity, elegant serif
function WhisperFade({ word, isActive }: CaptionWordProps) {
  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: "'Georgia', 'Times New Roman', serif",
        fontStyle: 'italic',
        fontWeight: 400,
        fontSize: '1.4em',
        letterSpacing: '0.06em',
        color: '#e8e0d0',
        opacity: isActive ? 1 : 0.35,
        textShadow: isActive ? '0 1px 8px rgba(255,255,220,0.4)' : 'none',
        transition: 'opacity 0.2s ease, text-shadow 0.2s ease',
        padding: '0 0.2em',
      }}
    >
      {word}
    </span>
  );
}

// ─── 7. SocialPop ──────────────────────────────────────────────────────────────
// Emoji-friendly, colorful background boxes per word
const SOCIAL_COLORS = ['#ff6b6b', '#feca57', '#48dbfb', '#ff9ff3', '#54a0ff', '#5f27cd', '#01abc1', '#ff9f43'];

function SocialPop({ word, isActive }: CaptionWordProps) {
  // derive a stable color from the word string
  const colorIdx =
    word.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % SOCIAL_COLORS.length;
  const bg = SOCIAL_COLORS[colorIdx];

  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: "'Outfit', 'Inter', sans-serif",
        fontWeight: 800,
        fontSize: '2em',
        color: '#ffffff',
        backgroundColor: isActive ? bg : 'rgba(0,0,0,0.55)',
        borderRadius: '8px',
        padding: '0.05em 0.35em',
        margin: '0 0.1em',
        transition: 'background-color 0.12s ease, transform 0.12s ease',
        transform: isActive ? 'scale(1.1) rotate(-1deg)' : 'scale(1)',
        boxShadow: isActive ? `0 4px 16px ${bg}88` : 'none',
      }}
    >
      {word}
    </span>
  );
}

// ─── 8. MinimalistLine ─────────────────────────────────────────────────────────
// Thin sans-serif, animated underline on active word
function MinimalistLine({ word, isActive }: CaptionWordProps) {
  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: "'Inter', 'Roboto', sans-serif",
        fontWeight: 300,
        fontSize: '1.8em',
        letterSpacing: '0.07em',
        color: '#ffffff',
        opacity: isActive ? 1 : 0.55,
        padding: '0 0.15em',
        borderBottom: isActive ? '2px solid #ffffff' : '2px solid transparent',
        transition: 'opacity 0.15s ease, border-color 0.15s ease',
        textTransform: 'lowercase',
      }}
    >
      {word}
    </span>
  );
}

// ─── Registry ─────────────────────────────────────────────────────────────────

const STYLE_MAP: Record<CaptionStyleName, React.FC<CaptionWordProps>> = {
  NeonPop,
  HinglishFire,
  KaraokeGlow,
  SubtitleClean,
  TikTokBold,
  WhisperFade,
  SocialPop,
  MinimalistLine,
};

export function CaptionWord(props: CaptionWordProps) {
  const Component = STYLE_MAP[props.style] ?? SubtitleClean;
  return <Component {...props} />;
}

// ─── Style metadata for UI pickers ────────────────────────────────────────────

export interface CaptionStyleMeta {
  name: CaptionStyleName;
  label: string;
  description: string;
  emoji: string;
}

export const CAPTION_STYLE_OPTIONS: CaptionStyleMeta[] = [
  { name: 'NeonPop',       label: 'Neon Pop',       description: 'Glowing cyan/magenta, club vibes', emoji: '💥' },
  { name: 'HinglishFire',  label: 'Hinglish Fire',  description: 'Orange→red gradient blaze',        emoji: '🔥' },
  { name: 'KaraokeGlow',   label: 'Karaoke Glow',   description: 'Gold highlight, word-by-word',     emoji: '🎤' },
  { name: 'SubtitleClean', label: 'Subtitle Clean',  description: 'Classic dark-box subtitles',       emoji: '📺' },
  { name: 'TikTokBold',    label: 'TikTok Bold',     description: 'Big white stroked text',           emoji: '🎵' },
  { name: 'WhisperFade',   label: 'Whisper Fade',    description: 'Elegant italic serif',             emoji: '🌙' },
  { name: 'SocialPop',     label: 'Social Pop',      description: 'Colorful boxes per word',          emoji: '🎨' },
  { name: 'MinimalistLine', label: 'Minimalist',     description: 'Thin underline highlight',         emoji: '✦'  },
];
