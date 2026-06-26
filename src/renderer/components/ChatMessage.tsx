import React from 'react';
import { Message } from '../store/agentStore';
import { PlanReviewCard } from './PlanReviewCard';
import { Bot, User, Loader2, Check, Film, Image as ImageIcon } from 'lucide-react';
import { useTimelineStore } from '../store/timelineStore';
import { useMediaStore } from '../store/mediaStore';

interface ChatMessageProps {
  message: Message;
  mode: 'plan' | 'edit';
  isLatestAssistant: boolean;
  isStreaming: boolean;
}

export const ChatMessage: React.FC<ChatMessageProps> = ({
  message,
  mode,
  isLatestAssistant,
  isStreaming,
}) => {
  const isUser = message.role === 'user';
  
  const addClip = useTimelineStore((s) => s.addClip);
  const timeline = useTimelineStore((s) => s.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const assets = useMediaStore((s) => s.assets);

  const isGeneration = !isUser && message.content.startsWith('{') && message.content.includes('"type":"generation"');

  const handleAddToTimeline = (data: any) => {
    const track = timeline.tracks.find((t) => t.type === 'video');
    if (!track) {
      console.warn("No video track found to add generated clip");
      return;
    }
    const fps = timeline.fps || 30;
    const duration = data.duration || 5;
    const durationFrames = Math.round(duration * fps);
    
    // Attempt to match the generated file in assets
    const matchedAsset = assets.find((a) => a.path === data.path || a.name === data.prompt);
    const assetId = matchedAsset?.id || data.assetId || `gen-asset-${Date.now()}`;
    const name = matchedAsset?.name || data.prompt || 'Generated B-roll';

    const newClip: any = {
      id: `clip-${Math.random().toString(36).substring(2, 9)}`,
      name: name.split(' [')[0],
      mediaRef: assetId,
      mediaType: data.mediaType === 'image' ? 'image' : 'video',
      startFrame: currentFrame || 0,
      durationFrames,
      trimStartFrame: 0,
      speed: 1.0,
      opacity: 1.0,
      volume: 1.0,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
      crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
    };
    addClip(track.id, newClip);
  };

  const renderGenerationCard = (content: string) => {
    try {
      const data = JSON.parse(content);
      if (data.type !== 'generation') return parseTextContent(content);

      const isPending = data.status === 'pending';
      const isBroll = data.mediaType === 'broll';

      return (
        <div className="bg-zinc-900 border border-zinc-700/80 rounded-xl p-3 my-1 flex flex-col gap-2 max-w-sm font-sans text-left">
          {isPending ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                <span>{isBroll ? '🎬 Generating B-roll...' : '🖼 Generating image...'}</span>
              </div>
              <div className="w-full bg-zinc-950 rounded-full h-1.5 overflow-hidden border border-zinc-800">
                <div
                  className="bg-blue-600 h-full rounded-full transition-all duration-300"
                  style={{ width: `${data.progress || 0}%` }}
                />
              </div>
              <span className="text-[10px] text-zinc-500 font-mono self-end font-bold">{data.progress || 0}%</span>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <Check className="w-3.5 h-3.5 text-emerald-500 bg-emerald-500/10 p-0.5 rounded-full" />
                <span>
                  {isBroll ? '✓ B-roll generated — ' : '✓ Image generated — '}
                  <span className="text-zinc-300">"{data.prompt}"</span>
                </span>
              </div>
              
              <div className="flex gap-3 bg-zinc-950 p-2 border border-zinc-800 rounded-lg items-center">
                <div className="w-12 h-8 bg-zinc-900 rounded border border-zinc-800 flex items-center justify-center shrink-0 overflow-hidden text-zinc-600">
                  {isBroll ? <Film className="w-4 h-4 text-blue-400/80" /> : <ImageIcon className="w-4 h-4 text-amber-400/80" />}
                </div>
                
                <div className="flex-1 min-w-0 flex flex-col">
                  <span className="text-[10px] text-zinc-300 font-semibold truncate leading-snug">{data.prompt}</span>
                  {isBroll && (
                    <span className="text-[9px] font-mono text-zinc-500">Duration: {data.duration || 5}s</span>
                  )}
                </div>

                <button
                  onClick={() => handleAddToTimeline(data)}
                  className="bg-blue-600 hover:bg-blue-500 text-white font-bold text-[9px] px-2.5 py-1 rounded transition-colors"
                >
                  Add to timeline
                </button>
              </div>
            </div>
          )}
        </div>
      );
    } catch (e) {
      return parseTextContent(content);
    }
  };

  const parseTextContent = (text: string): React.ReactNode => {
    if (!text) return null;

    // Split by code blocks
    const parts = text.split(/(```[\s\S]*?```)/g);
    return parts.map((part, index) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const code = part.slice(3, -3).trim();
        const lines = code.split('\n');
        let lang = '';
        let displayCode = code;
        if (lines[0] && !lines[0].includes(' ') && lines[0].length < 15) {
          lang = lines[0];
          displayCode = lines.slice(1).join('\n');
        }
        return (
          <pre
            key={index}
            className="bg-zinc-950 p-2.5 my-2 rounded-lg font-mono text-[11px] overflow-x-auto border border-zinc-850 text-zinc-300 select-text"
          >
            {lang && (
              <div className="text-[9px] text-zinc-500 uppercase tracking-wider mb-1 font-bold">
                {lang}
              </div>
            )}
            <code>{displayCode}</code>
          </pre>
        );
      } else {
        // Split by inline code
        const inlineParts = part.split(/(`[^`\n]+`)/g);
        return inlineParts.map((subpart, subIdx) => {
          if (subpart.startsWith('`') && subpart.endsWith('`')) {
            return (
              <code
                key={`${index}-${subIdx}`}
                className="bg-zinc-950 px-1.5 py-0.5 rounded font-mono text-[11px] text-pink-400 border border-zinc-800 mx-0.5 select-text"
              >
                {subpart.slice(1, -1)}
              </code>
            );
          } else {
            // Parse mentions first: [clipId:name]
            const mentionParts = subpart.split(/(\[[a-zA-Z0-9_-]+:[^\]]+\])/g);
            return mentionParts.map((mPart, mIdx) => {
              if (mPart.startsWith('[') && mPart.endsWith(']') && mPart.includes(':')) {
                const inner = mPart.slice(1, -1);
                const colonIdx = inner.indexOf(':');
                const id = inner.substring(0, colonIdx);
                const name = inner.substring(colonIdx + 1);
                return (
                  <span
                    key={`${index}-${subIdx}-${mIdx}`}
                    className="inline-flex items-center gap-0.5 bg-blue-500/10 text-blue-400 border border-blue-500/20 px-1.5 py-0.5 rounded text-[10px] font-semibold font-mono mx-0.5 align-middle select-none hover:bg-blue-500/20 transition-colors"
                    title={`Clip ID: ${id}`}
                  >
                    @{name}
                  </span>
                );
              } else {
                // Parse bold: **text**
                const boldParts = mPart.split(/(\*\*[^*]+\*\*)/g);
                return boldParts.map((bPart, bIdx) => {
                  if (bPart.startsWith('**') && bPart.endsWith('**')) {
                    return (
                      <strong
                        key={`${index}-${subIdx}-${mIdx}-${bIdx}`}
                        className="font-bold text-zinc-100"
                      >
                        {bPart.slice(2, -2)}
                      </strong>
                    );
                  }
                  return bPart;
                });
              }
            });
          }
        });
      }
    });
  };

  return (
    <div
      className={`flex gap-2.5 max-w-full ${
        isUser ? 'flex-row-reverse self-end' : 'flex-row self-start'
      }`}
    >
      {/* Avatar Icon */}
      <div
        className={`flex items-center justify-center h-7 w-7 rounded-lg shrink-0 shadow-inner select-none ${
          isUser ? 'bg-zinc-700/60 border border-zinc-600' : 'bg-blue-600/20 border border-blue-500/30'
        }`}
      >
        {isUser ? (
          <User size={14} className="text-zinc-300" />
        ) : (
          <Bot size={14} className="text-blue-400" />
        )}
      </div>

      {/* Message content bubble */}
      <div className="flex flex-col max-w-[85%]">
        <div
          className={`px-3.5 py-2.5 text-xs text-zinc-200 shadow-sm leading-relaxed ${
            isUser
              ? 'bg-zinc-700 rounded-2xl rounded-tr-sm self-end font-medium'
              : 'bg-zinc-800 rounded-2xl rounded-tl-sm self-start'
          }`}
        >
          <div className="whitespace-pre-wrap select-text break-words inline">
            {isGeneration ? renderGenerationCard(message.content) : parseTextContent(message.content)}
          </div>

          {/* Streaming cursor indicator */}
          {isLatestAssistant && isStreaming && (
            <span className="inline-block w-1.5 h-3.5 ml-1 bg-blue-400 animate-[pulse_0.8s_infinite] align-middle rounded-sm" />
          )}
        </div>

        {/* Timestamp */}
        <span
          className={`text-[9px] font-medium text-zinc-500 mt-1 select-none ${
            isUser ? 'self-end mr-1' : 'self-start ml-1'
          }`}
        >
          {message.timestamp}
        </span>

        {/* Edit plan card if plan exists and mode is plan */}
        {message.plan && mode === 'plan' && !isUser && (
          <PlanReviewCard plan={message.plan} />
        )}
      </div>
    </div>
  );
};
