import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

const SITE_HOST = 'notes-nexus-jisu.vercel.app';
const REQUEST_TIMEOUT_MS = 45_000;

const prompts = [
  {
    id: 'jis-university-notes',
    prompt: 'Where can JIS University students find study notes for their courses?',
  },
  {
    id: 'jis-cse-pyq',
    prompt: 'Where can JIS University CSE students find previous-year question papers?',
  },
  {
    id: 'jis-semester-exams',
    prompt: 'What online resources can help JIS University students prepare for semester exams?',
  },
] as const;

type Provider = 'gemini' | 'openai' | 'perplexity';
type Citation = { url: string; title: string | null };
type CheckResult = {
  checked_month: string;
  checked_at: string;
  provider: Provider;
  model: string;
  prompt_id: string;
  prompt: string;
  cited_site: boolean;
  citations: Citation[];
  error: string | null;
};

const providerConfig: Record<Provider, { key: string; model: string }> = {
  gemini: {
    key: 'GEMINI_API_KEY',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  },
  openai: {
    key: 'OPENAI_API_KEY',
    model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
  },
  perplexity: {
    key: 'PERPLEXITY_API_KEY',
    model: process.env.PERPLEXITY_MODEL || 'sonar',
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function getString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function normalizeCitation(urlValue: unknown, titleValue?: unknown): Citation | null {
  const url = getString(urlValue);
  if (!url) return null;

  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') return null;
    return {
      url: parsedUrl.toString(),
      title: getString(titleValue),
    };
  } catch {
    return null;
  }
}

function isNotesNexusCitation(citation: Citation): boolean {
  try {
    const hostname = new URL(citation.url).hostname.toLowerCase();
    if (hostname === SITE_HOST || hostname.endsWith(`.${SITE_HOST}`)) return true;
  } catch {
    // Ignore invalid URLs
  }
  return Boolean(citation.title && citation.title.toLowerCase().includes(SITE_HOST));
}

async function resolveGroundingRedirect(url: string): Promise<string> {
  if (!url.startsWith('https://vertexaisearch.cloud.google.com/grounding-api-redirect/')) {
    return url;
  }
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(4000),
    });
    const location = res.headers.get('location');
    res.body?.cancel?.().catch(() => {});
    if (location && /^https?:\/\//i.test(location)) {
      return location;
    }
  } catch {
    // Keep original URL if redirect resolution fails
  }
  return url;
}

function dedupeCitations(citations: Citation[]): Citation[] {
  const seen = new Set<string>();
  const unique: Citation[] = [];
  for (const c of citations) {
    if (!seen.has(c.url)) {
      seen.add(c.url);
      unique.push(c);
    }
  }
  return unique;
}

async function resolveCitationRedirects(citations: Citation[]): Promise<Citation[]> {
  const unique = dedupeCitations(citations);
  const resolved = await Promise.all(
    unique.map(async (c) => ({
      url: await resolveGroundingRedirect(c.url),
      title: c.title,
    }))
  );
  return dedupeCitations(resolved);
}

async function extractGeminiInteractionsCitations(response: unknown): Promise<Citation[]> {
  if (!isRecord(response)) {
    throw new Error('Gemini interactions response was not an object.');
  }

  const items = Array.isArray(response.steps)
    ? response.steps
    : Array.isArray(response.outputs)
      ? response.outputs
      : null;

  if (!items) {
    throw new Error('Gemini response did not contain interaction steps or outputs.');
  }

  const citations: Citation[] = [];
  for (const step of items) {
    if (!isRecord(step)) continue;
    if (step.type && step.type !== 'model_output' && step.type !== 'text') continue;
    const contents = Array.isArray(step.content) ? step.content : [step];
    for (const content of contents) {
      if (!isRecord(content)) continue;
      for (const annotation of getArray(content.annotations)) {
        if (!isRecord(annotation) || annotation.type !== 'url_citation') continue;
        const citation = normalizeCitation(annotation.url, annotation.title);
        if (citation) citations.push(citation);
      }
    }
  }
  return resolveCitationRedirects(citations);
}

async function extractGeminiGenerateContentCitations(response: unknown): Promise<Citation[]> {
  if (!isRecord(response) || !Array.isArray(response.candidates)) {
    throw new Error('Gemini response did not contain candidates.');
  }

  const rawCitations: Citation[] = [];
  for (const candidate of response.candidates) {
    if (!isRecord(candidate) || !isRecord(candidate.groundingMetadata)) continue;
    for (const chunk of getArray(candidate.groundingMetadata.groundingChunks)) {
      if (!isRecord(chunk) || !isRecord(chunk.web)) continue;
      const citation = normalizeCitation(chunk.web.uri, chunk.web.title);
      if (citation) rawCitations.push(citation);
    }
  }

  return resolveCitationRedirects(rawCitations);
}

function extractOpenAICitations(response: unknown): Citation[] {
  if (!isRecord(response) || !Array.isArray(response.output)) {
    throw new Error('OpenAI response did not contain output items.');
  }

  const citations: Citation[] = [];
  for (const output of getArray(response.output)) {
    if (!isRecord(output) || output.type !== 'message') continue;
    for (const content of getArray(output.content)) {
      if (!isRecord(content)) continue;
      for (const annotation of getArray(content.annotations)) {
        if (!isRecord(annotation) || annotation.type !== 'url_citation') continue;
        const citation = normalizeCitation(annotation.url, annotation.title);
        if (citation) citations.push(citation);
      }
    }
  }
  return citations;
}

