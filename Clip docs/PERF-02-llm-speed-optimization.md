# ClipAI — Speed Optimization: Groq + Cerebras + ZenMux + Parallel Execution

> The LLM inference itself (Groq ~0.4s, Cerebras ~0.2s) is NOT the bottleneck.
> The real slowness is: too many sequential tool call round trips + Python overhead (fixed in PERF-01).
> This plan fixes the LLM routing layer, adds parallel tool calling, and adds direct execution paths
> that skip the LLM entirely for recognized simple commands.

---

## Speed Breakdown (What Actually Takes Time)

```
"Add captions to this video" with current architecture:
  LLM call 1: get_tool_costs                    → 0.4s (LLM) + 0.05s (tool) = 0.45s
  LLM call 2: get_timeline                      → 0.4s + 0.05s = 0.45s
  LLM call 3: propose_edit_plan                 → 0.4s + 0.1s = 0.5s
  LLM call 4: transcribe_clip (jobId returned)  → 0.4s + 0.05s = 0.45s
  LLM call 5: get_job_status (polling x3)       → 0.4s × 3 = 1.2s
  [Whisper actually running: 20s]
  LLM call 6: add_subtitle_track                → 0.4s + 0.1s = 0.5s
  Total LLM time: ~3.5s
  Total wall time: ~24s (mostly Whisper, with Python now fixed = 20s)
  
  With fast LLM (Cerebras 0.15s per call):
  Total LLM time: ~1.3s
  Total wall time: ~21s  ← still dominated by Whisper, not LLM

Conclusion: for heavy pipeline tasks, faster LLM = marginal gain.
The wins are in: parallel tool calls, direct execution paths, smarter routing.
```

---

## Fix 1 — ZenMux as the Universal Router

### What ZenMux gives you

Single API key, all providers, auto-routes to fastest available, with fallback:

```ts
// One key, all providers:
// Groq (llama-3.3-70b): ~0.4s, 330 tokens/sec
// Cerebras (llama-3.1-70b): ~0.15s, 2100+ tokens/sec  
// Fireworks AI (llama-3.3-70b): ~0.5s, 200 tokens/sec
// Together AI: ~0.6s, 150 tokens/sec
// ZenMux routes automatically to whichever is fastest right now
```

### Agent Prompt

