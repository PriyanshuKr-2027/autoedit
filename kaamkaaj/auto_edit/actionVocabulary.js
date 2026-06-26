'use strict';

const EDIT_ACTIONS = {
  CUT: { params: ['rangeStart', 'rangeEnd'] },
  SET_SPEED: { params: ['rangeStart', 'rangeEnd', 'multiplier'] },
  REMOVE_SILENCE: { params: ['rangeStart', 'rangeEnd'] },
  ADD_CAPTION: { params: ['style'] },
  EMPHASIZE_WORD: { params: ['word', 'style'] },
  ADD_ZOOM: { params: ['scale', 'durationSeconds'] },
  REMOVE_ZOOM: { params: [] },
  ADD_BROLL: { params: ['query', 'durationSeconds'] },
  ADD_MUSIC: { params: ['mood', 'query'] },
  CHANGE_MUSIC: { params: ['mood', 'query'] },
  LOWER_MUSIC: { params: ['volumePercent'] },
  ADD_SOUND_EFFECT: { params: ['query'] },
  ADD_TRANSITION: { params: ['style'] },
  FACE_TRACK: { params: [] },
  AUTO_REFRAME: { params: ['aspectRatio'] },
  SPLIT_SCREEN: { params: ['speakerIds'] },
  HIGHLIGHT_MOMENT: { params: ['score'] },
  THUMBNAIL_CANDIDATE: { params: ['reason'] },
  ADD_VOICEOVER: { params: ['script', 'voice'] },
  DENOISE_AUDIO: { params: ['mode'] },
  ADD_CHAPTER_MARKER: { params: ['title'] },
};

module.exports = { EDIT_ACTIONS };
