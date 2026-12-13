package org.json;
import java.util.*;
public class JSONObject {
  public static final Object NULL=new Object(){ public String toString(){return "null";} };
  final LinkedHashMap<String,Object> m=new LinkedHashMap<>();
  public JSONObject(){}
  public JSONObject(String s) throws JSONException { Object v=new P(s).val(); if(!(v instanceof JSONObject)) throw new JSONException("not object"); m.putAll(((JSONObject)v).m); }
  public JSONObject put(String k,Object v) throws JSONException { m.put(k,v); return this; }
  public JSONObject put(String k,double v) throws JSONException { m.put(k,v); return this; }
  public JSONObject put(String k,long v) throws JSONException { m.put(k,v); return this; }
  public JSONObject put(String k,int v) throws JSONException { m.put(k,(long)v); return this; }
  public JSONObject put(String k,boolean v) throws JSONException { m.put(k,v); return this; }
  public Object remove(String k){ return m.remove(k); }
  public boolean has(String k){ return m.containsKey(k); }
  public Object opt(String k){ return m.get(k); }
  public String optString(String k){ return optString(k,""); }
  public String optString(String k,String d){ Object v=m.get(k); return v==null||v==NULL?d:v.toString(); }
  public String getString(String k) throws JSONException { Object v=m.get(k); if(v==null) throw new JSONException("no "+k); return v.toString(); }
  public long optLong(String k){ Object v=m.get(k); return v instanceof Number?((Number)v).longValue():0L; }
  public double optDouble(String k){ Object v=m.get(k); return v instanceof Number?((Number)v).doubleValue():Double.NaN; }
  public boolean optBoolean(String k){ Object v=m.get(k); return Boolean.TRUE.equals(v); }
  public JSONObject optJSONObject(String k){ Object v=m.get(k); return v instanceof JSONObject?(JSONObject)v:null; }
  public String toString(){ StringBuilder b=new StringBuilder("{"); boolean f=true; for(Map.Entry<String,Object> e:m.entrySet()){ if(!f)b.append(','); f=false; b.append(P.q(e.getKey())).append(':').append(P.w(e.getValue())); } return b.append('}').toString(); }
}
