# Audio-Video Synchronization & Jitter Prevention Reference

This document explains the synchronization architecture of OpenCut. It details how the system prevents video rendering jitter and audio synchronization lag when playing media clips on the timeline.

---

## 1. The Sync Problem in Web Editors

Traditional web video editors that try to use native HTML5 `<video>` tags directly on a timeline suffer from two major issues:
1. **Audio/Video Lag**: Seeking or playing multiple `<video>` tags simultaneously causes the browser's media engines to choke, leading to out-of-sync audio and video.
2. **Main-Thread Jitter**: Heavy UI rendering or layout recalculations on the main thread cause the video playback to freeze or jitter because frame decoding is tied to the browser's main-thread rendering cycle.

OpenCut solves this by implementing an **Audio-Driven Master Sync** architecture using Web Audio API and on-demand WebAssembly frame decoding.

```
                  +----------------------------------------+
                  |         PlaybackManager (Clock)        |
                  +-------------------+--------------------+
                                      |
             +------------------------+------------------------+
             |                                                 |
             v (Precise Timestamps)                            v (RAF Render Loop)
+------------+-------------+                      +------------+-------------+
|    AudioManager (Web Audio)   |                  |   WebGL Canvas Renderer   |
+------------+-------------+                      +------------+-------------+
             |                                                 |
             v (Lookahead Scheduler)                           v (Get Frame at Time)
+------------+-------------+                      +------------+-------------+
|  AudioBufferSourceNode   |                      |  VideoCache (CanvasSink) |
+--------------------------+                      +--------------------------+
             |                                                 |
             v (Continuous Audio)                              v (Draw Decoded Frame)
      [Speakers/Output]                                  [WebGL Compositor]
```

---

## 2. Audio Separation & High-Precision Scheduling

To ensure smooth audio playback, the audio stream is extracted from the video container and scheduled directly on the Web Audio API context.

### A. Dynamic Audio Buffer Extraction
During timeline assembly, [audio.ts](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/media/audio.ts) extracts the primary audio track from video files using `mediabunny.AudioBufferSink` into memory:

```typescript
// apps/web/src/media/audio.ts
async function resolveAudioBufferForAsset({
	asset,
	audioContext,
}: {
	asset: MediaAsset;
	audioContext: AudioContext;
}): Promise<AudioBuffer | null> {
	if (asset.type === "audio") {
		const arrayBuffer = await asset.file.arrayBuffer();
		return await audioContext.decodeAudioData(arrayBuffer.slice(0));
	}

	// For Video Files:
	const input = new Input({
		source: new BlobSource(asset.file),
		formats: ALL_FORMATS,
	});

	try {
		const audioTrack = await input.getPrimaryAudioTrack();
		if (!audioTrack) return null;

		// Stream the audio channels chunk-by-chunk using Wasm AudioBufferSink
		const sink = new AudioBufferSink(audioTrack);
		const chunks: AudioBuffer[] = [];
		let totalSamples = 0;

		for await (const { buffer } of sink.buffers(0)) {
			chunks.push(buffer);
			totalSamples += buffer.length;
		}

		if (chunks.length === 0) return null;

		const numChannels = Math.min(MAX_AUDIO_CHANNELS, chunks[0].numberOfChannels);
		const nativeChannels = Array.from(
			{ length: numChannels },
			() => new Float32Array(totalSamples),
		);

		// Merge chunks into a single contiguous Float32Array channel buffer
		let offset = 0;
		for (const chunk of chunks) {
			for (let channel = 0; channel < numChannels; channel++) {
				const sourceData = chunk.getChannelData(channel);
				nativeChannels[channel].set(sourceData, offset);
			}
			offset += chunk.length;
		}

		// Create a standard Web Audio buffer from merged channels
		const mergedBuffer = audioContext.createBuffer(
			numChannels,
			totalSamples,
			chunks[0].sampleRate,
		);
		for (let channel = 0; channel < numChannels; channel++) {
			mergedBuffer.copyToChannel(nativeChannels[channel], channel);
		}
		return mergedBuffer;
	} finally {
		input.dispose();
	}
}
```

### B. High-Precision Playback Scheduling
The [AudioManager](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/core/managers/audio-manager.ts) schedules the audio buffers slightly ahead of time using a lookahead scheduler (`lookaheadSeconds = 2`).

Because Web Audio nodes run on a separate high-priority audio thread, they are immune to main-thread UI layout freezes:

