# ClipAI — Implementation Plan 5: Motion Graphics, Overlays & Subtitle Sync

> References: richtabor/agent-skills `motion-design` skill (every animation gets a job or gets cut),
> C-Jeril/framer-motion-skills (variants, spring physics, stagger patterns),
> LottieFiles/motion-design-skill (Disney 12 principles adapted for UI),
> FFmpeg drawtext/overlay filters, WebVTT/SRT/ASS subtitle formats.
>
> Prerequisite: IMPL-01 through IMPL-04 complete.
> Stack for motion graphics: Framer Motion (preview/UI) + Remotion (bake to video) + FFmpeg (export compositor).
> Each phase is independently testable. One phase per agent session.

---

## Motion Design Principles (from richtabor motion-design skill)

Before writing any animation code, agents must follow these rules:

**Rule 1 — Every animation gets a job or gets cut.**
If you can't answer "what does this animation communicate?", remove it.
Jobs: guide attention, show state change, indicate hierarchy, provide feedback, convey emotion.

**Rule 2 — Duration hierarchy.**
Micro (< 150ms): hover, button press. Short (150–300ms): panel open, tooltip. Medium (300–500ms): page transition, modal. Long (500ms–1s): complex choreography. Never exceed 1s without a deliberate reason.

**Rule 3 — Easing is meaning.**
ease-out: something entering the scene (decelerates into place — feels natural).
ease-in: something leaving (accelerates out — feels intentional).
ease-in-out: something shifting position (both ends feel smooth).
spring: physical, elastic, alive (great for text bounces, panel slides).
linear: only for continuous loops (shimmer, rotation, progress bars).

**Rule 4 — Spring physics over duration.**
Instead of `duration: 0.3`, use `type: 'spring', stiffness: 300, damping: 30`.
Springs naturally handle interruption — if the user clicks during an animation, it flows correctly.

**Rule 5 — Stagger reveals hierarchy.**
Parent-to-child: container appears first (100–200ms), then children stagger in (30–80ms apart).
Never stagger more than 8 items — after that, reduce stagger delay.

---

## Phase 1 — Motion Graphics Data Model + Layer Type

### What gets built
A new clip type: `motionGraphic`. Distinct from text clips. Can contain multiple animated elements (text, shapes, icons) that animate together as a unit. Stored in the timeline like any other clip.

### Files to create
- `src/shared/types/motionGraphic.ts`
- `src/renderer/store/motionGraphicStore.ts`
- `src/renderer/components/MotionGraphicEditor/MotionGraphicEditor.tsx`

### Agent Prompt
```
Build the motion graphics data model and editor foundation for ClipAI.

motionGraphic.ts — full type definition:

interface MotionGraphicElement {
  id: string
  type: 'text' | 'shape' | 'icon' | 'image' | 'line' | 'arrow'
  
  // Spatial (normalized 0-1, same as clip Transform system)
  x: number; y: number; width: number; height: number; rotation: number
  
  // Visual
  opacity: number
  zIndex: number
  
  // Type-specific props
  text?: {
    content: string
    fontFamily: string
    fontSize: number      // relative to 1080px canvas height
    fontWeight: number
    color: string
    backgroundColor?: string
    padding?: number
    borderRadius?: number
    letterSpacing?: number
    textTransform?: 'none' | 'uppercase' | 'lowercase'
    textAlign?: 'left' | 'center' | 'right'
    textShadow?: string
    gradientColors?: string[]  // enables gradient text
    strokeColor?: string
    strokeWidth?: number
  }
  shape?: {
    kind: 'rectangle' | 'circle' | 'triangle' | 'star' | 'hexagon' | 'arrow' | 'line'
    fill: string
    stroke?: string
    strokeWidth?: number
    borderRadius?: number  // for rectangle
    points?: number        // for star
  }
  icon?: {
    name: string           // Lucide icon name
    color: string
    size: number
  }
  
  // Entry animation (plays at motionGraphic clip start)
  entryAnimation?: {
    preset: MotionGraphicAnimPreset
    duration: number       // seconds, default 0.4
    delay: number          // seconds, default 0
    easing: AnimEasing
  }
  
  // Loop animation (plays while clip is active)
  loopAnimation?: {
    preset: MotionGraphicLoopPreset
    duration: number
    amplitude?: number
  }
  
  // Exit animation (plays before motionGraphic clip end)
  exitAnimation?: {
    preset: MotionGraphicAnimPreset
    duration: number
    delay: number
    easing: AnimEasing
  }
  
  // Keyframe tracks for any property
  keyframes?: KeyframeTrack<Partial<MotionGraphicElement>>[]
}

type MotionGraphicAnimPreset =
  | 'fade' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right'
  | 'zoom-in' | 'zoom-out' | 'bounce-in' | 'elastic-in' | 'flip-x' | 'flip-y'
  | 'blur-in' | 'rotate-in' | 'draw-in'  // draw-in: SVG stroke animation

type MotionGraphicLoopPreset =
  | 'pulse' | 'float' | 'wave' | 'rotate' | 'shimmer' | 'blink' | 'shake' | 'breathe'

type AnimEasing = 'ease-out' | 'ease-in' | 'ease-in-out' | 'spring' | 'bounce' | 'linear'

interface MotionGraphic {
  id: string                           // same as the Clip.id that references this
  name: string                         // "Lower Third", "Title Card", etc.
  elements: MotionGraphicElement[]
  backgroundColor?: string             // optional bg fill for the whole graphic
  backgroundOpacity?: number
  blurBackground?: boolean             // frosted glass bg effect
  templateId?: string                  // if created from a template
}

Extend Clip interface (src/shared/types/timeline.ts):
  Add: motionGraphicData?: MotionGraphic  // present only when mediaType = 'motionGraphic'
  Add 'motionGraphic' to the ClipMediaType union

motionGraphicStore (Zustand):
  graphics: Record<string, MotionGraphic>  // keyed by motionGraphic.id = clip.id
  selectedElementId: string | null
  editingGraphicId: string | null          // which graphic is open in the editor
  
  createGraphic(clipId: string, name?: string): MotionGraphic
  updateElement(graphicId, elementId, patch: Partial<MotionGraphicElement>): void
  addElement(graphicId, element: MotionGraphicElement): void
  removeElement(graphicId, elementId): void
  reorderElements(graphicId, fromIndex, toIndex): void

MotionGraphicEditor (inspector-like panel that opens when a motionGraphic clip is selected):
  Left sidebar: element list (zIndex order, drag to reorder)
  Center: canvas preview (same normalized coordinate system as video clips)
  Right properties: changes based on selected element type

  "Add Element" toolbar: Text | Shape | Icon | Image buttons
  Each click adds a default element of that type at the center of the canvas

Verify: Create a new text clip. In its type dropdown, change to "Motion Graphic". MotionGraphicEditor opens. Add a text element + a rectangle shape. Both appear on the preview canvas. Reordering in the sidebar changes z-order.
```

