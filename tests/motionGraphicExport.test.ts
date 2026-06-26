import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline } from '../src/shared/types/timeline';

test('buildFilterComplex overlays baked motion graphic inputs at their timeline range', () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  Module._load = function patchedLoad(request: string, parent: unknown, isMain: boolean) {
    if (request === 'electron') {
      return {
        app: {
          getPath: () => 'C:/tmp/clipai-test',
        },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  const { buildFilterComplex } = require('../src/main/exporter.service');

  const timeline: Timeline = {
    id: 'tl',
    width: 1920,
    height: 1080,
    fps: 30,
    tracks: [
      {
        id: 'v1',
        name: 'Video 1',
        type: 'video',
        muted: false,
        hidden: false,
        syncLocked: false,
        locked: false,
        clips: [
          {
            id: 'mg-news',
            mediaRef: 'mg-news',
            mediaType: 'motionGraphic',
            startFrame: 90,
            durationFrames: 150,
            trimStartFrame: 0,
            speed: 1,
            transform: { centerX: 0.5, centerY: 0.5, width: 1, height: 1, rotation: 0 },
            crop: { x: 0, y: 0, width: 1, height: 1 },
            opacity: 1,
            volume: 1,
            fadeInFrames: 0,
            fadeOutFrames: 0,
            motionGraphicData: {
              id: 'mg-news',
              name: 'News Bar',
              elements: [],
            },
          },
        ],
      },
    ],
  };

  const result = buildFilterComplex({
    timeline,
    manifest: { assets: {} },
    projectDir: 'C:/project',
    outW: 1920,
    outH: 1080,
    fps: 30,
    startSec: 0,
    durationSec: 10,
    mediaMap: new Map(),
    motionGraphicInputs: [
      {
        clipId: 'mg-news',
        inputIdx: 0,
        startSec: 3,
        endSec: 8,
      },
    ],
  });

  assert.match(
    result.filterScript,
    /\[composite\]\[0:v\]overlay=0:0:enable='between\(t,3\.0000,8\.0000\)'\[mg_mg_news\]/
  );
  assert.equal(result.videoOut, 'mg_mg_news');

  Module._load = originalLoad;
});
