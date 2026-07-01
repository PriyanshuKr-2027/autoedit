# ClipAI — Implementation Plan 4: Transitions, Layers, Cut/Split, Text Effects & Fonts

> Research sources: FFmpeg 8.0.1 xfade docs, xfade-easing repo, Framer Motion docs, TikTok/CapCut font trends 2025-2026, Google Fonts API.
> Prerequisite: IMPL-01 (UI) and IMPL-02 (Editor Features) complete.
> Each phase is independently testable. Give agents one phase at a time.

---

## Research Summary

### FFmpeg xfade — All 44 Native Transitions
FFmpeg 8.0.1 supports exactly these transitions via the `xfade` filter:

**Fade family**: `fade` `fadeblack` `fadewhite` `fadegrays`
**Wipe family**: `wipeleft` `wiperight` `wipeup` `wipedown` `wipetl` `wipetr` `wipebl` `wipebr`
**Slide family**: `slideleft` `slideright` `slideup` `slidedown`
**Smooth family**: `smoothleft` `smoothright` `smoothup` `smoothdown`
**Circle/Iris**: `circleopen` `circleclose` `circlecrop`
**Rect/Shape**: `rectcrop` `vertopen` `vertclose` `horzopen` `horzclose`
**Diagonal**: `diagtl` `diagtr` `diagbl` `diagbr`
**Slice**: `hlslice` `hrslice` `vuslice` `vdslice`
**Misc**: `dissolve` `pixelize` `distance` `radial` `hblur` `squeezeh` `squeezev` `zoomin` `custom`

**Key constraint**: Both clips must have the same resolution, fps, and pixel format before xfade. Always normalize with `settb=AVTB,fps=30/1` before applying.

**Multi-clip chaining formula**:
```
offset = (sum of all previous clip durations) - (sum of all previous transition durations)
```

### Text Animation Types (Framer Motion)
Spring-based: `bounce` `elastic` `overshoot` `spring`
Reveal: `typewriter` `stagger-fade` `word-by-word` `letter-by-letter`
Entrance: `slide-up` `slide-down` `zoom-in` `blur-in` `flip-in` `rotate-in`
Loop: `shimmer` `wave` `pulse` `gradient-shift`
Glitch: `glitch` `scramble` `noise`
3D: `rotate-x` `rotate-y` `perspective-flip`

### Trending Fonts 2025-2026
**Ultra-trending**: Montserrat Bold (Hormozi style), TikTok Sans (open source July 2025), Anton (Google Fonts)
**Bold/Impact**: Impact, Bebas Neue, Black Han Sans, Oswald, Barlow Condensed
**Clean modern**: Inter, DM Sans, Plus Jakarta Sans, Geist, Bricolage Grotesque
**Aesthetic/soft**: Playfair Display, Cormorant Garamond, DM Serif Display
**Handwriting**: Caveat, Dancing Script, Pacifico, Sacramento, Beth Ellen
**Retro/display**: Space Grotesk, Archivo Black, Syne, Epilogue
**Fun/bold**: Righteous, Fredoka One, Nunito, Poppins, Raleway
**Neon/glow aesthetic**: Orbitron, Exo 2, Russo One, Teko
**Pixel/gaming**: Press Start 2P, VT323, Share Tech Mono

---

## Phase 1 — Transition Data Model + Timeline UI

### What gets built
Transitions stored as first-class objects between clips on the timeline. Visual representation on the canvas (overlap zone). Transition picker panel.

### Files to create
- `src/shared/types/transition.ts`
- `src/renderer/components/panels/TimelinePanel/TransitionMarker.tsx`
- `src/renderer/components/TransitionPicker.tsx`
- `src/renderer/store/transitionStore.ts`

### Agent Prompt
```
Build the transition data model and timeline UI for ClipAI.

Transition type definition (src/shared/types/transition.ts):

type XfadeTransition =
  | 'fade' | 'fadeblack' | 'fadewhite' | 'fadegrays'
  | 'wipeleft' | 'wiperight' | 'wipeup' | 'wipedown'
  | 'wipetl' | 'wipetr' | 'wipebl' | 'wipebr'
  | 'slideleft' | 'slideright' | 'slideup' | 'slidedown'
  | 'smoothleft' | 'smoothright' | 'smoothup' | 'smoothdown'
  | 'circleopen' | 'circleclose' | 'circlecrop'
  | 'rectcrop' | 'vertopen' | 'vertclose' | 'horzopen' | 'horzclose'
  | 'diagtl' | 'diagtr' | 'diagbl' | 'diagbr'
  | 'hlslice' | 'hrslice' | 'vuslice' | 'vdslice'
  | 'dissolve' | 'pixelize' | 'distance' | 'radial'
  | 'hblur' | 'squeezeh' | 'squeezev' | 'zoomin'
  | 'custom'

interface Transition {
  id: string
  type: XfadeTransition
  durationFrames: number        // default: fps * 0.5 (half second)
  betweenClipA: string          // clipId of the outgoing clip
  betweenClipB: string          // clipId of the incoming clip
  trackId: string
  // Custom expr (only used when type='custom')
  customExpr?: string
  // Easing applied on top (visual only in preview, baked via expr in export)
  easing?: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'bounce' | 'elastic'
}

transitionStore (Zustand):
  transitions: Transition[]
  addTransition(t: Transition): void
  removeTransition(id: string): void
  updateTransition(id: string, patch: Partial<Transition>): void
  getTransitionBetween(clipAId: string, clipBId: string): Transition | undefined

Transition rules:
  - A transition can only exist between two ADJACENT clips on the same track
  - The transition durationFrames must be <= min(clipA.durationFrames, clipB.durationFrames) / 2
  - When a transition exists between clipA and clipB: clipB.startFrame moves LEFT by durationFrames (overlap), creating a visual "overlap zone" on the canvas

Timeline canvas changes (timelineRenderer.ts):
  - Detect adjacent clip pairs that have a transition
  - Render the overlap zone as a diagonal stripe pattern (two colors crossing over)
  - Render the transition type name in tiny text centered in the overlap zone
  - Clicking the overlap zone opens the TransitionPicker

TransitionPicker component:
  - Triggered by clicking the overlap zone between two clips
  - A popover/modal showing a 4-column grid of transition thumbnails
  - Each thumbnail: 64x36px animated GIF-style preview (static colored rectangles with CSS animation showing the transition motion as a simplified preview — no actual video needed)
  - Groups: Fades | Wipes | Slides | Shapes | Special
  - Selected transition highlighted in blue
  - Duration slider: 0.1s to 2.0s (step 0.1)
  - Easing dropdown: Linear / Ease In / Ease Out / Ease In-Out / Bounce / Elastic
  - "Apply to all" toggle — applies this transition type to all transitions in the project
  - "Remove transition" button at bottom

Keyboard shortcut: Select two adjacent clips and press T → opens TransitionPicker

Verify: Place two clips adjacent on a track. Click the gap between them — TransitionPicker opens. Select "dissolve" — overlap zone shows diagonal stripe with "dissolve" label. Adjust duration slider. Verify transitionStore.transitions array is populated correctly.
```

