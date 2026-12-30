import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function walk(dir: string, files: string[] = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

test("cada página do dashboard com dados tem loading próprio e fiel à rota", () => {
  const app = new URL("../src/app/dashboard", import.meta.url).pathname;
  const pages = walk(app).filter((path) => path.endsWith("/page.tsx"));
  for (const page of pages) {
    const loading = page.replace(/page\.tsx$/, "loading.tsx");
    assert.equal(
      statSync(loading, { throwIfNoEntry: false })?.isFile() ?? false,
      true,
      loading,
    );
    assert.match(readFileSync(loading, "utf8"), /RouteLoading/);
  }
});

test("o loading pai do dashboard escolhe o esqueleto pelo caminho atual", () => {
  const loading = source("src/app/dashboard/loading.tsx");
  const picker = source("src/components/feedback/route-loading.tsx");
  const skeletons = source("src/components/feedback/route-skeletons.tsx");
  assert.match(loading, /RouteLoading/);
  assert.match(picker, /usePathname/);
  assert.match(skeletons, /\/dashboard\/recebimentos\/novo/);
  assert.match(skeletons, /ReceiptPageSkeleton/);
  assert.match(skeletons, /receipt-step/);
  assert.doesNotMatch(loading, /variant="dashboard"/);
});

test("os esqueletos reutilizam o layout real e os filtros fechados", () => {
  const skeletons = source("src/components/feedback/route-skeletons.tsx");
  assert.match(skeletons, /receipt-page layout-stack/);
  assert.match(skeletons, /finance-indicators/);
  assert.match(skeletons, /support-status-grid/);
  assert.match(skeletons, /catalog-hub/);
  assert.match(skeletons, /task-card-grid/);
  assert.match(skeletons, /collapsible-filters/);
  assert.match(skeletons, /lots-mobile-list/);
  assert.match(skeletons, /lots-desktop-table/);
  assert.doesNotMatch(skeletons, /<details[^>]*\sopen/);
  assert.doesNotMatch(skeletons, /Olá, equipe/);
  assert.doesNotMatch(skeletons, /Dados da entrega/);
  assert.doesNotMatch(skeletons, /receipt-step-chevron/);
  assert.match(skeletons, /skeleton-line-home-greeting/);
  assert.equal(
    statSync(new URL("../src/app/login/loading.tsx", import.meta.url), {
      throwIfNoEntry: false,
    }),
    undefined,
  );
});
