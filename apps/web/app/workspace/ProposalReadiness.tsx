'use client';

import React, { type CSSProperties } from 'react';
import useCanvasStore from '../store/useCanvasStore';
import { mergeProposal, type AIProposal } from '../lib/aiGenerate';
import { describeProposalReadiness } from '../lib/proposalReadiness';

const mono: CSSProperties = { fontFamily: 'var(--font-mono-marketing, monospace)' };

const heading: CSSProperties = {
  ...mono,
  fontSize: 9.5,
  letterSpacing: '.12em',
  textTransform: 'uppercase',
};

const list: CSSProperties = { margin: '6px 0 0', paddingLeft: 16, ...mono, fontSize: 10.5, color: 'var(--ink2)' };

// ProposalReadiness says, before anything is added, where the pipeline deploys
// and what the user will have to fill in before it can run.
export default function ProposalReadiness({ proposal }: { proposal: Pick<AIProposal, 'nodes' | 'edges'> }) {
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const merged = mergeProposal(nodes, edges, proposal);
  return <ReadinessSummary {...describeProposalReadiness(merged.nodes, merged.edges, nodes.length)} />;
}

export function ReadinessSummary({ target, missing, cautions }: ReturnType<typeof describeProposalReadiness>) {
  return (
    <>
      {target && (
        <div data-testid="ai-target" data-live={target.live} style={{ ...mono, fontSize: 11, color: target.live ? 'var(--amber)' : 'var(--ink2)' }}>
          Deploys to {target.live ? 'LIVE AWS (a real, billed account)' : 'the LocalStack sandbox'} · {target.region}
          {target.existing ? ' · your existing AWS Target' : ''}
        </div>
      )}
      {missing.length > 0 && (
        <div data-testid="ai-missing" style={{ border: '1px solid var(--line)', borderLeft: '3px solid var(--amber)', padding: 8 }}>
          <span style={{ ...heading, color: 'var(--amber)' }}>Fill in before you deploy</span>
          <ul style={{ ...list, maxHeight: 110, overflowY: 'auto' }}>
            {missing.map((m) => (
              <li key={`${m.nodeId}:${m.field}`}>
                {m.label}: {m.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {cautions.length > 0 && (
        <div data-testid="ai-cautions" style={{ border: '1px solid var(--line)', padding: 8 }}>
          <span style={{ ...heading, color: 'var(--ink3)' }}>Runs only from an exported bundle</span>
          <ul style={list}>
            {cautions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