```typescript
// apps/web/src/core/managers/audio-manager.ts
private scheduleUpcomingClips(): void {
	if (!this.editor.playback.getIsPlaying()) return;

	const currentTime = this.getPlaybackTime();
	const windowEnd = currentTime + this.lookaheadSeconds;

	for (const clip of this.clips) {
		if (clip.muted) continue;
		if (this.activeClipIds.has(clip.id)) continue;

		const clipEnd = clip.startTime + clip.duration;
		if (clipEnd <= currentTime) continue;
		if (clip.startTime > windowEnd) continue;

		this.activeClipIds.add(clip.id);
		// Schedule the Web Audio source node
		void this.runClipIterator({
			clip,
			startTime: currentTime,
			sessionId: this.playbackSessionId,
		});
	}
}
```

---

## 3. Video Cache & Prefetched Frame Decoding

Video frames are decoded on-demand inside `VideoCache` using a WASM-backed `CanvasSink` which decodes packets ahead of the playhead.

### [video-cache/service.ts](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/services/video-cache/service.ts)
The video cache initializes a `CanvasSink` and decodes frames using an asynchronous iterator. It runs a prefetch loop to ensure the next frame is ready *before* the rendering loop requests it:

```typescript
// apps/web/src/services/video-cache/service.ts
export class VideoCache {
	private sinks = new Map<string, VideoSinkData>();

	async getFrameAt({
		mediaId,
		file,
		time,
	}: {
		mediaId: string;
		file: File;
		time: number;
	}): Promise<WrappedCanvas | null> {
		await this.ensureSink({ mediaId, file });
		const sinkData = this.sinks.get(mediaId);
		if (!sinkData) return null;

		return this.resolveFrame({ sinkData, time });
	}

	private async resolveFrame({
		sinkData,
		time,
	}: {
		sinkData: VideoSinkData;
		time: number;
	}): Promise<WrappedCanvas | null> {
		// If next frame's timestamp has been reached, shift to current
		if (sinkData.nextFrame && sinkData.nextFrame.timestamp <= time) {
			sinkData.currentFrame = sinkData.nextFrame;
			sinkData.nextFrame = null;
			this.startPrefetch({ sinkData });
		}

		// Return frame if still valid for this timeframe
		if (sinkData.currentFrame && this.isFrameValid({ frame: sinkData.currentFrame, time })) {
			if (!sinkData.nextFrame && !sinkData.prefetching) {
				this.startPrefetch({ sinkData });
			}
			return sinkData.currentFrame;
		}

		// Otherwise seek or iterate to target time
		const frame = await this.seekToTime({ sinkData, time });
		return frame;
	}

	private startPrefetch({ sinkData }: { sinkData: VideoSinkData }): void {
		if (sinkData.prefetching || !sinkData.iterator || sinkData.nextFrame) return;

		sinkData.prefetching = true;
		sinkData.prefetchPromise = this.prefetchNextFrame({ sinkData });
	}

	private async prefetchNextFrame({ sinkData }: { sinkData: VideoSinkData }): Promise<void> {
		try {
			const { value: frame, done } = await sinkData.iterator.next();
			if (done || !frame) {
				sinkData.prefetching = false;
				return;
			}
			sinkData.nextFrame = frame;
			sinkData.prefetching = false;
		} catch (error) {
			sinkData.prefetching = false;
		}
	}
}
```

---

## 4. The Render Loop & Time Sync

The final step is synchronizing the video rendering with the audio master clock during playback:

1. **Audio Drives the Clock**: The high-precision Web Audio clock (`AudioContext.currentTime`) is the single source of truth for the playback time.
2. **Animation Frame Loop**: The video render loop (`requestAnimationFrame`) queries the playback manager for the current playback time.
3. **Frame Draw**: The render tree resolver ([resolve.ts](file:///c:/Users/10pri/Downloads/opencut-classic-main/apps/web/src/services/renderer/resolve.ts#L205)) requests the exact frame matching the current playback time from `VideoCache`.
4. **WebGL Compositing**: The texture is passed to the WebGL compositor (`wasmCompositor`) and rendered to the canvas immediately.
5. **Frame Dropping on UI Lag**: If a UI layout operation delays the main thread, the rendering loop skips drawing missed frames to keep up with the audio. The video frames immediately snap to the current audio time at the next animation frame, preventing video jitter and audio desynchronization.
