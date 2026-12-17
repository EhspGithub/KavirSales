package ir.kavirsales;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.webkit.*;
import java.util.*;
import org.json.JSONObject;

public class Main extends Activity {
    WebView web;
    EditText model,size;
    TextView status;
    Button toggle;
    SharedPreferences prefs;
    String script,args;
    int generation;
    boolean armed,waiting,sawLock;
    long start;
    final String listing="https://kavirtire.ir/esale/products";
    void stop(String text){
        generation++;
        armed=false;
        web.setKeepScreenOn(false);
        status.setText(text);
        toggle.setText(prefs.getBoolean("lock",false)?"بررسی قفل":"فعال‌سازی");
        model.setEnabled(true);
        size.setEnabled(true);
    }
    protected void onCreate(Bundle bundle){
        super.onCreate(bundle);
        prefs=getPreferences(MODE_PRIVATE);
        try(Scanner input=new Scanner(getAssets().open("watch.js"),"UTF-8")){
            script=input.useDelimiter("\\A").next().trim().replaceFirst(";$","");
        }catch(Exception e){finish();return;}
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        root.setFitsSystemWindows(true);
        root.setPadding(16,16,16,16);
        LinearLayout bar=new LinearLayout(this);
        model=field(bar,"KB77","model");
        size=field(bar,"205/60R15","size");
        toggle=new Button(this);
        toggle.setOnClickListener(v->toggle());
        bar.addView(toggle);
        root.addView(bar);
        status=new TextView(this);
        status.setPadding(8,12,8,12);
        root.addView(status);
        web=new WebView(this);
        root.addView(web,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
                return !"https".equals(r.getUrl().getScheme());
            }
            public void onPageStarted(WebView w,String url,android.graphics.Bitmap icon){
                if(armed)stop("صفحه تغییر کرد. پایش متوقف شد.");
            }
            public void onReceivedHttpError(WebView w,WebResourceRequest r,WebResourceResponse response){
                if(armed&&response.getStatusCode()==429)stop("محدودیت درخواست فروشگاه");
            }
        });
        stop(prefs.getBoolean("lock",false)?"پیش از اقدام مجدد سبد را بررسی کنید":"وارد شوید و فهرست خرید را باز کنید. ساعت ۸ تهران");
        web.loadUrl("https://kavirtire.ir/esale");
    }
    EditText field(LinearLayout bar,String hint,String key){
        EditText e=new EditText(this);
        e.setSingleLine();
        e.setTextSize(15);
        e.setHint(hint);
        e.setText(prefs.getString(key,""));
        bar.addView(e,new LinearLayout.LayoutParams(0,-2,key.equals("model")?2:3));
        return e;
    }
    void toggle(){
        if(armed){stop("متوقف شد");return;}
        if(prefs.getBoolean("lock",false)){
            new AlertDialog.Builder(this).setMessage("سبد را بررسی کردید و اقدام مجدد مجاز است؟")
                .setPositiveButton("رفع قفل",(d,i)->{prefs.edit().remove("lock").commit();stop("قفل برداشته شد");})
                .setNegativeButton("انصراف",null).show();
            return;
        }
        String m=model.getText().toString().trim().toUpperCase(Locale.US);
        String s=size.getText().toString().trim().toUpperCase(Locale.US);
        if(!m.matches("KB[0-9]+[A-Z]?")||!s.matches("[0-9]{3}/[0-9]{2}R[0-9]{2}")){
            stop("کد گل و سایز را با ارقام انگلیسی وارد کنید");return;
        }
        new AlertDialog.Builder(this).setMessage(m+"   "+s+"\nپایش مجاز از ۸ تا ۸:۰۵ تهران و یک اقدام با تعداد پیش‌فرض سایت؟ پرداخت دستی است.")
          .setNegativeButton("انصراف",null).setPositiveButton("تأیید",(d,i)->{
            prefs.edit().putString("model",m).putString("size",s).apply();
            args="("+JSONObject.quote(m)+","+JSONObject.quote(s)+",";
            Calendar c=Calendar.getInstance(TimeZone.getTimeZone("Asia/Tehran"));
            c.set(Calendar.HOUR_OF_DAY,8);c.set(Calendar.MINUTE,0);c.set(Calendar.SECOND,0);c.set(Calendar.MILLISECOND,0);
            if(System.currentTimeMillis()>=c.getTimeInMillis()+300000)c.add(Calendar.DATE,1);
            start=c.getTimeInMillis();
            armed=true;
            toggle.setText("توقف");model.setEnabled(false);size.setEnabled(false);
            web.setKeepScreenOn(true);
            step(++generation,"check");
          }).show();
    }
    void step(int id,String mode){
        if(!armed||generation!=id)return;
        long now=System.currentTimeMillis();
        if(now>=start+300000){stop("پایان پایش");return;}
        if(!listing.equals(web.getUrl())){stop("صفحه انتخاب محصول را باز کنید");return;}
        if(now<start&&!mode.equals("check")){
            web.postDelayed(()->step(id,"poll"),Math.min(1000,start-now));return;
        }
        web.evaluateJavascript(script+args+JSONObject.quote(mode)+")",raw->{
            if(!armed||generation!=id)return;
            String value=raw==null?"":raw.replace("\"","");
            switch(value){
                case "ok": status.setText("آماده ساعت ۸ تهران • برنامه را باز نگه دارید");break;
                case "ready":
                    if(!prefs.edit().putBoolean("lock",true).commit()){stop("خطای ذخیره قفل");return;}
                    step(id,"buy");return;
                case "sent":stop("اقدام انجام شد. سبد و تعداد را دستی بررسی کنید");return;
                case "refresh":waiting=true;sawLock=false;status.setText("بروزرسانی ارسال شد");break;
                case "wait":sawLock=true;status.setText("انتظار برای فعال شدن دکمه سایت");break;
                case "open":
                    if(!waiting||sawLock){step(id,"refresh");return;}
                    status.setText("پایش صفحه • انتظار برای قفل سایت");break;
                default:stop("تطبیق ممکن نیست. صفحه، مدل و سبد را بررسی کنید");return;
            }
            web.postDelayed(()->step(id,"poll"),100);
        });
    }
    protected void onPause(){if(armed)stop("خروج از برنامه، پایش متوقف شد");super.onPause();}
    public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
}
