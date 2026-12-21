// Small safety filter for names and chat shown to other players (students, often minors).
const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };
const SUBSTRING = ["fuck", "shit", "bitch", "cunt", "nigg", "fagg", "retard", "whore", "slut", "pussy", "asshole", "nazi", "hitler", "porn", "dickhead", "blowjob", "cumshot", "bastard"];
const WORDS = new Set(["dick", "cock", "sex", "sexy", "rape", "penis", "vagina", "ass", "tits", "boobs", "anal", "cum", "fag", "kys", "nude", "nudes"]);

export function isBadText(text) {
  const lower = String(text || "").toLowerCase();
  const leet = lower.replace(/[01345 7@$!]/g, (ch) => LEET[ch] ?? ch);
  const squashed = leet.replace(/[^a-z]/g, "");
  if (SUBSTRING.some((word) => squashed.includes(word))) return true;
  const tokens = leet.split(/[^a-z]+/).filter(Boolean);
  return tokens.some((token) => WORDS.has(token));
}

export function maskBadText(text) {
  return isBadText(text) ? "•••" : text;
}
