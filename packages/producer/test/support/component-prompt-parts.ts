// The parts of a component prompt (CR-006, ticket C2), as the unit tests and the
// behavior steps read them. Each part starts with a ## heading. A check reads a part
// with its lines joined by single spaces, so that it does not depend on the line breaks.
// Ticket I5: the Method part of the interface prompt has a list of rules after its
// numbered steps, so the steps end at the first line after them that is not indented.
const joined = (text: string): string => text.replace(/\s+/g, " ").trim();

export class PromptParts {
  // The text after the heading line of each part, by heading, in the order of the prompt.
  readonly #parts = new Map<string, string>();

  constructor(prompt: string) {
    for (const part of prompt.split(/^## /m).slice(1)) {
      const [heading = "", ...lines] = part.split("\n");
      this.#parts.set(heading, lines.join("\n"));
    }
  }

  // The headings of the parts, in order.
  get headings(): string[] {
    return [...this.#parts.keys()];
  }

  // The text of a part with its lines joined.
  part(heading: string): string {
    return joined(this.#text(heading));
  }

  // The numbered steps of the Method part, in order, each with its lines joined.
  methodSteps(): string[] {
    return this.#method().steps.split(/^(?=\d+\. )/m).map(joined).filter((step) => step !== "");
  }

  // The items of the list after the numbered steps of the Method part, in order, each with its lines joined and without
  // its "- " (ticket I5). A Method part without such a list gives no item.
  methodRules(): string[] {
    return this.#method().rest.split(/^- /m).slice(1).map(joined);
  }

  // The Method part in two pieces: the numbered steps, and the text after them, from the first line that is not indented
  // and does not start a numbered step.
  #method(): { steps: string; rest: string } {
    const text = this.#text("Method");
    const end = text.search(/^(?!\d+\. )\S/m);
    return end < 0 ? { steps: text, rest: "" } : { steps: text.slice(0, end), rest: text.slice(end) };
  }

  #text(heading: string): string {
    const text = this.#parts.get(heading);
    if (text === undefined) throw new Error(`The prompt has no part with the heading ${heading}.`);
    return text;
  }
}