---

## Phase 2 — Motion Graphic Preview (Framer Motion renderer)

### What gets built
The live preview renderer for motion graphics inside the CompositorCanvas. Uses Framer Motion for all animations. Entry/loop/exit animations play correctly based on the current playhead position relative to the clip's start/end.

### Files to create
- `src/renderer/components/MotionGraphicRenderer/MotionGraphicRenderer.tsx`
- `src/renderer/components/MotionGraphicRenderer/MGElement.tsx`
- `src/renderer/lib/motionGraphicAnimations.ts`

### Agent Prompt
```
Build the Framer Motion preview renderer for ClipAI motion graphics.

Follow richtabor's motion-design principle: every animation gets a job or gets cut.
Follow spring-over-duration: use type:'spring' wherever an element enters or exits.

motionGraphicAnimations.ts:
  Maps MotionGraphicAnimPreset to Framer Motion variant definitions.
  
  ENTRY presets → initial state + animate state:
  
  'fade':
    initial: { opacity: 0 }
    animate: { opacity: 1 }
    transition: { duration: 0.3, ease: 'easeOut' }
  
  'slide-up':
    initial: { opacity: 0, y: 40 }
    animate: { opacity: 1, y: 0 }
    transition: { type: 'spring', stiffness: 400, damping: 35 }
    // spring: decelerates naturally, no bounce — feels clean
  
  'slide-down':
    initial: { opacity: 0, y: -40 }
    animate: { opacity: 1, y: 0 }
    transition: { type: 'spring', stiffness: 400, damping: 35 }
  
  'slide-left':
    initial: { opacity: 0, x: 60 }
    animate: { opacity: 1, x: 0 }
    transition: { type: 'spring', stiffness: 350, damping: 30 }
  
  'slide-right':
    initial: { opacity: 0, x: -60 }
    animate: { opacity: 1, x: 0 }
    transition: { type: 'spring', stiffness: 350, damping: 30 }
  
  'zoom-in':
    initial: { opacity: 0, scale: 0.7 }
    animate: { opacity: 1, scale: 1 }
    transition: { type: 'spring', stiffness: 500, damping: 35 }
  
  'zoom-out':
    initial: { opacity: 0, scale: 1.3 }
    animate: { opacity: 1, scale: 1 }
    transition: { type: 'spring', stiffness: 400, damping: 30 }
  
  'bounce-in':
    initial: { opacity: 0, scale: 0 }
    animate: { opacity: 1, scale: [0, 1.25, 0.9, 1.05, 1] }
    transition: { times: [0, 0.5, 0.65, 0.8, 1], duration: 0.5 }
    // NOT a spring — controlled keyframe bounce for precise timing
  
  'elastic-in':
    initial: { opacity: 0, scale: 0 }
    animate: { opacity: 1, scale: 1 }
    transition: { type: 'spring', stiffness: 600, damping: 15, mass: 0.5 }
    // High stiffness, low damping = visible oscillation (use sparingly)
  
  'flip-x':
    initial: { opacity: 0, rotateX: 90 }
    animate: { opacity: 1, rotateX: 0 }
    container style: { perspective: '800px' }
    transition: { type: 'spring', stiffness: 300, damping: 25 }
  
  'flip-y':
    initial: { opacity: 0, rotateY: 90 }
    animate: { opacity: 1, rotateY: 0 }
    container style: { perspective: '800px' }
    transition: { type: 'spring', stiffness: 300, damping: 25 }
  
  'blur-in':
    initial: { opacity: 0, filter: 'blur(16px)' }
    animate: { opacity: 1, filter: 'blur(0px)' }
    transition: { duration: 0.5, ease: 'easeOut' }
  
  'rotate-in':
    initial: { opacity: 0, rotate: -180, scale: 0.5 }
    animate: { opacity: 1, rotate: 0, scale: 1 }
    transition: { type: 'spring', stiffness: 200, damping: 20 }

  EXIT presets (reverse of entry, ease-IN — things leave by accelerating):
  'fade' exit: animate → { opacity: 0 }, transition: { duration: 0.2, ease: 'easeIn' }
  'slide-up' exit: animate → { opacity: 0, y: -30 }, spring with damping: 25 (faster exit)
  All exits: ~60-70% of entry duration. Exits are always shorter than entries.

  LOOP presets → animate prop + transition with repeat: Infinity:
  
  'pulse':
    animate: { scale: [1, 1.06, 1] }
    transition: { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
    
  'float':
    animate: { y: [0, -8, 0] }
    transition: { duration: 2.5, repeat: Infinity, ease: 'easeInOut' }
    
  'rotate':
    animate: { rotate: 360 }
    transition: { duration: 3, repeat: Infinity, ease: 'linear' }
    // linear is correct for rotation loops — non-linear rotation feels wrong
    
  'shimmer':
    CSS background-position animation (linear) from 200% → -200%
    Not achievable cleanly with Framer Motion — use CSS @keyframes injection
    
  'blink':
    animate: { opacity: [1, 0, 1] }
    transition: { duration: 1, repeat: Infinity, times: [0, 0.5, 1] }
    
  'breathe':
    animate: { scale: [1, 1.04, 1], opacity: [1, 0.85, 1] }
    transition: { duration: 3, repeat: Infinity, ease: 'easeInOut' }
    // subtle — used for ambient/background elements

MotionGraphicRenderer.tsx:
  Absolutely positioned div on top of the CompositorCanvas, covering the full canvas area.
  Receives: { graphic: MotionGraphic, clip: Clip, currentTimeSec: number }
  
  currentTimeSec relative to clip:
  const localTime = currentTimeSec - (clip.startFrame / fps)
  const clipDurationSec = clip.durationFrames / fps
  const exitStartSec = clipDurationSec - (longestExitDuration in graphic.elements)
  
  Animation state per element:
  - localTime < element.entryAnimation.delay: show in initial state (hidden)
  - localTime within entry window: use AnimatePresence + motion.div with entry variants
  - localTime past entry, before exit window: loop animation active
  - localTime within exit window: exit variants
  
  Render each element as an <MGElement> component.
  Elements are positioned using the normalized coordinate system:
  style={{ 
    position: 'absolute',
    left: `${element.x * 100}%`, 
    top: `${element.y * 100}%`,
    width: `${element.width * 100}%`,
    transform: `rotate(${element.rotation}deg)`
  }}

MGElement.tsx:
  Renders the correct visual for each element type:
  
  text: <motion.div style={{ fontFamily, fontSize: `${fontSize * (canvasHeight/1080)}px`, ... }}>
        Apply gradientColors as CSS background-clip: text + gradient if present
        Apply strokeColor via -webkit-text-stroke
        
  shape: 'rectangle' → <motion.div style={{ borderRadius, background: fill, border }} />
         'circle' → borderRadius: '50%'
         'triangle' → CSS clip-path: polygon(50% 0%, 0% 100%, 100% 100%)
         'star' → CSS clip-path with 5-point star polygon
         'arrow' → SVG <motion.path> with arrow shape
         
  icon: <motion.div>{ LucideIconComponent }</motion.div>
        where LucideIconComponent = dynamically resolve from lucide-react by name

  Apply the correct Framer Motion variants from motionGraphicAnimations.ts based on element.entryAnimation.preset and current animation phase.

Element stagger in the MotionGraphicRenderer:
  Parent container uses Framer Motion variants with staggerChildren:
  const containerVariants = {
    hidden: {},
    visible: { transition: { staggerChildren: 0.08 } }
  }
  Each element uses child variants, inheriting the stagger automatically.
  This creates the "reveal in sequence" feel of professional lower thirds.

Verify: Create a motion graphic clip with 3 elements: background rectangle, title text, subtitle text. The rectangle fades in first (entry delay 0), title slides up (delay 0.1), subtitle slides up (delay 0.2). Loop: title has float, rectangle has breathe. At clip end, all fade out. Preview shows the correct sequence as playhead scrubs through.
```

