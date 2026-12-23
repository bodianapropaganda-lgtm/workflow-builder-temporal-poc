import {createRunWorkflow} from '@workflowbuilder/temporal/workflow';
import {workflowInfo} from '@temporalio/workflow';
const execute = createRunWorkflow({
  pollingLoop: {read: 'fx/once', decision: 'ai-studio/decision', delay: 'ai-studio/delay'}
});
export async function WbFixingV1Lab(input: Parameters<typeof execute>[0]) {
  // Task Manager only knows the business task ID. A new run needs a fresh log.
  return execute({...input, executionId: workflowInfo().runId});
}
