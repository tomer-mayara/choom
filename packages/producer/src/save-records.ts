import type { SaveBaselineNumbers, SaveCandidate, SaveDiscoveryNumbers, SaveFindingsNumbers, SaveFinish, SaveFixedFile, SaveInput,
  SaveNotAssessed, SaveRecord } from './generated/contracts.ts';
import { counted } from './pass-packet-problems.ts';
import type { SaveRun } from './save-sources.ts';

// The records of the attempt of the save pass (CR-006, pass 6, tickets S1 and S3) that save
// collect saves with the four candidates: not-assessed.json, the two facts that the pass workflow
// does not assess, and save.json, the record of the pass with its eleven inputs and the read
// records of the scope notes, the four candidates and the numbers of the first three. The fourth
// candidate is the report, which has no numbers. save finish saves finish.json, the time of
// completion and the four fixed files. This module also has the names of the files of the
// attempt, the paths and the artifact IDs of the fixed files in the run, and the texts that the
// call graph limit gives in more than one record. The module reads and writes no file.
// docs/design/app-a/pass-records.md gives the fields.

// The kinds of the candidates, in the order of save.json: the baseline, the discovery result, the findings record and the report.
export type CandidateKind = SaveCandidate['kind'];
// The numbers of the first three candidates. The report has no numbers in save.json.
export interface CandidateNumbers { baseline: SaveBaselineNumbers; discovery: SaveDiscoveryNumbers; findings: SaveFindingsNumbers }

// The file names of the six records of collect, in the order in which collect saves them, and of the record of finish.
export const candidateNames: Readonly<Record<CandidateKind, string>> = { baseline: 'baseline.candidate.yaml',
  discovery: 'discovery.candidate.yaml', findings: 'findings.candidate.yaml', report: 'report.candidate.md' };
export const notAssessedName = 'not-assessed.json';
export const saveName = 'save.json';
export const collectedNames: readonly string[] = [...Object.values(candidateNames), notAssessedName, saveName];
export const finishName = 'finish.json';

// The bytes of a record of the attempt as JSON with two spaces of indent and a final line feed, as each pass saves a record.
export const jsonBytes = (record: unknown): Buffer => Buffer.from(JSON.stringify(record, null, 2) + '\n');

// The reasons of the two facts that the pass workflow does not assess. The fixed discovery result has a gap for each.
export const notAssessedReasons = {
  entryAnalysis: 'The pass workflow has no entry analysis. No entry point of the snapshot is assessed.',
  resourceAccess: 'The pass workflow has no resource access record. No resource of the snapshot is assessed.',
};
const notAssessedLimits = ['The pass workflow has no entry candidates, no Knip run, no resource access records and no system entry ' +
  'points (decision M8 of CR-006).'];
const saveLimits = [
  'A tool made the four candidates from the registered records of the run. No LLM took part.',
  'The fixed baseline has a part of the use sites: the field baseline.accesses gives the numbers. The comparison record has each site.',
  'The validators of the shared model checked the baseline, the discovery result and the findings record. The report is a view of ' +
    'these three records. No check compared them with the code of the target.',
];

// The calls that the call graph cannot see, after the number of call sites that it did not bind.
export const unseenCalls = 'an untyped value, a computed member, a callback registry or a message channel';

// The number of call sites that the call graph did not bind, of all its call sites: "5 of 17 call sites".
export const unboundSites = ({ unbound, total }: { unbound: number; total: number }): string =>
  `${unbound} of ${counted(total, 'call site')}`;

// The path of each fixed file in the run: the baseline in the folder of its ID, and the discovery result, the findings record and
// the report in the folder of the run.
export const fixedPaths = ({ baselineId, runRef }: Pick<SaveRun, 'baselineId' | 'runRef'>): Readonly<Record<CandidateKind, string>> =>
  ({ baseline: `baselines/${baselineId}/baseline.yaml`, discovery: `runs/${runRef}/discovery.yaml`,
    findings: `runs/${runRef}/findings.yaml`, report: `runs/${runRef}/report.md` });

// The artifact IDs of the fixed findings record, which the overview of the fixed discovery result names, of the fixed discovery
// result and of the fixed report. The fixed baseline has the baseline ID.
export const findingsRef = ({ attemptId }: Pick<SaveRun, 'attemptId'>): string => `${attemptId}-findings`;
export const discoveryRef = ({ attemptId }: Pick<SaveRun, 'attemptId'>): string => `${attemptId}-discovery`;
const reportRef = ({ attemptId }: Pick<SaveRun, 'attemptId'>): string => `${attemptId}-report`;

// The four fixed files of the candidates of save.json, in the order of finish.json: the kind, the artifact ID, the path in the
// run and the SHA-256 of the candidate.
export function fixedFiles({ attemptId, baseline, candidates }: Pick<SaveRecord, 'attemptId' | 'baseline' | 'candidates'>):
  SaveFixedFile[] {
  const refs: Record<CandidateKind, string> = { baseline: baseline.id, discovery: discoveryRef({ attemptId }),
    findings: findingsRef({ attemptId }), report: reportRef({ attemptId }) };
  return candidates.map(({ kind, fixedPath, sha256 }) => ({ kind, ref: refs[kind], path: fixedPath, sha256 }));
}

// finish.json: the time of the first save finish of the attempt, in UTC, and the four fixed files.
export function finishRecord(attemptId: string, completedAt: string, fixed: readonly SaveFixedFile[]): SaveFinish {
  return { formatVersion: 1, attemptId, completedAt, fixed: fixed.map(({ kind, ref, path, sha256 }) => ({ kind, ref, path, sha256 })) };
}

// The evidence reference of a fact of not-assessed.json, such as save-001-file@not-assessed.json#/entryAnalysis.
export const notAssessedRef = ({ attemptId }: Pick<SaveRun, 'attemptId'>, fact: keyof typeof notAssessedReasons): string =>
  `${attemptId}-file@${notAssessedName}#/${fact}`;

export function notAssessedRecord({ attemptId, snapshotRef }: Pick<SaveRun, 'attemptId' | 'snapshotRef'>): SaveNotAssessed {
  return { formatVersion: 1, attemptId, snapshotRef, entryAnalysis: { status: 'not-assessed', reason: notAssessedReasons.entryAnalysis },
    resourceAccess: { status: 'not-assessed', reason: notAssessedReasons.resourceAccess }, limits: [...notAssessedLimits] };
}

// save.json: the inputs in the order of the save pass, the four candidates with their file names, the paths of their fixed files
// and the SHA-256 of their bytes, and the numbers of the first three.
export function saveRecord(run: SaveRun, inputs: readonly SaveInput[], sha256: Readonly<Record<CandidateKind, string>>,
  numbers: CandidateNumbers): SaveRecord {
  const paths = fixedPaths(run);
  const kinds: readonly CandidateKind[] = ['baseline', 'discovery', 'findings', 'report'];
  return { formatVersion: 1, attemptId: run.attemptId, snapshotRef: run.snapshotRef, inputs: inputs.map(({ kind, ref, sha256: digest }) =>
    ({ kind, ref, sha256: digest })), candidates: kinds.map(kind => ({ kind, name: candidateNames[kind], fixedPath: paths[kind],
    sha256: sha256[kind] })), baseline: numbers.baseline, discovery: numbers.discovery, findings: numbers.findings,
  limits: [...saveLimits] };
}
