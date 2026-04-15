/**
 * Backend — Agente IA · Claude para Power BI
 * ============================================
 * Servidor Express que recibe datos del Custom Visual,
 * los envía a la API de Claude y devuelve la interpretación.
 *
 * Desplegable en: Azure App Service, Railway, Render, Heroku, etc.
 */

const express = require("express");
const cors = require("cors");
const Anthropic = require("@anthropic-ai/sdk");
require("dotenv").config();

const app = express();

// ── Middlewares ──────────────────────────────────────────────────────────────
const corsOptions = {
    origin: "*",
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept", "Origin"],
    optionsSuccessStatus: 204,
};
app.use(cors(corsOptions));
app.options("*", cors(corsOptions)); // Responde explícitamente al preflight
app.use(express.json({ limit: "2mb" }));

// ── Cliente de Anthropic ─────────────────────────────────────────────────────
const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
});

// ── Endpoint principal ───────────────────────────────────────────────────────
/**
 * POST /analyze
 * Body: {
 *   question: string        — pregunta del usuario
 *   dataSummary: string     — resumen de datos extraídos del visual
 *   history: Message[]      — historial de conversación (últimas rondas)
 * }
 */
app.post("/analyze", async (req, res) => {
    const { question, dataSummary, history = [] } = req.body;

    // Validación básica
    if (!question || typeof question !== "string") {
        return res.status(400).json({ error: "El campo 'question' es requerido." });
    }
    if (!dataSummary || typeof dataSummary !== "string") {
        return res
            .status(400)
            .json({ error: "El campo 'dataSummary' es requerido." });
    }

    // ── System prompt ────────────────────────────────────────────────────────
    const systemPrompt = `Eres un analista de datos experto integrado en Power BI.
Tu función es ayudar a los usuarios a interpretar y sacar conclusiones de los datos que están viendo en sus reportes.

DATOS ACTUALES DEL REPORTE (extraídos del visual):
---
${dataSummary}
---

INSTRUCCIONES:
- Responde siempre en español, de forma clara y directa.
- Sé específico: usa números, porcentajes y comparaciones concretas.
- Detecta tendencias, valores atípicos o patrones relevantes.
- Si la pregunta es ambigua, interpreta la intención más probable.
- Si la pregunta no guarda relación con los datos, indícalo amablemente y sugiere qué preguntas sí puedes responder.
- Usa un máximo de 3-4 párrafos cortos o puntos clave; evita respuestas excesivamente largas.
- No inventes datos que no estén presentes en el contexto.`;

    try {
        // Construir historial de mensajes (máx 6 mensajes = 3 turnos)
        const messages = [
            ...history
                .slice(-6)
                .filter(
                    (m) =>
                        m.role === "user" || m.role === "assistant"
                )
                .map((m) => ({
                    role: m.role,
                    content: String(m.content),
                })),
            { role: "user", content: question },
        ];

        // ── Llamada a Claude ──────────────────────────────────────────────
        const response = await anthropic.messages.create({
            model: process.env.CLAUDE_MODEL || "claude-opus-4-6",
            max_tokens: 1024,
            system: systemPrompt,
            messages: messages,
        });

        const answer =
            response.content?.[0]?.text?.trim() ||
            "No se pudo generar una respuesta.";

        console.log(
            `[${new Date().toISOString()}] Q: "${question.slice(0, 80)}..." | Tokens: ${response.usage?.input_tokens}in / ${response.usage?.output_tokens}out`
        );

        return res.json({ answer });
    } catch (err) {
        console.error(`[ERROR] ${new Date().toISOString()}:`, err.message);

        // Errores específicos de Anthropic
        if (err?.status === 401) {
            return res.status(500).json({
                error: "API key de Anthropic inválida. Verifica tu variable ANTHROPIC_API_KEY.",
            });
        }
        if (err?.status === 429) {
            return res.status(429).json({
                error: "Límite de velocidad alcanzado. Espera unos segundos y vuelve a intentarlo.",
            });
        }

        return res.status(500).json({
            error: `Error interno: ${err.message}`,
        });
    }
});

// ── Health check ─────────────────────────────────────────────────────────────
app.get("/health", (_req, res) => {
    res.json({
        status: "ok",
        model: process.env.CLAUDE_MODEL || "claude-opus-4-6",
        timestamp: new Date().toISOString(),
    });
});

// ── Iniciar servidor ─────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`✅ Servidor escuchando en http://localhost:${PORT}`);
    console.log(`   Modelo: ${process.env.CLAUDE_MODEL || "claude-opus-4-6"}`);
    console.log(
        `   API Key configurada: ${process.env.ANTHROPIC_API_KEY ? "✅ Sí" : "❌ No — define ANTHROPIC_API_KEY"}`
    );
});
