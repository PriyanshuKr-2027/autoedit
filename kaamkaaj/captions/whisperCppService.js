async function transcribeWithWhisperCpp(audioPath, language) {
  throw new Error("whisper.cpp binary not found or not configured in this environment");
}

module.exports = {
  transcribeWithWhisperCpp
};