---

## Phase 2 — Transition Export (FFmpeg xfade)

### What gets built
The export pipeline builds FFmpeg `filter_complex` chains with xfade applied between adjacent clips that have transitions. Handles the multi-clip timing formula and normalization requirement.

### Files to create
- `src/main/services/transitionExporter.service.ts`
- `src/main/ipc/transitions.ipc.ts`

### Agent Prompt
```
Implement FFmpeg xfade export for ClipAI transitions.

transitionExporter.service.ts:

The key challenge with xfade and multiple clips is:
1. Both inputs must be normalized to the same fps and timebase FIRST
2. The offset formula: offset = previousClipDuration + previousOffset - transitionDuration
3. Must chain the outputs: [clip0][clip1]xfade...[f0]; [f0][clip2]xfade...[f1]; etc.

interface ExportClipWithTransitions {
  clipPath: string
  durationSec: number
  trimStartSec: number
  transition?: {          // transition INTO this clip (from previous clip)
    type: string
    durationSec: number
    easing?: string       // encoded into custom expr if not 'linear'
  }
}

function buildXfadeFilterComplex(clips: ExportClipWithTransitions[], outW: number, outH: number, fps: number): string
  
  Build the complete filter_complex string:
  
  1. Normalize each input:
     For clip i: [i:v]settb=AVTB,fps=${fps}/1,scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2,setsar=1[v${i}];
  
  2. Chain xfade between adjacent clips:
     let currentOutput = 'v0'
     let cumulativeOffset = 0
     
     for i from 1 to clips.length-1:
       const clip = clips[i]
       const prevClip = clips[i-1]
       const t = clip.transition
       
       if (t) {
         cumulativeOffset += prevClip.durationSec - t.durationSec
         // If custom easing, use 'custom' transition with expr
         const transType = t.easing && t.easing !== 'linear' ? 'custom' : t.type
         const exprParam = transType === 'custom' ? `:expr=${buildEasingExpr(t.type, t.easing, t.durationSec)}` : ''
         
         filterChain += `[${currentOutput}][v${i}]xfade=transition=${transType}:duration=${t.durationSec}:offset=${cumulativeOffset.toFixed(3)}${exprParam}[f${i}];`
         currentOutput = `f${i}`
       } else {
         // No transition — use concat
         filterChain += `[${currentOutput}][v${i}]concat=n=2:v=1:a=0[f${i}];`
         currentOutput = `f${i}`
         cumulativeOffset += prevClip.durationSec
       }
     
     return filterChain, output label: currentOutput

function buildEasingExpr(transition: string, easing: string, duration: number): string
  Generates an FFmpeg custom expression that applies the easing to a known transition.
  
  Easing formulas (P = progress 0 to 1 from xfade):
  ease-in:      P * P
  ease-out:     P * (2 - P)
  ease-in-out:  P < 0.5 ? 2*P*P : -1+(4-2*P)*P
  bounce:       Uses a piecewise approximation of bouncing
  elastic:      sin(13 * PI/2 * P) * pow(2, -10*P) + 1

  For xfade custom expr, the base transition formulas (e.g. fade = A*(1-P) + B*P) are
  replaced with A*(1-easedP) + B*easedP. Implement for 'fade', 'wipeleft', 'wiperight', 
  'slideup', 'slidedown' — these 5 cover 90% of use cases with easing.

applyTransitionsToTimeline(timeline: Timeline, manifest: MediaManifest, outputPath: string, settings: ExportSettings): Promise<void>
  
  1. For each track, collect clips in order with their transitions from transitionStore
  2. Build ExportClipWithTransitions[] per track
  3. Build filter_complex using buildXfadeFilterComplex for each track
  4. Run ffmpeg command:
     - Add all input files
     - Apply normalization + xfade chain
     - Overlay multiple tracks (bottom-to-top)
     - Mix audio tracks
     - Output with codec settings

transitions.ipc.ts:
  ipcMain.handle('transitions:preview', async (_e, { clipAPath, clipBPath, transitionType, durationSec }) => {
    // Generate a quick preview MP4 of just the transition between two clips (first/last 2s each)
    // Output to temp dir, return path
    const outPath = path.join(appEnv.getTempDir(), `preview_${transitionType}_${Date.now()}.mp4`)
    const cmd = `ffmpeg -i "${clipAPath}" -i "${clipBPath}" -filter_complex "[0:v]settb=AVTB,fps=30/1[v0];[1:v]settb=AVTB,fps=30/1[v1];[v0][v1]xfade=transition=${transitionType}:duration=${durationSec}:offset=2,format=yuv420p[out]" -map [out] -t ${2 + durationSec + 2} -y "${outPath}"`
    await execAsync(cmd)
    return outPath
  })

Verify: Place two clips with a "wipeleft" transition at 0.5s. Export to MP4. The output shows a left wipe between the clips. Test with "circleopen" and "dissolve" too. Multiple clips with different transitions each render correctly.
```

