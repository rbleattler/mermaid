export interface Node {
  id: string;
  ast: string;
  label: string;
  ring: number;
  angle?: number;
}
export interface Edge {
  ast: string;
  from: string;
  to: string;
  directed: boolean;
  dashed: boolean;
  label: string;
}
export interface Domain {
  id: string;
  ast: string;
  label: string;
  members: string[];
}
export interface Model {
  nodes: Node[];
  edges: Edge[];
  domains: Domain[];
  title: string;
  description: string;
}