---

## Phase 3 — Motion Graphic Templates (Pre-built Library)

### What gets built
30 pre-built motion graphic templates covering Lower Thirds, Title Cards, Callouts, Social Media overlays, Countdowns, Stats/Numbers. All immediately usable from a template panel.

### Files to create
- `src/shared/data/motionGraphicTemplates.ts`
- `src/renderer/components/MotionGraphicEditor/TemplatePicker.tsx`

### Agent Prompt
```
Build 30 motion graphic templates for ClipAI organized into 6 categories.

motionGraphicTemplates.ts — define each template as a complete MotionGraphic object.
Each uses normalized (0-1) coordinates. Canvas reference = 1920x1080.

LOWER THIRDS (6 templates):

1. "News Bar"
  Elements:
  - Rectangle: x:0, y:0.78, w:0.65, h:0.12, fill:#0A3D99, opacity:0.95
    Entry: slide-right, 0.35s, ease-out
  - Text (name): x:0.02, y:0.80, Montserrat 700, 42px, #FFFFFF
    Entry: slide-right, 0.3s, delay:0.15
  - Rectangle (accent): x:0.02, y:0.87, w:0.3, h:0.003, fill:#FF3B30
    Entry: slide-right, 0.25s, delay:0.3
  - Text (title): x:0.02, y:0.88, DM Sans 400, 28px, #CCDDFF
    Entry: fade, 0.2s, delay:0.4

2. "Modern Minimal"
  - Line: x:0.05, y:0.82, w:0.002, h:0.1, fill:#FFFFFF (vertical)
    Entry: slide-up, 0.3s
  - Text (name): x:0.07, y:0.82, Plus Jakarta Sans 700, 38px, #FFFFFF
    Entry: slide-right, 0.3s, delay:0.1
  - Text (role): x:0.07, y:0.89, Plus Jakarta Sans 300, 24px, rgba(255,255,255,0.7)
    Entry: slide-right, 0.3s, delay:0.2

3. "Gradient Swoop"
  - Shape (swoosh): custom CSS clip-path polygon creating a diagonal gradient band
    fill: linear-gradient(135deg, #6366F1, #8B5CF6)
    y:0.76, w:0.7, h:0.18
    Entry: slide-right, 0.4s
  - Text (name): Syne 800, 44px, #FFFFFF
    Entry: slide-left (comes from inside the shape), 0.3s, delay:0.2

4. "TikTok Style"
  - Rectangle: x:0.05, y:0.80, w:auto, h:auto (wraps text)
    fill: #000000, opacity:0.8, borderRadius:8
    Entry: zoom-in, 0.2s
  - Text: Montserrat 900, 40px, #FFFFFF, uppercase
    Entry: zoom-in, 0.25s, delay:0.1
  - Accent dot: circle 12px, fill:#FF0050 (TikTok red)
    Loop: pulse

5. "Cinematic"
  - Two horizontal lines (top + bottom): full width, 1px, #FFFFFF, y:0.77 and y:0.91
    Entry: slide-right and slide-left respectively, 0.5s
  - Text (name): Cormorant Garamond 700, 52px, #FFFFFF, letterSpacing:6px, centered
    Entry: fade + blur-in, 0.6s, delay:0.3
  - Text (title): Josefin Sans 300, 24px, rgba(255,255,255,0.7), uppercase, letterSpacing:4px
    Entry: fade, 0.4s, delay:0.5

6. "YouTube Creator"
  - Rectangle: rounded, fill:#FF0000, x:0.03, y:0.79, w:0.55, h:0.14
    Entry: slide-right, 0.25s
  - Text: Anton 400, 48px, #FFFFFF, uppercase
    Entry: slide-right, 0.2s, delay:0.1

TITLE CARDS (5 templates):

7. "Epic Movie Title"
  - Black full-frame background, opacity:0.4
  - Text: Cinzel 400, 88px, #FFFFFF, letterSpacing:12px, centered, uppercase
    Entry: blur-in, 1.2s
    Loop: breathe (very subtle)
  - Line top + bottom: x:0.1-0.9, full-width lines
    Entry: slide-left and slide-right, 0.8s, delay:0.6

8. "YouTube Thumbnail Text"
  - Text line 1: Anton 400, 96px, #FFD700, uppercase, centered
    Entry: bounce-in, 0.4s
    textShadow: 4px 4px 0 #000
  - Text line 2: Anton 400, 72px, #FFFFFF, uppercase, centered
    Entry: bounce-in, 0.4s, delay:0.15
    textShadow: 3px 3px 0 #000

9. "Neon Sign"
  - Rectangle bg: fill:#0D0D0D, full frame
  - Text: Orbitron 900, 80px, #00FFE0, uppercase
    textShadow: 0 0 10px #00FFE0, 0 0 30px #00FFE0, 0 0 60px #00FFE0
    Entry: fade, 0.5s
    Loop: blink (but with opacity: [1, 0.8, 1] for subtle neon flicker)

10. "Minimal Corporate"
  - Text: DM Sans 300, 56px, #FFFFFF, centered
    Entry: fade, 0.6s
  - Line under text: 40% width centered, 1px, #FFFFFF
    Entry: slide-left + slide-right expanding from center, 0.4s, delay:0.4

11. "Sports/Hype"
  - Text line 1: Bebas Neue, 120px, #FFFFFF, uppercase, centered
    Entry: zoom-out (comes from large → normal), 0.15s
  - Text line 2: Barlow Condensed 800, 64px, #FF3B30, uppercase, centered
    Entry: zoom-in, 0.15s, delay:0.08

CALLOUTS (5 templates):

12. "Speech Bubble"
  - Shape: rounded rectangle + triangle pointing left, fill:#FFFFFF
    x:0.3, y:0.25, w:0.35, h:0.15
    Entry: bounce-in, 0.3s
  - Text: DM Sans 600, 28px, #1A1A1A
    Entry: fade, 0.2s, delay:0.2

13. "Highlight Box"
  - Rectangle: fill:rgba(255,235,0,0.9), borderRadius:4
    Entry: zoom-in, 0.2s
  - Text: Montserrat 700, 32px, #1A1A1A
    Entry: fade, 0.15s, delay:0.1

14. "Floating Tag"
  - Pill shape: fill:#6366F1, borderRadius:24
    Entry: slide-up, 0.25s
    Loop: float
  - Text: Inter 600, 24px, #FFFFFF, padding: 8px 16px
    Entry: fade, 0.2s, delay:0.1

15. "Arrow Callout"
  - Arrow pointing to area: SVG arrow, #FF3B30
    Entry: draw-in (SVG stroke animation), 0.4s
  - Text box: Rectangle + text
    Entry: fade + zoom-in, 0.3s, delay:0.3

16. "Emoji Reaction"
  - Large emoji/icon: 80px, centered above point of interest
    Entry: bounce-in, 0.3s
    Loop: pulse (very subtle, 1.03 scale)
  - Text: Nunito 700, 28px, #FFFFFF with dark bg pill

SOCIAL OVERLAYS (5 templates):

17. "Instagram Follow CTA"
  - Gradient pill: linear-gradient(45deg, #F58529, #DD2A7B, #8134AF)
    borderRadius: 24, fit content
    Entry: slide-up, 0.25s
  - Icon (instagram): white, 24px, left of text
  - Text: Inter 600, 28px, #FFFFFF, "Follow for more"
    Entry: fade, 0.2s, delay:0.15

18. "Subscribe Button"
  - Rectangle: fill:#FF0000, borderRadius:4
    Entry: zoom-in, 0.2s
  - Bell icon: white, left
  - Text: Roboto 700, 26px, #FFFFFF, "Subscribe"

19. "Like Counter"
  - Heart icon: #FF4B4B, 32px
    Loop: pulse (1.2 scale, 0.8s period)
  - Number text: Montserrat 800, 56px, #FFFFFF
    Entry: bounce-in, 0.3s
  - "+1K" text: DM Sans 400, 28px, rgba(255,255,255,0.7)
    Entry: slide-up, 0.2s, delay:0.2

20. "Link in Bio"
  - Full-width pill: fill:#1A1A1A, borderRadius:12, opacity:0.9
    Entry: slide-up, 0.3s
  - Text: Inter 500, 24px, #FFFFFF, truncated URL
  - Arrow icon: right side
  - Loop: shimmer on the bar

21. "Coming Soon Countdown"
  - Dark bg box
  - 4 number blocks: HH MM SS format
    Entry: flip-x one by one, stagger 0.1s
  - Labels: "HOURS" "MINS" "SECS" — DM Sans 300, small
  - Colons between: pulse loop

STATS & NUMBERS (4 templates):

22. "Stat Counter"
  - Large number: Bebas Neue, 120px, #FFFFFF
    Entry: slide-up, 0.3s
  - Label below: DM Sans 400, 28px, rgba(255,255,255,0.7)
    Entry: fade, 0.3s, delay:0.2
  - Accent bar: 4px tall, 60px wide, gradient fill
    Entry: slide-right, 0.3s, delay:0.1

23. "Percentage Ring"
  - SVG circle stroke animation showing a percentage
  - Number text: center of circle, Montserrat 900, 64px
  - Entry: draw-in (SVG dasharray animation), 0.8s

24. "Data Point"
  - Icon + number + label layout
  - Clean minimal, Inter font throughout

ANIMATED BACKGROUNDS (4 templates):

25. "Gradient Mesh" — animated CSS gradient background overlay
26. "Confetti" — particle effect using canvas (celebration moments)
27. "Scanlines" — retro horizontal line overlay
28. "Film Grain" — noise texture overlay (CSS SVG filter)
29. "Bokeh Lights" — blurred circle particles floating gently
30. "Dark Vignette" — radial gradient darkening edges, classic cinematic

TemplatePicker component:
  Triggered by "Add Motion Graphic" button in timeline toolbar or Cmd/Ctrl+M
  Modal with category tabs: Lower Thirds | Titles | Callouts | Social | Stats | Backgrounds
  6-column grid of template preview cards (120x68px)
  Each card: animated CSS preview using the template's actual colors + fonts
  Hovering: plays the entry animation in the preview card (scaled down 0.3x)
  Clicking: creates a new motionGraphic clip at the current playhead, duration 5s default

Verify: Open TemplatePicker. All 6 categories populated. Hovering "News Bar" plays its entry animation at small scale. Clicking creates a motion graphic clip on the timeline. Previewing in the main preview panel shows the full animation at full scale.
```

