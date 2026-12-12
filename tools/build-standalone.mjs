import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const safeForScript = (source) =>
  source
    .replace(/<\/script/gi, "<\\/script")
    .replace(/<\/style/gi, "<\\/style");

const standards = safeForScript(
  read("lib/standards.js").replace(/^export\s+/gm, ""),
);
const demo = safeForScript(
  read("lib/demo.js")
    .replace(/^import\s+.*?;\s*$/gm, "")
    .replace(/^export\s+/gm, ""),
);
const shim = safeForScript(read("tools/standalone-backend.js"));
const app = safeForScript(read("public/app.js"));
const theme = safeForScript(read("public/theme-init.js"));
const css = safeForScript(read("public/styles.css"));

let mammoth = read("node_modules/mammoth/mammoth.browser.min.js")
  .replace(/\/\/# sourceMappingURL=.*$/gm, "");
mammoth = safeForScript(mammoth);

const icon = fs
  .readFileSync(path.join(root, "public/assets/icon-256.png"))
  .toString("base64");

const backend = [
  "(() => {",
  '"use strict";',
  standards,
  demo,
  shim,
  "})();",
].join("\n");

let html = read("public/index.html");

const replacements = [
  [
    '<script src="/theme-init.js"></script>',
    `<script>\n${theme}\n</script>`,
  ],
  [
    '<link rel="stylesheet" href="/styles.css" />',
    `<link rel="icon" type="image/png" href="data:image/png;base64,${icon}" />\n<style>\n${css}\n</style>`,
  ],
  [
    '<script src="/app.js" type="module"></script>',
    `<script>\n${mammoth}\n</script>\n<script>\n${backend}\n</script>\n<script type="module">\n${app}\n</script>`,
  ],
];

for (const [needle, replacement] of replacements) {
  if (!html.includes(needle)) {
    throw new Error(`index.html 中找不到待替换片段：${needle}`);
  }
  // 用函数形式替换，避免替换文本里的 `$&`、`$'` 等被当作特殊模式。
  html = html.replace(needle, () => replacement);
}

const output = path.join(root, "译范-单文件版.html");
fs.writeFileSync(output, html, "utf8");

// GitHub Pages 发布目录：直接访问 https://<用户名>.github.io/<仓库名>/
const docsDir = path.join(root, "docs");
fs.mkdirSync(docsDir, { recursive: true });
fs.writeFileSync(path.join(docsDir, "index.html"), html, "utf8");
fs.writeFileSync(path.join(docsDir, ".nojekyll"), "", "utf8");

const kilobytes = (Buffer.byteLength(html, "utf8") / 1024).toFixed(1);
console.log(`已生成 ${output} 和 docs/index.html（${kilobytes} KB）`);
