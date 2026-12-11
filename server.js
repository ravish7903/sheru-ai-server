// Sheru AI Server — Node 18+. कोई voice/photo save नहीं होती।
const express = require('express');
const app = express();
const KEY = process.env.GEMINI_API_KEY;
const CHAT = process.env.CHAT_MODEL || 'gemini-3.5-flash-lite';
const TTS = process.env.TTS_MODEL || 'gemini-3.8-flash-lite-tts';
const IMG = process.env.IMAGE_MODEL || 'gemini-3.1-flash-image';

app.use(express.json({ limit: '12mb' }));
app.get('/', (q, r) => r.sendFile(__dirname + '/index.html'));
app.get('/sw.js', (q, r) => r.type('js').send(
  "self.addEventListener('fetch',e=>{if(e.request.mode=='navigate')e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open('s').then(x=>x.put('/',c));return r}).catch(()=>caches.match('/')))})"));

const hits = new Map();               // हर user: 30 request/मिनट
setInterval(() => hits.clear(), 60000);
app.set('trust proxy', 1);
app.use((q, r, next) => {
  hits.set(q.ip, (hits.get(q.ip) || 0) + 1);
  hits.get(q.ip) > 30 ? r.status(429).json({}) : next();
});

async function gemini(model, body) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body)
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.status);
  return j.candidates[0].content.parts;
}
const route = (path, fn) => app.post(path, async (q, r) => {
  try { r.json(await fn(q.body)); } catch (e) { console.error(path, e.message); r.status(500).json({}); }
});

route('/chat', async b => {
  const who = b.voice === 'f' ? 'तुम "शेरनी" हो, स्त्रीलिंग में बोलो।' : 'तुम "शेर भाई" हो, user को "मालिक" कहो।';
  const sys = `${who} भाषा: ${b.lang}. छोटा, बोलने लायक जवाब, बिना markdown. सिर्फ JSON दो:
{"heard":"audio में user ने क्या कहा","reply":"जवाब","action":"none|youtube|instagram|facebook|whatsapp|google|maps|camera|image","query":"image हो तो English में वर्णन"}
action सिर्फ तब जब user साफ़ खोलने या इमेज बनाने को कहे। आवाज़ साफ़ न हो तो दोबारा बोलने को कहो।`;
  const parts = [];
  if (b.audio) parts.push({ inlineData: { mimeType: 'audio/wav', data: b.audio } });
  if (b.text) parts.push({ text: String(b.text).slice(0, 4000) });
  if (b.file) parts.push({ inlineData: { mimeType: b.file.mime, data: b.file.data } });
  const out = await gemini(CHAT, {
    systemInstruction: { parts: [{ text: sys }] },
    contents: [...(b.history || []).slice(-8).map(h => ({ role: h.role, parts: [{ text: h.text }] })), { role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json' }
  });
  return JSON.parse(out.map(p => p.text || '').join(''));
});

route('/tts', async b => {
  const out = await gemini(TTS, {
    contents: [{ parts: [{ text: String(b.text).slice(0, 800) }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: b.voice === 'f' ? 'Leda' : 'Charon' } } } }
  });
  return { audio: out.find(p => p.inlineData).inlineData.data };
});

route('/image', async b => {
  const look = b.style === 'Realistic' ? 'photorealistic DSLR photograph, sharp detail, natural light' : b.style + ' style';
  const out = await gemini(IMG, { contents: [{ parts: [{ text: `${String(b.prompt).slice(0, 1000)}, ${look}` }] }] });
  const d = out.find(p => p.inlineData).inlineData;
  return { mime: d.mimeType, data: d.data };
});

app.listen(process.env.PORT || 3000);