```
Update llmRouter.service.ts to add ZenMux as a provider with
intelligent routing. ZenMux is OpenAI-compatible so integration is trivial.

Install: npm install openai  (ZenMux uses OpenAI SDK format)

─── Add ZenMux provider ──────────────────────────────────────────────────────

const zenmuxClient = new OpenAI({
  baseURL: 'https://zenmux.ai/api/v1',
  apiKey: process.env.ZENMUX_API_KEY,
})

async function zenmuxComplete(
  systemPrompt: string,
  userPrompt: string,
  opts: LLMOptions = {}
): Promise<string> {
  const completion = await zenmuxClient.chat.completions.create({
    // ZenMux routing: automatically selects fastest provider
    // Priority: Cerebras (fastest) → Groq → Fireworks
    model: opts.preferSpeed
      ? 'cerebras/llama-3.1-70b'    // 2100+ tokens/sec
      : 'groq/llama-3.3-70b-versatile', // best quality/speed balance
    
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    
    max_tokens: opts.maxTokens ?? 2000,
    
    // ZenMux-specific: enable least-latency routing across providers
    // This header tells ZenMux to route to whichever provider responds fastest
    // Include in the request headers via the openai client's extraHeaders
  }, {
    headers: {
      'X-ZenMux-Route': 'least-latency',
      'X-ZenMux-Fallback': 'true',  // auto-failover if primary is down
    }
  })
  
  return completion.choices[0].message.content?.trim() ?? ''
}

─── Add Groq directly (no ZenMux overhead for simple tasks) ─────────────────

const groqClient = new OpenAI({
  baseURL: 'https://api.groq.com/openai/v1',
  apiKey: process.env.GROQ_API_KEY,
})

async function groqComplete(systemPrompt, userPrompt, opts = {}) {
  const res = await groqClient.chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
    max_tokens: opts.maxTokens ?? 1500,
    temperature: opts.jsonMode ? 0 : 0.3,
    response_format: opts.jsonMode ? { type: 'json_object' } : undefined,
  })
  return res.choices[0].message.content?.trim() ?? ''
}

─── Add Cerebras directly (ultra-fast for simple parsing) ───────────────────

const cerebrasClient = new OpenAI({
  baseURL: 'https://api.cerebras.ai/v1',
  apiKey: process.env.CEREBRAS_API_KEY,
})

async function cerebrasComplete(systemPrompt, userPrompt, opts = {}) {
  const res = await cerebrasClient.chat.completions.create({
    model: 'llama3.1-70b',  // Cerebras's fastest model
    messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
    max_tokens: opts.maxTokens ?? 800,
    temperature: 0,  // deterministic for command parsing
  })
  return res.choices[0].message.content?.trim() ?? ''
}

─── Updated llmComplete routing logic ───────────────────────────────────────

export async function llmComplete(
  systemPrompt: string,
  userPrompt: string,
  opts: LLMOptions = {}
): Promise<{ text: string; provider: string; latencyMs: number }> {

  // Route based on task type:
  const taskType = opts.taskType ?? 'general'
  
  // TIER 1: Skip LLM entirely for recognized patterns (0ms)
  if (taskType === 'direct') {
    return { text: opts.directResult!, provider: 'direct', latencyMs: 0 }
  }

  // TIER 2: Cerebras for ultra-simple, high-frequency tasks (0.15s)
  // - Command parsing ("add captions", "remove silence")
  // - Simple slot extraction ("what style?" "what timestamp?")
  if (taskType === 'parse' || opts.preferSpeed) {
    const t = Date.now()
    try {
      if (process.env.CEREBRAS_API_KEY) {
        const text = await withTimeout(cerebrasComplete(systemPrompt, userPrompt, opts), 5000)
        return { text, provider: 'cerebras', latencyMs: Date.now() - t }
      }
    } catch (e) { /* fall through */ }
    
    // Groq fallback
    if (process.env.GROQ_API_KEY) {
      const text = await withTimeout(groqComplete(systemPrompt, userPrompt, opts), 8000)
      return { text, provider: 'groq', latencyMs: Date.now() - t }
    }
  }

  // TIER 3: ZenMux for balanced tasks (routes to Groq/Fireworks automatically)
  // - Clip detection from transcript
  // - B-roll query extraction
  // - SFX context matching
  if (taskType === 'analyze' || taskType === 'general') {
    const t = Date.now()
    try {
      if (process.env.ZENMUX_API_KEY) {
        const text = await withTimeout(zenmuxComplete(systemPrompt, userPrompt, opts), 12000)
        return { text, provider: 'zenmux', latencyMs: Date.now() - t }
      }
    } catch (e) { /* fall through */ }
  }

  // TIER 4: Groq direct for planning (The Director when Antigravity not connected)
  if (taskType === 'plan' || opts.preferReasoning) {
    const t = Date.now()
    if (process.env.GROQ_API_KEY) {
      const text = await withTimeout(groqComplete(systemPrompt, userPrompt, { ...opts, maxTokens: 3000 }), 20000)
      return { text, provider: 'groq', latencyMs: Date.now() - t }
    }
  }

  // TIER 5: Anthropic (Claude) for best quality / when Antigravity connected
  if (process.env.ANTHROPIC_API_KEY) {
    const t = Date.now()
    const text = await withTimeout(anthropicComplete(systemPrompt, userPrompt, opts), 30000)
    return { text, provider: 'anthropic', latencyMs: Date.now() - t }
  }

  throw new Error('No LLM provider available. Set ZENMUX_API_KEY, GROQ_API_KEY, CEREBRAS_API_KEY, or ANTHROPIC_API_KEY.')
}

─── Task type usage in each call site ───────────────────────────────────────

// In parsePrompt():
llmComplete(SYSTEM_PROMPTS.PROMPT_PARSER, command, { taskType: 'parse', preferSpeed: true })
// → Cerebras: ~0.15s

// In detectClips():
llmComplete(SYSTEM_PROMPTS.CLIP_DETECTION, transcript, { taskType: 'analyze' })
// → ZenMux routes to Groq: ~0.4s

// In generatePlan() (fallback without Antigravity):
llmComplete(SYSTEM_PROMPTS.DIRECTOR, context, { taskType: 'plan', maxTokens: 3000 })
// → Groq: ~0.8s

// In extractBrollQuery():
llmComplete(shortPrompt, transcript, { taskType: 'parse', preferSpeed: true, maxTokens: 100 })
// → Cerebras: ~0.1s

Verify: Add ZENMUX_API_KEY + CEREBRAS_API_KEY to settings.
Simple command "add captions" → completed in under 0.3s for the LLM part.
Log shows: provider: 'cerebras', latencyMs: 148
```