---

## Phase 3 — Layer System (Multi-track Compositing UI)

### What gets built
Proper layer/compositing system: tracks are layers, z-order controls, opacity per track, blend modes, track lock/solo, layer groups (folder tracks).

### Files to create
- `src/renderer/components/panels/TimelinePanel/TrackHeaders.tsx` (expand)
- `src/renderer/components/panels/TimelinePanel/LayerControls.tsx`
- `src/shared/types/timeline.ts` (add blend modes to Track)

### Agent Prompt
```
Build the layer compositing system for ClipAI. Tracks ARE layers — video tracks composite top-to-bottom (higher track index = on top visually).

Expand Track type (src/shared/types/timeline.ts):
  Add to Track interface:
    blendMode: 'normal' | 'multiply' | 'screen' | 'overlay' | 'hard-light' | 
               'soft-light' | 'difference' | 'exclusion' | 'color-dodge' | 
               'color-burn' | 'lighten' | 'darken' | 'hue' | 'saturation' | 
               'color' | 'luminosity'
    trackOpacity: number          // 0-1, applies to ALL clips on this track
    solo: boolean                 // when any track is soloed, only soloed tracks render
    locked: boolean               // prevents editing clips on this track
    collapsed: boolean            // collapses track height in timeline to 24px
    color: string                 // track accent color (hex, shown in header)
    isGroup: boolean              // folder/group track
    groupedTrackIds?: string[]    // child track IDs if isGroup=true

TrackHeaders expansion (LayerControls.tsx inline in each track header row):
  Each 180px track header now shows:
  - Track color swatch (4px left border in track.color, click to change)
  - Track name (editable on double-click)
  - Visible (eye icon) — toggle track.hidden
  - Solo (S button) — toggle track.solo; when active, dims all non-soloed tracks visually
  - Lock (padlock) — toggle track.locked; locked tracks show a lock overlay on clips
  - Mute (M) — for audio tracks only
  - Blend mode selector (tiny dropdown, only for video tracks):
    Shows current blend mode abbreviation (NOR/MUL/SCR/OVR etc.)
    Dropdown opens a 4x4 grid of blend mode options
  - Track opacity slider (thin horizontal bar below the controls row, drag to adjust 0-100%)
  - Collapse toggle (▸/▾) — collapses the track row to 24px

Track reordering:
  Drag-and-drop track headers to reorder tracks (drag the track header row up/down).
  Track order determines composite order: first track in array = bottom layer.
  During drag: show a blue insertion line between tracks.

Group tracks (folder tracks):
  Right-click track header → "Group selected tracks" → creates a group track containing selected video tracks.
  Group track has its own opacity and blend mode that applies to the entire group output.
  Collapse/expand group hides/shows child track rows.
  Group track header shows a folder icon and child count.

Blend mode in preview (CompositorCanvas):
  When drawing a clip via canvas 2D context, apply ctx.globalCompositeOperation = track.blendMode.
  Track opacity: ctx.globalAlpha = track.trackOpacity * clip.opacity.
  Solo: skip rendering tracks where !track.solo (when any track has solo=true).

Blend mode in export (FFmpeg):
  FFmpeg supports blend modes via the `blend` filter:
  [base][overlay]blend=all_mode=multiply:all_opacity=0.8[out]
  
  Map ClipAI blend modes to FFmpeg blend filter modes:
  normal → 'normal'
  multiply → 'multiply'
  screen → 'screen'
  overlay → 'overlay'
  hard-light → 'hardlight'
  soft-light → 'softlight'
  difference → 'difference'
  exclusion → 'exclusion'
  color-dodge → 'colordodge'
  color-burn → 'colorburn'
  lighten → 'lighten'
  darken → 'darken'

  In the export pipeline (exporter.service.ts), for each track with a non-normal blend mode:
  Use the blend filter instead of overlay when compositing that track onto the base.

Verify: Create two video tracks. Set the upper track's blend mode to "screen" — the preview should show screen compositing. Set track opacity to 50% — clips on that track render at half opacity. Solo one track — only that track renders in preview. Collapse a track header — timeline row shrinks to 24px.
```

---

## Phase 4 — Cut, Split, Razor Tool (Production Polish)

### What gets built
Full production-quality cut/split operations: razor tool with real-time cursor feedback, ripple-aware cut, multi-track cut at playhead, gap detection and auto-close.

### Files to create
- `src/renderer/lib/cutOperations.ts`
- `src/main/ipc/cut.ipc.ts`

