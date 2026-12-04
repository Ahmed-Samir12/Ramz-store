import { z } from 'zod';

// The employee id never comes from the request: it comes from the session (req.staff.id).
export const setPresenceBody = z.object({ pref: z.enum(['AVAILABLE', 'AWAY']) }).strict();
