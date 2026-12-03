import { createRequire } from 'node:module';
import { join } from 'node:path';
import type * as Ripgrep from '@vscode/ripgrep';
import type * as TsMorph from 'ts-morph';
import type { SyntaxTool } from './generated/contracts.ts';
import { assert, hash } from './record-checks.ts';
import { ripgrepVersion } from './ripgrep.ts';
import { syntaxParser } from './snapshot-project.ts';
import { read } from './stage-3-inputs.ts';
import type { RipgrepTool } from './stage-3-text-search.ts';

// The packages of the trusted tool checkout that a helper loads, such as YAML,
// picomatch, ts-morph and ripgrep. A module must resolve into the folder of its
// package in the node_modules folder of the checkout.
// The record of the syntax parser, as components collect saves it in outline.json,
// and as Stage 4 collect saved it in source-sites.json in a run of the six stages.
type ParserRecord = { [Key in keyof SyntaxTool]: SyntaxTool[Key] };

export class TrustedModules {
  readonly #tools: string;
  readonly #require: NodeJS.Require;

  constructor(tools: string) {
    this.#tools = tools;
    this.#require = createRequire(join(tools, 'package.json'));
  }

  // A module of a package of the checkout. `label` names the package in the refusal.
  load(name: string, label: string): unknown {
    const [first = '', second = ''] = name.split('/');
    const path = this.#require.resolve(name);
    assert(path.startsWith(join(this.#tools, 'node_modules', first.startsWith('@') ? first + '/' + second : first) + '/'),
      'Use ' + label + ' from the trusted checkout.');
    read(path);
    return this.#require(path);
  }

  // ts-morph with its own copy of TypeScript, and the record of the parser: its name,
  // the versions of Node, ts-morph and TypeScript, and the SHA-256 of each tool file
  // that loading ts-morph added to the module cache.
  syntaxParser(): { tsMorph: typeof TsMorph; parser: ParserRecord } {
    const modules = join(this.#tools, 'node_modules') + '/';
    const before = new Set(Object.keys(this.#require.cache));
    const tsMorph = this.load('ts-morph', 'ts-morph') as typeof TsMorph;
    const { version } = this.load('ts-morph/package.json', 'ts-morph') as { version: string };
    const loaded = Object.keys(this.#require.cache).filter(path => path.startsWith(modules) && !before.has(path)).sort();
    return { tsMorph, parser: { name: syntaxParser, node: process.version, tsMorph: version, typescript: tsMorph.ts.version,
      modules: Object.fromEntries(loaded.map(path => [path.slice(modules.length), hash(read(path))])) } };
  }

  // The ripgrep program of the checkout, which @vscode/ripgrep names in the package of
  // this platform, and its record as the text search saves it: the first line of
  // rg --version, the path of the program in node_modules, and its SHA-256.
  ripgrep(): { program: string; tool: RipgrepTool } {
    const modules = join(this.#tools, 'node_modules') + '/';
    const { rgPath } = this.load('@vscode/ripgrep', '@vscode/ripgrep') as typeof Ripgrep;
    assert(rgPath.startsWith(modules + '@vscode/ripgrep-'), 'Use @vscode/ripgrep from the trusted checkout.');
    return { program: rgPath,
      tool: { version: ripgrepVersion(rgPath), program: rgPath.slice(modules.length), sha256: hash(read(rgPath)) } };
  }
}