### Agent Prompt
```
Implement production-quality cut and split operations for ClipAI.

cutOperations.ts (renderer-side logic):

splitAtPlayhead(trackIds?: string[]): void
  - Gets current playheadFrame from timelineStore
  - For each track in trackIds (or ALL tracks if not specified):
    - Find the clip that contains playheadFrame (startFrame <= playheadFrame < endFrame)
    - If found: call timelineStore.splitClip(clipId, playheadFrame)
  - If a clip has a linked partner on another track: split the partner too at the same frame
  - Keyboard shortcut: Cmd/Ctrl+B (industry standard for Premiere)

splitAtInOutPoints(): void
  - Splits at both the in-point AND out-point currently set (I and O keys)
  - Effectively "isolates" the segment between in/out points
  - Creates up to 3 segments: before-in, in-to-out, after-out

rippleCut(clipId: string): void
  - Splits the clip at in-point and out-point
  - Deletes the middle segment (between in/out)
  - Ripple-shifts all clips to the right on that track (and sync-locked tracks)
  - The resulting video "jumps" at the cut point — useful for removing mistakes

extractClip(clipId: string): void
  - Removes the clip, leaving a GAP (does NOT ripple-shift)
  - Opposite of rippleCut — preserves timing of other clips

liftClip(clipId: string): void  
  - Like extractClip but also deselects, used for "lift" operation in 3-point editing

closeGap(trackId: string, gapStartFrame: number): void
  - Detects the gap at gapStartFrame on the given track
  - Ripple-shifts everything after the gap left by the gap's duration
  - Keyboard shortcut: right-click empty space → "Close Gap"

Timeline canvas changes for Razor tool:
  When tool='razor':
    - Show a red vertical line following the mouse cursor across all tracks
    - Show scissors ✂ cursor icon
    - Hovering over a clip: highlight the clip under the cursor with a red tint overlay
    - Click: split the clip at that exact frame (already handled by drag controller Phase 7 IMPL-01, but expand to also show the visual feedback)
    - Show "snapping" to clip boundaries and playhead (same snap engine as moves)
  
  After a split: both resulting clips get a brief flash animation (opacity 0.5 → 1.0 in 200ms)

cut.ipc.ts (IPC bridge for FFmpeg-based cuts):
  ipcMain.handle('cut:extractSegment', async (_e, { inputPath, startSec, endSec, outputPath }) => {
    // Uses FFmpeg to extract just a portion of a clip file (for "render this segment" operations)
    // ffmpeg -i input -ss {startSec} -t {endSec - startSec} -c copy output
    // Note: use -c copy for speed (no re-encode), but note this can cause slight inaccuracy at cuts.
    // For frame-accurate cuts: use -c:v libx264 -crf 18 instead of -c copy.
    return execFFmpeg(inputPath, outputPath, startSec, endSec - startSec)
  })

Right-click context menu additions for clips:
  - "Split at Playhead" (Cmd+B)
  - "Ripple Cut" — removes this clip and closes the gap
  - "Extract Clip" — removes this clip, leaves gap
  - "Duplicate Clip" — copies clip and places it immediately after itself
  - Separator
  - "Select All on Track" — selects all clips on this clip's track
  - "Select to End" — selects this clip and all after it on this track

Verify: Place 3 clips on a track. Position playhead in the middle of clip 2. Press Cmd+B — clip splits. Right-click → "Ripple Cut" removes the left segment and closes the gap. Razor tool cursor shows red line and scissors icon. After split, both halves flash briefly.
```

---

## Phase 5 — Text Animation Effects (Framer Motion → Remotion)

### What gets built
20 text animation presets for the text clip type. Implemented as Framer Motion + React components inside the Remotion compositor. Previewed live in the CompositorCanvas. Inspector shows animation preset picker.

### Files to create
- `src/renderer/components/captions/TextAnimations.tsx`
- `src/renderer/components/panels/InspectorPanel/TextAnimationPicker.tsx`
- `src/shared/types/textAnimation.ts`

