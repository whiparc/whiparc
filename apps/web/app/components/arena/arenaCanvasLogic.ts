// What the Arena canvas offers: the five resources, their settings and which may
// be connected. It mirrors apps/api/arena_canvas.go, which is what decides.

import type { Canvas, CanvasNode, NodeKind } from './arenaClient';

export interface Field {
  key: string;
  label: string;
  type: 'text' | 'bool' | 'number' | 'select' | 'ingress';
  options?: string[];
  /** A switch the server turns on when it is not set, so it starts ticked. */
  on?: boolean;
}

export interface Kind {
  id: NodeKind;
  name: string;
  /** The workspace catalog's name for it, shown as the node's title. */
  title: string;
  /** The icon the workspace catalog uses for this resource. */
  icon: string;
  fields: Field[];
}

const text = (key: string, label: string): Field => ({ key, label, type: 'text' });
const bool = (key: string, label: string, on = false): Field => ({ key, label, type: 'bool', on });

export const KINDS: Kind[] = [
  {
    id: 'aws_vpc',
    name: 'VPC',
    title: 'Virtual Network (VPC)',
    icon: 'lucide:network',
    fields: [text('vpcName', 'Name'), text('cidrBlock', 'Address range'), bool('enableDnsHostnames', 'DNS hostnames', true)],
  },
  {
    id: 'aws_subnet',
    name: 'Subnet',
    title: 'Network Subnet',
    icon: 'lucide:split',
    fields: [
      text('subnetName', 'Name'),
      text('cidrBlock', 'Address range'),
      text('availabilityZone', 'Zone'),
      bool('mapPublicIp', 'Public IP on launch', true),
    ],
  },
  {
    id: 'aws_security_group',
    name: 'Security group',
    title: 'Firewall (Security Group)',
    icon: 'lucide:shield',
    fields: [text('sgName', 'Name'), text('description', 'Description'), { key: 'ingress', label: 'Inbound rules', type: 'ingress' }],
  },
  {
    id: 'aws_instance.web_server',
    name: 'Server',
    title: 'Virtual Machine (EC2)',
    icon: 'lucide:server',
    fields: [
      text('instanceName', 'Name'),
      text('amiId', 'Image'),
      { key: 'instanceType', label: 'Size', type: 'select', options: ['t3.micro', 't3.small', 't3.medium', 't3.large'] },
      { key: 'rootVolumeSize', label: 'Disk (GB)', type: 'number' },
    ],
  },
  {
    id: 'aws_s3_bucket',
    name: 'Bucket',
    title: 'Object Storage (S3)',
    icon: 'lucide:hard-drive',
    fields: [
      text('bucketName', 'Name'),
      bool('versioningEnabled', 'Keep old versions'),
      bool('blockPublicAccess', 'Block public access', true),
      bool('encryptionEnabled', 'Encrypt objects'),
      bool('forceDestroy', 'Destroy even with files in it', true),
    ],
  },
];

export function kindOf(nodeId: string): Kind | undefined {
  return KINDS.find((k) => nodeId === k.id || nodeId.startsWith(`${k.id}-`) || nodeId.startsWith(`${k.id}_`));
}

const EDGES: Array<[NodeKind, NodeKind]> = [
  ['aws_vpc', 'aws_subnet'],
  ['aws_vpc', 'aws_security_group'],
  ['aws_subnet', 'aws_instance.web_server'],
  ['aws_security_group', 'aws_instance.web_server'],
];

export function canConnect(source: string, target: string): boolean {
  const from = kindOf(source)?.id;
  const to = kindOf(target)?.id;
  return EDGES.some(([a, b]) => a === from && b === to);
}

/** A node of this kind with an id no other node has. The server fills the rest, so what
    a switch would be filled with is set here: the form must show what will be saved. */
export function newNode(canvas: Canvas, kind: Kind, at?: { x: number; y: number }): CanvasNode {
  let n = 1;
  while (canvas.nodes.some((node) => node.id === `${kind.id}-${n}`)) n += 1;
  const column = KINDS.indexOf(kind);
  const same = canvas.nodes.filter((node) => kindOf(node.id) === kind).length;
  return {
    id: `${kind.id}-${n}`,
    position: at ?? { x: column * 260, y: 40 + same * 120 },
    data: { label: kind.name, parameters: Object.fromEntries(kind.fields.filter((f) => f.on).map((f) => [f.key, true])) },
  };
}

/** The Terraform name the player gave a resource, or ''. */
export function resourceName(node: CanvasNode): string {
  const key = kindOf(node.id)?.fields[0]?.key;
  const value = key ? node.data.parameters[key] : undefined;
  return typeof value === 'string' ? value : '';
}

export interface Ingress {
  port: number;
  cidr: string;
}

export function ingressOf(value: unknown): Ingress[] {
  return Array.isArray(value) ? (value as Ingress[]) : [];
}

/** A position near `at` where a new node does not cover another one. */
export function freeSpot(canvas: Canvas, at: { x: number; y: number }): { x: number; y: number } {
  const spot = { ...at };
  while (canvas.nodes.some((n) => Math.abs(n.position.x - spot.x) < 224 && Math.abs(n.position.y - spot.y) < 90)) spot.y += 100;
  return spot;
}

/** The one line of settings under a node's name, as on the workspace canvas. */
export function nodeSummary(node: CanvasNode): string {
  const p = node.data.parameters;
  const text = (key: string) => (typeof p[key] === 'string' ? (p[key] as string) : '');
  const parts: string[] = [];
  switch (kindOf(node.id)?.id) {
    case 'aws_vpc':
      parts.push(text('cidrBlock'));
      break;
    case 'aws_subnet':
      parts.push(text('cidrBlock'), text('availabilityZone'));
      break;
    case 'aws_security_group': {
      const ports = ingressOf(p.ingress).map((r) => r.port);
      parts.push(ports.length ? `in ${ports.join(', ')}` : 'no inbound');
      break;
    }
    case 'aws_instance.web_server':
      parts.push(text('instanceType'), p.rootVolumeSize ? `${p.rootVolumeSize} GB` : '');
      break;
    case 'aws_s3_bucket':
      if (p.versioningEnabled === true) parts.push('versioning');
      if (p.blockPublicAccess === true) parts.push('private');
      if (p.encryptionEnabled === true) parts.push('encrypted');
      break;
  }
  return parts.filter(Boolean).join(' · ');
}
