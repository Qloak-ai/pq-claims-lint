// The signer is quantum-proof.
export const label = "quantum-proof in a string is data, not prose";

/**
 * Wraps ML-KEM (FIPS 204) keys.
 */
export function wrap(): string {
  return `unbreakable`; // fine: a template string
}

/* pq-claims-lint-disable-next-line */
// unhackable but ignored