### Agent Prompt
```
Build 20 text animation presets for ClipAI using Framer Motion.

Text animation type (src/shared/types/textAnimation.ts):

type TextAnimationPreset = 
  | 'none'
  // Entrance (plays once at clip start)
  | 'fade-in' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right'
  | 'zoom-in' | 'zoom-bounce' | 'blur-in' | 'flip-in-x' | 'flip-in-y'
  | 'typewriter' | 'word-by-word' | 'letter-stagger'
  // Loop (plays continuously while clip is on screen)
  | 'pulse' | 'shimmer' | 'wave' | 'float'
  // Emphasis
  | 'bounce' | 'shake' | 'elastic-pop'
  // Glitch/Special
  | 'glitch' | 'scramble'

interface TextAnimation {
  preset: TextAnimationPreset
  duration: number          // seconds for entrance animation (default 0.6)
  delay: number             // seconds before animation starts (default 0)
  stagger: number           // seconds between each letter/word (default 0.05)
  exitPreset?: TextAnimationPreset // optional exit animation
  exitDuration?: number
}

Add to Clip interface: textAnimation?: TextAnimation

TextAnimations.tsx — implement all 20 presets as React/Framer Motion components:

Each animation receives: { text, style, animation, currentTime, startTime, endTime }
where currentTime/startTime/endTime are in seconds (from the Remotion frame).

ENTRANCE ANIMATIONS (implement each):

fade-in:
  Split text into words, each word is a <motion.span>
  initial={{ opacity: 0 }} → animate={{ opacity: 1 }}
  transition={{ duration: animation.duration, delay: index * animation.stagger }}

slide-up:
  initial={{ opacity: 0, y: 40 }} → animate={{ opacity: 1, y: 0 }}
  transition={{ type: 'spring', stiffness: 300, damping: 30, delay: index * animation.stagger }}

slide-down:
  initial={{ opacity: 0, y: -40 }} → animate={{ opacity: 1, y: 0 }}
  Spring transition, per-word stagger

slide-left:
  initial={{ opacity: 0, x: 60 }} → animate={{ opacity: 1, x: 0 }}
  Spring, per-word stagger

slide-right:
  initial={{ opacity: 0, x: -60 }} → animate={{ opacity: 1, x: 0 }}
  Spring, per-word stagger

zoom-in:
  initial={{ opacity: 0, scale: 0.5 }} → animate={{ opacity: 1, scale: 1 }}
  transition={{ type: 'spring', stiffness: 400, damping: 20 }}

zoom-bounce:
  initial={{ opacity: 0, scale: 0 }} → animate={{ opacity: 1, scale: [0, 1.2, 0.9, 1.05, 1] }}
  transition={{ times: [0, 0.5, 0.7, 0.85, 1], duration: animation.duration }}
  Per-letter, high stagger for a "bouncing letters" effect

blur-in:
  initial={{ opacity: 0, filter: 'blur(20px)' }} → animate={{ opacity: 1, filter: 'blur(0px)' }}
  transition={{ duration: animation.duration }}

flip-in-x:
  Container has: style={{ perspective: '600px' }}
  Each letter: initial={{ rotateX: 90, opacity: 0 }} → animate={{ rotateX: 0, opacity: 1 }}
  transition={{ type: 'spring', stiffness: 300, damping: 25, delay: index * 0.03 }}

flip-in-y:
  Same as flip-in-x but rotateY

typewriter:
  Split text into characters. Reveal one character at a time.
  Each char: initial={{ opacity: 0 }} → animate={{ opacity: 1 }}
  transition={{ delay: index * (animation.stagger ?? 0.05) }}
  Add a blinking cursor ▌ at end that fades out after full reveal

word-by-word:
  Same as typewriter but split by words, not characters.
  animation.stagger = 0.15 default for words

letter-stagger:
  Split into letters. Each: initial={{ opacity: 0, y: 20 }} → { opacity: 1, y: 0 }
  Stagger 0.03s between letters, spring physics

LOOP ANIMATIONS:

pulse:
  animate={{ scale: [1, 1.05, 1] }}
  transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}

shimmer:
  Use a CSS background gradient animation (linear-gradient moving left to right)
  CSS: background: 'linear-gradient(90deg, currentColor 25%, rgba(255,255,255,0.8) 50%, currentColor 75%)'
  backgroundSize: '200% 100%'
  Animate backgroundPosition from '100% 0' to '-100% 0' on repeat

wave:
  Split into letters. Each letter:
  animate={{ y: [0, -10, 0] }}
  transition={{ duration: 1, repeat: Infinity, delay: index * 0.1 }}

float:
  Entire text block:
  animate={{ y: [-4, 4, -4] }}
  transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}

EMPHASIS ANIMATIONS:

bounce:
  animate={{ y: [0, -20, 0] }}
  transition={{ type: 'spring', stiffness: 500, damping: 15 }}
  Plays once at clip start, then stays static

shake:
  animate={{ x: [0, -8, 8, -8, 8, -4, 4, 0] }}
  transition={{ duration: 0.5, times: [0, .1, .3, .5, .7, .8, .9, 1] }}
  Plays once at clip start

elastic-pop:
  initial={{ scale: 0 }} → animate={{ scale: [0, 1.3, 0.8, 1.1, 0.95, 1] }}
  transition={{ duration: 0.6, times: [0, 0.4, 0.6, 0.75, 0.9, 1] }}

GLITCH ANIMATIONS:

glitch:
  Use CSS animation with multiple text-shadow copies offset by ±2-4px in red and cyan:
  keyframes: 0%: normal, 20%: text-shadow in red+cyan offset, 21%: normal, 70%: glitched, 71%: normal
  Runs on loop every 3 seconds

scramble:
  Every 50ms, randomly replace characters with symbols from: !"#$%&'*+,-./0-9:;<=>?@A-Z[\]^_`
  Slowly reveals the correct characters one by one after animation.duration

TextAnimationPicker component (added to InspectorPanel TextTab):
  Below the font/size controls, a new "Animation" section.
  Grid of 4-per-row animation preset cards.
  Each card: name label + small animated CSS preview (use the actual Framer Motion component at 0.3x scale, running in a tiny 80x40px preview box)
  Selected = blue border
  Duration and stagger sliders appear when a non-'none' preset is selected
  "Exit animation" section below (same grid, optional)

Remotion integration:
  The TextAnimations.tsx components are used inside the Remotion CaptionComposition from IMPL-03 Phase 11.
  For text clip rendering: create a separate RemotionTextComposition that renders text clips with their animations.
  The currentTime is driven by frame/fps in Remotion.

Preview integration (CompositorCanvas):
  For text clips in the preview canvas, render a simplified version of the animation using Framer Motion directly in the renderer — no Remotion needed for preview.
  Create a <TextClipPreview> component that renders over the canvas using an absolutely positioned div (same approach as captions preview in IMPL-03).

Verify: Create a text clip. Open Inspector → Text tab → Animation picker. Select "zoom-bounce" — the text in the preview panel animates with a bouncy entrance. Select "wave" — text letters undulate continuously. Select "glitch" — glitch effect runs. Change duration slider — animation speeds up/slows down.
```

---

## Phase 6 — Font Library (Google Fonts + Bundled Trendy Fonts)

### What gets built
A curated font library of 50 trending fonts, available in the text Inspector. Google Fonts API integration for live search. System fonts picker. Font preview with the user's actual text. Custom font import (TTF/OTF files).

### Files to create
- `src/renderer/components/panels/InspectorPanel/FontPicker.tsx`
- `src/main/services/fonts.service.ts`
- `src/main/ipc/fonts.ipc.ts`
- `src/renderer/assets/fonts/` (bundled fonts)

### Agent Prompt
```
Build the font library and picker for ClipAI.

BUNDLED FONTS (download from Google Fonts, bundle in src/renderer/assets/fonts/):
Download these as woff2 files and add @font-face declarations to globals.css:

TRENDING/VIRAL (must-have):
  - Montserrat (weights: 400, 700, 900) — the "Hormozi" font, most viral caption style
  - TikTok Sans (weights: 400, 700) — available on Google Fonts as of July 2025
  - Anton (weight: 400) — bold impact, YouTube thumbnail standard
  - Bebas Neue (weight: 400) — all-caps bold, reels/shorts titles
  - Impact (system font fallback, very common)

MODERN CLEAN:
  - Inter (weights: 400, 600, 700, 900)
  - DM Sans (weights: 400, 500, 700)
  - Plus Jakarta Sans (weights: 400, 600, 800)
  - Geist (weights: 400, 600, 700) — Vercel's font
  - Space Grotesk (weights: 400, 600, 700)

