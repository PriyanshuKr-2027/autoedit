import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { TextStyle } from '../../shared/types/timeline';
import { TextAnimation, TextAnimationPreset } from '../../shared/types/textAnimation';

interface TextAnimationsProps {
  text: string;
  style: TextStyle;
  animation: TextAnimation;
  currentTime: number; // in seconds
  startTime: number;    // in seconds
  endTime: number;      // in seconds
  isPlaying: boolean;
  previewScale?: number; // e.g. 0.3 for picker card
}

const GLITCH_CSS = `
@keyframes clipai-glitch {
  0% { text-shadow: none; }
  20% { text-shadow: -3px 0 0 #00ffff, 3px 0 0 #ff00ff; }
  21% { text-shadow: none; }
  70% { text-shadow: 3px 2px 0 #00ffff, -3px -2px 0 #ff00ff; }
  71% { text-shadow: none; }
  100% { text-shadow: none; }
}
.clipai-glitch-active {
  animation: clipai-glitch 3s infinite linear;
}
@keyframes clipai-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}
.clipai-shimmer-active {
  background: linear-gradient(90deg, currentColor 25%, rgba(255,255,255,0.8) 50%, currentColor 75%);
  background-size: 200% 100%;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  animation: clipai-shimmer 2s infinite linear;
}
`;

// Helper to interpolate keyframe times & values
function interpolateKeyframes(
  progress: number,
  times: number[],
  values: number[]
): number {
  if (progress <= times[0]) return values[0];
  if (progress >= times[times.length - 1]) return values[values.length - 1];

  for (let i = 0; i < times.length - 1; i++) {
    if (progress >= times[i] && progress <= times[i + 1]) {
      const t0 = times[i];
      const t1 = times[i + 1];
      const v0 = values[i];
      const v1 = values[i + 1];
      const t = (progress - t0) / (t1 - t0);
      return v0 + (v1 - v0) * t;
    }
  }
  return values[values.length - 1];
}

