const { cerebrasChatCompletion } = require('./cerebrasService.js');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

async function groqChatCompletion(systemPrompt, userPrompt, options = {}) {
  const groqKey = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;
  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
    body: JSON.stringify({
      model: options.model || 'llama-3.3-70b-versatile',
      max_tokens: options.maxTokens || 2000,
      temperature: options.temperature ?? 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Groq error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.choices[0].message.content.trim();
}

async function llmComplete(systemPrompt, userPrompt, options = {}) {
  const errors = [];
  const groqKey = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;

  if (groqKey) {
    try {
      const text = await withTimeout(groqChatCompletion(systemPrompt, userPrompt, options), 15000);
      return { text, provider: 'groq' };
    } catch (e) {
      errors.push(`Groq: ${e.message}`);
    }
  }

  if (process.env.CEREBRAS_API_KEY) {
    try {
      const text = await withTimeout(cerebrasChatCompletion(systemPrompt, userPrompt, options), 15000);
      return { text, provider: 'cerebras' };
    } catch (e) {
      errors.push(`Cerebras: ${e.message}`);
    }
  }

  throw new Error(`All LLM providers failed:\n${errors.join('\n')}`);
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))
  ]);
}

module.exports = {
  llmComplete
};
