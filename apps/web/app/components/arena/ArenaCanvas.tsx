'use client';

import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Connection,
  type EdgeChangeset,
  type Node,
  type NodeChangeset,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useState } from 'react';
import type { Canvas, CanvasNode } from './arenaClient';
import { KINDS, canConnect, ingressOf, kindOf, newNode, nodeName, type Field } from './arenaCanvasLogic';
import { Line } from './icons';
import './arenaConsole.css';

type FlowNode = Node<{ node: CanvasNode; locked: boolean }, 'arena'>;

function ArenaNodeView({ data, selected }: NodeProps<FlowNode>) {
  const kind = kindOf(data.node.id);
  return (
    <div className="ar-node" data-selected={selected || undefined}>
      <Handle type="target" position={Position.Left} />
      {kind && <Line d={kind.icon} size={20} color="#F59E0B" />}
      <span className="ar-mono ar-node-kind">{kind?.name}</span>
      <span className="ar-mono ar-node-name">{nodeName(data.node)}</span>
      {data.locked && <span className="ar-mono ar-node-lock">LOCKED</span>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const NODE_TYPES = { arena: ArenaNodeView };

function IngressField({ value, disabled, onChange }: { value: unknown; disabled: boolean; onChange: (v: unknown) => void }) {
  const rules = ingressOf(value);
  const set = (i: number, patch: Partial<{ port: number; cidr: string }>) =>
    onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <fieldset className="ar-fields">
      <legend className="ar-mono">Inbound rules</legend>
      {rules.length === 0 && <p className="ar-note">Nothing can connect in.</p>}
      {rules.map((r, i) => (
        <div key={i} className="ar-row" style={{ gap: 6 }}>
          <input
            type="number"
            aria-label={`Rule ${i + 1} port`}
            className="ar-input"
            style={{ width: 64, flex: 'none' }}
            disabled={disabled}
            value={r.port}
            onChange={(e) => set(i, { port: Number(e.target.value) })}
          />
          <input
            aria-label={`Rule ${i + 1} allowed from`}
            className="ar-input"
            style={{ flex: 1, minWidth: 0 }}
            disabled={disabled}
            value={r.cidr}
            onChange={(e) => set(i, { cidr: e.target.value })}
          />
          <button
            type="button"
            className="ar-mini"
            aria-label={`Remove rule ${i + 1}`}
            disabled={disabled}
            onClick={() => onChange(rules.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button type="button" className="ar-mini" disabled={disabled} onClick={() => onChange([...rules, { port: 80, cidr: '0.0.0.0/0' }])}>
        Add rule
      </button>
    </fieldset>
  );
}

function SettingField({
  field,
  value,
  disabled,
  onChange,
}: {
  field: Field;
  value: unknown;
  disabled: boolean;
  onChange: (v: unknown) => void;
}) {
  if (field.type === 'ingress') return <IngressField value={value} disabled={disabled} onChange={onChange} />;
  if (field.type === 'bool') {
    return (
      <label className="ar-check">
        <input type="checkbox" checked={value === true} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        {field.label}
      </label>
    );
  }
  return (
    <label className="ar-con-field">
      <span className="ar-mono">{field.label}</span>
      {field.type === 'select' ? (
        <select className="ar-input" value={String(value ?? '')} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {field.options?.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : (
        <input
          className="ar-input"
          type={field.type === 'number' ? 'number' : 'text'}
          value={String(value ?? '')}
          placeholder="default"
          disabled={disabled}
          onChange={(e) => onChange(field.type === 'number' ? Number(e.target.value) : e.target.value)}
        />
      )}
    </label>
  );
}

/**
 * The player's design: resources to drag, connect and set up. It holds no canvas
 * of its own; every change goes to `onChange`.
 */
export function ArenaCanvas({
  canvas,
  locked,
  allowed,
  disabled = false,
  onChange,
}: {
  canvas: Canvas;
  locked: string[];
  allowed: string[];
  disabled?: boolean;
  onChange: (next: Canvas) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);

  const nodes: FlowNode[] = canvas.nodes.map((node) => ({
    id: node.id,
    type: 'arena',
    position: node.position,
    data: { node, locked: locked.includes(node.id) },
    selected: node.id === selected,
    deletable: !locked.includes(node.id),
  }));
  const edges = canvas.edges.map((e) => ({ ...e, selected: e.id === selectedEdge }));
  const current = canvas.nodes.find((n) => n.id === selected);
  const currentKind = current ? kindOf(current.id) : undefined;
  const currentLocked = current ? locked.includes(current.id) : false;

  function remove(nodeIds: string[], edgeIds: string[]) {
    const gone = nodeIds.filter((id) => !locked.includes(id));
    if (disabled || (gone.length === 0 && edgeIds.length === 0)) return;
    onChange({
      nodes: canvas.nodes.filter((n) => !gone.includes(n.id)),
      edges: canvas.edges.filter((e) => !edgeIds.includes(e.id) && !gone.includes(e.source) && !gone.includes(e.target)),
    });
    setSelected(null);
    setSelectedEdge(null);
  }

  function onNodesChange(changeset: NodeChangeset<FlowNode>) {
    const moves = new Map<string, { x: number; y: number }>();
    for (const c of changeset.toArray()) {
      if (c.type === 'select' && c.selected) setSelected(c.id);
      if (c.type === 'position' && c.position) moves.set(c.id, c.position);
    }
    if (moves.size === 0 || disabled) return;
    onChange({ ...canvas, nodes: canvas.nodes.map((n) => ({ ...n, position: moves.get(n.id) ?? n.position })) });
  }

  function onEdgesChange(changeset: EdgeChangeset) {
    for (const c of changeset.toArray()) {
      if (c.type === 'select' && c.selected) setSelectedEdge(c.id);
    }
  }

  function connect(c: Connection) {
    if (disabled || !c.source || !c.target || !canConnect(c.source, c.target)) return;
    if (canvas.edges.some((e) => e.source === c.source && e.target === c.target)) return;
    let n = 1;
    while (canvas.edges.some((e) => e.id === `e-${n}`)) n += 1;
    onChange({ ...canvas, edges: [...canvas.edges, { id: `e-${n}`, source: c.source, target: c.target }] });
  }

  function setParameter(key: string, value: unknown) {
    onChange({
      ...canvas,
      nodes: canvas.nodes.map((n) =>
        n.id === selected ? { ...n, data: { ...n.data, parameters: { ...n.data.parameters, [key]: value } } } : n,
      ),
    });
  }

  const palette = KINDS.filter((k) => allowed.includes(k.id) || canvas.nodes.some((n) => kindOf(n.id) === k));

  return (
    <div className="ar-canvas">
      <div className="ar-row ar-palette" role="toolbar" aria-label="Add a resource">
        {palette.map((k) => (
          <button
            key={k.id}
            type="button"
            className="ar-mini"
            disabled={disabled}
            onClick={() => {
              const node = newNode(canvas, k);
              onChange({ ...canvas, nodes: [...canvas.nodes, node] });
              setSelected(node.id);
            }}
          >
            + {k.name}
          </button>
        ))}
        <button
          type="button"
          className="ar-mini"
          disabled={disabled || (!selectedEdge && (!selected || currentLocked))}
          onClick={() => remove(selected && !selectedEdge ? [selected] : [], selectedEdge ? [selectedEdge] : [])}
        >
          Delete
        </button>
      </div>
      <div className="ar-canvas-body">
        <div className="ar-flow">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={connect}
            isValidConnection={(c) => canConnect(c.source, c.target)}
            onNodeClick={(_, n) => {
              setSelected(n.id);
              setSelectedEdge(null);
            }}
            onEdgeClick={(_, e) => {
              setSelectedEdge(e.id);
              setSelected(null);
            }}
            onPaneClick={() => {
              setSelected(null);
              setSelectedEdge(null);
            }}
            onDelete={({ nodes: gone, edges: cut }) =>
              remove(
                gone.map((n) => n.id),
                cut.map((e) => e.id),
              )
            }
            nodesDraggable={!disabled}
            nodesConnectable={!disabled}
            fitView
            fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
          >
            <Background gap={22} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <aside className="ar-settings" aria-label="Settings">
          {current && currentKind ? (
            <>
              <b className="ar-mono">{currentKind.name.toUpperCase()}</b>
              {currentLocked && <p className="ar-note">This one is part of the case and cannot be changed.</p>}
              {currentKind.fields.map((f) => (
                <SettingField
                  key={f.key}
                  field={f}
                  value={current.data.parameters[f.key]}
                  disabled={disabled || currentLocked}
                  onChange={(v) => setParameter(f.key, v)}
                />
              ))}
            </>
          ) : (
            <p className="ar-note">Pick a resource to set it up. Drag from its right dot to connect it.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
