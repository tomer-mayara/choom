import { validateQuestionsAndGaps } from '@choom/baseline-model/discovery-result';

// The question and gap contract of the viewer (CR-004), from @choom/baseline-model:
// the exact fields and the limits of each question and gap, at most 5,000 of them
// together, unique IDs, and at most 4 MiB of text. Later records keep each question
// and gap unchanged, so the producer checks the records where they enter a run:
// Stage 1 finish. In a run of the six stages, which are retired (CR-006, ticket R1),
// Stages 2 and 3 and the shared record checks of Stages 4 to 6 also checked them.
// `discovery` holds the questions and gaps that the action saves.
export function checkQuestionsAndGaps(discovery: unknown): void {
  const check = validateQuestionsAndGaps(discovery);
  if (check.status === 'invalid')
    throw new Error('The questions and gaps do not match the discovery contract of the viewer. ' + check.message);
}