---

## Fix 2 — Direct Execution (Skip LLM for Obvious Commands)

The biggest speed win. Many common commands don't need an LLM at all — the command is unambiguous and can be pattern-matched directly to a tool call.

### Agent Prompt

```
Add a direct execution layer BEFORE the LLM in director.ipc.ts.
Recognized commands skip the LLM entirely and execute immediately.

src/main/services/directExecutor.service.ts:

interface DirectMatch {
  tool: string
  args: Record<string, unknown>
  confidence: 'high' | 'medium'
}

const DIRECT_PATTERNS: Array<{
  pattern: RegExp
  resolve: (match: RegExpMatchArray, clipId?: string) => DirectMatch | null
}> = [
  // Remove silence
  {
    pattern: /remove\s*silence|cut\s*(dead\s*air|quiet|pauses?)/i,
    resolve: (_, clipId) => clipId ? ({
      tool: 'remove_silence',
      args: { clipId, thresholdDb: -40, minSilenceDuration: 0.5 },
      confidence: 'high'
    }) : null,
  },
  // Add captions / subtitles
  {
    pattern: /add\s*(captions?|subtitles?)|generate\s*(captions?|subtitles?)/i,
    resolve: (_, clipId) => clipId ? ({
      tool: 'sync_subtitles',
      args: { clipId, language: 'auto' },
      confidence: 'high'
    }) : null,
  },
  // Denoise audio
  {
    pattern: /denoise|remove\s*noise|clean\s*(up\s*)?audio|reduce\s*background/i,
    resolve: (_, clipId) => clipId ? ({
      tool: 'apply_denoise',
      args: { clipId, strength: 0.7 },
      confidence: 'high'
    }) : null,
  },
  // Make it 9:16 / vertical
  {
    pattern: /9.?16|vertical|portrait|tiktok\s*format|reels?\s*format/i,
    resolve: (_, clipId) => clipId ? ({
      tool: 'smart_reframe',
      args: { clipId, targetAspect: '9:16' },
      confidence: 'high'
    }) : null,
  },
  // Speed up
  {
    pattern: /speed\s*up|(?:make|set)\s*(?:it\s*)?(\d+(?:\.\d+)?)[x×]\s*(?:speed|faster)|timelapse/i,
    resolve: (match, clipId) => {
      const speed = parseFloat(match[1] ?? '1.5')
      return clipId ? ({
        tool: 'set_clip_property',
        args: { clipId, property: 'speed', value: Math.min(speed, 4) },
        confidence: 'high'
      }) : null
    },
  },
  // Slow down
  {
    pattern: /slow\s*(?:it\s*)?down|slow\s*mo|(?:make|set)\s*(?:it\s*)?0\.\d+[x×]/i,
    resolve: (match, clipId) => {
      const speed = parseFloat(match[0].match(/0\.\d+/)?.[0] ?? '0.5')
      return clipId ? ({
        tool: 'set_clip_property',
        args: { clipId, property: 'speed', value: Math.max(speed, 0.25) },
        confidence: 'high'
      }) : null
    },
  },
  // Face zoom / face tracking
  {
    pattern: /face\s*(zoom|track)|track\s*(the\s*)?face|auto\s*zoom/i,
    resolve: (_, clipId) => clipId ? ({
      tool: 'apply_face_zoom',
      args: { clipId, scale: 1.3 },
      confidence: 'high'
    }) : null,
  },
  // Separate vocals
  {
    pattern: /separate\s*vocals?|isolate\s*(voice|vocals?|speech)|extract\s*vocals?/i,
    resolve: (_, clipId) => clipId ? ({
      tool: 'separate_vocals',
      args: { clipId },
      confidence: 'high'
    }) : null,
  },
  // Color grade
  {
    pattern: /cinematic\s*look|color\s*grade|(?:make|add)\s*(it\s*)?(cinematic|vintage|moody|vibrant|warm|cool)/i,
    resolve: (match) => {
      const preset = (match[2] ?? match[1] ?? 'cinematic').toLowerCase()
      const validPresets = ['cinematic','vintage','moody','vibrant','warm','cool','clean']
      return ({
        tool: 'add_overlay',
        args: { type: 'color-grade', preset: validPresets.includes(preset) ? preset : 'cinematic' },
        confidence: 'high'
      })
    },
  },
]

export function tryDirectExecution(
  command: string,
  clipId?: string
): DirectMatch | null {
  const normalized = command.trim().toLowerCase()
  for (const { pattern, resolve } of DIRECT_PATTERNS) {
    const match = normalized.match(pattern)
    if (match) {
      const result = resolve(match, clipId)
      if (result) return result
    }
  }
  return null
}

─── Wire into director.ipc.ts ────────────────────────────────────────────────

ipcMain.handle('director:parsePrompt', async (_e, { promptText, clipId }) => {
  // Try direct execution FIRST (0ms, no LLM needed)
  const direct = directExecutor.tryDirectExecution(promptText, clipId)
  if (direct) {
    console.log(`[Director] Direct match: ${direct.tool} (skipped LLM)`)
    return [{
      tool: direct.tool,
      args: direct.args,
      description: `Direct: ${promptText}`,
      source: 'direct'
    }]
  }
  
  // Fall back to LLM parsing
  return llmRouter.llmComplete(SYSTEM_PROMPTS.PROMPT_PARSER, promptText, {
    taskType: 'parse',
    preferSpeed: true,
  })
})

This means:
"remove silence" → 0ms, direct execution
"add captions" → 0ms, direct execution
"denoise audio" → 0ms, direct execution
"make it 9:16" → 0ms, direct execution
Any unrecognized command → Cerebras ~0.15s

Verify: In Antigravity, type "remove silence". Log should show:
[Director] Direct match: remove_silence (skipped LLM)
The silence removal starts instantly with no LLM round trip.
```

