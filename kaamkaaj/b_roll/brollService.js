const { runPythonScript } = require('./pythonBridge')
const sharpService = require('./sharpService')
const ffmpegService = require('./ffmpeg')
const path = require('path')
const fs = require('fs')
const { v4: uuid } = require('uuid')
const { searchStockFootage } = require('./stockFootageService')

const tempDir = path.join(__dirname, '..', '..', 'temp')

function extractKeywords(sentence) {
  const stopwords = new Set([
    'i', 'me', 'my', 'myself', 'we', 'our', 'ours', 'ourselves', 'you', 'your', 'yours',
    'yourself', 'yourselves', 'he', 'him', 'his', 'himself', 'she', 'her', 'hers',
    'herself', 'it', 'its', 'itself', 'they', 'them', 'their', 'theirs', 'themselves',
    'what', 'which', 'who', 'whom', 'this', 'that', 'these', 'those', 'am', 'is', 'are',
    'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does',
    'did', 'doing', 'a', 'an', 'the', 'and', 'but', 'if', 'or', 'because', 'as', 'until',
    'while', 'of', 'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into',
    'through', 'during', 'before', 'after', 'above', 'below', 'to', 'from', 'up', 'down',
    'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'then', 'once', 'here',
    'there', 'when', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more',
    'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so',
    'than', 'too', 'very', 's', 't', 'can', 'will', 'just', 'don', 'should', 'now'
  ]);
  
  const clean = sentence.toLowerCase().replace(/[^\w\s]/g, ' ');
  const words = clean.split(/\s+/).filter(w => w.length > 2 && !stopwords.has(w));
  return words.slice(0, 4).join(' ') || sentence;
}

async function extractBRollFromVideo(videoPath, count = 10) {
  const outputDir = path.join(tempDir, `broll_${uuid()}`)
  fs.mkdirSync(outputDir, { recursive: true })
  const result = await runPythonScript('broll_extract.py', [videoPath, outputDir, String(count)], 120000)
  // Generate thumbnails for each extracted clip
  for (const clip of result.clips) {
    const thumb = await sharpService.extractFrame(clip.filePath, 1)
    clip.thumbUrl = `http://localhost:3001/temp/${path.basename(thumb)}`
    clip.videoUrl = `http://localhost:3001/temp/${path.basename(clip.filePath)}`
    
    // Tag the clip
    try {
      clip.caption = await tagVideo(clip.filePath)
    } catch (err) {
      console.error('Failed to auto-tag extracted clip:', err)
      clip.caption = ''
    }
  }
  return result.clips
}

async function matchBRollToTranscript(words, libraryPaths) {
  const wordsFile = path.join(tempDir, `words_${uuid()}.json`)
  fs.writeFileSync(wordsFile, JSON.stringify(words))
  // Create temp library dir with symlinks or copies
  const libDir = path.join(tempDir, `broll_lib_${uuid()}`)
  fs.mkdirSync(libDir, { recursive: true })
  libraryPaths.forEach((p, i) => {
    const ext = path.extname(p)
    fs.copyFileSync(p, path.join(libDir, `clip_${i}${ext}`))
  })
  
  const result = await runPythonScript('broll_match.py', [wordsFile, libDir, '3'], 120000)
  const suggestions = result.suggestions || []

  // Map matched files back to original library paths
  suggestions.forEach(s => {
    s.source = 'local';
    s.brollMatches.forEach(m => {
      const matchName = path.basename(m.filePath);
      const matchIndex = parseInt(matchName.replace('clip_', ''), 10);
      if (!isNaN(matchIndex) && libraryPaths[matchIndex]) {
        m.filePath = libraryPaths[matchIndex];
      }
    });
  });

  // Fallback to stock footage for suggestions with no good matches
  for (const s of suggestions) {
    const hasGoodMatch = s.brollMatches.some(m => m.score >= 0.3);
    if (!hasGoodMatch) {
      const keywords = extractKeywords(s.sentenceText);
      try {
        const stockResults = await searchStockFootage(keywords, 3);
        if (stockResults && stockResults.length > 0) {
          s.brollMatches = stockResults.map(stock => ({
            filePath: stock.downloadUrl,
            score: 0.85,
            label: stock.source === 'pexels' ? 'Pexels' : 'Pixabay',
            source: stock.source,
            previewImage: stock.previewImage,
            thumbUrl: stock.previewImage,
            duration: stock.duration,
            downloadUrl: stock.downloadUrl,
            isStock: true
          }));
          s.source = 'stock';
        }
      } catch (err) {
        console.error(`Failed to fetch stock footage fallback for keywords "${keywords}":`, err);
      }
    }
  }

  return suggestions;
}

async function tagVideo(videoPath) {
  try {
    const info = await ffmpegService.getVideoInfo(videoPath);
    const middleTime = (info.duration || 2) / 2;
    const framePath = await sharpService.extractFrame(videoPath, middleTime);
    
    const result = await runPythonScript('florence_tag.py', [framePath, '--task', 'DETAILED_CAPTION'], 120000);
    
    // Clean up frame path
    try {
      if (fs.existsSync(framePath)) {
        fs.unlinkSync(framePath);
      }
    } catch (err) {
      console.warn('Failed to clean up extracted frame for Florence tagging:', err.message);
    }
    
    const key = '<DETAILED_CAPTION>';
    const data = result[key] || result[Object.keys(result)[0]] || '';
    return typeof data === 'string' ? data : JSON.stringify(data);
  } catch (err) {
    console.error(`Error tagging video ${videoPath}:`, err);
    return '';
  }
}

module.exports = { extractBRollFromVideo, matchBRollToTranscript, tagVideo }
