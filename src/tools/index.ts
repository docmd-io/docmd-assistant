import { AssistantTool, SearchResultItem } from '../types.js';

/**
 * Blocks loopback, link-local, cloud metadata (169.254.169.254), and RFC1918 private hosts
 * when external URL fetching is enabled (CWE-918 SSRF & local network exfiltration defense).
 */
export function isPrivateOrMetadataHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv6 loopback / unique-local (fc00::/7) / link-local (fe80::/10) / IPv4-mapped (::ffff:...)
  if (host.includes(':')) {
    if (
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }

  // IPv4 dotted quad checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true; // AWS/GCP/Azure metadata 169.254.169.254
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  }

  return false;
}

/**
 * Validates that a navigation target is strictly same-origin HTTP(S) or an in-page `#anchor`,
 * blocking `javascript:`, `data:`, `vbscript:`, `//evil.com`, and external phishing redirects (CWE-79 / CWE-601).
 */
export function resolveSafeSameOriginUrl(rawPath: string, currentOrigin: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  // Reject protocol-relative URLs (`//evil.com`) and dangerous schemes upfront
  if (trimmed.startsWith('//') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin !== currentOrigin) {
        return null;
      }
      return parsed.pathname + parsed.search + parsed.hash;
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(trimmed, currentOrigin);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin !== currentOrigin) {
      return null;
    }
    return trimmed.startsWith('#') ? parsed.hash : parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return null;
  }
}

function extractStructuredContent(mainContent: Element): string {
  const clone = mainContent.cloneNode(true) as HTMLElement;

  const removeSelectors = 'script, style, noscript, nav, aside, footer, header, svg, .sidebar, .toc, .docmd-ai-drawer, .docmd-ai-bar, [aria-hidden="true"]';
  clone.querySelectorAll(removeSelectors).forEach(el => el.remove());

  clone.querySelectorAll('pre').forEach((pre) => {
    const code = pre.querySelector('code');
    const lang = code?.className?.match(/language-([a-z0-9_-]+)/i)?.[1] || '';
    const codeText = (code || pre).textContent || '';
    const marker = document.createElement('div');
    marker.textContent = `\n\n\`\`\`${lang}\n${codeText.trim()}\n\`\`\`\n\n`;
    pre.replaceWith(marker);
  });

  for (let lvl = 1; lvl <= 6; lvl++) {
    const hashes = '#'.repeat(lvl);
    clone.querySelectorAll(`h${lvl}`).forEach(h => {
      const t = (h.textContent || '').trim();
      if (t) {
        const div = document.createElement('div');
        div.textContent = `\n\n${hashes} ${t}\n\n`;
        h.replaceWith(div);
      }
    });
  }

  clone.querySelectorAll('li').forEach(li => {
    const t = (li.textContent || '').trim();
    if (t) {
      const div = document.createElement('div');
      div.textContent = `\n- ${t}`;
      li.replaceWith(div);
    }
  });

  clone.querySelectorAll('p').forEach(p => {
    const t = (p.textContent || '').trim();
    if (t) {
      const div = document.createElement('div');
      div.textContent = `\n\n${t}\n\n`;
      p.replaceWith(div);
    }
  });

  const raw = clone.textContent || '';
  return raw.replace(/\n{3,}/g, '\n\n').trim();
}

