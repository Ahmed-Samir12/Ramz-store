import * as chatService from './chat.service.js';

// POST /api/v1/chat. The answer is built for this one question; nothing is stored. `meta` stays on the server.
export async function chat(req, res) {
  const { meta: _meta, ...body } = await chatService.answer(req.validated.body); // meta is for the log (T6.3)
  res.json(body);
}
