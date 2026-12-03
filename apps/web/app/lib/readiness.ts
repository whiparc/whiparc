// What is still missing before a canvas can be deployed.
//
// A blank field does not reliably fail a run: a blank shell command compiles to
// `echo "hello"`, a failed git clone is ignored by the generated playbook, and a
// Deploy Node App with no source skips every task. AI mode places such nodes
// with deliberately blank fields, so they are checked before the run.
//
// The server enforces the same rules (apps/api/readiness/readiness.go) and is
// the authority; this copy exists to say what is missing before the request is
// made. Both are tested against apps/api/readiness/testdata/cases.json.

import type { Edge, Node } from '@xyflow/react';

export interface ReadinessIssue {
  nodeId: string;
  label: string;
  field: string;
  message: string;
}

/** The library's placeholder machine image. It exists only in the LocalStack sandbox. */
export const SANDBOX_AMI = 'ami-785db401';

type Data = Record<string, unknown>;

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const dataOf = (n: Node): Data => (n.data ?? {}) as Data;
const setting = (n: Node, key: string): string => text(dataOf(n)[key]);
const param = (n: Node, key: string): string => {
  const p = dataOf(n).parameters;
  return p && typeof p === 'object' ? text((p as Data)[key]) : '';
};

/**
 * The nearest Git Clone leading into a node, directly or through other steps.
 * The playbook generator deploys the app from that clone's folder.
 */
export function findUpstreamClone(nodeId: string, nodes: Node[], edges: Edge[]): Node | undefined {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const into = new Map<string, string[]>();
  for (const e of edges) into.set(e.target, [...(into.get(e.target) ?? []), e.source]);

  const seen = new Set([nodeId]);
  const queue = [nodeId];
  while (queue.length > 0) {
    for (const up of into.get(queue.shift()!) ?? []) {
      if (seen.has(up)) continue;
      seen.add(up);
      const node = byId.get(up);
      if (node && node.id.startsWith('git_clone')) return node;
      queue.push(up);
    }
  }
  return undefined;
}

/** Canvases saved with the older Code Repository node, which the runner clones itself. */
export function hasRepositoryNode(nodes: Node[]): boolean {
  return nodes.some((n) => setting(n, 'tech') === 'Source' && setting(n, 'repoUrl') !== '');
}

export function isDeployNodeApp(n: Node): boolean {
  return n.id.startsWith('deploy-node-app') || setting(n, 'label').includes('Deploy Node App');
}

/** Lists what is missing, in node order. */
export function findMissingFields(nodes: Node[], edges: Edge[]): ReadinessIssue[] {
  // The generators build the AWS provider from the first AWS Target.
  const target = nodes.find((n) => n.id.startsWith('aws_target'));
  const live = !!target && (setting(target, 'environment') || param(target, 'environment')) === 'aws';
  const repositoryNode = hasRepositoryNode(nodes);

  const issues: ReadinessIssue[] = [];
  for (const n of nodes) {
    if (dataOf(n).isCustom === true) continue;
    const add = (field: string, message: string) =>
      issues.push({ nodeId: n.id, label: setting(n, 'label') || n.id, field, message });

    if (live && n.id === target.id) {
      if (!(setting(n, 'credentialId') || param(n, 'credentialId') || param(n, 'credentialSource'))) {
        add('credentialId', 'choose the AWS credential for this live deploy');
      }
    } else if (live && n.id.startsWith('aws_instance.web_server')) {
      const ami = param(n, 'amiId');
      if (!ami || ami === SANDBOX_AMI) {
        add('amiId', 'set the ID of a real machine image (AMI) in your region; the default one exists only in the sandbox');
      }
    } else if (n.id.startsWith('git_clone')) {
      if (!(param(n, 'repoUrl') || setting(n, 'repoUrl'))) add('repoUrl', 'set the Git repository URL');
    } else if (n.id.startsWith('shell_command')) {
      if (!param(n, 'command')) add('command', 'enter the command to run');
    } else if (n.id.startsWith('file_copy')) {
      if (!param(n, 'srcPath')) add('srcPath', 'set the source file path');
      if (!param(n, 'destPath')) add('destPath', 'set the destination path on the server');
    } else if (isDeployNodeApp(n)) {
      if (!repositoryNode && !findUpstreamClone(n.id, nodes, edges)) {
        add('source', 'connect a Git Clone step before this one, so there is an application to deploy');
      }
    }
  }
  return issues;
}

let cached: { nodes: Node[]; edges: Edge[]; byNode: Map<string, string> } | undefined;

/**
 * What one node still needs, as a line of text ("" when nothing). Every node
 * card asks on each canvas change, so the canvas is checked once per change.
 */
export function missingMessageFor(nodeId: string, nodes: Node[], edges: Edge[]): string {
  if (!cached || cached.nodes !== nodes || cached.edges !== edges) {
    const byNode = new Map<string, string>();
    for (const i of findMissingFields(nodes, edges)) {
      byNode.set(i.nodeId, byNode.has(i.nodeId) ? `${byNode.get(i.nodeId)}; ${i.message}` : i.message);
    }
    cached = { nodes, edges, byNode };
  }
  return cached.byNode.get(nodeId) ?? '';
}

/**
 * Steps that read a file from the machine running the playbook. The Whiparc
 * runner has no way to receive that file, so they work only in an exported
 * bundle run next to it. This is a caution, not a missing field.
 */
export function localFileCautions(nodes: Node[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (dataOf(n).isCustom === true) continue;
    if (n.id.startsWith('copy-env')) {
      out.push(`${setting(n, 'label') || n.id} reads a .env file next to the playbook. Whiparc runs cannot supply it; export the bundle and run it where that file is.`);
    } else if (n.id.startsWith('file_copy')) {
      out.push(`${setting(n, 'label') || n.id} reads its source file next to the playbook. Whiparc runs cannot supply it; export the bundle and run it where that file is.`);
    }
  }
  return out;
}
