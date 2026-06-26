import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useMotionGraphicStore } from '../store/motionGraphicStore';
import { useTimelineStore } from '../store/timelineStore';
import { useLayoutStore } from '../store/layoutStore';
import {
  MotionGraphicElement,
  MotionGraphic,
  MotionGraphicAnimPreset,
  MotionGraphicLoopPreset,
} from '../../shared/types/motionGraphic';
import * as Lucide from 'lucide-react';
import ScrubbableNumber from './ScrubbableNumber';
import FontPicker from './FontPicker';

// ─── Constants ────────────────────────────────────────────────────────────────

const LUCIDE_ICON_NAMES = [
  'Star','Heart','Info','AlertTriangle','CheckCircle','Settings','Play','Music',
  'Video','Image','Sparkles','Bell','Bookmark','Calendar','Camera','Clock',
  'Compass','Flame','Gift','Globe','HelpCircle','Lightbulb','MapPin','Mic',
  'Search','Shield','Smile','ThumbsUp','Trophy','User','Zap','Coffee',
  'Code','Film','Home','Mail','Phone','Rocket','Sun','Moon','Cloud',
  'Wind','Umbrella','Leaf','Diamond','Award','Crown','Layers','Lock',
];

const ENTRY_PRESETS: { preset: MotionGraphicAnimPreset; label: string; icon: any }[] = [
  { preset: 'fade', label: 'Fade', icon: Lucide.Eye },
  { preset: 'slide-up', label: 'Slide Up', icon: Lucide.ArrowUp },
  { preset: 'slide-down', label: 'Slide Down', icon: Lucide.ArrowDown },
  { preset: 'slide-left', label: 'Slide Left', icon: Lucide.ArrowLeft },
  { preset: 'slide-right', label: 'Slide Right', icon: Lucide.ArrowRight },
  { preset: 'zoom-in', label: 'Zoom In', icon: Lucide.ZoomIn },
  { preset: 'zoom-out', label: 'Zoom Out', icon: Lucide.ZoomOut },
  { preset: 'bounce-in', label: 'Bounce', icon: Lucide.TrendingUp },
  { preset: 'elastic-in', label: 'Elastic', icon: Lucide.Zap },
  { preset: 'flip-x', label: 'Flip X', icon: Lucide.RefreshCw },
  { preset: 'flip-y', label: 'Flip Y', icon: Lucide.RefreshCcw },
  { preset: 'blur-in', label: 'Blur In', icon: Lucide.Droplets },
  { preset: 'rotate-in', label: 'Rotate In', icon: Lucide.RotateCcw },
];

const LOOP_PRESETS: { preset: MotionGraphicLoopPreset; label: string; icon: any }[] = [
  { preset: 'none', label: 'None', icon: Lucide.Square },
  { preset: 'pulse', label: 'Pulse', icon: Lucide.Activity },
  { preset: 'float', label: 'Float', icon: Lucide.ArrowUpDown },
  { preset: 'rotate', label: 'Rotate', icon: Lucide.RotateCcw },
  { preset: 'shimmer', label: 'Shimmer', icon: Lucide.Sparkles },
  { preset: 'blink', label: 'Blink', icon: Lucide.Minus },
  { preset: 'breathe', label: 'Breathe', icon: Lucide.Wind },
];

const SHAPE_KINDS = [
  { value: 'rectangle', label: 'Rect', icon: Lucide.Square },
  { value: 'circle', label: 'Circle', icon: Lucide.Circle },
  { value: 'triangle', label: 'Tri', icon: Lucide.Triangle },
  { value: 'star', label: 'Star', icon: Lucide.Star },
  { value: 'arrow', label: 'Arrow', icon: Lucide.ArrowRight },
  { value: 'line', label: 'Line', icon: Lucide.Minus },
];

// ─── Handle Types ─────────────────────────────────────────────────────────────
type HandleType = 'tl' | 'tc' | 'tr' | 'ml' | 'mr' | 'bl' | 'bc' | 'br' | 'rotate' | 'body';