---

## Phase 4 — Overlays System

### What gets built
Non-motion-graphic overlays that apply to clips or entire tracks: color grading overlays, blur overlays, logo/watermark overlays, shape mask overlays, picture-in-picture, LUT color grading.

### Files to create
- `src/shared/types/overlay.ts`
- `src/renderer/components/panels/InspectorPanel/OverlayTab.tsx`
- `src/main/services/overlayExporter.service.ts`
- `src/main/ipc/overlays.ipc.ts`

### Agent Prompt
```
Build the overlay system for ClipAI. Overlays are non-animated visual treatments applied to clips.

overlay.ts — types:

type OverlayType = 
  'color-grade' | 'lut' | 'blur' | 'vignette' | 'logo-watermark' |
  'shape-mask' | 'picture-in-picture' | 'noise-grain' | 'scanlines' |
  'chroma-key' | 'letterbox' | 'color-burn' | 'duotone'

interface Overlay {
  id: string
  type: OverlayType
  enabled: boolean
  opacity: number    // 0-1 blend strength
  
  // Type-specific params:
  colorGrade?: {
    brightness: number      // -100 to 100 (0 = no change)
    contrast: number        // -100 to 100
    saturation: number      // -100 to 100
    temperature: number     // -100 (cool/blue) to 100 (warm/orange)
    tint: number            // -100 (green) to 100 (pink/magenta)
    highlights: number      // -100 to 100
    shadows: number         // -100 to 100
    sharpen: number         // 0 to 100
    fade: number            // 0 to 100 (cinematic fade/lift)
  }
  lut?: {
    cubePath: string        // path to .cube LUT file
    intensity: number       // 0-1 (how strongly to apply)
  }
  blur?: {
    type: 'gaussian' | 'motion' | 'radial' | 'tilt-shift' | 'face-blur'
    strength: number        // 0-100
    angle?: number          // for motion blur
    centerX?: number; centerY?: number  // for radial blur
  }
  vignette?: {
    strength: number        // 0-100
    size: number            // 0-100 (how far in the vignette extends)
    roundness: number       // 0-100
    color: string           // default #000000
  }
  logoWatermark?: {
    imagePath: string       // path to PNG/SVG
    position: 'top-left'|'top-right'|'bottom-left'|'bottom-right'|'center'|'custom'
    x?: number; y?: number  // for 'custom' position (normalized)
    scale: number           // 0.1 to 1.0
  }
  shapeMask?: {
    shape: 'rectangle' | 'circle' | 'custom'
    x: number; y: number; width: number; height: number
    feather: number         // edge softness
    invert: boolean         // mask inside vs outside
  }
  pictureInPicture?: {
    sourceClipId: string    // which other clip to show as PiP
    position: 'top-left'|'top-right'|'bottom-left'|'bottom-right'
    scale: number           // 0.15 to 0.4
    borderRadius: number
    borderColor?: string; borderWidth?: number
    shadow?: boolean
  }
  chromaKey?: {
    color: string           // hex color to key out (usually #00FF00 green)
    threshold: number       // 0-100 similarity threshold
    smoothness: number      // 0-100 edge blending
    spillReduction: number  // 0-100
  }
  duotone?: {
    shadowColor: string     // dark tone color
    highlightColor: string  // light tone color
    contrast: number        // 0-100
  }
  grain?: {
    strength: number        // 0-100
    size: number            // 1-5
    colored: boolean        // color noise vs grayscale
  }
}

Overlays live on clips:
  Add to Clip interface: overlays: Overlay[]
  Multiple overlays can stack — applied in array order

OverlayTab in InspectorPanel:
  New tab "FX" in the Inspector panel (alongside Video/Audio/Text/AI Edit)
  
  Top: "Add Overlay" button → dropdown of all overlay types with icons
  
  Applied overlays list: each shows:
  - Type name + icon
  - Enable/disable toggle
  - Opacity slider (0-100%)
  - Expand chevron → shows type-specific controls
  - Drag handle for reordering
  - Delete button

  Color Grade controls (when expanded):
  - 7 sliders: Brightness, Contrast, Saturation, Temperature, Tint, Highlights, Shadows
  - Each slider: custom styled, shows the color it affects (temperature = blue→orange gradient)
  - "Presets" dropdown: Cinematic / Vintage / Vibrant / Moody / B&W / Clean / Warm

  LUT control:
  - File picker for .cube files
  - Intensity slider
  - "Download LUT Packs" link (directs to freeLUTs.net or similar)

  Blur control:
  - Type selector (tabs: Gaussian / Motion / Tilt-Shift / Face)
  - Strength slider
  - Tilt-Shift: top/bottom blur with focus band control (drag-able band on preview)
  - Face Blur: triggers face detection, automatically blurs detected faces

  Chroma Key:
  - Color picker (with eyedropper that captures from the preview video frame)
  - Threshold, Smoothness, Spill Reduction sliders

PREVIEW (CompositorCanvas integration):
  When rendering a clip in the compositor:
  1. Draw the clip normally
  2. For each overlay in clip.overlays where overlay.enabled:
     Apply CSS filters for colorGrade: brightness(N%) contrast(N%) saturate(N%) sepia(N% for temperature approx)
     Apply CSS filter: blur(Npx) for gaussian blur
     For vignette: draw a radial gradient on top of the clip using canvas 2D context
     For PiP: draw the source clip's current frame as a smaller rect in the corner
     For logo/watermark: draw the PNG at the correct position via drawImage

EXPORT (FFmpeg filters):

overlayExporter.service.ts:
  buildOverlayFilters(clip: Clip, inputLabel: string): { filters: string[], outputLabel: string }
  
  For each overlay on the clip:
  
  colorGrade → eq filter:
  [input]eq=brightness=${brightness/100}:contrast=${1+contrast/100}:saturation=${1+saturation/100}[eq1];
  // Temperature: add hue/saturation with colorbalance:
  [eq1]colorbalance=rs=${temperature/200}:gs=0:bs=${-temperature/200}[eq2]
  // Highlights/shadows: curves filter
  // Sharpen: unsharp filter
  
  lut → lut3d filter:
  [input]lut3d=${cubePath}:interp=trilinear[lut1]
  // Then blend with original at opacity:
  [input][lut1]blend=all_expr='A*(1-${intensity})+B*${intensity}'[lutout]
  
  vignette → vignette filter:
  [input]vignette=PI/4*${strength/100}[vig]
  
  blur → 
  gaussian: [input]gblur=sigma=${strength/5}[blur]
  motion: [input]tmix=frames=3[mblur] (approximation)
  tilt-shift: complex mask + blur combination
  
  chromaKey → chromakey filter:
  [input]chromakey=${color}:similarity=${threshold/100}:blend=${smoothness/100}[key]
  
  PiP → overlay filter with source clip trimmed/scaled:
  [pipSource]scale=${pipW}:${pipH}[pipScaled];
  [mainVideo][pipScaled]overlay=${pipX}:${pipY}[pipout]
  
  All filters chain together: overlay → chain output into next filter's input

Verify: Select a clip. Open FX tab. Add Color Grade → adjust temperature to +50 (warm). Preview shows warmer tones. Add Vignette → preview shows darkened edges. Export produces MP4 with both effects baked in. Add Chroma Key on a green-screen clip → use eyedropper to select green → green disappears in preview.
```

