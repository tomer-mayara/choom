// The path selectors of a component membership, and the components that they give
// a file. The component pass and the comparison select files with them. In a run of
// the six stages, the symbol selectors of a baseline also divided a file into code
// units in this module. The six stages are retired (CR-006, ticket R1), and that
// division went with them.
export interface PathSelectors { paths?: readonly string[]; excludePaths?: readonly string[] }

const selects = (path: string, selector: string): boolean =>
  selector.endsWith('/**') ? path.startsWith(selector.slice(0, -2)) : path === selector;

// The components whose path selectors select a file: an exact path or a subtree
// that ends in /**, less the excluded paths.
export function pathOwners(path: string, memberships: ReadonlyMap<unknown, PathSelectors>): unknown[] {
  return [...memberships].filter(([, { paths = [], excludePaths = [] }]) => paths.some(selector => selects(path, selector)) &&
    !excludePaths.some(selector => selects(path, selector))).map(([id]) => id);
}
