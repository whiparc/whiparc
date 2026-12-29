import { describe, expect, it } from 'vitest';
import { KINDS, freeSpot, newNode, nodeSummary } from '../arenaCanvasLogic';
import type { Canvas, CanvasNode } from '../arenaClient';

const node = (id: string, parameters: Record<string, unknown>, x = 0, y = 0): CanvasNode => ({
  id,
  position: { x, y },
  data: { label: id, parameters },
});

describe('nodeSummary', () => {
  it('shows the settings that matter for each resource', () => {
    expect(nodeSummary(node('aws_vpc', { cidrBlock: '10.0.0.0/16' }))).toBe('10.0.0.0/16');
    expect(nodeSummary(node('aws_subnet-1', { cidrBlock: '10.0.1.0/24', availabilityZone: 'us-east-1a' }))).toBe('10.0.1.0/24 · us-east-1a');
    const rules = [{ port: 22, cidr: '10.0.0.0/8' }, { port: 80, cidr: '0.0.0.0/0' }];
    expect(nodeSummary(node('aws_security_group', { ingress: rules }))).toBe('in 22, 80');
    expect(nodeSummary(node('aws_security_group', {}))).toBe('no inbound');
    expect(nodeSummary(node('aws_instance.web_server', { instanceType: 't3.micro', rootVolumeSize: 20 }))).toBe('t3.micro · 20 GB');
    expect(nodeSummary(node('aws_s3_bucket', { versioningEnabled: true, blockPublicAccess: false }))).toBe('versioning');
    expect(nodeSummary(node('aws_s3_bucket', {}))).toBe('');
  });
});

describe('placing a new resource', () => {
  const vpc = KINDS[0];
  const canvas: Canvas = { nodes: [node('aws_vpc-1', {}, 100, 100)], edges: [] };

  it('moves down until it covers nothing', () => {
    expect(freeSpot(canvas, { x: 100, y: 100 })).toEqual({ x: 100, y: 200 });
    expect(freeSpot(canvas, { x: 400, y: 100 })).toEqual({ x: 400, y: 100 });
  });

  it('uses the given spot and a free id', () => {
    const added = newNode(canvas, vpc, { x: 5, y: 6 });
    expect(added.position).toEqual({ x: 5, y: 6 });
    expect(added.id).toBe('aws_vpc-2');
  });

  it('ticks the switches the server would turn on', () => {
    const bucket = KINDS.find((k) => k.id === 'aws_s3_bucket')!;
    expect(newNode(canvas, bucket).data.parameters).toEqual({ blockPublicAccess: true, forceDestroy: true });
  });
});
