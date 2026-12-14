export type MessageParams = Record<string, string | number>;
/** A message: plain text with `{name}` placeholders, or a function for wording that depends on a value. */
export type Entry = string | ((params: MessageParams) => string);
