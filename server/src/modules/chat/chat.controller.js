import { logger } from '../../shared/logger.js';
import * as chatService from './chat.service.js';

// POST /api/v1/chat. The answer is built for this one question; nothing is stored.
// One log line per answer with METADATA ONLY (ADR-043): never the message, never the answer text, never the slug the
// page sent. The fields are listed one by one so a new field in `meta` cannot reach the log by accident.
export async function chat(req, res) {
  const started = performance.now();
  const { meta, ...body } = await chatService.answer(req.validated.body);
  logger.info(
    {
      requestId: res.locals.requestId,
      lang: body.lang,
      intents: meta.intents,
      matched: meta.matched,
      candidates: meta.candidates,
      contextUsed: meta.contextUsed,
      personalData: meta.personalData,
      ms: Math.round(performance.now() - started),
    },
    'chat answered',
  );
  res.json(body);
}
