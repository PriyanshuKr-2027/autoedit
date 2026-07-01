# ClipAI — Implementation Plan 6: MCP as External Agent Brain (Updated)

> Simplified architecture based on actual setup:
> - Primary external agent: **Antigravity** (using Claude Sonnet 4.6 with extended thinking internally)
> - Any connected agent handles ALL tasks — reasoning, code gen, editing, motion graphics
> - ONLY exception: asset generation (image/video) is Antigravity-exclusive because
>   Claude and Codex have no image/video generation models built in
> - No agent-specific tool subsets. Full tool surface exposed to every connected agent.

---

## Architecture: One Agent, Full Brain

```
┌──────────────────────────────────────────────────┐
│                ClipAI Desktop App                │
│                                                  │
│  ┌─────────────────┐   ┌───────────────────────┐ │
│  │  In-App Chat    │   │   MCP Server :19790   │ │
│  │  Groq llama     │   │                       │ │
│  │  (fallback when │   │  Full tool surface:   │ │
│  │  no agent       │   │  - Timeline ops       │ │
│  │  connected)     │   │  - render_remotion    │ │
│  └─────────────────┘   │  - generate_asset     │ │
│                        │  - AI pipeline tools  │ │
│  Same executor ──────► │  - export             │ │
│                        └──────────┬────────────┘ │
└─────────────────────────────────-─│──────────────┘
                                    │ HTTP/SSE
                         ┌──────────▼──────────┐
                         │     Antigravity      │
                         │                     │
                         │  Brain:             │
                         │  Claude Sonnet 4.6  │
                         │  + Extended Thinking│
                         │                     │
                         │  Unique capability: │
                         │  Nano Banana Pro    │
                         │  (image + video gen)│
                         └─────────────────────┘

Any other agent that connects (future):
  Gets the same full tool surface.
  Just won't have generate_asset/generate_broll_video
  unless they also have a generation model.
```

---

## What Claude Sonnet 4.6 Thinking Inside Antigravity Actually Means

Claude Sonnet 4.6 with extended thinking is **better for planning than a plain Claude API call** because:
- Extended thinking lets it reason through multi-step edit plans without token pressure
- It can think through the full timeline context, transcript, scene list, beat timestamps before proposing
- The thinking budget can be set high for complex edit plans, low for simple commands
- This is literally better than what "Claude Code subscription" would give — Claude Code uses Sonnet too but without configurable thinking budgets

For The Director: when Antigravity is connected, extended thinking mode should be used for plan generation. The thinking traces don't need to be shown in the ClipAI UI — just the final plan.

---

## Phase 1 — Full Tool Surface (No Agent Discrimination)

