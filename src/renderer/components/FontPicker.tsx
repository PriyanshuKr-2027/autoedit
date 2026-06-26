import React, { useState, useEffect, useRef } from 'react';
import { Search, Upload, Loader2 } from 'lucide-react';

interface FontItem {
  family: string;
  category: string; // 'sans-serif' | 'serif' | 'display' | 'handwriting' | 'monospace' | 'custom'
  tabCategory: 'Trending' | 'Modern' | 'Display' | 'Handwriting' | 'Retro';
  weights: number[];
  isGoogle?: boolean;
  isCustom?: boolean;
  files?: Record<string, string>;
}

interface FontPickerProps {
  value: string;
  onChange: (family: string) => void;
  onWeightChange?: (weight: string | number) => void;
  currentWeight?: string | number;
  textContent?: string;
}

const BUNDLED_FONTS: FontItem[] = [
  { family: 'Montserrat', tabCategory: 'Trending', category: 'sans-serif', weights: [400, 700, 900] },
  { family: 'TikTok Sans', tabCategory: 'Trending', category: 'sans-serif', weights: [400, 700] },
  { family: 'Anton', tabCategory: 'Trending', category: 'display', weights: [400] },
  { family: 'Bebas Neue', tabCategory: 'Trending', category: 'display', weights: [400] },
  { family: 'Impact', tabCategory: 'Trending', category: 'display', weights: [400] },
  
  { family: 'Inter', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 600, 700, 900] },
  { family: 'DM Sans', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 500, 700] },
  { family: 'Plus Jakarta Sans', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 600, 800] },
  { family: 'Geist', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 600, 700] },
  { family: 'Space Grotesk', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 600, 700] },

  { family: 'Playfair Display', tabCategory: 'Display', category: 'serif', weights: [400, 700, 900] },
  { family: 'DM Serif Display', tabCategory: 'Display', category: 'serif', weights: [400] },
  { family: 'Cormorant Garamond', tabCategory: 'Display', category: 'serif', weights: [400, 600, 700] },
  { family: 'Fraunces', tabCategory: 'Display', category: 'serif', weights: [400, 700] },

  { family: 'Oswald', tabCategory: 'Display', category: 'sans-serif', weights: [400, 600, 700] },
  { family: 'Barlow Condensed', tabCategory: 'Display', category: 'sans-serif', weights: [400, 700] },
  { family: 'Black Han Sans', tabCategory: 'Display', category: 'sans-serif', weights: [400] },
  { family: 'Archivo Black', tabCategory: 'Display', category: 'sans-serif', weights: [400] },
  { family: 'Syne', tabCategory: 'Display', category: 'sans-serif', weights: [700, 800] },

  { family: 'Nunito', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 700, 900] },
  { family: 'Poppins', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 600, 700, 800] },
  { family: 'Fredoka One', tabCategory: 'Modern', category: 'display', weights: [400] },
  { family: 'Righteous', tabCategory: 'Retro', category: 'display', weights: [400] },
  { family: 'Pacifico', tabCategory: 'Handwriting', category: 'handwriting', weights: [400] },

  { family: 'Caveat', tabCategory: 'Handwriting', category: 'handwriting', weights: [400, 700] },
  { family: 'Dancing Script', tabCategory: 'Handwriting', category: 'handwriting', weights: [400, 700] },
  { family: 'Sacramento', tabCategory: 'Handwriting', category: 'handwriting', weights: [400] },
  { family: 'Kalam', tabCategory: 'Handwriting', category: 'handwriting', weights: [400, 700] },

  { family: 'Orbitron', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 700, 900] },
  { family: 'Exo 2', tabCategory: 'Modern', category: 'sans-serif', weights: [400, 700] },
  { family: 'Russo One', tabCategory: 'Display', category: 'display', weights: [400] },
  { family: 'Teko', tabCategory: 'Display', category: 'sans-serif', weights: [400, 600] },

  { family: 'Raleway', tabCategory: 'Modern', category: 'sans-serif', weights: [100, 400, 700, 900] },
  { family: 'Josefin Sans', tabCategory: 'Modern', category: 'sans-serif', weights: [100, 400, 700] },
  { family: 'Cinzel', tabCategory: 'Display', category: 'serif', weights: [400, 700] },
  { family: 'Abril Fatface', tabCategory: 'Display', category: 'serif', weights: [400] },

  { family: 'Boogaloo', tabCategory: 'Retro', category: 'display', weights: [400] },
  { family: 'Lobster', tabCategory: 'Retro', category: 'display', weights: [400] },
  { family: 'Leckerli One', tabCategory: 'Retro', category: 'handwriting', weights: [400] },
];

