import type { PipWidgetState } from './day';

/** Web has no home-screen widget. The phone version is sync.native.ts. */
export async function syncPipWidget(_state: PipWidgetState, _now?: Date) {}

export async function registerPipWidgetTask() {}
