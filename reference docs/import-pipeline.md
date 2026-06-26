# Media & Video Import Pipeline Reference

This document explains the technical implementation details of the media import pipeline in OpenCut. It contains the code structures, execution flow, and dual-storage persistence mechanisms used to parse and save video assets.

---

## 1. UI Layer & File Capture

The entry point for importing files is the `useFileUpload` React hook, which manages file picker dialogs and drag-and-drop zones.

### [use-file-upload.ts](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/media/use-file-upload.ts)
This hook registers event listeners and maps drag-drop transfers to an `onFilesSelected` callback:

```typescript
import { useState, useRef } from "react";
import { useEditor } from "@/editor/use-editor";

interface UseFileUploadOptions {
	accept?: string;
	multiple?: boolean;
	onFilesSelected?: (files: File[]) => void;
}

export function useFileUpload({
	accept,
	multiple,
	onFilesSelected,
}: UseFileUploadOptions = {}) {
	const editor = useEditor();
	const [isDragOver, setIsDragOver] = useState(false);
	const dragCounterRef = useRef(0);
	const inputRef = useRef<HTMLInputElement>(null);

	function containsFiles(dataTransfer: DataTransfer): boolean {
		return (
			!editor.timeline.dragSource.isActive() &&
			dataTransfer.types.includes("Files")
		);
	}

	function openFilePicker() {
		if (!inputRef.current) return;

		inputRef.current.accept = accept || "*";
		inputRef.current.multiple = multiple || false;
		inputRef.current.click();
	}

	function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
		const files = Array.from(event.target.files ?? []);
		if (files.length > 0 && onFilesSelected) {
			onFilesSelected(files);
		}

		if (event.target) {
			event.target.value = "";
		}
	}

	function handleDragEnter(e: React.DragEvent) {
		e.preventDefault();
		if (!containsFiles(e.dataTransfer)) return;
		dragCounterRef.current += 1;
		setIsDragOver(true);
	}

	function handleDragOver(e: React.DragEvent) {
		e.preventDefault();
		if (!containsFiles(e.dataTransfer)) return;
	}

	function handleDragLeave(e: React.DragEvent) {
		e.preventDefault();
		if (!containsFiles(e.dataTransfer)) return;
		dragCounterRef.current -= 1;
		if (dragCounterRef.current === 0) {
			setIsDragOver(false);
		}
	}

	function handleDrop(e: React.DragEvent) {
		e.preventDefault();
		setIsDragOver(false);
		dragCounterRef.current = 0;

		if (onFilesSelected && containsFiles(e.dataTransfer)) {
			const files = Array.from(e.dataTransfer.files);
			const shouldUseMultiple = multiple ?? false;

			if (shouldUseMultiple) {
				onFilesSelected(files);
			} else if (files.length > 0) {
				onFilesSelected([files[0]]);
			}
		}
	}

	return {
		isDragOver,
		openFilePicker,
		fileInputProps: {
			ref: inputRef,
			type: "file",
			style: { display: "none" },
			onChange: handleFileChange,
		},
		dragProps: {
			onDragEnter: handleDragEnter,
			onDragOver: handleDragOver,
			onDragLeave: handleDragLeave,
			onDrop: handleDrop,
		},
	};
}
```

---

## 2. Processing & Extraction Layer

When files are selected, the UI triggers `processFiles` which runs `processMediaAssets`. This checks browser storage space and passes video files to `mediabunny` to extract metadata and a preview thumbnail.

### [processing.ts](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/media/processing.ts)
Here, the file is validated, storage space is checked asynchronously, and type-specific parsing runs:

