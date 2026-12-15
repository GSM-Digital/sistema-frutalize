import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const owner = "GSM-Digital";
const repo = "sistema-frutalize";
const repositoryUrl = `https://github.com/${owner}/${repo}`;
const api = `https://api.github.com/repos/${owner}/${repo}`;
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const editablePath = z
  .string()
  .max(240)
  .refine(
    (path) =>
      /^(src|docs|tests)\/(?:[\w()[\]-]+\/)*[\w.-]+\.(tsx?|css|md)$/.test(
        path,
      ) && !path.split("/").some((segment) => segment.startsWith(".")),
    "Escolha um arquivo existente de src, docs ou tests.",
  );
const edit = z.object({
  path: editablePath,
  before: z.string().min(1).max(1800),
  after: z.string().max(1800),
});
export const repositoryChange = z.object({
  base: sha,
  title: z.string().trim().min(8).max(100),
  edits: z.array(edit).min(1).max(4),
});
const signedChange = repositoryChange.extend({
  id: z.uuid(),
  actor: z.uuid(),
  expires: z.number().int(),
});
type SignedChange = z.infer<typeof signedChange>;

class GitHubError extends Error {
  constructor(readonly status: number) {
    super(`GitHub respondeu com status ${status}.`);
  }
}

function githubToken() {
  return process.env.FRUTALIZE_SYSTEM_GITHUB_TOKEN?.trim();
}

export function systemRepositoryConfigured() {
  return Boolean(githubToken());
}

function token() {
  const value = githubToken();
  if (!value)
    throw new Error(
      "O acesso ao repositório do sistema ainda não foi configurado.",
    );
  return value;
}

