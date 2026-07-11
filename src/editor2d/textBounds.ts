import type { Vec2 } from '../geometry/vector';

interface TextBoundsInput {
  text: string;
  position: Vec2;
  rotation: number;
  fontSize: number;
  anchor?: 'start' | 'middle';
}

export function conservativeTextCorners({ text, position, rotation, fontSize, anchor = 'start' }: TextBoundsInput): Vec2[] {
  const safety = fontSize * .25;
  const width = Math.max(fontSize, Array.from(text).length * fontSize);
  const left = (anchor === 'middle' ? -width / 2 : 0) - safety;
  const right = (anchor === 'middle' ? width / 2 : width) + safety;
  const cosine = Math.cos(rotation); const sine = Math.sin(rotation);
  return [[left, -fontSize * 1.15], [right, -fontSize * 1.15], [right, fontSize * .35], [left, fontSize * .35]].map(([x, y]) => ({
    x: position.x + x * cosine - y * sine,
    y: position.y + x * sine + y * cosine,
  }));
}
