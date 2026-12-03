import { describe, expect, test } from "bun:test";
import type { TypeFacts } from "../../src/interfaces-types.ts";
import { seededTypeFacts } from "../fixtures/passes/interface-packet.ts";
import { seededRepository } from "../fixtures/passes/seeded-repository.ts";
import { typeFactsOf } from "../support/surface-snapshot.ts";

// The types that check 10 of interfaces check reads (CR-006, ticket D2), from the type checker of
// the surface inventory on small snapshots in a scratch folder: the types that the declarations
// of each member name, and the types that the fields of each type name. A type is an interface,
// a type alias, an enum or a class of a file of the snapshot. A member names the types of its
// type parameters, its parameters and its return type, or its declared type, at each depth. A
// field is a property, an index signature or an accessor that is not private, protected or
// static. In a field, a function type and a method of an object type name no type. The component
// billing owns each file of a case, unless the case says otherwise.
const path = "src/billing/store.ts";
const at = (name: string, file = path): string => `${file}#${name}`;
// Empty interfaces A, B, and so on, that a case can name.
const types = (...names: string[]): string => names.map((name) => `export interface ${name} {}`).join("\n");
// The types that each member names, and the types that the fields of each type name, by ID.
const namedOf = (facts: TypeFacts): Record<string, readonly string[]> => Object.fromEntries(facts.named);
const fieldsOf = (facts: TypeFacts): Record<string, readonly string[]> =>
  Object.fromEntries([...facts.types].map(([id, { fields }]) => [id, fields]));
// The facts of one file of billing.
const factsOf = (...lines: string[]): TypeFacts => typeFactsOf({ [path]: lines.join("\n") + "\n" }, { billing: [path] });

describe("the types that a member names", () => {
  test("are the types of its type parameters, its parameters and its return type, also in an array, a union or a type argument",
    () => {
      expect(namedOf(factsOf(types("A", "B", "C", "D"), "export type E = string;",
        "export function load<T extends A = B>(rows: C[], index: Map<string, D> | null): Promise<E> {",
        "  return Promise.resolve('');", "}"))).toEqual({ [at("load")]: ["A", "B", "C", "D", "E"].map((name) => at(name)) });
    });

  test("are also the types of a function type and of a method of an object type in its signature", () => {
    expect(namedOf(factsOf(types("A", "B", "C"), "export function each(visit: (a: A) => B, options: { make(): C }): void {}")))
      .toEqual({ [at("each")]: [at("A"), at("B"), at("C")] });
  });

  test("are the declared type of a value, the signature of a function value, and the type of an assertion, but not as const",
    () => {
      expect(namedOf(factsOf(types("A", "B", "C", "D", "E"),
        "export const a: A = {};",
        "export const b = (input: B): C => input as unknown as C;",
        "export const d = {} as D;",
        "export const e = { kind: 'e' } as const;",
        "export const f = {} satisfies E;",
        "export const g = 1;"))).toEqual({ [at("a")]: [at("A")], [at("b")]: [at("B"), at("C")], [at("d")]: [at("D")] });
    });

  test("are, for a class, the types of its type parameters, and each member of the class names its own types", () => {
    expect(namedOf(factsOf(types("A", "B", "C", "D", "E", "F", "G", "H", "Iface"), "export class Base {}",
      "export class Store<T extends A> extends Base implements Iface {",
      "  static open(b: B): Store<A> {", "    return new Store(b as unknown as D, 1 as unknown as E);", "  }",
      "  rows: C[] = [];",
      "  constructor(public readonly d: D, e: E) {",
      "    super();", "  }",
      "  get size(): F {", "    return {};", "  }",
      "  set size(value: G) {}",
      "  save(h: H): void {}",
      "}"))).toEqual({ [at("Store")]: [at("A")], [at("Store.open")]: [at("B"), at("Store"), at("A")], [at("Store.rows")]: [at("C")],
      [at("Store.d")]: [at("D")], [at("Store.size")]: [at("F"), at("G")], [at("Store.save")]: [at("H")] });
  });

  test("are no types of the standard library and no type parameters", () => {
    expect(namedOf(factsOf("export function keep<T>(value: T, list: Array<string>): Promise<Map<string, T>> {",
      "  return Promise.resolve(new Map([[list[0] ?? '', value]]));", "}"))).toEqual({});
  });
});

