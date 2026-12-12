import path from "node:path";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

const MAX_FILE_BYTES = 30 * 1024 * 1024;

const extensionOf = (fileName) =>
  path.extname(String(fileName || "")).toLowerCase();

function decodeText(buffer) {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  const replacementCount = (utf8.match(/�/g) || []).length;
  if (replacementCount > Math.max(3, utf8.length * 0.002)) {
    try {
      return new TextDecoder("gb18030", { fatal: false }).decode(buffer);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

function tidy(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .replace(/^﻿/, "")
    .trim();
}

export async function extractDocument({ fileName, base64 }) {
  if (!base64 || typeof base64 !== "string") {
    throw new Error("没有收到文件内容");
  }

  const buffer = Buffer.from(base64, "base64");
  if (!buffer.length) throw new Error("文件为空");
  if (buffer.length > MAX_FILE_BYTES) {
    throw new Error("文件超过 30 MB，请先拆分或压缩后再上传");
  }

  const extension = extensionOf(fileName);
  let text = "";
  let pages = null;
  let warnings = [];

  if ([".txt", ".md", ".markdown", ".csv", ".tsv", ".json"].includes(extension)) {
    text = decodeText(buffer);
  } else if (extension === ".docx") {
    const result = await mammoth.convertToMarkdown({ buffer });
    text = String(result.value || "").replace(
      /\\([\\`*_{}\[\]()#+\-.!>])/g,
      "$1",
    );
    warnings = (result.messages || [])
      .filter((message) => message.type === "warning")
      .map((message) => message.message)
      .slice(0, 5);
  } else if (extension === ".pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const result = await extractText(pdf, { mergePages: true });
    text = result.text || "";
    pages = result.totalPages || null;
  } else if (extension === ".doc") {
    throw new Error("暂不支持旧版 .doc，请用 Word 另存为 .docx 后再上传");
  } else {
    throw new Error("支持 TXT、Markdown、CSV、DOCX、PDF；其他格式请先转换为文本");
  }

  text = tidy(text);
  if (!text) {
    throw new Error(
      extension === ".pdf"
        ? "没有从 PDF 中提取到文字，可能是扫描件。请先做 OCR，或改用 DOCX/TXT。"
        : "没有从文件中提取到文字",
    );
  }

  return {
    text,
    pages,
    warnings,
    characters: Array.from(text).length,
    bytes: buffer.length,
    extension,
  };
}