### Agent Prompt
```
Build the ClipAI MCP server with a UNIFORM full tool surface.
Every connected agent gets EVERY tool. No agent-specific subsets.
The only exception is generate_asset and generate_broll_video — these check
whether the connected agent declared generation capability in its MCP initialize handshake.

Install: npm install @modelcontextprotocol/sdk zod

mcpServer.service.ts — register ALL tools for ALL agents:

━━━ INSPECTION ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

get_timeline: {}
  Returns full Timeline JSON — tracks, clips, transitions, overlays, motion graphics

get_clip: { clipId: z.string() }
  Returns full Clip object with all properties

get_media_manifest: {}
  All imported assets with paths, durations, dimensions

search_media: { query: z.string(), mode: z.enum(['visual','transcript','both']).default('both') }
  Searches local indexed footage + transcript index

get_project_info: {}
  { fps, resolution, totalFrames, totalDuration, trackCount, clipCount, projectDir }

get_transcript: { assetId: z.string() }
  Word-level transcript for an asset if indexed

sample_frame: { clipId: z.string(), atFrame: z.number().int() }
  Returns base64 JPEG of that frame — critical for Antigravity's visual understanding
  ffmpeg -i clip -vf "select=eq(n\,{frame})" -frames:v 1 -f image2pipe -vcodec mjpeg pipe:1

analyze_clip: { clipId: z.string() }
  Quick analysis: { duration, hasAudio, hasSpeech, dominantColors, sceneCount, bpm? }

get_capabilities: {}
  Returns what THIS ClipAI instance supports:
  { tools: string[], generationAvailable: boolean, installedModels: string[], apiKeysConfigured: string[] }

━━━ TIMELINE EDITING ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

add_clip: { trackId, mediaRef, startFrame, durationFrames, trimStartFrame?, speed? }
move_clip: { clipId, newStartFrame, newTrackId? }
trim_clip: { clipId, edge: z.enum(['start','end']), newFrame: z.number().int() }
split_clip: { clipId, atFrame: z.number().int() }
remove_clip: { clipId }
ripple_delete: { clipId }
duplicate_clip: { clipId }
set_clip_property: { clipId, property: z.string(), value: z.any() }

add_track: { type: z.enum(['video','audio']), name: z.string().optional() }
remove_track: { trackId }
set_track_property: { trackId, property: z.string(), value: z.any() }

add_transition: { clipAId, clipBId, type: z.string(), durationFrames: z.number().int() }
remove_transition: { transitionId }

add_keyframe: { clipId, property, frame: z.number().int(), value: z.any(), interpolation: z.enum(['linear','hold','smooth']).default('linear') }
remove_keyframe: { clipId, property, frameIndex: z.number().int() }

add_overlay: { clipId, overlay: z.object({ type: z.string() }).passthrough() }
remove_overlay: { clipId, overlayId }

set_playhead: { frame: z.number().int() }

━━━ AI PIPELINE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

transcribe_clip: { clipId, language: z.string().optional() }
  Runs Whisper chain → returns TranscriptResult + indexes for search

apply_face_zoom: { clipId, scale: z.number().default(1.3) }
apply_denoise: { clipId, strength: z.number().default(0.8) }
remove_silence: { clipId, thresholdDb: z.number().default(-40) }
smart_reframe: { clipId, targetAspect: z.enum(['9:16','1:1','4:3']) }
detect_beats: { clipId } → { bpm, beatTimestamps }
separate_vocals: { clipId } → { vocalsAssetId, instrumentalAssetId }

generate_voiceover: { text, voice: z.string().optional() }
  Uses ElevenLabs or Piper. Returns assetId.

search_broll: { query, source: z.enum(['local','pexels','pixabay','all']).default('all') }
  Stock search — no generation, just search Pexels/Pixabay/local index

search_sfx: { query, maxDuration: z.number().optional(), licenseCC0: z.boolean().default(true) }
download_broll: { resultId }
download_sfx: { soundId: z.number().int() }

━━━ MOTION GRAPHICS & CODE (available to ALL agents) ━━━━━━━━━━━━

render_remotion_code: {
  componentCode: z.string(),
  durationFrames: z.number().int(),
  fps: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  props: z.record(z.any()).optional(),
  placeOnTimeline: z.boolean().optional(),
  trackId: z.string().optional(),
  startFrame: z.number().int().optional()
}
  Antigravity (with Claude Sonnet thinking) writes Remotion JSX.
  ClipAI compiles + renders to transparent WebM.
  Drops onto timeline as an overlay clip.

add_motion_graphic_from_template: {
  templateId: z.string(),
  startFrame: z.number().int(),
  durationFrames: z.number().int().optional()
}
update_motion_graphic_element: { graphicId, elementId, patch: z.record(z.any()) }
add_subtitle_track: { clipId, segments: z.array(z.any()), style: z.any().optional() }
sync_subtitles: { clipId, language: z.string().optional() }

━━━ ASSET GENERATION (Antigravity only — checked at runtime) ━━━━━

generate_asset: {
  prompt: z.string(),
  type: z.enum(['image','video']),
  durationSeconds: z.number().optional(),
  aspectRatio: z.enum(['16:9','9:16','1:1']).default('16:9'),
  style: z.string().optional(),
  filePath: z.string().optional(),      // agent provides if already generated
  downloadUrl: z.string().optional(),   // agent provides URL if generated externally
  placeOnTimeline: z.boolean().optional(),
  startFrame: z.number().int().optional(),
  trackId: z.string().optional()
}
  Logic:
  if (params.filePath || params.downloadUrl) → import immediately (any agent can use this)
  else → check if calling agent has generation capability:
    if yes (Antigravity) → wait for agent to generate + call back with filePath
    if no → try Replicate/fal.ai fallback, or return error "no generation model available"

generate_broll_video: {
  prompt: z.string(),
  durationSeconds: z.number().default(5),
  aspectRatio: z.enum(['16:9','9:16']).default('16:9'),
  style: z.string().optional(),
  referenceClipId: z.string().optional()
}
  Available to all agents. For Antigravity: use Nano Banana Pro.
  For others without generation: returns { error: 'No video generation model available. Use search_broll instead.' }

━━━ PLAN & EXECUTE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

propose_edit_plan: {
  instruction: z.string(),
  clipId: z.string().optional(),
  includeContext: z.boolean().default(true)
}
  When called by an external agent:
  - Returns the full context (timeline, transcript, scenes, beats) as structured data
  - The AGENT does the reasoning (Claude Sonnet 4.6 thinking in Antigravity's case)
  - Agent then calls execute_plan with the steps it decided on
  - ClipAI's internal Groq planner is NOT used when an external agent is connected

execute_plan: {
  steps: z.array(z.object({ tool: z.string(), args: z.record(z.any()), description: z.string().optional() }))
}
  Executes tool calls in sequence. Returns array of results.

━━━ EXPORT ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export_video: { outputPath: z.string().optional(), format: z.string().optional(), resolution: z.string().optional(), startFrame: z.number().optional(), endFrame: z.number().optional() }
export_clip: { clipId, outputPath: z.string().optional() }
export_subtitle_file: { clipId, format: z.enum(['srt','vtt','ass']), outputPath: z.string().optional() }
get_job_status: { jobId: z.string() }

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Connection info on startup:
  console.log('ClipAI MCP: http://127.0.0.1:19790/mcp')
  console.log('Antigravity: add as MCP server in settings → http://127.0.0.1:19790/mcp')

Verify: Connect Antigravity. Call get_capabilities — returns full tool list.
Call get_timeline → returns current timeline. Call add_track + add_clip → 
appears in UI. Call render_remotion_code with simple JSX → renders and returns assetId.
```