DISPLAY/EDITORIAL:
  - Playfair Display (weights: 400, 700, 900)
  - DM Serif Display (weight: 400)
  - Cormorant Garamond (weights: 400, 600, 700)
  - Fraunces (weights: 400, 700)

BOLD DISPLAY:
  - Oswald (weights: 400, 600, 700)
  - Barlow Condensed (weights: 400, 700)
  - Black Han Sans (weight: 400)
  - Archivo Black (weight: 400)
  - Syne (weights: 700, 800)

FRIENDLY/ROUND:
  - Nunito (weights: 400, 700, 900)
  - Poppins (weights: 400, 600, 700, 800)
  - Fredoka One (weight: 400)
  - Righteous (weight: 400)
  - Pacifico (weight: 400)

HANDWRITING:
  - Caveat (weights: 400, 700)
  - Dancing Script (weights: 400, 700)
  - Sacramento (weight: 400)
  - Kalam (weights: 400, 700)

TECH/FUTURISTIC:
  - Orbitron (weights: 400, 700, 900)
  - Exo 2 (weights: 400, 700)
  - Russo One (weight: 400)
  - Teko (weights: 400, 600)

MINIMAL/AESTHETIC:
  - Raleway (weights: 100, 400, 700, 900)
  - Josefin Sans (weights: 100, 400, 700)
  - Cinzel (weights: 400, 700) — elegant, luxury brand look
  - Abril Fatface (weight: 400)

RETRO:
  - Righteous (weight: 400)
  - Boogaloo (weight: 400)
  - Lobster (weight: 400)
  - Leckerli One (weight: 400)

FontPicker component (replaces the basic font dropdown in TextTab):

Structure:
  - Search input at top ("Search fonts...")
  - Filter tabs: All | Trending | Modern | Display | Handwriting | Retro
  - Font list: scrollable, each row shows:
    - Font name rendered IN THAT FONT at 18px (so user sees actual look)
    - The user's current text content rendered in that font at 14px in a preview line
    - Font family category tag (sans-serif / serif / display / handwriting / monospace)
    - Weight options (if multiple weights available, show them as tiny badges: 400 600 700)
    - "Google Fonts" badge if fetched from API (not bundled)
  - Recently used fonts appear at top (tracked in localStorage)
  - Clicking a font: immediately applies it to the selected clip (live preview)
  - When a weight badge is clicked: updates clip.textStyle.fontWeight

Google Fonts integration:
  fonts.service.ts (main process):
  
  GOOGLE_FONTS_API_KEY from settings
  
  async function searchGoogleFonts(query: string): Promise<GoogleFont[]>
    GET https://www.googleapis.com/webfonts/v1/webfonts?key={KEY}&sort=popularity&capability=VF
    Filter by query matching family name
    Return top 20 matches
    Cache results for 24 hours (disk cache in userData/fonts-cache.json)
  
  interface GoogleFont {
    family: string
    variants: string[]     // ['regular', '700', '900italic', etc.]
    category: string       // sans-serif / serif / display / handwriting / monospace
    files: Record<string, string>  // variant → font file URL
  }
  
  async function downloadGoogleFont(family: string, variant: string, outputDir: string): Promise<string>
    Download the font file from files[variant] URL to userData/fonts/{family}/{variant}.woff2
    Return the local file path
    Cache check: skip download if already cached

fonts.ipc.ts:
  ipcMain.handle('fonts:search', async (_e, query) => fontsService.searchGoogleFonts(query))
  ipcMain.handle('fonts:download', async (_e, { family, variant }) =>
    fontsService.downloadGoogleFont(family, variant, appEnv.getFontsDir())
  )
  ipcMain.handle('fonts:importCustom', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Import Font',
      filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff', 'woff2'] }],
      properties: ['openFile', 'multiSelections']
    })
    // Copy font files to userData/fonts/custom/
    // Return font metadata (family name extracted from font file)
  })

Renderer font loading:
  When a Google Font is selected and downloaded: inject a <style> @font-face rule dynamically:
  const injectFont = (family: string, filePath: string) => {
    const style = document.createElement('style')
    // Use Electron's custom protocol to serve local files:
    style.textContent = `@font-face { font-family: '${family}'; src: url('clipai-fonts://${filePath}'); }`
    document.head.appendChild(style)
  }

Custom font import:
  User can drag-drop or import .ttf/.otf files from their computer.
  Imported fonts appear in a "Custom Fonts" section at the top of the picker.
  Stored in userData/fonts/custom/ and injected via @font-face on app start.

FFmpeg font rendering:
  The drawtext filter needs the font file path:
  drawtext=text='${text}':fontfile='${fontFilePath}':fontsize=${px}:fontcolor=${color}:x=${x}:y=${y}
  For Windows paths: escape backslashes → C\\:/Users/...
  
  fontsService.resolveFontPath(fontFamily: string): string
    Check bundled fonts first (assets/fonts/{family}.ttf)
    Then check userData/fonts/
    Then fall back to system font lookup

Verify: Open Inspector TextTab for a text clip. FontPicker shows all 50 bundled fonts rendered in their own typeface. Selecting Montserrat → preview updates. Searching "dancing" → Dancing Script appears. Typing a Google Fonts API key in settings → search shows Google Fonts results. Importing a .ttf file → appears in custom fonts section.
```

---

## Phase 7 — Title Templates (Pre-built Stylish Combinations)

### What gets built
20 pre-built title templates combining font + animation + color + style. One-click apply to any text clip. The "trendy" presets that CapCut and Premiere have — Lower Thirds, Title Cards, TikTok-style, Cinematic, etc.

### Files to create
- `src/renderer/components/panels/InspectorPanel/TitleTemplates.tsx`
- `src/shared/data/titleTemplates.ts`

### Agent Prompt
```
Build 20 pre-built title templates for ClipAI.

