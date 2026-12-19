import { randomInt } from 'node:crypto';

// The public reference of a service request (ADR-066): SR- and 8 characters, the same unambiguous alphabet as ticket
// codes (no 0, 1, I, L, O). Random from the OS CSPRNG, so it says nothing about how many requests exist (not
// sequential) and cannot be guessed. It grants nothing on its own: no public endpoint reads a request by reference.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const REFERENCE_PATTERN = /^SR-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

export function generateRequestRef() {
  let ref = '';
  for (let index = 0; index < 8; index += 1) ref += ALPHABET[randomInt(ALPHABET.length)];
  return `SR-${ref}`;
}
