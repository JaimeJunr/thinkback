import { expect, test } from "claude-code/testing";

test("/todo chama o CLI do to-do com o que foi digitado", async ($, on) => {
  const argv: string[][] = [];
  on("process.run", (_, e) => {
    argv.push([...e.argv.slice(2)]);
    return {
      value: { exitCode: 0, stdout: "1. item\n", stderr: "", isStdoutTruncated: false, isStderrTruncated: false },
    };
  });
  on("session.cwd", () => ({ value: "/repo" }));
  for (const args of ["", "add medir isso", "done 1", "edit 2 texto novo", "lembrar do resto"]) {
    const result = await $.command.run({ command: "todo", args } as Parameters<typeof $.command.run>[0]);
    expect(result.text).toBe("1. item");
  }
  expect(argv).toEqual([
    ["list"],
    ["add", "medir isso"],
    ["done", "1"],
    ["edit", "2", "texto novo"],
    ["add", "lembrar do resto"],
  ]);
});

test("a ferramenta add_todo responde com a lista", async ($, on) => {
  on("process.run", () => ({
    value: { exitCode: 0, stdout: "1. x\n", stderr: "", isStdoutTruncated: false, isStderrTruncated: false },
  }));
  on("session.cwd", () => ({ value: "/repo" }));
  const result = await $.tool.call({ tool: "mcp__thinkback-escopo__add_todo", text: "x" });
  expect(result.result).toBe("1. x");
});

test("erro do CLI volta como recusa, com o motivo", async ($, on) => {
  on("process.run", () => ({
    value: {
      exitCode: 1,
      stdout: "",
      stderr: "item 9 não existe\n",
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }));
  on("session.cwd", () => ({ value: "/repo" }));
  const result = await $.tool.call({ tool: "mcp__thinkback-escopo__done_todo", number: 9 });
  expect(JSON.stringify(result)).toContain("item 9 não existe");
});

test("a ferramenta edit_todo passa o número e o texto", async ($, on) => {
  const argv: string[][] = [];
  on("process.run", (_, e) => {
    argv.push([...e.argv.slice(2)]);
    return { value: { exitCode: 0, stdout: "1. y\n", stderr: "", isStdoutTruncated: false, isStderrTruncated: false } };
  });
  on("session.cwd", () => ({ value: "/repo" }));
  await $.tool.call({ tool: "mcp__thinkback-escopo__edit_todo", number: 1, text: "y" });
  expect(argv).toEqual([["edit", "1", "y"]]);
});

test("saída cortada de um to-do grande avisa em vez de parecer completa", async ($, on) => {
  on("process.run", () => ({
    value: { exitCode: 0, stdout: "1. a\n", stderr: "", isStdoutTruncated: true, isStderrTruncated: false },
  }));
  on("session.cwd", () => ({ value: "/repo" }));
  const typed = await $.command.run({ command: "todo", args: "" } as Parameters<typeof $.command.run>[0]);
  expect(typed.text).toContain("cortada");
  const tool = await $.tool.call({ tool: "mcp__thinkback-escopo__list_todos" });
  expect(JSON.stringify(tool)).toContain("cortada");
});