---

## Phase 2 — propose_edit_plan Redesigned for External Reasoning

### Agent Prompt
```
Redesign propose_edit_plan so that when an external agent (Antigravity) calls it,
ClipAI returns RICH CONTEXT for the agent to reason over — not a pre-cooked plan.

The agent is Claude Sonnet 4.6 with extended thinking. It is better at planning than
ClipAI's internal Groq model. So don't plan internally — give the agent everything it
needs to plan itself, then let it call execute_plan with its own decisions.

Updated propose_edit_plan implementation in timelineExecutor.service.ts:

async function proposeEditPlan(instruction: string, clipId?: string, includeContext = true): Promise<EditPlanContext>

  const timeline = getTimeline()
  const manifest = getMediaManifest()

  // Find the primary clip to work with
  const targetClip = clipId
    ? findClipById(timeline, clipId)?.clip
    : findMostRecentOrLongestClip(timeline)

  const context: EditPlanContext = {
    instruction,
    timeline: timeline,                    // full timeline JSON
    targetClipId: targetClip?.id,
    videoDuration: targetClip ? targetClip.durationFrames / timeline.fps : 0,
    fps: timeline.fps,
  }

  if (includeContext && targetClip) {
    // Collect all available signals in parallel (same as The Director)
    const [transcript, beats, scenes] = await Promise.allSettled([
      getIndexedTranscript(targetClip.mediaRef),
      getCachedBeats(targetClip.mediaRef),
      getCachedScenes(targetClip.mediaRef),
    ])

    context.transcript = transcript.status === 'fulfilled' ? transcript.value : null
    context.beats = beats.status === 'fulfilled' ? beats.value : null
    context.scenes = scenes.status === 'fulfilled' ? scenes.value : null

    // Give the agent the available edit actions vocabulary
    context.availableActions = Object.entries(EDIT_ACTIONS).map(([name, def]) => ({
      name,
      description: def.description,
      params: def.params,
    }))

    // Give the agent available assets
    context.availableAssets = Object.entries(manifest.assets).map(([id, a]) => ({
      id,
      name: a.name,
      mediaType: a.mediaType,
      duration: a.duration,
    }))
  }

  return context  // Agent reasons over this and calls execute_plan

MCP tool returns this context as JSON.
The MCP tool description explicitly instructs the agent:
  "This tool returns context for YOU to reason over and create an edit plan.
   Analyze the transcript, scenes, beats, and instruction.
   Then call execute_plan with your decided steps.
   Use extended thinking if available — this is a complex reasoning task."

Verify: Antigravity calls propose_edit_plan({ instruction: "make this more engaging", includeContext: true }).
Returns full JSON with timeline, transcript words, scene timestamps, beat timestamps, action vocabulary.
Antigravity's Claude Sonnet 4.6 thinking processes this and calls execute_plan with specific steps.
The steps appear in the ClipAI Agent Panel as a PlanReviewCard.
```

