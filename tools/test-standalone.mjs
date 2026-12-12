import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "译范-单文件版.html");
const browser =
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const port = 9333;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "yifan-standalone-test-"));
const fileUrl = new URL(`file:///${target.replace(/\\/g, "/")}`).href;

const child = spawn(
  browser,
  [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--allow-file-access-from-files",
    fileUrl,
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);

let browserError = "";
child.stderr.on("data", (chunk) => {
  browserError += String(chunk);
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getTarget() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
      const page = list.find((item) => item.type === "page" && item.url.startsWith("file:"));
      if (page) return page;
    } catch {
      /* browser still starting */
    }
    await wait(250);
  }
  throw new Error(`无法连接无头浏览器。${browserError.slice(0, 500)}`);
}

function connect(url) {
  const socket = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    socket.onopen = () => resolve();
    socket.onerror = (event) => reject(new Error(`WebSocket 错误：${event.message || ""}`));
  });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (!message.id) {
      if (message.method === "Runtime.exceptionThrown") {
        console.error(
          "PAGE EXCEPTION:",
          JSON.stringify(message.params.exceptionDetails).slice(0, 600),
        );
      }
      if (message.method === "Runtime.consoleAPICalled") {
        console.log(
          "PAGE CONSOLE:",
          message.params.type,
          message.params.args
            .map((arg) => arg.value ?? arg.description ?? "")
            .join(" ")
            .slice(0, 300),
        );
      }
      return;
    }
    const handler = pending.get(message.id);
    if (!handler) return;
    pending.delete(message.id);
    if (message.error) handler.reject(new Error(message.error.message));
    else handler.resolve(message.result);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { ready, send, close: () => socket.close() };
}

let exitCode = 0;
try {
  const page = await getTarget();
  const cdp = connect(page.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send("Runtime.enable");

  const evaluate = async (expression) => {
    const result = await cdp.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      timeout: 120000,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text ||
          "页面脚本异常",
      );
    }
    return result.result.value;
  };

  for (let attempt = 0; attempt < 60; attempt += 1) {
    const ready = await evaluate(
      `document.readyState === "complete" && window.fetch.name === "standaloneFetch"`,
    );
    if (ready) break;
    await wait(250);
  }

  const diagnostics = await evaluate(`JSON.stringify({
    fetchName: window.fetch.name,
    scriptSizes: [...document.scripts].map((script) => script.textContent.length),
    readyState: document.readyState,
    cardCount: document.querySelectorAll(".standard-card").length,
    baseURI: document.baseURI,
    resolvedPath: (() => { try { return new URL("/api/status", document.baseURI).pathname; } catch (error) { return String(error); } })()
  })`);
  console.log("diagnostics:", diagnostics);

  const status = JSON.parse(
    await evaluate(`(async () => {
      const response = await fetch("/api/status");
      const data = await response.json();
      return JSON.stringify({
        ok: data.ok,
        version: data.version,
        ids: data.standards.map((standard) => standard.id),
        cardsRendered: document.querySelectorAll(".standard-card").length,
        hasGbText: document.body.innerText.includes("GB/T 19363.1"),
      });
    })()`),
  );
  console.log("status:", status);

  const demo = JSON.parse(
    await evaluate(`(async () => {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          standardId: "gb",
          text: "Hello world. This is a demo.",
          sourceLang: "en",
          targetLang: "zh",
          demo: true,
        }),
      });
      if (!response.ok) return JSON.stringify({ http: response.status });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
      const events = [...buffer.matchAll(/event: (\\w+)/g)].map((match) => match[1]);
      return JSON.stringify({
        meta: events[0] || null,
        deltas: events.filter((name) => name === "delta").length,
        done: events.includes("done"),
        errored: events.includes("error"),
        hasTranslationHeading: buffer.includes("## 译文"),
      });
    })()`),
  );
  console.log("demo:", demo);

  const extract = JSON.parse(
    await evaluate(`(async () => {
      const text = "Hello 世界\\nSecond line";
      const bytes = new TextEncoder().encode(text);
      let binary = "";
      bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
      const response = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: "sample.txt", base64: btoa(binary) }),
      });
      const data = await response.json();
      return JSON.stringify({ ok: data.ok, text: data.text, characters: data.characters });
    })()`),
  );
  console.log("extract:", extract);

  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello DOCX 世界</w:t></w:r></w:p></w:body></w:document>`,
  );
  const docxBase64 = await zip.generateAsync({ type: "base64" });
  const docx = JSON.parse(
    await evaluate(`(async () => {
      const response = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: "sample.docx", base64: ${JSON.stringify(docxBase64)} }),
      });
      const data = await response.json();
      return JSON.stringify({ ok: data.ok, text: data.text, characters: data.characters });
    })()`),
  );
  console.log("docx:", docx);

  const noKey = JSON.parse(
    await evaluate(`(async () => {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          standardId: "gb",
          text: "Hello",
          sourceLang: "en",
          targetLang: "zh",
          demo: false,
          model: "deepseek-chat",
        }),
      });
      const data = await response.json();
      return JSON.stringify({ status: response.status, code: data.code });
    })()`),
  );
  console.log("no-key:", noKey);

  const liveError = await evaluate(`(async () => {
    const response = await fetch("/api/translate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-anthropic-key": "invalid-test-key",
        "x-anthropic-base-url": "https://api.deepseek.com/anthropic",
        "x-api-protocol": "anthropic",
      },
      body: JSON.stringify({
        standardId: "gb",
        text: "Hello world.",
        sourceLang: "en",
        targetLang: "zh",
        demo: false,
        model: "deepseek-chat",
      }),
    });
    if (!response.ok) {
      const data = await response.json();
      return "HTTP " + response.status + " " + data.code;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
    }
    const match = buffer.match(/event: error\\ndata: (.+)/);
    return match ? "SSE " + match[1] : "SSE " + buffer.slice(0, 200);
  })()`);
  console.log("live-api:", liveError);

  const failures = [];
  if (!status.ok || status.ids.length !== 4) failures.push("标准状态");
  if (status.cardsRendered < 4) failures.push("卡片渲染");
  if (!demo.done || demo.deltas < 1 || demo.errored) failures.push("演示流");
  if (!extract.ok || !extract.text.includes("世界")) failures.push("文本提取");
  if (!docx.ok || !docx.text.includes("DOCX")) failures.push("DOCX 提取");
  if (noKey.status !== 401 || noKey.code !== "NO_API_KEY") failures.push("无密钥校验");
  if (!/AUTH|NO_API_KEY|NETWORK/.test(liveError)) failures.push("真实请求错误映射");

  cdp.close();
  if (failures.length) {
    console.error("FAILED:", failures.join("、"));
    exitCode = 1;
  } else {
    console.log("ALL PASSED");
  }
} catch (error) {
  console.error(error.stack || error.message);
  exitCode = 1;
} finally {
  try {
    child.kill();
  } catch {
    /* ignore */
  }
  await wait(300);
  try {
    fs.rmSync(profile, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  process.exit(exitCode);
}