// ─── Helpers ──────────────────────────────────────────────────────────────────
function ColorSwatch({
  color,
  onChange,
  label,
}: {
  color: string;
  onChange: (c: string) => void;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      {label && <span className="text-xs text-zinc-400">{label}</span>}
      <div className="relative w-7 h-5 rounded overflow-hidden border border-zinc-700 cursor-pointer shrink-0">
        <input
          type="color"
          value={color}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
        />
        <div style={{ backgroundColor: color }} className="w-full h-full" />
      </div>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
  displayVal,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  displayVal?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between items-center text-[10px]">
        <span className="text-zinc-400 font-medium">{label}</span>
        <span className="text-zinc-200 font-mono">{displayVal ?? value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none"
      />
    </div>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div
      className="flex items-center justify-between cursor-pointer group"
      onClick={() => onChange(!value)}
    >
      <span className="text-xs text-zinc-400">{label}</span>
      <div
        className={`w-8 h-4 rounded-full transition-colors relative shrink-0 ${
          value ? 'bg-blue-600' : 'bg-zinc-700'
        }`}
      >
        <div
          className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-transform ${
            value ? 'translate-x-4' : 'translate-x-0.5'
          }`}
        />
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
interface MotionGraphicEditorProps {
  onBackToInspector?: () => void;
}

export default function MotionGraphicEditor({ onBackToInspector }: MotionGraphicEditorProps) {
  const editingGraphicId = useMotionGraphicStore((s) => s.editingGraphicId);
  const graphics = useMotionGraphicStore((s) => s.graphics);
  const selectedElementId = useMotionGraphicStore((s) => s.selectedElementId);
  const setSelectedElementId = useMotionGraphicStore((s) => s.setSelectedElementId);
  const addElement = useMotionGraphicStore((s) => s.addElement);
  const removeElement = useMotionGraphicStore((s) => s.removeElement);
  const updateElement = useMotionGraphicStore((s) => s.updateElement);
  const reorderElements = useMotionGraphicStore((s) => s.reorderElements);
  const addToast = useLayoutStore((s) => s.addToast);
  const openTemplatePicker = useLayoutStore((s) => s.setTemplatePickerOpen);

  const graphic: MotionGraphic | undefined = editingGraphicId ? graphics[editingGraphicId] : undefined;

  // ── UI state ────────────────────────────────────────────────────────────────
  const [propTab, setPropTab] = useState<'style' | 'animation'>('style');
  const [previewMode, setPreviewMode] = useState<'static' | 'live'>('static');
  const [iconSearch, setIconSearch] = useState('');
  const [hiddenElements, setHiddenElements] = useState<Set<string>>(new Set());

  // ── Canvas interaction state ─────────────────────────────────────────────
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragState = useRef<{
    handle: HandleType;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    origRot: number;
    elId: string;
  } | null>(null);

  const selectedElement = graphic?.elements.find((el) => el.id === selectedElementId);
  const sortedElements = graphic ? [...graphic.elements].sort((a, b) => b.zIndex - a.zIndex) : [];

  // ── Element Add Handlers ─────────────────────────────────────────────────
  const handleAddText = () => {
    if (!graphic) return;
    const newEl: MotionGraphicElement = {
      id: `mg-text-${Math.random().toString(36).substring(2, 9)}`,
      type: 'text', x: 0.5, y: 0.5, width: 0.5, height: 0.1,
      rotation: 0, opacity: 1.0, zIndex: graphic.elements.length,
      text: {
        content: 'Edit Text Here', fontFamily: 'Inter', fontSize: 48,
        fontWeight: 700, color: '#ffffff', textAlign: 'center',
      },
    };
    addElement(graphic.id, newEl);
  };

  const handleAddShape = () => {
    if (!graphic) return;
    const newEl: MotionGraphicElement = {
      id: `mg-shape-${Math.random().toString(36).substring(2, 9)}`,
      type: 'shape', x: 0.5, y: 0.5, width: 0.18, height: 0.18,
      rotation: 0, opacity: 1.0, zIndex: graphic.elements.length,
      shape: { kind: 'rectangle', fill: '#3b82f6', stroke: '#ffffff', strokeWidth: 0, borderRadius: 8 },
    };
    addElement(graphic.id, newEl);
  };

  const handleAddIcon = () => {
    if (!graphic) return;
    const newEl: MotionGraphicElement = {
      id: `mg-icon-${Math.random().toString(36).substring(2, 9)}`,
      type: 'icon', x: 0.5, y: 0.5, width: 0.1, height: 0.1,
      rotation: 0, opacity: 1.0, zIndex: graphic.elements.length,
      icon: { name: 'Star', color: '#f59e0b', size: 48 },
    };
    addElement(graphic.id, newEl);
  };

  // ── Canvas mouse interaction ──────────────────────────────────────────────
  const getCanvasCoords = (e: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { nx: 0, ny: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      nx: (e.clientX - rect.left) / rect.width,
      ny: (e.clientY - rect.top) / rect.height,
    };
  };

  const startDrag = useCallback(
    (e: React.MouseEvent, handle: HandleType, el: MotionGraphicElement) => {
      e.preventDefault();
      e.stopPropagation();
      dragState.current = {
        handle,
        startX: e.clientX,
        startY: e.clientY,
        origX: el.x,
        origY: el.y,
        origW: el.width,
        origH: el.height,
        origRot: el.rotation,
        elId: el.id,
      };

      const onMove = (ev: MouseEvent) => {
        if (!dragState.current || !graphic) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const aspectRatio = 16 / 9;

        const dx = (ev.clientX - dragState.current.startX) / rect.width;
        const dy = (ev.clientY - dragState.current.startY) / rect.height;
        const { origX, origY, origW, origH, origRot, elId, handle: h } = dragState.current;

        if (h === 'body') {
          updateElement(graphic.id, elId, {
            x: Math.max(0, Math.min(1, origX + dx)),
            y: Math.max(0, Math.min(1, origY + dy)),
          });
        } else if (h === 'rotate') {
          // Rotation: angle from element center to mouse
          const elCx = (origX * rect.width) + rect.left;
          const elCy = (origY * rect.height) + rect.top;
          const angle = Math.atan2(ev.clientY - elCy, ev.clientX - elCx) * (180 / Math.PI) + 90;
          updateElement(graphic.id, elId, { rotation: Math.round(angle) });
        } else {
          // Resize: anchor opposite corner/edge
          let newX = origX, newY = origY, newW = origW, newH = origH;

          if (h === 'br') {
            newW = Math.max(0.02, origW + dx);
            newH = Math.max(0.02, origH + dy);
            newX = origX + (newW - origW) / 2;
            newY = origY + (newH - origH) / 2;
          } else if (h === 'bl') {
            newW = Math.max(0.02, origW - dx);
            newH = Math.max(0.02, origH + dy);
            newX = origX + (origW - newW) / 2 + dx;
            newY = origY + (newH - origH) / 2;
          } else if (h === 'tr') {
            newW = Math.max(0.02, origW + dx);
            newH = Math.max(0.02, origH - dy);
            newX = origX + (newW - origW) / 2;
            newY = origY + (origH - newH) / 2 + dy;
          } else if (h === 'tl') {
            newW = Math.max(0.02, origW - dx);
            newH = Math.max(0.02, origH - dy);
            newX = origX + (origW - newW) / 2 + dx;
            newY = origY + (origH - newH) / 2 + dy;
          } else if (h === 'mr') {
            newW = Math.max(0.02, origW + dx);
            newX = origX + (newW - origW) / 2;
          } else if (h === 'ml') {
            newW = Math.max(0.02, origW - dx);
            newX = origX + (origW - newW) / 2 + dx;
          } else if (h === 'tc') {
            newH = Math.max(0.02, origH - dy);
            newY = origY + (origH - newH) / 2 + dy;
          } else if (h === 'bc') {
            newH = Math.max(0.02, origH + dy);
            newY = origY + (newH - origH) / 2;
          }

          updateElement(graphic.id, elId, { x: newX, y: newY, width: newW, height: newH });
        }
      };

      const onUp = () => {
        dragState.current = null;
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [graphic, updateElement]
  );

  // ── Canvas element renderer ───────────────────────────────────────────────
  const renderCanvasElement = (el: MotionGraphicElement) => {
    if (hiddenElements.has(el.id)) return null;
    const isSelected = el.id === selectedElementId;

    const outerStyle: React.CSSProperties = {
      position: 'absolute',
      left: `${el.x * 100}%`,
      top: `${el.y * 100}%`,
      width: `${el.width * 100}%`,
      height: `${el.height * 100}%`,
      transform: `translate(-50%, -50%) rotate(${el.rotation}deg)`,
      opacity: el.opacity,
      zIndex: isSelected ? 999 : el.zIndex + 1,
    };

    let innerContent: React.ReactNode = null;

    if (el.type === 'text' && el.text) {
      const t = el.text;
      const fontStyle: React.CSSProperties = {
        fontFamily: t.fontFamily,
        fontSize: `calc(${t.fontSize}px * 0.4)`,
        fontWeight: t.fontWeight,
        color: t.color,
        textAlign: t.textAlign as any,
        width: '100%', height: '100%',
        display: 'flex', alignItems: 'center',
        justifyContent: t.textAlign === 'left' ? 'flex-start' : t.textAlign === 'right' ? 'flex-end' : 'center',
        whiteSpace: 'nowrap', overflow: 'hidden',
        letterSpacing: t.letterSpacing ? `${t.letterSpacing}px` : undefined,
        textTransform: t.textTransform as any,
        backgroundColor: t.backgroundColor,
        padding: t.padding ? `${t.padding}px` : undefined,
        borderRadius: t.borderRadius ? `${t.borderRadius}px` : undefined,
        textShadow: t.textShadow,
      };
      if (t.strokeWidth && t.strokeColor) {
        (fontStyle as any).WebkitTextStroke = `${t.strokeWidth}px ${t.strokeColor}`;
      }
      if (t.gradientColors && t.gradientColors.length >= 2) {
        fontStyle.background = `linear-gradient(90deg, ${t.gradientColors.join(', ')})`;
        (fontStyle as any).WebkitBackgroundClip = 'text';
        (fontStyle as any).WebkitTextFillColor = 'transparent';
      }
      innerContent = <div style={fontStyle}>{t.content}</div>;
    } else if (el.type === 'shape' && el.shape) {
      const s = el.shape;
      const base: React.CSSProperties = { width: '100%', height: '100%', background: s.fill, border: s.stroke && s.strokeWidth ? `${s.strokeWidth}px solid ${s.stroke}` : 'none' };
      if (s.kind === 'rectangle') base.borderRadius = `${s.borderRadius || 0}px`;
      if (s.kind === 'circle') base.borderRadius = '50%';
      if (s.kind === 'triangle') base.clipPath = 'polygon(50% 0%, 0% 100%, 100% 100%)';
      if (s.kind === 'star') base.clipPath = 'polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)';
      if (s.kind === 'arrow') base.clipPath = 'polygon(0% 35%, 60% 35%, 60% 15%, 100% 50%, 60% 85%, 60% 65%, 0% 65%)';
      if (s.kind === 'line') { base.height = `${(s.strokeWidth || 4) * 0.4}px`; base.borderRadius = '2px'; }
      innerContent = <div style={base} />;
    } else if (el.type === 'icon' && el.icon) {
      const IconComp = (Lucide as any)[el.icon.name] || Lucide.HelpCircle;
      innerContent = <IconComp style={{ color: el.icon.color, width: '100%', height: '100%' }} />;
    } else if (el.type === 'image') {
      innerContent = (
        <div className="w-full h-full bg-zinc-800/80 border border-zinc-700 flex flex-col items-center justify-center text-zinc-500 rounded">
          <Lucide.Image className="w-4 h-4 opacity-40" />
          <span className="text-[7px] mt-0.5 uppercase tracking-wider opacity-40">Image</span>
        </div>
      );
    }

    // Resize handle positions
    const handles: { h: HandleType; style: React.CSSProperties }[] = [
      { h: 'tl', style: { top: -4, left: -4 } },
      { h: 'tc', style: { top: -4, left: 'calc(50% - 4px)' } },
      { h: 'tr', style: { top: -4, right: -4 } },
      { h: 'ml', style: { top: 'calc(50% - 4px)', left: -4 } },
      { h: 'mr', style: { top: 'calc(50% - 4px)', right: -4 } },
      { h: 'bl', style: { bottom: -4, left: -4 } },
      { h: 'bc', style: { bottom: -4, left: 'calc(50% - 4px)' } },
      { h: 'br', style: { bottom: -4, right: -4 } },
    ];

    const cursors: Record<HandleType, string> = {
      tl: 'nwse-resize', tc: 'ns-resize', tr: 'nesw-resize',
      ml: 'ew-resize', mr: 'ew-resize',
      bl: 'nesw-resize', bc: 'ns-resize', br: 'nwse-resize',
      rotate: 'crosshair', body: 'move',
    };

    return (
      <div
        key={el.id}
        style={outerStyle}
        onClick={(e) => { e.stopPropagation(); setSelectedElementId(el.id); }}
        onMouseDown={(e) => {
          if (isSelected) {
            e.stopPropagation();
            startDrag(e, 'body', el);
          }
        }}
        className={`group ${isSelected ? '' : 'cursor-pointer hover:ring-1 hover:ring-zinc-500'}`}
      >
        {/* Inner content */}
        <div className="w-full h-full" style={{ pointerEvents: 'none' }}>
          {innerContent}
        </div>

        {/* Selection overlay */}
        {isSelected && (
          <>
            {/* Blue border */}
            <div className="absolute inset-0 border-2 border-blue-500 pointer-events-none" />

            {/* Rotation handle line + circle above tc */}
            <div
              style={{
                position: 'absolute',
                top: -24,
                left: 'calc(50% - 0.5px)',
                width: 1,
                height: 20,
                background: 'rgba(59,130,246,0.7)',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: -34,
                left: 'calc(50% - 6px)',
                width: 12,
                height: 12,
                borderRadius: '50%',
                border: '2px solid #3b82f6',
                background: 'white',
                cursor: 'crosshair',
              }}
              onMouseDown={(e) => { e.stopPropagation(); startDrag(e, 'rotate', el); }}
            />

            {/* 8 resize handles */}
            {handles.map(({ h, style: hs }) => (
              <div
                key={h}
                style={{
                  position: 'absolute',
                  width: 8, height: 8,
                  background: 'white',
                  border: '1px solid #3b82f6',
                  cursor: cursors[h],
                  ...hs,
                }}
                onMouseDown={(e) => { e.stopPropagation(); startDrag(e, h, el); }}
              />
            ))}
          </>
        )}
      </div>
    );
  };

  // ── Properties Panel ──────────────────────────────────────────────────────
  const renderStyleProps = () => {
    if (!graphic || !selectedElement) return null;
    const el = selectedElement;
    const gid = graphic.id;
    const eid = el.id;

    return (
      <div className="flex flex-col gap-3 text-left">
        {/* Back to Layers */}
        <button
          onClick={() => setSelectedElementId(null)}
          className="flex items-center gap-1 text-[10px] text-blue-400 hover:text-blue-300 font-semibold transition-colors"
        >
          <Lucide.ChevronLeft className="w-3 h-3" />
          Layers
        </button>

        {/* Transform */}
        <div className="border-t border-zinc-800 pt-3">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold mb-2">Transform</p>
          <div className="grid grid-cols-2 gap-x-2 gap-y-2">
            {[
              { label: 'X', val: el.x * 100, key: 'x', min: 0, max: 100, fn: (v: number) => ({ x: v / 100 }) },
              { label: 'Y', val: el.y * 100, key: 'y', min: 0, max: 100, fn: (v: number) => ({ y: v / 100 }) },
              { label: 'W', val: el.width * 100, key: 'w', min: 1, max: 100, fn: (v: number) => ({ width: v / 100 }) },
              { label: 'H', val: el.height * 100, key: 'h', min: 1, max: 100, fn: (v: number) => ({ height: v / 100 }) },
            ].map(({ label, val, key, min, max, fn }) => (
              <div key={key} className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-500 w-3">{label}</span>
                <ScrubbableNumber value={Math.round(val * 10) / 10} onChange={(v) => updateElement(gid, eid, fn(v))} min={min} max={max} step={0.5} unit="%" />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-1.5 mt-2">
            <span className="text-[10px] text-zinc-500 w-8">Rot</span>
            <ScrubbableNumber value={el.rotation} onChange={(v) => updateElement(gid, eid, { rotation: v })} min={-180} max={180} step={1} unit="°" />
          </div>
          <div className="flex items-center gap-1.5 mt-2">
            <span className="text-[10px] text-zinc-500 w-8">Opacity</span>
            <ScrubbableNumber value={Math.round(el.opacity * 100)} onChange={(v) => updateElement(gid, eid, { opacity: v / 100 })} min={0} max={100} step={1} unit="%" />
          </div>
        </div>

        {/* TEXT specific */}
        {el.type === 'text' && el.text && (() => {
          const t = el.text!;
          const upd = (patch: Partial<typeof t>) => updateElement(gid, eid, { text: { ...t, ...patch } });
          return (
            <div className="border-t border-zinc-800 pt-3 flex flex-col gap-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">Text</p>

              {/* Content */}
              <textarea
                value={t.content}
                onChange={(e) => upd({ content: e.target.value })}
                className="w-full bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs rounded p-2 focus:outline-none focus:border-zinc-500 font-sans resize-none h-12"
              />

              {/* Font */}
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-zinc-500 uppercase tracking-wider">Font</span>
                <FontPicker value={t.fontFamily} onChange={(f) => upd({ fontFamily: f })} />
              </div>

              {/* Size + Color row */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-zinc-500">Size</span>
                  <ScrubbableNumber value={t.fontSize} onChange={(v) => upd({ fontSize: v })} min={8} max={200} step={1} unit="px" />
                </div>
                <ColorSwatch color={t.color} onChange={(c) => upd({ color: c })} label="Color" />
              </div>

              {/* Weight segmented */}
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-zinc-500 uppercase tracking-wider">Weight</span>
                <div className="flex border border-zinc-700 rounded overflow-hidden">
                  {[100, 300, 400, 700, 900].map((w) => (
                    <button
                      key={w}
                      onClick={() => upd({ fontWeight: w })}
                      className={`flex-1 py-1 text-[10px] transition-colors ${
                        t.fontWeight === w ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              {/* Letter Spacing */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-zinc-500">Spacing</span>
                <ScrubbableNumber value={t.letterSpacing ?? 0} onChange={(v) => upd({ letterSpacing: v })} min={-5} max={20} step={0.5} unit="px" />
              </div>

              {/* Uppercase toggle */}
              <Toggle label="UPPERCASE" value={t.textTransform === 'uppercase'} onChange={(v) => upd({ textTransform: v ? 'uppercase' : 'none' })} />

              {/* Background */}
              <div className="border-t border-zinc-800 pt-2">
                <Toggle
                  label="Background"
                  value={!!t.backgroundColor && t.backgroundColor !== 'transparent'}
                  onChange={(v) => upd({ backgroundColor: v ? 'rgba(0,0,0,0.5)' : 'transparent' })}
                />
                {t.backgroundColor && t.backgroundColor !== 'transparent' && (
                  <div className="mt-2 flex flex-col gap-2">
                    <ColorSwatch color={t.backgroundColor} onChange={(c) => upd({ backgroundColor: c })} label="BG Color" />
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-zinc-500">BG Radius</span>
                      <ScrubbableNumber value={t.borderRadius ?? 0} onChange={(v) => upd({ borderRadius: v })} min={0} max={50} step={1} unit="px" />
                    </div>
                  </div>
                )}
              </div>

              {/* Gradient */}
              <div className="border-t border-zinc-800 pt-2">
                <Toggle
                  label="Gradient Text"
                  value={!!(t.gradientColors && t.gradientColors.length >= 2)}
                  onChange={(v) => upd({ gradientColors: v ? ['#ff6b6b', '#4ecdc4'] : undefined })}
                />
                {t.gradientColors && t.gradientColors.length >= 2 && (
                  <div className="mt-2 flex gap-3">
                    <ColorSwatch color={t.gradientColors[0]} onChange={(c) => upd({ gradientColors: [c, t.gradientColors![1]] })} label="From" />
                    <ColorSwatch color={t.gradientColors[1]} onChange={(c) => upd({ gradientColors: [t.gradientColors![0], c] })} label="To" />
                  </div>
                )}
              </div>

              {/* Stroke */}
              <div className="border-t border-zinc-800 pt-2">
                <Toggle
                  label="Text Stroke"
                  value={!!(t.strokeWidth && t.strokeWidth > 0)}
                  onChange={(v) => upd({ strokeWidth: v ? 2 : 0, strokeColor: t.strokeColor || '#000000' })}
                />
                {t.strokeWidth && t.strokeWidth > 0 ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <ColorSwatch color={t.strokeColor || '#000000'} onChange={(c) => upd({ strokeColor: c })} label="Stroke Color" />
                    <SliderRow label="Width" value={t.strokeWidth} min={0} max={10} step={0.5} onChange={(v) => upd({ strokeWidth: v })} displayVal={`${t.strokeWidth}px`} />
                  </div>
                ) : null}
              </div>

              {/* Text Shadow */}
              <div className="border-t border-zinc-800 pt-2">
                <Toggle
                  label="Text Shadow"
                  value={!!t.textShadow}
                  onChange={(v) => upd({ textShadow: v ? '2px 2px 4px rgba(0,0,0,0.8)' : undefined })}
                />
              </div>
            </div>
          );
        })()}

        {/* SHAPE specific */}
        {el.type === 'shape' && el.shape && (() => {
          const s = el.shape!;
          const upd = (patch: Partial<typeof s>) => updateElement(gid, eid, { shape: { ...s, ...patch } });
          return (
            <div className="border-t border-zinc-800 pt-3 flex flex-col gap-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">Shape</p>

              {/* Kind grid */}
              <div className="grid grid-cols-3 gap-1.5">
                {SHAPE_KINDS.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    onClick={() => upd({ kind: value as any })}
                    className={`flex flex-col items-center gap-1 py-2 rounded border text-[10px] transition-all ${
                      s.kind === value
                        ? 'border-blue-500 bg-blue-900/20 text-blue-200'
                        : 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2">
                <ColorSwatch color={s.fill} onChange={(c) => upd({ fill: c })} label="Fill" />
                <ColorSwatch color={s.stroke || '#ffffff'} onChange={(c) => upd({ stroke: c })} label="Stroke" />
              </div>

              <SliderRow label="Stroke Width" value={s.strokeWidth ?? 0} min={0} max={20} step={1} onChange={(v) => upd({ strokeWidth: v })} displayVal={`${s.strokeWidth ?? 0}px`} />

              {s.kind === 'rectangle' && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-zinc-500">Radius</span>
                  <ScrubbableNumber value={s.borderRadius ?? 0} onChange={(v) => upd({ borderRadius: v })} min={0} max={100} step={1} unit="px" />
                </div>
              )}
            </div>
          );
        })()}

        {/* ICON specific */}
        {el.type === 'icon' && el.icon && (() => {
          const ic = el.icon!;
          const upd = (patch: Partial<typeof ic>) => updateElement(gid, eid, { icon: { ...ic, ...patch } });
          const filtered = LUCIDE_ICON_NAMES.filter((n) =>
            !iconSearch || n.toLowerCase().includes(iconSearch.toLowerCase())
          );
          return (
            <div className="border-t border-zinc-800 pt-3 flex flex-col gap-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">Icon</p>

              {/* Search */}
              <div className="relative">
                <Lucide.Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-zinc-500" />
                <input
                  type="text"
                  value={iconSearch}
                  onChange={(e) => setIconSearch(e.target.value)}
                  placeholder="Search icons..."
                  className="w-full bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs rounded pl-6 pr-2 py-1.5 focus:outline-none focus:border-zinc-500"
                />
              </div>

              {/* Icon grid */}
              <div className="grid grid-cols-5 gap-1 max-h-28 overflow-y-auto scrollbar-thin">
                {filtered.map((name) => {
                  const IconComp = (Lucide as any)[name] || Lucide.HelpCircle;
                  return (
                    <button
                      key={name}
                      title={name}
                      onClick={() => upd({ name })}
                      className={`p-1.5 rounded flex items-center justify-center transition-all ${
                        ic.name === name
                          ? 'bg-blue-600 text-white'
                          : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      <IconComp className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2">
                <ColorSwatch color={ic.color} onChange={(c) => upd({ color: c })} label="Color" />
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-zinc-500">Size</span>
                  <ScrubbableNumber value={ic.size} onChange={(v) => upd({ size: v })} min={8} max={200} step={2} unit="px" />
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    );
  };

  const renderAnimationProps = () => {
    if (!graphic || !selectedElement) return null;
    const el = selectedElement;
    const gid = graphic.id;
    const eid = el.id;

    const entry = el.entryAnimation;
    const loop = el.loopAnimation;
    const exit = el.exitAnimation;

    return (
      <div className="flex flex-col gap-4 text-left">
        {/* Back to Layers */}
        <button
          onClick={() => setSelectedElementId(null)}
          className="flex items-center gap-1 text-[10px] text-blue-400 hover:text-blue-300 font-semibold"
        >
          <Lucide.ChevronLeft className="w-3 h-3" />
          Layers
        </button>

        {/* ENTRY */}
        <div>
          <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold mb-2">Entry</p>
          <div className="grid grid-cols-3 gap-1.5">
            {ENTRY_PRESETS.map(({ preset, label, icon: Icon }) => {
              const isActive = entry?.preset === preset;
              return (
                <button
                  key={preset}
                  onClick={() =>
                    updateElement(gid, eid, {
                      entryAnimation: {
                        preset,
                        duration: entry?.duration ?? 0.5,
                        delay: entry?.delay ?? 0,
                      },
                    })
                  }
                  className={`flex flex-col items-center gap-1 py-1.5 rounded border text-[9px] transition-all ${
                    isActive
                      ? 'border-blue-500 bg-blue-900/20 text-blue-200'
                      : 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {label}
                </button>
              );
            })}
          </div>
          {entry && (
            <div className="mt-3 flex flex-col gap-2">
              <SliderRow label="Duration" value={entry.duration ?? 0.5} min={0.1} max={3} step={0.1} onChange={(v) => updateElement(gid, eid, { entryAnimation: { ...entry, duration: v } })} displayVal={`${(entry.duration ?? 0.5).toFixed(1)}s`} />
              <SliderRow label="Delay" value={entry.delay ?? 0} min={0} max={2} step={0.1} onChange={(v) => updateElement(gid, eid, { entryAnimation: { ...entry, delay: v } })} displayVal={`${(entry.delay ?? 0).toFixed(1)}s`} />
            </div>
          )}
        </div>

        {/* LOOP */}
        <div className="border-t border-zinc-800 pt-3">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold mb-2">Loop</p>
          <div className="grid grid-cols-3 gap-1.5">
            {LOOP_PRESETS.map(({ preset, label, icon: Icon }) => {
              const isActive = loop?.preset === preset || (!loop && preset === 'none');
              return (
                <button
                  key={preset}
                  onClick={() =>
                    updateElement(gid, eid, {
                      loopAnimation: preset === 'none'
                        ? undefined
                        : { preset, duration: loop?.duration ?? 1.5 },
                    })
                  }
                  className={`flex flex-col items-center gap-1 py-1.5 rounded border text-[9px] transition-all ${
                    isActive
                      ? 'border-blue-500 bg-blue-900/20 text-blue-200'
                      : 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {label}
                </button>
              );
            })}
          </div>
          {loop && (
            <div className="mt-3">
              <SliderRow label="Duration" value={loop.duration ?? 1.5} min={0.2} max={5} step={0.1} onChange={(v) => updateElement(gid, eid, { loopAnimation: { ...loop, duration: v } })} displayVal={`${(loop.duration ?? 1.5).toFixed(1)}s`} />
            </div>
          )}
        </div>

        {/* EXIT */}
        <div className="border-t border-zinc-800 pt-3">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold mb-2">Exit</p>
          <div className="grid grid-cols-3 gap-1.5">
            {ENTRY_PRESETS.map(({ preset, label, icon: Icon }) => {
              const isActive = exit?.preset === preset;
              return (
                <button
                  key={preset}
                  onClick={() =>
                    updateElement(gid, eid, {
                      exitAnimation: {
                        preset,
                        duration: exit?.duration ?? 0.4,
                        delay: exit?.delay ?? 0,
                      },
                    })
                  }
                  className={`flex flex-col items-center gap-1 py-1.5 rounded border text-[9px] transition-all ${
                    isActive
                      ? 'border-blue-500 bg-blue-900/20 text-blue-200'
                      : 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {label}
                </button>
              );
            })}
          </div>
          {exit && (
            <div className="mt-3 flex flex-col gap-2">
              <SliderRow label="Duration" value={exit.duration ?? 0.4} min={0.1} max={3} step={0.1} onChange={(v) => updateElement(gid, eid, { exitAnimation: { ...exit, duration: v } })} displayVal={`${(exit.duration ?? 0.4).toFixed(1)}s`} />
              <SliderRow label="Delay" value={exit.delay ?? 0} min={0} max={2} step={0.1} onChange={(v) => updateElement(gid, eid, { exitAnimation: { ...exit, delay: v } })} displayVal={`${(exit.delay ?? 0).toFixed(1)}s`} />
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── Layers sidebar ────────────────────────────────────────────────────────
  const renderLayersSidebar = () => {
    if (!graphic) return null;
    return (
      <div className="flex flex-col h-full">
        <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold mb-2 shrink-0">Layers</p>
        <div className="flex-1 overflow-y-auto flex flex-col gap-1 scrollbar-thin min-h-0">
          {graphic.elements.length === 0 && (
            <div className="flex-1 flex items-center justify-center text-center text-[10px] text-zinc-600 p-2 border border-dashed border-zinc-800 rounded">
              No elements
            </div>
          )}
          {sortedElements.map((el) => {
            const isSelected = el.id === selectedElementId;
            const isHidden = hiddenElements.has(el.id);
            let icon = <Lucide.HelpCircle className="w-3 h-3" />;
            let name = 'Layer';
            if (el.type === 'text') { icon = <Lucide.Type className="w-3 h-3" />; name = el.text?.content?.substring(0, 12) || 'Text'; }
            if (el.type === 'shape') { icon = <Lucide.Square className="w-3 h-3" />; name = `Shape`; }
            if (el.type === 'icon') { icon = <Lucide.Smile className="w-3 h-3" />; name = el.icon?.name || 'Icon'; }
            if (el.type === 'image') { icon = <Lucide.Image className="w-3 h-3" />; name = 'Image'; }
            return (
              <div
                key={el.id}
                onClick={() => setSelectedElementId(el.id)}
                className={`flex items-center gap-1.5 px-1.5 py-1 rounded cursor-pointer transition-colors h-10 shrink-0 ${
                  isSelected ? 'bg-blue-900/30 border border-blue-600/50' : 'border border-transparent hover:bg-zinc-800'
                }`}
              >
                {/* Drag handle */}
                <Lucide.GripVertical className="w-3 h-3 text-zinc-600 shrink-0" />
                {/* Type icon */}
                <span className={`${isSelected ? 'text-blue-400' : 'text-zinc-500'} shrink-0`}>{icon}</span>
                {/* Name */}
                <span className={`text-[10px] flex-1 truncate ${isSelected ? 'text-zinc-100' : 'text-zinc-400'}`}>{name}</span>
                {/* Eye toggle */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setHiddenElements((prev) => {
                      const next = new Set(prev);
                      if (next.has(el.id)) next.delete(el.id);
                      else next.add(el.id);
                      return next;
                    });
                  }}
                  className="p-0.5 rounded text-zinc-600 hover:text-zinc-300 transition-colors shrink-0"
                >
                  {isHidden ? <Lucide.EyeOff className="w-3 h-3" /> : <Lucide.Eye className="w-3 h-3" />}
                </button>
              </div>
            );
          })}
        </div>
        {/* Add buttons */}
        <div className="flex gap-1 mt-2 shrink-0">
          <button onClick={handleAddText} title="Add Text" className="flex-1 flex items-center justify-center py-1.5 rounded bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 transition-colors text-[10px] gap-1">
            <Lucide.Type className="w-3 h-3" />
            <span className="hidden sm:inline">Text</span>
          </button>
          <button onClick={handleAddShape} title="Add Shape" className="flex-1 flex items-center justify-center py-1.5 rounded bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 transition-colors text-[10px] gap-1">
            <Lucide.Square className="w-3 h-3" />
            <span className="hidden sm:inline">Shape</span>
          </button>
          <button onClick={handleAddIcon} title="Add Icon" className="flex-1 flex items-center justify-center py-1.5 rounded bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 transition-colors text-[10px] gap-1">
            <Lucide.Smile className="w-3 h-3" />
            <span className="hidden sm:inline">Icon</span>
          </button>
        </div>
      </div>
    );
  };

  // ── No graphic ────────────────────────────────────────────────────────────
  if (!graphic) {
    return (
      <div className="w-full h-full bg-zinc-900 flex items-center justify-center text-zinc-500">
        <div className="text-center">
          <Lucide.Layout className="w-8 h-8 mx-auto mb-2 opacity-30" />
          <p className="text-xs">No graphic selected</p>
        </div>
      </div>
    );
  }

  const showPropsPanel = !!selectedElement;

  // ── Main render ───────────────────────────────────────────────────────────
  return (
    <div className="w-full h-full flex flex-col bg-zinc-900 text-zinc-200 overflow-hidden">

      {/* ── Top Toolbar (32px) ───────────────────────────────────────────── */}
      <div className="h-8 shrink-0 border-b border-zinc-800 bg-zinc-950 px-2 flex items-center gap-2">
        {/* Back */}
        {onBackToInspector && (
          <button
            onClick={onBackToInspector}
            className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 text-[10px] font-semibold transition-colors shrink-0"
          >
            <Lucide.ArrowLeft className="w-3 h-3" />
            Inspector
          </button>
        )}

        {/* Graphic name */}
        <input
          type="text"
          value={graphic.name}
          onChange={(e) => {
            const newName = e.target.value;
            useMotionGraphicStore.setState((state) => ({
              graphics: { ...state.graphics, [graphic.id]: { ...graphic, name: newName } },
            }));
            useTimelineStore.getState().updateClipProperty(graphic.id, 'name', newName);
          }}
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[11px] font-semibold text-zinc-200 truncate"
          placeholder="Graphic name…"
        />

        {/* Preview mode toggle */}
        <div className="flex items-center border border-zinc-700 rounded overflow-hidden shrink-0">
          {(['static', 'live'] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setPreviewMode(mode)}
              className={`flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                previewMode === mode ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
              }`}
            >
              {mode === 'live' ? <Lucide.Play className="w-2.5 h-2.5" /> : <Lucide.Square className="w-2.5 h-2.5" />}
              {mode === 'live' ? 'Live' : 'Static'}
            </button>
          ))}
        </div>

        {/* Templates */}
        <button
          onClick={() => openTemplatePicker(true)}
          title="Browse Templates"
          className="p-1 rounded bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 transition-colors shrink-0"
        >
          <Lucide.Layout className="w-3 h-3" />
        </button>
      </div>

      {/* ── Body: Layers + Canvas + Properties ──────────────────────────── */}
      <div className="flex-1 flex min-h-0 overflow-hidden">

        {/* Left sidebar: Layers (hidden when element selected and panel is narrow) */}
        {!showPropsPanel && (
          <div className="w-20 shrink-0 border-r border-zinc-800 bg-zinc-900 p-1.5 flex flex-col overflow-hidden">
            {renderLayersSidebar()}
          </div>
        )}

        {/* Center: Canvas */}
        <div
          className="flex-1 bg-[#0a0a0a] flex items-center justify-center p-2 relative min-w-0"
          onClick={() => setSelectedElementId(null)}
        >
          <div
            ref={canvasRef}
            className="relative bg-zinc-950 border border-zinc-800 shadow-lg overflow-hidden"
            style={{
              aspectRatio: '16/9',
              width: '100%',
              maxWidth: '100%',
              backgroundImage:
                'linear-gradient(to right,rgba(255,255,255,0.02)1px,transparent 1px),linear-gradient(to bottom,rgba(255,255,255,0.02)1px,transparent 1px)',
              backgroundSize: '12px 12px',
            }}
          >
            {graphic.elements.map((el) => renderCanvasElement(el))}
          </div>
        </div>

        {/* Right panel: Properties when element is selected */}
        {showPropsPanel && (
          <div className="w-[180px] shrink-0 border-l border-zinc-800 bg-zinc-900 flex flex-col overflow-hidden">
            {/* Style / Animation tabs */}
            <div className="flex border-b border-zinc-800 shrink-0">
              {(['style', 'animation'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setPropTab(tab)}
                  className={`flex-1 py-1.5 text-[10px] font-semibold uppercase tracking-wider transition-colors ${
                    propTab === tab
                      ? 'text-blue-400 border-b-2 border-blue-500'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* Tab content */}
            <div className="flex-1 overflow-y-auto p-2 scrollbar-thin">
              {propTab === 'style' ? renderStyleProps() : renderAnimationProps()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
