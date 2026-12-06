import type { TimeSlot } from './day';

/** Everything the widget draws. Plain JSON: the widget runs in its own runtime and can't import anything. */
export type PipWidgetProps = {
  /** file:// URI of Pip's scene in the shared widgets folder, or '' before the art is copied. */
  image: string;
  /** The scene shown after a tap on Pip. */
  petImage: string;
  petLine: string;
  /** The big countdown ("12 days", "Tomorrow!"), or ''. */
  title: string;
  line: string;
  /** Where a tap outside Pip goes (iOS only): huddle:///trip/… */
  url: string;
  /** Picks the background tint for the time of day. */
  slot: TimeSlot;
  /** Set by the widget itself when Pip is tapped; every new frame from the app clears it. */
  petted?: boolean;
};

export const WIDGET_NAME = 'PipWidget';
