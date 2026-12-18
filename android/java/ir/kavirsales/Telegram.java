package ir.kavirsales;

import android.content.SharedPreferences;
import android.os.SystemClock;
import org.json.*;
import java.util.UUID;
import java.net.URL;
import java.io.*;
import javax.net.ssl.HttpsURLConnection;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

// Only the local dashboard can pair a recipient. Never give the shop WebView the token.
final class Telegram {
    final ExecutorService queue=Executors.newSingleThreadExecutor();
    private String nonce="",token="";
    private long expires;
    private JSONObject candidate;
    private SharedPreferences prefs;
    void init(Main app){prefs=app.getSharedPreferences("telegram",0);}
    private int pendingSlot=-1;
    private String slotKey(int i){return i==0?"recipient":"recipient"+i;}
    private JSONObject saved(int i) throws Exception {
        String data=prefs.getString(slotKey(i),"");
        return data.isEmpty()?new JSONObject():new JSONObject(Dashboard.decrypt(data));
    }
    private void save(int i,JSONObject r)throws Exception{
        if(!prefs.edit().putString(slotKey(i),Dashboard.encrypt(r.toString())).commit())throw new IOException();
    }
    private static Object request(String key,String method,JSONObject body)throws Exception{
        if(!key.matches("[0-9]{5,16}:[a-zA-Z0-9_-]{25,80}"))throw new IOException();
        HttpsURLConnection c=(HttpsURLConnection)new URL("https://api.telegram.org/bot"+key+"/"+method).openConnection();
        try{
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(8500);
            c.setRequestMethod("POST");
            c.setRequestProperty("Content-Type","application/json");
            c.setDoOutput(true);
            try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes("UTF-8"));}
            if(c.getResponseCode()!=200)throw new IOException();
            try(BufferedReader in=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
                StringBuilder data=new StringBuilder();
                String line;
                while((line=in.readLine())!=null){data.append(line);if(data.length()>2000000)throw new IOException();}
                JSONObject response=new JSONObject(data.toString());
                if(!response.getBoolean("ok"))throw new IOException();
                return response.get("result");
            }
        }finally{c.disconnect();}
    }
    void clear(){token=nonce="";candidate=null;expires=0;}
    JSONObject settings(String action,JSONObject x)throws Exception{
        JSONObject out=new JSONObject();
        int slot=x.optInt("slot",0);
        if(slot<0||slot>2)throw new IOException();
        if(action.equals("tgList"))return out.put("labels",labels());
        if(action.equals("tgOff")){
            clear();
            if(!prefs.edit().remove(slotKey(slot)).commit())throw new IOException();
            return out;
        }
        JSONObject r=saved(slot);
        if(action.equals("tgMode")){
            if(!r.has("id")||!r.getString("label").equals(x.getString("label")))throw new IOException();
            save(slot,r.put("auto",x.getBoolean("auto")));
        }else if(action.equals("tgStart")&&!r.has("id")){
            clear();
            String key=x.getString("token").trim();
            JSONObject bot=(JSONObject)request(key,"getMe",new JSONObject());
            String username=bot.getString("username");
            if(!bot.getBoolean("is_bot")||!username.matches("[a-zA-Z0-9_]{5,32}"))throw new IOException();
            pendingSlot=slot;token=key;nonce=UUID.randomUUID().toString().replace("-","");
            expires=SystemClock.elapsedRealtime()+600000;
            return out.put("nonce",nonce).put("url","https://t.me/"+username+"?start="+nonce);
        }else if(!action.equals("tgStatus")){
            if(pendingSlot!=slot||r.has("id")||SystemClock.elapsedRealtime()>=expires||!nonce.equals(x.getString("nonce")))
                return out.put("error","اتصال معتبر نیست. دوباره لینک بسازید.");
            if(action.equals("tgCheck")){
                JSONArray list=(JSONArray)request(token,"getUpdates",new JSONObject().put("timeout",0).put("limit",100));
                for(int i=0;i<list.length();i++){
                    JSONObject m=list.getJSONObject(i).optJSONObject("message");
                    if(m==null||!("/start "+nonce).equals(m.optString("text")))continue;
                    JSONObject chat=m.getJSONObject("chat"),from=m.getJSONObject("from");
                    long id=chat.getLong("id");
                    if(!"private".equals(chat.getString("type"))||id<=0||from.getLong("id")!=id||from.optBoolean("is_bot"))continue;
                    String label="@"+chat.optString("username","Telegram")+" ("+id+")";
                    candidate=new JSONObject().put("label",label).put("id",id).put("token",token);
                    return out.put("candidate",label);
                }
                return out.put("error","گیرنده باید لینک را باز کند و Start را بزند.");
            }
            if(!action.equals("tgConfirm")||candidate==null||!candidate.getString("label").equals(x.getString("candidate")))throw new IOException();
            for(int i=0;i<3;i++){
              JSONObject prior=saved(i);
              if(prior.optLong("id")==candidate.getLong("id")||token.equals(prior.optString("token")))
                return out.put("error","این گیرنده یا توکن قبلاً متصل شده است.");
            }
            r=candidate.put("auto",true);save(slot,r);clear();
        }
        return out.put("label",r.optString("label")).put("auto",r.optBoolean("auto"));
    }
    JSONArray labels()throws Exception{
        JSONArray a=new JSONArray();
        for(int i=0;i<3;i++)a.put(saved(i).optString("label",""));
        return a;
    }
    String send(String link,String name,String size,int qty,boolean manual,java.util.Set<Long> confirmed,JSONArray expected,long expiry)throws Exception{
        if(expected!=null&&!expected.toString().equals(labels().toString()))return "تلگرام • گیرنده تغییر کرد";
        String failures="";
        int total=0,ok=0;
        for(int i=0;i<3;i++){
            JSONObject r=saved(i);
            if(!r.has("id"))continue;
            total++;
            long id=r.getLong("id");
            if(!confirmed.contains(id)&&(manual||r.optBoolean("auto"))){
                try{
                    if(SystemClock.elapsedRealtime()>=expiry)throw new IOException();
                    sendOne(r,link,name,size,qty,manual);
                    confirmed.add(id);
                }catch(Exception ex){failures+=" "+(i+1);}
            }
            if(confirmed.contains(id))ok++;
        }
        if(!failures.isEmpty())return "تلگرام • ارسال تأیید نشد برای مقصد"+failures+" • پیام‌ها را بررسی کنید";
        if(total==0)return "تلگرام • گیرنده تنظیم نشده";
        return total==ok?"تلگرام • لینک ارسال شد":"تلگرام • آماده ارسال دستی";
    }
    private String sendOne(JSONObject r,String link,String name,String size,int qty,boolean manual)throws Exception{
        if(!r.has("id"))return "تلگرام • گیرنده تنظیم نشده";
        if(!manual&&!r.optBoolean("auto"))return "تلگرام • آماده ارسال دستی";
        if(!Gateway.shareable(link)||qty<=0)throw new IOException();
        long id=r.getLong("id");
        String text="نام سفارش‌دهنده: "+name+"\nتعداد: "+qty+" حلقه\nسایز: "+size+"\nلینک پرداخت\n"+link;
        JSONObject m=(JSONObject)request(r.getString("token"),"sendMessage",new JSONObject()
            .put("chat_id",id).put("text",text).put("protect_content",true)
            .put("link_preview_options",new JSONObject().put("is_disabled",true)));
        if(m.getJSONObject("chat").getLong("id")!=id||!m.has("message_id"))throw new IOException();
        return "تلگرام • لینک ارسال شد";
    }
}