```typescript
import { toast } from "sonner";
import { getMediaTypeFromFile } from "@/media/media-utils";
import { formatStorageBytes } from "@/services/storage/quota";
import { storageService } from "@/services/storage/service";
import type { MediaAsset } from "@/media/types";
import { readVideoFile } from "./mediabunny";
import type { VideoFileData } from "./mediabunny";
import { renderThumbnailDataUrl } from "./thumbnail";

export interface ProcessedMediaAsset extends Omit<MediaAsset, "id"> {}

export async function processMediaAssets({
	files,
	onProgress,
}: {
	files: FileList | File[];
	onProgress?: ({ progress }: { progress: number }) => void;
}): Promise<ProcessedMediaAsset[]> {
	const fileArray = Array.from(files);
	const processedAssets: ProcessedMediaAsset[] = [];

	const total = fileArray.length;
	let completed = 0;

	for (const file of fileArray) {
		const fileType = getMediaTypeFromFile({ file });

		if (!fileType) {
			toast.error(`Unsupported file type: ${file.name}`);
			continue;
		}

		// Ensure browser storage space remains available before attempting write
		const storageCheck = await storageService.canStoreFile({
			size: file.size,
		});

		if (!storageCheck.canStore) {
			toast.error(`Not enough browser storage for ${file.name}`);
			continue;
		}

		const url = URL.createObjectURL(file);
		let thumbnailUrl: string | undefined;
		let duration: number | undefined;
		let width: number | undefined;
		let height: number | undefined;
		let fps: number | undefined;
		let hasAudio: boolean | undefined;

		try {
			if (fileType === "image") {
				const result = await generateImageThumbnail({ imageFile: file });
				thumbnailUrl = result.thumbnailUrl;
				width = result.width;
				height = result.height;
			} else if (fileType === "video") {
				try {
					// Core Video Extraction
					const videoData = await readVideoFile({ file });
					duration = videoData.duration;
					width = videoData.width;
					height = videoData.height;
					fps = Number.isFinite(videoData.fps)
						? Math.round(videoData.fps)
						: undefined;
					hasAudio = videoData.hasAudio;
					thumbnailUrl = videoData.thumbnailUrl ?? undefined;

					if (!videoData.canDecode) {
						toast.error(`Can't preview ${file.name}: codec unsupported`);
					}
				} catch (error) {
					console.error(error);
				}
			} else if (fileType === "audio") {
				duration = await getMediaDuration({ file });
			}

			processedAssets.push({
				name: file.name,
				type: fileType,
				file,
				url,
				thumbnailUrl,
				duration,
				width,
				height,
				fps,
				hasAudio,
			});

			completed += 1;
			if (onProgress) {
				onProgress({ progress: Math.round((completed / total) * 100) });
			}
		} catch (error) {
			URL.revokeObjectURL(url);
			toast.error(`Failed to process ${file.name}`);
		}
	}

	return processedAssets;
}
```

### [mediabunny.ts](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/media/mediabunny.ts)
Uses `mediabunny` WASM module to inspect container tracks, compute frame rates, and extract a preview frame:

```typescript
import {
	Input,
	ALL_FORMATS,
	BlobSource,
	VideoSampleSink,
	type VideoCodec,
} from "mediabunny";
import { renderThumbnailDataUrl } from "./thumbnail";

export type VideoFileData = {
	duration: number;
	width: number;
	height: number;
	fps: number;
	hasAudio: boolean;
	codec: VideoCodec | null;
	canDecode: boolean;
	thumbnailUrl: string | null;
};

export async function readVideoFile({
	file,
}: {
	file: File;
}): Promise<VideoFileData> {
	const input = new Input({
		source: new BlobSource(file),
		formats: ALL_FORMATS,
	});

	try {
		const duration = await input.computeDuration();
		const videoTrack = await input.getPrimaryVideoTrack();

		if (!videoTrack) {
			throw new Error("No video track found in the file");
		}

		const canDecode = await videoTrack.canDecode();
		const packetStats = await videoTrack.computePacketStats(100);
		const audioTrack = await input.getPrimaryAudioTrack();

		let thumbnailUrl: string | null = null;
		if (canDecode) {
			// Extract 1st sample/frame for thumbnail rendering
			const sink = new VideoSampleSink(videoTrack);
			const frame = await sink.getSample(1);
			if (frame) {
				try {
					thumbnailUrl = renderThumbnailDataUrl({
						width: videoTrack.displayWidth,
						height: videoTrack.displayHeight,
						draw: ({ context, width, height }) => {
							frame.draw(context, 0, 0, width, height);
						},
					});
				} finally {
					frame.close();
				}
			}
		}

		return {
			duration,
			width: videoTrack.displayWidth,
			height: videoTrack.displayHeight,
			fps: packetStats.averagePacketRate,
			hasAudio: audioTrack !== null,
			codec: videoTrack.codec,
			canDecode,
			thumbnailUrl,
		};
	} finally {
		input.dispose();
	}
}
```

---

## 3. Storage & Indexing Layer

Once parsed, the asset metadata is registered, and the file payload is persisted in the browser.

### [media-manager.ts](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/core/managers/media-manager.ts)
Assigns a unique ID to the asset, pushes it to in-memory state, and saves it:

```typescript
import { generateUUID } from "@/utils/id";
import { storageService } from "@/services/storage/service";

export class MediaManager {
	private assets: MediaAsset[] = [];
	private listeners = new Set<() => void>();

	constructor(private editor: EditorCore) {}

	async addMediaAsset({
		projectId,
		asset,
	}: {
		projectId: string;
		asset: Omit<MediaAsset, "id">;
	}): Promise<MediaAsset | null> {
		const newAsset: MediaAsset = {
			...asset,
			id: generateUUID(),
		};

		this.assets = [...this.assets, newAsset];
		this.notify();

		try {
			// Persist the media file and metadata
			await storageService.saveMediaAsset({ projectId, mediaAsset: newAsset });
			
			// Adjust project configuration based on this asset's properties
			this.editor.project.ratchetFpsForImportedMedia({
				importedAssets: [newAsset],
			});
			return newAsset;
		} catch (error) {
			console.error("Failed to save media asset:", error);
			this.assets = this.assets.filter((asset) => asset.id !== newAsset.id);
			this.notify();
			return null;
		}
	}
	
