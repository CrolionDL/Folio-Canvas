const fs = require("node:fs");
const path = require("node:path");
const root = process.argv[2];
if (!root || !path.isAbsolute(root))
  throw Error("Pass the absolute path of the test vault.");
const vault = fs.realpathSync(root);
const directory = path.join(vault, ".obsidian", "plugins");
if (fs.realpathSync(directory) !== directory)
  throw Error(
    "The plugin directory belongs to a shared store. Deploy to the isolated test vault.",
  );
const dist = path.join(__dirname, "../dist");
const manifest = JSON.parse(
  fs.readFileSync(path.join(dist, "manifest.json"), "utf8"),
);
const dest = path.join(directory, manifest.id);
fs.mkdirSync(dest, { recursive: true });
if (fs.realpathSync(dest) !== dest)
  throw Error("Plugin destination is a symlink.");
for (const name of ["styles.css", "main.js", "manifest.json"]) {
  const temp = path.join(dest, "." + name + "." + process.pid + ".tmp");
  fs.copyFileSync(path.join(dist, name), temp, fs.constants.COPYFILE_EXCL);
  fs.renameSync(temp, path.join(dest, name));
}
console.log(
  "Installed " + manifest.name + " " + manifest.version + " into " + dest,
);
