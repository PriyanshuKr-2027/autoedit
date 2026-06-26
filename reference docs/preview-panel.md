# Video Preview Panel Reference

This document explains the technical implementation of the Video Preview Panel in OpenCut, detailing how the render tree is resolved, how the wgpu compositor canvas is mounted, and how interactive viewport manipulation is handled.

---

## 1. Architecture Overview

The Video Preview Panel is built as a self-contained, high-performance viewport. It dynamically compiles the editor's tracks and assets into a scene render tree, mounts a raw GPU-accelerated canvas directly in the React DOM, and runs an animation loop to draw frames on demand.

The panel consists of three key components:
1. **Scene Builder & State Controller (`RenderTreeController`)**: Subscribes to changes in timeline tracks, assets, and project configurations, and updates the renderer's active scene tree.
2. **Viewport Canvas Component (`PreviewCanvas`)**: Mounts the GPU canvas output, controls the requestAnimationFrame render loop, and handles mouse/wheel interactions.
3. **Viewport Manipulation & Overlays**: Coordinates context menus, aspect ratio bounding boxes, snap guides, and cursor positioning.

---

## 2. Scene Compilation & Rendering

### A. Scene Graph Generation
The `RenderTreeController` runs on-demand whenever the editor state shifts. It builds a hierarchical layout of rendering nodes (e.g., `VideoNode`, `ImageNode`, `TextNode`) using the scene builder:

```typescript
// apps/web/src/preview/components/index.tsx
function RenderTreeController() {
	const editor = useEditor();
	const tracks = useEditor(
		(e) => e.timeline.getPreviewTracks() ?? e.scenes.getActiveScene().tracks,
	);
	const mediaAssets = useEditor((e) => e.media.getAssets());
	const activeProject = useEditor((e) => e.project.getActive());
	const { width, height } = usePreviewSize();

	useDeepCompareEffect(() => {
		if (!activeProject) return;

		const duration = editor.timeline.getTotalDuration();
		// Compile current timeline track elements to a RootNode scene
		const renderTree = buildScene({
			tracks,
			mediaAssets,
			duration,
			canvasSize: { width, height },
			background: activeProject.settings.background,
			isPreview: true,
		});

		editor.renderer.setRenderTree({ renderTree });
	}, [tracks, mediaAssets, activeProject?.settings.background, width, height]);

	return null;
}
```

### B. Raw WGPU Canvas Mounting
To avoid the CPU copy overhead of drawing pixel buffers between WebGL contexts or transferring frames from the main thread, the renderer's output canvas (rendered directly by WebGPU/wgpu) is appended directly to the DOM:

```typescript
// apps/web/src/preview/components/index.tsx
useEffect(() => {
	const mount = canvasMountRef.current;
	if (!mount) return;

	// Fetch raw output canvas from wgpu compositor
	const outputCanvas = renderer.getOutputCanvas();
	outputCanvas.style.display = "block";
	outputCanvas.style.width = "100%";
	outputCanvas.style.height = "100%";
	
	mount.appendChild(outputCanvas);

	return () => {
		if (outputCanvas.parentElement === mount) {
			mount.removeChild(outputCanvas);
		}
	};
}, [renderer]);
```

---

## 3. High-Performance Render Loop

The preview viewport updates frames dynamically as the playhead moves, or when elements are manipulated, using `useRafLoop` (which runs a `requestAnimationFrame` loop).

To save CPU/GPU cycles, frames are **only** rendered if the time changes (representing a new frame) or if the render tree itself changes (e.g., a clip is moved, style is updated):

```typescript
// apps/web/src/preview/components/index.tsx
const render = useCallback(() => {
	if (!renderTree || renderingRef.current) return;

	const renderTime = Math.min(
		editor.playback.getCurrentTime(),
		editor.timeline.getLastFrameTime(),
	);
	const ticksPerFrame = Math.round(
		(TICKS_PER_SECOND * renderer.fps.denominator) / renderer.fps.numerator,
	);
	const frame = Math.floor(renderTime / ticksPerFrame);

	// Skip rendering if scene state and frame timeline position are identical
	if (
		frame === lastFrameRef.current &&
		renderTree === lastSceneRef.current
	) {
		return;
	}

	renderingRef.current = true;
	lastSceneRef.current = renderTree;
	lastFrameRef.current = frame;

	// Render the node graph onto the canvas
	renderer
		.render({ node: renderTree, time: renderTime })
		.then(() => {
			renderingRef.current = false;
		});
}, [renderer, renderTree, editor.playback, editor.timeline]);

useRafLoop(render);
```

---

## 4. Viewport Interactions & Panning/Zooming

The preview viewport handles interactive mouse wheel and trackpad gestures. To prevent jitter and sluggish navigation, panning and zooming parameters are debounced using `requestAnimationFrame`:

* **Zooming**: Triggered by wheel scrolls when holding `Ctrl` or `Meta` keys (standard trackpad pinch-to-zoom).
* **Panning**: Triggered by standard scrolling when the viewport zoom scale exceeds 100%.

```typescript
// apps/web/src/preview/components/index.tsx
useEffect(() => {
	const container = viewportRef.current;
	if (!container) return;

	let pendingZoomDelta = 0;
	let pendingPanDeltaX = 0;
	let pendingPanDeltaY = 0;
	let zoomRafId: number | null = null;
	let panRafId: number | null = null;

	const onWheel = (event: WheelEvent) => {
		const normalizedDeltaX = normalizeWheelDelta({
			delta: event.deltaX,
			deltaMode: event.deltaMode,
			pageSize: container.clientWidth,
		});
		const normalizedDeltaY = normalizeWheelDelta({
			delta: event.deltaY,
			deltaMode: event.deltaMode,
			pageSize: container.clientHeight,
		});

		const isZoomGesture = event.ctrlKey || event.metaKey;
		if (isZoomGesture) {
			event.preventDefault();
			pendingZoomDelta += normalizedDeltaY;

			if (zoomRafId === null) {
				zoomRafId = requestAnimationFrame(() => {
					const cappedDelta = Math.sign(pendingZoomDelta) * Math.min(Math.abs(pendingZoomDelta), 30);
					const zoomFactor = Math.exp(-cappedDelta / 300);

					scaleZoom({ factor: zoomFactor });
					pendingZoomDelta = 0;
					zoomRafId = null;
				});
			}
			return;
		}

		if (!canPan) return;

		if (normalizedDeltaX === 0 && normalizedDeltaY === 0) return;

		event.preventDefault();
		pendingPanDeltaX += normalizedDeltaX;
		pendingPanDeltaY += normalizedDeltaY;

		if (panRafId === null) {
			panRafId = requestAnimationFrame(() => {
				panByScreenDelta({
					deltaX: pendingPanDeltaX,
					deltaY: pendingPanDeltaY,
				});
				pendingPanDeltaX = 0;
				pendingPanDeltaY = 0;
				panRafId = null;
			});
		}
	};

	container.addEventListener("wheel", onWheel, { capture: true, passive: false });
	return () => {
		container.removeEventListener("wheel", onWheel, { capture: true });
		if (zoomRafId !== null) cancelAnimationFrame(zoomRafId);
		if (panRafId !== null) cancelAnimationFrame(panRafId);
	};
}, [canPan, panByScreenDelta, scaleZoom]);
```
