// The guardrail for generated text: every number the model writes must exist in the facts we gave it.

export function numbersAreGrounded(output: string, facts: unknown): boolean {
  const allowed = new Set(JSON.stringify(facts).match(/\d+(\.\d+)?/g) ?? []);
  return (output.match(/\d+(\.\d+)?/g) ?? []).every((n) => allowed.has(n));
}
