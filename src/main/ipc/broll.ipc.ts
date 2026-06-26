import { ipcMain, BrowserWindow } from 'electron'
import { searchBroll, downloadBrollAsset, searchPexels, searchPixabay } from '../services/broll.service'
import { getCached, setCached } from '../services/apiCache.service'
import { appEnv } from '../services/appEnv.service'

export function registerBrollHandlers() {
  ipcMain.handle('broll:search', async (_e, { query, manifest, opts }) => {
    const cacheKey = `broll:${query}:${JSON.stringify(opts ?? {})}`
    const cached = await getCached(cacheKey, 'pexels')
    if (cached) return cached
    const results = await searchBroll(query, manifest, opts)
    await setCached(cacheKey, results, 'pexels')
    return results
  })

  ipcMain.handle('stock:searchVideos', async (_e, { query, source, opts }) => {
    const cacheKey = `stock:${source}:${query}:${JSON.stringify(opts ?? {})}`
    const cached = await getCached(cacheKey, source)
    if (cached) return cached
    const results = source === 'pexels'
      ? await searchPexels(query, opts)
      : await searchPixabay(query, opts)
    await setCached(cacheKey, results, source)
    return results
  })

  ipcMain.handle('broll:download', async (event, { result, outputDir }) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const jobId = result.id
    return downloadBrollAsset(result, outputDir ?? appEnv.getTempDir(), (pct) =>
      win.webContents.send('job:progress', { jobId, stage: 'Downloading B-Roll...', percent: pct })
    )
  })
}
