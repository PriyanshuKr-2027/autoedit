import React, { useState, useRef, useEffect } from 'react';
import { useTimelineStore } from '../store/timelineStore';
import { Clip } from '../../shared/types/timeline';
import ScrubbableNumber from './ScrubbableNumber';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { 
  AlignLeft, AlignCenter, AlignRight, Sparkles, Wand2, UserCheck, VolumeX, AudioLines, Crop, 
  Loader2, CheckCircle2, AlertCircle, ChevronDown, ChevronRight, Sliders, Grid, Droplet, 
  Minimize, Image, Tv, Flame, Contrast, Activity, Eye, EyeOff, Plus, ArrowUp, ArrowDown, Trash2, 
  Square, Circle, ScanLine, Film, Monitor, Palette, GripVertical, Layers, Blend
} from 'lucide-react';
import { sample } from '../../shared/utils/keyframeInterpolator';
import { Overlay, OverlayType } from '../../shared/types/overlay';
import FontPicker from './FontPicker';
import TextAnimationPicker from './TextAnimationPicker';
import TitleTemplatesPicker from './TitleTemplatesPicker';
import TextAnimations from './TextAnimations';
import { TitleTemplate, TITLE_TEMPLATES } from '../utils/titleTemplates';
import { useLayoutStore } from '../store/layoutStore';


// ─── FX Overlay Meta ──────────────────────────────────────────────────────────
const OVERLAY_META: Record<OverlayType, { label: string; icon: React.ReactNode }> = {
  'color-grade':       { label: 'Color Grade',        icon: <Sliders className="w-3.5 h-3.5" /> },
  'lut':               { label: 'LUT',                 icon: <Grid className="w-3.5 h-3.5" /> },
  'blur':              { label: 'Blur',                icon: <Droplet className="w-3.5 h-3.5" /> },
  'vignette':          { label: 'Vignette',            icon: <Minimize className="w-3.5 h-3.5" /> },
  'logo-watermark':    { label: 'Logo / Watermark',    icon: <Image className="w-3.5 h-3.5" /> },
  'shape-mask':        { label: 'Shape Mask',          icon: <Square className="w-3.5 h-3.5" /> },
  'picture-in-picture':{ label: 'Picture in Picture',  icon: <Tv className="w-3.5 h-3.5" /> },
  'noise-grain':       { label: 'Noise / Grain',       icon: <Activity className="w-3.5 h-3.5" /> },
  'scanlines':         { label: 'Scanlines',           icon: <ScanLine className="w-3.5 h-3.5" /> },
  'chroma-key':        { label: 'Chroma Key',          icon: <Circle className="w-3.5 h-3.5" /> },
  'letterbox':         { label: 'Letterbox',           icon: <Film className="w-3.5 h-3.5" /> },
  'color-burn':        { label: 'Color Burn',          icon: <Flame className="w-3.5 h-3.5" /> },
  'duotone':           { label: 'Duotone',             icon: <Contrast className="w-3.5 h-3.5" /> },
};

const OVERLAY_TYPES = Object.keys(OVERLAY_META) as OverlayType[];

// ─── Add Effect Menu Structure ─────────────────────────────────────────────────
const ADD_EFFECT_MENU: Array<{
  category: string;
  items: Array<{ type: OverlayType; label: string }>;
}> = [
  {
    category: 'Color & Grade',
    items: [
      { type: 'color-grade', label: 'Color Grade' },
      { type: 'lut',         label: 'LUT (Color Look)' },
    ],
  },
  {
    category: 'Blur & Distort',
    items: [
      { type: 'blur', label: 'Gaussian Blur' },
      { type: 'blur', label: 'Tilt-Shift Blur' },
      { type: 'blur', label: 'Motion Blur' },
    ],
  },
  {
    category: 'Overlay',
    items: [
      { type: 'vignette',    label: 'Vignette' },
      { type: 'noise-grain', label: 'Film Grain' },
      { type: 'noise-grain', label: 'Noise' },
    ],
  },
  {
    category: 'Compositing',
    items: [
      { type: 'color-burn',        label: 'Blend Mode Override' },
      { type: 'picture-in-picture', label: 'Picture-in-Picture' },
    ],
  },
  {
    category: 'Keying',
    items: [
      { type: 'chroma-key', label: 'Chroma Key' },
    ],
  },
  {
    category: 'Special',
    items: [
      { type: 'duotone',   label: 'Duotone' },
      { type: 'letterbox', label: 'Letterbox' },
    ],
  },
];

const COLOR_GRADE_PRESETS: Record<string, NonNullable<Overlay['colorGrade']>> = {
  'Cinematic':  { brightness: -5,  contrast: 15, saturation: -10, temperature: -5,  tint:  5, highlights: -15, shadows:  10, sharpen:  0, fade: 10 },
  'Vintage':    { brightness: -10, contrast: -10, saturation: -30, temperature:  20, tint: 10, highlights: -20, shadows:  30, sharpen:  0, fade: 25 },
  'Vibrant':    { brightness:  5,  contrast: 20, saturation:  40, temperature:   5, tint:  0, highlights:   5, shadows:  -5, sharpen: 10, fade:  0 },
  'Moody':      { brightness: -15, contrast: 10, saturation: -20, temperature: -15, tint:  0, highlights: -30, shadows:  20, sharpen:  0, fade:  5 },
  'B&W':        { brightness:  0,  contrast: 10, saturation: -100, temperature:   0, tint:  0, highlights:   0, shadows:   0, sharpen:  5, fade:  0 },
  'Clean':      { brightness:  5,  contrast:  5, saturation:  10, temperature:   0, tint:  0, highlights:   0, shadows:   0, sharpen:  0, fade:  0 },
  'Warm':       { brightness:  0,  contrast:  5, saturation:  10, temperature:  30, tint: -5, highlights:   0, shadows:   0, sharpen:  0, fade:  0 },
};

function createDefaultOverlay(type: OverlayType): Overlay {
  const id = `overlay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const base = { id, type, enabled: true, opacity: 1 };
  switch (type) {
    case 'color-grade':        return { ...base, colorGrade: { brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, sharpen: 0, fade: 0 } };
    case 'blur':               return { ...base, blur: { type: 'gaussian', strength: 20 } };
    case 'vignette':           return { ...base, vignette: { strength: 50, size: 50, roundness: 50, color: '#000000' } };
    case 'chroma-key':         return { ...base, chromaKey: { color: '#00FF00', threshold: 30, smoothness: 10, spillReduction: 20 } };
    case 'lut':                return { ...base, lut: { cubePath: '', intensity: 1 } };
    case 'logo-watermark':     return { ...base, logoWatermark: { imagePath: '', position: 'bottom-right', scale: 0.15 } };
    case 'duotone':            return { ...base, duotone: { shadowColor: '#1a0a00', highlightColor: '#ffe8c0', contrast: 50 } };
    case 'noise-grain':        return { ...base, grain: { strength: 20, size: 1, colored: false } };
    case 'scanlines':          return { ...base };
    case 'letterbox':          return { ...base };
    case 'color-burn':         return { ...base };
    case 'shape-mask':         return { ...base, shapeMask: { shape: 'rectangle', x: 0.1, y: 0.1, width: 0.8, height: 0.8, feather: 10, invert: false } };
    case 'picture-in-picture': return { ...base, pictureInPicture: { sourceClipId: '', position: 'bottom-right', scale: 0.25, borderRadius: 6, shadow: true } };
    default:                   return base;
  }
}

// ─── Small sub-components for sliders ────────────────────────────────────────
interface GradientSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  gradientStyle: string;
  onChange: (v: number) => void;
}
function GradientSlider({ label, value, min, max, step = 1, gradientStyle, onChange }: GradientSliderProps) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between items-center">
        <span className="text-[11px] text-zinc-400">{label}</span>
        <span className="text-[11px] text-zinc-300 tabular-nums w-8 text-right">{value > 0 ? '+' : ''}{value}</span>
      </div>
      <div className="relative h-3 flex items-center">
        <div className="absolute inset-0 h-1.5 top-1/2 -translate-y-1/2 rounded-full" style={{ background: gradientStyle }} />
        <input
          type="range"
          min={min} max={max} step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="relative w-full h-1.5 appearance-none bg-transparent cursor-pointer fx-range-slider"
        />
      </div>
    </div>
  );
}

interface PlainSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}
function PlainSlider({ label, value, min, max, step = 1, unit = '', onChange }: PlainSliderProps) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between items-center">
        <span className="text-[11px] text-zinc-400">{label}</span>
        <span className="text-[11px] text-zinc-300 tabular-nums">{value}{unit}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 appearance-none bg-zinc-700 rounded-full cursor-pointer accent-blue-500"
      />
    </div>
  );
}


// ─── EffectButton ──────────────────────────────────────────────────────────────
type EffectStatus = 'idle' | 'running' | 'done' | 'error';

interface EffectButtonProps {
  id: string;
  icon: React.ReactNode;
  label: string;
  description: string;
  status: EffectStatus;
  onClick: () => void;
  disabled?: boolean;
}

function EffectButton({ id, icon, label, description, status, onClick, disabled }: EffectButtonProps) {
  const isRunning = status === 'running';
  const isDone = status === 'done';
  const isError = status === 'error';

  let statusIcon: React.ReactNode = null;
  if (isRunning) statusIcon = <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />;
  else if (isDone) statusIcon = <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />;
  else if (isError) statusIcon = <AlertCircle className="w-3.5 h-3.5 text-red-400" />;

  return (
    <button
      id={id}
      onClick={onClick}
      disabled={disabled || isRunning}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded border text-left transition-all focus:outline-none ${
        disabled
          ? 'border-zinc-800 bg-zinc-900/30 text-zinc-600 cursor-not-allowed'
          : isRunning
          ? 'border-blue-700/50 bg-blue-900/20 text-blue-300 cursor-wait'
          : isDone
          ? 'border-emerald-700/40 bg-emerald-900/15 text-zinc-200'
          : isError
          ? 'border-red-700/40 bg-red-900/15 text-zinc-200'
          : 'border-zinc-700 bg-zinc-800/50 hover:bg-zinc-800 hover:border-zinc-600 text-zinc-200'
      }`}
    >
      <span className={`shrink-0 ${disabled ? 'text-zinc-600' : isRunning ? 'text-blue-400' : 'text-zinc-400'}`}>
        {icon}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold leading-tight truncate">{label}</p>
        <p className={`text-[10px] leading-tight truncate mt-0.5 ${disabled ? 'text-zinc-700' : 'text-zinc-500'}`}>
          {isRunning ? 'Processing…' : isDone ? 'Done — output imported to library' : isError ? 'Failed — see error above' : description}
        </p>
      </div>
      {statusIcon && <span className="shrink-0">{statusIcon}</span>}
    </button>
  );
}

