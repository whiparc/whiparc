'use client';

import { Icon } from '@iconify/react';
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type Node,
  type NodeChangeset,
  type NodeProps,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import BlueprintEdge from '../canvas/BlueprintEdge';
import BlueprintNodeCard from '../canvas/BlueprintNodeCard';
import type { Canvas, CanvasNode } from './arenaClient';
import { KINDS, canConnect, freeSpot, ingressOf, kindOf, newNode, nodeSummary, resourceName, type Field, type Kind } from './arenaCanvasLogic';
import { ARENA_PALETTE } from './arenaTheme';
import './arenaConsole.css';

type FlowNode = Node<
  {
    node: CanvasNode;
    locked: boolean;
    active: boolean;
    readOnly: boolean;
    // The connectors read this to pick their colour.
    tech: 'Terraform';
    incoming: string[];
    outgoing: string[];
    onRemove: (nodeIds: string[], edgeIds: string[]) => void;
  },
  'arena'
>;

/** The workspace canvas's node, with the player's resource on it. */
function ArenaNodeView({ data }: NodeProps<FlowNode>) {
  const { node, locked, active, readOnly, incoming, outgoing, onRemove } = data;
  const kind = kindOf(node.id);
  const clear = (edgeIds: string[], side: 'incoming' | 'outgoing') => (
    <button
      type="button"
      className="wp-node-action warn"
      style={{ [side === 'incoming' ? 'left' : 'right']: 5, top: '50%', transform: 'translateY(-50%)' }}
      title={`Clear ${side} connection`}
      aria-label={`Clear ${side} connection`}
      onClick={(e) => {
        e.stopPropagation();
        onRemove([], edgeIds);
      }}
    >
      <Icon icon="lucide:x" width={10} />
    </button>
  );
  return (
    <div className="select-none" style={{ cursor: 'pointer' }}>
      <BlueprintNodeCard
        width={CARD_WIDTH}
        tech="Terraform"
        icon={kind?.icon ?? 'lucide:box'}
        categoryLabel="Provisioning & Cloud"
        label={kind?.title ?? node.data.label}
        // The resource's own name first, so two of a kind can be told apart.
        summary={[resourceName(node), nodeSummary(node)].filter(Boolean).join(' · ') || undefined}
        isActive={active}
        tag={locked ? { text: 'Locked', color: 'var(--amber)', title: 'Part of the case' } : undefined}
      >
        <Handle type="target" position={Position.Left} className="wp-handle" style={{ zIndex: 30 }} />
        <Handle type="source" position={Position.Right} className="wp-handle" style={{ zIndex: 30 }} />
        {!readOnly && incoming.length > 0 && clear(incoming, 'incoming')}
        {!readOnly && outgoing.length > 0 && clear(outgoing, 'outgoing')}
        {!readOnly && !locked && (
          <button
            type="button"
            className="wp-node-action danger"
            style={{ top: -9, right: 10 }}
            title="Delete node"
            aria-label="Delete node"
            onClick={(e) => {
              e.stopPropagation();
              onRemove([node.id], []);
            }}
          >
            <Icon icon="lucide:trash-2" width={10} />
          </button>
        )}
      </BlueprintNodeCard>
    </div>
  );
}

const NODE_TYPES = { arena: ArenaNodeView };
const EDGE_TYPES = { default: BlueprintEdge };
const DRAG_TYPE = 'application/whiparc-arena-kind';
// Wider than the workspace card, so the long type names fit.
const CARD_WIDTH = 204;
const FIT = { maxZoom: 1, padding: '24px' } as const;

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

  // React Flow measures each node and reports the size through onNodesChange.
  // It has to be handed back, or a node counts as not ready and cannot be
  // dragged or connected reliably.
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const flow = useRef<ReactFlowInstance<FlowNode> | null>(null);
  const pane = useRef<HTMLDivElement>(null);

  const nodes: FlowNode[] = canvas.nodes.map((node) => ({
    id: node.id,
    type: 'arena',
    position: node.position,
    measured: sizes[node.id],
    data: {
      node,
      locked: locked.includes(node.id),
      active: node.id === selected,
      readOnly: disabled,
      tech: 'Terraform',
      incoming: canvas.edges.filter((e) => e.target === node.id).map((e) => e.id),
      outgoing: canvas.edges.filter((e) => e.source === node.id).map((e) => e.id),
      onRemove: remove,
    },
    selected: node.id === selected,
    deletable: !locked.includes(node.id),
  }));
  const edges: Edge[] = canvas.edges.map((e) => ({ ...e, selected: e.id === selectedEdge }));

  // Fit the whole design in view once, when every node has been measured: the
  // size of the view is only known then.
  const fitted = useRef(canvas.nodes.length === 0);
  useEffect(() => {
    if (fitted.current || !flow.current || !canvas.nodes.every((n) => sizes[n.id])) return;
    fitted.current = true;
    void flow.current.fitView(FIT);
  });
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
      if (c.type === 'dimensions' && c.dimensions) {
        const { width, height } = c.dimensions;
        setSizes((all) => (all[c.id]?.width === width && all[c.id]?.height === height ? all : { ...all, [c.id]: { width, height } }));
      }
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

  function add(kind: Kind, point?: { x: number; y: number }) {
    // Without a drop point, the middle of what is on screen.
    const box = pane.current?.getBoundingClientRect();
    const target = point ?? (box && { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    const centre = target && flow.current?.screenToFlowPosition(target);
    const at = centre && { x: Math.round(centre.x - CARD_WIDTH / 2), y: Math.round(centre.y - 34) };
    const node = newNode(canvas, kind, at && (point ? at : freeSpot(canvas, at)));
    onChange({ ...canvas, nodes: [...canvas.nodes, node] });
    setSelected(node.id);
    setSelectedEdge(null);
  }

  function drop(e: DragEvent) {
    const kind = KINDS.find((k) => k.id === e.dataTransfer.getData(DRAG_TYPE));
    if (!kind || disabled) return;
    e.preventDefault();
    add(kind, { x: e.clientX, y: e.clientY });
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
    // The workspace canvas paints from theme variables; these are the Arena's.
    <div className="ar-canvas" style={ARENA_PALETTE as CSSProperties}>
      <div className="ar-row ar-palette" role="toolbar" aria-label="Add a resource">
        {palette.map((k) => (
          <button
            key={k.id}
            type="button"
            className="ar-mini ar-add"
            disabled={disabled}
            draggable={!disabled}
            title="Click to add, or drag onto the canvas"
            aria-label={`+ ${k.name}`}
            onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, k.id)}
            onClick={() => add(k)}
          >
            <Icon icon={k.icon} width={12} aria-hidden />+ {k.name}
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
        <div
          className="ar-flow"
          ref={pane}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault();
          }}
          onDrop={drop}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onInit={(instance) => {
              flow.current = instance;
            }}
            connectionLineType={ConnectionLineType.Step}
            connectionLineStyle={{ stroke: 'var(--accent-ink)', strokeWidth: 1.5, strokeDasharray: '5 4' }}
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
            deleteKeyCode={disabled ? null : ['Backspace', 'Delete']}
            fitView
            fitViewOptions={FIT}
            // Low enough for the widest case to fit a narrow canvas.
            minZoom={0.2}
          >
            <Background variant={BackgroundVariant.Lines} gap={28} lineWidth={1} color="var(--grid)" />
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
            <p className="ar-note">
              Pick a resource to set it up. To connect two, drag from the square on the right of one to the square on the left of
              the other: VPC to subnet or security group, then subnet or security group to server.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
