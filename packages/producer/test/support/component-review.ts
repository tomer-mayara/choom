import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { ComponentPacket } from "../../src/generated/contracts.ts";

// The review folder of components finish (CR-006, ticket C5): the packet of the worker,
// its complete visible response and the call record. The worker writes the packet as a
// file, and its response is its last report: the response does not repeat the packet.

// The texts of the three files of a review folder.
export interface ComponentReview { packet: string; response: string; call: string }

// A call record with the metadata that the session does not expose as unknown.
export const reviewCall: Record<string, unknown> = { provider: "unknown", model: "unknown", date: "unknown", settings: "unknown",
  hiddenReasoning: "not-saved" };

// The last report of the worker.
export const reviewResponse = "I read each source file of the scope list and wrote the packet as packet.yaml. " +
  "components check prints no problem.\n";

// The review files of a packet: the packet as YAML, the last report of the worker and the call record.
export function componentReview(packet: ComponentPacket | object): ComponentReview {
  return { packet: stringify(packet), response: reviewResponse, call: stringify(reviewCall) };
}

// Writes the files of the review in a new folder, and returns the path of the folder.
export function writeComponentReview(folder: string, { packet, response, call }: ComponentReview): string {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "packet.yaml"), packet);
  writeFileSync(join(folder, "llm-response.md"), response);
  writeFileSync(join(folder, "llm-call.yaml"), call);
  return folder;
}