---

## Phase 5 — Subtitle Synchronization Engine

### What gets built
Complete subtitle synchronization system: import SRT/VTT/ASS files, auto-sync to speech (word-level timing from Whisper), karaoke mode, subtitle editor with waveform-synced editing, style presets, export as burned-in or sidecar file.

### Files to create
- `src/shared/types/subtitle.ts`
- `src/main/services/subtitleSync.service.ts`
- `src/main/ipc/subtitles.ipc.ts`
- `src/renderer/components/SubtitleEditor/SubtitleEditor.tsx`
- `src/renderer/components/SubtitleEditor/SubtitleTimeline.tsx`
- `src/renderer/components/SubtitleEditor/SubtitleSegment.tsx`

### Agent Prompt
```
Build the complete subtitle synchronization system for ClipAI.

subtitle.ts — types:

interface SubtitleWord {
  word: string
  startSec: number
  endSec: number
  confidence?: number      // 0-1, from Whisper
  highlighted?: boolean    // for karaoke mode — word currently being spoken
}

interface SubtitleSegment {
  id: string
  startSec: number
  endSec: number
  text: string              // full segment text
  words?: SubtitleWord[]    // word-level timing (from Whisper)
  speaker?: string          // from diarization: "Speaker 1", "Speaker 2"
  style?: SubtitleStyle     // per-segment style override
  locked?: boolean          // prevent auto-repositioning
}

interface SubtitleStyle {
  preset: 'default' | 'tiktok-bold' | 'karaoke' | 'minimal' | 'hormozi' | 
          'neon' | 'cinematic' | 'custom'
  fontFamily: string
  fontSize: number          // relative to 1080px
  fontWeight: number
  color: string
  backgroundColor?: string
  backgroundOpacity?: number
  borderRadius?: number
  padding?: number
  position: 'top' | 'center' | 'bottom' | 'custom'
  customY?: number          // normalized 0-1
  textAlign: 'left' | 'center' | 'right'
  maxCharsPerLine?: number  // auto-wrap control
  maxLinesPerSegment?: number
  animation?: 'word-highlight' | 'fade-in' | 'pop' | 'none'
  highlightColor?: string   // for word-highlight (karaoke) mode
  activeWordScale?: number  // 1.0-1.3, for karaoke active word
  strokeColor?: string
  strokeWidth?: number
  textShadow?: string
}

interface SubtitleTrack {
  id: string
  name: string
  language: string           // 'en', 'hi', 'es', etc.
  segments: SubtitleSegment[]
  defaultStyle: SubtitleStyle
  linkedClipId: string       // which video clip this belongs to
  sourceType: 'whisper' | 'imported' | 'manual'
}

subtitleSync.service.ts:

IMPORT:
  parseSubtitleFile(filePath: string): SubtitleSegment[]
    Detect format from extension: .srt / .vtt / .ass
    
    SRT parser:
      Blocks separated by blank lines.
      Block: index\nstart --> end\ntext lines
      Time format: HH:MM:SS,mmm → convert to seconds
      Strip HTML tags (<i> <b> etc) or preserve as style hints
    
    WebVTT parser:
      File starts with 'WEBVTT'
      Cues: optional id, timestamp line, text
      Timestamps: HH:MM:SS.mmm (period not comma)
      Strip cue settings (position:%, align:, line:)
    
    ASS/SSA parser:
      Read [Events] section, extract Dialogue lines
      Columns: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
      Strip override codes: {\an8} {\pos(x,y)} {\c&HBBGGRR&} etc.
      Convert ass time (H:MM:SS.cc) to seconds

EXPORT:
  exportSRT(segments: SubtitleSegment[]): string
    Format each segment as:
    {index}\n{HH:MM:SS,mmm} --> {HH:MM:SS,mmm}\n{text}\n\n
    
  exportVTT(segments: SubtitleSegment[]): string
    WEBVTT header + cues
    
  exportASS(segments: SubtitleSegment[], style: SubtitleStyle): string
    Full ASS format with style section derived from SubtitleStyle
    Map ClipAI style properties to ASS style fields

AUTO-SYNC (Whisper word-level timestamps):
  syncToWhisper(clipPath: string, language?: string): Promise<SubtitleTrack>
    1. Run transcriptionService.transcribe(clipPath, language) → TranscriptResult
    2. Group words into segments:
       - New segment when: gap > 1.5s, word count > maxCharsPerLine, speaker changes
       - Each segment: { text: words.join(' '), words: [...], startSec: first word, endSec: last word }
    3. Return SubtitleTrack with word-level timing

RE-SYNC (adjust timing):
  resyncSegment(segment: SubtitleSegment, videoPath: string): Promise<SubtitleSegment>
    Find the actual audio content for this segment using Whisper on just that segment's time range
    Return corrected timing

subtitles.ipc.ts:
  'subtitles:import'  → parse subtitle file, return segments
  'subtitles:sync'    → run Whisper auto-sync
  'subtitles:export'  → export to SRT/VTT/ASS
  'subtitles:bake'    → burn subtitles into video via FFmpeg (calls captionRenderer with SubtitleTrack)

SubtitleEditor component:
  Opens when clicking "Subtitles" in the media panel CaptionsTab, or right-clicking a clip → "Edit Subtitles"
  Takes over the bottom panel or opens as a floating window

  Layout (top to bottom):
  1. Toolbar: Import (SRT/VTT/ASS), Export, Style presets dropdown, "Auto-Sync" button, Display mode (words/lines)
  2. SubtitleTimeline: shows segments as colored blocks on a horizontal ruler (zoomed to current clip)
  3. Segment list: scrollable table-like editor
  4. Style preview: mini preview of how subtitles look

SubtitleTimeline (the sync view):
  Horizontal ruler showing the clip's duration
  Audio waveform drawn below the ruler (same waveformRenderer from IMPL-02)
  Subtitle segments shown as colored blocks above the waveform
  
  Interactions:
  - Drag segment left/right: adjusts segment.startSec and endSec
  - Drag right edge: adjust endSec only
  - Drag left edge: adjust startSec only
  - Double-click segment: opens inline text editor
  - Click between segments: add new segment
  - Right-click segment: merge with prev/next, split at cursor, delete
  - Zoom: pinch or Ctrl+wheel
  
  Word-level mode (when segments have word timestamps):
    Toggle to show individual words as tiny blocks within each segment block
    Dragging word blocks adjusts individual word timing
    Color coding: green = high confidence, yellow = medium, red = low confidence (from Whisper)

SubtitleSegment component (in the list view):
  Each row:
  - Start time field (click to edit, HH:MM:SS.mmm format)
  - End time field
  - Duration indicator (auto-computed)
  - Text field (multiline, auto-resize)
  - Speaker badge (if diarization available): colored dot + label
  - Lock toggle

KARAOKE MODE:
  When subtitle style.animation = 'word-highlight':
  The SubtitleRenderer (in CompositorCanvas) shows the full segment text.
  The currently-spoken word (based on currentTimeSec vs word.startSec/endSec) is:
    - Highlighted in highlightColor (default: #FFD700)
    - Scaled up slightly (activeWordScale, default 1.1)
    - Other words in base color at 70% opacity
  Implementation: same word-by-word split as caption styles (IMPL-03 Phase 11), but driven by real word timestamps instead of stagger delays.

SubtitleRenderer (preview integration):
  Added to CompositorCanvas, renders on top of video.
  For each active segment (startSec <= localTime < endSec):
    Render using the SubtitleStyle (same CSS-in-JS approach as caption styles)
    In karaoke mode: find which word is active at localTime, apply highlight
    
  Position: 
    'bottom' → CSS bottom: 8%, centered
    'top' → CSS top: 5%, centered
    'center' → CSS top: 50%, transform: translateY(-50%)
    'custom' → absolute positioned at customY * 100%

STYLE PRESETS for subtitles (quick-apply):
  
  "TikTok Bold":
    Montserrat 900, 52px, #FFFFFF, background: rgba(0,0,0,0.75), borderRadius:6
    animation: word-highlight, highlightColor: #FFD700
  
  "Hormozi":
    Montserrat 800, 56px, #FFFFFF, no background
    stroke: 3px black
    animation: word-highlight (word pops to 1.15 scale)
  
  "Karaoke Glow":
    DM Sans 700, 48px, base: rgba(255,255,255,0.6)
    highlight: #00FFE0, text-shadow for glow
    animation: word-highlight
  
  "Cinematic":
    Cormorant Garamond 400, 36px, #FFFFFF
    position: bottom, background: rgba(0,0,0,0.5)
    no animation
  
  "Minimal Clean":
    Inter 500, 32px, #FFFFFF
    text-shadow: 1px 1px 4px rgba(0,0,0,0.8)
    no background
  
  "Neon":
    Orbitron 700, 40px, #00FFE0
    text-shadow: 0 0 10px #00FFE0, 0 0 20px #00FFE0
  
  "News Ticker":
    Renders at the bottom as a scrolling ticker (CSS marquee)
    DM Sans 500, 28px, #FFFFFF, background: rgba(0,0,50,0.9) strip

FFmpeg burn-in for subtitles:
  For styled subtitles: use the existing ASS/Remotion approach from IMPL-03 Phase 11
  For simple SRT: use the subtitles filter:
  ffmpeg -i video.mp4 -vf "subtitles=subs.srt:fontsdir=/path/to/fonts" output.mp4
  
  For karaoke mode with word-level highlights: use Remotion renderer (same as caption styles)
  The SubtitleTrack.words array drives the Remotion composition's per-frame word highlighting

Verify:
  Import a .srt file → segments appear in editor with correct timing.
  Click "Auto-Sync" on a video clip → Whisper runs, word-level segments appear.
  Drag a segment in the SubtitleTimeline → its timing updates in the segment list.
  Switch to "TikTok Bold" style preset → preview shows bold subtitles with yellow word highlights.
  Karaoke mode: as video plays, each word highlights one at a time in sync with speech.
  Export as SRT → file contains correct HH:MM:SS,mmm formatted timing.
  Burn-in → exported MP4 has subtitles permanently on screen.
```

