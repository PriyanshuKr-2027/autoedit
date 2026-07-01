interface DirectMatch {
  tool: string;
  args: Record<string, unknown>;
  confidence: 'high' | 'medium';
}

const DIRECT_PATTERNS: Array<{
  pattern: RegExp;
  resolve: (match: RegExpMatchArray, clipId?: string) => DirectMatch | null;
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
      const speed = parseFloat(match[1] ?? '1.5');
      return clipId ? ({
        tool: 'set_clip_property',
        args: { clipId, property: 'speed', value: Math.min(speed, 4) },
        confidence: 'high'
      }) : null;
    },
  },
  // Slow down
  {
    pattern: /slow\s*(?:it\s*)?down|slow\s*mo|(?:make|set)\s*(?:it\s*)?(0\.\d+)[x×]/i,
    resolve: (match, clipId) => {
      const speed = parseFloat(match[1] ?? '0.5');
      return clipId ? ({
        tool: 'set_clip_property',
        args: { clipId, property: 'speed', value: Math.max(speed, 0.25) },
        confidence: 'high'
      }) : null;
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
      const preset = (match[2] ?? match[1] ?? 'cinematic').toLowerCase();
      const validPresets = ['cinematic', 'vintage', 'moody', 'vibrant', 'warm', 'cool', 'clean'];
      return {
        tool: 'add_overlay',
        args: { type: 'color-grade', preset: validPresets.includes(preset) ? preset : 'cinematic' },
        confidence: 'high'
      };
    },
  },
];

export function tryDirectExecution(
  command: string,
  clipId?: string
): DirectMatch | null {
  const normalized = command.trim().toLowerCase();
  for (const { pattern, resolve } of DIRECT_PATTERNS) {
    const match = normalized.match(pattern);
    if (match) {
      const result = resolve(match, clipId);
      if (result) return result;
    }
  }
  return null;
}
