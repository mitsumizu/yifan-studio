import fs from "node:fs";
import path from "node:path";

const assets = path.resolve("public/assets");
const sizes = [16, 32, 48, 64, 128, 256];
const images = sizes.map((size) => ({
  size,
  data: fs.readFileSync(path.join(assets, `icon-${size}.png`)),
}));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);

const entries = [];
let offset = 6 + images.length * 16;
for (const image of images) {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(image.size >= 256 ? 0 : image.size, 0);
  entry.writeUInt8(image.size >= 256 ? 0 : image.size, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(image.data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += image.data.length;
  entries.push(entry);
}

const icon = Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
fs.writeFileSync(path.join(assets, "icon.ico"), icon);

for (const size of sizes) {
  if (size !== 256) fs.unlinkSync(path.join(assets, `icon-${size}.png`));
}
console.log(`Wrote icon.ico (${icon.length} bytes)`);