---

## Phase 6 — Motion Graphic Bake-to-Video (Remotion Export)

### What gets built
Extends the captionRenderer service to also bake motion graphics into the export. All motion graphic clips are rendered frame-by-frame via Remotion and composited into the FFmpeg export pipeline.

### Files to create
- `src/main/services/motionGraphicBaker.service.ts`
- `src/renderer/remotion/MotionGraphicComposition.tsx`

### Agent Prompt
```
Build the Remotion-based export pipeline for ClipAI motion graphics.

The approach is the same as captions (IMPL-03 Phase 11):
1. Remotion renders the motion graphic as a transparent WebM (VP9 with alpha)
2. FFmpeg overlays the transparent WebM onto the main video

MotionGraphicComposition.tsx (Remotion composition):
  Input props: { graphic: MotionGraphic, fps: number }
  
  useCurrentFrame() and useVideoConfig() from Remotion
  const currentTimeSec = currentFrame / fps
  
  Render: same as MotionGraphicRenderer from Phase 2, but:
  - Use Remotion's interpolate() and spring() instead of Framer Motion
  - This is critical: Remotion renders frame-by-frame (not live), so we can't use Framer Motion's
    time-based animations. Must use Remotion's deterministic frame-based APIs.
  
  For entry animations, translate Framer Motion presets to Remotion equivalents:
  
  'fade':
    const opacity = interpolate(currentFrame, [0, durationFrames], [0, 1], { extrapolateRight: 'clamp' })
  
  'slide-up':
    const y = spring({ frame: currentFrame, fps, config: { stiffness: 400, damping: 35 } })
    // spring() in Remotion returns 0→1 over time
    const translateY = interpolate(y, [0, 1], [40, 0])
    const opacity = interpolate(y, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' })
  
  'zoom-in':
    const progress = spring({ frame: currentFrame, fps, config: { stiffness: 500, damping: 35 } })
    const scale = interpolate(progress, [0, 1], [0.7, 1])
  
  'bounce-in':
    const progress = spring({ frame: currentFrame, fps, config: { stiffness: 800, damping: 10 } })
    // High stiffness + low damping creates the bounce in Remotion's spring
    const scale = interpolate(progress, [0, 1], [0, 1])
  
  For loop animations:
    const loopProgress = (currentFrame % loopDurationFrames) / loopDurationFrames
    const y = interpolate(Math.sin(loopProgress * Math.PI * 2), [-1, 1], [-8, 0])
    // Use Math.sin for smooth continuous loops

motionGraphicBaker.service.ts:

async function bakeMotionGraphic(params: {
  graphic: MotionGraphic,
  clip: Clip,
  fps: number,
  canvasWidth: number,
  canvasHeight: number,
  outputDir: string,
}): Promise<string>  // returns path to transparent WebM

  const outputPath = path.join(outputDir, `mg_${clip.id}.webm`)
  const durationFrames = clip.durationFrames
  
  await renderMedia({
    composition: {
      id: 'MotionGraphicComposition',
      component: MotionGraphicComposition,
      durationInFrames: durationFrames,
      fps: params.fps,
      width: params.canvasWidth,
      height: params.canvasHeight,
      defaultProps: { graphic: params.graphic, fps: params.fps }
    },
    serveUrl: remotionBundlePath,
    codec: 'vp8',                      // VP8 supports alpha channel
    outputLocation: outputPath,
    chromiumOptions: { gl: 'angle' },   // required for Electron environment
    onProgress: ({ progress }) => console.log(`MG bake: ${Math.round(progress * 100)}%`)
  })
  return outputPath

Integration with main export pipeline (exporter.service.ts):
  After building the main FFmpeg filter_complex:
  1. Find all motionGraphic clips in the timeline
  2. For each: await motionGraphicBaker.bakeMotionGraphic(...)
  3. Add baked WebM as an FFmpeg input
  4. Add overlay filter at the correct time offset:
     [mainComposite][mgBaked]overlay=0:0:enable='between(t,${startSec},${endSec})'[withMG]

Verify: Create a timeline with a motion graphic clip (e.g., "News Bar" lower third, 5s duration, starting at 3s). Export to MP4. The news bar appears at 3s with its slide-right animation, stays for 5s, then exits. The VP8 transparent channel preserves the partial transparency of elements.
```

