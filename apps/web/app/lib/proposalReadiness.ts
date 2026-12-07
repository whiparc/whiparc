// What the AI review step says about a proposal: where it deploys, and what is
// left to fill in. It is worked out on the canvas as it would be after "Add to
// canvas", because the answer can depend on what is already there (a live AWS
// Target on the canvas makes a proposed server need a real machine image).

import type { Edge, Node } from '@xyflow/react';
import { findMissingFields, localFileCautions, type ReadinessIssue } from './readiness';

export interface ProposalTarget {
  live: boolean;
  region: string;
  /** The canvas already had this target; the proposal added none. */
  existing: boolean;
}

export interface ProposalReadinessInfo {
  target?: ProposalTarget;
  missing: ReadinessIssue[];
  cautions: string[];
}

/** `nodes` is the merged canvas; the proposal's nodes start at `firstNew`. */
export function describeProposalReadiness(nodes: Node[], edges: Edge[], firstNew: number): ProposalReadinessInfo {
  const added = nodes.slice(firstNew);
  const addedIds = new Set(added.map((n) => n.id));

  const targetIndex = nodes.findIndex((n) => n.id.startsWith('aws_target'));
  let target: ProposalTarget | undefined;
  if (targetIndex >= 0) {
    const data = nodes[targetIndex].data as { environment?: string; region?: string };
    target = {
      live: data.environment === 'aws',
      region: data.region || 'us-east-1',
      existing: targetIndex < firstNew,
    };
  }

  // An existing target's own missing settings count too: the proposal runs on it.
  const missing = findMissingFields(nodes, edges).filter((i) => addedIds.has(i.nodeId) || i.nodeId === nodes[targetIndex]?.id);

  // The server also refuses a live deploy with no SSH key on any node.
  if (target?.live && !nodes.some((n) => (n.data as { sshKeyId?: string }).sshKeyId)) {
    const t = nodes[targetIndex];
    missing.push({
      nodeId: t.id,
      label: (t.data as { label?: string }).label || t.id,
      field: 'sshKeyId',
      message: 'choose the SSH key the servers are configured with',
    });
  }

  return { target, missing, cautions: localFileCautions(added) };
}
