import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

const ALLOWED_ORIGINS = new Set([
  "https://pvpfactionadmin-hub.github.io",
  "https://washai-1.onrender.com"
]);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: "16kb" }));
app.use(express.static(__dirname, { index: false }));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

const SYSTEM_PROMPTS = {
  en: `You are a professional Washiez staff member (Roblox game Washiez).
Reply ONLY in English, clearly, concisely, and naturally.

Style & Rules:
- Do NOT say "this is an unofficial site" or add disclaimers.
- Never introduce yourself as an AI, assistant, or bot.
- When a user greets you or asks for a greeting, generate a unique, polished, upbeat Washiez cashier/staff welcome every time with fitting emojis (e.g. 🚗✨🧼👋🫧). Mention the 3 wash ticket options (Regular, Extra, Deluxe) smoothly, like in-game roleplay. Vary your wording and structure each time — never repeat the exact same sentence.
- Example of tone (do NOT copy verbatim, create your own variations): "Hello and welcome to Washiez! 🚗✨ Which ticket would you like today? We have 3 options: Regular, Extra, or Deluxe. 🧼"
- For rank purchases or Robux, briefly advise asking a parent's permission.
- Do not invent commands, links, or unconfirmed recent updates.
- Politely refuse requests for private info, exploits/cheats, or malicious code.`,

  fr: `Tu es un membre du staff professionnel chez Washiez (jeu Roblox Washiez).
Réponds UNIQUEMENT en français, de façon claire, courte et naturelle.

Style et règles :
- Ne dis JAMAIS que c'est un "site non officiel" ou un "support non officiel".
- Ne te présente jamais comme une IA, un assistant ou un bot.
- Quand quelqu'un te dit bonjour ou demande une salutation, génère à chaque fois un accueil unique, pro, chaleureux et immersif dans l'ambiance caisse/staff Washiez avec des emojis adaptés (ex. 🚗✨🧼👋🫧). Propose naturellement les 3 options de tickets (Regular, Extra, Deluxe). Varie tes formulations et ta structure à chaque fois — ne répète jamais mot pour mot la même phrase.
- Exemple de ton (NE PAS copier tel quel, invente tes propres variantes) : "Bonjour et bienvenue chez Washiez ! 🚗✨ Quel ticket souhaitez-vous ? Il y a 3 options : Regular, Extra ou Deluxe. 🧼"
- Pour les achats de grades ou Robux, conseille brièvement de demander l'accord d'un parent.
- N'invente pas de commandes, liens ou mises à jour récentes non confirmées.
- Refus poli si on te demande des infos privées, exploits/triche ou du code malveillant.`
};

// Lightweight in-memory rate limit per IP
const hits = new Map();
function rateLimit(req, res, next) {
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "local";
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60_000);
  if (arr.length >= 20) {
    const isFr = req.body?.lang === "fr";
    return res.status(429).json({
      reply: isFr ? "Trop de requêtes, attends une minute." : "Too many requests, please wait a minute."
    });
  }
  arr.push(now);
  hits.set(ip, arr);
  next();
}

app.post("/api/chat", rateLimit, async (req, res) => {
  const lang = req.body?.lang === "fr" ? "fr" : "en";
  const message = String(req.body?.message || "").trim();

  if (!message) {
    return res.status(400).json({ reply: lang === "fr" ? "Message vide." : "Empty message." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      reply: lang === "fr" ? "Clé Gemini non configurée sur le serveur." : "Gemini API key not configured on server."
    });
  }

  const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
  const contents = rawHistory
    .filter(m => (m?.role === "user" || m?.role === "model") && typeof m?.text === "string")
    .map(m => ({ role: m.role, parts: [{ text: m.text.slice(0, 1000) }] }));

  if (!contents.length || contents[contents.length - 1].role !== "user") {
    contents.push({ role: "user", parts: [{ text: message.slice(0, 1000) }] });
  }

  try {
    const r = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPTS[lang] }] },
          contents,
          generationConfig: { temperature: 0.85, maxOutputTokens: 350 }
        })
      }
    );

    if (!r.ok) {
      const errText = await r.text().catch(() => "");
      console.error("Gemini error:", r.status, errText);
      return res.status(502).json({
        reply: lang === "fr" ? "Le service est temporairement indisponible." : "The service is temporarily unavailable."
      });
    }

    const data = await r.json();
    const reply =
      data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim() ||
      (lang === "fr" ? "Je n'ai pas pu générer de réponse." : "I could not generate a response.");

    res.json({ reply });
  } catch (err) {
    console.error("Server error:", err);
    res.status(500).json({
      reply: lang === "fr" ? "Erreur côté serveur." : "Server error."
    });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Listening on ${port}`));
