const CEREBRAS_KEY = process.env.CEREBRAS_API_KEY;
const CEREBRAS_URL = 'https://api.cerebras.ai/v1/chat/completions';

async function cerebrasChatCompletion(systemPrompt, userPrompt, options = {}) {
  const res = await fetch(CEREBRAS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${CEREBRAS_KEY}` },
    body: JSON.stringify({
      model: options.model || 'llama-3.3-70b',  // Cerebras model id (no -versatile suffix)
      max_tokens: options.maxTokens || 2000,
      temperature: options.temperature ?? 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Cerebras error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.choices[0].message.content.trim();
}

module.exports = {
  cerebrasChatCompletion
};