---

## Phase 3 — render_remotion_code (Antigravity Writes Motion Graphic Code)

### Agent Prompt
```
Build the render_remotion_code pipeline. When Antigravity (Claude Sonnet 4.6 thinking)
calls this tool, it has already written the Remotion JSX. ClipAI compiles and renders it.

The tool description in the MCP server must be detailed enough for Claude Sonnet to
write correct Remotion code on the first try. Include examples in the description.

Tool description for MCP (the text Claude reads before generating code):
  "Render a custom motion graphic by submitting Remotion JSX component code.
  
  RULES FOR YOUR COMPONENT:
  1. Use useCurrentFrame() and useVideoConfig() — NOT setTimeout or Date.now()
  2. Use interpolate() for smooth value transitions based on frame number
  3. Use spring() for physics-based animations (stiffness 300-600, damping 20-40)
  4. Use AbsoluteFill for full-canvas elements
  5. All positioning: absolute, in pixels (canvas is width x height from useVideoConfig)
  6. Available imports: react, remotion, @remotion/motion-blur
  
  COORDINATE SYSTEM:
  - Canvas: 1920x1080 by default (use useVideoConfig().width/height to be safe)
  - Origin top-left, Y increases downward
  - Lower third: bottom 15-20% of canvas height
  
  COMMON PATTERNS:
  
  Fade in text over 20 frames:
  const opacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' })
  
  Slide up from below over 25 frames:
  const translateY = interpolate(frame, [0, 25], [40, 0], { extrapolateRight: 'clamp' })
  
  Spring bounce entrance:
  const scale = spring({ frame, fps, config: { stiffness: 400, damping: 28 } })
  
  Float loop (use sin for smooth loop):
  const floatY = Math.sin(frame / fps * Math.PI * 2 / 3) * 8
  
  EXAMPLE — News Lower Third:
  
  import { AbsoluteFill, useCurrentFrame, useVideoConfig, interpolate, spring } from 'remotion'
  
  export default function NewsLowerThird() {
    const frame = useCurrentFrame()
    const { fps, width, height } = useVideoConfig()
    
    const slideIn = spring({ frame, fps, config: { stiffness: 380, damping: 32 } })
    const opacity = interpolate(frame, [0, 10], [0, 1], { extrapolateRight: 'clamp' })
    const x = interpolate(slideIn, [0, 1], [-300, 0])
    
    return (
      <AbsoluteFill>
        <div style={{
          position: 'absolute', bottom: height * 0.1, left: 60,
          transform: `translateX(${x}px)`, opacity,
          background: '#1a1aff', padding: '12px 24px',
          fontFamily: 'Montserrat', fontSize: 42, fontWeight: 900, color: 'white'
        }}>
          BREAKING NEWS
        </div>
      </AbsoluteFill>
    )
  }
  "

remotionCodeRunner.service.ts: (same as IMPL-05 Phase 6 but simplified)

  Sandbox validation:
    Forbidden patterns: require('child_process'), require('fs'), require('net'),
    eval(), new Function(), fetch(), XMLHttpRequest, process.env (outside allowed list)
    
    Use esbuild to compile and catch syntax errors before sandbox check.
    
  Rendering:
    Use @remotion/renderer renderMedia() with codec: 'vp8' (alpha channel support)
    Output to temp dir as .webm
    
  On success: import the .webm as an asset, return assetId
  On compile error: return { error: compilationError } so agent can fix and retry

Verify: Connect Antigravity. Ask it via the Agent Panel: "Add a lower third that says 
'Priyanshu - Developer' with a blue slide-in animation". Antigravity uses Claude Sonnet 4.6
thinking to write Remotion JSX, calls render_remotion_code. ClipAI compiles + renders.
The lower third appears on the timeline as a transparent overlay clip.
```

