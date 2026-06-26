import React, { useRef, useState } from 'react';
import { useMediaStore } from '../store/mediaStore';
import { Search, LayoutGrid, List, UploadCloud, Video, Music, Image as ImageIcon, Loader2, Plus } from 'lucide-react';
import { useTimelineStore } from '../store/timelineStore';
import { useLayoutStore } from '../store/layoutStore';
import { toast } from 'sonner';

export default function LibraryTab() {
  const assets = useMediaStore((state) => state.assets);
  const importAssets = useMediaStore((state) => state.importAssets);
  const viewMode = useMediaStore((state) => state.viewMode);
  const setViewMode = useMediaStore((state) => state.setViewMode);
  const searchQuery = useMediaStore((state) => state.searchQuery);
  const setSearchQuery = useMediaStore((state) => state.setSearchQuery);
  const indexingAssets = useMediaStore((state) => state.indexingAssets);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

  const handleAddToTimeline = async (asset: any) => {
    const { timeline, playheadFrame, addClip } = useTimelineStore.getState();
    const fps = timeline?.fps ?? 30;
    
    // Find first available track of matching type
    const trackType = asset.mediaType === 'audio' ? 'audio' : 'video';
    let track = (timeline?.tracks ?? []).find((t) => t.type === trackType);
    
    // Create track if none exists
    if (!track) {
      try {
        if (window.api && typeof window.api.addTrack === 'function') {
          const newTrack = await window.api.addTrack(trackType, trackType === 'video' ? 'Video 1' : 'Audio 1');
          track = newTrack;
        } else {
          const storeAddTrack = useTimelineStore.getState().addTrack;
          storeAddTrack(trackType, trackType === 'video' ? 'Video 1' : 'Audio 1');
          const updatedTimeline = useTimelineStore.getState().timeline;
          track = (updatedTimeline?.tracks ?? []).find((t) => t.type === trackType);
        }
      } catch (err: any) {
        console.error('Failed to create track:', err);
        toast.error('Failed to create track: ' + (err.message || String(err)));
        return;
      }
    }
    
    // Check for overlaps — find a startFrame that doesn't overlap existing clips
    let startFrame = playheadFrame;
    const overlapping = (track?.clips ?? []).find((c) =>
      startFrame < c.startFrame + c.durationFrames && startFrame + Math.round(asset.duration * fps) > c.startFrame
    );
    if (overlapping) {
      // Place after the last clip on this track
      startFrame = Math.max(...(track?.clips ?? []).map((c) => c.startFrame + c.durationFrames), 0);
    }
    
    try {
      addClip(track!.id, {
        id: crypto.randomUUID(),
        name: asset.name,
        mediaRef: asset.id,
        mediaType: asset.mediaType,
        startFrame,
        durationFrames: Math.round(asset.duration * fps),
        trimStartFrame: 0,
        speed: 1,
        transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
        crop: { x: 0, y: 0, width: 1, height: 1 },
        opacity: 1,
        volume: 1,
        fadeInFrames: 0,
        fadeOutFrames: 0,
      });
      
      // Show a brief success toast
      toast.success('Added to timeline');
    } catch (err: any) {
      console.error('Failed to add clip:', err);
      toast.error('Failed to add clip: ' + (err.message || String(err)));
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files);
      const filesOrPaths = files.map((file: any) => file.path || file);
      await importAssets(filesOrPaths);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      const filesOrPaths = files.map((file: any) => file.path || file);
      await importAssets(filesOrPaths);
    }
  };

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const filteredAssets = assets.filter((asset) =>
    asset.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const formatDuration = (seconds: number) => {
    if (seconds === 0) return '--:--';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const getMediaIcon = (type: 'video' | 'audio' | 'image', className = 'w-5 h-5') => {
    switch (type) {
      case 'video':
        return <Video className={`${className} text-blue-400`} />;
      case 'audio':
        return <Music className={`${className} text-emerald-400`} />;
      case 'image':
        return <ImageIcon className={`${className} text-amber-400`} />;
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#18181b] text-zinc-200">
      <input
        type="file"
        id="media-import-trigger"
        ref={fileInputRef}
        onChange={handleFileChange}
        multiple
        className="hidden"
      />

      {/* Top Toolbar */}
      <div className="flex items-center gap-2 p-2 border-b border-zinc-800">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            placeholder="Search media..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-zinc-800 border border-zinc-700 text-xs rounded pl-8 pr-3 py-1.5 focus:outline-none focus:border-zinc-500 placeholder-zinc-500 text-zinc-100"
          />
        </div>
        <div className="flex bg-zinc-800 rounded p-0.5 border border-zinc-700">
          <button
            onClick={() => setViewMode('grid')}
            title="Grid View"
            className={`p-1 rounded-sm transition-colors ${
              viewMode === 'grid' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setViewMode('list')}
            title="List View"
            className={`p-1 rounded-sm transition-colors ${
              viewMode === 'list' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-3 scrollbar-thin bg-zinc-900">
        {filteredAssets.length === 0 ? (
          searchQuery ? (
            <div className="flex flex-col items-center justify-center h-48 text-zinc-500 text-xs">
              No media found matching "{searchQuery}"
            </div>
          ) : (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={triggerFilePicker}
              className={`flex flex-col items-center justify-center border border-dashed rounded p-6 cursor-pointer transition-all h-full min-h-[180px] ${
                isDragging
                  ? 'border-blue-500 bg-blue-500/5'
                  : 'border-zinc-700 hover:border-zinc-500 hover:bg-zinc-800/40'
              }`}
            >
              <UploadCloud className={`w-8 h-8 mb-2.5 transition-colors ${isDragging ? 'text-blue-400' : 'text-zinc-500'}`} />
              <p className="text-xs font-medium text-zinc-300 text-center">
                Drop media here or click to import
              </p>
              <p className="text-[10px] text-zinc-500 mt-0.5 text-center">
                Supports video, audio, and image files
              </p>
            </div>
          )
        ) : (
          <div>
            {viewMode === 'grid' ? (
              <div className="grid grid-cols-2 gap-2">
                {filteredAssets.map((asset) => {
                  const isSelected = selectedAssetId === asset.id;
                  return (
                    <div
                      key={asset.id}
                      onClick={() => setSelectedAssetId(asset.id)}
                      onDoubleClick={() => handleAddToTimeline(asset)}
                      className="flex flex-col group select-none cursor-pointer"
                    >
                      <div className={`h-[80px] w-full bg-zinc-800 hover:bg-zinc-750 border rounded-sm relative flex items-center justify-center overflow-hidden transition-all ${
                        isSelected ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-zinc-700 group-hover:border-zinc-500'
                      }`}>
                        {asset.thumbnailBase64 ? (
                          <img src={asset.thumbnailBase64} alt={asset.name} className="w-full h-full object-cover" />
                        ) : (
                          getMediaIcon(asset.mediaType, 'w-5 h-5 opacity-65 group-hover:opacity-100 transition-opacity')
                        )}
                        {asset.mediaType !== 'image' && (
                          <div className="absolute bottom-1 right-1 bg-black/85 text-[9px] px-1 py-0.5 rounded text-zinc-300 font-mono">
                            {formatDuration(asset.duration)}
                          </div>
                        )}
                        {indexingAssets[asset.id] && (
                          <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-1">
                            <Loader2 className="w-4 h-4 text-blue-500 animate-spin" />
                            <span className="text-[8px] text-zinc-300 font-medium">Indexing...</span>
                          </div>
                        )}
                        {!indexingAssets[asset.id] && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedAssetId(asset.id);
                              handleAddToTimeline(asset);
                            }}
                            title="Add to timeline"
                            className="absolute top-1 right-1 bg-blue-600 hover:bg-blue-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity z-10 shadow-md flex items-center justify-center"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <span
                        title={asset.name}
                        className={`text-[11px] mt-1 truncate text-left px-0.5 transition-colors ${
                          isSelected ? 'text-blue-400 font-medium' : 'text-zinc-400 group-hover:text-zinc-200'
                        }`}
                      >
                        {asset.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {filteredAssets.map((asset) => {
                  const isSelected = selectedAssetId === asset.id;
                  return (
                    <div
                      key={asset.id}
                      onClick={() => setSelectedAssetId(asset.id)}
                      onDoubleClick={() => handleAddToTimeline(asset)}
                      className={`flex items-center gap-2 p-1.5 border rounded cursor-pointer group transition-all ${
                        isSelected 
                          ? 'bg-blue-500/10 border-blue-500' 
                          : 'bg-zinc-800/40 hover:bg-zinc-800 border-zinc-800 hover:border-zinc-750'
                      }`}
                    >
                      {getMediaIcon(asset.mediaType, 'w-4 h-4')}
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs truncate transition-colors ${
                          isSelected ? 'text-blue-400 font-semibold' : 'text-zinc-300 group-hover:text-zinc-150'
                        }`}>
                          {asset.name}
                        </p>
                      </div>
                      {indexingAssets[asset.id] ? (
                        <div className="flex items-center gap-1">
                          <Loader2 className="w-3 h-3 text-blue-500 animate-spin" />
                          <span className="text-[9px] text-blue-400">Indexing</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-[9px] font-mono text-zinc-500 group-hover:text-zinc-400 group-hover:hidden">
                            {formatDuration(asset.duration)}
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedAssetId(asset.id);
                              handleAddToTimeline(asset);
                            }}
                            title="Add to timeline"
                            className="bg-blue-600 hover:bg-blue-500 text-white rounded p-0.5 hidden group-hover:flex items-center justify-center shadow-md transition-colors"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Bottom Drag Zone */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={triggerFilePicker}
              className={`mt-3 border border-dashed rounded p-2 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-blue-500 bg-blue-500/5 text-blue-400'
                  : 'border-zinc-800 text-zinc-500 hover:text-zinc-400 hover:border-zinc-700'
              }`}
            >
              <p className="text-[10px]">Drag files here to import more</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
