import type { Node, Domain, Edge } from './model.js';
export interface Point {
  x: number;
  y: number;
}
export type Circle = Point & { r: number };
export type Placed = Node & Circle;

export type Caption = Point & { text: string; width: number };
export interface Enclosure {
  domain: Domain;
  circle?: Circle;
  caption: Caption;
}
export interface Route {
  edge: Edge;
  points: Point[];
  caption?: Caption;
}
export interface Layout {
  placed: Placed[];
  guides: number[];
  domains: Enclosure[];
  routes: Route[];
  bounds: { x: number; y: number; width: number; height: number };
}