	private notify() {
		this.listeners.forEach((fn) => fn());
	}
}
```

### [service.ts (Storage Service)](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/services/storage/service.ts)
To support smooth timeline scrub performance, binaries and metadata are split:
* **Binary Files**: Saved via `OPFSAdapter` to the **Origin Private File System** (high performance filesystem access).
* **Metadata JSON**: Saved via `IndexedDBAdapter` to **IndexedDB** for easy querying and serialization.

```typescript
import { IndexedDBAdapter } from "./indexeddb-adapter";
import { OPFSAdapter } from "./opfs-adapter";

class StorageService {
	private config = {
		mediaDb: "video-editor-media",
		version: 1,
	};

	private getProjectMediaAdapters({ projectId }: { projectId: string }) {
		const mediaMetadataAdapter = new IndexedDBAdapter<MediaAssetData>({
			dbName: `${this.config.mediaDb}-${projectId}`,
			storeName: "media-metadata",
			version: this.config.version,
		});

		// OPFS Adapter handles raw binary file operations
		const mediaAssetsAdapter = new OPFSAdapter(`media-files-${projectId}`);

		return { mediaMetadataAdapter, mediaAssetsAdapter };
	}

	async saveMediaAsset({
		projectId,
		mediaAsset,
	}: {
		projectId: string;
		mediaAsset: MediaAsset;
	}): Promise<void> {
		const { mediaMetadataAdapter, mediaAssetsAdapter } =
			this.getProjectMediaAdapters({ projectId });

		const metadata: MediaAssetData = {
			id: mediaAsset.id,
			name: mediaAsset.name,
			type: mediaAsset.type,
			size: mediaAsset.file.size,
			lastModified: mediaAsset.file.lastModified,
			width: mediaAsset.width,
			height: mediaAsset.height,
			duration: mediaAsset.duration,
			thumbnailUrl: mediaAsset.thumbnailUrl,
			ephemeral: mediaAsset.ephemeral,
		};

		try {
			// 1. Save raw File payload to OPFS
			await mediaAssetsAdapter.set({
				key: mediaAsset.id,
				value: mediaAsset.file,
			});
			// 2. Save descriptor metadata to IndexedDB
			await mediaMetadataAdapter.set({
				key: mediaAsset.id,
				value: metadata,
			});
		} catch (error) {
			// Cleanup written binary on failure
			try {
				await mediaAssetsAdapter.remove(mediaAsset.id);
			} catch {}
			throw error;
		}
	}
}
```

---

## 4. Post-Import Actions: FPS Ratcheting

A key automatic action taken immediately after a media asset is saved is adjusting the project frame rate settings to match the frame rate of the newly imported file.

### [project-manager.ts](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/core/managers/project-manager.ts)
The media manager calls `ratchetFpsForImportedMedia` to query FPS raises:

```typescript
import { getRaisedProjectFpsForImportedMedia } from "@/fps/utils";

export class ProjectManager {
	private active: TProject | null = null;

	ratchetFpsForImportedMedia({
		importedAssets,
	}: {
		importedAssets: Array<Pick<MediaAsset, "type" | "fps">>;
	}): FrameRate | null {
		if (!this.active) return null;

		// Calculate if we need to raise project settings frame rate
		const nextFps = getRaisedProjectFpsForImportedMedia({
			currentFps: this.active.settings.fps,
			importedAssets,
		});
		if (nextFps === null) return null;

		// Commit FPS change via command pattern
		new UpdateProjectSettingsCommand({ fps: nextFps }).execute();
		return nextFps;
	}
}
```

### [utils.ts (FPS Utils)](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/fps/utils.ts)
Determines if any newly imported video exceeds the project's current FPS threshold:

```typescript
import type { FrameRate } from "opencut-wasm";
import type { MediaAsset } from "@/media/types";

type MediaAssetFpsInput = Pick<MediaAsset, "type" | "fps">;

export function getHighestImportedVideoFps({
	mediaAssets,
}: {
	mediaAssets: MediaAssetFpsInput[];
}): number | null {
	let highestFps: number | null = null;

	for (const asset of mediaAssets) {
		const fps = asset.fps ?? Number.NaN;
		if (asset.type !== "video") continue;
		if (!Number.isFinite(fps) || fps <= 0) continue;

		highestFps = highestFps === null ? fps : Math.max(highestFps, fps);
	}

	return highestFps;
}

export function getRaisedProjectFpsForImportedMedia({
	currentFps,
	importedAssets,
}: {
	currentFps: FrameRate;
	importedAssets: MediaAssetFpsInput[];
}): FrameRate | null {
	const highestImportedVideoFps = getHighestImportedVideoFps({
		mediaAssets: importedAssets,
	});

	const currentFpsFloat = currentFps.numerator / currentFps.denominator;

	if (highestImportedVideoFps === null || highestImportedVideoFps <= currentFpsFloat) {
		return null;
	}

	// Converts floats (e.g. 59.94) to fractional frame rate structures
	return floatToFrameRate(highestImportedVideoFps);
}
```
