---
name: clipai-remotion-motion
version: 1.0.0
description: Motion graphics code generation skill for ClipAI. Teaches how to write Remotion JSX components that ClipAI compiles and renders. Based on remotion-dev/skills patterns. Covers timing, spring physics, captions, lower thirds, title cards.
triggers:
  - "motion graphic"
  - "lower third"
  - "title card"
  - "animated overlay"
  - "render remotion"
  - "motion overlay"
  - "text animation"
  - "animated text"
author: ClipAI
---

# ClipAI Remotion Motion Graphics Skill

When you create motion graphics for ClipAI, you write Remotion JSX code and submit it via the `render_remotion_code` MCP tool. ClipAI compiles it in a sandbox and renders to a transparent WebM that overlays the video.

This skill is based on official patterns from `remotion-dev/skills` (3.8k stars, 389k installs).

---

## 0. The Golden Rules (from remotion-dev/skills)

**Rule 1: Frame-based ONLY — no time-based code.**
```tsx
// ✅ Correct — deterministic, frame-based
const opacity = interpolate(frame, [0, 20], [0, 1])

// ❌ Wrong — breaks deterministic rendering
const opacity = Date.now() / 1000
setTimeout(() => ..., 300)
```

**Rule 2: Use `interpolate()` by default, `spring()` for physics.**
```tsx
// interpolate() = precise timing control, Bézier easing
const x = interpolate(frame, [0, 30], [100, 0], {
  easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  extrapolateRight: 'clamp',
})

// spring() = natural physics motion (bouncy, elastic)
const scale = spring({ frame, fps, config: { stiffness: 300, damping: 28 } })
// spring() returns 0→1 over time
```

**Rule 3: Always clamp `extrapolateRight`.**
Without `extrapolateRight: 'clamp'`, your animation will continue beyond its intended end:
```tsx
const opacity = interpolate(frame, [0, 20], [0, 1], {
  extrapolateLeft: 'clamp',
  extrapolateRight: 'clamp',  // ← required
})
```

**Rule 4: Use `AbsoluteFill` for full-canvas layers.**
```tsx
import { AbsoluteFill } from 'remotion'
// AbsoluteFill = position:absolute, width:100%, height:100%, top:0, left:0
return <AbsoluteFill>{/* your graphic */}</AbsoluteFill>
```

**Rule 5: Keep individual CSS `transform` properties, not shorthand.**
```tsx
// ✅ Correct — each property animatable independently
style={{ scale, translate: `${x}px ${y}px`, rotate: `${r}deg` }}

// ❌ Avoid — harder to animate individual parts
style={{ transform: `scale(${scale}) translateX(${x}px)` }}
```

---

## 1. Component Template

Every ClipAI motion graphic component follows this structure:

```tsx
import { AbsoluteFill, useCurrentFrame, useVideoConfig, interpolate, spring, Easing } from 'remotion'

export default function MyGraphic() {
  const frame = useCurrentFrame()
  const { fps, width, height, durationInFrames } = useVideoConfig()
  
  // ── ENTRY ANIMATION ──────────────────────────────────────────
  const entryProgress = spring({
    frame,
    fps,
    config: { stiffness: 380, damping: 32 },
  })
  // entryProgress goes from 0 → 1 with spring physics
  
  // ── EXIT ANIMATION ───────────────────────────────────────────
  const exitStart = durationInFrames - Math.floor(fps * 0.4)  // 400ms before end
  const exitOpacity = interpolate(frame, [exitStart, durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  
  // ── DERIVED VALUES ────────────────────────────────────────────
  const slideX = interpolate(entryProgress, [0, 1], [-200, 0])
  const opacity = interpolate(entryProgress, [0, 0.3], [0, 1], {
    extrapolateRight: 'clamp',
  })
  
  return (
    <AbsoluteFill style={{ opacity: exitOpacity }}>
      <div style={{
        position: 'absolute',
        bottom: height * 0.1,
        left: 60,
        transform: `translateX(${slideX}px)`,
        opacity,
      }}>
        {/* content */}
      </div>
    </AbsoluteFill>
  )
}
```

---

## 2. Common Easing Values

