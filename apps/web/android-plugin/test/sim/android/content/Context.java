// Test stand-in: an in-memory phone (SharedPreferences kept in a map). Not shipped in the app.
package android.content;
import java.util.*;
public abstract class Context {
  public static final int MODE_PRIVATE=0;
  public final Map<String,Object> store=new HashMap<>();
  public Context getApplicationContext(){return this;}
  public SharedPreferences getSharedPreferences(String n,int m){
    final Map<String,Object> st=store;
    return new SharedPreferences(){
      public String getString(String k,String d){ Object v=st.get(k); return v==null?d:(String)v; }
      public boolean getBoolean(String k,boolean d){ Object v=st.get(k); return v==null?d:(Boolean)v; }
      public long getLong(String k,long d){ Object v=st.get(k); return v==null?d:(Long)v; }
      public boolean contains(String k){ return st.containsKey(k); }
      public Editor edit(){ final Map<String,Object> pend=new LinkedHashMap<>(); final Set<String> rm=new HashSet<>();
        return new Editor(){
          public Editor putString(String k,String v){pend.put(k,v);rm.remove(k);return this;}
          public Editor putBoolean(String k,boolean v){pend.put(k,v);rm.remove(k);return this;}
          public Editor putLong(String k,long v){pend.put(k,v);rm.remove(k);return this;}
          public Editor remove(String k){rm.add(k);pend.remove(k);return this;}
          public void apply(){ for(String k:rm) st.remove(k); st.putAll(pend); }
        }; }
    };
  }
  public String getPackageName(){return "app.fintrack.mobile";}
  public android.content.ContentResolver getContentResolver(){return null;}
}
