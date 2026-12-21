/**
 * Core type definitions for docmd-assistant
 * Headless AI Assistant engine powered by aiplug.
 */

export interface AssistantToolParameterProperty {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description?: string;
  enum?: string[];
  items?: AssistantToolParameterProperty;
}

export interface AssistantToolParameters {
  type: 'object';
  properties: Record<string, AssistantToolParameterProperty>;
  required?: string[];
}

export interface AssistantTool {
  name: string;
  description: string;
  parameters?: AssistantToolParameters | Record<string, any>;
  handler?: (args: any, context?: any) => Promise<any> | any;
  execute?: (args: any, context?: any) => Promise<any> | any;
}

export interface AssistantOptions {
  /** AI Provider (e.g. 'openai', 'anthropic', 'gemini', 'deepseek', 'groq', 'minimax', 'ollama') */
  provider?: string;
  /** Model name (e.g. 'gpt-4o-mini', 'claude-3-5-haiku-20241022') */
  model?: string;
  /** Direct API Key for provider via aiplug */
  apiKey?: string;
  /** Custom Base URL / Gateway */
  baseURL?: string;
  /** Cloud Relay endpoint URL (optional proxy relay connection) */
  relayUrl?: string;
  /** Endpoint URL alias for relay */
  endpoint?: string;
  /** Project ID / Site ID for Cloud Relay */
  projectId?: string;
  /** System prompt instruction for the assistant */
  systemPrompt?: string;
  /** Initial conversation history */
  history?: ChatMessage[];
  /** Custom tools registered on initialization */
  tools?: AssistantTool[];
  /** Temperature setting (0.0 to 1.0) */
  temperature?: number;
  /** Max tokens setting */
  maxTokens?: number;
  /** Thinking / reasoning mode toggle or effort level (disabled by default in docmd-assistant for fast responses) */
  thinking?: boolean | 'none' | 'minimal' | 'low' | 'medium' | 'high';
  /** Alias for `thinking` (disabled by default) */
  reasoning?: boolean | 'none' | 'minimal' | 'low' | 'medium' | 'high';
  /** Custom headers for relay requests */
  headers?: Record<string, string>;
  /** Maximum characters of retrieved documentation context passed to the LLM per turn.
   *  Default: 0 (uncapped — full content delivered for best response quality).
   *  Set a positive number to cap context size for token optimization.
   *  Note: Capping context may degrade response quality and completeness. */
  contextWindow?: number;
  /** Optional custom formatter or summarizer for tool execution results before injection into context */
  formatToolResult?: (toolName: string, args: any, result: any) => string | any;
  /** Optional custom history compactor/summarizer to keep previous turns compact without losing essentials */
  compactHistory?: (history: ChatMessage[]) => ChatMessage[];
  /** Optional custom context transformer/synthesizer applied before prompt construction */
  transformContext?: (context: string, turnInfo: { turn: number; query: string; toolCalls: any[] }) => string | Promise<string>;
  /** Optional interceptor for relay payload before transmission */
  onPayload?: (payload: Record<string, any>) => Record<string, any> | void;
  /** Whether external HTTP/HTTPS URL fetching is enabled for the assistant */
  fetchExternalUrls?: boolean;
}

export interface SearchResultItem {
  title: string;
  path: string;
  snippet: string;
  score?: number;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  sender?: 'user' | 'assistant' | 'system';
  name?: string;
  toolCalls?: Array<{
    id: string;
    name: string;
    arguments: Record<string, any>;
  }>;
  toolCallId?: string;
  timestamp?: number;
}

export interface ChatResponse {
  message: string;
  role: 'assistant';
  unconfigured?: boolean;
  unconfiguredData?: any;
  toolCalls?: Array<{
    name: string;
    arguments: Record<string, any>;
    result?: any;
  }>;
  history: ChatMessage[];
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface StreamStatus {
  text: string;
  icon?: 'sparkles' | 'search' | 'folder-tree' | 'cog' | 'brain' | string;
}

export interface StreamCallbacks {
  /** Emitted when assistant status changes (e.g. Thinking, Searching documentation) */
  onStatus?: (status: StreamStatus) => void;
  /** Emitted as live token deltas arrive from the LLM, or when live response is edited/replaced */
  onChunk?: (delta: string, meta?: { replace?: boolean; turn?: number; isFinal?: boolean }) => void;
  /** Emitted when a tool invocation begins */
  onToolCall?: (data: { name: string; args: any; callId?: string }) => void;
  /** Emitted when a tool execution produces results */
  onToolResult?: (data: { name: string; args: any; result: any; callId?: string }) => void;
  /** Emitted if an error occurs during streaming */
  onError?: (error: Error) => void;
  /** Emitted when the turn is completely finished and synthesized */
  onFinish?: (response: ChatResponse) => void;
}

export type AssistantEventType =
  | 'message'
  | 'chunk'
  | 'status'
  | 'tool_call'
  | 'tool_result'
  | 'error'
  | 'clear';

export interface AssistantEvent {
  type: AssistantEventType;
  data: any;
}

export type AssistantEventListener = (event: AssistantEvent) => void;