---

## Phase 4 — generate_asset for Antigravity (Nano Banana Pro)

### Agent Prompt
```
Build the generate_asset flow optimized for Antigravity + Nano Banana Pro.

The flow when Antigravity calls generate_asset:

Case 1 — Antigravity generates FIRST then notifies ClipAI:
  Antigravity generates the video/image via Nano Banana Pro on its side.
  It downloads the result to a local temp path.
  It calls generate_asset({ filePath: localPath, prompt, placeOnTimeline: true, ... })
  ClipAI receives filePath, imports into manifest, places on timeline.
  This is the PREFERRED flow — no waiting on ClipAI's side.

Case 2 — Antigravity asks ClipAI to generate (passthrough):
  Antigravity calls generate_asset({ prompt, type: 'video', downloadUrl: nbbUrl })
  where nbbUrl is the Nano Banana Pro result URL.
  ClipAI downloads and imports.

Case 3 — No Antigravity, use fallback providers:
  Check REPLICATE_API_KEY → use Replicate
  Check FAL_API_KEY → use fal.ai
  Neither → return { error: 'No generation provider. Connect Antigravity or set Replicate/fal.ai key.' }

assetGenerator.service.ts:

async function generateAsset(params: GenerateAssetParams, callerAgentId?: string): Promise<GenerateAssetResult>

  // Fastest path: file already exists
  if (params.filePath && fs.existsSync(params.filePath)) {
    return importAndReturn(params.filePath, params.prompt, 'agent-provided')
  }
  
  // URL provided
  if (params.downloadUrl) {
    const localPath = await downloadToTemp(params.downloadUrl)
    return importAndReturn(localPath, params.prompt, 'agent-provided-url')
  }
  
  // Need to generate — try providers in order
  const providers = [
    replicateProvider,    // if REPLICATE_API_KEY set
    falProvider,          // if FAL_API_KEY set
  ].filter(p => p.isAvailable())
  
  if (!providers.length) {
    throw new Error(
      'No generation provider available. ' +
      'Antigravity: generate the asset on your side and call this tool with filePath or downloadUrl. ' +
      'Or configure REPLICATE_API_KEY or FAL_API_KEY in ClipAI settings.'
    )
  }
  
  const result = await providers[0].generate(params)
  return importAndReturn(result.localPath, params.prompt, providers[0].name)

generate.ipc.ts:
  'generate:asset' → enqueues via exportQueue, broadcasts progress, returns result
  'generate:brollVideo' → same but for video specifically, uses generateAsset with type:'video'

Settings panel addition (from IMPL-03 Phase 12):
  Add "Generation" section:
  - Replicate API Key (with test button)
  - fal.ai API Key (with test button)
  - "Primary provider" dropdown: Auto / Replicate / fal.ai
  - Note: "When Antigravity is connected, it handles generation directly — these keys are only used as fallback"

Verify: Connect Antigravity. In the Agent Panel, type "generate a 5-second ocean B-roll and add it to the timeline".
Antigravity generates via Nano Banana Pro, gets back a URL/file, calls generate_asset with downloadUrl + placeOnTimeline:true.
The ocean video clip appears on the timeline. Without Antigravity, the same request falls back to Replicate.
```

---

## Phase 5 — Connection UI (Simplified — One Agent Focus)