export default function TextAnimations({
  text,
  style,
  animation,
  currentTime,
  startTime,
  endTime,
  isPlaying,
  previewScale = 1.0,
}: TextAnimationsProps) {
  const {
    preset,
    duration = 0.6,
    delay = 0,
    stagger = 0.05,
    exitPreset = 'none',
    exitDuration = 0.6,
  } = animation;

  const timeOffset = Math.max(0, currentTime - startTime);
  const clipDuration = endTime - startTime;
  const isExit = exitPreset !== 'none' && timeOffset > clipDuration - exitDuration;

  // For scramble animation, we need a local trigger when currentTime changes
  const [scrambledText, setScrambledText] = useState(text);

  // Scramble implementation
  useEffect(() => {
    if (preset !== 'scramble') return;
    const symbols = "!\"#$%&'*+,-./0-9:;<=>?@A-Z[\\]^_`";
    const entranceDuration = duration;

    if (timeOffset <= delay) {
      setScrambledText(' '.repeat(text.length));
      return;
    }

    const elapsed = timeOffset - delay;
    const progress = Math.min(1, elapsed / entranceDuration);
    const charsToReveal = Math.floor(progress * text.length);

    if (charsToReveal >= text.length) {
      setScrambledText(text);
      return;
    }

    // Scrambled representation
    let result = '';
    for (let i = 0; i < text.length; i++) {
      if (i < charsToReveal) {
        result += text[i];
      } else if (text[i] === ' ') {
        result += ' ';
      } else {
        const randSymbol = symbols[Math.floor(Math.random() * symbols.length)];
        result += randSymbol;
      }
    }
    setScrambledText(result);
  }, [preset, text, timeOffset, duration, delay, isPlaying]);

  // Inject CSS styles for Glitch and Shimmer animations
  useEffect(() => {
    const styleId = 'clipai-text-animation-keyframes';
    if (!document.getElementById(styleId)) {
      const styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.innerHTML = GLITCH_CSS;
      document.head.appendChild(styleEl);
    }
  }, []);

  // Helper to parse hex/rgba colors
  const getRgbaColor = (hex: string, opacity: number): string => {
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
  };

  // Advanced background style
  let bgStyle: React.CSSProperties = {};
  if (style.backgroundStyle && style.backgroundStyle.type !== 'none') {
    const bs = style.backgroundStyle;
    bgStyle.borderRadius = bs.borderRadius !== undefined ? `${bs.borderRadius * previewScale}px` : '4px';
    bgStyle.padding = bs.padding !== undefined ? `${bs.padding * previewScale}px ${bs.padding * 2 * previewScale}px` : '4px 8px';
    
    if (bs.type === 'solid') {
      bgStyle.backgroundColor = getRgbaColor(bs.color || '#000000', bs.opacity !== undefined ? bs.opacity : 1.0);
    } else if (bs.type === 'gradient') {
      bgStyle.backgroundImage = bs.gradient;
    } else if (bs.type === 'blur-box') {
      bgStyle.backgroundColor = bs.color || 'rgba(255, 255, 255, 0.1)';
      bgStyle.backdropFilter = `blur(${8 * previewScale}px)`;
      bgStyle.WebkitBackdropFilter = `blur(${8 * previewScale}px)`;
    } else if (bs.type === 'neon-glow') {
      const color = bs.color || '#00FFE0';
      bgStyle.boxShadow = `0 0 ${15 * previewScale}px ${color}`;
      bgStyle.backgroundColor = 'transparent';
    } else if (bs.type === 'outline-only') {
      const color = bs.color || '#ffffff';
      bgStyle.border = `${2 * previewScale}px solid ${color}`;
      bgStyle.backgroundColor = 'transparent';
    }
  } else {
    bgStyle.backgroundColor = style.backgroundColor || 'transparent';
    bgStyle.padding = '4px 8px';
    bgStyle.borderRadius = '4px';
  }

  // Set style mappings
  const containerStyle: React.CSSProperties = {
    fontFamily: style.fontFamily || 'Inter',
    fontSize: `${style.fontSize * previewScale}px`,
    color: style.color || '#ffffff',
    textAlign: style.alignment || 'center',
    fontWeight: style.fontWeight || (style.bold ? 'bold' : 'normal'),
    fontStyle: style.italic ? 'italic' : 'normal',
    display: 'inline-block',
    whiteSpace: 'pre-wrap',
    lineHeight: '1.2',
    textTransform: style.textTransform || 'none',
    textShadow: style.textShadow || 'none',
    letterSpacing: style.letterSpacing || 'normal',
    borderBottom: style.borderBottom || 'none',
    WebkitTextStroke: style.strokeWidth ? `${style.strokeWidth * previewScale}px ${style.strokeColor || '#000000'}` : undefined,
    ...bgStyle,
  };

  // Split options
  const words = text.split(/\s+/);
  const chars = text.split('');

  // ─────────────────────────────────────────────────────────────────────────────
  // Static calculations for Scrubbing/Paused state
  // ─────────────────────────────────────────────────────────────────────────────
  const getStaticEntranceValue = (
    itemIndex: number,
    itemPreset: TextAnimationPreset
  ) => {
    const elapsed = timeOffset - delay;
    const itemStagger = itemPreset === 'word-by-word' ? 0.15 : stagger;
    const startOffset = itemIndex * itemStagger;
    const progress = Math.min(1, Math.max(0, (elapsed - startOffset) / duration));

    switch (itemPreset) {
      case 'fade-in':
        return { opacity: progress };
      case 'slide-up':
        return { opacity: progress, y: 40 * (1 - progress) };
      case 'slide-down':
        return { opacity: progress, y: -40 * (1 - progress) };
      case 'slide-left':
        return { opacity: progress, x: 60 * (1 - progress) };
      case 'slide-right':
        return { opacity: progress, x: -60 * (1 - progress) };
      case 'zoom-in':
        return { opacity: progress, scale: 0.5 + 0.5 * progress };
      case 'zoom-bounce': {
        const valTimes = [0, 0.5, 0.7, 0.85, 1];
        const valScales = [0, 1.2, 0.9, 1.05, 1];
        const scaleVal = interpolateKeyframes(progress, valTimes, valScales);
        return { opacity: progress > 0 ? 1 : 0, scale: scaleVal };
      }
      case 'blur-in':
        return { opacity: progress, filter: `blur(${20 * (1 - progress)}px)` };
      case 'flip-in-x':
        return { opacity: progress, rotateX: 90 * (1 - progress) };
      case 'flip-in-y':
        return { opacity: progress, rotateY: 90 * (1 - progress) };
      case 'typewriter':
      case 'word-by-word':
        return { opacity: progress > 0 ? 1 : 0 };
      case 'letter-stagger':
        return { opacity: progress, y: 20 * (1 - progress) };
      default:
        return {};
    }
  };

  const getStaticExitValue = (itemIndex: number) => {
    const exitElapsed = timeOffset - (clipDuration - exitDuration);
    const progress = Math.min(1, Math.max(0, exitElapsed / exitDuration));

    switch (exitPreset) {
      case 'fade-in': // Fade out
        return { opacity: 1 - progress };
      case 'slide-up':
        return { opacity: 1 - progress, y: -40 * progress };
      case 'slide-down':
        return { opacity: 1 - progress, y: 40 * progress };
      case 'slide-left':
        return { opacity: 1 - progress, x: -60 * progress };
      case 'slide-right':
        return { opacity: 1 - progress, x: 60 * progress };
      case 'zoom-in':
      case 'zoom-bounce':
        return { opacity: 1 - progress, scale: 1 - 0.5 * progress };
      case 'blur-in':
        return { opacity: 1 - progress, filter: `blur(${20 * progress}px)` };
      case 'flip-in-x':
        return { opacity: 1 - progress, rotateX: 90 * progress };
      case 'flip-in-y':
        return { opacity: 1 - progress, rotateY: 90 * progress };
      case 'typewriter':
      case 'word-by-word':
      case 'letter-stagger':
        return { opacity: 1 - progress, y: 20 * progress };
      default:
        return {};
    }
  };

  const getStaticLoopValue = (itemIndex: number) => {
    if (preset === 'pulse') {
      const cycle = 1.5;
      const cycleProgress = (timeOffset % cycle) / cycle;
      const scale = 1 + 0.05 * Math.sin(cycleProgress * Math.PI * 2);
      return { scale };
    }
    if (preset === 'wave') {
      const elapsed = timeOffset - itemIndex * 0.1;
      const y = -10 * Math.max(0, Math.sin(Math.max(0, elapsed) * Math.PI * 2));
      return { y };
    }
    if (preset === 'float') {
      const y = 4 * Math.sin((timeOffset / 3) * Math.PI * 2);
      return { y };
    }
    return {};
  };

  const getStaticEmphasisValue = () => {
    const elapsed = timeOffset - delay;
    const progress = Math.min(1, Math.max(0, elapsed / duration));

    if (preset === 'bounce') {
      const valTimes = [0, 0.4, 0.6, 0.75, 0.9, 1];
      const valY = [0, -20, 0, -5, 0, 0];
      const y = interpolateKeyframes(progress, valTimes, valY);
      return { y };
    }
    if (preset === 'shake') {
      const valTimes = [0, 0.1, 0.3, 0.5, 0.7, 0.8, 0.9, 1];
      const valX = [0, -8, 8, -8, 8, -4, 4, 0];
      const x = interpolateKeyframes(progress, valTimes, valX);
      return { x };
    }
    if (preset === 'elastic-pop') {
      const valTimes = [0, 0.4, 0.6, 0.75, 0.9, 1];
      const valScales = [0, 1.3, 0.8, 1.1, 0.95, 1];
      const scale = interpolateKeyframes(progress, valTimes, valScales);
      return { scale };
    }
    return {};
  };

  const getStaticGlitchValue = () => {
    if (preset === 'glitch') {
      const cycle = 3.0;
      const progress = timeOffset % cycle;
      const isGlitched1 = progress >= 0.6 && progress <= 0.63; // 20%
      const isGlitched2 = progress >= 2.1 && progress <= 2.13; // 70%
      if (isGlitched1) {
        return { textShadow: '-3px 0 0 #00ffff, 3px 0 0 #ff00ff' };
      }
      if (isGlitched2) {
        return { textShadow: '3px 2px 0 #00ffff, -3px -2px 0 #ff00ff' };
      }
    }
    return {};
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // RENDER SWITCHER
  // ─────────────────────────────────────────────────────────────────────────────

  let element: JSX.Element;

  // 1. Word Splitted Presets
  const wordSplits = ['fade-in', 'slide-up', 'slide-down', 'slide-left', 'slide-right', 'zoom-in', 'word-by-word'];
  if (wordSplits.includes(preset) || (isExit && wordSplits.includes(exitPreset))) {
    element = (
      <div style={containerStyle}>
        {words.map((word, idx) => {
          let animateProps: any = {};
          let transitionProps: any = {};

          if (isPlaying) {
            // NATIVE PLAY TRANSITIONS
            if (isExit) {
              animateProps = getStaticExitValue(idx);
              transitionProps = { duration: exitDuration };
            } else {
              const itemDelay = delay + idx * (preset === 'word-by-word' ? 0.15 : stagger);
              transitionProps = { duration, delay: itemDelay };

              if (preset === 'fade-in') {
                animateProps = { opacity: 1 };
              } else if (preset === 'slide-up') {
                animateProps = { opacity: 1, y: 0 };
                transitionProps = { ...transitionProps, type: 'spring', stiffness: 300, damping: 30 };
              } else if (preset === 'slide-down') {
                animateProps = { opacity: 1, y: 0 };
                transitionProps = { ...transitionProps, type: 'spring', stiffness: 300, damping: 30 };
              } else if (preset === 'slide-left') {
                animateProps = { opacity: 1, x: 0 };
                transitionProps = { ...transitionProps, type: 'spring', stiffness: 300, damping: 30 };
              } else if (preset === 'slide-right') {
                animateProps = { opacity: 1, x: 0 };
                transitionProps = { ...transitionProps, type: 'spring', stiffness: 300, damping: 30 };
              } else if (preset === 'zoom-in') {
                animateProps = { opacity: 1, scale: 1 };
                transitionProps = { ...transitionProps, type: 'spring', stiffness: 400, damping: 20 };
              } else {
                animateProps = { opacity: 1 };
              }
            }
          } else {
            // STATIC SCRUBBING
            animateProps = isExit ? getStaticExitValue(idx) : getStaticEntranceValue(idx, preset);
            transitionProps = { duration: 0 };
          }

          const wordInitial = isExit ? {} : {
            opacity: 0,
            y: preset === 'slide-up' ? 40 : preset === 'slide-down' ? -40 : 0,
            x: preset === 'slide-left' ? 60 : preset === 'slide-right' ? -60 : 0,
            scale: preset === 'zoom-in' ? 0.5 : 1,
          };

          return (
            <motion.span
              key={`${idx}-${word}`}
              initial={wordInitial}
              animate={animateProps}
              transition={transitionProps}
              style={{ display: 'inline-block', marginRight: '0.25em' }}
            >
              {word}
            </motion.span>
          );
        })}
      </div>
    );
  }
  // 2. Letter Splitted Presets
  const letterSplits = ['zoom-bounce', 'flip-in-x', 'flip-in-y', 'typewriter', 'letter-stagger', 'wave', 'scramble'];
  if (letterSplits.includes(preset) || (isExit && letterSplits.includes(exitPreset))) {
    const displayChars = preset === 'scramble' ? scrambledText.split('') : chars;
    const isTypewriterReveal = preset === 'typewriter';

    // Blinking cursor logic for typewriter
    const totalRevealTime = delay + chars.length * stagger;
    const showCursor = isTypewriterReveal && (timeOffset < totalRevealTime + 1.0);

    element = (
      <div style={{ ...containerStyle, perspective: '600px' }}>
        {displayChars.map((char, idx) => {
          let animateProps: any = {};
          let transitionProps: any = {};

          if (isPlaying) {
            if (isExit) {
              animateProps = getStaticExitValue(idx);
              transitionProps = { duration: exitDuration };
            } else {
              const itemDelay = delay + idx * (preset === 'zoom-bounce' ? stagger * 1.5 : stagger);
              transitionProps = { duration, delay: itemDelay };

              if (preset === 'zoom-bounce') {
                animateProps = { opacity: 1, scale: [0, 1.2, 0.9, 1.05, 1] };
                transitionProps = { ...transitionProps, times: [0, 0.5, 0.7, 0.85, 1], duration };
              } else if (preset === 'flip-in-x') {
                animateProps = { opacity: 1, rotateX: 0 };
                transitionProps = { ...transitionProps, type: 'spring', stiffness: 300, damping: 25 };
              } else if (preset === 'flip-in-y') {
                animateProps = { opacity: 1, rotateY: 0 };
                transitionProps = { ...transitionProps, type: 'spring', stiffness: 300, damping: 25 };
              } else if (preset === 'typewriter') {
                animateProps = { opacity: 1 };
              } else if (preset === 'letter-stagger') {
                animateProps = { opacity: 1, y: 0 };
                transitionProps = { ...transitionProps, type: 'spring', stiffness: 300, damping: 25 };
              } else if (preset === 'wave') {
                // Repeating wave keyframes
                animateProps = { y: [0, -10, 0] };
                transitionProps = {
                  duration: 1,
                  repeat: Infinity,
                  delay: idx * 0.1,
                };
              } else {
                animateProps = { opacity: 1 };
              }
            }
          } else {
            // Paused/Scrubbing calculations
            animateProps = isExit ? getStaticExitValue(idx) : {
              ...getStaticEntranceValue(idx, preset),
              ...getStaticLoopValue(idx)
            };
            transitionProps = { duration: 0 };
          }

          const charInitial = isExit ? {} : {
            opacity: 0,
            scale: preset === 'zoom-bounce' ? 0 : 1,
            rotateX: preset === 'flip-in-x' ? 90 : 0,
            rotateY: preset === 'flip-in-y' ? 90 : 0,
            y: preset === 'letter-stagger' ? 20 : 0,
          };

          const charColor = style.colorCycle && style.colorCycle.length > 0
            ? style.colorCycle[idx % style.colorCycle.length]
            : undefined;

          return (
            <motion.span
              key={`${idx}-${char}`}
              initial={charInitial}
              animate={animateProps}
              transition={transitionProps}
              style={{
                display: 'inline-block',
                transformOrigin: 'center bottom',
                whiteSpace: char === ' ' ? 'pre' : 'normal',
                color: charColor,
              }}
            >
              {char}
            </motion.span>
          );
        })}

        {showCursor && (
          <motion.span
            animate={{ opacity: [1, 0, 1] }}
            transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
            style={{ display: 'inline-block', marginLeft: '2px', fontWeight: 'bold' }}
          >
            ▌
          </motion.span>
        )}
      </div>
    );
  }
  // 3. Whole Block Presets (blur-in, loops, emphasis, glitch)
  else {
    let blockAnimate: any = {};
    let blockTransition: any = {};
    let blockClassName = '';

    if (isPlaying) {
      if (isExit) {
        blockAnimate = getStaticExitValue(0);
        blockTransition = { duration: exitDuration };
      } else {
        if (preset === 'blur-in') {
          blockAnimate = { opacity: 1, filter: 'blur(0px)' };
          blockTransition = { duration, delay };
        } else if (preset === 'pulse') {
          blockAnimate = { scale: [1, 1.05, 1] };
          blockTransition = { duration: 1.5, repeat: Infinity, ease: 'easeInOut' };
        } else if (preset === 'float') {
          blockAnimate = { y: [-4, 4, -4] };
          blockTransition = { duration: 3, repeat: Infinity, ease: 'easeInOut' };
        } else if (preset === 'bounce') {
          blockAnimate = { y: [0, -20, 0] };
          blockTransition = { type: 'spring', stiffness: 500, damping: 15, delay };
        } else if (preset === 'shake') {
          blockAnimate = { x: [0, -8, 8, -8, 8, -4, 4, 0] };
          blockTransition = { duration: 0.5, times: [0, 0.1, 0.3, 0.5, 0.7, 0.8, 0.9, 1], delay };
        } else if (preset === 'elastic-pop') {
          blockAnimate = { scale: [0, 1.3, 0.8, 1.1, 0.95, 1] };
          blockTransition = { duration: 0.6, times: [0, 0.4, 0.6, 0.75, 0.9, 1], delay };
        } else if (preset === 'glitch') {
          blockClassName = 'clipai-glitch-active';
        } else if (preset === 'shimmer') {
          blockClassName = 'clipai-shimmer-active';
        }
      }
    } else {
      // Paused / Scrubbing
      blockAnimate = isExit ? getStaticExitValue(0) : {
        ...getStaticEntranceValue(0, preset),
        ...getStaticLoopValue(0),
        ...getStaticEmphasisValue(),
        ...getStaticGlitchValue(),
      };
      blockTransition = { duration: 0 };

      if (preset === 'shimmer') {
        const positionX = 100 - ((timeOffset * 50) % 200); // map time to percentage position
        blockAnimate = {
          ...blockAnimate,
          backgroundImage: 'linear-gradient(90deg, currentColor 25%, rgba(255,255,255,0.8) 50%, currentColor 75%)',
          backgroundSize: '200% 100%',
          backgroundPosition: `${positionX}% 0`,
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
        };
      }
    }

    const blockInitial = isExit ? {} : {
      opacity: preset === 'blur-in' ? 0 : 1,
      filter: preset === 'blur-in' ? 'blur(20px)' : 'none',
      scale: preset === 'elastic-pop' ? 0 : 1,
    };

    element = (
      <motion.div
        style={containerStyle}
        className={blockClassName}
        initial={blockInitial}
        animate={blockAnimate}
        transition={blockTransition}
      >
        {preset === 'scramble' ? scrambledText : text}
      </motion.div>
    );
  }

  // Wrap with loopPreset if defined
  const loopPreset = animation.loopPreset;
  if (loopPreset && loopPreset !== 'none') {
    let loopAnimate: any = {};
    let loopTransition: any = {};

    if (isPlaying) {
      if (loopPreset === 'float') {
        loopAnimate = { y: [-4, 4, -4] };
        loopTransition = { duration: 3, repeat: Infinity, ease: 'easeInOut' };
      } else if (loopPreset === 'pulse') {
        loopAnimate = { scale: [1, 1.05, 1] };
        loopTransition = { duration: 1.5, repeat: Infinity, ease: 'easeInOut' };
      }
    } else {
      if (loopPreset === 'float') {
        const y = 4 * Math.sin((timeOffset / 3) * Math.PI * 2);
        loopAnimate = { y };
      } else if (loopPreset === 'pulse') {
        const cycle = 1.5;
        const cycleProgress = (timeOffset % cycle) / cycle;
        const scale = 1 + 0.05 * Math.sin(cycleProgress * Math.PI * 2);
        loopAnimate = { scale };
      }
      loopTransition = { duration: 0 };
    }

    return (
      <motion.div
        animate={loopAnimate}
        transition={loopTransition}
        style={{ display: 'inline-block' }}
      >
        {element}
      </motion.div>
    );
  }

  return element;
}