---

## Fix 3 — Parallel Tool Calling

Instead of the agent calling tools one at a time (sequential), group reads together in one LLM call. Groq, Cerebras, and Antigravity (Gemini 3.5 Flash) all support parallel tool calling.

### Agent Prompt

```
Add a batch_read MCP tool that returns multiple pieces of state in one call.
This replaces 3-5 sequential get_* calls with a single call.

server.tool(
  'get_context',
  `[FAST - <300ms] Returns timeline + media manifest + cached transcript + cached beats
   in a single call. Use this at the START of every session instead of calling
   get_timeline, get_media_manifest, get_transcript separately.
   This replaces 4 FAST tool calls with 1 call, saving 3 round trips.`,
  {
    clipId: z.string().optional(),
    includeTranscript: z.boolean().default(true),
    includeBeats: z.boolean().default(false),
  },
  async ({ clipId, includeTranscript, includeBeats }) => {
    const [timeline, manifest, transcript, beats] = await Promise.all([
      Promise.resolve(executor.getTimeline()),
      Promise.resolve(executor.getMediaManifest()),
      includeTranscript && clipId ? mediaIndex.getCachedTranscript(clipId) : null,
      includeBeats && clipId ? mediaIndex.getCachedBeats(clipId) : null,
    ])

    const targetClip = clipId ? executor.findClipById(clipId)?.clip : null

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          timeline,
          manifest: {
            assetCount: Object.keys(manifest.assets ?? {}).length,
            assets: Object.entries(manifest.assets ?? {}).map(([id, a]) => ({
              id, name: a.name, mediaType: a.mediaType, duration: a.duration
            }))
          },
          targetClip: targetClip ? {
            id: targetClip.id,
            duration: targetClip.durationFrames / timeline.fps,
            mediaType: targetClip.mediaType,
          } : null,
          transcript: transcript ? {
            wordCount: transcript.words?.length ?? 0,
            language: transcript.language,
            // Send first 100 words for quick context, agent can call get_transcript for full
            preview: transcript.words?.slice(0, 100).map(w => w.word).join(' '),
          } : null,
          hasFullTranscript: !!transcript,
          beats: beats ? { bpm: beats.bpm, count: beats.beats?.length } : null,
          fps: timeline.fps,
          hint: 'Start here. Use get_transcript(assetId) for full word timestamps if needed.'
        })
      }]
    }
  }
)

Also add execute_plan as a batch executor:

server.tool(
  'execute_plan',
  `[FAST for simple ops, HEAVY for pipeline ops - returns jobId for heavy ones]
   Execute multiple editing steps in sequence.
   FAST steps (add_clip, move_clip, set_clip_property, add_transition) execute synchronously.
   HEAVY steps (transcribe, denoise, face_zoom, export) are queued and return a jobId.
   Returns array of results, one per step.`,
  {
    steps: z.array(z.object({
      tool: z.string(),
      args: z.record(z.any()),
      description: z.string().optional(),
    }))
  },
  async ({ steps }) => {
    const results = []
    
    for (const step of steps) {
      try {
        // Fast tools execute immediately
        const FAST_TOOLS = new Set([
          'add_clip','move_clip','trim_clip','split_clip','remove_clip',
          'ripple_delete','set_clip_property','add_track','add_transition',
          'set_track_property','add_keyframe','add_overlay','set_playhead'
        ])
        
        if (FAST_TOOLS.has(step.tool)) {
          // Call the tool directly
          const fn = toolFunctions[step.tool]
          if (!fn) throw new Error(`Unknown tool: ${step.tool}`)
          const result = await fn(step.args)
          results.push({ tool: step.tool, status: 'done', result })
        } else {
          // Heavy tool — enqueue and return jobId
          const jobId = await queueHeavyTool(step.tool, step.args)
          results.push({ tool: step.tool, status: 'queued', jobId })
        }
      } catch (err: any) {
        results.push({ tool: step.tool, status: 'error', error: err.message })
      }
    }
    
    return { content: [{ type: 'text', text: JSON.stringify(results) }] }
  }
)
```

