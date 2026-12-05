/**
 * Which tab sits under a finger at `x` (measured from the pill's left edge), clamped to the first and last tab
 * so dragging past either end stays on it.
 */
export function tabAtX(x: number, { pad, slotWidth, count }: { pad: number; slotWidth: number; count: number }): number {
  if (count <= 0 || slotWidth <= 0) return 0;
  const i = Math.floor((x - pad) / slotWidth);
  return Math.min(count - 1, Math.max(0, i));
}