```tsx
import { Easing } from 'remotion'

// Ease out (entering the scene — slows to rest)
Easing.bezier(0.16, 1, 0.3, 1)      // expo out — very snappy
Easing.bezier(0.25, 0.46, 0.45, 0.94)  // standard ease-out

// Ease in (leaving the scene — accelerates away)
Easing.bezier(0.55, 0, 1, 0.45)

// Ease in-out (shifting position)
Easing.bezier(0.65, 0, 0.35, 1)

// Overshoot (bouncy arrival)
Easing.bezier(0.34, 1.56, 0.64, 1)

// Linear (only for loops)
Easing.linear
```

---

## 3. Spring Config Cheat Sheet

```tsx
// Snappy UI element
spring({ frame, fps, config: { stiffness: 400, damping: 35 } })

// Bouncy (slight overshoot)  
spring({ frame, fps, config: { stiffness: 500, damping: 22 } })

// Elastic (visible oscillation — use sparingly)
spring({ frame, fps, config: { stiffness: 600, damping: 12 } })

// Gentle/slow
spring({ frame, fps, config: { stiffness: 200, damping: 30 } })

// Heavy (for large elements)
spring({ frame, fps, config: { stiffness: 180, damping: 25, mass: 1.5 } })
```

---

## 4. Lower Third Patterns

### News-style lower third
```tsx
export default function NewsLowerThird({ name = "John Doe", title = "CEO" }) {
  const frame = useCurrentFrame()
  const { fps, width, height } = useVideoConfig()

  const progress = spring({ frame, fps, config: { stiffness: 380, damping: 32 } })
  const slideX = interpolate(progress, [0, 1], [-400, 0])
  const opacity = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' })

  return (
    <AbsoluteFill>
      <div style={{
        position: 'absolute',
        bottom: height * 0.1,
        left: 60,
        transform: `translateX(${slideX}px)`,
        opacity,
      }}>
        {/* Accent bar */}
        <div style={{
          width: 4, height: '100%', background: '#3b82f6',
          position: 'absolute', left: -12,
        }} />
        {/* Name */}
        <div style={{
          fontFamily: 'Montserrat, sans-serif',
          fontSize: Math.round(height * 0.042),
          fontWeight: 900,
          color: '#ffffff',
          textShadow: '2px 2px 8px rgba(0,0,0,0.8)',
        }}>
          {name.toUpperCase()}
        </div>
        {/* Title */}
        <div style={{
          fontFamily: 'DM Sans, sans-serif',
          fontSize: Math.round(height * 0.026),
          fontWeight: 400,
          color: 'rgba(255,255,255,0.8)',
          marginTop: 4,
        }}>
          {title}
        </div>
      </div>
    </AbsoluteFill>
  )
}
```

### TikTok-style lower third (pill badge)
```tsx
export default function TikTokBadge({ text = "Follow for more!" }) {
  const frame = useCurrentFrame()
  const { fps, height } = useVideoConfig()

  const scale = spring({ frame, fps, config: { stiffness: 500, damping: 22 } })
  const opacity = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: 'clamp' })

  return (
    <AbsoluteFill>
      <div style={{
        position: 'absolute',
        bottom: '12%',
        left: '50%',
        transform: `translateX(-50%) scale(${scale})`,
        opacity,
        background: 'rgba(0, 0, 0, 0.85)',
        borderRadius: 99,
        padding: '10px 24px',
        fontFamily: 'Montserrat, sans-serif',
        fontSize: Math.round(height * 0.032),
        fontWeight: 800,
        color: '#ffffff',
        whiteSpace: 'nowrap',
      }}>
        {text}
      </div>
    </AbsoluteFill>
  )
}
```

---

## 5. Word-by-Word Caption (TikTok/Karaoke Style)

Based on official `remotion-dev/skills` rules/display-captions.md pattern:

