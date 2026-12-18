// "No follow-up PR is needed" cita a frase para negá-la: negação nas 4 palavras antes, na mesma oração.
const NEGATION =
  /(?<![\p{L}\p{N}])(?:no|not|never|without|nothing|não|nao|nem|nenhum|nenhuma|sem)(?![\p{L}\p{N}])|n['’]t(?!\p{L})/iu;
const CLAUSE_END = /[.!?\n;:,]/u;
const NEGATION_REACH = 4;

/** @param {string} text @param {number} at */
export function isNegated(text, at) {
  const clause = text.slice(0, at).split(CLAUSE_END).at(-1) ?? "";
  return NEGATION.test(clause.split(/\s+/u).filter(Boolean).slice(-NEGATION_REACH).join(" "));
}
