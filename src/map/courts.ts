import type { Mark } from "./city";

type Pen = CanvasRenderingContext2D;

function soccer(pen: Pen, length: number, width: number) {
  const [l, w] = [length - 3, width - 3];
  const scale = Math.min(1, w / 64);
  pen.rect(-l / 2, -w / 2, l, w);
  pen.moveTo(0, -w / 2);
  pen.lineTo(0, w / 2);
  pen.moveTo(9.15 * scale, 0);
  pen.arc(0, 0, 9.15 * scale, 0, Math.PI * 2);
  for (const side of [-1, 1]) {
    for (const [deep, wide] of [[16.5, 40.3], [5.5, 18.3]]) {
      pen.rect((side * l) / 2, (-wide * scale) / 2, -side * deep * scale, wide * scale);
    }
  }
}

function tennisCourt(pen: Pen) {
  pen.rect(-11.9, -5.5, 23.8, 11);
  pen.rect(-11.9, -4.1, 23.8, 8.2);
  pen.rect(-6.4, -4.1, 12.8, 8.2);
  pen.moveTo(-6.4, 0);
  pen.lineTo(6.4, 0);
  pen.moveTo(0, -6.4);
  pen.lineTo(0, 6.4);
}
function tennis(pen: Pen, length: number, width: number) {
  if (length < 45) {
    pen.scale(Math.min(1, length / 27), Math.min(1, width / 13));
    tennisCourt(pen);
    return;
  }
  // One mapped area often holds several courts side by side.
  const count = Math.round(length / 18);
  for (let n = 0; n < count; n++) {
    pen.save();
    pen.translate(((n + 0.5) / count - 0.5) * length, 0);
    pen.rotate(Math.PI / 2);
    pen.scale(Math.min(1, width / 27), 1);
    tennisCourt(pen);
    pen.restore();
  }
}

function basketball(pen: Pen, length: number, width: number) {
  pen.moveTo(0, -width / 2);
  pen.lineTo(0, width / 2);
  pen.moveTo(1.8, 0);
  pen.arc(0, 0, 1.8, 0, Math.PI * 2);
  for (const side of [-1, 1]) pen.rect((side * length) / 2, -2.4, -side * 5.8, 4.8);
}

const lines: Record<string, (pen: Pen, length: number, width: number) => void> = { soccer, tennis, basketball };

/**
Paints the lines of every mapped pitch, in metres around its centre.
*/
export function paintCourts(pen: Pen, marks: Mark[], color: string) {
  pen.strokeStyle = color;
  pen.lineWidth = 0.35;
  for (const [sport, x, y, angle, length, width] of marks) {
    pen.save();
    pen.translate(x, y);
    pen.rotate(angle);
    pen.beginPath();
    lines[sport](pen, length, width);
    pen.stroke();
    pen.restore();
  }
}
