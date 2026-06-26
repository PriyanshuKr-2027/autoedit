const path = require('path');
const fs = require('fs');

let cachedBundleUrl = null;
let isBundling = false;
let bundleQueue = [];

async function getBundleUrl(onProgress) {
  if (cachedBundleUrl) return cachedBundleUrl;
  if (isBundling) return new Promise(resolve => bundleQueue.push(resolve));
  isBundling = true;
  try {
    const { bundle } = require('@remotion/bundler');

    // Dynamically resolve entryPoint relative to workspace root or __dirname
    let entryPoint = path.resolve('apps/web/src/remotion/index.js');
    if (!fs.existsSync(entryPoint)) {
      entryPoint = path.resolve(__dirname, '../../apps/web/src/remotion/index.js');
    }

    console.log('[Remotion] Bundling entryPoint:', entryPoint);

    cachedBundleUrl = await bundle({
      entryPoint,
      onProgress: (p) => onProgress?.(p, 'Bundling...'),
    });
    bundleQueue.forEach(r => r(cachedBundleUrl));
    bundleQueue = [];
    return cachedBundleUrl;
  } finally {
    isBundling = false;
  }
}

async function prewarmBundle() {
  console.log('[Remotion] Pre-warming bundle...');
  try {
    await getBundleUrl();
    console.log('[Remotion] Bundle cache ready');
  } catch (err) {
    console.warn('[Remotion] Prewarm failed (non-fatal):', err.message);
  }
}

module.exports = { getBundleUrl, prewarmBundle };
