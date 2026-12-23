import com.fasterxml.jackson.databind.ObjectMapper;
import io.temporal.activity.*;
import io.temporal.api.enums.v1.WorkflowIdReusePolicy;
import io.temporal.client.*;
import io.temporal.failure.ApplicationFailure;
import io.temporal.serviceclient.*;
import io.temporal.worker.WorkerFactory;
import io.temporal.workflow.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import static java.nio.file.StandardOpenOption.APPEND;

// Stand-in for a gateway and task journal. All workers use the local test namespace.
public class JavaSide {
  static final String ROOT="WbFixingV1Lab", INDEX="FixingIndexProcessLab", TRADE="FixingTradeProcessLab";
  public record FanoutRequest(UUID rootTaskId,String rateIndex,String fixingDate,String rate){}
  public record ChildrenCounters(int total,int open,int failed,String report){}
  public record RootFinalizeRequest(UUID rootTaskId,String status,String report){}
  public record TradeInput(UUID taskId,boolean fail){}
  @ActivityInterface public interface IndexOps {
    @ActivityMethod(name="Fanout") void fanout(FanoutRequest request);
    @ActivityMethod(name="ChildrenStatus") ChildrenCounters childrenStatus(UUID parentTaskId);
    @ActivityMethod(name="FinalizeRoot") void finalizeRoot(RootFinalizeRequest request);
  }
  @WorkflowInterface public interface Trade {
    @WorkflowMethod(name=TRADE) void run(TradeInput input);
    @SignalMethod void release();
  }
  @ActivityInterface public interface TradeOps { void finishTrade(TradeInput input); }
  public static class TradeImpl implements Trade {
    private boolean ready;
    public void release(){ ready=true; }
    public void run(TradeInput input) {
      if(!Workflow.await(Duration.ofSeconds(45),()->ready))
        throw ApplicationFailure.newNonRetryableFailure("lab control timed out","Probe");
      Workflow.newActivityStub(TradeOps.class,ActivityOptions.newBuilder()
        .setStartToCloseTimeout(Duration.ofSeconds(10)).build()).finishTrade(input);
      if(input.fail())throw ApplicationFailure.newNonRetryableFailure("T1","LabTradeError");
    }
  }
  static WorkflowOptions opts(String name,UUID id){
    return WorkflowOptions.newBuilder().setTaskQueue(name).setWorkflowId("task-"+id)
      .setWorkflowIdReusePolicy(WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_ALLOW_DUPLICATE_FAILED_ONLY)
      .setWorkflowExecutionTimeout(Duration.ofSeconds(75)).build();
  }
  static class Case {
    final boolean fail;
    final CountDownLatch checked = new CountDownLatch(1);
    final List<UUID> children=new CopyOnWriteArrayList<>();
    final Map<String,UUID> keys=new ConcurrentHashMap<>();
    final Map<UUID,String> journal=new ConcurrentHashMap<>();
    volatile String verdict;
    Case(boolean fail){this.fail=fail;}
  }
  static class Ops implements IndexOps,TradeOps {
    final WorkflowClient client;
    final Map<UUID,Case> cases=new ConcurrentHashMap<>();
    Ops(WorkflowClient c){client=c;}
    public void fanout(FanoutRequest r){
      if(!"15.25".equals(r.rate()) || !"DEMO-3M".equals(r.rateIndex()) ||
         !"2026-12-22".equals(r.fixingDate())) throw new IllegalArgumentException("wire fields");
      var test=cases.get(r.rootTaskId());
      for(int i=1;i<=2;i++){
        String key="deal-fixing:"+r.rateIndex()+":"+r.fixingDate()+":T"+i+":"+r.rate();
        var id=UUID.randomUUID();
        if(test.keys.putIfAbsent(key,id)!=null)continue; // In-memory stand-in for the gateway's pre-check
        test.children.add(id);
        test.journal.put(id,"RUNNING");
        var child=client.newWorkflowStub(Trade.class,opts(TRADE,id));
        WorkflowClient.start(child::run,new TradeInput(id,i==1 && test.fail));
      }
    }
    public void finishTrade(TradeInput input){
      for (var c:cases.values())if(c.journal.replace(input.taskId(),input.fail()?"FAILED":"COMPLETED")!=null)return;
      throw new IllegalStateException("unknown child");
    }
    public ChildrenCounters childrenStatus(UUID parentTaskId){
      var test=cases.get(parentTaskId);
      var snapshot=List.copyOf(test.journal.values());
      int failed=Collections.frequency(snapshot,"FAILED");
      var counts=new ChildrenCounters(snapshot.size(),Collections.frequency(snapshot,"RUNNING"),failed,failed>0?"T1":"");
      test.checked.countDown();
      return counts;
    }
    public void finalizeRoot(RootFinalizeRequest request){
      var test=cases.get(request.rootTaskId());
      if(test.verdict!=null || test.journal.size()!=2 || test.journal.containsValue("RUNNING")
        || !request.status().equals(test.fail?"FAILED":"COMPLETED")
        || !request.report().equals(test.fail?"T1":"")) throw new IllegalStateException("journal mismatch");
      test.verdict=request.status();
    }
  }
  public static void main(String[] args)throws Exception{
    var svc=WorkflowServiceStubs.newServiceStubs(WorkflowServiceStubsOptions.newBuilder().setTarget("127.0.0.1:18533").build());
    var client=WorkflowClient.newInstance(svc);
    var factory=WorkerFactory.newInstance(client);
    var ops=new Ops(client);
    factory.newWorker(INDEX).registerActivitiesImplementations(ops);
    var trade=factory.newWorker(TRADE);
    trade.registerWorkflowImplementationTypes(TradeImpl.class);
    trade.registerActivitiesImplementations(ops);
    factory.start();
    try{
      var file=System.getenv().getOrDefault("PROBE_GRAPH","definition.json");
      var definition=new ObjectMapper().readValue(Path.of(file).toFile(),Map.class);
      Files.writeString(Path.of("ids.txt"),"");
      for(boolean fail:new boolean[]{false,true}){
        var test=new Case(fail);
        var taskId=UUID.randomUUID();
        ops.cases.put(taskId,test);
        var payload=Map.of("definition",definition,"workflowId",definition.get("workflowId"),
          "triggerPayload",Map.of("input",fail?"DEMO-FAIL":"DEMO-OK"),"variables",Map.of(),"global",Map.of());
        var root=client.newUntypedWorkflowStub(ROOT,opts(ROOT,taskId));
        var execution=root.start(payload);
        Files.writeString(Path.of("ids.txt"),execution.getWorkflowId()+" "+execution.getRunId()+"\n",APPEND);
        if(!test.checked.await(25,TimeUnit.SECONDS))throw new AssertionError("no childrenStatus "+taskId);
        for(var id:test.children)client.newWorkflowStub(Trade.class,"task-"+id).release();
        try {root.getResult(30,TimeUnit.SECONDS,Void.class); if(fail)throw new AssertionError("expected FAILED");}
        catch(WorkflowFailedException ex){if(!fail)throw ex;}
        if(!Objects.equals(test.verdict,fail?"FAILED":"COMPLETED"))throw new AssertionError("no verdict");
        System.out.println("PASS "+taskId+" "+test.verdict+" children="+test.journal);
        if(fail){
          var existing=Map.copyOf(test.journal);
          test.verdict=null; // simulate FAILED -> PENDING -> start, reusing the original task ID
          var retry=client.newUntypedWorkflowStub(ROOT,opts(ROOT,taskId));
          var attempt=retry.start(payload);
          Files.writeString(Path.of("ids.txt"),attempt.getWorkflowId()+" "+attempt.getRunId()+"\n",APPEND);
          try{retry.getResult(30,TimeUnit.SECONDS,Void.class);throw new AssertionError("retry should still fail");}
          catch(WorkflowFailedException expected){}
          if(!"FAILED".equals(test.verdict) || !existing.equals(test.journal) || test.children.size()!=2
            || attempt.getRunId().equals(execution.getRunId()))throw new AssertionError("bad retry");
          System.out.println("PASS retry "+taskId+" "+test.verdict+" children="+test.journal);
        }
      }
    }finally{factory.shutdownNow();factory.awaitTermination(6,TimeUnit.SECONDS);svc.shutdownNow();}
  }
}
