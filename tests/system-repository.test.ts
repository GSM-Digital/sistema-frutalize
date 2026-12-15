import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  repositoryChange,
  systemRepository,
  verifyRepositoryProposal,
} from "../src/lib/agent/system-repository";

const actor = "6684760f-fe8b-47ed-be07-c694889d713f";
const base = "a".repeat(40);
const path = "src/app/dashboard/assistente/page.tsx";
const original = 'const title = "Assistente";';
const revised = 'const title = "Assistente Frutalize";';
const change = {
  base,
  title: "Ajustar o título do assistente",
  edits: [{ path, before: original, after: revised }],
};

test("o comprovante da proposta expira e fica vinculado ao administrador", () => {
  const key = "segredo-apenas-no-teste";
  function sign(expires: number) {
    const data = Buffer.from(
      JSON.stringify({ ...change, id: randomUUID(), actor, expires }),
    ).toString("base64url");
    const signed = createHmac("sha256", key)
      .update(`frutalize-pr-v1:${data}`)
      .digest("base64url");
    return `${data}.${signed}`;
  }
  const proof = sign(Date.now() + 60_000);
  assert.equal(verifyRepositoryProposal(proof, actor, key).title, change.title);
  assert.throws(
    () => verifyRepositoryProposal(proof, randomUUID(), key),
    /outro administrador/,
  );
  assert.throws(
    () => verifyRepositoryProposal(proof, actor, "outra-chave"),
    /inválida/,
  );
  assert.throws(
    () => verifyRepositoryProposal(sign(Date.now() - 1000), actor, key),
    /expirou/,
  );
  for (const protectedPath of [
    ".env.local",
    ".github/workflows/ci.yml",
    "src/../next.config.ts",
  ])
    assert.equal(
      repositoryChange.safeParse({
        ...change,
        edits: [{ ...change.edits[0], path: protectedPath }],
      }).success,
      false,
    );
});

test("abre um único PR em rascunho numa branch separada e verifica a revisão do arquivo", async () => {
  const newCommit = "b".repeat(40);
  const oldTree = "c".repeat(40);
  const newTree = "d".repeat(40);
  const id = randomUUID();
  const branch = `codex/frutalize-${id}`;
  let created = false;
  let opened = false;
  let main = base;
  const writes: string[] = [];
  const github = systemRepository("exemplo", async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.host, "api.github.com");
    const route = url.pathname.replace(
      "/repos/GSM-Digital/sistema-frutalize",
      "",
    );
    if (init?.method === "POST") {
      writes.push(route);
      const body = JSON.parse(String(init.body));
      switch (route) {
        case "/git/trees":
          assert.deepEqual(body, {
            base_tree: oldTree,
            tree: [{ path, type: "blob", mode: "100644", content: revised }],
          });
          return Response.json({ sha: newTree });
        case "/git/commits":
          assert.deepEqual(body.parents, [base]);
          assert.equal(body.tree, newTree);
          return Response.json({ sha: newCommit });
        case "/git/refs":
          assert.deepEqual(body, {
            ref: `refs/heads/${branch}`,
            sha: newCommit,
          });
          created = true;
          return Response.json({});
        case "/pulls":
          assert.equal(body.draft, true);
          assert.equal(body.head, branch);
          assert.equal(body.base, "main");
          opened = true;
          return Response.json({ number: 17 });
      }
    }
    switch (route) {
      case "/pulls":
        assert.equal(url.searchParams.get("head"), `GSM-Digital:${branch}`);
        return Response.json(opened ? [{ number: 17 }] : []);
      case "/git/ref/heads/main":
        return Response.json({ object: { sha: main } });
      case `/git/ref/heads/${branch}`:
        return created
          ? Response.json({ object: { sha: newCommit } })
          : new Response(null, { status: 404 });
      case `/git/commits/${base}`:
        return Response.json({ tree: { sha: oldTree } });
      case `/git/commits/${newCommit}`:
        return Response.json({
          tree: { sha: newTree },
          parents: [{ sha: base }],
        });
      case `/git/trees/${base}`:
        return Response.json({
          truncated: false,
          tree: [{ path, type: "blob", mode: "100644" }],
        });
      case `/contents/${path}`:
        assert.equal(url.searchParams.get("ref"), base);
        return Response.json({
          type: "file",
          encoding: "base64",
          size: original.length,
          content: Buffer.from(original).toString("base64"),
        });
      default:
        throw new Error(`Rota inesperada: ${route}`);
    }
  });
  const proposal = { ...change, id, actor, expires: Date.now() + 60_000 };
  main = "e".repeat(40);
  await assert.rejects(github.openDraft(proposal), /main mudou/);
  assert.deepEqual(writes, []);
  main = base;
  await assert.rejects(
    github.changes({
      ...change,
      edits: [{ ...change.edits[0], before: "não existe" }],
    }),
    /uma única vez/,
  );
  assert.deepEqual(writes, []);
  const pull = "https://github.com/GSM-Digital/sistema-frutalize/pull/17";
  assert.equal(await github.openDraft(proposal), pull);
  assert.equal(await github.openDraft(proposal), pull);
  assert.deepEqual(writes, [
    "/git/trees",
    "/git/commits",
    "/git/refs",
    "/pulls",
  ]);
});
