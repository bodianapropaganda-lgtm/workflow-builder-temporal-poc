import { ApplicationFailure, workflowInfo, type WorkflowInterceptors } from '@temporalio/workflow';
import type { BaseNode, ExecutionContext } from '@workflowbuilder/temporal';

type Counts = {total: number; open: number; failed: number; report: string};
type Validated = {validated: true; rateIndex: string; date: string; rate: string};
const queue = 'FixingIndexProcessLab';
const invalid = (message: string): never => {throw ApplicationFailure.nonRetryable(message, 'ContractError')};

// Only for the isolated v1 workflow. Executed deterministically before the Activity is scheduled.
export function interceptors(): WorkflowInterceptors {
  return { outbound: [{
    async scheduleActivity(input, next) {
      if (workflowInfo().workflowType !== 'WbFixingV1Lab' || input.activityType !== 'executeNode')
        return next(input);
      const [node, ctx] = input.args as [BaseNode, ExecutionContext];
      if (!node.type.startsWith('fx/') || node.type === 'fx/validate') return next(input);
      const root = workflowInfo().workflowId;
      if (!/^task-[0-9a-f-]{36}$/.test(root)) return invalid('Expected task-UUID');
      const rootTaskId = root.slice(5);
      const java = (activityType: string, arg: unknown) => next({
        ...input, activityType, args: [arg],
        options: {...input.options, taskQueue: queue, startToCloseTimeout: '30m',
                  scheduleToCloseTimeout: '31m', retry: {maximumAttempts: 1}}
      });
      const values = Object.values(ctx.nodeOutputs);
      if (node.type === 'fx/fanout') {
        const value = values.find(v => (v as Partial<Validated>)?.validated === true) as Validated | undefined;
        if (!value) return invalid('Missing validated input');
        await java('Fanout', {rootTaskId, rateIndex: value.rateIndex, fixingDate: value.date, rate: value.rate});
        return {output: {rootTaskId}};
      }
      if (node.type === 'fx/once') {
        const counts = await java('ChildrenStatus', rootTaskId) as Counts;
        if (!counts || !ctx.loop || ![counts.total, counts.open, counts.failed].every(n=>Number.isSafeInteger(n)&&n>=0)
            || counts.open + counts.failed > counts.total) return invalid('Invalid counters');
        const route = counts.open > 0 ? (ctx.loop.iteration >= ctx.loop.limit ? 'TIMEOUT' : 'WAIT')
                                     : counts.failed > 0 ? 'FAILED' : 'COMPLETED';
        return {output: {...counts, route, polls: ctx.loop.iteration}};
      }
      const c = values.find(v => (v as {route?: string})?.route) as (Counts & {route:string}) | undefined;
      const route = ({'fx/done':'COMPLETED','fx/fail':'FAILED','fx/timeout':'TIMEOUT'} as Record<string,string>)[node.type];
      if (!c || !route || route !== c.route) return invalid('Terminal mismatch');
      const status = route === 'COMPLETED' ? 'COMPLETED' : 'FAILED';
      await java('FinalizeRoot', {rootTaskId, status, report: c.report});
      if (status === 'FAILED') throw ApplicationFailure.nonRetryable(route + ' ' + c.report, 'FixingFailed');
      return {output: {status}};
    }
  }]};
}
