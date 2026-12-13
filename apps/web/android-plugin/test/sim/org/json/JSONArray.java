package org.json;
import java.util.*;
public class JSONArray {
  final ArrayList<Object> l=new ArrayList<>();
  public JSONArray(){}
  public JSONArray(String s) throws JSONException { Object v=new P(s).val(); if(!(v instanceof JSONArray)) throw new JSONException("not array"); l.addAll(((JSONArray)v).l); }
  public JSONArray(java.util.Collection<?> c){ l.addAll(c); }
  public int length(){ return l.size(); }
  public Object opt(int i){ return i>=0&&i<l.size()?l.get(i):null; }
  public JSONObject optJSONObject(int i){ Object v=opt(i); return v instanceof JSONObject?(JSONObject)v:null; }
  public JSONObject getJSONObject(int i) throws JSONException { JSONObject o=optJSONObject(i); if(o==null) throw new JSONException("no object"); return o; }
  public String optString(int i){ return optString(i,""); }
  public String optString(int i,String d){ Object v=opt(i); return v==null?d:v.toString(); }
  public String getString(int i) throws JSONException { return String.valueOf(opt(i)); }
  public JSONArray put(Object o){ l.add(o); return this; }
  public String toString(){ StringBuilder b=new StringBuilder("["); for(int i=0;i<l.size();i++){ if(i>0)b.append(','); b.append(P.w(l.get(i))); } return b.append(']').toString(); }
}