---

## Verification Checklist

- [ ] Phase 1: MotionGraphic clip type created, editor opens on selection, elements added
- [ ] Phase 2: All 13 entry animations, 8 loop animations, exits animate correctly with spring physics
- [ ] Phase 3: All 30 templates create correct graphics, TemplatePicker opens with category tabs
- [ ] Phase 4: Color grade, LUT, blur, vignette, PiP, chroma key all work in preview and export
- [ ] Phase 5: SRT/VTT/ASS import parses correctly, Whisper auto-sync populates word-level timing
- [ ] Phase 5: Karaoke mode highlights words in sync with audio during playback
- [ ] Phase 5: SubtitleTimeline drag interactions update segment timing
- [ ] Phase 5: Burn-in produces MP4 with styled subtitles correctly positioned
- [ ] Phase 6: Motion graphic bakes to transparent WebM via Remotion, overlays correctly in export

---

## Appendix: FFmpeg Subtitle & Overlay Quick Reference

```bash
# Burn SRT subtitles with custom font
ffmpeg -i video.mp4 \
  -vf "subtitles=subs.srt:fontsdir=/path/to/fonts:force_style='Fontname=Montserrat,Bold=1,Fontsize=24,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=3'" \
  output.mp4

# Overlay transparent WebM (motion graphic) at specific time
ffmpeg -i video.mp4 -i graphic.webm \
  -filter_complex "[1:v]format=yuva420p[mg];[0:v][mg]overlay=0:0:enable='between(t,3,8)'" \
  output.mp4

# Color grade: eq + colorbalance + curves
ffmpeg -i input.mp4 \
  -vf "eq=brightness=0.05:contrast=1.1:saturation=1.2,colorbalance=rs=0.05:gs=-0.02:bs=-0.03,vignette=PI/5" \
  output.mp4

# Apply LUT (.cube file)
ffmpeg -i input.mp4 -vf "lut3d=film.cube" output.mp4

# Chroma key (green screen)
ffmpeg -i foreground.mp4 -i background.mp4 \
  -filter_complex "[0:v]chromakey=0x00FF00:0.1:0.2[fg];[1:v][fg]overlay[out]" \
  -map [out] output.mp4

# Picture-in-picture (bottom-right, 25% scale)
ffmpeg -i main.mp4 -i pip.mp4 \
  -filter_complex "[1:v]scale=iw/4:ih/4[pip];[0:v][pip]overlay=W-w-20:H-h-20" \
  output.mp4

# Gaussian blur on clip
ffmpeg -i input.mp4 -vf "gblur=sigma=8" output.mp4

# Tilt-shift blur (keep center sharp, blur top/bottom)
ffmpeg -i input.mp4 \
  -vf "split[a][b];[a]crop=iw:ih/3:0:ih/3[center];[b]gblur=sigma=8[blurred];[blurred][center]overlay=0:ih/3" \
  output.mp4
```

