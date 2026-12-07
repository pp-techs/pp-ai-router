---
"server": minor
"web": minor
---

Add 18 vendor provider types (OpenAI, OpenRouter, Google Gemini, xAI, Groq, Cerebras, DeepSeek, Mistral, Together AI, Fireworks AI, Z.AI, Moonshot AI, MiniMax, Hugging Face, NVIDIA NIM, Vercel AI Gateway, Baseten, Xiaomi MiMo) with requests adjusted to each vendor (partly adapted from earendil-works/pi), and show provider logos in the admin UI. Messages clients now also receive reasoning that an upstream reports as `reasoning`, and Moonshot's cached tokens are counted. `openai-compat` providers send requests as before.
