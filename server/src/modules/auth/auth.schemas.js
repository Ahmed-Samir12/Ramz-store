import { z } from 'zod';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../../shared/password.js';

// Login input. `.strict()` rejects extra fields, so a client cannot smuggle in things like `role`.
// The email is trimmed and lower-cased here, and the database keeps emails lower-case (CHECK constraint).
// The password is NOT trimmed (spaces may be part of it) and only has a length cap: the login form must
// never tell an attacker what the password rules are.
export const loginBody = z
  .object({
    email: z.string().max(320).trim().toLowerCase().pipe(z.email().max(254)),
    password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .strict();

// Change-password input. The NEW password has the real rules (this is where they are enforced);
// the current one only has a length cap, like the login form.
export const changePasswordBody = z
  .object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
  })
  .strict();
