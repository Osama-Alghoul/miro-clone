export type ElementType =
  | 'sticky'
  | 'rect'
  | 'ellipse'
  | 'diamond'
  | 'text'
  | 'arrow'
  | 'line'
  | 'pen'
  | 'image'
  | 'frame';

export type Tool =
  | 'select'
  | 'hand'
  | 'sticky'
  | 'rect'
  | 'ellipse'
  | 'diamond'
  | 'text'
  | 'arrow'
  | 'line'
  | 'pen'
  | 'eraser'
  | 'frame';

/**
 * One whiteboard element. Stored as a plain JSON object inside a Y.Map,
 * keyed by id, so every element syncs as a unit between peers.
 *
 * Geometry:
 * - box elements (sticky, rect, ellipse, diamond, text, image, frame): x, y, w, h, rotation
 * - pen: x, y origin + points relative to it
 * - arrow / line: x, y = start, points = [0, 0, dx, dy]; optional start/end
 *   binding to other elements, in which case the bound end follows that element
 */
export interface El {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  z: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  text?: string;
  fontSize?: number;
  textColor?: string;
  align?: 'left' | 'center' | 'right';
  points?: number[];
  startId?: string;
  endId?: string;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  src?: string;
  name?: string;
  locked?: boolean;
}

export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoardFile {
  app: 'lawha';
  version: 1;
  name: string;
  elements: El[];
  /** board id, so the same board can be found again (GitHub files) */
  id?: string;
  /** base64 Yjs state; lets copies of a board edited on different devices merge */
  ydoc?: string;
}
