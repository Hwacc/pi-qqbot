const fs = require("fs");
const path = require("path");

const [configPath, extDir, homeArg] = process.argv.slice(2);
const home = homeArg || require("os").homedir();

function normalize(entry) {
	let value = String(entry).replace(/\\/g, "/");
	if (value === "~") value = home.replace(/\\/g, "/");
	else if (value.startsWith("~/")) value = home.replace(/\\/g, "/") + value.slice(1);
	return value.replace(/\/+$/, "").toLowerCase();
}

if (!configPath || !extDir || !fs.existsSync(configPath) || !fs.existsSync(extDir)) {
	process.exit(0);
}

const files = fs
	.readdirSync(extDir)
	.filter((name) => name.endsWith(".ts"))
	.sort();
if (files.length === 0) process.exit(0);

const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const list = Array.isArray(config.extensions) ? config.extensions.slice() : [];
const seen = new Set(list.map(normalize));
let changed = false;

for (const file of files) {
	const absolute = path.join(extDir, file);
	const relative = path.relative(home, absolute);
	const entry =
		relative && !relative.startsWith("..") && !path.isAbsolute(relative)
			? `~/${relative.replace(/\\/g, "/")}`
			: absolute.replace(/\\/g, "/");
	if (seen.has(normalize(entry))) continue;
	list.push(entry);
	seen.add(normalize(entry));
	changed = true;
}

if (changed) {
	config.extensions = list;
	fs.copyFileSync(configPath, `${configPath}.bak`);
	fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
	console.log(`Updated extensions in ${configPath}`);
}
