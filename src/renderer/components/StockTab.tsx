import React, { useState, useEffect } from 'react';
import { Search, Video, Volume2, Plus, Sparkles, Download, Loader2, GripVertical } from 'lucide-react';
import { useTimelineStore } from '../store/timelineStore';
import { useMediaStore } from '../store/mediaStore';
import { toast } from 'sonner';

interface BrollResult {
  source: 'local' | 'pexels' | 'pixabay';
  assetId?: string;
  previewUrl?: string;
  downloadUrl?: string;
  thumbnailUrl: string;
  duration: number;
  title: string;
  matchScore: number;
  matchedAt?: number;
}

export default function StockTab() {
  const [searchQuery, setSearchQuery] = useState('');
  const [subTab, setSubTab] = useState<'video' | 'sound'>('video');
  const [localVideos, setLocalVideos] = useState<BrollResult[]>([]);
  const [stockVideos, setStockVideos] = useState<BrollResult[]>([]);
  const [stockSounds, setStockSounds] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloadingUrl, setDownloadingUrl] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [playingId, setPlayingId] = useState<number | string | null>(null);
  const [activeAudio, setActiveAudio] = useState<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (activeAudio) {
        activeAudio.pause();
      }
    };
  }, [activeAudio]);

  const getLicenseLabel = (licenseUrl: string) => {
    if (!licenseUrl) return 'CC0';
    if (licenseUrl.toLowerCase().includes('zero')) return 'CC0';
    if (licenseUrl.toLowerCase().includes('by-nc')) return 'CC BY-NC';
    if (licenseUrl.toLowerCase().includes('by')) return 'CC BY';
    return 'CC';
  };

  const handleTogglePreview = (item: any) => {
    if (playingId === item.id) {
      if (activeAudio) {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      }
      setPlayingId(null);
      setActiveAudio(null);
    } else {
      if (activeAudio) {
        activeAudio.pause();
      }
      const audio = new Audio(item.previewUrl);
      audio.play().catch((err) => console.error('Failed to play preview:', err));
      
      audio.onended = () => {
        setPlayingId(null);
        setActiveAudio(null);
      };

      setPlayingId(item.id);
      setActiveAudio(audio);
    }
  };

  const assets = useMediaStore((state) => state.assets);
  const importAssets = useMediaStore((state) => state.importAssets);

  // Hook into timelineStore
  const timeline = useTimelineStore((state) => state.timeline) || { id: 'timeline-main', width: 1920, height: 1080, fps: 30, tracks: [] };
  const currentFrame = useTimelineStore((state) => state.currentFrame);
  const addClip = useTimelineStore((state) => state.addClip);

  // Debounced search logic
  useEffect(() => {
    if (!searchQuery) {
      setLocalVideos([]);
      setStockVideos([]);
      setStockSounds([]);
      setLoading(false);
      return;
    }

    const delayDebounce = setTimeout(async () => {
      setLoading(true);
      try {
        if (subTab === 'video') {
          // Construct MediaManifest from useMediaStore assets
          const manifest = {
            assets: assets.reduce((acc, asset) => {
              acc[asset.id] = {
                source: {
                  type: asset.sourceType || 'external',
                  absolutePath: asset.path,
                  relativePath: asset.relativePath || '',
                },
                name: asset.name,
                mediaType: asset.mediaType,
                sourceWidth: asset.sourceWidth || 1920,
                sourceHeight: asset.sourceHeight || 1080,
                duration: asset.duration || 0,
                fps: asset.fps || 30,
                thumbnailBase64: asset.thumbnailBase64,
              };
              return acc;
            }, {} as Record<string, any>)
          };

          const localPromise = window.api.brollMatch({ query: searchQuery, manifest })
            .catch((err) => {
              console.error('Local B-roll match failed:', err);
              toast.error(`Local B-roll match failed: ${err.message || err}`);
              return [];
            });
            
          const stockPromise = window.api.stockSearch({ query: searchQuery, type: 'video' })
            .catch((err) => {
              console.error('Stock video search failed:', err);
              toast.error(`Stock video search failed: ${err.message || err}`);
              return [];
            });

          const [localResults, stockResults] = await Promise.all([localPromise, stockPromise]);
          setLocalVideos(localResults);
          setStockVideos(stockResults);
        } else {
          // Sound search (Freesound)
          const soundResults = await window.api.stockSearch({ query: searchQuery, type: 'sound' })
            .catch((err) => {
              console.error('Stock sound search failed:', err);
              toast.error(`Stock sound search failed: ${err.message || err}`);
              return [];
            });
          setStockSounds(soundResults);
        }
      } catch (err) {
        console.error('Search failed:', err);
      } finally {
        setLoading(false);
      }
    }, 400);

    return () => clearTimeout(delayDebounce);
  }, [searchQuery, subTab, assets]);

  // Helper to check if a stock result is already downloaded
  const getAssetForStockItem = (item: any) => {
    const downloadUrl = item.downloadUrl || item.previewUrl;
    if (!downloadUrl) return null;
    
    try {
      const urlObj = new URL(downloadUrl);
      const filename = urlObj.pathname.split('/').pop() || '';
      if (!filename) return null;

      // Match filename in library assets paths
      return assets.find(a => a.path.toLowerCase().endsWith(filename.toLowerCase()));
    } catch {
      return null;
    }
  };

  const handleDownload = async (item: any, type: 'video' | 'sound' | 'audio') => {
    const downloadUrl = item.downloadUrl || item.previewUrl;
    if (!downloadUrl) return;

    // Use previewUrl for sound and downloadUrl for video as the tracking key
    const progressKey = (type === 'video') ? downloadUrl : item.previewUrl;
    setDownloadingUrl(progressKey);
    setDownloadProgress(0);

    // Register job progress handler
    const removeListener = window.api.onJobProgress((data: any) => {
      if (
        (type === 'video' && data.stage === 'Downloading...') ||
        ((type === 'sound' || type === 'audio') && data.stage === 'Downloading SFX...')
      ) {
        setDownloadProgress(data.percent);
      }
    });

    try {
      let localPath = '';
      if (type === 'video') {
        localPath = await window.api.brollDownload({ downloadUrl, outputDir: '' });
      } else {
        localPath = await window.api.soundsDownload({ soundId: item.id, outputDir: '' });
      }
      await importAssets([localPath]);
    } catch (err: any) {
      console.error('Download failed:', err);
      toast.error(`Download failed: ${err.message || err}`);
    } finally {
      setDownloadingUrl(null);
      removeListener();
    }
  };

  const handleAddToTimeline = (item: any, type: 'video' | 'sound' | 'audio', e: React.MouseEvent) => {
    e.stopPropagation();

    let assetId = item.assetId;
    let name = item.title || item.name;
    let duration = item.duration;
    let matchedAt = item.matchedAt || 0;

    if (item.source !== 'local') {
      const matchedAsset = getAssetForStockItem(item);
      if (!matchedAsset) {
        handleDownload(item, type);
        return;
      }
      assetId = matchedAsset.id;
      name = matchedAsset.name;
      duration = matchedAsset.duration;
    }

    if (assetId) {
      const track = timeline.tracks.find(
        (t) => t.type === (type === 'video' ? 'video' : 'audio')
      );
      if (track) {
        const fps = timeline.fps || 30;
        const durationFrames = Math.round(duration * fps) || 150;
        const startFrame = currentFrame || 0;
        const trimStartFrame = Math.round(matchedAt * fps);

        const newClip: any = {
          id: `clip-${Math.random().toString(36).substring(2, 9)}`,
          name: name.split(' [')[0],
          mediaRef: assetId,
          mediaType: type === 'video' ? 'video' : 'audio',
          startFrame,
          durationFrames,
          trimStartFrame,
          speed: 1.0,
          opacity: 1.0,
          volume: 1.0,
          fadeInFrames: 0,
          fadeOutFrames: 0,
          transform: { centerX: 0.5, centerY: 0.5, width: 1.0, height: 1.0, rotation: 0 },
          crop: { x: 0, y: 0, width: 1.0, height: 1.0 },
        };
        addClip(track.id, newClip);
        console.log(`Added clip ${newClip.name} to track ${track.name} at frame ${startFrame}`);
      } else {
        console.warn(`No track of type ${type} found to add clip`);
      }
    }
  };

  const handleDragStart = (e: React.DragEvent, item: any, type: 'video' | 'sound' | 'audio') => {
    let assetId = item.assetId;
    if (item.source !== 'local') {
      const matchedAsset = getAssetForStockItem(item);
      if (matchedAsset) {
        assetId = matchedAsset.id;
      }
    }

    if (assetId) {
      e.dataTransfer.setData('text/plain', JSON.stringify({
        mediaRef: assetId,
        type: type === 'video' ? 'video' : 'audio',
      }));
      e.dataTransfer.effectAllowed = 'copy';
    } else {
      e.preventDefault(); // Don't allow dragging if not yet downloaded
    }
  };

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${mins}:${s.toString().padStart(2, '0')}`;
  };

  const mergedVideos = [...localVideos, ...stockVideos];

  return (
    <div className="flex flex-col h-full bg-[#18181b] text-zinc-200">
      <div className="p-2 border-b border-zinc-800">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            placeholder={subTab === 'video' ? "Search B-Roll (Local & Pexels)..." : "Search SFX (Freesound)..."}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-zinc-800 border border-zinc-700 text-xs rounded pl-8 pr-3 py-1.5 focus:outline-none focus:border-zinc-500 placeholder-zinc-500 text-zinc-100"
          />
          {loading && (
            <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 text-zinc-500 animate-spin" />
          )}
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex gap-2 p-2 border-b border-zinc-800/60 bg-zinc-900/30 text-xs">
        <button
          onClick={() => setSubTab('video')}
          className={`px-2 py-1 rounded transition-colors ${
            subTab === 'video'
              ? 'bg-zinc-800 text-zinc-100 font-medium'
              : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          Video (Pexels)
        </button>
        <button
          onClick={() => setSubTab('sound')}
          className={`px-2 py-1 rounded transition-colors ${
            subTab === 'sound'
              ? 'bg-zinc-800 text-zinc-100 font-medium'
              : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          Sound (Freesound)
        </button>
      </div>

      {/* Results area */}
      <div className="flex-1 overflow-y-auto p-3 scrollbar-thin bg-zinc-900">
        {!searchQuery ? (
          <div className="flex flex-col items-center justify-center h-48 text-zinc-500 text-center px-4">
            <Sparkles className="w-5 h-5 mb-2 text-blue-500/80 animate-pulse" />
            <p className="text-[11px] font-medium">Find premium footage and sounds</p>
            <p className="text-[9px] text-zinc-650 mt-0.5">Local assets will be cross-referenced automatically</p>
          </div>
        ) : (subTab === 'video' ? mergedVideos.length === 0 : stockSounds.length === 0) ? (
          <div className="flex flex-col items-center justify-center h-48 text-zinc-500 text-xs text-center">
            No stock {subTab}s found matching "{searchQuery}"
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {subTab === 'video' ? (
              mergedVideos.map((item) => {
                const matchedAsset = getAssetForStockItem(item);
                const isDownloaded = item.source === 'local' || !!matchedAsset;
                const activeAssetId = item.source === 'local' ? item.assetId : matchedAsset?.id;
                const isCurrentDownloading = downloadingUrl === item.downloadUrl;

                return (
                  <div
                    key={item.source + '-' + (item.assetId || item.downloadUrl)}
                    draggable={isDownloaded}
                    onDragStart={(e) => handleDragStart(e, item, 'video')}
                    className={`flex flex-col bg-zinc-800/30 hover:bg-zinc-800 border border-zinc-800/80 hover:border-zinc-700 rounded overflow-hidden select-none group relative transition-all duration-200 ${
                      isDownloaded ? 'cursor-grab active:cursor-grabbing hover:shadow-lg' : ''
                    }`}
                  >
                    {/* Thumbnail / Visual */}
                    <div className="h-[68px] w-full bg-zinc-950 flex items-center justify-center relative overflow-hidden">
                      {item.thumbnailUrl ? (
                        <img src={item.thumbnailUrl} alt={item.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                      ) : (
                        <Video className="w-5 h-5 text-zinc-600 group-hover:text-zinc-400 transition-colors" />
                      )}
                      
                      <span className="absolute bottom-1 right-1 bg-black/75 text-[8px] px-1 py-0.2 rounded text-zinc-300 font-mono">
                        {formatTime(item.duration)}
                      </span>

                      {/* Source Badges */}
                      <span className={`absolute top-1 left-1 text-[7px] font-bold px-1.5 py-0.5 rounded text-white tracking-wider border border-white/10 uppercase shadow-md ${
                        item.source === 'local'
                          ? 'bg-emerald-600/90 text-white'
                          : item.source === 'pexels'
                          ? 'bg-indigo-600/90 text-white'
                          : 'bg-cyan-600/90 text-white'
                      }`}>
                        {item.source}
                      </span>

                      {/* Drag Handle Overlay for Downloaded items */}
                      {isDownloaded && (
                        <div className="absolute top-1 right-1 bg-black/60 rounded p-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                          <GripVertical className="w-2.5 h-2.5 text-zinc-400" />
                        </div>
                      )}

                      {/* Download Progress Overlay */}
                      {isCurrentDownloading && (
                        <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-1 z-10 animate-fade-in">
                          <Loader2 className="w-4 h-4 text-blue-500 animate-spin" />
                          <span className="text-[9px] text-zinc-350 font-mono font-bold">
                            {downloadProgress}%
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Metadata / Details */}
                    <div className="p-2 flex flex-col gap-1.5 min-w-0">
                      <span title={item.title} className="text-[10px] text-zinc-400 group-hover:text-zinc-200 font-medium truncate block text-left">
                        {item.title}
                      </span>

                      {/* Match Relevance / Score Bar */}
                      <div className="flex items-center gap-1.5">
                        <span className="text-[8px] text-zinc-500 font-bold font-mono">
                          {Math.round(item.matchScore * 100)}% Match
                        </span>
                        <div className="flex-1 h-1 bg-zinc-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              item.matchScore > 0.7
                                ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                                : item.matchScore > 0.4
                                ? 'bg-gradient-to-r from-amber-500 to-yellow-400'
                                : 'bg-gradient-to-r from-rose-500 to-orange-400'
                            }`}
                            style={{ width: `${Math.min(100, item.matchScore * 100)}%` }}
                          />
                        </div>
                      </div>

                      {/* Action Button */}
                      <div className="flex justify-end mt-0.5">
                        {isDownloaded ? (
                          <button
                            onClick={(e) => handleAddToTimeline(item, 'video', e)}
                            title="Add to timeline"
                            className="bg-blue-600/10 hover:bg-blue-600 text-blue-400 hover:text-white rounded-full p-1 transition-all duration-150 border border-blue-500/20 flex items-center justify-center shadow-sm"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        ) : (
                          <button
                            disabled={downloadingUrl !== null}
                            onClick={() => handleDownload(item, 'video')}
                            title="Download stock footage"
                            className="bg-zinc-800 hover:bg-blue-600 text-zinc-400 hover:text-white rounded-full p-1 transition-all duration-150 border border-zinc-700/80 flex items-center justify-center shadow-sm disabled:opacity-50"
                          >
                            <Download className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              stockSounds.map((item) => {
                const matchedAsset = getAssetForStockItem(item);
                const isDownloaded = !!matchedAsset;
                const activeAssetId = matchedAsset?.id;
                const isCurrentDownloading = downloadingUrl === item.previewUrl;

                return (
                  <div
                    key={'sound-' + item.id}
                    draggable={isDownloaded}
                    onDragStart={(e) => handleDragStart(e, item, 'audio')}
                    className={`flex flex-col bg-zinc-800/30 hover:bg-zinc-800 border border-zinc-800/80 hover:border-zinc-700 rounded overflow-hidden select-none group relative transition-all duration-200 ${
                      isDownloaded ? 'cursor-grab active:cursor-grabbing hover:shadow-lg' : ''
                    }`}
                  >
                    {/* Audio wave/waveform image */}
                    <div className="h-[68px] w-full bg-zinc-950 flex flex-col items-center justify-center p-2 relative overflow-hidden">
                      {item.waveformUrl ? (
                        <img
                          src={item.waveformUrl}
                          alt="waveform"
                          className="w-full h-full object-cover opacity-60 group-hover:opacity-85 transition-opacity"
                        />
                      ) : (
                        <>
                          <div className="flex items-center gap-[2px] h-5 mb-1.5">
                            <div className="w-[2px] h-3 bg-zinc-750 group-hover:bg-amber-500/40 rounded-full transition-colors" />
                            <div className="w-[2px] h-4 bg-zinc-750 group-hover:bg-amber-500/60 rounded-full transition-colors" />
                            <div className="w-[2px] h-5 bg-zinc-750 group-hover:bg-amber-500/80 rounded-full transition-colors" />
                            <div className="w-[2px] h-3 bg-zinc-750 group-hover:bg-amber-500/40 rounded-full transition-colors" />
                            <div className="w-[2px] h-1.5 bg-zinc-750 group-hover:bg-amber-500/20 rounded-full transition-colors" />
                          </div>
                          <Volume2 className="w-4 h-4 text-zinc-650 group-hover:text-amber-400 transition-colors" />
                        </>
                      )}
                      
                      <span className="absolute bottom-1 right-1 bg-black/75 text-[8px] px-1 py-0.2 rounded text-zinc-300 font-mono">
                        {formatTime(item.duration)}
                      </span>

                      {/* Source Badge */}
                      <span className="absolute top-1 left-1 text-[7px] font-bold px-1.5 py-0.5 rounded text-white tracking-wider border border-white/10 uppercase shadow-md bg-amber-600/90">
                        Freesound
                      </span>

                      {/* License Badge */}
                      <span className="absolute top-1 left-16 text-[7px] font-semibold px-1.5 py-0.5 rounded text-zinc-350 bg-black/65 border border-zinc-800/80">
                        {getLicenseLabel(item.license)}
                      </span>

                      {/* Drag Handle Overlay for Downloaded items */}
                      {isDownloaded && (
                        <div className="absolute top-1 right-1 bg-black/60 rounded p-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                          <GripVertical className="w-2.5 h-2.5 text-zinc-400" />
                        </div>
                      )}

                      {/* Download Progress Overlay */}
                      {isCurrentDownloading && (
                        <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-1 z-10">
                          <Loader2 className="w-4 h-4 text-blue-500 animate-spin" />
                          <span className="text-[9px] text-zinc-350 font-mono font-bold">
                            {downloadProgress}%
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Details */}
                    <div className="p-2 flex flex-col gap-1.5 min-w-0">
                      <span title={item.name} className="text-[10px] text-zinc-400 group-hover:text-zinc-200 font-medium truncate block text-left">
                        {item.name}
                      </span>

                      <div className="flex justify-between items-center mt-1">
                        {/* Preview Audio Trigger */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTogglePreview(item);
                          }}
                          className={`text-[9px] px-2 py-0.5 rounded transition-all duration-150 border flex items-center gap-1 font-semibold ${
                            playingId === item.id
                              ? 'bg-amber-600/25 hover:bg-amber-600 text-amber-400 hover:text-white border-amber-500/20'
                              : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border-zinc-700/60'
                          }`}
                        >
                          {playingId === item.id ? 'Stop' : 'Preview'}
                        </button>

                        <div>
                          {isDownloaded ? (
                            <button
                              onClick={(e) => handleAddToTimeline(item, 'audio', e)}
                              title="Add to timeline"
                              className="bg-blue-600/10 hover:bg-blue-600 text-blue-400 hover:text-white rounded-full p-1 transition-all duration-150 border border-blue-500/20 flex items-center justify-center shadow-sm"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          ) : (
                            <button
                              disabled={downloadingUrl !== null}
                              onClick={() => handleDownload(item, 'sound')}
                              title="Download sound effect"
                              className={
                                "bg-zinc-800 hover:bg-blue-600 text-zinc-400 hover:text-white " +
                                "rounded-full p-1 transition-all duration-150 border " +
                                "border-zinc-700/80 flex items-center justify-center shadow-sm disabled:opacity-50"
                              }
                            >
                              <Download className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
