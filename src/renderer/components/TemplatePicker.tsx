import React, { useState, useEffect } from 'react';
import { useLayoutStore } from '../store/layoutStore';
import { useTimelineStore } from '../store/timelineStore';
import { useMotionGraphicStore } from '../store/motionGraphicStore';
import { MOTION_GRAPHIC_TEMPLATES } from '../utils/motionGraphicTemplates';
import { MotionGraphic, MotionGraphicElement } from '../../shared/types/motionGraphic';
import { Clip } from '../../shared/types/timeline';
import * as Lucide from 'lucide-react';

const CATEGORIES = [
  { id: 'all', label: 'All Templates' },
  { id: 'lower-thirds', label: 'Lower Thirds' },
  { id: 'titles', label: 'Titles' },
  { id: 'callouts', label: 'Callouts' },
  { id: 'social', label: 'Social' },
  { id: 'stats', label: 'Stats' },
  { id: 'backgrounds', label: 'Backgrounds' },
];

export default function TemplatePicker() {
  const isOpen = useLayoutStore((state) => state.templatePickerOpen);
  const setOpen = useLayoutStore((state) => state.setTemplatePickerOpen);

  const [activeCategory, setActiveCategory] = useState('all');
  const [hoveredTemplateId, setHoveredTemplateId] = useState<string | null>(null);

  // Close on escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  const filteredTemplates = activeCategory === 'all'
    ? MOTION_GRAPHIC_TEMPLATES
    : MOTION_GRAPHIC_TEMPLATES.filter((t) => t.category === activeCategory);

  const handleSelectTemplate = (template: MotionGraphic) => {
    const timeline = useTimelineStore.getState().timeline || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
    const playheadFrame = useTimelineStore.getState().playheadFrame;
    const fps = useTimelineStore.getState().fps;

    const duration = 5 * fps; // Default 5s

    // Create a new video track at index 0 (above all existing tracks)
    const newTrackId = `track-v-${Math.random().toString(36).substring(2, 9)}`;
    const videoTracks = timeline.tracks.filter((t) => t.type === 'video');
    const newTrackName = `Video ${videoTracks.length + 1}`;

    const clipId = `clip-mg-${Math.random().toString(36).substring(2, 9)}`;
    const populatedGraphic = {
      ...template,
      id: clipId,
    };

    const newClip: Clip = {
      id: clipId,
      name: template.name,
      mediaRef: `mock-mg-${clipId}`,
      mediaType: 'motionGraphic',
      startFrame: playheadFrame,
      durationFrames: duration,
      trimStartFrame: 0,
      speed: 1.0,
      opacity: 1.0,
      volume: 1.0,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
      crop: { x: 0, y: 0, width: 1, height: 1 },
      motionGraphicData: populatedGraphic,
    };

    const newTrack: Track = {
      id: newTrackId,
      name: newTrackName,
      type: 'video',
      muted: false,
      hidden: false,
      syncLocked: false,
      locked: false,
      clips: [newClip],
      blendMode: 'normal',
      trackOpacity: 1.0,
      solo: false,
      collapsed: false,
      color: '#3b82f6',
      isGroup: false,
    };

    const updatedTracks = [newTrack, ...timeline.tracks];

    useTimelineStore.getState().pushUndo();
    useTimelineStore.setState({
      timeline: {
        ...timeline,
        tracks: updatedTracks,
      },
      clips: updatedTracks.flatMap((t) => t.clips),
      selectedClipId: clipId,
      selectedClipIds: [clipId],
    });

    // Initialize graphic in the graphicStore with its elements, and set editingGraphicId
    useMotionGraphicStore.getState().createGraphic(clipId, template.name, template.elements);
    useMotionGraphicStore.setState({ editingGraphicId: clipId });

    setOpen(false); // Close Picker
  };

  const renderMiniElement = (el: MotionGraphicElement, isHovered: boolean) => {
    const elX = el.x * 1920;
    const elY = el.y * 1920 * (9 / 16); // Correct scaling for aspect ratio
    const elW = el.width * 1920;
    const elH = el.height * 1920 * (9 / 16);

    const style: React.CSSProperties = {
      position: 'absolute',
      left: `${el.x * 100}%`,
      top: `${el.y * 100}%`,
      width: `${el.width * 100}%`,
      height: `${el.height * 100}%`,
      transform: `translate(-50%, -50%) rotate(${el.rotation}deg)`,
      opacity: el.opacity,
      zIndex: el.zIndex,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    };

    // Apply entry CSS animation on hover
    if (isHovered && el.entryAnimation) {
      const anim = el.entryAnimation;
      const easingName = anim.easing === 'spring' || anim.easing === 'bounce' ? 'mg-bounce-in' : `mg-${anim.preset}`;
      style.animation = `${easingName} ${anim.duration}s ${anim.easing === 'linear' ? 'linear' : 'ease-out'} ${anim.delay}s both`;
    }

    // Apply loop CSS animation if hovered or background loop is continuous
    if (isHovered && el.loopAnimation && !el.entryAnimation) {
      const loop = el.loopAnimation;
      style.animation = `mg-${loop.preset} ${loop.duration}s infinite linear`;
    }

    let innerContent: React.ReactNode = null;

    if (el.type === 'text' && el.text) {
      const text = el.text;
      const fontStyle: React.CSSProperties = {
        fontFamily: text.fontFamily,
        fontSize: `${text.fontSize}px`,
        fontWeight: text.fontWeight,
        color: text.color,
        textAlign: text.textAlign as any,
        width: '100%',
        whiteSpace: 'nowrap',
      };
      
      if (text.textTransform) fontStyle.textTransform = text.textTransform;
      if (text.letterSpacing) fontStyle.letterSpacing = `${text.letterSpacing}px`;
      if (text.textShadow) fontStyle.textShadow = text.textShadow;
      if (text.strokeWidth && text.strokeColor) {
        fontStyle.WebkitTextStroke = `${text.strokeWidth}px ${text.strokeColor}`;
      }
      if (text.gradientColors && text.gradientColors.length >= 2) {
        fontStyle.background = `linear-gradient(90deg, ${text.gradientColors.join(', ')})`;
        fontStyle.WebkitBackgroundClip = 'text';
        fontStyle.WebkitTextFillColor = 'transparent';
      }

      innerContent = <div style={fontStyle}>{text.content}</div>;
    } else if (el.type === 'shape' && el.shape) {
      const shape = el.shape;
      if (shape.kind === 'rectangle') {
        innerContent = (
          <div
            className="w-full h-full"
            style={{
              backgroundColor: shape.fill,
              border: shape.stroke && shape.strokeWidth ? `${shape.strokeWidth * 6}px solid ${shape.stroke}` : 'none',
              borderRadius: `${shape.borderRadius ? shape.borderRadius * 4 : 0}px`,
            }}
          />
        );
      } else if (shape.kind === 'circle') {
        innerContent = (
          <div
            className="w-full h-full rounded-full"
            style={{
              backgroundColor: shape.fill,
              border: shape.stroke && shape.strokeWidth ? `${shape.strokeWidth * 6}px solid ${shape.stroke}` : 'none',
            }}
          />
        );
      } else if (shape.kind === 'triangle') {
        innerContent = (
          <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
            <polygon
              points="50,5 95,95 5,95"
              fill={shape.fill}
              stroke={shape.stroke || 'transparent'}
              strokeWidth={shape.strokeWidth ? shape.strokeWidth * 6 : 0}
            />
          </svg>
        );
      }
    } else if (el.type === 'icon' && el.icon) {
      const iconName = el.icon.name;
      const IconComponent = (Lucide as any)[iconName] || Lucide.HelpCircle;
      innerContent = (
        <IconComponent
          style={{
            color: el.icon.color,
            width: '100%',
            height: '100%',
          }}
        />
      );
    } else if (el.type === 'image') {
      innerContent = (
        <div className="w-full h-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-500 rounded">
          <Lucide.Image className="w-12 h-12" />
        </div>
      );
    }

    return (
      <div key={el.id} style={style}>
        {innerContent}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm select-none">
      
      {/* ── Injection of animation keyframes ─────────────────────────── */}
      <style>{`
        @keyframes mg-fade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes mg-slide-right {
          from { transform: translate(-300px, -50%) opacity: 0; }
          to { transform: translate(0, -50%) opacity: 1; }
        }
        @keyframes mg-slide-left {
          from { transform: translate(300px, -50%) opacity: 0; }
          to { transform: translate(0, -50%) opacity: 1; }
        }
        @keyframes mg-slide-up {
          from { transform: translate(-50%, 200px) opacity: 0; }
          to { transform: translate(-50%, -50%) opacity: 1; }
        }
        @keyframes mg-slide-down {
          from { transform: translate(-50%, -200px) opacity: 0; }
          to { transform: translate(-50%, -50%) opacity: 1; }
        }
        @keyframes mg-zoom-in {
          from { transform: translate(-50%, -50%) scale(0.4); opacity: 0; }
          to { transform: translate(-50%, -50%) scale(1); opacity: 1; }
        }
        @keyframes mg-zoom-out {
          from { transform: translate(-50%, -50%) scale(1.6); opacity: 0; }
          to { transform: translate(-50%, -50%) scale(1); opacity: 1; }
        }
        @keyframes mg-blur-in {
          from { transform: translate(-50%, -50%); filter: blur(30px); opacity: 0; }
          to { transform: translate(-50%, -50%); filter: blur(0); opacity: 1; }
        }
        @keyframes mg-bounce-in {
          0% { transform: translate(-50%, -50%) scale(0.3); opacity: 0; }
          50% { transform: translate(-50%, -50%) scale(1.08); opacity: 0.8; }
          70% { transform: translate(-50%, -50%) scale(0.92); opacity: 0.9; }
          100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
        }
        /* Loops */
        @keyframes mg-pulse {
          0%, 100% { transform: translate(-50%, -50%) scale(1); }
          50% { transform: translate(-50%, -50%) scale(1.1); }
        }
        @keyframes mg-float {
          0%, 100% { transform: translate(-50%, -50%) translateY(0); }
          50% { transform: translate(-50%, -50%) translateY(-20px); }
        }
        @keyframes mg-blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
        @keyframes mg-shimmer {
          0% { filter: brightness(1); }
          50% { filter: brightness(1.3); }
          100% { filter: brightness(1); }
        }
      `}</style>

      {/* ── Modal Dialog ────────────────────────────────────────────── */}
      <div className="w-[840px] max-h-[85vh] bg-[#1c1c1f] rounded-xl border border-zinc-800 shadow-2xl flex flex-col overflow-hidden animate-zoom-in">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/50">
          <div className="flex items-center gap-2">
            <Lucide.Sparkles className="w-5 h-5 text-indigo-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-100">Motion Graphics Templates</h2>
          </div>
          <button
            onClick={() => setOpen(false)}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors focus:outline-none"
          >
            <Lucide.X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Selection */}
        <div className="px-5 border-b border-zinc-850 flex gap-2 overflow-x-auto scrollbar-none py-2 bg-zinc-900/20">
          {CATEGORIES.map((cat) => {
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className={`text-[11px] uppercase font-bold tracking-wider px-3 py-1.5 rounded transition-all shrink-0 ${
                  isActive
                    ? 'bg-indigo-650 text-white shadow-lg shadow-indigo-900/20'
                    : 'text-zinc-400 hover:text-zinc-250 hover:bg-zinc-800/40'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Templates Grid Container */}
        <div className="flex-1 overflow-y-auto p-5 scrollbar-thin bg-zinc-900/45 min-h-[350px]">
          <div className="grid grid-cols-5 gap-4">
            {filteredTemplates.map((template) => {
              const isHovered = hoveredTemplateId === template.id;

              return (
                <div
                  key={template.id}
                  onClick={() => handleSelectTemplate(template)}
                  onMouseEnter={() => setHoveredTemplateId(template.id)}
                  onMouseLeave={() => setHoveredTemplateId(null)}
                  className="flex flex-col gap-2 group cursor-pointer"
                >
                  {/* Aspect Card Preview */}
                  <div className="w-full aspect-video relative bg-zinc-950 border border-zinc-800 rounded-lg overflow-hidden group-hover:border-indigo-500 group-hover:shadow-md transition-all">
                    {/* scaled down container (1920x1080 to actual card size) */}
                    <div
                      className="absolute pointer-events-none select-none origin-top-left"
                      style={{
                        width: 1920,
                        height: 1080,
                        transform: 'scale(0.078125)', // scales 1920px width down to 150px card width
                      }}
                    >
                      {template.elements.map((el) => renderMiniElement(el, isHovered))}
                    </div>
                  </div>

                  {/* Name Label */}
                  <span className="text-[11px] font-semibold text-zinc-400 group-hover:text-zinc-200 text-center truncate">
                    {template.name}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

      </div>
    </div>
  );
}
