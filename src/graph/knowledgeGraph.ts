/**
 * Knowledge Graph builder.
 * Inspired by https://github.com/safishamsi/graphify (MIT) — TypeScript Lite version.
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import { ProjectScanner } from '../core/projectScanner';
import { buildDependencyGraph } from '../core/brainStore';

export type EdgeKind = 'EXTRACTED' | 'INFERRED' | 'AMBIGUOUS';

export interface GraphNode {
  id: string;
  type: 'file' | 'function' | 'class' | 'concept' | 'memory';
  label: string;
  metadata?: Record<string, string | number>;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  generatedAt: string;
  version?: number;
}

function nodeId(prefix: string, value: string): string {
  return `${prefix}:${value.replace(/\\/g, '/')}`;
}

export async function buildCodeGraph(root: string): Promise<KnowledgeGraph> {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];

  const scan = await new ProjectScanner(root).scan();
  const dependencies = buildDependencyGraph(scan.files);
  for (const record of Object.values(scan.files)) {
    const id = nodeId('file', record.path);
    nodes.set(id, { id, type: 'file', label: record.path });
    for (const target of dependencies.outgoing[record.path] || []) {
      edges.push({ from: id, to: nodeId('file', target), kind: 'EXTRACTED', label: 'imports' });
    }
    if (record.language === 'Python') {
      for (const imported of record.imports) {
        const moduleId = nodeId('module', imported);
        nodes.set(moduleId, { id: moduleId, type: 'concept', label: imported });
        edges.push({ from: id, to: moduleId, kind: 'INFERRED', label: 'imports' });
      }
    }
  }
  return { nodes: [...nodes.values()], edges, generatedAt: new Date().toISOString(), version: 2 };

}

export async function saveGraph(root: string, graph: KnowledgeGraph): Promise<string> {
  const file = path.join(root, '.brain', 'knowledge-graph.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(graph, null, 2), 'utf8');
  return file;
}

export async function loadGraph(root: string): Promise<KnowledgeGraph | null> {
  const file = path.join(root, '.brain', 'knowledge-graph.json');
  try {
    const raw = await fs.readFile(file, 'utf8');
    const graph = JSON.parse(raw) as KnowledgeGraph;
    return graph.version === 2 ? graph : null;
  } catch { return null; }
}

export function computeImpact(graph: KnowledgeGraph, fileRelPath: string): {
  direct: string[]; transitive: string[];
} {
  const targetId = nodeId('file', fileRelPath);
  const direct = graph.edges
    .filter(e => e.to === targetId)
    .map(e => graph.nodes.find(n => n.id === e.from)?.label)
    .filter((x): x is string => !!x);

  const visited = new Set<string>([targetId]);
  const transitive: string[] = [];
  function visit(id: string) {
    for (const e of graph.edges) {
      if (e.to === id && !visited.has(e.from)) {
        visited.add(e.from);
        const node = graph.nodes.find(n => n.id === e.from);
        if (node) transitive.push(node.label);
        visit(e.from);
      }
    }
  }
  visit(targetId);
  return { direct, transitive: transitive.filter(t => !direct.includes(t)) };
}
