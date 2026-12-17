<div align="center">

  <h1>docmd-assistant</h1>

  <p>
    <b>Headless, UI-agnostic RAG assistant engine for documentation and web applications.</b><br/>
    Grounded answers with passage citations, extensible tool execution, and multi-provider routing.
  </p>

  <p>
    <a href="https://www.npmjs.com/package/docmd-assistant"><img src="https://img.shields.io/npm/v/docmd-assistant.svg?style=flat-square&color=CB3837" alt="npm version"></a>
    <a href="https://www.npmjs.com/package/docmd-assistant?activeTab=versions"><img src="https://img.shields.io/npm/dm/docmd-assistant.svg?style=flat-square&color=38bd24" alt="monthly downloads"></a>
    <a href="https://github.com/docmd-io/docmd-assistant"><img src="https://img.shields.io/github/stars/docmd-io/docmd-assistant?style=flat-square&logo=github" alt="GitHub stars"></a>
    <a href="https://github.com/docmd-io/docmd-assistant/blob/main/LICENSE"><img src="https://img.shields.io/github/license/docmd-io/docmd-assistant.svg?style=flat-square&color=A31F34" alt="MIT licence"></a>
  </p>

  <p><b>
    <a href="https://docs.docmd.io/assistant/">Documentation</a> &nbsp;•&nbsp;
    <a href="https://www.npmjs.com/package/docmd-assistant">npm</a> &nbsp;•&nbsp;
    <a href="https://github.com/docmd-io/docmd-assistant/issues">Issues</a>
  </b></p>

</div>

## Install

```bash
npm install docmd-assistant
```

## Quick Start

```ts
import { DocmdAssistantEngine } from 'docmd-assistant';

const assistant = new DocmdAssistantEngine({
  provider: 'openai',
  model: 'gpt-4o-mini',
  apiKey: process.env.OPENAI_API_KEY,
  systemPrompt: 'You are a technical documentation assistant.'
});

const response = await assistant.sendMessage('How do I configure routing?');
console.log(response.message);
```

## Capabilities

* **Multi-provider runtime:** Powered by `aiplug` to support OpenAI, Anthropic, Gemini, Ollama, Groq, DeepSeek, and hundreds of OpenAI-compatible endpoints.
* **Headless architecture:** Ships without framework lock-in so you can pair it with any UI layer, CLI, or server.
* **Extensible tool execution:** Register custom tools, stream responses, and subscribe to engine lifecycle events.
* **Static-site relay support:** Connect directly to local models, your own backend, or encrypted BYOK relays without exposing keys in the browser.

**[Read the full docmd-assistant documentation →](https://docs.docmd.io/assistant/)**

## Ecosystem

`docmd-assistant` is an independent library usable with any application or documentation stack, maintained as part of the [docmd](https://github.com/docmd-io/docmd) ecosystem.

## Licence

MIT Licence. See [LICENSE](https://github.com/docmd-io/docmd-assistant/blob/main/LICENSE) for details.