const getCategoryLabel = (category: string) => {
  if (!category) return 'Sans';
  const c = category.toLowerCase();
  if (c.includes('sans')) return 'Sans';
  if (c.includes('serif')) return 'Serif';
  if (c.includes('display')) return 'Display';
  if (c.includes('handwriting')) return 'Handwriting';
  if (c.includes('mono')) return 'Mono';
  if (c.includes('custom')) return 'Custom';
  return category;
};

export default function FontPicker({
  value,
  onChange,
  onWeightChange,
  currentWeight = '400',
  textContent = '',
}: FontPickerProps) {
  // Avoid unused variable warnings
  void onWeightChange;
  void currentWeight;
  void textContent;

  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'All' | 'Trending' | 'Modern' | 'Display' | 'Handwriting' | 'Retro' | 'Custom'>('All');
  const [customFonts, setCustomFonts] = useState<{ family: string; filePath: string }[]>([]);
  const [googleResults, setGoogleResults] = useState<FontItem[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  const [isDownloading, setIsDownloading] = useState<string | null>(null);
  const [isSearchingGoogle, setIsSearchingGoogle] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Load recents and custom fonts on mount
  useEffect(() => {
    const savedRecents = localStorage.getItem('recentFonts');
    if (savedRecents) {
      try {
        setRecents(JSON.parse(savedRecents));
      } catch (e) {}
    }

    const loadCustomFonts = async () => {
      try {
        if (!window.api) return;
        const saved = await window.api.fontsListDownloaded();
        const custom = saved.filter((f: any) => f.isCustom);
        setCustomFonts(custom);
      } catch (err) {
        console.error('Failed to load custom fonts:', err);
      }
    };
    loadCustomFonts();
  }, []);

  // Debounced search to Google Fonts
  useEffect(() => {
    if (!search.trim()) {
      setGoogleResults([]);
      return;
    }

    setIsSearchingGoogle(true);
    const delay = setTimeout(async () => {
      try {
        const results = await window.api.fontsSearch(search);
        const mapped = results.map((item: any) => {
          const isBundled = BUNDLED_FONTS.some((bf) => bf.family.toLowerCase() === item.family.toLowerCase());
          if (isBundled) return null;

          const weights = item.variants
            .map((v: string) => {
              if (v === 'regular' || v === 'italic') return 400;
              const match = v.match(/\d+/);
              return match ? parseInt(match[0], 10) : null;
            })
            .filter((w: any): w is number => w !== null);

          const uniqueWeights = Array.from(new Set(weights)).sort((a: number, b: number) => a - b);

          let tabCat: any = 'Modern';
          if (item.category === 'handwriting') tabCat = 'Handwriting';
          else if (item.category === 'serif') tabCat = 'Display';

          return {
            family: item.family,
            category: item.category,
            tabCategory: tabCat,
            weights: uniqueWeights.length > 0 ? uniqueWeights : [400],
            isGoogle: true,
            files: item.files,
          };
        }).filter(Boolean) as FontItem[];

        // Dynamically inject stylesheet links for Google Font previews
        mapped.forEach((font) => {
          const linkId = `google-font-preview-${font.family.replace(/\s+/g, '-').toLowerCase()}`;
          if (!document.getElementById(linkId)) {
            const link = document.createElement('link');
            link.id = linkId;
            link.rel = 'stylesheet';
            link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font.family)}:wght@400;700;900&display=swap`;
            document.head.appendChild(link);
          }
        });

        setGoogleResults(mapped);
      } catch (err) {
        console.error('Error searching Google Fonts:', err);
      } finally {
        setIsSearchingGoogle(false);
      }
    }, 400);

    return () => clearTimeout(delay);
  }, [search]);

  // Handle font selection
  const handleSelectFont = async (font: FontItem) => {
    let finalFamily = font.family;

    if (font.isGoogle) {
      setIsDownloading(font.family);
      try {
        const variant = font.weights.includes(400) ? 'regular' : String(font.weights[0]);
        const localPath = await window.api.fontsDownload({ family: font.family, variant });
        
        const styleId = `font-inject-${font.family.replace(/\s+/g, '-').toLowerCase()}`;
        if (!document.getElementById(styleId)) {
          const style = document.createElement('style');
          style.id = styleId;
          style.textContent = `@font-face { font-family: '${font.family}'; src: url('clipai-fonts://${encodeURIComponent(localPath.replace(/\\/g, '/'))}'); }`;
          document.head.appendChild(style);
        }
      } catch (err) {
        console.error('Failed to download Google Font:', err);
      } finally {
        setIsDownloading(null);
      }
    }

    // Apply selection
    onChange(finalFamily);

    // Track in recents (max 3 items)
    const updated = [finalFamily, ...recents.filter((f) => f !== finalFamily)].slice(0, 3);
    setRecents(updated);
    localStorage.setItem('recentFonts', JSON.stringify(updated));
  };

  const handleImportCustom = async () => {
    try {
      const imported = await window.api.fontsImportCustom();
      if (imported && imported.length > 0) {
        setCustomFonts((prev) => [...prev, ...imported]);
        imported.forEach((font: any) => {
          const id = `font-inject-${font.family.replace(/\s+/g, '-').toLowerCase()}`;
          if (!document.getElementById(id)) {
            const style = document.createElement('style');
            style.id = id;
            style.textContent = `@font-face { font-family: '${font.family}'; src: url('clipai-fonts://${encodeURIComponent(font.filePath.replace(/\\/g, '/'))}'); }`;
            document.head.appendChild(style);
          }
        });
      }
    } catch (err) {
      console.error('Failed to import custom font:', err);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    const fontFiles = files.filter(f => /\.(ttf|otf|woff2|woff)$/i.test(f.name));
    if (fontFiles.length === 0) return;
    await handleImportCustom();
  };

  // Compile combined list
  const allFontsList: FontItem[] = [
    ...customFonts.map((cf) => ({
      family: cf.family,
      category: 'custom',
      tabCategory: 'Modern' as const,
      weights: [400],
      isCustom: true,
    })),
    ...BUNDLED_FONTS,
    ...googleResults,
  ];

  // Filter fonts
  const filteredFonts = allFontsList.filter((font) => {
    if (search.trim()) {
      return font.family.toLowerCase().includes(search.toLowerCase());
    }
    if (activeTab === 'All') return true;
    if (activeTab === 'Custom') return font.isCustom;
    return font.tabCategory === activeTab;
  });

  const rowHeight = 48;
  const containerHeight = 320;
  const showRecents = !search.trim() && activeTab === 'All' && recents.length > 0;
  const recentSectionHeight = showRecents ? (24 + Math.min(3, recents.length) * rowHeight) : 0;
  
  const totalHeight = filteredFonts.length * rowHeight + recentSectionHeight;
  
  const virtualScrollTop = Math.max(0, scrollTop - recentSectionHeight);
  const startIndex = Math.max(0, Math.floor(virtualScrollTop / rowHeight) - 2);
  const endIndex = Math.min(filteredFonts.length, Math.ceil((virtualScrollTop + containerHeight) / rowHeight) + 2);
  
  const visibleFonts = filteredFonts.slice(startIndex, endIndex);
  const offsetY = startIndex * rowHeight + recentSectionHeight;

  return (
    <div ref={dropdownRef} className="relative w-full">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex justify-between items-center bg-zinc-800 border border-zinc-700 rounded h-[36px] px-3 focus:outline-none text-[14px] text-zinc-100 transition-all cursor-pointer font-medium"
        style={{ fontFamily: value }}
      >
        <span className="truncate">{value}</span>
        <span className="text-zinc-400 text-xs ml-2 flex-shrink-0">▼</span>
      </button>

      {isOpen && (
        <div className="absolute left-0 top-full mt-1.5 w-[280px] bg-zinc-950 border border-zinc-800 rounded shadow-2xl z-50 flex flex-col max-h-[400px] overflow-hidden">
          
          {/* Header Search */}
          <div className="p-2 border-b border-zinc-900 bg-zinc-950 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setScrollTop(0);
              }}
              placeholder="Search fonts..."
              className="w-full bg-zinc-900 text-zinc-200 text-xs focus:outline-none placeholder-zinc-500 font-sans px-2.5 py-1.5 rounded border border-zinc-850 focus:border-zinc-700"
              autoFocus
            />
            {isSearchingGoogle && <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin shrink-0" />}
          </div>

          {/* Filter Chips */}
          {!search.trim() && (
            <div className="flex gap-1.5 p-2 overflow-x-auto scrollbar-none border-b border-zinc-900 bg-zinc-950 select-none">
              {(['All', 'Trending', 'Modern', 'Display', 'Handwriting', 'Retro', 'Custom'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveTab(tab);
                    setScrollTop(0);
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-sans font-semibold shrink-0 transition-all ${
                    activeTab === tab ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-300'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}

          {/* Scrollable Container with virtualization */}
          <div 
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            className="flex-1 overflow-y-auto scrollbar-thin relative bg-zinc-950"
            style={{ height: containerHeight }}
          >
            <div style={{ height: totalHeight, width: '100%', position: 'relative' }}>
              
              {/* Recents Section at the top */}
              {showRecents && (
                <div 
                  style={{ position: 'absolute', top: 0, left: 0, right: 0, height: recentSectionHeight }} 
                  className="flex flex-col border-b border-zinc-900 mb-1"
                >
                  <div className="px-3 py-1.5 text-zinc-500 text-xs font-sans font-semibold">
                    Recent
                  </div>
                  {recents.slice(0, 3).map((recentFamily) => {
                    const fontMatch = allFontsList.find((f) => f.family === recentFamily) || {
                      family: recentFamily,
                      category: 'sans-serif',
                      tabCategory: 'Modern' as const,
                      weights: [400],
                    };
                    const isSelected = value === recentFamily;
                    return (
                      <div
                        key={`recent-${recentFamily}`}
                        onClick={() => handleSelectFont(fontMatch)}
                        className={`h-[48px] px-3 flex justify-between items-center group transition-colors cursor-pointer select-none hover:bg-zinc-755 ${
                          isSelected ? 'bg-blue-900/30 border-l-4 border-blue-500' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 h-full">
                          {isDownloading === fontMatch.family && (
                            <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin shrink-0" />
                          )}
                          <span className="text-[15px] text-zinc-200 truncate" style={{ fontFamily: recentFamily }}>
                            {recentFamily}
                          </span>
                        </div>
                        
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="text-[12px] text-zinc-400" style={{ fontFamily: recentFamily }}>
                            ABCDE
                          </span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-700 text-zinc-400 font-sans uppercase">
                            {getCategoryLabel(fontMatch.category)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Virtualized font items */}
              <div 
                style={{ 
                  transform: `translateY(${offsetY}px)`, 
                  position: 'absolute', 
                  left: 0, 
                  right: 0, 
                  top: 0 
                }}
              >
                {filteredFonts.length === 0 ? (
                  <div className="px-3 py-8 text-center text-xs text-zinc-500 font-sans">
                    No fonts found
                  </div>
                ) : (
                  visibleFonts.map((font) => {
                    const isSelected = value === font.family;
                    return (
                      <div
                        key={font.family}
                        onClick={() => handleSelectFont(font)}
                        className={`h-[48px] px-3 flex justify-between items-center transition-colors group select-none hover:bg-zinc-755 cursor-pointer ${
                          isSelected ? 'bg-blue-900/30 border-l-4 border-blue-500' : ''
                        }`}
                      >
                        <div className="flex-1 flex items-center gap-2 min-w-0 h-full">
                          {isDownloading === font.family && (
                            <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin shrink-0" />
                          )}
                          <span 
                            className="text-[15px] text-zinc-200 truncate" 
                            style={{ fontFamily: font.family }}
                          >
                            {font.family}
                          </span>
                          
                          {font.isGoogle && (
                            <span className="text-[9px] px-1.5 py-0.5 bg-zinc-800 text-zinc-400 rounded shrink-0 font-sans border border-zinc-700">
                              GF
                            </span>
                          )}
                          {font.isCustom && (
                            <span className="text-[9px] px-1.5 py-0.5 bg-teal-950/60 border border-teal-900/80 text-teal-300 rounded shrink-0 font-sans">
                              Custom
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="text-[12px] text-zinc-400" style={{ fontFamily: font.family }}>
                            ABCDE
                          </span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-700 text-zinc-400 font-sans uppercase">
                            {getCategoryLabel(font.category)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Import option under Custom tab */}
          {activeTab === 'Custom' && !search.trim() && (
            <div
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onClick={handleImportCustom}
              className="m-2 border border-dashed border-zinc-800 hover:border-zinc-650 bg-zinc-900/10 hover:bg-zinc-900/30 rounded p-2.5 text-center cursor-pointer transition-all duration-150 flex flex-col items-center justify-center gap-1 font-sans"
            >
              <Upload className="w-4 h-4 text-zinc-500" />
              <span className="text-[9px] text-zinc-300 font-semibold">Drop TTF/OTF font here</span>
              <span className="text-[8px] text-zinc-500">or click to browse</span>
            </div>
          )}

        </div>
      )}
    </div>
  );
}
