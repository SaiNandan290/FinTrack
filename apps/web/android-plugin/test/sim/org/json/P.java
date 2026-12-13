// Test stand-in (minimal working org.json for the phone-pin simulation). Not shipped in the app.
package org.json;
import java.util.*;
final class P {
  final String s; int i;
  P(String s){this.s=s;}
  void ws(){ while(i<s.length()&&Character.isWhitespace(s.charAt(i))) i++; }
  Object val() throws JSONException {
    ws(); char c=s.charAt(i);
    if(c=='{'){ i++; JSONObject o=new JSONObject(); ws(); if(s.charAt(i)=='}'){i++;return o;}
      while(true){ ws(); String k=(String)val(); ws(); i++; o.m.put(k,val()); ws(); char d=s.charAt(i++); if(d=='}')return o; } }
    if(c=='['){ i++; JSONArray a=new JSONArray(); ws(); if(s.charAt(i)==']'){i++;return a;}
      while(true){ a.l.add(val()); ws(); char d=s.charAt(i++); if(d==']')return a; } }
    if(c=='"'){ i++; StringBuilder b=new StringBuilder(); while(true){ char d=s.charAt(i++); if(d=='"')break; if(d=='\\'){ char e=s.charAt(i++); if(e=='u'){b.append((char)Integer.parseInt(s.substring(i,i+4),16)); i+=4;} else b.append(e=='n'?'\n':e=='t'?'\t':e);} else b.append(d);} return b.toString(); }
    if(s.startsWith("true",i)){i+=4;return true;} if(s.startsWith("false",i)){i+=5;return false;} if(s.startsWith("null",i)){i+=4;return JSONObject.NULL;}
    int st=i; while(i<s.length()&&"+-0123456789.eE".indexOf(s.charAt(i))>=0) i++; String n=s.substring(st,i);
    if(n.isEmpty()) throw new JSONException("bad json at "+st);
    return n.contains(".")||n.contains("e")||n.contains("E")?(Object)Double.parseDouble(n):(Object)Long.parseLong(n);
  }
  static String q(String v){ StringBuilder b=new StringBuilder("\""); for(char c:v.toCharArray()){ if(c=='"'||c=='\\')b.append('\\').append(c); else if(c<0x20)b.append(String.format("\\u%04x",(int)c)); else b.append(c);} return b.append('"').toString(); }
  static String w(Object v){ if(v==null||v==JSONObject.NULL)return "null"; if(v instanceof String)return q((String)v); return v.toString(); }
}
