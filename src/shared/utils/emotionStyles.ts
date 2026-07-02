import { EmotionLabel, SubtitleStyle } from '../types/subtitle';

export const DEFAULT_EMOTION_STYLES: Record<EmotionLabel, Partial<SubtitleStyle>> = {
  excited: { color: '#FFD700', fontWeight: 900, activeWordScale: 1.25, animation: 'pop' },
  happy: { color: '#FFFFFF', highlightColor: '#FF69B4', animation: 'word-highlight' },
  angry: { color: '#FF3B30', fontWeight: 900, strokeColor: '#000', textShadow: '0 0 12px rgba(255,59,48,0.6)' },
  sad: { color: 'rgba(255,255,255,0.75)', fontWeight: 400, animation: 'fade-in', activeWordScale: 1.0 },
  fearful: { color: '#B39DDB', animation: 'fade-in', textShadow: '0 0 8px rgba(179,157,219,0.5)' },
  surprised: { color: '#00FFE0', activeWordScale: 1.3, animation: 'pop' },
  sarcastic: { fontFamily: 'Caveat', color: '#FFFFFF', italic: true } as any,
  serious: { color: '#FFFFFF', backgroundColor: 'rgba(0,0,0,0.7)', animation: 'none' },
  urgent: { color: '#FF3B30', activeWordScale: 1.2, animation: 'word-highlight' },
  neutral: {}, // Inherits base style unchanged
};

export function resolveEmotionStyle(
  baseStyle: SubtitleStyle,
  dominantEmotion?: EmotionLabel
): SubtitleStyle {
  if (!baseStyle.emotionAware || !dominantEmotion) {
    return baseStyle;
  }

  const defaultEmotionStyle = DEFAULT_EMOTION_STYLES[dominantEmotion] || {};
  const userOverride = baseStyle.emotionStyleMap?.[dominantEmotion] || {};

  return {
    ...baseStyle,
    ...defaultEmotionStyle,
    ...userOverride,
  };
}
