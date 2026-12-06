import { z } from 'zod';
import { ticketCode } from '../../shared/schemas.js';

// The ticket is named by its code in the URL, and the code alone never grants anything: every query also filters on
// the logged-in employee.
export const ticketCodeParams = z.object({ code: ticketCode }).strict();
