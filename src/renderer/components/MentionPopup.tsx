import React, { useEffect, useState } from 'react';
import { useMediaStore, MediaAsset } from '../store/mediaStore';
import { Video, Music, Image as ImageIcon } from 'lucide-react';

interface MentionPopupProps {
  query: string;
  onSelect: (asset: MediaAsset) => void;
  onClose: () => void;
}

export const MentionPopup: React.FC<MentionPopupProps> = ({ query, onSelect, onClose }) => {
  const assets = useMediaStore((state) => state.assets);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const filteredAssets = assets.filter((asset) =>
    asset.name.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Handle keyboard events passed from the parent textarea if possible,
  // or handle locally if focused. For now, since focus is in the textarea,
  // we'll let the parent pass events or handle clicks.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (filteredAssets.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filteredAssets.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filteredAssets.length) % filteredAssets.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onSelect(filteredAssets[selectedIndex]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filteredAssets, selectedIndex, onSelect, onClose]);

  if (filteredAssets.length === 0) {
    return null;
  }

  const getIcon = (type: MediaAsset['mediaType']) => {
    switch (type) {
      case 'video':
        return <Video size={14} className="text-sky-400" />;
      case 'audio':
        return <Music size={14} className="text-emerald-400" />;
      case 'image':
        return <ImageIcon size={14} className="text-amber-400" />;
    }
  };

  return (
    <div className="absolute bottom-full left-0 mb-1 w-64 max-h-48 overflow-y-auto bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl z-50 py-1 scrollbar-thin">
      <div className="px-2 py-1 text-xxs font-bold text-zinc-500 uppercase tracking-wider border-b border-zinc-800">
        Mention Asset
      </div>
      {filteredAssets.map((asset, idx) => (
        <button
          key={asset.id}
          className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors duration-150 ${
            idx === selectedIndex
              ? 'bg-blue-600 text-white'
              : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
          }`}
          onClick={() => onSelect(asset)}
          type="button"
        >
          {getIcon(asset.mediaType)}
          <span className="truncate flex-1 font-mono">{asset.name}</span>
          <span className="text-[10px] opacity-60">
            {asset.mediaType === 'image' ? 'IMG' : `${Math.floor(asset.duration)}s`}
          </span>
        </button>
      ))}
    </div>
  );
};
