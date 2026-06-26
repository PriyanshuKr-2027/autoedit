import React from 'react';
import { TITLE_TEMPLATES, TitleTemplate } from '../utils/titleTemplates';
import TextAnimations from './TextAnimations';

interface TitleTemplatesPickerProps {
  onSelectTemplate: (template: TitleTemplate) => void;
  selectedTemplateId?: string;
}

export default function TitleTemplatesPicker({ onSelectTemplate, selectedTemplateId }: TitleTemplatesPickerProps) {
  const categories = [
    { id: 'tiktok', name: 'TikTok Presets' },
    { id: 'youtube', name: 'YouTube Presets' },
    { id: 'cinematic', name: 'Cinematic Presets' },
    { id: 'minimal', name: 'Minimal & Luxury' },
    { id: 'retro', name: 'Retro & Vintage' },
    { id: 'special', name: 'Special Effects' },
  ];

  return (
    <div className="flex flex-col gap-3 bg-zinc-950 p-2.5 rounded-lg border border-zinc-800/80 my-2">
      {categories.map((cat) => {
        // Group 'luxury' and 'minimal' together under Minimal & Luxury
        const templates = TITLE_TEMPLATES.filter((t) => {
          if (cat.id === 'minimal') {
            return t.category === 'minimal' || t.category === 'luxury';
          }
          return t.category === cat.id;
        });

        if (templates.length === 0) return null;

        return (
          <div key={cat.id} className="flex flex-col gap-1">
            <span className="text-[9px] uppercase font-bold text-zinc-500 tracking-wider">
              {cat.name}
            </span>
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent">
              {templates.map((tpl) => {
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
                  <button
                    key={tpl.id}
                    onClick={() => onSelectTemplate(tpl)}
                    className={`flex-shrink-0 w-[120px] h-[68px] rounded relative flex items-center justify-center overflow-hidden border transition-all ${
                      selectedTemplateId === tpl.id
                        ? 'border-blue-500 bg-zinc-900 shadow-md shadow-blue-500/10'
                        : 'border-zinc-850 bg-zinc-900/40 hover:border-zinc-700'
                    }`}
                  >
                    {/* Visual Preview */}
                    <div className="absolute inset-0 flex items-center justify-center p-1 pointer-events-none scale-[0.85]">
                      <TextAnimations
                        text={tpl.preview}
                        style={textStyle as any}
                        animation={tpl.animation}
                        currentTime={0.8}
                        startTime={0}
                        endTime={4}
                        isPlaying={false}
                        previewScale={0.3} // nicely scaled down preview
                      />
                    </div>
                    {/* Bottom label */}
                    <div className="absolute bottom-0 inset-x-0 bg-black/70 py-0.5 px-1 text-center backdrop-blur-[0.5px] border-t border-zinc-850">
                      <span className="text-[9px] font-medium text-zinc-300 truncate block">
                        {tpl.name}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
