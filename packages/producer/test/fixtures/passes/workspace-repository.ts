// A small workspace for the call graph of the pass workflow (CR-006, ticket G5). The
// root package.json declares the workspace packages/*. The package app imports priceOf
// from the package model by the name of the package, and the exports of model name its
// TypeScript source file. The target has no compiler settings, so Stage 1 names the
// Choom parsing profile, which resolves imports as a bundler does.
const json = (value: unknown): string => JSON.stringify(value, null, 2) + "\n";

export const workspaceRepository: Record<string, string> = {
  "package.json": json({ name: "shop", private: true, type: "module", workspaces: ["packages/*"] }),
  "packages/model/package.json": json({ name: "@shop/model", version: "1.0.0", type: "module",
    exports: { ".": "./src/prices.ts" } }),
  "packages/model/src/prices.ts": "export function priceOf(cents: number): string {\n  return (cents / 100).toFixed(2);\n}\n",
  "packages/app/package.json": json({ name: "@shop/app", version: "1.0.0", type: "module",
    dependencies: { "@shop/model": "1.0.0" } }),
  "packages/app/src/checkout.ts": "import { priceOf } from '@shop/model';\n\n" +
    "export function checkout(cents: number): string {\n  return 'Total: ' + priceOf(cents);\n}\n",
};
