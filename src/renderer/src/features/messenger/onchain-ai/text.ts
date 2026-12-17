/** Cuts a token-capped continuation back to its last sentence end, else its last whole word. */
export function trimToBoundary(text: string): string {
  const sentence = /^[\s\S]*[.!?]["')]?(?=\s|$)/.exec(text)
  if (sentence) return sentence[0]
  const word = text.lastIndexOf(' ')
  return word > 0 ? text.slice(0, word) : text
}
