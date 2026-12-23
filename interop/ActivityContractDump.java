import io.temporal.common.metadata.POJOActivityInterfaceMetadata;
import java.util.Arrays;
import java.util.Comparator;

// Local test helper. Pass an @ActivityInterface type name from the application's test classpath.
// Does not connect to a server. Record names are Java names; DataConverter may change them on the wire.
public final class ActivityContractDump {
  private static void describe(Class<?> type) {
    if(type.isRecord()) System.out.println("  "+type.getSimpleName()+" "+Arrays.toString(type.getRecordComponents()));
  }
  public static void print(Class<?> api) {
    POJOActivityInterfaceMetadata.newInstance(api).getMethodsMetadata().stream()
      .sorted(Comparator.comparing(m -> m.getActivityTypeName())).forEach(metadata -> {
        var method = metadata.getMethod();
        System.out.println(metadata.getActivityTypeName()+" -> "+method.toGenericString());
        for(var type : method.getParameterTypes()) describe(type);
        describe(method.getReturnType());
      });
  }
  public static void main(String[] args) throws Exception {
    for(var name : args) print(Class.forName(name,false,ActivityContractDump.class.getClassLoader()));
  }
}
