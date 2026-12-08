import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_CHARS = 14 * 1024 * 1024; // ~10.5MB decoded binary max

interface AnalyzePageRequest {
  imageBase64?: unknown;
  mimeType?: unknown;
  pageNumber?: unknown;
  totalPages?: unknown;
  previousSectionContext?: unknown;
  highlighterColorHint?: unknown;
}

interface ExtractedItem {
  rawText: string;
  elementType: string;
  needsReview: boolean;
  reviewReason: string;
}

interface ExtractedSection {
  label: string;
  kind: 'tramo' | 'subtramo';
  isContinuation: boolean;
  items: ExtractedItem[];
}

interface ExtractedPageResult {
  pageSummary: string;
  sections: ExtractedSection[];
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeShortText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseErrorStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const maybeStatus = (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (typeof maybeStatus === 'number') {
      return maybeStatus;
    }
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string') {
      if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) return 429;
      if (message.includes('403') || message.includes('PERMISSION_DENIED')) return 403;
      if (message.includes('400') || message.includes('API_KEY_INVALID')) return 400;
      if (message.includes('503') || message.includes('UNAVAILABLE')) return 503;
    }
  }
  return 500;
}

const SYSTEM_INSTRUCTION = `Eres un ingeniero especialista en replanteos FTTH y lectura de planos de SUC (Solicitud de Uso Compartido) en España.
Analizas imágenes de páginas de planos PDF (a menudo escaneados, rotados o compuestos por recortes pegados).

TU OBJETIVO:
Extraer ÚNICAMENTE el recorrido de red marcado a mano con rotulador fluorescente (amarillo, verde, rosa, naranja o azul) siguiendo fielmente el orden del trazo, agrupado por tramos generales y subtramos de detalle.

REGLAS ESTRICTAS DE LECTURA Y FORMATO:
1. SOLO TRAZADO FLUORESCENTE:
   - Sigue exclusivamente la línea o marcas hechas con rotulador fluorescente.
   - Ignora cámaras, arquetas, CRs, postes y textos que NO formen parte del recorrido subrayado/resaltado.
   - Respeta el orden espacial exacto del trazo fluorescente (siguiendo el sentido del recorrido, numeración de tramos o flechas).

2. AGRUPACIÓN EN TRAMOS Y SUBTRAMOS:
   - Identifica las etiquetas de tramo general ("Tramo 1", "Tramo 2", etc.) y subtramos de detalle ("Tramo 1.1", "Tramo 1.2", etc.).
   - Formato obligatorio de etiqueta para tramo general: "Tramo X:" (con dos puntos al final, p. ej. "Tramo 1:").
   - Formato obligatorio de etiqueta para subtramo: "Tramo X.Y" (sin dos puntos al final, p. ej. "Tramo 1.1", "Tramo 1.2").
   - Si una página continúa un tramo o subtramo de la página anterior sin repetir encabezado explícito, usa el contexto previo indicado y marca isContinuation = true.

3. NOMENCLATURA EXACTA DE ELEMENTOS (RESPETANDO ESPACIOS EN ID):
   - Cámaras / Arquetas / CR: p. ej. "CR9 (ID 11227415)", "CR6 (ID 11227356)", "CR5".
   - Postes: p. ej. "L1787015 N108 (ID11357340)" o "L1787015 N108 (ID 11357340)".
   - ¡MUY IMPORTANTE!: Respeta EXACTAMENTE si lleva espacio o no después de "ID" según aparezca escrito en el plano (no cambies "(ID11357340)" a "(ID 11357340)" ni al revés).
   - No añadas guiones, viñetas, numeraciones ni prefijos decorativos en rawText.

4. PROHIBIDO INVENTAR DATOS NI IDs:
   - NUNCA inventes dígitos ni completes IDs por suposición.
   - Si un elemento tiene código visible (p. ej. "CR5") pero NO tiene ID en el plano o el ID está cortado/totalmente ilegible, pon solo "CR5". Si parece haber un ID pero es borroso o está tapado por el rotulador, marca needsReview = true e indica el motivo en reviewReason.
   - Si el propio código o parte de un ID tiene dígitos dudosos, transcribe solo lo seguro o indica "?" en los dígitos ilegibles y marca needsReview = true con el motivo exacto.

5. PÁGINAS SIN TRAZADO:
   - Si la página es una portada, índice, leyenda o no tiene ningún trazado fluorescente, devuelve sections vacío ([]) y explícalo brevemente en pageSummary.`;