---

## Agent Skills Reference (for Claude Code / Codex)

When implementing motion graphics and animations, agents should follow these rules from richtabor's motion-design skill:

```
# Motion Design Rules for Agents (from richtabor/agent-skills motion-design)

1. Give every animation a purpose. If you cannot articulate why it's animating, remove it.

2. Duration defaults by interaction type:
   hover/feedback: 100-150ms
   reveal/entrance: 200-400ms  
   layout change: 300-500ms
   complex choreography: 400-800ms
   NEVER: > 1000ms for UI elements (users stop waiting)

3. Easing rules:
   Entering: ease-out (fast start, slow finish — decelerates into place)
   Exiting: ease-in (slow start, fast finish — accelerates away)
   Position shift: ease-in-out
   Loops: linear (rotation, shimmer) or ease-in-out (breathe, float)
   Elastic/bounce: spring physics ONLY — never fake with keyframes if spring works

4. Spring config cheat sheet:
   Snappy UI: stiffness:400, damping:35
   Bouncy: stiffness:600, damping:15
   Heavy/slow: stiffness:200, damping:25
   Gentle: stiffness:250, damping:40

5. Stagger reveals: 
   30-50ms between letters, 80-120ms between words, 100-150ms between elements
   Never stagger more than 8 items — reduce delay if more

6. Never animate: color changes alone (use transition: color 0.15s), text reflow,
   things the user isn't looking at, background decorations.
```