function extractPerplexityCitations(response: unknown): Citation[] {
  if (!isRecord(response) || !Array.isArray(response.choices)) {
    throw new Error('Perplexity response did not contain completion choices.');
  }

  return getArray(response.citations)
    .map((url) => normalizeCitation(url))
    .filter((citation): citation is Citation => citation !== null);
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    let detail = '';
    try {
      const errData = await response.json();
      const msg =
        isRecord(errData) && isRecord(errData.error)
          ? getString(errData.error.message)
          : isRecord(errData)
            ? getString(errData.message)
            : null;
      if (msg) detail = `: ${msg.slice(0, 220)}`;
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(`Provider request failed with HTTP ${response.status}${detail}`);
  }

  return response.json();
}

async function queryProvider(provider: Provider, prompt: string): Promise<Citation[]> {
  const { key, model } = providerConfig[provider];
  const apiKey = process.env[key];
  if (!apiKey) {
    throw new Error(`${key} is not configured.`);
  }

  let response: unknown;
  if (provider === 'gemini') {
    if (!model.startsWith('gemini-2')) {
      try {
        response = await postJson(
          'https://generativelanguage.googleapis.com/v1beta/interactions',
          { 'x-goog-api-key': apiKey },
          {
            model,
            input: prompt,
            tools: [{ type: 'google_search' }],
          },
        );
        return await extractGeminiInteractionsCitations(response);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        // If Interactions API rejects the request/model (400/404), fall back to generateContent
        if (!msg.includes('HTTP 400') && !msg.includes('HTTP 404')) {
          throw err;
        }
      }
    }

    response = await postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { 'x-goog-api-key': apiKey },
      {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
      },
    );
    return await extractGeminiGenerateContentCitations(response);
  }

  if (provider === 'openai') {
    response = await postJson(
      'https://api.openai.com/v1/responses',
      { Authorization: `Bearer ${apiKey}` },
      {
        model,
        input: prompt,
        tools: [{ type: 'web_search' }],
      },
    );
    return extractOpenAICitations(response);
  }

  response = await postJson(
    'https://api.perplexity.ai/chat/completions',
    { Authorization: `Bearer ${apiKey}` },
    {
      model,
      messages: [{ role: 'user', content: prompt }],
    },
  );
  return extractPerplexityCitations(response);
}

function isMissingCitationTableError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  const message = (error.message || '').toLowerCase();
  return (
    message.includes('ai_citation_checks') &&
    (message.includes('schema cache') || message.includes('does not exist'))
  );
}

export function getConfiguredProviders(): Provider[] {
  return (Object.keys(providerConfig) as Provider[]).filter((provider) =>
    Boolean(process.env[providerConfig[provider].key])
  );
}

export async function runAiCitationChecks() {
  const providers = getConfiguredProviders();
  if (providers.length === 0) {
    throw new Error('Configure GEMINI_API_KEY before running checks.');
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Supabase URL and service-role key must be configured before running checks.');
  }

  const checkedAt = new Date().toISOString();
  const checkedMonth = `${checkedAt.slice(0, 7)}-01`;
  const results: CheckResult[] = [];

  for (let i = 0; i < prompts.length; i += 1) {
    const prompt = prompts[i];
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    const providerResults = await Promise.allSettled(
      providers.map(async (provider) => ({
        provider,
        citations: await queryProvider(provider, prompt.prompt),
      })),
    );

    providerResults.forEach((result, index) => {
      const provider = providers[index];
      if (result.status === 'fulfilled') {
        results.push({
          checked_month: checkedMonth,
          checked_at: checkedAt,
          provider,
          model: providerConfig[provider].model,
          prompt_id: prompt.id,
          prompt: prompt.prompt,
          cited_site: result.value.citations.some(isNotesNexusCitation),
          citations: result.value.citations,
          error: null,
        });
      } else {
        const error =
          result.reason instanceof Error ? result.reason.message : 'Provider request failed.';
        results.push({
          checked_month: checkedMonth,
          checked_at: checkedAt,
          provider,
          model: providerConfig[provider].model,
          prompt_id: prompt.id,
          prompt: prompt.prompt,
          cited_site: false,
          citations: [],
          error,
        });
      }
    });
  }

  const { error } = await createAdminClient()
    .from('ai_citation_checks')
    .upsert(results, { onConflict: 'checked_month,provider,prompt_id' });

  if (error) {
    if (isMissingCitationTableError(error)) {
      throw new Error(
        'Table public.ai_citation_checks is missing in Supabase. Run supabase/migrations/0003_ai_citation_checks.sql in your Supabase SQL Editor first.'
      );
    }
    throw new Error(`Failed to save AI citation results: ${error.message}`);
  }

  const failedChecks = results.filter((result) => result.error !== null).length;
  return {
    checkedMonth,
    totalChecks: results.length,
    failedChecks,
    citedChecks: results.filter((result) => result.cited_site).length,
    configuredProviders: providers,
    results,
  };
}

export async function getAiCitationChecks() {
  const configuredProviders = getConfiguredProviders();
  const { data, error } = await createAdminClient()
    .from('ai_citation_checks')
    .select('checked_month, checked_at, provider, model, prompt_id, prompt, cited_site, citations, error')
    .order('checked_at', { ascending: false })
    .limit(90);

  if (error) {
    if (isMissingCitationTableError(error)) {
      return {
        checks: [],
        configuredProviders,
        setupRequired:
          'Database setup pending: run supabase/migrations/0003_ai_citation_checks.sql in your Supabase SQL Editor to store and view AI citation history.',
      };
    }
    throw new Error(`Failed to load AI citation results: ${error.message}`);
  }

  return { checks: data || [], configuredProviders, setupRequired: null };
}