```tsx
interface Word { text: string; startSec: number; endSec: number }

export default function TikTokCaptions({ words = [] as Word[], maxWordsPerPage = 3 }) {
  const frame = useCurrentFrame()
  const { fps, width, height } = useVideoConfig()
  const currentSec = frame / fps

  // Chunk words into pages of maxWordsPerPage
  const pages: Word[][] = []
  for (let i = 0; i < words.length; i += maxWordsPerPage) {
    pages.push(words.slice(i, i + maxWordsPerPage))
  }

  // Find active page
  const activePage = pages.find(page => {
    const start = page[0].startSec
    const end = page[page.length - 1].endSec
    return currentSec >= start && currentSec <= end + 0.3
  })

  if (!activePage) return null

  const pageStart = activePage[0].startSec
  const pageProgress = spring({
    frame: frame - Math.floor(pageStart * fps),
    fps,
    config: { stiffness: 500, damping: 30 },
  })
  const slideY = interpolate(pageProgress, [0, 1], [30, 0])
  const opacity = interpolate(pageProgress, [0, 0.4], [0, 1], { extrapolateRight: 'clamp' })

  const fontSize = Math.round(height * 0.048)

  return (
    <AbsoluteFill>
      <div style={{
        position: 'absolute',
        bottom: '12%',
        width: '100%',
        textAlign: 'center',
        transform: `translateY(${slideY}px)`,
        opacity,
        padding: '0 60px',
      }}>
        {activePage.map((word, i) => {
          const isActive = currentSec >= word.startSec && currentSec <= word.endSec
          return (
            <span key={i} style={{
              fontFamily: 'Montserrat, sans-serif',
              fontSize,
              fontWeight: 900,
              color: isActive ? '#FFD700' : '#ffffff',
              textTransform: 'uppercase',
              marginRight: '0.25em',
              display: 'inline-block',
              transform: isActive ? 'scale(1.08)' : 'scale(1)',
              transition: 'transform 0.1s',
              WebkitTextStroke: '2px rgba(0,0,0,0.5)',
            }}>
              {word.text}
            </span>
          )
        })}
      </div>
    </AbsoluteFill>
  )
}
```

---

## 6. Coordinate System

ClipAI canvas is always 1920×1080 by default. Use `useVideoConfig()` to be safe:

```tsx
const { width, height } = useVideoConfig()

// Position guide:
// Top area:      top: height * 0.05  → top 5%
// Bottom area:   bottom: height * 0.1 → bottom 10%
// Left margin:   left: width * 0.03  → 3% from left (~58px at 1920)
// Safe zone:     all content between 5%-95% of width and 5%-95% of height

// Font size guide (scales with canvas):
// Large title:   height * 0.08  → ~86px at 1080
// Medium title:  height * 0.05  → ~54px
// Body text:     height * 0.03  → ~32px
// Small label:   height * 0.02  → ~22px
```

---

## 7. Loop Animations

For elements that animate continuously while the clip is on screen:

```tsx
// Float up and down
const floatY = Math.sin((frame / fps) * Math.PI * 2 / 3) * 8
// → completes one cycle every 3 seconds, ±8px vertical movement

// Pulse scale
const pulseScale = 1 + Math.sin((frame / fps) * Math.PI * 2 / 1.8) * 0.04
// → pulses between 0.96 and 1.04 every 1.8 seconds

// Rotation
const rotation = interpolate(frame % (fps * 3), [0, fps * 3], [0, 360])
// → one full rotation every 3 seconds (use linear, not eased)

// Shimmer (via CSS background-position animation in a style tag)
// Remotion doesn't support CSS @keyframes directly — use inline style + frame math
const shimmerX = interpolate(frame % (fps * 2), [0, fps * 2], [200, -200])
// → background-position-x changes for shimmer effect
```

---

## 8. Transparent Output

All ClipAI motion graphics render with transparency (VP8/VP9 alpha channel). This means:

- The canvas background is transparent — you MUST NOT add a background to `<AbsoluteFill>` unless you want a solid overlay
- Only your graphic elements are visible; the video shows through everywhere else
- Use `rgba(0,0,0,0.7)` for semi-transparent backgrounds on text (not `#000000`)

---

## 9. Submitting to ClipAI

Use the `render_remotion_code` MCP tool:

```
render_remotion_code({
  componentCode: "import { AbsoluteFill... } ... export default function MyGraphic() { ... }",
  durationFrames: 90,        // 3 seconds at 30fps
  fps: 30,
  width: 1920,
  height: 1080,
  props: { name: "Priyanshu", title: "Developer" },
  placeOnTimeline: true,
  trackId: "v2",
  startFrame: 60,            // place at 2 seconds
})
```

The component code must:
- Include all imports at the top
- Export a default function component
- Accept props matching the `props` object if you use `props`
- Not use any forbidden APIs (fetch, fs, setTimeout, eval)

---

## 10. Available Imports

In the ClipAI sandbox, these are available:
```
remotion              → AbsoluteFill, useCurrentFrame, useVideoConfig, interpolate, spring, Easing, Sequence, Series
@remotion/media       → Video, Audio, Img
framer-motion         → motion, AnimatePresence (use sparingly — prefer Remotion's interpolate)
lucide-react          → all icons (Bell, Heart, Star, Play, etc.)
react                 → useState (avoid — breaks determinism), useMemo, useRef
```