// ─── InspectorTabs ─────────────────────────────────────────────────────────────
interface InspectorTabsProps {
  activeTab: 'video' | 'audio' | 'text' | 'fx' | 'ai';
  setActiveTab: (tab: 'video' | 'audio' | 'text' | 'fx' | 'ai') => void;
}

function getInterpolatedValue(clip: Clip, propKey: string, localFrame: number): any {
  switch (propKey) {
    case 'opacityTrack':
      return sample(clip.opacityTrack, localFrame, clip.opacity !== undefined ? clip.opacity : 1.0);
    case 'positionTrack':
      return sample(clip.positionTrack, localFrame, {
        x: clip.transform.centerX,
        y: clip.transform.centerY,
      });
    case 'scaleTrack':
      return sample(clip.scaleTrack, localFrame, {
        w: clip.transform.width,
        h: clip.transform.height,
      });
    case 'rotationTrack':
      return sample(clip.rotationTrack, localFrame, clip.transform.rotation);
    case 'volumeTrack':
      return sample(clip.volumeTrack, localFrame, clip.volume !== undefined ? clip.volume : 1.0);
    default:
      return 0;
  }
}

export default function InspectorTabs({ activeTab, setActiveTab }: InspectorTabsProps) {
  const selectedClipIds = useTimelineStore((state) => state.selectedClipIds);
  const clips = useTimelineStore((state) => state.clips);
  const updateClipProperty = useTimelineStore((state) => state.updateClipProperty);
  const updateClipProperties = useTimelineStore((state) => state.updateClipProperties);
  const fps = useTimelineStore((state) => state.fps);
  const playheadFrame = useTimelineStore((state) => state.playheadFrame);
  const addKeyframe = useTimelineStore((state) => state.addKeyframe);
  const removeKeyframe = useTimelineStore((state) => state.removeKeyframe);
  const updateKeyframe = useTimelineStore((state) => state.updateKeyframe);
  const addOverlay = useTimelineStore((state) => state.addOverlay);
  const updateOverlay = useTimelineStore((state) => state.updateOverlay);
  const removeOverlay = useTimelineStore((state) => state.removeOverlay);
  const reorderOverlays = useTimelineStore((state) => state.reorderOverlays);

  // Local state for AI tab toggles
  const [replaceMode, setReplaceMode] = useState<'replace' | 'new'>('replace');
  const [trimMode, setTrimMode] = useState<'full' | 'trimmed'>('trimmed');

  // Templates picker toggles
  const [showTemplates, setShowTemplates] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [isTemplatesModalOpen, setIsTemplatesModalOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [modalSearch, setModalSearch] = useState<string>('');


  // FX Tab states
  const [expandedOverlayIds, setExpandedOverlayIds] = useState<string[]>([]);
  const [showAddMenu, setShowAddMenu] = useState(false);

  // AI Effects state
  const [faceZoomStatus, setFaceZoomStatus] = useState<EffectStatus>('idle');
  const [removeSilenceStatus, setRemoveSilenceStatus] = useState<EffectStatus>('idle');
  const [denoiseStatus, setDenoiseStatus] = useState<EffectStatus>('idle');
  const [reframeStatus, setReframeStatus] = useState<EffectStatus>('idle');
  const [reframeAspect, setReframeAspect] = useState<'9:16' | '1:1' | '4:3'>('9:16');
  const [effectError, setEffectError] = useState<string | null>(null);

  // Filter clips that are currently selected
  const selectedClips = clips.filter((c) => selectedClipIds.includes(c.id));

  const handleApplyTemplate = (template: TitleTemplate) => {
    if (selectedClips.length === 0) return;
    selectedClips.forEach((clip) => {
      if (clip.mediaType !== 'text') return;
      const newStyle = {
        ...clip.textStyle,
        ...template.style,
        backgroundStyle: template.backgroundStyle,
      };
      updateClipProperties(clip.id, {
        textStyle: newStyle,
        textAnimation: template.animation,
      });
    });
  };

  const getSelectedTemplateId = () => {
    if (selectedClips.length !== 1) return undefined;
    const clip = selectedClips[0];
    if (clip.mediaType !== 'text' || !clip.textStyle || !clip.textAnimation) return undefined;
    const match = TITLE_TEMPLATES.find((t) => {
      return (
        t.style.fontFamily === clip.textStyle?.fontFamily &&
        t.animation.preset === clip.textAnimation?.preset
      );
    });
    return match?.id;
  };
  const selectedTemplateId = getSelectedTemplateId();

  const addToast = useLayoutStore((state) => state.addToast);

  const MODAL_CATEGORIES = [
    { id: 'all', name: 'All' },
    { id: 'tiktok', name: 'TikTok' },
    { id: 'youtube', name: 'YouTube' },
    { id: 'cinematic', name: 'Cinematic' },
    { id: 'minimal', name: 'Minimal' },
    { id: 'retro', name: 'Retro' },
    { id: 'social', name: 'Social' },
    { id: 'special', name: 'Special' },
  ];

  const handleApply = (template: TitleTemplate) => {
    handleApplyTemplate(template);
    addToast(`Template applied: ${template.name}`, 'success');
    setIsTemplatesModalOpen(false);
  };

  const filteredTemplates = TITLE_TEMPLATES.filter((tpl) => {
    if (modalSearch.trim()) {
      const q = modalSearch.toLowerCase();
      return (
        tpl.name.toLowerCase().includes(q) ||
        tpl.category.toLowerCase().includes(q)
      );
    }
    if (activeCategory === 'all') return true;
    if (activeCategory === 'minimal') {
      return tpl.category === 'minimal' || tpl.category === 'luxury';
    }
    return tpl.category === activeCategory;
  });


  // Helper to extract a single property value across all selected clips or return 'Mixed'
  const getMixedValue = <T,>(
    selector: (clip: Clip) => T | undefined,
    defaultValue: T
  ): T | 'Mixed' => {
    if (selectedClips.length === 0) return 'Mixed';
    const firstVal = selector(selectedClips[0]) ?? defaultValue;
    for (let i = 1; i < selectedClips.length; i++) {
      const val = selector(selectedClips[i]) ?? defaultValue;
      if (val !== firstVal) {
        return 'Mixed';
      }
    }
    return firstVal;
  };

  const handlePropertyChange = (propertyPath: string, newValue: any) => {
    selectedClipIds.forEach((id) => {
      const clip = clips.find((c) => c.id === id);
      if (!clip) return;

      let finalPath = propertyPath;
      let finalValue = newValue;
      
      if (propertyPath === 'opacity') {
        finalValue = newValue / 100;
      } else if (propertyPath === 'audioVolume') {
        finalPath = 'volume';
        finalValue = newValue / 100;
      } else if (propertyPath === 'fadeIn') {
        finalPath = 'fadeInFrames';
        finalValue = Math.round(newValue * fps);
      } else if (propertyPath === 'fadeOut') {
        finalPath = 'fadeOutFrames';
        finalValue = Math.round(newValue * fps);
      } else if (propertyPath === 'fontFamily') {
        finalPath = 'textStyle.fontFamily';
      } else if (propertyPath === 'fontWeight') {
        finalPath = 'textStyle.fontWeight';
      } else if (propertyPath === 'fontSize') {
        finalPath = 'textStyle.fontSize';
      } else if (propertyPath === 'textColor') {
        finalPath = 'textStyle.color';
      } else if (propertyPath === 'textAlignment') {
        finalPath = 'textStyle.alignment';
      }

      // Check if this property maps to a keyframe track and if that track is active
      let trackName: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack' | null = null;
      if (propertyPath === 'opacity') {
        trackName = 'opacityTrack';
      } else if (propertyPath === 'audioVolume') {
        trackName = 'volumeTrack';
      } else if (propertyPath === 'transform.centerX' || propertyPath === 'transform.centerY') {
        trackName = 'positionTrack';
      } else if (propertyPath === 'transform.width' || propertyPath === 'transform.height') {
        trackName = 'scaleTrack';
      } else if (propertyPath === 'transform.rotation') {
        trackName = 'rotationTrack';
      }

      if (trackName && clip[trackName] !== undefined) {
        const localFrame = playheadFrame - clip.startFrame;
        const track = clip[trackName];
        let kfValue: any;

        if (trackName === 'opacityTrack') {
          kfValue = newValue / 100;
        } else if (trackName === 'volumeTrack') {
          kfValue = newValue / 100;
        } else if (trackName === 'rotationTrack') {
          kfValue = newValue;
        } else if (trackName === 'positionTrack') {
          const currentPos = sample(clip.positionTrack, localFrame, {
            x: clip.transform.centerX,
            y: clip.transform.centerY,
          });
          if (propertyPath === 'transform.centerX') {
            kfValue = { x: newValue, y: currentPos.y };
          } else {
            kfValue = { x: currentPos.x, y: newValue };
          }
        } else if (trackName === 'scaleTrack') {
          const currentScale = sample(clip.scaleTrack, localFrame, {
            w: clip.transform.width,
            h: clip.transform.height,
          });
          if (propertyPath === 'transform.width') {
            kfValue = { w: newValue, h: currentScale.h };
          } else {
            kfValue = { w: currentScale.w, h: newValue };
          }
        }

        const kfIndex = track.keyframes.findIndex((k) => k.frame === localFrame);
        if (kfIndex !== -1) {
          updateKeyframe(clip.id, trackName, kfIndex, kfValue);
        } else {
          addKeyframe(clip.id, trackName, localFrame, kfValue);
        }
      } else {
        updateClipProperty(id, finalPath, finalValue);
      }
    });
  };

  const getClipValue = (c: Clip, prop: string) => {
    const localFrame = playheadFrame - c.startFrame;
    if (prop === 'posX') {
      return c.positionTrack 
        ? sample(c.positionTrack, localFrame, { x: c.transform.centerX, y: c.transform.centerY }).x
        : c.transform.centerX;
    }
    if (prop === 'posY') {
      return c.positionTrack
        ? sample(c.positionTrack, localFrame, { x: c.transform.centerX, y: c.transform.centerY }).y
        : c.transform.centerY;
    }
    if (prop === 'width') {
      return c.scaleTrack
        ? sample(c.scaleTrack, localFrame, { w: c.transform.width, h: c.transform.height }).w
        : c.transform.width;
    }
    if (prop === 'height') {
      return c.scaleTrack
        ? sample(c.scaleTrack, localFrame, { w: c.transform.width, h: c.transform.height }).h
        : c.transform.height;
    }
    if (prop === 'rotation') {
      return c.rotationTrack
        ? sample(c.rotationTrack, localFrame, c.transform.rotation)
        : c.transform.rotation;
    }
    if (prop === 'opacity') {
      const val = c.opacityTrack
        ? sample(c.opacityTrack, localFrame, c.opacity !== undefined ? c.opacity : 1.0)
        : (c.opacity !== undefined ? c.opacity : 1.0);
      return val * 100;
    }
    if (prop === 'volume') {
      const val = c.volumeTrack
        ? sample(c.volumeTrack, localFrame, c.volume !== undefined ? c.volume : 1.0)
        : (c.volume !== undefined ? c.volume : 1.0);
      return val * 100;
    }
    return 0;
  };

  // Video/Transform values
  const posX = getMixedValue((c) => getClipValue(c, 'posX'), 0.5);
  const posY = getMixedValue((c) => getClipValue(c, 'posY'), 0.5);
  const width = getMixedValue((c) => getClipValue(c, 'width'), 1.0);
  const height = getMixedValue((c) => getClipValue(c, 'height'), 1.0);
  const rotation = getMixedValue((c) => getClipValue(c, 'rotation'), 0);
  const opacity = getMixedValue((c) => getClipValue(c, 'opacity'), 100);
  const speed = getMixedValue((c) => c.speed, 1.0);

  // Audio values
  const audioVolume = getMixedValue((c) => getClipValue(c, 'volume'), 100);
  const fadeIn = getMixedValue((c) => (c.fadeInFrames !== undefined ? c.fadeInFrames / fps : 0), 0);
  const fadeOut = getMixedValue((c) => (c.fadeOutFrames !== undefined ? c.fadeOutFrames / fps : 0), 0);

  // Text values
  const textContent = getMixedValue((c) => c.textContent, '');
  const fontFamily = getMixedValue((c) => c.textStyle?.fontFamily, 'Inter');
  const fontWeight = getMixedValue((c) => c.textStyle?.fontWeight, 400);
  const fontSize = getMixedValue((c) => c.textStyle?.fontSize, 36);
  const textColor = getMixedValue((c) => c.textStyle?.color, '#ffffff');
  const textAlignment = getMixedValue((c) => c.textStyle?.alignment, 'center');

  // Actions
  const handleRegenerate = () => {
    console.log('AI Edit: Regenerate clicked for clips:', selectedClipIds);
  };

  const handleUpscale = () => {
    console.log('AI Edit: Upscale clicked for clips:', selectedClipIds);
  };

  // Helper: resolve the source file path for the selected clip
  const getSelectedClipPath = async (): Promise<string | null> => {
    const clip = selectedClips[0];
    if (!clip) return null;
    try {
      const resolved = await (window as any).api.resolveMediaPath(clip.mediaRef);
      return resolved || null;
    } catch {
      return null;
    }
  };

  // Helper: import output file into the library
  const importOutputAsset = async (outputPath: string) => {
    try {
      await (window as any).api.importMedia([outputPath]);
    } catch (e) {
      console.warn('Failed to import effect output:', e);
    }
  };

  const runEffect = async (
    setStatus: (s: EffectStatus) => void,
    apiCall: (inputPath: string) => Promise<{ success: boolean; outputPath?: string } | any>,
  ) => {
    setEffectError(null);
    const inputPath = await getSelectedClipPath();
    if (!inputPath) {
      setEffectError('No clip selected or path could not be resolved.');
      return;
    }
    setStatus('running');
    try {
      const res = await apiCall(inputPath);
      if (!res?.jobId) {
        throw new Error('Failed to start effect job (no jobId returned)');
      }
      const result = await (window as any).api.awaitJob(res.jobId);
      if (result?.outputPath) {
        await importOutputAsset(result.outputPath);
      }
      setStatus('done');
      setTimeout(() => setStatus('idle'), 4000);
    } catch (err: any) {
      setEffectError(err?.message ?? 'Effect failed.');
      setStatus('error');
      setTimeout(() => setStatus('idle'), 6000);
    }
  };

  const handleFaceZoom = () => runEffect(setFaceZoomStatus, (inputPath) =>
    (window as any).api.effectsFaceZoom({ inputPath })
  );

  const handleRemoveSilence = () => runEffect(setRemoveSilenceStatus, (inputPath) =>
    (window as any).api.effectsRemoveSilence({ inputPath })
  );

  const handleDenoise = () => runEffect(setDenoiseStatus, (inputPath) =>
    (window as any).api.effectsDenoise({ inputPath })
  );

  const handleSmartReframe = () => runEffect(setReframeStatus, (inputPath) =>
    (window as any).api.effectsSmartReframe({ inputPath, targetAspect: reframeAspect })
  );

  const renderKeyframeButton = (
    trackName: 'opacityTrack' | 'positionTrack' | 'scaleTrack' | 'rotationTrack' | 'volumeTrack'
  ) => {
    if (selectedClips.length === 0) return null;
    const clip = selectedClips[0];
    const track = clip[trackName];
    const localFrame = playheadFrame - clip.startFrame;
    const isTrackExists = track !== undefined;
    const isOnKeyframe = isTrackExists && track.keyframes.some((k) => k.frame === localFrame);

    const handleClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isOnKeyframe && track) {
        const idx = track.keyframes.findIndex((k) => k.frame === localFrame);
        if (idx !== -1) {
          removeKeyframe(clip.id, trackName, idx);
        }
      } else {
        const val = getInterpolatedValue(clip, trackName, localFrame);
        addKeyframe(clip.id, trackName, localFrame, val);
      }
    };

    let btnClass = 'text-zinc-600 hover:text-zinc-400';
    let title = 'Arm keyframe track';
    if (isOnKeyframe) {
      btnClass = 'text-blue-500 hover:text-blue-400';
      title = 'Remove keyframe';
    } else if (isTrackExists) {
      btnClass = 'text-zinc-400 hover:text-blue-400';
      title = 'Add keyframe';
    }

    return (
      <button
        onClick={handleClick}
        className={`ml-2 p-1 focus:outline-none transition-colors ${btnClass}`}
        title={title}
      >
        <span className="text-[12px] font-sans leading-none">{isOnKeyframe ? '◆' : '◇'}</span>
      </button>
    );
  };

  return (
    <div className="flex flex-col h-full bg-[#18181b] text-zinc-200 select-none">
      {/* Sticky Tab Bar */}
      <div className="flex border-b border-zinc-800 bg-[#18181b] sticky top-0 z-10">
        {(['video', 'audio', 'text', 'fx', 'ai'] as const).map((tab) => {
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`text-xs uppercase tracking-wider px-3 py-2 border-b-2 font-semibold transition-all duration-150 ${
                isActive
                  ? 'border-[#3b82f6] text-[#3b82f6]'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab === 'ai' ? 'AI Edit' : tab === 'fx' ? 'FX' : tab}
            </button>
          );
        })}
      </div>

      {/* Main Tab Content */}
      <div className="flex-1 overflow-y-auto p-3 scrollbar-thin bg-zinc-900 text-left">
        
        {activeTab === 'video' && (
          <div className="flex flex-col">
            <h3 className="text-xs uppercase text-zinc-500 mb-2 font-semibold tracking-wider">Transform</h3>
            
            <div className="flex flex-col gap-2.5 pb-3 border-b border-zinc-800/80">
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Position X</span>
                <div className="flex items-center">
                  <ScrubbableNumber
                    value={posX === 'Mixed' ? 'Mixed' : posX * 100}
                    onChange={(val) => handlePropertyChange('transform.centerX', val / 100)}
                    min={0}
                    max={100}
                    step={0.1}
                    unit="%"
                  />
                  {renderKeyframeButton('positionTrack')}
                </div>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Position Y</span>
                <div className="flex items-center">
                  <ScrubbableNumber
                    value={posY === 'Mixed' ? 'Mixed' : posY * 100}
                    onChange={(val) => handlePropertyChange('transform.centerY', val / 100)}
                    min={0}
                    max={100}
                    step={0.1}
                    unit="%"
                  />
                  {renderKeyframeButton('positionTrack')}
                </div>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Width</span>
                <div className="flex items-center">
                  <ScrubbableNumber
                    value={width === 'Mixed' ? 'Mixed' : width * 100}
                    onChange={(val) => handlePropertyChange('transform.width', val / 100)}
                    min={0}
                    max={100}
                    step={0.1}
                    unit="%"
                  />
                  {renderKeyframeButton('scaleTrack')}
                </div>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Height</span>
                <div className="flex items-center">
                  <ScrubbableNumber
                    value={height === 'Mixed' ? 'Mixed' : height * 100}
                    onChange={(val) => handlePropertyChange('transform.height', val / 100)}
                    min={0}
                    max={100}
                    step={0.1}
                    unit="%"
                  />
                  {renderKeyframeButton('scaleTrack')}
                </div>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Rotation</span>
                <div className="flex items-center">
                  <ScrubbableNumber
                    value={rotation}
                    onChange={(val) => handlePropertyChange('transform.rotation', val)}
                    min={-180}
                    max={180}
                    step={0.1}
                    unit="°"
                  />
                  {renderKeyframeButton('rotationTrack')}
                </div>
              </div>
            </div>

            <h3 className="text-xs uppercase text-zinc-500 mb-2 mt-4 font-semibold tracking-wider">Compositing</h3>
            <div className="flex flex-col gap-2.5 pb-3">
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Opacity</span>
                <div className="flex items-center">
                  <ScrubbableNumber
                    value={opacity}
                    onChange={(val) => handlePropertyChange('opacity', val)}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                  />
                  {renderKeyframeButton('opacityTrack')}
                </div>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Speed</span>
                <ScrubbableNumber
                  value={speed}
                  onChange={(val) => handlePropertyChange('speed', val)}
                  min={0.1}
                  max={4.0}
                  step={0.05}
                  unit="x"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="flex flex-col">
            <h3 className="text-xs uppercase text-zinc-500 mb-2 font-semibold tracking-wider">Audio Levels</h3>
            
            <div className="flex flex-col gap-2.5 pb-3 border-b border-zinc-800/80">
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Volume</span>
                <div className="flex items-center">
                  <ScrubbableNumber
                    value={audioVolume}
                    onChange={(val) => handlePropertyChange('audioVolume', val)}
                    min={0}
                    max={200}
                    step={1}
                    unit="%"
                  />
                  {renderKeyframeButton('volumeTrack')}
                </div>
              </div>
            </div>

            <h3 className="text-xs uppercase text-zinc-500 mb-2 mt-4 font-semibold tracking-wider">Transitions</h3>
            <div className="flex flex-col gap-2.5 pb-3">
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Fade In</span>
                <ScrubbableNumber
                  value={fadeIn}
                  onChange={(val) => handlePropertyChange('fadeIn', val)}
                  min={0}
                  max={10}
                  step={0.1}
                  unit="s"
                />
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-zinc-400">Fade Out</span>
                <ScrubbableNumber
                  value={fadeOut}
                  onChange={(val) => handlePropertyChange('fadeOut', val)}
                  min={0}
                  max={10}
                  step={0.1}
                  unit="s"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'text' && (
          <div className="flex flex-col font-sans text-left">
            {/* Title Templates Button */}
            <button
              onClick={() => setIsTemplatesModalOpen(true)}
              className="w-full bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-sm font-semibold text-zinc-200 rounded-lg py-2 mb-3 cursor-pointer transition-colors"
            >
              ✦ Browse Title Templates
            </button>

            {/* Clip Type Selector */}
            <div className="flex justify-between items-center pb-2.5 mb-2.5 border-b border-zinc-800/80">
              <span className="text-xs text-zinc-400 font-medium">Clip Type</span>
              <select
                id="clip-type-selector"
                value={selectedClips[0]?.mediaType || 'text'}
                onChange={(e) => {
                  const newType = e.target.value as 'text' | 'motionGraphic';
                  if (selectedClips[0]) {
                    updateClipProperty(selectedClips[0].id, 'mediaType', newType);
                  }
                }}
                className="bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs rounded px-2.5 py-1 outline-none focus:border-zinc-500 cursor-pointer"
              >
                <option value="text">Standard Text</option>
                <option value="motionGraphic">Motion Graphic</option>
              </select>
            </div>

            {/* Header with Templates Toggle */}
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-xs uppercase text-zinc-500 font-semibold tracking-wider">Text Content</h3>
              <button
                onClick={() => setShowTemplates(!showTemplates)}
                className={`text-xs px-2.5 py-1 rounded transition-colors font-medium border ${
                  showTemplates 
                    ? 'bg-blue-600 border-blue-500 text-white' 
                    : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white hover:bg-zinc-700'
                }`}
              >
                Templates
              </button>
            </div>

            <div className="pb-3 border-b border-zinc-800/80">
              <textarea
                value={textContent === 'Mixed' ? '' : textContent}
                placeholder={textContent === 'Mixed' ? 'Mixed text content' : 'Type subtitles or overlay text...'}
                onChange={(e) => handlePropertyChange('textContent', e.target.value)}
                className="w-full bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs rounded p-2 focus:outline-none focus:border-zinc-500 font-sans resize-none h-16"
              />
            </div>

            {/* Templates Panel */}
            {showTemplates && (
              <div className="mt-2.5">
                <TitleTemplatesPicker
                  onSelectTemplate={handleApplyTemplate}
                  selectedTemplateId={selectedTemplateId}
                />
              </div>
            )}

            {/* Collapsible Chevron for Manual Customization */}
            <button
              onClick={() => setShowCustomize(!showCustomize)}
              className="flex items-center justify-between cursor-pointer py-2 mt-3 border-t border-zinc-800/80 text-zinc-400 hover:text-zinc-200 transition-colors w-full focus:outline-none"
            >
              <span className="text-xs uppercase font-semibold tracking-wider">Customize Style</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transform transition-transform duration-200 ${
                  showCustomize ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showCustomize && (
              <div className="flex flex-col">
                <h3 className="text-xs uppercase text-zinc-500 mb-2 mt-2 font-semibold tracking-wider">Style</h3>
                <div className="flex flex-col gap-2.5 pb-3">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-xs text-zinc-400">Font Family</span>
                    <div className="w-44">
                      <FontPicker
                        value={fontFamily === 'Mixed' ? 'Inter' : fontFamily}
                        onChange={(family) => handlePropertyChange('fontFamily', family)}
                        onWeightChange={(weight) => handlePropertyChange('fontWeight', weight)}
                        currentWeight={fontWeight === 'Mixed' ? 400 : fontWeight}
                        textContent={textContent === 'Mixed' ? '' : textContent}
                      />
                    </div>
                  </div>

                  <div className="flex justify-between items-center gap-2">
                    <span className="text-xs text-zinc-400">Font Size</span>
                    <ScrubbableNumber
                      value={fontSize}
                      onChange={(val) => handlePropertyChange('fontSize', val)}
                      min={1}
                      max={200}
                      step={1}
                      unit="px"
                    />
                  </div>

                  {selectedClips[0] && (
                    <div className="border-y border-zinc-800/80 py-3 my-1">
                      <TextAnimationPicker clip={selectedClips[0]} />
                    </div>
                  )}

                  <div className="flex justify-between items-center gap-2 mt-1">
                    <span className="text-xs text-zinc-400">Text Color</span>
                    <div className="relative w-8 h-6 rounded overflow-hidden border border-zinc-700 cursor-pointer">
                      <input
                        type="color"
                        value={textColor === 'Mixed' ? '#ffffff' : textColor}
                        onChange={(e) => handlePropertyChange('textColor', e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                      <div
                        style={{ backgroundColor: textColor === 'Mixed' ? '#ffffff' : textColor }}
                        className="w-full h-full"
                      />
                    </div>
                  </div>

                  <div className="flex justify-between items-center gap-2">
                    <span className="text-xs text-zinc-400">Alignment</span>
                    <div className="flex border border-zinc-700 rounded overflow-hidden">
                      <button
                        onClick={() => handlePropertyChange('textAlignment', 'left')}
                        className={`p-1.5 transition-colors ${
                          textAlignment === 'left' ? 'bg-blue-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <AlignLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handlePropertyChange('textAlignment', 'center')}
                        className={`p-1.5 transition-colors border-x border-zinc-700 ${
                          textAlignment === 'center' ? 'bg-blue-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <AlignCenter className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handlePropertyChange('textAlignment', 'right')}
                        className={`p-1.5 transition-colors ${
                          textAlignment === 'right' ? 'bg-blue-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <AlignRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TitleTemplatesModal Overlay */}
            {isTemplatesModalOpen && (
              <div className="fixed inset-0 bg-zinc-950/85 z-[100] flex items-center justify-center p-6 backdrop-blur-sm">
                <div 
                  className="bg-zinc-900 border border-zinc-800 w-full max-w-5xl h-[85vh] rounded-xl flex flex-col overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-150"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-900">
                    <h2 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                      <span className="text-blue-500 font-bold">✦</span> Title Templates
                    </h2>
                    
                    <div className="flex items-center gap-4">
                      <input
                        type="text"
                        value={modalSearch}
                        onChange={(e) => setModalSearch(e.target.value)}
                        placeholder="Search templates..."
                        className="w-64 bg-zinc-950 border border-zinc-800 focus:border-zinc-700 text-zinc-200 text-xs px-3 py-1.5 rounded-lg focus:outline-none placeholder-zinc-500 font-sans"
                        autoFocus
                      />
                      <button
                        onClick={() => setIsTemplatesModalOpen(false)}
                        className="text-zinc-400 hover:text-zinc-205 transition-colors text-base font-bold p-1 focus:outline-none"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  
                  {/* Category Tabs */}
                  <div className="flex gap-2 px-6 py-3 border-b border-zinc-850 bg-zinc-950/20 overflow-x-auto scrollbar-none">
                    {MODAL_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        onClick={() => {
                          setActiveCategory(cat.id);
                          setModalSearch('');
                        }}
                        className={`px-3 py-1 rounded-full text-xs font-semibold transition-all flex-shrink-0 border cursor-pointer ${
                          activeCategory === cat.id
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-750'
                        }`}
                      >
                        {cat.name}
                      </button>
                    ))}
                  </div>
                  
                  {/* Grid Area */}
                  <div className="flex-1 overflow-y-auto p-6 scrollbar-thin bg-zinc-900/60">
                    <div className="grid grid-cols-5 gap-5 justify-items-center">
                      {filteredTemplates.map((tpl) => {
                        const isSelected = selectedTemplateId === tpl.id;
                        const textStyle = {
                          fontFamily: tpl.style.fontFamily || 'Inter',
                          fontSize: tpl.style.fontSize || 36,
                          color: tpl.style.color || '#ffffff',
                          bold: tpl.style.bold || false,
                          italic: tpl.style.italic || false,
                          alignment: tpl.style.alignment || 'center',
                          fontWeight: tpl.style.fontWeight,
                          textTransform: tpl.style.textTransform,
                          textShadow: tpl.style.textShadow,
                          strokeColor: tpl.style.strokeColor,
                          strokeWidth: tpl.style.strokeWidth,
                          letterSpacing: tpl.style.letterSpacing,
                          borderBottom: tpl.style.borderBottom,
                          colorCycle: tpl.style.colorCycle,
                          backgroundStyle: tpl.backgroundStyle,
                        };

                        return (
                          <div key={tpl.id} className="flex flex-col gap-1.5 items-center">
                            <div 
                              className={`relative cursor-pointer group rounded-lg border-2 p-[2px] transition-all ${
                                isSelected 
                                  ? 'border-blue-500 ring-2 ring-blue-500/30' 
                                  : 'border-transparent hover:border-blue-500 hover:ring-2 hover:ring-blue-500/20'
                              }`}
                              onClick={() => handleApplyTemplate(tpl)}
                              onDoubleClick={() => handleApply(tpl)}
                            >
                              {/* Scaled Preview */}
                              <div className="w-[168px] h-[95px] bg-zinc-950 overflow-hidden relative rounded flex items-center justify-center border border-zinc-850">
                                <div 
                                  style={{ 
                                    width: 1920, 
                                    height: 1080, 
                                    transform: 'scale(0.0875)', 
                                    transformOrigin: 'center',
                                    position: 'absolute',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <TextAnimations
                                    text={tpl.preview}
                                    style={textStyle as any}
                                    animation={tpl.animation}
                                    currentTime={0.8}
                                    startTime={0}
                                    endTime={4}
                                    isPlaying={false}
                                    previewScale={1}
                                  />
                                </div>
                              </div>
                              
                              {/* Apply button overlays on hover */}
                              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity rounded-md">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleApply(tpl);
                                  }}
                                  className="bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs px-3 py-1 rounded shadow-lg transition-transform hover:scale-105 cursor-pointer"
                                >
                                  Apply
                                </button>
                              </div>
                            </div>
                            <span className="text-[11px] font-medium text-zinc-450 truncate max-w-[168px]">
                              {tpl.name}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    {filteredTemplates.length === 0 && (
                      <div className="text-center text-zinc-500 text-xs py-20">
                        No templates found matching "{modalSearch}"
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

          </div>
        )}

        {activeTab === 'fx' && (() => {
          // Grab the first selected clip (FX available for all clip types)
          const clip = selectedClips[0];
          const overlays: Overlay[] = clip?.overlays ?? [];

          const handleAddOverlay = (type: OverlayType, label?: string) => {
            if (!clip) return;
            const ov = createDefaultOverlay(type);
            // Special: if label implies a specific blur sub-type, set it
            if (type === 'blur' && label) {
              if (label.toLowerCase().includes('motion')) (ov as any).blur = { type: 'motion', strength: 20 };
              else if (label.toLowerCase().includes('tilt')) (ov as any).blur = { type: 'tilt-shift', strength: 20 };
              else (ov as any).blur = { type: 'gaussian', strength: 20 };
            }
            addOverlay(clip.id, ov);
            setExpandedOverlayIds((prev) => [...prev, ov.id]);
          };

          const handleToggleEnabled = (overlayId: string, enabled: boolean) => {
            if (!clip) return;
            updateOverlay(clip.id, overlayId, { enabled });
          };

          const handleOpacityChange = (overlayId: string, opacity: number) => {
            if (!clip) return;
            updateOverlay(clip.id, overlayId, { opacity: opacity / 100 });
          };

          const handleMoveUp = (index: number) => {
            if (!clip || index === 0) return;
            const next = [...overlays];
            [next[index - 1], next[index]] = [next[index], next[index - 1]];
            reorderOverlays(clip.id, next);
          };

          const handleMoveDown = (index: number) => {
            if (!clip || index === overlays.length - 1) return;
            const next = [...overlays];
            [next[index + 1], next[index]] = [next[index], next[index + 1]];
            reorderOverlays(clip.id, next);
          };

          const handleDelete = (overlayId: string) => {
            if (!clip) return;
            removeOverlay(clip.id, overlayId);
            setExpandedOverlayIds((prev) => prev.filter((id) => id !== overlayId));
          };

          const toggleExpand = (overlayId: string) => {
            setExpandedOverlayIds((prev) =>
              prev.includes(overlayId) ? prev.filter((id) => id !== overlayId) : [...prev, overlayId]
            );
          };

          const patchOverlay = (overlayId: string, patch: Partial<Overlay>) => {
            if (!clip) return;
            updateOverlay(clip.id, overlayId, patch);
          };

          const patchColorGrade = (overlayId: string, field: string, val: number) => {
            const ov = overlays.find((o) => o.id === overlayId);
            if (!ov) return;
            patchOverlay(overlayId, { colorGrade: { ...ov.colorGrade!, [field]: val } });
          };

          const patchBlur = (overlayId: string, field: string, val: any) => {
            const ov = overlays.find((o) => o.id === overlayId);
            if (!ov) return;
            patchOverlay(overlayId, { blur: { ...ov.blur!, [field]: val } });
          };

          const patchVignette = (overlayId: string, field: string, val: any) => {
            const ov = overlays.find((o) => o.id === overlayId);
            if (!ov) return;
            patchOverlay(overlayId, { vignette: { ...ov.vignette!, [field]: val } });
          };

          const patchChromaKey = (overlayId: string, field: string, val: any) => {
            const ov = overlays.find((o) => o.id === overlayId);
            if (!ov) return;
            patchOverlay(overlayId, { chromaKey: { ...ov.chromaKey!, [field]: val } });
          };

          const patchDuotone = (overlayId: string, field: string, val: any) => {
            const ov = overlays.find((o) => o.id === overlayId);
            if (!ov) return;
            patchOverlay(overlayId, { duotone: { ...ov.duotone!, [field]: val } });
          };

          const patchGrain = (overlayId: string, field: string, val: any) => {
            const ov = overlays.find((o) => o.id === overlayId);
            if (!ov) return;
            patchOverlay(overlayId, { grain: { ...ov.grain!, [field]: val } });
          };

          // Render expanded controls for each overlay type
          const renderOverlayControls = (ov: Overlay) => {
            switch (ov.type) {
                case 'color-grade': {
                const cg = ov.colorGrade!;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    {/* Preset chips */}
                    <div className="flex flex-wrap gap-1">
                      {Object.keys(COLOR_GRADE_PRESETS).map((p) => (
                        <button
                          key={p}
                          onClick={() => patchOverlay(ov.id, { colorGrade: COLOR_GRADE_PRESETS[p] })}
                          className="px-2 py-0.5 text-[10px] rounded-full border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 hover:border-zinc-500 text-zinc-300 hover:text-zinc-100 transition-all font-medium"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                    <hr className="border-zinc-800" />
                    <GradientSlider label="Brightness" value={cg.brightness} min={-100} max={100}
                      gradientStyle="linear-gradient(to right, #000, #fff)"
                      onChange={(v) => patchColorGrade(ov.id, 'brightness', v)} />
                    <GradientSlider label="Contrast" value={cg.contrast} min={-100} max={100}
                      gradientStyle="linear-gradient(to right, #555, #fff)"
                      onChange={(v) => patchColorGrade(ov.id, 'contrast', v)} />
                    <GradientSlider label="Saturation" value={cg.saturation} min={-100} max={100}
                      gradientStyle="linear-gradient(to right, #888, #f43f5e)"
                      onChange={(v) => patchColorGrade(ov.id, 'saturation', v)} />
                    <GradientSlider label="Temperature" value={cg.temperature} min={-100} max={100}
                      gradientStyle="linear-gradient(to right, #60a5fa, #888, #fb923c)"
                      onChange={(v) => patchColorGrade(ov.id, 'temperature', v)} />
                    <GradientSlider label="Tint" value={cg.tint} min={-100} max={100}
                      gradientStyle="linear-gradient(to right, #4ade80, #888, #f472b6)"
                      onChange={(v) => patchColorGrade(ov.id, 'tint', v)} />
                    <GradientSlider label="Highlights" value={cg.highlights} min={-100} max={100}
                      gradientStyle="linear-gradient(to right, #555, #e2e8f0)"
                      onChange={(v) => patchColorGrade(ov.id, 'highlights', v)} />
                    <GradientSlider label="Shadows" value={cg.shadows} min={-100} max={100}
                      gradientStyle="linear-gradient(to right, #0f172a, #475569)"
                      onChange={(v) => patchColorGrade(ov.id, 'shadows', v)} />
                    <PlainSlider label="Sharpen" value={cg.sharpen} min={0} max={100}
                      onChange={(v) => patchColorGrade(ov.id, 'sharpen', v)} />
                    <PlainSlider label="Fade (Lift)" value={cg.fade} min={0} max={100}
                      onChange={(v) => patchColorGrade(ov.id, 'fade', v)} />
                  </div>
                );
              }

              case 'blur': {
                const bl = ov.blur!;
                const blurTypes: Array<{ key: 'gaussian' | 'motion' | 'tilt-shift' | 'face-blur'; label: string }> = [
                  { key: 'gaussian',   label: 'Gaussian' },
                  { key: 'motion',     label: 'Motion' },
                  { key: 'tilt-shift', label: 'Tilt-Shift' },
                  { key: 'face-blur',  label: 'Face' },
                ];
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <div className="flex gap-1 p-0.5 bg-zinc-800 rounded">
                      {blurTypes.map((bt) => (
                        <button
                          key={bt.key}
                          onClick={() => patchBlur(ov.id, 'type', bt.key)}
                          className={`flex-1 text-[10px] py-1 rounded transition-colors font-medium ${
                            bl.type === bt.key ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >{bt.label}</button>
                      ))}
                    </div>
                    <PlainSlider label="Strength" value={bl.strength} min={0} max={100}
                      onChange={(v) => patchBlur(ov.id, 'strength', v)} />
                    {bl.type === 'motion' && (
                      <PlainSlider label="Angle" value={bl.angle ?? 0} min={0} max={360} unit="°"
                        onChange={(v) => patchBlur(ov.id, 'angle', v)} />
                    )}
                    {bl.type === 'face-blur' && (
                      <p className="text-[11px] text-zinc-500 italic">Face detection runs during export — green outline shows in preview.</p>
                    )}
                  </div>
                );
              }

              case 'vignette': {
                const vg = ov.vignette!;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <PlainSlider label="Strength" value={vg.strength} min={0} max={100}
                      onChange={(v) => patchVignette(ov.id, 'strength', v)} />
                    <PlainSlider label="Size" value={vg.size} min={0} max={100}
                      onChange={(v) => patchVignette(ov.id, 'size', v)} />
                    <PlainSlider label="Roundness" value={vg.roundness} min={0} max={100}
                      onChange={(v) => patchVignette(ov.id, 'roundness', v)} />
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Color</span>
                      <div className="relative w-8 h-5 rounded overflow-hidden border border-zinc-700 cursor-pointer">
                        <input type="color" value={vg.color} onChange={(e) => patchVignette(ov.id, 'color', e.target.value)}
                          className="absolute inset-0 opacity-0 cursor-pointer" />
                        <div className="w-full h-full" style={{ backgroundColor: vg.color }} />
                      </div>
                    </div>
                  </div>
                );
              }

              case 'chroma-key': {
                const ck = ov.chromaKey!;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Key Color</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-zinc-500 font-mono">{ck.color}</span>
                        <div className="relative w-8 h-5 rounded overflow-hidden border border-zinc-700 cursor-pointer">
                          <input type="color" value={ck.color} onChange={(e) => patchChromaKey(ov.id, 'color', e.target.value)}
                            className="absolute inset-0 opacity-0 cursor-pointer" />
                          <div className="w-full h-full" style={{ backgroundColor: ck.color }} />
                        </div>
                      </div>
                    </div>
                    <PlainSlider label="Threshold" value={ck.threshold} min={0} max={100}
                      onChange={(v) => patchChromaKey(ov.id, 'threshold', v)} />
                    <PlainSlider label="Smoothness" value={ck.smoothness} min={0} max={100}
                      onChange={(v) => patchChromaKey(ov.id, 'smoothness', v)} />
                    <PlainSlider label="Spill Reduction" value={ck.spillReduction} min={0} max={100}
                      onChange={(v) => patchChromaKey(ov.id, 'spillReduction', v)} />
                    <p className="text-[11px] text-zinc-500 italic">Tip: Click the color swatch to pick any key color using your OS color picker.</p>
                  </div>
                );
              }

              case 'lut': {
                const lut = ov.lut!;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] text-zinc-400">LUT File (.cube)</span>
                      <div className="flex gap-2">
                        <input
                          type="text" readOnly
                          value={lut.cubePath ? lut.cubePath.split(/[\\/]/).pop() : ''}
                          placeholder="No file selected"
                          className="flex-1 bg-zinc-800 border border-zinc-700 text-zinc-400 text-[11px] rounded px-2 py-1 truncate"
                        />
                        <button
                          onClick={async () => {
                            if ((window as any).api?.pickFile) {
                              const p = await (window as any).api.pickFile({ filters: [{ name: 'LUT Files', extensions: ['cube'] }] });
                              if (p) patchOverlay(ov.id, { lut: { ...lut, cubePath: p } });
                            }
                          }}
                          className="px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-300 text-[11px] rounded transition-colors"
                        >Browse</button>
                      </div>
                    </div>
                    <PlainSlider label="Intensity" value={Math.round(lut.intensity * 100)} min={0} max={100} unit="%"
                      onChange={(v) => patchOverlay(ov.id, { lut: { ...lut, intensity: v / 100 } })} />
                    <a href="https://www.freepreset.net/luts/" target="_blank" rel="noreferrer"
                      className="text-[11px] text-blue-400 hover:underline">Download free LUT packs →</a>
                  </div>
                );
              }

              case 'logo-watermark': {
                const lw = ov.logoWatermark!;
                const positions = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'center', 'custom'] as const;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] text-zinc-400">Logo File (PNG/SVG)</span>
                      <div className="flex gap-2">
                        <input type="text" readOnly
                          value={lw.imagePath ? lw.imagePath.split(/[\\/]/).pop() : ''}
                          placeholder="No file selected"
                          className="flex-1 bg-zinc-800 border border-zinc-700 text-zinc-400 text-[11px] rounded px-2 py-1 truncate"
                        />
                        <button
                          onClick={async () => {
                            if ((window as any).api?.pickFile) {
                              const p = await (window as any).api.pickFile({ filters: [{ name: 'Images', extensions: ['png', 'svg', 'jpg', 'webp'] }] });
                              if (p) patchOverlay(ov.id, { logoWatermark: { ...lw, imagePath: p } });
                            }
                          }}
                          className="px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-300 text-[11px] rounded transition-colors"
                        >Browse</button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Position</span>
                      <select
                        value={lw.position}
                        onChange={(e) => patchOverlay(ov.id, { logoWatermark: { ...lw, position: e.target.value as any } })}
                        className="bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] rounded px-2 py-0.5 outline-none"
                      >
                        {positions.map((p) => (
                          <option key={p} value={p}>{p.replace('-', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</option>
                        ))}
                      </select>
                    </div>
                    <PlainSlider label="Scale" value={Math.round(lw.scale * 100)} min={10} max={100} unit="%"
                      onChange={(v) => patchOverlay(ov.id, { logoWatermark: { ...lw, scale: v / 100 } })} />
                  </div>
                );
              }

              case 'duotone': {
                const dt = ov.duotone!;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Shadow Color</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-zinc-500 font-mono">{dt.shadowColor}</span>
                        <div className="relative w-8 h-5 rounded overflow-hidden border border-zinc-700 cursor-pointer">
                          <input type="color" value={dt.shadowColor} onChange={(e) => patchDuotone(ov.id, 'shadowColor', e.target.value)}
                            className="absolute inset-0 opacity-0 cursor-pointer" />
                          <div className="w-full h-full" style={{ backgroundColor: dt.shadowColor }} />
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Highlight Color</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-zinc-500 font-mono">{dt.highlightColor}</span>
                        <div className="relative w-8 h-5 rounded overflow-hidden border border-zinc-700 cursor-pointer">
                          <input type="color" value={dt.highlightColor} onChange={(e) => patchDuotone(ov.id, 'highlightColor', e.target.value)}
                            className="absolute inset-0 opacity-0 cursor-pointer" />
                          <div className="w-full h-full" style={{ backgroundColor: dt.highlightColor }} />
                        </div>
                      </div>
                    </div>
                    <PlainSlider label="Contrast" value={dt.contrast} min={0} max={100}
                      onChange={(v) => patchDuotone(ov.id, 'contrast', v)} />
                    {/* Live preview swatch */}
                    <div className="h-6 rounded" style={{ background: `linear-gradient(to right, ${dt.shadowColor}, ${dt.highlightColor})` }} />
                  </div>
                );
              }

              case 'noise-grain': {
                const gr = ov.grain!;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <PlainSlider label="Strength" value={gr.strength} min={0} max={100}
                      onChange={(v) => patchGrain(ov.id, 'strength', v)} />
                    <PlainSlider label="Size" value={gr.size} min={1} max={5}
                      onChange={(v) => patchGrain(ov.id, 'size', v)} />
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Color Noise</span>
                      <button
                        onClick={() => patchGrain(ov.id, 'colored', !gr.colored)}
                        className={`w-9 h-5 rounded-full transition-colors ${gr.colored ? 'bg-blue-600' : 'bg-zinc-700'}`}
                      >
                        <div className={`w-3.5 h-3.5 bg-white rounded-full transition-transform mx-0.5 ${gr.colored ? 'translate-x-4' : 'translate-x-0'}`} />
                      </button>
                    </div>
                  </div>
                );
              }

              case 'scanlines':
                return (
                  <div className="pt-2">
                    <p className="text-[11px] text-zinc-500 italic">Adds a classic TV scanline overlay. Adjust opacity above to control strength.</p>
                  </div>
                );

              case 'letterbox':
                return (
                  <div className="pt-2">
                    <p className="text-[11px] text-zinc-500 italic">Adds 2.39:1 cinematic letterbox bars. Adjust opacity above to blend.</p>
                  </div>
                );

              case 'color-burn':
                return (
                  <div className="pt-2">
                    <p className="text-[11px] text-zinc-500 italic">Applies a color-burn blend. Adjust opacity above to control intensity.</p>
                  </div>
                );

              case 'shape-mask': {
                const sm = ov.shapeMask!;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Shape</span>
                      <select
                        value={sm.shape}
                        onChange={(e) => patchOverlay(ov.id, { shapeMask: { ...sm, shape: e.target.value as any } })}
                        className="bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] rounded px-2 py-0.5 outline-none"
                      >
                        <option value="rectangle">Rectangle</option>
                        <option value="circle">Circle</option>
                      </select>
                    </div>
                    <PlainSlider label="Feather" value={sm.feather} min={0} max={100}
                      onChange={(v) => patchOverlay(ov.id, { shapeMask: { ...sm, feather: v } })} />
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Invert Mask</span>
                      <button
                        onClick={() => patchOverlay(ov.id, { shapeMask: { ...sm, invert: !sm.invert } })}
                        className={`w-9 h-5 rounded-full transition-colors ${sm.invert ? 'bg-blue-600' : 'bg-zinc-700'}`}
                      >
                        <div className={`w-3.5 h-3.5 bg-white rounded-full transition-transform mx-0.5 ${sm.invert ? 'translate-x-4' : 'translate-x-0'}`} />
                      </button>
                    </div>
                  </div>
                );
              }

              case 'picture-in-picture': {
                const pip = ov.pictureInPicture!;
                const pipPositions = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
                return (
                  <div className="flex flex-col gap-2.5 pt-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] text-zinc-400">Source Clip ID</span>
                      <input
                        type="text"
                        value={pip.sourceClipId}
                        placeholder="Paste a clip ID…"
                        onChange={(e) => patchOverlay(ov.id, { pictureInPicture: { ...pip, sourceClipId: e.target.value } })}
                        className="w-full bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] rounded px-2 py-1 outline-none focus:border-zinc-500 font-mono"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Position</span>
                      <select
                        value={pip.position}
                        onChange={(e) => patchOverlay(ov.id, { pictureInPicture: { ...pip, position: e.target.value as any } })}
                        className="bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] rounded px-2 py-0.5 outline-none"
                      >
                        {pipPositions.map((p) => (
                          <option key={p} value={p}>{p.replace('-', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</option>
                        ))}
                      </select>
                    </div>
                    <PlainSlider label="Scale" value={Math.round(pip.scale * 100)} min={15} max={40} unit="%"
                      onChange={(v) => patchOverlay(ov.id, { pictureInPicture: { ...pip, scale: v / 100 } })} />
                    <PlainSlider label="Corner Radius" value={pip.borderRadius} min={0} max={30}
                      onChange={(v) => patchOverlay(ov.id, { pictureInPicture: { ...pip, borderRadius: v } })} />
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Drop Shadow</span>
                      <button
                        onClick={() => patchOverlay(ov.id, { pictureInPicture: { ...pip, shadow: !pip.shadow } })}
                        className={`w-9 h-5 rounded-full transition-colors ${pip.shadow ? 'bg-blue-600' : 'bg-zinc-700'}`}
                      >
                        <div className={`w-3.5 h-3.5 bg-white rounded-full transition-transform mx-0.5 ${pip.shadow ? 'translate-x-4' : 'translate-x-0'}`} />
                      </button>
                    </div>
                  </div>
                );
              }

              default:
                return null;
            }
          };

          return (
            <div className="flex flex-col gap-3">
              {/* No clip selected */}
              {!clip && (
                <p className="text-xs text-zinc-500 italic text-center py-4">Select a clip to add effects.</p>
              )}

              {clip && (
                <>
                  {/* Header: Effects label + Add Effect button */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-zinc-400 font-medium">Effects</span>
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger asChild>
                        <button
                          id="fx-add-effect-btn"
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 hover:border-zinc-600 text-zinc-300 hover:text-zinc-100 text-xs font-semibold transition-all focus:outline-none"
                        >
                          <Plus className="w-3 h-3" />
                          Add Effect
                        </button>
                      </DropdownMenu.Trigger>

                      <DropdownMenu.Portal>
                        <DropdownMenu.Content
                          sideOffset={4}
                          align="end"
                          className="z-[200] min-w-[220px] rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden py-1 text-left"
                        >
                          {ADD_EFFECT_MENU.map((group, gi) => (
                            <React.Fragment key={group.category}>
                              {gi > 0 && <DropdownMenu.Separator className="my-1 border-t border-zinc-800" />}
                              <DropdownMenu.Label className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-600">
                                {group.category}
                              </DropdownMenu.Label>
                              {group.items.map((item, ii) => (
                                <DropdownMenu.Item
                                  key={`${item.type}-${ii}`}
                                  onSelect={() => handleAddOverlay(item.type, item.label)}
                                  className="flex items-center gap-2.5 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100 cursor-pointer outline-none transition-colors"
                                >
                                  <span className="text-zinc-500 shrink-0">{OVERLAY_META[item.type].icon}</span>
                                  {item.label}
                                </DropdownMenu.Item>
                              ))}
                            </React.Fragment>
                          ))}
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                  </div>

                  {/* Applied effects list */}
                  {overlays.length === 0 && (
                    <div className="flex flex-col items-center justify-center py-8 gap-2 border border-dashed border-zinc-800 rounded-lg">
                      <Layers className="w-6 h-6 text-zinc-700" />
                      <p className="text-[11px] text-zinc-600">No effects — click + to add</p>
                    </div>
                  )}

                  {overlays.map((ov, index) => {
                    const isExpanded = expandedOverlayIds.includes(ov.id);
                    const meta = OVERLAY_META[ov.type];
                    return (
                      <div key={ov.id} className={`rounded-lg border transition-all ${ov.enabled ? 'border-zinc-700 bg-zinc-800/60' : 'border-zinc-800 bg-zinc-900/30'}`}>
                        {/* Effect row header */}
                        <div
                          className="flex items-center gap-1.5 px-2 py-2 cursor-pointer"
                          onClick={() => toggleExpand(ov.id)}
                        >
                          {/* Drag handle */}
                          <GripVertical className="w-3.5 h-3.5 text-zinc-600 shrink-0 cursor-grab" />

                          {/* Type icon */}
                          <span className={`${ov.enabled ? 'text-zinc-400' : 'text-zinc-600'} shrink-0`}>{meta.icon}</span>

                          {/* Effect name */}
                          <span className={`flex-1 text-xs font-semibold truncate ${ov.enabled ? 'text-zinc-200' : 'text-zinc-500'}`}>
                            {meta.label}
                          </span>

                          {/* Reorder up/down */}
                          <div className="flex flex-col gap-0 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => handleMoveUp(index)}
                              disabled={index === 0}
                              className="text-zinc-600 hover:text-zinc-300 disabled:opacity-20 p-0 leading-none"
                            >
                              <ArrowUp className="w-2.5 h-2.5" />
                            </button>
                            <button
                              onClick={() => handleMoveDown(index)}
                              disabled={index === overlays.length - 1}
                              className="text-zinc-600 hover:text-zinc-300 disabled:opacity-20 p-0 leading-none"
                            >
                              <ArrowDown className="w-2.5 h-2.5" />
                            </button>
                          </div>

                          {/* Enable toggle */}
                          <div
                            onClick={(e) => { e.stopPropagation(); handleToggleEnabled(ov.id, !ov.enabled); }}
                            className="shrink-0"
                          >
                            <div className={`w-7 h-4 rounded-full transition-colors relative cursor-pointer ${ov.enabled ? 'bg-blue-600' : 'bg-zinc-700'}`}>
                              <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-transform ${ov.enabled ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
                            </div>
                          </div>

                          {/* Delete */}
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDelete(ov.id); }}
                            className="text-zinc-600 hover:text-red-400 transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>

                          {/* Expand chevron */}
                          <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 transition-transform duration-150 shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                        </div>

                        {/* Expanded controls */}
                        {isExpanded && (
                          <div className="px-3 pb-3 border-t border-zinc-700/50">
                            {renderOverlayControls(ov)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          );
        })()}


        {activeTab === 'ai' && (
          <div className="flex flex-col gap-3">

            {/* Error banner */}
            {effectError && (
              <div className="flex items-start gap-2 bg-red-900/30 border border-red-700/50 rounded p-2 text-xs text-red-300">
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-red-400" />
                <span>{effectError}</span>
              </div>
            )}

            {/* AI Copilot */}
            <div>
              <h3 className="text-xs uppercase text-zinc-500 mb-2 font-semibold tracking-wider">AI Copilot</h3>
              <button
                onClick={handleRegenerate}
                className="w-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold py-2 px-4 rounded transition-colors flex items-center justify-center gap-1.5 focus:outline-none"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Regenerate Video with AI
              </button>
            </div>

            <hr className="border-zinc-800" />

            {/* Effects — operate on selected clip */}
            <div className="flex flex-col gap-2">
              <h3 className="text-xs uppercase text-zinc-500 mb-1 font-semibold tracking-wider">Apply to Selected Clip</h3>

              {/* Auto Face Zoom */}
              <EffectButton
                id="ai-face-zoom-btn"
                icon={<UserCheck className="w-3.5 h-3.5" />}
                label="Auto Face Zoom"
                description="Tracks & centers on face"
                status={faceZoomStatus}
                onClick={handleFaceZoom}
                disabled={selectedClips.length === 0}
              />

              {/* Remove Silence */}
              <EffectButton
                id="ai-remove-silence-btn"
                icon={<VolumeX className="w-3.5 h-3.5" />}
                label="Remove Silence"
                description="Cuts quiet gaps automatically"
                status={removeSilenceStatus}
                onClick={handleRemoveSilence}
                disabled={selectedClips.length === 0}
              />

              {/* Denoise Audio */}
              <EffectButton
                id="ai-denoise-btn"
                icon={<AudioLines className="w-3.5 h-3.5" />}
                label="Denoise Audio"
                description="AI noise removal (DeepFilterNet)"
                status={denoiseStatus}
                onClick={handleDenoise}
                disabled={selectedClips.length === 0}
              />

              {/* Smart Reframe */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">Reframe Aspect</span>
                  <select
                    id="ai-reframe-aspect-select"
                    value={reframeAspect}
                    onChange={(e) => setReframeAspect(e.target.value as '9:16' | '1:1' | '4:3')}
                    className="bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] rounded px-2 py-0.5 outline-none focus:border-zinc-500"
                  >
                    <option value="9:16">9:16 (Vertical)</option>
                    <option value="1:1">1:1 (Square)</option>
                    <option value="4:3">4:3 (Classic)</option>
                  </select>
                </div>
                <EffectButton
                  id="ai-smart-reframe-btn"
                  icon={<Crop className="w-3.5 h-3.5" />}
                  label="Smart Reframe"
                  description={`Reframe to ${reframeAspect} with face tracking`}
                  status={reframeStatus}
                  onClick={handleSmartReframe}
                  disabled={selectedClips.length === 0}
                />
              </div>
            </div>

            <hr className="border-zinc-800" />

            {/* Upscale */}
            <div>
              <button
                onClick={handleUpscale}
                className="w-full bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-xs font-semibold py-2 px-4 rounded transition-colors flex items-center justify-center gap-1.5 focus:outline-none"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                Upscale Resolution (4K)
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
