// Mutantes escritos à mão: cada um quebra uma regra de propósito e a suíte tem de ficar vermelha.
// Mutante novo nasce junto com a regra; troca que deixa de casar com o código reprova (mutante velho).
import type { Mutant } from "./mutate";

const m = (file: string, from: string, to: string, label: string): Mutant => ({ file, from, to, label });

export const MUTANTS: readonly Mutant[] = [
  m("src/aging.ts", "age > days", "age >= days", "aging: limite exclusivo vira inclusivo"),
  m("src/aging.ts", "metadata.pinned === true", "metadata.pinned === false", "aging: pinned deixa de isentar"),
  m("src/aging.ts", 'metadata.kind === "session"', 'metadata.kind === "nada"', "aging: handoff deixa de ser isento"),
  m("src/aging.ts", ".at(-1)", ".at(0)", "aging: pega a data mais antiga"),
  m("src/aging.ts", "b.ageDays - a.ageDays", "a.ageDays - b.ageDays", "aging: ordem invertida"),
  m("mod/hooks/capture-rules.ts", ".slice(0, MAX_CANDIDATES)", "", "capture: sem teto de candidatos"),
  m("mod/hooks/capture-rules.ts", "<= MAX_TEXT_BYTES", "< MAX_TEXT_BYTES", "capture: limite de bytes exclusivo"),
  m("mod/hooks/capture-rules.ts", "    !SECRET.test(text);", "    true;", "capture: filtro de segredo removido"),
  m("mod/hooks/capture-rules.ts", "KINDS.includes(kind) &&", "true &&", "capture: kind desconhecido aceito"),
  m(
    "mod/hooks/session-flow.ts",
    '[rewritten ?? parsed.body, candidates].filter(Boolean).join("\\n\\n")',
    "rewritten ?? parsed.body",
    "flow: candidatos fora do resumo",
  ),
  m("src/indexes.ts", "INDEX_LINE_LIMIT: number = 150", "INDEX_LINE_LIMIT: number = 151", "indexes: teto de linhas"),
  m("src/indexes.ts", "INDEX_BYTE_LIMIT: number = 25000", "INDEX_BYTE_LIMIT: number = 25001", "indexes: teto de bytes"),
  m("mod/hooks/events-rules.ts", "{1,40}$/", "{1,4000}$/", "events: palavra de qualquer tamanho cabe no registro"),
  m("mod/hooks/events-rules.ts", "return WORD.test(value);", "return true;", "events: texto livre entra no registro"),
  m(
    "src/report.ts",
    'origin.startsWith("LOG.md")',
    'origin.startsWith("")',
    "report: todo origin conta como promovido",
  ),
  m("src/report.ts", "parsed.v <= EVENT_VERSION", "true", "report: versão futura do evento é lida"),
  m(
    "mod/hooks/session-flow.ts",
    '"created" : "updated"',
    '"updated" : "created"',
    "flow: checkpoint criado e atualizado trocados",
  ),
  m(
    "mod/hooks/inject-context.mjs",
    'if (source !== "resume")',
    "if (false)",
    "inject: clear e compact não apagam a decisão da retomada",
  ),
  m(
    "mod/hooks/inject-context.mjs",
    'if (source !== "resume")',
    "if (true)",
    "inject: a segunda retomada sem prompt apaga a decisão",
  ),
  m("mod/hooks/inject-context.mjs", "withoutMark(text) === before", "true", "inject: resumo novo da retomada é pulado"),
  m(
    "mod/hooks/inject-context.mjs",
    "else if (alreadyDelivered && text !== undefined)",
    "else if (text !== undefined)",
    "inject: resume pula resumo que nunca foi entregue",
  ),
  m("todo/hooks/project-todo.mjs", "MAX_LISTED = 10", "MAX_LISTED = 11", "todo: teto de itens listados"),
  m(
    "todo/hooks/project-todo.mjs",
    "items.length > MAX_LISTED",
    "items.length >= MAX_LISTED",
    "todo: 'mais' com dez itens",
  ),
  m(
    "todo/hooks/project-todo.mjs",
    ".filter((line) => OPEN_ITEM.test(line))",
    "",
    "todo: lista item fechado e cabeçalho",
  ),
  m(
    "todo/hooks/project-todo.mjs",
    "if (!FILE_TOOLS.includes(",
    "if (false && !FILE_TOOLS.includes(",
    "todo: libera Bash",
  ),
  m("todo/hooks/project-todo.mjs", "if (!isDirectory(cwd)) return null;", "", "todo: pasta inexistente responde"),
  m(
    "todo/hooks/check-deferred-work.mjs",
    'truthy(get(payload, "stop_hook_active"))',
    "false",
    "deferred: barra em loop",
  ),
  m(
    "todo/hooks/check-deferred-work.mjs",
    "if (SESSION_TOOL.test(name)) return false;",
    "",
    "deferred: lista da sessão conta",
  ),
  m(
    "todo/hooks/check-deferred-work.mjs",
    'failed.get(get(block, "id", "")) === false &&',
    "",
    "deferred: registro com erro conta",
  ),
  m("todo/hooks/check-deferred-work.mjs", 'text.replace(CODE, " ")', "text", "deferred: frase em código conta"),
  m("todo/hooks/check-deferred-work.mjs", 'truthy(get(entry, "isMeta")) ||', "", "deferred: isMeta reinicia o turno"),
  m(
    "todo/hooks/check-deferred-work.mjs",
    "if (isRealPrompt(parsed.entry)) break;",
    "",
    "deferred: turno anterior conta",
  ),
  m(
    "todo/hooks/check-deferred-work.mjs",
    "if (RECORD_LINK.test(text)) return true;",
    "",
    "deferred: link de issue não conta",
  ),
  // biome-ignore lint/suspicious/noTemplateCurlyInString: é o trecho literal do código a trocar.
  m("todo/hooks/check-deferred-work.mjs", "`${LINK_START}(?:", "`(?:", "deferred: host parecido conta"),
  m("todo/hooks/py-compat.mjs", "WORD_START = `(?<!", "WORD_START = `(?<=|", "py: fronteira de palavra no início some"),
  m("todo/hooks/py-compat.mjs", "WORD_END = `(?!", "WORD_END = `(?=|", "py: fronteira de palavra no fim some"),
  m("todo/hooks/py-compat.mjs", '"[\\\\p{L}\\\\p{N}_]"', '"[A-Za-z0-9_]"', "py: \\w só ASCII"),
  m("todo/hooks/py-compat.mjs", "\\\\x1c-\\\\x1f ", " ", "py: \\x1c-\\x1f deixam de ser espaço"),
];