### Agent Prompt
```
Build the connection status UI for ClipAI. Simplified for the Antigravity-first setup.

AgentConnections.tsx (in toolbar):

Collapsed state:
  - Green pulsing dot when Antigravity connected
  - Gray dot when disconnected
  - Tooltip: "Antigravity connected" or "No agent connected"

Expanded popover (click):

  IF CONNECTED:
  ┌─────────────────────────────────────┐
  │ ● Antigravity                  ✕   │
  │ Model: Claude Sonnet 4.6 Thinking  │
  │ Connected 3 min ago                │
  │ Last: render_remotion_code (2s ago)│
  │                                    │
  │ Generation: ✓ Nano Banana Pro      │
  │ Reasoning:  ✓ Extended Thinking    │
  │ Code gen:   ✓                      │
  └─────────────────────────────────────┘

  IF DISCONNECTED:
  ┌─────────────────────────────────────┐
  │ No agent connected                 │
  │                                    │
  │ Connect Antigravity:               │
  │ MCP endpoint:                      │
  │ http://127.0.0.1:19790/mcp         │
  │ [Copy endpoint]                    │
  │                                    │
  │ In Antigravity settings:           │
  │ Add MCP server → paste endpoint    │
  └─────────────────────────────────────┘

When Antigravity connects: toast "Antigravity connected ✓ — Claude Sonnet 4.6 Thinking active"
When disconnects: toast "Antigravity disconnected — using built-in Groq model"

Agent Panel mode indicator (top of AgentPanel):
  When connected: "● Antigravity (Claude Sonnet 4.6)" badge in blue
  When disconnected: "● Built-in (Groq llama)" badge in zinc

The Director delegation (in director.ipc.ts):
  if (mcpConnections.hasConnectedAgent()) {
    // Don't run internal Groq planner
    // Return context for the external agent to plan
    return proposeEditPlan(instruction, clipId, true)  // rich context return
  } else {
    // Run internal Groq planner (fallback)
    return generatePlanInternal(context, instruction, mode)
  }

Verify: Start ClipAI without Antigravity → Agent Panel shows "Built-in (Groq llama)".
Add ClipAI MCP endpoint to Antigravity settings. Green dot appears, toast shows.
Agent Panel switches to "Antigravity (Claude Sonnet 4.6)". In Plan mode,
"make this video more engaging" now uses Antigravity's reasoning instead of Groq.
```

---

## Summary: The Actual Workflow

```
User opens ClipAI, Antigravity is connected via MCP.

Everything the internal Groq model was going to do,
Claude Sonnet 4.6 with extended thinking now does instead.
Better reasoning. Better plans. Better edit decisions.

ADDITIONALLY, Antigravity can:
  - Generate B-roll videos via Nano Banana Pro (drop on timeline)
  - Generate image stills (drop as image clip)
  - Write custom Remotion motion graphic code (ClipAI renders it)
  - Search + download stock footage (Pexels/Pixabay)
  - Run The Director analysis with extended thinking
  - Execute multi-step edit plans atomically

If user doesn't have Antigravity connected:
  ClipAI falls back to built-in Groq llama
  Stock search still works (Pexels/Pixabay/Freesound)
  Generation falls back to Replicate/fal.ai if keys configured
  Motion graphic templates still work (no code gen needed)

Future agents (if user gets Claude Code or Codex):
  Connect the same MCP endpoint
  Get the exact same full tool surface
  Won't have Nano Banana generation — use search_broll instead
  Can write Remotion code for motion graphics (render_remotion_code still works)
```

---

## Verification Checklist

- [ ] All 50+ tools work from Antigravity via MCP
- [ ] generate_asset with filePath/downloadUrl imports immediately (any agent)
- [ ] generate_asset without filePath: Antigravity path works, fallback to Replicate
- [ ] generate_broll_video: Antigravity generates, ClipAI imports + places on timeline
- [ ] render_remotion_code: Antigravity writes JSX, ClipAI compiles + renders to WebM
- [ ] propose_edit_plan returns rich context (not pre-cooked plan) to external agent
- [ ] execute_plan runs agent's decided steps atomically
- [ ] Agent Panel shows "Antigravity (Claude Sonnet 4.6)" when connected
- [ ] Disconnecting Antigravity falls back to built-in Groq cleanly
- [ ] Connection UI shows endpoint, model, last tool used