export function systemRepository(
  apiToken: string,
  fetchGitHub: typeof fetch = fetch,
) {
  async function github<T>(path: string, body?: object): Promise<T> {
    const response = await fetchGitHub(`${api}${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new GitHubError(response.status);
    return (await response.json()) as T;
  }

  async function optional<T>(path: string) {
    try {
      return await github<T>(path);
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  const baseBranch = "main";
  const base = async () =>
    sha.parse(
      (
        await github<{ object: { sha: string } }>(
          `/git/ref/heads/${baseBranch}`,
        )
      ).object.sha,
    );
  const commit = (id: string) =>
    github<{ tree: { sha: string }; parents: { sha: string }[] }>(
      `/git/commits/${sha.parse(id)}`,
    );

  async function files(revision: string) {
    const result = await github<{
      truncated: boolean;
      tree: { path: string; type: string; mode: string }[];
    }>(`/git/trees/${sha.parse(revision)}?recursive=1`);
    if (result.truncated)
      throw new Error("A lista de arquivos do GitHub veio incompleta.");
    return result.tree.filter(
      (item) =>
        item.type === "blob" &&
        item.mode === "100644" &&
        editablePath.safeParse(item.path).success,
    );
  }

  async function read(path: string, revision: string) {
    editablePath.parse(path);
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const file = await github<{
      type: string;
      content: string;
      encoding: string;
      size: number;
    }>(`/contents/${encoded}?ref=${sha.parse(revision)}`);
    if (
      file.type !== "file" ||
      file.encoding !== "base64" ||
      file.size > 100_000
    )
      throw new Error("Arquivo indisponível ou acima do limite de leitura.");
    return Buffer.from(file.content, "base64").toString("utf8");
  }

  async function changes(proposal: z.infer<typeof repositoryChange>) {
    const selected = [...new Set(proposal.edits.map(({ path }) => path))];
    const available = new Set(
      (await files(proposal.base)).map(({ path }) => path),
    );
    return Promise.all(
      selected.map(async (path) => {
        if (!available.has(path))
          throw new Error(`Arquivo fora do escopo: ${path}.`);
        const original = await read(path, proposal.base);
        let content = original;
        for (const { before, after } of proposal.edits.filter(
          (item) => item.path === path,
        )) {
          const index = content.indexOf(before);
          if (index < 0 || index !== content.lastIndexOf(before))
            throw new Error(
              `O trecho em ${path} precisa existir uma única vez. Leia o arquivo antes de propor.`,
            );
          content =
            content.slice(0, index) +
            after +
            content.slice(index + before.length);
        }
        if (content === original)
          throw new Error(`A proposta não altera ${path}.`);
        return {
          path,
          mode: "100644" as const,
          type: "blob" as const,
          content,
        };
      }),
    );
  }

  async function list(search: string) {
    const revision = await base();
    const wanted = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const paths = (await files(revision))
      .map(({ path }) => path)
      .filter((path) =>
        wanted.every((word) => path.toLowerCase().includes(word)),
      );
    return { base: revision, total: paths.length, paths: paths.slice(0, 40) };
  }

  async function readCurrent(path: string, firstLine: number) {
    const revision = await base();
    if (!(await files(revision)).some((file) => file.path === path))
      throw new Error(
        "Esse arquivo não está disponível para revisão pelo Assistente.",
      );
    const lines = (await read(path, revision)).split("\n");
    return {
      path,
      base: revision,
      firstLine,
      totalLines: lines.length,
      text: lines
        .slice(firstLine - 1, firstLine + 119)
        .join("\n")
        .slice(0, 12_000),
    };
  }

  async function openDraft(proposal: SignedChange) {
    const branch = `codex/frutalize-${proposal.id}`;
    const query = new URLSearchParams({
      head: `${owner}:${branch}`,
      base: baseBranch,
      state: "open",
    });
    const findDraft = async () =>
      (await github<{ number: number }[]>(`/pulls?${query}`))[0];
    const existing = await findDraft();
    if (existing) return `${repositoryUrl}/pull/${existing.number}`;

    const refPath = `/git/ref/heads/${branch}`;
    const branchRef = await optional<{ object: { sha: string } }>(refPath);
    if (!branchRef && (await base()) !== proposal.base)
      throw new Error(
        "A branch main mudou desde a proposta. Peça uma nova proposta antes de publicar.",
      );

    const tree = await github<{ sha: string }>("/git/trees", {
      base_tree: (await commit(proposal.base)).tree.sha,
      tree: await changes(proposal),
    });
    if (!branchRef) {
      const next = await github<{ sha: string }>("/git/commits", {
        message: proposal.title,
        parents: [proposal.base],
        tree: tree.sha,
      });
      try {
        await github("/git/refs", {
          ref: `refs/heads/${branch}`,
          sha: next.sha,
        });
      } catch (error) {
        if (!(error instanceof GitHubError) || error.status !== 422)
          throw error;
        if (!(await optional(refPath))) throw error;
      }
    }
    const current = await github<{ object: { sha: string } }>(refPath);
    const head = await commit(current.object.sha);
    if (
      head.tree.sha !== tree.sha ||
      head.parents.length !== 1 ||
      head.parents[0]?.sha !== proposal.base
    )
      throw new Error(
        "A branch da proposta mudou no GitHub. Confira o repositório antes de repetir.",
      );

    try {
      const pr = await github<{ number: number }>("/pulls", {
        title: proposal.title,
        body: "Alteração proposta pelo Assistente da Frutalize e enviada por um administrador. Revise o diff e os resultados da CI antes do merge.",
        head: branch,
        base: baseBranch,
        draft: true,
      });
      return `${repositoryUrl}/pull/${pr.number}`;
    } catch (error) {
      const pr = await findDraft().catch(() => undefined);
      if (pr) return `${repositoryUrl}/pull/${pr.number}`;
      throw error;
    }
  }

  return { base, list, readCurrent, changes, openDraft };
}

function signature(data: string, key: string) {
  return createHmac("sha256", key)
    .update(`frutalize-pr-v1:${data}`)
    .digest("base64url");
}

export function verifyRepositoryProposal(
  value: string,
  actor: string,
  key: string,
) {
  const [data, signed, extra] = value.split(".");
  if (!data || !signed || extra || value.length > 120_000)
    throw new Error("Proposta inválida.");
  const expected = Buffer.from(signature(data, key));
  const received = Buffer.from(signed);
  if (
    expected.length !== received.length ||
    !timingSafeEqual(expected, received)
  )
    throw new Error("Proposta inválida.");
  const proposal = signedChange.parse(
    JSON.parse(Buffer.from(data, "base64url").toString("utf8")),
  );
  if (proposal.actor !== actor || proposal.expires <= Date.now())
    throw new Error("Esta proposta expirou ou pertence a outro administrador.");
  return proposal;
}

export async function proposeRepositoryChange(
  input: z.infer<typeof repositoryChange>,
  actor: string,
) {
  const key = token();
  const github = systemRepository(key);
  if ((await github.base()) !== input.base)
    throw new Error("O código mudou. Leia os arquivos novamente.");
  await github.changes(input);
  const proposal = signedChange.parse({
    ...input,
    id: randomUUID(),
    actor,
    expires: Date.now() + 30 * 60_000,
  });
  const data = Buffer.from(JSON.stringify(proposal)).toString("base64url");
  return { id: proposal.id, proof: `${data}.${signature(data, key)}` };
}

export function getSystemRepository() {
  return systemRepository(token());
}

export async function publishRepositoryProposal(proof: string, actor: string) {
  const key = token();
  const proposal = verifyRepositoryProposal(proof, actor, key);
  return systemRepository(key).openDraft(proposal);
}

export function repositoryError(error: unknown) {
  if (error instanceof z.ZodError)
    return "Confira o caminho e os trechos da proposta.";
  if (error instanceof GitHubError) {
    if ([401, 403, 404].includes(error.status))
      return "O GitHub não liberou esta operação. Confira o token e as permissões do repositório.";
    return "O GitHub não concluiu a operação. Tente novamente.";
  }
  if (
    error instanceof Error &&
    !["TimeoutError", "AbortError", "TypeError"].includes(error.name)
  )
    return error.message;
  return "Não foi possível consultar o GitHub agora. Tente novamente.";
}
