import type { Context, Rule } from "./types.ts";

const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?";

/** Something that dates a statement: an ISO date, "March 2026", "3 Mar 2026", "Q1 2027", or a bare year. */
export const DATE_MARKER = new RegExp(
  [
    "\\b(?:19|20)\\d{2}-\\d{2}(?:-\\d{2})?\\b",
    `\\b${MONTH}\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?(?:19|20)\\d{2}\\b`,
    `\\b\\d{1,2}\\s+${MONTH}\\s+(?:19|20)\\d{2}\\b`,
    "\\bQ[1-4]\\s+(?:19|20)\\d{2}\\b",
    "\\b(?:19|20)\\d{2}\\b",
  ].join("|"),
  "i",
);

/** Something that says where a security number comes from. */
export const SOURCE_MARKER =
  /https?:\/\/|\]\(|\[\^?[\w-]+\]|\b(?:measured|proven|conjectured|estimated|computed|per NIST|NIST (?:category|level|security (?:category|level))|(?:security )?category [1-5]|level [1-5]|source|sources|cited|see|ePrint|RFC ?\d{3,5}|FIPS ?\d{3}|SP ?800-\d+|arXiv|paper|benchmark|bench)\b/i;

const NEGATION =
  /\b(?:not|never|no|nothing|nor|none|neither|without|avoid|avoids|instead of|rather than|isn't|aren't|wasn't|weren't|don't|doesn't|didn't|won't|cannot|can't|shouldn't|mustn't|stop calling|refuse|refuses|flags?|forbid|forbids|banned?)\b|n't\b/i;

const OPEN_QUOTES = new Set(['"', "“", "'", "‘", "«", "„"]);
const CLOSE_QUOTES = new Set(['"', "”", "'", "’", "»", "“"]);

/** True when the match is a quotation ("quantum-proof") rather than a claim. */
export function isQuoted(ctx: Context): boolean {
  const before = ctx.sentence[ctx.index - 1] ?? "";
  const after = ctx.sentence[ctx.index + ctx.match[0].length] ?? "";
  return OPEN_QUOTES.has(before) && CLOSE_QUOTES.has(after);
}

/** True when the clause in front of the match negates it ("is not", "nothing here is", "never call"). */
export function isNegated(ctx: Context): boolean {
  const head = ctx.sentence.slice(0, ctx.index);
  const cut = Math.max(head.lastIndexOf(","), head.lastIndexOf(";"), head.lastIndexOf(":"), head.lastIndexOf("—"), head.lastIndexOf("("));
  const clause = head.slice(cut + 1).slice(-60);
  return NEGATION.test(clause);
}

const hasLink = (ctx: Context) => /https?:\/\/|\]\(|\]\[|<a\s/i.test(ctx.rawBlock);

const FIPS_FOR: Array<[RegExp, string]> = [
  [/\b(?:ML-KEM|Kyber|CRYSTALS-Kyber)\b/gi, "203"],
  [/\b(?:ML-DSA|Dilithium|CRYSTALS-Dilithium)\b/gi, "204"],
  [/\b(?:SLH-DSA|SPHINCS\+?)\b/gi, "205"],
  [/\b(?:FN-DSA|Falcon)\b/gi, "206"],
];

export const BUILTIN_RULES: Rule[] = [
  {
    id: "absolute-security",
    level: "error",
    summary: 'Absolute security claims: "quantum-proof", "unbreakable", "unhackable", "100% secure", "military-grade".',
    pattern:
      /\b(?:quantum[- ]?(?:proof|immune)|unbreakable|unhackable|uncrackable|hack[- ]?proof|impossible to (?:hack|break|crack)|military[- ]grade|guaranteed (?:to be )?(?:secure|safe)|(?:fully|completely|totally|perfectly|absolutely) (?:quantum[- ])?(?:secure|safe|resistant)|quantum[- ](?:safe|secure|resistant) forever|100\s?% (?:secure|safe|quantum[- ](?:safe|secure|resistant)))(?![\w-])/gi,
    message: (m) => `"${m[0]}" is an absolute claim that no scheme can back up.`,
    hint: 'Say what it resists and on what assumption, e.g. "believed to resist known quantum attacks (hash-based)".',
  },
  {
    id: "fips-206-final",
    level: "error",
    summary: "FIPS 206 (FN-DSA, Falcon) cited as if it were a final standard.",
    pattern: /\bFIPS[- ]?206\b/gi,
    keep: (ctx) =>
      !/\b(?:draft|ipd|pending|proposed|upcoming|unpublished|standardi[sz]ing|being standardi[sz]ed|not (?:yet )?(?:final|published|approved|out))\b/i.test(ctx.sentence),
    message: () => "FIPS 206 (FN-DSA / Falcon) is cited as final; it is a draft.",
    hint: 'Write "Falcon (FN-DSA, draft FIPS 206)" and date it, or leave the number out.',
  },
  {
    id: "fips-number-mismatch",
    level: "error",
    summary: "An algorithm paired with the wrong FIPS number (ML-KEM 203, ML-DSA 204, SLH-DSA 205, FN-DSA draft 206).",
    pattern: /\bFIPS[- ]?(20[3-6])\b/gi,
    negatable: false,
    keep: (ctx) => {
      const n = ctx.match[1]!;
      const at = ctx.index;
      let best: { dist: number; want: string } | undefined;
      for (const [re, want] of FIPS_FOR) {
        re.lastIndex = 0;
        for (let m = re.exec(ctx.sentence); m; m = re.exec(ctx.sentence)) {
          const start = m.index;
          const end = m.index + m[0].length;
          const dist = end <= at ? at - end : start - (at + ctx.match[0].length);
          if (dist < 0 || dist > 40) continue;
          // Prefer the name in front of the number ("ML-KEM (FIPS 203)") over the one after it.
          const weighted = end <= at ? dist : dist + 5;
          if (!best || weighted < best.dist) best = { dist: weighted, want };
        }
      }
      return best !== undefined && best.want !== n;
    },
    message: (m) => `FIPS ${m[1]} is next to an algorithm it does not specify.`,
    hint: "ML-KEM is FIPS 203, ML-DSA is FIPS 204, SLH-DSA is FIPS 205, FN-DSA (Falcon) is draft FIPS 206.",
  },
  {
    id: "fips-validated",
    level: "error",
    summary: 'Validation or certification claims: "FIPS validated", "FIPS 140-3 certified", "NIST certified".',
    pattern:
      /\b(?:FIPS(?:[- ]?140(?:[- ]?[23])?)?[- ](?:validated|certified|compliant|approved)|NIST[- ](?:certified|validated|endorsed)|(?:certified|validated) by NIST|CMVP[- ](?:validated|certified))\b/gi,
    message: (m) => `"${m[0]}" claims a formal validation; only a CMVP certificate can back that.`,
    hint: 'Say "implements FIPS 203 (not CMVP-validated)" or link the certificate number.',
  },
  {
    id: "unconditional-privacy",
    level: "warn",
    summary: 'Unconditional privacy claims: "fully private", "completely anonymous", "untraceable".',
    pattern:
      /\b(?:(?:fully|completely|totally|perfectly|absolutely|100\s?%)\s+(?:private|anonymous|untraceable|confidential|unlinkable)|untraceable|anonymous by default)\b/gi,
    message: (m) => `"${m[0]}" is an unconditional privacy claim.`,
    hint: "Say what an observer can still see (amounts, timing, the fee payer, metadata).",
  },
  {
    id: "zero-knowledge-claim",
    level: "warn",
    summary: '"Zero-knowledge" without saying what is hidden: many STARK and SNARK systems are succinct but not zero-knowledge.',
    pattern: /\b(?:zero[- ]knowledge|zk[- ]?(?:private|privacy))\b/gi,
    keep: (ctx) => {
      // A label or a heading ("**Zero-knowledge.**", "## Zero-knowledge for X") names a topic, it doesn't claim anything.
      if (ctx.heading) return false;
      if (ctx.sentence.replace(/[*_.:\s]/g, "").length <= ctx.match[0].replace(/\s/g, "").length) return false;
      return !/\b(?:hides?|hidden|reveals?|revealed|leaks?|not|isn't|doesn't|yet|without|research|needs?|would|could|make|making|version|requires?|future|planned|todo|masked|randomi[sz]\w*)\b/i.test(
        ctx.sentence,
      );
    },
    message: () => '"Zero-knowledge" is used without saying what stays hidden.',
    hint: 'Say what the proof hides and what it reveals, or call it "succinct" if it hides nothing.',
  },
  {
    id: "unsourced-security-bits",
    level: "warn",
    summary: "A security-bit number with no source or measurement marker nearby.",
    pattern:
      /\b(?:\d{2,3}[- ]bits?\s+(?:of\s+)?(?:(?:classical|quantum|post-quantum|proven|conjectured)\s+)?(?:security|strength)|\d{2,3}-bit\s+(?:security|secure|quantum security)|(?:security|strength)\s+(?:level\s+)?of\s+\d{2,3}[- ]?bits?)\b/gi,
    negatable: false,
    message: (m) => `"${m[0]}" has no source or measurement next to it.`,
    hint: 'Add where the number comes from: "measured", "proven"/"conjectured", a NIST category, or a link.',
  },
  {
    id: "undated-claim",
    level: "warn",
    summary: 'Statements about outside events with no date: "will launch", "recently", "coming soon", "next year".',
    pattern:
      /\b(?:recently(?! (?:active|used|seen|opened|viewed|visited|added|played|closed|searched))|lately|will (?:launch|ship|release|go live|be released|be launched|arrive|be available|be deployed|land)|coming soon|upcoming|just (?:announced|launched|released|shipped)|(?:this|next|last) (?:week|month|quarter|year)|as of (?:now|today)|is planned for|is expected (?:to|in)|currently (?:in development|being built|planned))\b/gi,
    negatable: false,
    message: (m) => `"${m[0]}" is a time-bound statement with no date.`,
    hint: 'Add the date you checked it, e.g. "(checked 2026-12-08)", or the announcement date with a link.',
  },
  {
    id: "endorsement",
    level: "error",
    summary: "Third-party backing or partnership claims with no link to the evidence.",
    pattern:
      /\b(?:(?:endorsed|approved|recommended|backed|trusted|used|reviewed|verified|chosen)\s+by\s+(?:the\s+)?(?:NIST|NSA|CISA|ENISA|BSI|ANSSI|NCSC|IETF|Google|Apple|Microsoft|Amazon|AWS|Cloudflare|Meta|IBM|Ethereum Foundation|Solana Foundation|Anza|StarkWare|Starknet Foundation|Coinbase|Binance|Ledger|Trezor|Phantom|MetaMask|a16z|Paradigm)|official partner(?:ship)?|strategic partner(?:ship)?|partnered with|in partnership with|trusted by (?:leading|top|major|the biggest)|as seen (?:on|in))\b/gi,
    keep: (ctx) => !hasLink(ctx),
    message: (m) => `"${m[0]}" claims outside backing with no link to it.`,
    hint: "Link the public statement from that organisation, or remove the claim.",
  },
  {
    id: "audit-claim",
    level: "warn",
    summary: 'Audit or formal-verification claims with no link to the report: "audited by", "fully audited", "formally verified".',
    pattern: /\b(?:audited by|(?:fully|independently|externally|professionally|thoroughly) audited|has been audited|formally verified|security[- ]audited)\b/gi,
    keep: (ctx) => !hasLink(ctx),
    message: (m) => `"${m[0]}" with no link to the report.`,
    hint: "Link the audit or proof report (with its date and commit), or remove the claim.",
  },
];

export function ruleById(id: string): Rule | undefined {
  return BUILTIN_RULES.find((r) => r.id === id);
}

/** Rules whose keep() needs the configured source markers get them through this closure. */
export function withSourceMarkers(rules: Rule[], extra: RegExp[]): Rule[] {
  return rules.map((r) => {
    if (r.id === "unsourced-security-bits") {
      return {
        ...r,
        keep: (ctx: Context) => !SOURCE_MARKER.test(ctx.rawBlock) && !extra.some((re) => re.test(ctx.rawBlock)),
      };
    }
    if (r.id === "undated-claim") {
      return { ...r, keep: (ctx: Context) => !DATE_MARKER.test(ctx.rawBlock) };
    }
    return r;
  });
}