titleTemplates.ts — define each template as a complete TextStyle + TextAnimation preset:

interface TitleTemplate {
  id: string
  name: string
  category: 'tiktok' | 'youtube' | 'cinematic' | 'minimal' | 'retro' | 'luxury'
  preview: string      // short example text to show in preview
  style: Partial<TextStyle>
  animation: TextAnimation
  backgroundStyle?: {
    type: 'none' | 'solid' | 'gradient' | 'blur-box' | 'neon-glow' | 'outline-only'
    color?: string
    gradient?: string  // CSS gradient
    padding?: number
    borderRadius?: number
    opacity?: number
  }
}

Define these 20 templates:

TIKTOK CATEGORY:
1. "Hormozi Bold"
   font: Montserrat, weight: 900, size: 72, color: #FFFFFF, uppercase
   background: solid #000000 at 70% opacity, padding: 8px
   animation: word-by-word, duration: 0.4

2. "TikTok Classic"
   font: TikTok Sans, weight: 700, size: 56, color: #FFFFFF
   background: none, text-shadow: 2px 2px 4px rgba(0,0,0,0.8)
   animation: slide-up, duration: 0.3

3. "Neon Pop"
   font: Orbitron, weight: 700, size: 64, color: #00FFE0
   text-shadow: 0 0 20px #00FFE0, 0 0 40px #00FFE0, 0 0 80px #00FFE0
   background: none
   animation: zoom-bounce, duration: 0.6

4. "Fire Caption"
   font: Bebas Neue, weight: 400, size: 80, color: #FF4500, uppercase
   text-shadow: 2px 2px 0px #FFD700
   background: none
   animation: elastic-pop, duration: 0.5

5. "Soft Aesthetic"
   font: Caveat, weight: 700, size: 52, color: #F8BBD0
   background: blur-box, rgba(255,255,255,0.1), borderRadius: 12
   animation: fade-in + float loop

YOUTUBE CATEGORY:
6. "YouTube Bold"
   font: Anton, weight: 400, size: 96, color: #FFFFFF, uppercase
   background: none, stroke: 4px black
   animation: zoom-in, duration: 0.2

7. "Lower Third Pro"
   font: DM Sans, weight: 600, size: 40, color: #FFFFFF
   background: solid #FF0000 (left-aligned strip)
   animation: slide-right, duration: 0.4

8. "Reaction Text"
   font: Impact, weight: 400, size: 88, color: #FFD700, uppercase
   text-shadow: 3px 3px 0 #000
   animation: shake, duration: 0.5

9. "Clean Subtitle"
   font: Inter, weight: 500, size: 36, color: #FFFFFF
   background: solid rgba(0,0,0,0.6), borderRadius: 4, padding: 6
   animation: fade-in, duration: 0.2

CINEMATIC CATEGORY:
10. "Film Title"
    font: Cormorant Garamond, weight: 300, size: 64, color: #FFFFFF, letterSpacing: 8px
    background: none
    animation: letter-stagger, duration: 1.2, stagger: 0.08

11. "Epic Reveal"
    font: Cinzel, weight: 400, size: 72, color: #FFFFFF
    background: none, text-shadow: 0 0 30px rgba(255,255,255,0.5)
    animation: blur-in, duration: 1.5

12. "Thriller"
    font: Bebas Neue, weight: 400, size: 88, color: #CC0000
    background: none
    animation: glitch, duration: 0.8

MINIMAL CATEGORY:
13. "Clean Modern"
    font: Plus Jakarta Sans, weight: 300, size: 44, color: #FFFFFF
    background: none
    animation: fade-in, duration: 0.5

14. "Luxury"
    font: Playfair Display, weight: 700, size: 56, color: #C9A84C (gold)
    letterSpacing: 4px, uppercase
    background: none
    animation: fade-in, duration: 0.8

15. "Minimalist Line"
    font: Josefin Sans, weight: 100, size: 48, color: #FFFFFF
    borderBottom: 1px solid white
    animation: slide-left, duration: 0.6

RETRO CATEGORY:
16. "80s Retro"
    font: Orbitron, weight: 900, size: 64, color: #FF00FF
    text-shadow: 3px 3px 0 #00FFFF, 6px 6px 0 #FF00FF
    background: none
    animation: typewriter, duration: 1.0

17. "Vintage"
    font: Lobster, weight: 400, size: 72, color: #F4E4C1
    background: solid rgba(139,69,19,0.4), borderRadius: 8
    animation: zoom-in, duration: 0.4

SPECIAL CATEGORY:
18. "Karaoke Word"
    font: Montserrat, weight: 800, size: 52, color: #FFD700
    background: semi-transparent dark
    animation: word-by-word, duration: 0.1 per word (driven by transcript timing)

19. "Scramble Reveal"
    font: Space Grotesk, weight: 700, size: 60, color: #00FF88
    background: none
    animation: scramble, duration: 1.2

20. "Bounce Pop"
    font: Fredoka One, weight: 400, size: 68, color: #FF6B6B
    background: none
    animation: zoom-bounce + float loop after entrance
    per-letter colors cycling: red, orange, yellow, green, blue, violet

TitleTemplates component (in InspectorPanel TextTab):
  "Templates" button at top of TextTab → opens a template picker panel
  Horizontal scrollable row per category (TikTok | YouTube | Cinematic | Minimal | Retro)
  Each template card: 120x68px preview showing example text rendered with that template's styles
  Clicking a template: applies all style + animation properties to the selected text clip
  Shows a "Customize" chevron that expands the existing TextTab fields for fine-tuning after applying

