package ir.kavirsales;

import android.content.Intent;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.*;
import androidx.webkit.WebViewCompat;
import java.io.*;
import java.util.*;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

final class Dashboard {
    private static final String ORIGIN="https://appassets.androidplatform.net";
    private static final String ALIAS="kavirsales.login";
    private static SecretKey key() throws Exception {
        KeyStore keys=KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if(keys.containsAlias(ALIAS))return (SecretKey)keys.getKey(ALIAS,null);
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    static String encrypt(String value)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key());
        return Base64.encodeToString(c.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(c.doFinal(value.getBytes("UTF-8")),Base64.NO_WRAP);
    }
    static String decrypt(String encoded)throws Exception{
        if(encoded.isEmpty())return "";
        String[] parts=encoded.split("[.]");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
        return new String(c.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),"UTF-8");
    }

    static void attach(Main activity){
        WebView view=activity.dashboard;
        WebSettings settings=view.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        view.setImportantForAutofill(WebView.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        view.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest request){return true;}
            public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest request){
                Uri uri=request.getUrl();
                String file=uri.getLastPathSegment();
                if(file!=null&&uri.toString().equals(ORIGIN+"/"+file)&&file.matches("kavir[.]png|index[.]html|ui[.](css|js)|[a-zA-Z0-9._-]+[.]woff2?")){
                    String mime=file.equals("kavir.png")?"image/png":file.endsWith(".js")?"application/javascript":file.endsWith(".css")?"text/css":
                        file.endsWith(".html")?"text/html":file.endsWith(".woff2")?"font/woff2":"font/woff";
                    try{return new WebResourceResponse(mime,mime.startsWith("font/")?null:"UTF-8",activity.getAssets().open("dashboard/"+file));}
                    catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
        });
        view.setWebChromeClient(new WebChromeClient(){
            public boolean onShowFileChooser(WebView w,android.webkit.ValueCallback<Uri[]> cb,FileChooserParams params){
                for(Main.Order o:activity.orders)if(o.armed){activity.message("ابتدا پایش را متوقف کنید");cb.onReceiveValue(null);return true;}
                if(activity.picker!=null)activity.picker.onReceiveValue(null);
                activity.picker=cb;
                try{activity.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),42);}
                catch(Exception e){activity.picker=null;cb.onReceiveValue(null);}
                return true;
            }
        });
        // Only the packaged dashboard receives the bridge. Store WebViews have no native API.
        WebViewCompat.addWebMessageListener(view,"KavirMobile",Collections.singleton(ORIGIN),(w,msg,origin,main,proxy)->{
            if(!main||!"https".equals(origin.getScheme())||!"appassets.androidplatform.net".equals(origin.getHost()))return;
            try{
                JSONObject call=new JSONObject(msg.getData());
                if(call.getString("action").startsWith("tg")){
 final String action=call.getString("action");
 final JSONObject input=call.getJSONObject("input");
 final int id=call.getInt("id");
 activity.telegram.queue.execute(()->{
   JSONObject data;
   try{data=activity.telegram.settings(action,input);}
   catch(Exception failure){data=new JSONObject();try{data.put("error","اتصال تلگرام انجام نشد. توکن و شبکه را بررسی کنید.");}catch(JSONException ignored){}}
   final JSONObject result=data;
   activity.runOnUiThread(()->{
      if(activity.isDestroyed())return;
      try{proxy.postMessage(new JSONObject().put("id",id).put("result",result).toString());}catch(JSONException ignored){}
   });
 });return;
}
JSONObject result;
                try{result=activity.command(call.getString("action"),call.getJSONObject("input"));}
                catch(Exception ex){result=activity.reply("اجرای درخواست ممکن نشد. مشخصات و نسخه WebView را بررسی کنید.");}
                proxy.postMessage(new JSONObject().put("id",call.getInt("id")).put("result",result).toString());
            }catch(JSONException ignored){}
        });
        view.loadUrl(ORIGIN+"/index.html");
    }
}
