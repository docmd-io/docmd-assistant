import assert from 'node:assert';
import http from 'node:http';
import {
  DocmdAssistantEngine,
  createStandardTools,
  isPrivateOrMetadataHost,
  resolveSafeSameOriginUrl,
  sanitizePageUrlForRelay
} from '../dist/index.js';

console.log('Running DocmdAssistantEngine relay & prompt test suite...');

let recordedRequests = [];
let mockResponses = [];

const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
  }
  const parsedBody = body ? JSON.parse(body) : {};
  recordedRequests.push(parsedBody);

  const nextResp = mockResponses.shift() || { text: 'Default mock answer.' };
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(nextResp));
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
const endpoint = `http://127.0.0.1:${address.port}/ai/chat`;

try {
  // Test 1: Navigation ordering query with tool execution and follow-up prompt verification
  {
    recordedRequests = [];
    mockResponses = [
      {
        tool_calls: [
          {
            id: 'call_nav_1',
            name: 'search_documentation',
            arguments: JSON.stringify({ query: 'pin md file top navigation' })
          }
        ]
      },
      {
        text: 'No documentation page explicitly covers a dedicated pinning flag for auto-generated navigation. However, you can control navigation order by creating an explicit `navigation.json` where your desired file is placed first.'
      }
    ];

    const engine = new DocmdAssistantEngine({
      endpoint,
      projectId: 'test-project'
    });

    engine.registerTool({
      name: 'search_documentation',
      description: 'Search documentation pages',
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
      execute: async ({ query }) => {
        return [
          {
            title: 'Multi-Project Workspaces',
            url: '/configuration/workspaces/',
            snippet: 'Project-level navigation.json takes top priority over auto-generated sidebars.'
          },
          {
            title: 'Zero-Config Architecture',
            url: '/configuration/zero-config/',
            snippet: 'Zero-config discovers markdown files alphabetically by default.'
          }
        ];
      }
    });

    const res = await engine.sendMessage('How can I have a .md file always appear at the top of navigation?');

    assert(res.message, 'Response message must not be empty');
    assert(res.message.includes('explicit `navigation.json`'), 'Should synthesize navigation.json approach');
    assert.strictEqual(recordedRequests.length, 2, 'Should have made 2 requests (turn 1 tool call, turn 2 synthesis)');

    const turn2Message = recordedRequests[1].message;
    assert(turn2Message.includes('If the documentation does not have an explicit, dedicated configuration option'), 'Turn 2 prompt must instruct architectural synthesis');
    assert(turn2Message.includes('Never return an empty response'), 'Turn 2 prompt must forbid empty response');
    assert(turn2Message.includes('Multi-Project Workspaces'), 'Turn 2 prompt must include retrieved context');
    console.log('✅ Test 1 Passed: Navigation ordering query with tool execution and prompt verification');
  }

  // Test 2: Fallback when LLM returns empty text with thinking tags
  {
    recordedRequests = [];
    mockResponses = [
      {
        tool_calls: [
          {
            id: 'call_search_2',
            name: 'search_documentation',
            arguments: JSON.stringify({ query: 'postgres auth login' })
          }
        ]
      },
      {
        text: '<think>The search returned no results for PostgreSQL or user authentication. docmd is a static site generator and does not support database logins.</think>'
      }
    ];

    const engine = new DocmdAssistantEngine({
      endpoint,
      projectId: 'test-project'
    });

    engine.registerTool({
      name: 'search_documentation',
      description: 'Search docs',
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
      execute: async () => []
    });

    const res = await engine.sendMessage('How do I connect docmd to PostgreSQL for user authentication?');
    assert(res.message, 'Response message must not be empty even if model only emitted thought');
    assert(res.message.includes('docmd is a static site generator') || res.message.includes('No documentation page'), 'Should fallback to thought reasoning or helpful notice');
    console.log('✅ Test 2 Passed: Fallback when model emits thought tags without clean text');
  }

  // Test 3: Multi-turn tool execution across multiple tools (search + get_site_structure)
  {
    recordedRequests = [];
    mockResponses = [
      {
        tool_calls: [
          {
            id: 'call_s1',
            name: 'search_documentation',
            arguments: JSON.stringify({ query: 'custom dark theme colors' })
          }
        ]
      },
      {
        tool_calls: [
          {
            id: 'call_s2',
            name: 'get_site_structure',
            arguments: {}
          }
        ]
      },
      {
        text: 'You can configure custom dark theme colors using CSS variables in your `custom.css`.'
      }
    ];

    const engine = new DocmdAssistantEngine({
      endpoint,
      projectId: 'test-project'
    });

    engine.registerTool({
      name: 'search_documentation',
      description: 'Search docs',
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
      execute: async () => [{ title: 'Custom CSS', url: '/theming/custom-css-js/' }]
    });

    engine.registerTool({
      name: 'get_site_structure',
      description: 'Site structure',
      parameters: { type: 'object', properties: {} },
      execute: async () => ({ versions: ['v0.9.6'], themes: ['default', 'summer'] })
    });

    const res = await engine.sendMessage('How do I customize the dark mode theme colors?');
    assert(res.message.includes('CSS variables in your `custom.css`'), 'Should synthesize after multi-turn tools');
    assert.strictEqual(recordedRequests.length, 3, 'Should execute 2 tool turns before synthesis');

    const turn3Message = recordedRequests[2].message;
    assert(turn3Message.includes('Custom CSS'), 'Turn 3 must include tool 1 context');
    assert(turn3Message.includes('get_site_structure'), 'Turn 3 must include tool 2 context');
    console.log('✅ Test 3 Passed: Multi-turn tool execution accumulates context correctly');
  }

  // Test 4: Pure empty response from relay triggers informative fallback
  {
    recordedRequests = [];
    mockResponses = [
      { text: '' }
    ];

    const engine = new DocmdAssistantEngine({
      endpoint,
      projectId: 'test-project'
    });

    const res = await engine.sendMessage('What is an unknown feature xyz?');
    assert(res.message, 'Response message must never be empty');
    assert(res.message.includes('No documentation page in the retrieved search results explicitly covers a dedicated setting'), 'Should provide informative fallback');
    console.log('✅ Test 4 Passed: Pure empty response triggers informative fallback');
  }

  // Test 5: Extended API hooks (formatToolResult, compactHistory, transformContext, onPayload)
  {
    recordedRequests = [];
    mockResponses = [
      {
        tool_calls: [
          {
            id: 'call_hook_1',
            name: 'get_site_structure',
            arguments: '{}'
          }
        ]
      },
      {
        text: 'Hook test verified response.'
      }
    ];

    let formatToolCalled = false;
    let transformContextCalled = false;
    let compactHistoryCalled = false;
    let onPayloadCalled = false;

    const engine = new DocmdAssistantEngine({
      endpoint,
      projectId: 'test-project',
      formatToolResult: (name, args, result) => {
        formatToolCalled = true;
        return `[CustomSummary]: ${result.summary}`;
      },
      compactHistory: (hist) => {
        compactHistoryCalled = true;
        return hist;
      },
      transformContext: (ctx) => {
        transformContextCalled = true;
        return `[Transformed]: ${ctx}`;
      },
      onPayload: (payload) => {
        onPayloadCalled = true;
        payload.customTag = 'verified';
      }
    });

    engine.registerTool({
      name: 'get_site_structure',
      description: 'Site structure',
      parameters: { type: 'object', properties: {} },
      execute: async () => ({ summary: '2 versions, 5 projects' })
    });

    const res = await engine.sendMessage('Tell me about site structure');
    assert(formatToolCalled, 'formatToolResult hook must be called');
    assert(transformContextCalled, 'transformContext hook must be called');
    assert(onPayloadCalled, 'onPayload hook must be called');
    assert.strictEqual(recordedRequests[0].customTag, 'verified', 'onPayload must mutate payload');
    assert(recordedRequests[1].message.includes('[Transformed]:'), 'transformContext must apply to follow-up prompt');
    assert(recordedRequests[1].message.includes('[CustomSummary]: 2 versions, 5 projects'), 'formatToolResult must format tool output in context');
    console.log('✅ Test 5 Passed: Extended API hooks (formatToolResult, transformContext, onPayload) executed successfully');
  }

  // Test 6: History rollback on network / relay failure
  {
    recordedRequests = [];
    mockResponses = [
      { error: 'Simulated relay rejection' }
    ];

    const engine = new DocmdAssistantEngine({
      endpoint,
      projectId: 'test-project'
    });

    const initialHistoryLength = engine.getHistory().length;
    let threw = false;
    try {
      await engine.sendMessage('This query will fail');
    } catch (e) {
      threw = true;
      assert(e.message.includes('Simulated relay rejection'), 'Should throw relay error');
    }
    assert(threw, 'Engine must throw on relay rejection');
    assert.strictEqual(engine.getHistory().length, initialHistoryLength, 'Dangling user message must be rolled back on error');
    console.log('✅ Test 6 Passed: Conversation history rolls back on error');
  }

  // Test 7: Security & privacy hardening (XSS/open-redirect, external URL SSRF, token redaction, malformed tool JSON)
  {
    assert.strictEqual(resolveSafeSameOriginUrl('javascript:alert(1)', 'https://docs.docmd.io'), null);
    assert.strictEqual(resolveSafeSameOriginUrl('data:text/html,<script>alert(1)</script>', 'https://docs.docmd.io'), null);
    assert.strictEqual(resolveSafeSameOriginUrl('https://evil.example.com/phish', 'https://docs.docmd.io'), null);
    assert.strictEqual(resolveSafeSameOriginUrl('//evil.example.com/phish', 'https://docs.docmd.io'), null);
    assert.strictEqual(resolveSafeSameOriginUrl('/getting-started#install', 'https://docs.docmd.io'), '/getting-started#install');
    assert.strictEqual(resolveSafeSameOriginUrl('#overview', 'https://docs.docmd.io'), '#overview');

    assert.strictEqual(isPrivateOrMetadataHost('localhost'), true);
    assert.strictEqual(isPrivateOrMetadataHost('127.0.0.1'), true);
    assert.strictEqual(isPrivateOrMetadataHost('169.254.169.254'), true);
    assert.strictEqual(isPrivateOrMetadataHost('192.168.1.10'), true);
    assert.strictEqual(isPrivateOrMetadataHost('10.0.0.5'), true);
    assert.strictEqual(isPrivateOrMetadataHost('172.20.0.1'), true);
    assert.strictEqual(isPrivateOrMetadataHost('docs.docmd.io'), false);

    const scrubbedUrl = sanitizePageUrlForRelay('https://docs.docmd.io/guide?token=secret123&page=2#access_token=abc');
    assert(!scrubbedUrl.includes('secret123'), 'Query token must be redacted');
    assert(!scrubbedUrl.includes('access_token=abc'), 'OAuth hash token must be stripped');
    assert(scrubbedUrl.includes('page=2'), 'Safe query param must remain');

    // Verify read_documentation_page blocks external URLs by default under mocked window
    const prevWindow = globalThis.window;
    globalThis.window = { location: { origin: 'https://docs.docmd.io', pathname: '/', href: 'https://docs.docmd.io/' } };
    try {
      const tools = createStandardTools();
      const engineDefault = new DocmdAssistantEngine({ endpoint, projectId: 'test-project', tools });
      const blockedExt = await engineDefault.executeTool('read_documentation_page', { path: 'https://example.com/secret' });
      assert(blockedExt.error && blockedExt.error.includes('disabled'), 'External URL fetch must be blocked when fetchExternalUrls is false');

      const blockedJsNav = await engineDefault.executeTool('navigate_to_page', { path: 'javascript:alert(1)' });
      assert.strictEqual(blockedJsNav.success, false, 'javascript: navigation must be blocked');

      const engineExt = new DocmdAssistantEngine({ endpoint, projectId: 'test-project', fetchExternalUrls: true, tools });
      const blockedSsrf = await engineExt.executeTool('read_documentation_page', { path: 'http://169.254.169.254/latest/meta-data/' });
      assert(blockedSsrf.error && blockedSsrf.error.includes('Blocked private'), 'Cloud metadata SSRF must be blocked even when fetchExternalUrls is true');
    } finally {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    }

    // Verify malformed stringified tool arguments do not crash sendMessage
    recordedRequests = [];
    mockResponses = [
      {
        tool_calls: [
          {
            id: 'call_bad_json',
            name: 'search_documentation',
            arguments: '{unclosed json query'
          }
        ]
      },
      { text: 'Recovered cleanly from malformed tool JSON.' }
    ];
    const engineResilient = new DocmdAssistantEngine({ endpoint, projectId: 'test-project' });
    engineResilient.registerTool({
      name: 'search_documentation',
      description: 'Search docs',
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
      execute: async ({ query }) => [{ title: 'Result', url: '/', snippet: String(query) }]
    });
    const recovered = await engineResilient.sendMessage('Test malformed tool arguments');
    assert.strictEqual(recovered.message, 'Recovered cleanly from malformed tool JSON.');

    console.log('✅ Test 7 Passed: Security & privacy hardening verified');
  }

  // Test 8: Thinking defaults to false for fast answers and honours explicit opt-in
  {
    recordedRequests = [];
    mockResponses = [{ text: 'Fast answer.' }, { text: 'Deep answer.' }];

    const engineFast = new DocmdAssistantEngine({ endpoint, projectId: 'test-project' });
    await engineFast.sendMessage('Quick lookup');
    assert.strictEqual(recordedRequests[0].thinking, false, 'Default thinking must be false');
    assert.strictEqual(recordedRequests[0].reasoning, false, 'Default reasoning alias must be false');

    const engineDeep = new DocmdAssistantEngine({ endpoint, projectId: 'test-project', thinking: 'low' });
    await engineDeep.sendMessage('Complex architecture question');
    assert.strictEqual(recordedRequests[1].thinking, 'low', 'Explicit thinking opt-in must be forwarded');
    assert.strictEqual(recordedRequests[1].reasoning, 'low', 'Explicit reasoning alias must match thinking');

    console.log('✅ Test 8 Passed: Thinking default (false) and explicit opt-in verified');
  }

  console.log('\n🎉 ALL DocmdAssistantEngine relay & prompt tests PASSED successfully!\n');
} finally {
  server.close();
}
