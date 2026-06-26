/**
 * Caption Renderer Service
 * Formats transcribed word arrays into SubStation Alpha (.ass) subtitle files.
 */

/**
 * Format seconds into ASS timestamp: H:MM:SS.cc
 */
function formatTime(secs) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  const cs = Math.floor((secs % 1) * 100);
  return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
}

/**
 * Groups an array of word objects into chunks/lines.
 * @param {Array} words - Array of { word, start, end }
 * @param {number} maxWords - Maximum words per line
 * @returns {Array} - Array of { words[], startTime, endTime, text }
 */
function groupWordsIntoLines(words, maxWords = 5) {
  const groups = [];
  for (let i = 0; i < words.length; i += maxWords) {
    const chunk = words.slice(i, i + maxWords);
    groups.push({
      words: chunk,
      startTime: chunk[0].start,
      endTime: chunk[chunk.length - 1].end,
      text: chunk.map(w => w.word).join(' ')
    });
  }
  return groups;
}

/**
 * Generates ASS file content from an array of words.
 * @param {Array} words - Array of { word, start, end }
 * @param {string} stylePreset - Name of the preset (NeonPop, HinglishFire, etc.)
 * @param {number} videoWidth - Width of the video
 * @param {number} videoHeight - Height of the video
 * @returns {string} - Complete ASS file content
 */
function getWordStylePrefix(w, stylePreset) {
  let prefix = '';
  if (w.bold) {
    prefix += '{\\b1}';
  }
  if (w.color) {
    let hex = w.color.replace('#', '');
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    const r = hex.substring(0, 2);
    const g = hex.substring(2, 4);
    const b = hex.substring(4, 6);
    const assHex = `${b}${g}${r}`;
    prefix += `{\\c&H${assHex}&}`;
  }
  if (w.scale && w.scale !== 1.0) {
    let baseSize = 72;
    if (stylePreset === 'HinglishFire' || stylePreset === 'HindiViral') baseSize = 68;
    else if (stylePreset === 'BoldDevanagari') baseSize = 64;
    else if (stylePreset === 'CleanMinimal' || stylePreset === 'Corporate') baseSize = 60;
    else if (stylePreset === 'ReelBold' || stylePreset === 'GamingHype') baseSize = 80;
    else if (stylePreset === 'TypewriterSlide') baseSize = 54;
    const size = Math.round(baseSize * w.scale);
    prefix += `{\\fs${size}}`;
  }
  return prefix;
}

function getWordStyleSuffix(w) {
  if (w.color || (w.scale && w.scale !== 1.0)) {
    return '{\\r}';
  }
  if (w.bold) {
    return '{\\b0}';
  }
  return '';
}

function formatWordASS(w, stylePreset) {
  const prefix = getWordStylePrefix(w, stylePreset);
  const suffix = getWordStyleSuffix(w);
  let fontTag = '';

  if (stylePreset === 'HindiViral') {
    const isDev = /[\u0900-\u097F]/.test(w.word || '');
    if (isDev) {
      fontTag = '{\\fnNoto Sans Devanagari\\c&HFFFFFF&\\3c&H000000&\\b1}';
    } else {
      fontTag = '{\\fnAnton\\c&H0022FF&\\3c&H0066FF&\\b1}';
    }
  } else if (stylePreset === 'Corporate') {
    fontTag = '{\\fnMontserrat\\c&HFFFFFF&\\3c&H000000&\\b1}';
  } else if (stylePreset === 'GamingHype') {
    const isKey = w.isKeyWord || w.color === '#ff2200' || w.bold;
    const colorHex = isKey ? '0022FF' : 'FFFFFF';
    fontTag = `{\\fnImpact\\c&H${colorHex}&\\3c&H000000&}`;
  } else if (stylePreset === 'KaraokeGlow') {
    fontTag = '{\\fnBangers}';
  } else if (stylePreset === 'TypewriterSlide') {
    fontTag = '{\\fnJetBrains Mono\\c&HFFFFFF&}';
  }

  let result = fontTag + prefix + w.word + suffix;
  if (w.emoji) {
    result += ' ' + w.emoji;
  }
  return result;
}

function generateASS(words, stylePreset, videoWidth, videoHeight) {
  const groups = groupWordsIntoLines(words, 5);

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: NeonPop,Bangers,72,&H0000FFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,2,2,10,10,80,1
Style: HinglishFire,Anton,68,&H000055FF,&H00FFFFFF,&H0000008B,&H00000000,1,0,0,0,100,100,0,0,1,4,3,2,10,10,80,1
Style: BoldDevanagari,Noto Sans Devanagari,64,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,4,0,0,2,10,10,60,1
Style: CleanMinimal,Montserrat,60,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,2,1,2,10,10,80,1
Style: ReelBold,Impact,80,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,5,0,2,10,10,80,1
Style: HindiViral,Anton,68,&H000055FF,&H00FFFFFF,&H0000008B,&H00000000,1,0,0,0,100,100,0,0,1,4,3,2,10,10,80,1
Style: Corporate,Montserrat,60,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,1,1,2,10,10,60,1
Style: GamingHype,Impact,80,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,5,0,2,10,10,80,1
Style: KaraokeGlow,Bangers,72,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,2,2,10,10,80,1
Style: TypewriterSlide,JetBrains Mono,54,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,80,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  let events = '';
  for (const group of groups) {
    const startStr = formatTime(group.startTime);
    const endStr = formatTime(group.endTime);
    let dialogueText = '';

    if (stylePreset === 'NeonPop' || stylePreset === 'HinglishFire' || stylePreset === 'KaraokeGlow' || stylePreset === 'HindiViral') {
      let lastWordEnd = group.startTime;
      for (let i = 0; i < group.words.length; i++) {
        const w = group.words[i];
        const gap = w.start - lastWordEnd;
        const dur = w.end - w.start;
        
        // Handle gap spaces with karaoke timing
        if (i > 0) {
          if (gap > 0) {
            dialogueText += `{\\k${Math.round(gap * 100)}} `;
          } else {
            dialogueText += ' ';
          }
        }
        
        // Add karaoke tag and style formatting for the word duration
        const prefix = getWordStylePrefix(w, stylePreset);
        const suffix = getWordStyleSuffix(w);
        const emojiStr = w.emoji ? ` ${w.emoji}` : '';
        dialogueText += `{\\k${Math.round(dur * 100)}}${prefix}${w.word}${suffix}${emojiStr}`;
        lastWordEnd = w.end;
      }
    } else {
      const formattedWords = (group.words || []).map(w => {
        let wordText = w.word;
        if (stylePreset === 'ReelBold' || stylePreset === 'GamingHype') {
          wordText = wordText.toUpperCase();
        }
        return formatWordASS({ ...w, word: wordText }, stylePreset);
      });
      dialogueText = formattedWords.join(' ');
      if (stylePreset === 'CleanMinimal' || stylePreset === 'Corporate') {
        dialogueText = `{\\fad(150,150)}${dialogueText}`;
      }
    }

    events += `Dialogue: 0,${startStr},${endStr},${stylePreset},,0,0,0,,${dialogueText}\n`;
  }

  return header + events;
}

module.exports = {
  generateASS,
  groupWordsIntoLines,
  formatTime
};
