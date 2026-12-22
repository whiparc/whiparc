// What the Arena canvas offers: the five resources, their settings and which may
// be connected. It mirrors apps/api/arena_canvas.go, which is what decides.

import type { Canvas, CanvasNode, NodeKind } from './arenaClient';

export interface Field {
  key: string;
  label: string;
  type: 'text' | 'bool' | 'number' | 'select' | 'ingress';
  options?: string[];
}

export interface Kind {
  id: NodeKind;
  name: string;
  /** An SVG path for the node's icon. */
  icon: string;
  fields: Field[];
}

const text = (key: string, label: string): Field => ({ key, label, type: 'text' });
const bool = (key: string, label: string): Field => ({ key, label, type: 'bool' });

export const KINDS: Kind[] = [
  {
    id: 'aws_vpc',
    name: 'VPC',
    icon: 'M4 8a4 4 0 014-4h8a4 4 0 014 4v8a4 4 0 01-4 4H8a4 4 0 01-4-4z',
    fields: [text('vpcName', 'Name'), text('cidrBlock', 'Address range'), bool('enableDnsHostnames', 'DNS hostnames')],
  },
  {
    id: 'aws_subnet',
    name: 'Subnet',
    icon: 'M4 5h16v6H4zM4 13h16v6H4z',
    fields: [
      text('subnetName', 'Name'),
      text('cidrBlock', 'Address range'),
      text('availabilityZone', 'Zone'),
      bool('mapPublicIp', 'Public IP on launch'),
    ],
  },
  {
    id: 'aws_security_group',
    name: 'Security group',
    icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    fields: [text('sgName', 'Name'), text('description', 'Description'), { key: 'ingress', label: 'Inbound rules', type: 'ingress' }],
  },
  {
    id: 'aws_instance.web_server',
    name: 'Server',
    icon: 'M5 4h14v7H5zM5 13h14v7H5zM8 7.5h.01M8 16.5h.01',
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
    icon: 'M4 7h16l-2 13H6zM4 7l2-3h12l2 3',
    fields: [
      text('bucketName', 'Name'),
      bool('versioningEnabled', 'Keep old versions'),
      bool('blockPublicAccess', 'Block public access'),
      bool('encryptionEnabled', 'Encrypt objects'),
      bool('forceDestroy', 'Destroy even with files in it'),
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

/** A node of this kind with an id no other node has. The server fills the rest. */
export function newNode(canvas: Canvas, kind: Kind): CanvasNode {
  let n = 1;
  while (canvas.nodes.some((node) => node.id === `${kind.id}-${n}`)) n += 1;
  const column = KINDS.indexOf(kind);
  const same = canvas.nodes.filter((node) => kindOf(node.id) === kind).length;
  return {
    id: `${kind.id}-${n}`,
    position: { x: column * 170, y: 40 + same * 120 },
    data: { label: kind.name, parameters: {} },
  };
}

/** The name a node shows: its Terraform name, or its label. */
export function nodeName(node: CanvasNode): string {
  const name = kindOf(node.id)?.fields[0]?.key;
  const value = name ? node.data.parameters[name] : undefined;
  return typeof value === 'string' && value ? value : node.data.label;
}

export interface Ingress {
  port: number;
  cidr: string;
}

export function ingressOf(value: unknown): Ingress[] {
  return Array.isArray(value) ? (value as Ingress[]) : [];
}
