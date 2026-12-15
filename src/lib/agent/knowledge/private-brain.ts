/** Busca somente no servidor, no repositório privado Frutalize Cérebro. */
type BrainDocument = { path: string; text: string };
let cached: { expires: number; documents: BrainDocument[] } | null = null;

const api = "https://api.github.com/repos/GSM-Digital/frutalize-cerebro";
// Conteúdo revisado e fixado por SHA. Uma alteração futura no
// cofre privado só entra após nova revisão e atualização destes identificadores.
const approvedSources = [
  { path: "AGENTS.md", sha: "8c240411015903a08a99168f9d9818b3ac30a8b6" },
  {
    path: "documentacao/areas/estoque/MAPA.md",
    sha: "ec4bfb46fba8463be8ca6b873cd04089dc46b8bc",
  },
  {
    path: "documentacao/guia-de-uso.md",
    sha: "944e2fbb789d91bc14f0fc473031786b4eb8058b",
  },
  {
    path: "documentacao/integracoes/agente-sistema.md",
    sha: "817b7f8457b9cb6e50978980ea5a59b6823f085f",
  },
];

function githubToken() {
  return process.env.FRUTALIZE_BRAIN_GITHUB_TOKEN?.trim();
}

export function privateBrainConfigured() {
  return Boolean(githubToken());
}

async function githubJson<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`${api}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error("Não foi possível consultar o Frutalize Cérebro.");
  return (await response.json()) as T;
}

async function documents(): Promise<BrainDocument[]> {
  const token = githubToken();
  if (!token) throw new Error("Frutalize Cérebro ainda não conectado.");
  if (cached && cached.expires > Date.now()) return cached.documents;
  const loaded = await Promise.all(
    approvedSources.map(async (file) => {
      const blob = await githubJson<{ content: string; encoding: string }>(
        `/git/blobs/${file.sha}`,
        token,
      );
      if (blob.encoding !== "base64")
        throw new Error("Documento do cérebro inválido.");
      return {
        path: file.path,
        text: Buffer.from(blob.content.replace(/\s/g, ""), "base64").toString(
          "utf8",
        ),
      };
    }),
  );
  cached = { expires: Date.now() + 5 * 60_000, documents: loaded };
  return loaded;
}

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export async function searchPrivateBrain(query: string) {
  const terms = normalize(query)
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length >= 3);
  if (!terms.length)
    return { results: [], note: "Informe termos mais específicos." };
  const entries = await documents();
  const ranked = entries
    .map((entry) => {
      const lines = entry.text.split("\n");
      const hits = lines
        .map((line, index) => ({
          line,
          index,
          score: terms.reduce(
            (total, term) => total + (normalize(line).includes(term) ? 1 : 0),
            0,
          ),
        }))
        .filter((hit) => hit.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
      const score =
        hits.reduce((total, hit) => total + hit.score, 0) +
        terms.reduce(
          (total, term) =>
            total + (normalize(entry.path).includes(term) ? 2 : 0),
          0,
        );
      return {
        path: entry.path,
        score,
        excerpts: hits.map((hit) =>
          lines
            .slice(Math.max(0, hit.index - 1), hit.index + 3)
            .join("\n")
            .slice(0, 1200),
        ),
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  return { results: ranked, source: "GSM-Digital/frutalize-cerebro (privado)" };
}
