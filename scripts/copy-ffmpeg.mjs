import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const source = dirname(require.resolve("@ffmpeg/core"));
const destination = new URL("../public/ffmpeg/", import.meta.url);

mkdirSync(destination, { recursive: true });
for (const file of [
	"ffmpeg-core.js",
	"ffmpeg-core.wasm",
	"ffmpeg-core.worker.js",
]) {
	copyFileSync(join(source, file), new URL(file, destination));
}
