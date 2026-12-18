'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Search } from 'lucide-react';

const providerLabels = {
  gemini: 'Gemini',
  openai: 'ChatGPT',
  perplexity: 'Perplexity',
};

async function fetchChecks() {
  const response = await fetch('/api/admin/seo-citations', { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Could not load citation checks.');
  }
  return {
    checks: Array.isArray(data.checks) ? data.checks : [],
    configuredProviders: Array.isArray(data.configuredProviders) ? data.configuredProviders : ['gemini'],
    setupRequired: data.setupRequired || '',
  };
}

export default function SeoCitationsPage() {
  const [checks, setChecks] = useState([]);
  const [configuredProviders, setConfiguredProviders] = useState(['gemini']);
  const [setupNotice, setSetupNotice] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    let active = true;
    fetchChecks()
      .then((data) => {
        if (active) {
          setChecks(data.checks);
          setConfiguredProviders(data.configuredProviders);
          setSetupNotice(data.setupRequired);
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const latestMonth = checks[0]?.checked_month;
  const latestChecks = checks.filter((check) => check.checked_month === latestMonth);
  const monthlySummary = useMemo(() => {
    const groups = new Map();
    for (const check of checks) {
      const key = `${check.checked_month}:${check.provider}`;
      const group = groups.get(key) || {
        month: check.checked_month,
        provider: check.provider,
        checked: 0,
        cited: 0,
        failed: 0,
      };
      if (check.error) {
        group.failed += 1;
      } else {
        group.checked += 1;
        if (check.cited_site) group.cited += 1;
      }
      groups.set(key, group);
    }
    return [...groups.values()];
  }, [checks]);

  const handleRunChecks = async () => {
    setIsRunning(true);
    setError('');
    setStatus('');
    try {
      const response = await fetch('/api/admin/seo-citations', { method: 'POST' });
      const data = await response.json();
      const latestChecksData = await fetchChecks();
      setChecks(latestChecksData.checks);
      setConfiguredProviders(latestChecksData.configuredProviders);
      setSetupNotice(latestChecksData.setupRequired);
      if (!response.ok) {
        throw new Error(
          data.error ||
            `${data.failedChecks || 'Some'} provider check(s) failed. Saved results are shown below.`,
        );
      }
      setStatus(`Completed ${data.totalChecks} checks; ${data.citedChecks} cited Notes Nexus.`);
    } catch (runError) {
      setError(runError.message);
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div style={{ padding: 'clamp(2rem, 5vw, 3.5rem) 0 5rem' }}>
      <div className="container" style={{ maxWidth: '1100px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
            marginBottom: '2rem',
          }}
        >
          <div>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                backgroundColor: 'var(--primary-pink)',
                border: '2px solid var(--black)',
                boxShadow: '2px 2px 0px 0px var(--black)',
                fontWeight: 900,
                fontSize: '0.8rem',
                padding: '0.2rem 0.6rem',
                textTransform: 'uppercase',
                marginBottom: '0.5rem',
              }}
            >
              <Search size={14} /> Search visibility
            </div>
            <h1 style={{ fontSize: 'clamp(1.65rem, 6vw, 2.2rem)', fontWeight: 900, margin: 0, lineHeight: 1.15 }}>
              AI Citation Monitor
            </h1>
          </div>

          <button
            type="button"
            onClick={handleRunChecks}
            disabled={isRunning}
            className="neo-button"
            style={{
              backgroundColor: 'var(--primary-yellow)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              cursor: isRunning ? 'wait' : 'pointer',
            }}
          >
            <RefreshCw size={16} className={isRunning ? 'animate-spin' : ''} />
            {isRunning ? 'Checking providers...' : 'Run checks now'}
          </button>
        </div>

        <p style={{ maxWidth: '760px', lineHeight: 1.6, fontWeight: 600, color: '#444' }}>
          Each run asks the same three JIS University study-resource prompts across{' '}
          {configuredProviders.length > 0
            ? configuredProviders.map((p) => providerLabels[p] || p).join(', ')
            : 'configured AI providers'}
          . We record whether a provider cited this site and the citation URLs, not full
          generated answers.{' '}
          {configuredProviders.length > 0
            ? `Each run makes ${configuredProviders.length * 3} web-grounded request(s).`
            : 'Add GEMINI_API_KEY in Vercel environment variables to run checks.'}
        </p>

        {status && (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.65rem',
              padding: '0.9rem 1rem',
              margin: '1.25rem 0',
              border: '2px solid var(--black)',
              backgroundColor: '#DCFCE7',
              fontWeight: 800,
              lineHeight: 1.4,
            }}
          >
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{status}</span>
          </div>
        )}

        {setupNotice && !error && (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.65rem',
              padding: '0.9rem 1rem',
              margin: '1.25rem 0',
              border: '2px solid var(--black)',
              boxShadow: '3px 3px 0px 0px var(--black)',
              backgroundColor: '#FEF9C3',
              fontWeight: 800,
              lineHeight: 1.4,
            }}
          >
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{setupNotice}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.65rem',
              padding: '0.9rem 1rem',
              margin: '1.25rem 0',
              border: '2px solid var(--black)',
              backgroundColor: '#FEE2E2',
              fontWeight: 800,
              lineHeight: 1.4,
            }}
          >
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{error}</span>
          </div>
        )}

        <section style={{ marginTop: '2rem' }}>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 900 }}>Latest month: {latestMonth || '—'}</h2>
          {isLoading ? (
            <p>Loading citation results…</p>
          ) : latestChecks.length === 0 ? (
            <p>No citation results yet. Run checks after configuring the provider API keys.</p>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="seo-desktop-table" style={{ overflowX: 'auto', border: '2px solid var(--black)' }}>
                <table style={{ width: '100%', minWidth: '760px', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ backgroundColor: 'var(--primary-yellow)', textAlign: 'left' }}>
                      {['Provider', 'Prompt', 'Cited site?', 'Sources / status'].map((heading) => (
                        <th key={heading} style={{ padding: '0.75rem', borderBottom: '2px solid var(--black)' }}>
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {latestChecks.map((check) => (
                      <tr key={`${check.checked_month}-${check.provider}-${check.prompt_id}`}>
                        <td style={{ padding: '0.75rem', borderBottom: '1px solid #D1D5DB', fontWeight: 800 }}>
                          {check.provider}
                          <br />
                          <small>{check.model}</small>
                        </td>
                        <td style={{ padding: '0.75rem', borderBottom: '1px solid #D1D5DB' }}>
                          {check.prompt}
                        </td>
                        <td style={{ padding: '0.75rem', borderBottom: '1px solid #D1D5DB', fontWeight: 800 }}>
                          {check.error ? 'Check failed' : check.cited_site ? 'Yes' : 'No'}
                        </td>
                        <td style={{ padding: '0.75rem', borderBottom: '1px solid #D1D5DB' }}>
                          {check.error ? (
                            <span role="alert" style={{ color: '#991B1B', fontWeight: 700 }}>{check.error}</span>
                          ) : check.citations?.length ? (
                            <ul style={{ margin: 0, paddingLeft: '1rem' }}>
                              {check.citations.map((citation) => (
                                <li key={citation.url}>
                                  <a href={citation.url} target="_blank" rel="noreferrer">
                                    {citation.title || citation.url}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            'No citations returned'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View */}
              <div className="seo-mobile-cards">
                {latestChecks.map((check) => (
                  <div
                    key={`mobile-${check.checked_month}-${check.provider}-${check.prompt_id}`}
                    className="neo-card"
                    style={{
                      padding: '1rem',
                      backgroundColor: 'var(--white)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.65rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div>
                        <strong style={{ textTransform: 'uppercase', fontSize: '0.9rem' }}>
                          {providerLabels[check.provider] || check.provider}
                        </strong>{' '}
                        <small style={{ color: '#555', fontWeight: 700 }}>({check.model})</small>
                      </div>
                      <span
                        style={{
                          padding: '0.2rem 0.55rem',
                          border: '2px solid var(--black)',
                          fontSize: '0.75rem',
                          fontWeight: 900,
                          backgroundColor: check.error
                            ? '#FEE2E2'
                            : check.cited_site
                              ? '#DCFCE7'
                              : '#FEF9C3',
                        }}
                      >
                        {check.error ? 'Check failed' : check.cited_site ? 'Cited: Yes' : 'Cited: No'}
                      </span>
                    </div>

                    <div style={{ fontWeight: 700, fontSize: '0.92rem', lineHeight: 1.4 }}>
                      {check.prompt}
                    </div>

                    <div style={{ borderTop: '1px solid #E5E7EB', paddingTop: '0.5rem', fontSize: '0.85rem', wordBreak: 'break-word' }}>
                      {check.error ? (
                        <span role="alert" style={{ color: '#991B1B', fontWeight: 700 }}>
                          {check.error}
                        </span>
                      ) : check.citations?.length ? (
                        <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                          {check.citations.map((citation) => (
                            <li key={citation.url}>
                              <a href={citation.url} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>
                                {citation.title || citation.url}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span style={{ color: '#6B7280', fontWeight: 600 }}>No citations returned</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {monthlySummary.length > 0 && (
          <section style={{ marginTop: '2.5rem' }}>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 900 }}>Citation history</h2>
            <div style={{ overflowX: 'auto', border: '2px solid var(--black)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--primary-pink)', textAlign: 'left' }}>
                    {['Month', 'Provider', 'Cited', 'Failed'].map((heading) => (
                      <th key={heading} style={{ padding: '0.75rem', borderBottom: '2px solid var(--black)' }}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthlySummary.map((summary) => (
                    <tr key={`${summary.month}-${summary.provider}`}>
                      <td style={{ padding: '0.65rem 0.75rem', borderBottom: '1px solid #D1D5DB' }}>
                        {summary.month}
                      </td>
                      <td style={{ padding: '0.65rem 0.75rem', borderBottom: '1px solid #D1D5DB' }}>
                        {summary.provider}
                      </td>
                      <td style={{ padding: '0.65rem 0.75rem', borderBottom: '1px solid #D1D5DB' }}>
                        {summary.cited}/{summary.checked}
                      </td>
                      <td style={{ padding: '0.65rem 0.75rem', borderBottom: '1px solid #D1D5DB' }}>
                        {summary.failed}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
