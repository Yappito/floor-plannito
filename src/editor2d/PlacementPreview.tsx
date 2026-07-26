import type { PlanItem } from '../domain/model';
import type { Vec2 } from '../geometry/vector';
import { FurnitureSymbol } from './FurnitureSymbol';

type PlacementPreviewProps =
  | { kind: 'point-rotation'; point: Vec2; rotation: number; item: Pick<PlanItem, 'width' | 'depth' | 'category'> }
  | { kind: 'two-point-line'; points: readonly [Vec2, Vec2]; endpointRadius: number }
  | { kind: 'column'; point: Vec2; rotation: number; shape: 'rectangular'; width: number; depth: number }
  | { kind: 'column'; point: Vec2; rotation: number; shape: 'circular'; radius: number }
  | { kind: 'beam'; points: readonly [Vec2, Vec2]; endpointRadius: number; width: number }
  | { kind: 'railing'; points: readonly [Vec2, Vec2]; endpointRadius: number }
  | { kind: 'polygon'; points: readonly Vec2[]; closed?: boolean; vertexRadius: number };

export function PlacementPreview(props: PlacementPreviewProps) {
  if (props.kind === 'point-rotation') {
    return <g
      className="placement-primitive-preview placement-preview"
      transform={`translate(${props.point.x} ${props.point.y}) rotate(${props.rotation * 180 / Math.PI})`}
      pointerEvents="none"
      aria-hidden="true"
    ><FurnitureSymbol item={props.item} preview /></g>;
  }
  if (props.kind === 'two-point-line') {
    return <g className="placement-primitive-preview draft-line" pointerEvents="none" aria-hidden="true">
      <line x1={props.points[0].x} y1={props.points[0].y} x2={props.points[1].x} y2={props.points[1].y} />
      <circle cx={props.points[1].x} cy={props.points[1].y} r={props.endpointRadius} />
    </g>;
  }
  if (props.kind === 'column') {
    return <g
      className="placement-primitive-preview structural-column-preview"
      transform={`translate(${props.point.x} ${props.point.y}) rotate(${props.rotation * 180 / Math.PI})`}
      pointerEvents="none"
      aria-hidden="true"
    >{props.shape === 'rectangular'
      ? <rect x={-props.width / 2} y={-props.depth / 2} width={props.width} height={props.depth} rx={0.02} />
      : <circle r={props.radius} />}</g>;
  }
  if (props.kind === 'beam') {
    return <g className="placement-primitive-preview structural-beam-preview" pointerEvents="none" aria-hidden="true">
      <line className="beam-line" x1={props.points[0].x} y1={props.points[0].y} x2={props.points[1].x} y2={props.points[1].y} strokeWidth={props.width} />
      <line className="beam-overhead" x1={props.points[0].x} y1={props.points[0].y} x2={props.points[1].x} y2={props.points[1].y} strokeWidth={props.width * 0.3} />
      <circle cx={props.points[1].x} cy={props.points[1].y} r={props.endpointRadius} />
    </g>;
  }
  if (props.kind === 'railing') {
    return <g className="placement-primitive-preview structural-railing-preview" pointerEvents="none" aria-hidden="true">
      <line className="railing-line" x1={props.points[0].x} y1={props.points[0].y} x2={props.points[1].x} y2={props.points[1].y} />
      <circle cx={props.points[1].x} cy={props.points[1].y} r={props.endpointRadius} />
    </g>;
  }
  if (props.points.length === 0) return null;
  const points = props.points.map((point) => `${point.x},${point.y}`).join(' ');
  return <g className="placement-primitive-preview polygon-placement-preview" pointerEvents="none" aria-hidden="true">
    {props.closed ? <polygon points={points} /> : <polyline points={points} />}
    {props.points.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={props.vertexRadius} />)}
  </g>;
}
