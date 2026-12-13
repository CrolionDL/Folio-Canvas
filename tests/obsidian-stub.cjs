// What "obsidian" resolves to in the Node unit tests (the package ships only type declarations).
// Unit tests run the platform-neutral modules; Platform reports a non-Mac host so shortcut labels are stable.
exports.Platform = { isMacOS: false };
