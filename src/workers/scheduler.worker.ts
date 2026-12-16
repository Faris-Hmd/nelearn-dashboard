import { generateSchedule } from '../lib/scheduler';
import type { ScheduleOptions, ScheduleResult, SchedulerInput } from '../lib/scheduler';

export interface SchedulerWorkerRequest {
  input: SchedulerInput;
  options?: ScheduleOptions;
}

export interface SchedulerWorkerResponse {
  ok: true;
  result: ScheduleResult;
}

export interface SchedulerWorkerError {
  ok: false;
  error: string;
}

self.onmessage = (event: MessageEvent<SchedulerWorkerRequest>) => {
  try {
    const { input, options } = event.data;
    const result = generateSchedule(input, {
      budgetMs: options?.budgetMs ?? 3000,
      restarts: options?.restarts ?? 8,
      baseSeed: options?.baseSeed ?? 20261215,
    });
    const msg: SchedulerWorkerResponse = { ok: true, result };
    self.postMessage(msg);
  } catch (err) {
    const msg: SchedulerWorkerError = {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(msg);
  }
};