export function createStandardTools(
  customSearch?: (query: string, project?: string, version?: string) => Promise<SearchResultItem[]>,
  customReader?: (path: string) => Promise<string | { title?: string; content: string }>
): AssistantTool[] {
  return [
    {
      name: 'search_documentation',
      description: 'Search documentation content for answers to specific user questions. Optionally filter by version or project.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The search query string' },
          version: { type: 'string', description: 'Optional documentation version filter (e.g. "0.9.0", "0.8.0", "latest")' },
          project: { type: 'string', description: 'Optional workspace project name or prefix filter (e.g. "/", "assistant", "search")' }
        },
        required: ['query']
      },
      execute: async (rawArgs: any) => {
        const query = typeof rawArgs === 'string'
          ? rawArgs
          : (rawArgs?.query || rawArgs?.q || rawArgs?.search_query || rawArgs?.text || rawArgs?.input || '');
        const project = typeof rawArgs === 'object' ? (rawArgs?.project || rawArgs?.projectFilter) : undefined;
        const version = typeof rawArgs === 'object' ? (rawArgs?.version || rawArgs?.versionFilter) : undefined;

        if (customSearch) {
          try {
            return await customSearch(query, project, version);
          } catch (err) {
            console.warn('[docmd-assistant] Custom search failed:', err);
          }
        }

        if (typeof document !== 'undefined') {
          const results: SearchResultItem[] = [];
          const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, section'));
          const cleanQuery = (query || '').toLowerCase().trim();

          if (!cleanQuery) return [];

          for (const el of headings) {
            const text = (el.textContent || '').trim();
            if (text.toLowerCase().includes(cleanQuery)) {
              const parent = el.closest('section, article') || el.parentElement;
              const snippet = parent ? parent.textContent?.slice(0, 200) || text : text;
              results.push({
                title: text,
                path: window.location.pathname + (el.id ? `#${el.id}` : ''),
                snippet
              });
            }
          }
          return results.slice(0, 5);
        }

        return [];
      }
    },
    {
      name: 'navigate_to_page',
      description: 'Navigate user browser to a specific URL or section anchor on the documentation site.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path or anchor hash (e.g. /docs/setup#install)' }
        },
        required: ['path']
      },
      execute: async ({ path }: { path: string }) => {
        if (typeof window === 'undefined' || !path) {
          return { success: false, reason: 'Window object unavailable' };
        }

        const safeTarget = resolveSafeSameOriginUrl(path, window.location.origin);
        if (!safeTarget) {
          return { success: false, reason: 'Blocked unsafe or cross-origin navigation target' };
        }

        if (safeTarget.startsWith('#')) {
          const rawId = decodeURIComponent(safeTarget.slice(1));
          let target: Element | null = typeof document.getElementById === 'function'
            ? document.getElementById(rawId)
            : null;
          if (!target) {
            try {
              target = document.querySelector(safeTarget);
            } catch {
              target = null;
            }
          }
          if (target) {
            target.scrollIntoView({ behavior: 'smooth' });
            return { success: true, navigatedTo: safeTarget };
          }
        }

        window.location.href = safeTarget;
        return { success: true, navigatedTo: safeTarget };
      }
    },
    {
      name: 'copy_code_snippet',
      description: 'Copy a code snippet directly to the user clipboard.',
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'The exact code snippet to copy' }
        },
        required: ['code']
      },
      execute: async ({ code }: { code: string }) => {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof code === 'string') {
          await navigator.clipboard.writeText(code);
          return { success: true, copiedLength: code.length };
        }
        return { success: false, reason: 'Clipboard API unavailable' };
      }
    },
    {
      name: 'read_documentation_page',
      description: 'Fetch and read the full content of a specific documentation page, section path, or external URL (when external URL fetching is enabled).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'The page path or external HTTP/HTTPS URL to fetch and read (e.g. /quickstart, /docs/setup, or https://...)' }
        },
        required: ['path']
      },
      execute: async ({ path: pagePath }: { path: string }, ctx?: { engine?: any }) => {
        if (typeof pagePath !== 'string' || !pagePath.trim()) {
          return { error: 'Invalid page path' };
        }

        const rawPath = pagePath.trim();
        const isProtocolRelative = rawPath.startsWith('//');
        const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(rawPath);

        if (customReader) {
          // Resolve against current origin when available so protocol-relative URLs (//host) cannot bypass external gate
          let isExternalInput = hasScheme || isProtocolRelative;
          let blockedPrivate = false;
          if (typeof window !== 'undefined') {
            try {
              const checkUrl = new URL(rawPath, window.location.origin);
              if (checkUrl.protocol !== 'http:' && checkUrl.protocol !== 'https:') {
                return { error: 'Unsupported URL protocol' };
              }
              isExternalInput = checkUrl.origin !== window.location.origin;
              if (isExternalInput && isPrivateOrMetadataHost(checkUrl.hostname)) {
                blockedPrivate = true;
              }
            } catch {
              return { error: `Invalid URL for ${pagePath}` };
            }
          }
          if (blockedPrivate) {
            return { error: 'Blocked private, loopback, or metadata network address.' };
          }
          if (!isExternalInput || ctx?.engine?.isFetchExternalUrlsEnabled?.() === true) {
            try {
              const res = await customReader(pagePath);
              if (typeof res === 'string') {
                return { path: pagePath, content: res };
              }
              return { path: pagePath, title: res.title, content: res.content || '' };
            } catch (err) {
              console.warn('[docmd-assistant] Custom reader failed:', err);
            }
          } else {
            return { error: 'External URL fetching is disabled for this assistant.' };
          }
        }

        if (typeof window === 'undefined') {
          return { error: 'Window context unavailable' };
        }

        let parsed: URL;
        try {
          parsed = new URL(pagePath.trim(), window.location.origin);
        } catch {
          return { error: `Invalid URL for ${pagePath}` };
        }

        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return { error: 'Unsupported URL protocol' };
        }

        const isExternal = parsed.origin !== window.location.origin;
        if (isExternal) {
          if (ctx?.engine?.isFetchExternalUrlsEnabled?.() !== true) {
            return { error: 'External URL fetching is disabled for this assistant.' };
          }
          if (isPrivateOrMetadataHost(parsed.hostname)) {
            return { error: 'Blocked private, loopback, or metadata network address.' };
          }
        }

        try {
          const fetchOpts: RequestInit = isExternal
            ? { credentials: 'omit', referrerPolicy: 'no-referrer' }
            : {};
          const res = await fetch(parsed.toString(), fetchOpts);
          if (res.ok) {
            const html = await res.text();
            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');
            const mainContent = doc.querySelector('main, article, [role="main"], body');
            const text = mainContent ? extractStructuredContent(mainContent) : '';
            return {
              path: pagePath,
              content: text ? (text.length > 8000 ? text.slice(0, 8000) + '\n...[content capped for token economy]' : text) : 'Page content could not be extracted.'
            };
          }
        } catch (err) {
          console.warn('[docmd-assistant] Failed to fetch page content:', err);
        }
        return { error: `Could not load page content for ${pagePath}` };
      }
    }
  ];
}
