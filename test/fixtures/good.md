# Careful wording

Hash-based signatures are believed to resist known quantum attacks. Nothing here is "quantum-proof".

Falcon is being standardised as FN-DSA (draft FIPS 206, checked 2026-12-08).

ML-KEM (FIPS 203), ML-DSA (FIPS 204) and SLH-DSA (FIPS 205) are final standards.

The library is not FIPS validated.

Transfers are not fully private: amounts and timing are public.

The proof is not zero-knowledge yet; it reveals the totals.

ML-KEM-768 targets NIST security category 3 (FIPS 203).

The proofs have 111 bits of proven security (measured with the bench in this repo).

Anza said on 2026-11-20 that the registry will launch in Q1 2027.

The audit is linked here: [report](https://example.com/audit.pdf). Audited by an outside firm.

We never say "unbreakable" and we avoid "military-grade".

The scanner reads recently active addresses only.

```sh
echo "quantum-proof inside a code block is not prose"
```

Inline code like `quantum-proof` is a mention, not a claim.