---

## Fix 4 — Context Compression (Smaller Payloads to LLM)

The timeline JSON can be huge — every clip, every keyframe, every overlay. The LLM doesn't need all of this for most tasks.

### Agent Prompt

```
Compress the timeline JSON before sending to any LLM in the Director.

src/main/services/contextCompressor.service.ts:

export function compressTimeline(timeline: Timeline, mode: 'summary' | 'full' = 'summary'): object {
  if (mode === 'full') return timeline

  // Summary mode: just what the LLM needs to plan an edit
  return {
    fps: timeline.fps,
    width: timeline.width,
    height: timeline.height,
    totalSeconds: totalFrames(timeline) / timeline.fps,
    tracks: timeline.tracks.map(t => ({
      id: t.id,
      type: t.type,
      name: t.name,
      clipCount: t.clips.length,
      clips: t.clips.map(c => ({
        id: c.id,
        mediaRef: c.mediaRef,
        startSec: c.startFrame / timeline.fps,
        durationSec: c.durationFrames / timeline.fps,
        speed: c.speed !== 1 ? c.speed : undefined,
        // Omit: transform, crop, keyframes, overlays (too verbose for planning)
      }))
    }))
  }
}

export function compressTranscript(words: Word[], maxWords = 500): Word[] {
  // If transcript is short, return full
  if (words.length <= maxWords) return words
  
  // Otherwise: keep first 100 words (intro), last 50 words (outro),
  // and sample the middle every N words to hit maxWords target
  const first = words.slice(0, 100)
  const last = words.slice(-50)
  const middleCount = maxWords - 150
  const middle = words.slice(100, -50)
  const step = Math.ceil(middle.length / middleCount)
  const sampledMiddle = middle.filter((_, i) => i % step === 0)
  
  return [...first, ...sampledMiddle, ...last]
}

Apply compression in buildDirectorPrompt():
const compressedTimeline = contextCompressor.compressTimeline(context.timeline, 'summary')
const compressedWords = context.transcript
  ? contextCompressor.compressTranscript(context.transcript.words, 500)
  : null

// This reduces a typical 10k-token timeline prompt to ~1500 tokens
// Groq processes 1500 tokens ~3x faster than 10000 tokens
```