// typeof of a class names the class, and the type of an enum member names its enum.
describe("the names of a type", () => {
  const declaring = "src/billing/types.ts";
  const api = "src/billing/api.ts";
  const files = {
    [declaring]: "export interface Row {}\nexport interface Line {}\nexport class Store {}\nexport enum Color { Red, Blue }\n" +
      "export interface Unit {}\n",
    "src/billing/index.ts": "export * from './types';\n",
    [api]: ["import type { Row } from './types';", "import { Line as Entry, Store } from './types';",
      "import * as kinds from './types';", "import { Unit } from './index';",
      "export function a(row: Row, entry: Entry, store: typeof Store): kinds.Color.Red {", "  return kinds.Color.Red;", "}",
      "export function b(unit: Unit, line: import('./types').Line): void {}", ""].join("\n"),
  };

  test("go through an import, a renamed import, a namespace import, a barrel and an import type, to the declaration", () => {
    expect(namedOf(typeFactsOf(files, { billing: Object.keys(files) }))).toEqual({
      [at("a", api)]: [at("Row", declaring), at("Line", declaring), at("Store", declaring), at("Color", declaring)],
      [at("b", api)]: [at("Unit", declaring), at("Line", declaring)] });
  });
});

describe("the types that the fields of a type name", () => {
  test("are, for an interface, the types of its type parameters, properties, index signatures and accessors, not of a method", () => {
    expect(fieldsOf(factsOf(types("A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "Base"),
      "export interface Shape<T extends A = B> extends Base {",
      "  c: C;", "  readonly d?: D[];", "  [key: string]: E | F | G | undefined;", "  get f(): F;", "  set f(value: G);",
      "  method(h: H): I;", "  (call: J): K;", "  new (value: L): M;", "}"))[at("Shape")])
      .toEqual(["A", "B", "C", "D", "E", "F", "G"].map((name) => at(name)));
  });

  test("are, for a type alias, the types of its definition, without a function type or a method of an object type", () => {
    expect(fieldsOf(factsOf(types("N", "O", "P", "Q", "R", "S", "T1", "U", "V", "W"),
      "export type Mixed = N | O[] | Map<string, P> | { q: Q; run(r: R): S } | ((t: T1) => U) | (V & W);"))[at("Mixed")])
      .toEqual(["N", "O", "P", "Q", "V", "W"].map((name) => at(name)));
  });

  test("are, for a class, the types of its fields and parameter properties that are not private, protected or static", () => {
    expect(fieldsOf(factsOf(types("A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N"),
      "export class Store {",
      "  a: A = {};", "  private b: B = {};", "  protected c: C = {};", "  #d: D = {};", "  static e: E = {};",
      "  constructor(public readonly f: F, private g: G, protected h: H, i: I) {", "    this.#d = i;", "  }",
      "  get j(): J {", "    return {};", "  }", "  set j(value: K) {}",
      "  private get l(): L {", "    return {};", "  }",
      "  method(m: M): N {", "    return m;", "  }",
      "}"))[at("Store")]).toEqual([at("A"), at("F"), at("J"), at("K")]);
  });

  test("of two declarations of one interface are the types of both, and an enum has no field", () => {
    const facts = fieldsOf(factsOf(types("A", "B"), "export interface Twice { a: A }", "export interface Twice { b: B }",
      "export enum Color { Red }"));
    expect([facts[at("Twice")], facts[at("Color")]]).toEqual([[at("A"), at("B")], []]);
  });
});

describe("the types of the facts", () => {
  test("are the types of the files that the inventory read, also a type without an export, and not a type of another file", () => {
    const other = "src/outside/other.ts";
    const facts = typeFactsOf({ [path]: ["import { Outside } from '../outside/other';", "interface Hidden { row: Row }",
      "export interface Row {}", "export function load(): Hidden {", "  return { row: {} };", "}",
      "export function far(outside: Outside): void {}", ""].join("\n"), [other]: "export interface Outside {}\n" }, { billing: [path] });
    expect({ named: namedOf(facts), types: Object.fromEntries(facts.types) }).toEqual({
      named: { [at("load")]: [at("Hidden")], [at("far")]: [at("Outside", other)] },
      types: { [at("Hidden")]: { path, fields: [at("Row")] }, [at("Row")]: { path, fields: [] } } });
  });

  test("of the seeded repository are the facts of the unit tests of check 10", () => {
    const owners = { billing: ["src/billing/index.ts", "src/billing/invoice.ts"],
      orders: ["src/orders/orders.ts", "src/orders/refunds.ts", "test/orders.test.ts"],
      reporting: ["src/reporting/email.ts", "src/reporting/pdf.ts"], plugins: ["src/plugins/plugins.ts"] };
    const facts = typeFactsOf(seededRepository, owners);
    expect({ named: namedOf(facts), types: Object.fromEntries(facts.types) })
      .toEqual({ named: namedOf(seededTypeFacts), types: Object.fromEntries(seededTypeFacts.types) });
  });
});
