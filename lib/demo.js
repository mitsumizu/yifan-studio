import { STANDARDS, languageForPrompt } from "./standards.js";

export function buildDemoOutput({ standardId, sourceLang, targetLang, text = "" }) {
  const standard = STANDARDS[standardId];
  if (!standard) throw new Error("未知的翻译标准");

  const sourcePreview = Array.from(String(text).replace(/\s+/g, " ").trim())
    .slice(0, 48)
    .join("");
  const demoAnnotations = sourcePreview
    ? [
        {
          id: "d1",
          type: "其他",
          severity: "minor",
          sourceQuote: sourcePreview,
          targetQuote: "【演示模式 · 非真实翻译】",
          note: "这是用于验证原文与译文联动高亮的演示标注，不代表真实翻译差异。",
        },
      ]
    : [];

  return `## 译文

【演示模式 · 非真实翻译】
配置 API 密钥后，这里会显示从 ${languageForPrompt(sourceLang)} 翻译为 ${languageForPrompt(targetLang)} 的完整译文。

这是界面与流程预览，不会调用翻译 API，也不会产生费用。正式输出只包含目标语译文，不包含这段说明。

## 标准符合性记录

- 标准：${standard.name}（${standard.region}）
- 当前状态：演示模式，未调用模型，未生成真实译文。
- 流程预览：${standard.steps.join(" → ")}
- 正式生成时，此处会记录项目假设、关键术语、完整性/准确性检查、发现并修正的问题，以及遗留风险。
- 说明：${standard.note}

配置 API 密钥并关闭演示模式后，即可获得基于该标准的真实译文与质量记录。

## 差异标注
\`\`\`json
${JSON.stringify(demoAnnotations, null, 2)}
\`\`\``;
}

export function chunkForStreaming(text, size = 72) {
  const characters = Array.from(text);
  const chunks = [];
  for (let index = 0; index < characters.length; index += size) {
    chunks.push(characters.slice(index, index + size).join(""));
  }
  return chunks;
}