async function callGeminiWithRetry(
  ai: GoogleGenAI,
  base64Data: string,
  mimeType: string,
  promptText: string
): Promise<ExtractedPageResult> {
  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: promptText,
            },
          ],
        },
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.HIGH,
          },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              pageSummary: {
                type: Type.STRING,
                description:
                  'Resumen breve en español de los tramos y elementos detectados en esta página.',
              },
              sections: {
                type: Type.ARRAY,
                description:
                  'Tramos y subtramos en orden de recorrido siguiendo el rotulador fluorescente.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: {
                      type: Type.STRING,
                      description:
                        'Etiqueta normalizada: "Tramo X:" para general o "Tramo X.Y" para subtramo.',
                    },
                    kind: {
                      type: Type.STRING,
                      description: '"tramo" o "subtramo".',
                    },
                    isContinuation: {
                      type: Type.BOOLEAN,
                      description:
                        'True si continúa una sección previa sin encabezado propio en la página.',
                    },
                    items: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          rawText: {
                            type: Type.STRING,
                            description:
                              'Línea exacta del elemento (ej. "CR9 (ID 11227415)", "CR5", "L1787015 N108 (ID11357340)").',
                          },
                          elementType: {
                            type: Type.STRING,
                            description: '"CR", "Poste", "Arqueta" u "Otro".',
                          },
                          needsReview: {
                            type: Type.BOOLEAN,
                            description:
                              'True si algún carácter, código o ID es dudoso, borroso o está tapado.',
                          },
                          reviewReason: {
                            type: Type.STRING,
                            description:
                              'Motivo breve de revisión en español o cadena vacía si es completamente legible.',
                          },
                        },
                        required: ['rawText', 'elementType', 'needsReview', 'reviewReason'],
                      },
                    },
                  },
                  required: ['label', 'kind', 'isContinuation', 'items'],
                },
              },
            },
            required: ['pageSummary', 'sections'],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as Partial<ExtractedPageResult>;

      const sections: ExtractedSection[] = Array.isArray(parsed.sections)
        ? parsed.sections
            .filter((sec) => sec && typeof sec.label === 'string')
            .map((sec) => ({
              label: sec.label.trim(),
              kind: sec.kind === 'subtramo' || /\d+\.\d+/.test(sec.label) ? 'subtramo' : 'tramo',
              isContinuation: Boolean(sec.isContinuation),
              items: Array.isArray(sec.items)
                ? sec.items
                    .filter((item) => item && typeof item.rawText === 'string' && item.rawText.trim() !== '')
                    .map((item) => ({
                      rawText: item.rawText.trim(),
                      elementType: typeof item.elementType === 'string' ? item.elementType.trim() : 'Otro',
                      needsReview: Boolean(item.needsReview),
                      reviewReason: typeof item.reviewReason === 'string' ? item.reviewReason.trim() : '',
                    }))
                : [],
            }))
        : [];

      return {
        pageSummary:
          typeof parsed.pageSummary === 'string' && parsed.pageSummary.trim()
            ? parsed.pageSummary.trim()
            : 'Página analizada.',
        sections,
      };
    } catch (err) {
      lastError = err;
      const status = parseErrorStatus(err);
      if ((status === 429 || status === 503) && attempt < maxAttempts) {
        await sleep(900 * Math.pow(2, attempt - 1));
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/analyze-plan', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error:
          'No se encontró la clave de Gemini en el servidor. Configura GEMINI_API_KEY en el panel Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as AnalyzePageRequest;

    if (typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      res.status(400).json({ error: 'Falta la imagen renderizada de la página del plano.' });
      return;
    }

    const mimeType =
      typeof body.mimeType === 'string' && ALLOWED_MIME_TYPES.has(body.mimeType)
        ? body.mimeType
        : 'image/jpeg';

    const rawBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z+.-]+;base64,/, '').trim();
    if (!rawBase64 || rawBase64.length > MAX_BASE64_CHARS || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
      res.status(400).json({
        error: 'El formato o tamaño de la imagen supera el límite permitido para el análisis.',
      });
      return;
    }

    const pageNumber =
      typeof body.pageNumber === 'number' && Number.isInteger(body.pageNumber) && body.pageNumber > 0
        ? body.pageNumber
        : 1;
    const totalPages =
      typeof body.totalPages === 'number' && Number.isInteger(body.totalPages) && body.totalPages > 0
        ? body.totalPages
        : pageNumber;

    const previousContext = sanitizeShortText(body.previousSectionContext, 120);
    const colorHint = sanitizeShortText(body.highlighterColorHint, 32);

    const promptParts = [
      `Analiza la página ${pageNumber} de ${totalPages} de este plano SUC de FTTH.`,
      colorHint && colorHint !== 'auto'
        ? `Prioriza el trazado subrayado con rotulador fluorescente de color ${colorHint}.`
        : 'Detecta el recorrido marcado con rotulador fluorescente (amarillo, verde, rosa, naranja o azul).',
      previousContext
        ? `Contexto de la página anterior (por si el tramo continúa sin repetir cabecera): ${previousContext}.`
        : '',
      'Extrae en orden de trazo los tramos ("Tramo X:"), subtramos ("Tramo X.Y") y cada CR/arqueta/poste con su ID exacto (respetando si lleva o no espacio tras "ID"). No inventes IDs ni datos ilegibles.',
    ].filter(Boolean);

    try {
      const result = await callGeminiWithRetry(ai, rawBase64, mimeType, promptParts.join('\n'));
      res.json({
        pageNumber,
        ...result,
      });
    } catch (err) {
      const status = parseErrorStatus(err);
      if (status === 429) {
        res.status(429).json({
          error:
            'Límite temporal de peticiones alcanzado al analizar el plano. Espera unos segundos y reintenta.',
        });
        return;
      }
      if (status === 403 || status === 400) {
        res.status(status).json({
          error:
            'Error de autenticación o configuración de Gemini API. Revisa GEMINI_API_KEY en Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({
        error: 'No se pudo completar el análisis visual de esta página. Inténtalo de nuevo.',
      });
    }
  });

  if (IS_PRODUCTION) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor Replanteo FTTH escuchando en http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Error al iniciar el servidor:', err);
  process.exit(1);
});
