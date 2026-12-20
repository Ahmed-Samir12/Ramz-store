import { z } from 'zod';
import { slugParam } from '../../shared/schemas.js';
import { MESSAGE_MAX_CHARS } from './chat.policy.js';

// POST /api/v1/chat. Strict: any other field (a "role", a "system" text, a history array) is a 400, so a client can
// never pass instructions or data the server did not ask for. The message is one question; the server keeps no
// conversation. serviceSlug is the page the widget is on, used only to read that public service's price or documents.
export const chatBody = z
  .object({
    message: z.string().trim().min(1).max(MESSAGE_MAX_CHARS),
    serviceSlug: slugParam.optional(),
  })
  .strict();