Verify: Create a text clip. Open TextTab → Templates. Click "Hormozi Bold" — text becomes bold white with black background and word-by-word animation. Click "Neon Pop" — glowing cyan Orbitron with bounce entrance. All 20 templates apply cleanly without errors.
```

---

## Phase 8 — Transition Thumbnails + Preview (Live Preview in Timeline)

### What gets built
Real animated preview thumbnails for all 44 transition types in the TransitionPicker. Live video preview of a transition (renders a 3-second clip via FFmpeg to temp, plays in a mini preview player).

### Files to create
- `src/renderer/components/TransitionPicker.tsx` (expand from Phase 1)
- `src/renderer/assets/transition-previews/` (CSS animated preview cards)

### Agent Prompt
```
Build animated preview thumbnails for all 44 xfade transitions in ClipAI's TransitionPicker.

Approach: Each transition thumbnail is a pure CSS animated card — no video, no FFmpeg needed for the picker UI. Two colored rectangles (left=purple, right=teal) animate to simulate each transition type.

Create TransitionPreviewCard component:
  props: { transitionType: string, width: 80, height: 45, animating: boolean }
  
  Uses CSS @keyframes or Framer Motion to show a simplified version of each transition.
  
  Implement approximate visual simulations for all groups:

  Fade group (fade, fadeblack, fadewhite, fadegrays):
    Left rect fades out, right rect fades in at the center split point
    fadeblack: both pass through a black frame
    fadewhite: both pass through white
    fadegrays: desaturates during transition

  Wipe group (wipeleft, wiperight, wipeup, wipedown, wipetl, wipetr, wipebl, wipebr):
    A sharp edge moves across the card in the relevant direction, revealing the second color
    Use CSS clip-path animation: clip-path: inset(0 100% 0 0) → inset(0 0 0 0)

  Slide group (slideleft, slideright, slideup, slidedown):
    The second rect SLIDES in FROM the specified direction, pushing the first out
    Use CSS transform: translateX(-100%) → translateX(0%)
    Both rects visible during transition

  Circle/Iris group (circleopen, circleclose, circlecrop):
    Use CSS clip-path: circle(0%) → circle(150%)
    circleclose: reverse

  Diagonal group (diagtl, diagtr, diagbl, diagbr):
    Use clip-path with a polygon that starts at one corner and expands

  Special group (dissolve, pixelize, hblur, radial, squeezeh, squeezev, zoomin):
    dissolve: opacity crossfade
    pixelize: show pixelated block effect using box-shadow trickery
    hblur: CSS blur on the transition area
    zoomin: second image starts small and scales up

Group the 44 transitions in the picker:
  Tab bar: All | Fade | Wipe | Slide | Shape | Special
  
  All = grid of all 44 (4 per row, 11 rows)
  Each group shows filtered subset

Live preview in TransitionPicker:
  When hovering over a transition card:
    After 500ms hover debounce: call window.api.transitionsPreview({ clipAPath, clipBPath, transitionType, durationSec })
    Show a 3-second MP4 in a 240x135 preview player at the top of the picker
    Loading spinner while FFmpeg generates
    Clicking the card while preview is generating: still applies the transition immediately

Recently used transitions:
  Track last 5 used transitions in localStorage
  Show them in a "Recent" row above the tab bar in the picker
  No limit on re-use

Verify: Open TransitionPicker. All 44 thumbnails visible with group tabs. Hovering over "circleopen" shows the circle animation CSS preview after 500ms. After holding hover for 3s, the real FFmpeg-rendered preview loads in the top panel. Recently used transitions appear after applying a few.
```

---

## Verification Checklist

- [ ] Phase 1: Transitions stored in store, overlap zone visible on timeline canvas
- [ ] Phase 2: Multi-clip export with xfade produces correct transitions in MP4
- [ ] Phase 3: Blend modes apply in preview and export, solo/lock/group work
- [ ] Phase 4: Cut/split/ripple cut/razor all work cleanly with visual feedback
- [ ] Phase 5: All 20 text animation presets animate correctly in preview
- [ ] Phase 6: All 50 fonts load, Google Fonts search works, custom TTF import works
- [ ] Phase 7: All 20 title templates apply correctly including animation + style
- [ ] Phase 8: Transition thumbnails animate in picker, FFmpeg live preview loads on hover

---

## Appendix: FFmpeg xfade Quick Reference

```bash
# Single transition between two clips
ffmpeg -i clip1.mp4 -i clip2.mp4 \
  -filter_complex "[0:v]settb=AVTB,fps=30/1[v0];[1:v]settb=AVTB,fps=30/1[v1];[v0][v1]xfade=transition=dissolve:duration=0.5:offset=4.5,format=yuv420p[out]" \
  -map [out] -c:v libx264 -crf 18 output.mp4

# Three clips with different transitions
# Clip durations: 5s, 5s, 5s. Transitions: 0.5s each
# offsets: clip1_end - trans1 = 4.5, prev_offset + clip2_duration - trans2 = 4.5 + 5 - 0.5 = 9.0
ffmpeg -i c1.mp4 -i c2.mp4 -i c3.mp4 \
  -filter_complex \
  "[0:v]settb=AVTB,fps=30/1[v0];
   [1:v]settb=AVTB,fps=30/1[v1];
   [2:v]settb=AVTB,fps=30/1[v2];
   [v0][v1]xfade=transition=wipeleft:duration=0.5:offset=4.5[f0];
   [f0][v2]xfade=transition=circleopen:duration=0.5:offset=9.0,format=yuv420p[out]" \
  -map [out] -c:v libx264 output.mp4

# Custom easing (ease-out bounce on slideup):
# easedP = P * (2 - P)   for ease-out
# slideup base expr: if(gte(Y, H*(1-P)), B, A)
# With ease-out: easedP = P*(2-P); if(gte(Y, H*(1-easedP)), B, A)
ffmpeg -i c1.mp4 -i c2.mp4 \
  -filter_complex "[0:v][1:v]xfade=transition=custom:duration=0.6:offset=4.4:expr='st(1,P*(2-P));if(gte(Y,H*(1-ld(1))),B,A)'" output.mp4
```