---

## Final Routing Table

```
Command type          → Provider         → Expected latency
────────────────────────────────────────────────────────────
Recognized pattern    → Direct (no LLM)  → 0ms
  ("remove silence", "add captions", "denoise")
  
Simple slot-fill      → Cerebras         → ~150ms
  ("what style for captions?", "at what time?")
  
Command parsing       → Cerebras         → ~150ms
  ("add a zoom at the key moment")
  
B-roll query extract  → Cerebras         → ~100ms
  (extract keywords from transcript)
  
Clip segment detect   → Groq via ZenMux  → ~400ms
  (find viral moments in transcript)
  
Edit planning         → Groq via ZenMux  → ~700ms
  (Director with compressed context)
  
Complex edit plan     → Antigravity      → ~2-5s
  (multi-signal, extended thinking)
  
Batch reads           → get_context tool → ~50ms
  (replaces 4-5 sequential tool calls)

After all fixes:
  Simple edit ("remove silence") → 0ms LLM + 8s Whisper = 8s total
  Medium edit ("add captions")   → 0ms LLM + 8s Whisper = 8s total
  Complex edit ("auto-edit")     → 700ms LLM + 8s Whisper = ~9s total
  vs current: 20-25 minutes
```

---

## Settings Panel Update — Add All 3 Provider Keys

In the SettingsModal AI Providers tab, add:

```
─── Fast Inference ────────────────────────────────────
ZenMux API Key    [••••••••••••] [Test ✓] [Clear]
  Note: Routes automatically to fastest provider (Groq/Cerebras/Fireworks)

Groq API Key      [••••••••••••] [Test ✓] [Clear]  
  Model: llama-3.3-70b-versatile | ~330 tokens/sec

Cerebras API Key  [••••••••••••] [Test ✓] [Clear]
  Model: llama3.1-70b | ~2100 tokens/sec (fastest)

─── Primary LLM Routing ─────────────────────────────
Simple commands:  [Cerebras ▾]  (fastest)
Edit planning:    [ZenMux → Groq ▾]  (balanced)
Complex plans:    [Antigravity ▾]  (best quality)
```
