import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "public")));

const SYSTEM_PROMPT = `Tu es l'assistant d'un site de fan NON OFFICIEL pour le jeu Roblox Washiez.
Réponds en français, de façon claire, courte et utile.
Règles :
- Rappelle en cas de doute que ce n'est pas un support officiel.
- Pour les achats de grades / Robux, conseille de demander l'accord d'un parent.
- N'invente pas de commandes, liens ou mises à jour récentes non confirmées.
- Refus poli si on te demande des infos privées, exploits/triche ou du code malveillant.`;

// Rate-limit léger en mémoire par IP
const hits = new Map();
function rateLimit(req, res, next) {
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "local";
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60_000);
  if (arr.length >= 20) return res.status(429).json({ reply: "Trop de requêtes, attends une minute." });
  arr.push(now);
  hits.set(ip, arr);
  next();
}

app.post("/api/chat", rateLimit, async (req, res) => {
  const message = String(req.body?.message || "").trim();
  if (!message) return res.status(400).json({ reply: "Message vide." });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ reply: "Clé Gemini non configurée sur le serveur." });
  }

  const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
  const contents = rawHistory
    .filter(m => (m?.role === "user" || m?.role === "model") && typeof m?.text === "string")
    .map(m => ({ role: m.role, parts: [{ text: m.text.slice(0, 1000) }] }));

  try {
    const r = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents,
          generationConfig: { temperature: 0.4, maxOutputTokens: 350 }
        })
      }
    );

    if (!r.ok) {
      return res.status(502).json({ reply: "Gemini est temporairement indisponible." });
    }

    const data = await r.json();
    const reply =
      data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim() ||
      "Je n'ai pas pu générer de réponse.";

    res.json({ reply });
  } catch {
    res.status(500).json({ reply: "Erreur côté serveur." });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Listening on ${port}`));
