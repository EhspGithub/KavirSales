package ir.kavirsales;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.webkit.*;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.*;
import org.json.*;

public class Main extends Activity {
    FrameLayout pages;
    LinearLayout root;
    EditText time,minutes;
    ArrayList<Order> orders=new ArrayList<>();
    String login,script;
    long nextRefresh;
    String asset(String name)throws Exception{
        try(Scanner input=new Scanner(getAssets().open(name),"UTF-8")){
            return "("+input.useDelimiter("\\A").next().trim().replaceFirst(";$","")+")";
        }
    }
    Button button(LinearLayout bar,String text,View.OnClickListener action){
        Button b=new Button(this);
        b.setTextSize(13);b.setText(text);b.setOnClickListener(action);
        bar.addView(b,new LinearLayout.LayoutParams(0,-2,1));
        return b;
    }
    EditText field(LinearLayout bar,String hint,String value){
        EditText e=new EditText(this);
        e.setSingleLine();e.setTextSize(15);e.setSaveEnabled(false);
        e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        e.setHint(hint);e.setText(value);
        if(bar.getOrientation()==LinearLayout.HORIZONTAL)bar.addView(e,new LinearLayout.LayoutParams(0,-2,1));
        else bar.addView(e);
        return e;
    }
    void message(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    protected void onCreate(Bundle bundle){
        super.onCreate(bundle);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        try{login=asset("login.js");script=asset("watch.js");}
        catch(Exception e){message("خطای بارگذاری");finish();return;}
        root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        root.setFitsSystemWindows(true);root.setPadding(16,16,16,16);
        TextView heading=new TextView(this);
        heading.setText("کویر   •   زمان تهران (خالی برای شروع فوری)   •   مدت به دقیقه");
        root.addView(heading);
        LinearLayout bar=new LinearLayout(this);
        time=field(bar,"HH:mm","");
        minutes=field(bar,"دقیقه","15");
        button(bar,"شروع همه",v->startOrders(orders));
        button(bar,"توقف",v->{for(Order o:orders)if(o.armed)o.stop("متوقف شد");});
        root.addView(bar);
        pages=new FrameLayout(this);
        boolean multi=WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE);
        for(int i=1;i<=(multi?2:1);i++)orders.add(new Order(i,multi));
        if(!multi)message("برای دو حساب، Android System WebView را به‌روز کنید");
        root.addView(pages,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);
        orders.get(0).show();
    }
    String digits(String value){
        StringBuilder out=new StringBuilder();
        for(char c:value.trim().toCharArray())out.append(Character.isDigit(c)?Character.forDigit(Character.digit(c,10),10):c);
        return out.toString();
    }
    void startOrders(List<Order> selected){
        try{
            int count=Integer.parseInt(digits(minutes.getText().toString()));
            if(count<1||count>1440)throw new Exception();
            String t=digits(time.getText().toString());
            long now=System.currentTimeMillis();
            Calendar c=Calendar.getInstance(TimeZone.getTimeZone("Asia/Tehran"));
            if(!t.isEmpty()){
                if(!t.matches("([01][0-9]|2[0-3]):[0-5][0-9]"))throw new Exception();
                c.set(Calendar.HOUR_OF_DAY,Integer.parseInt(t.substring(0,2)));
                c.set(Calendar.MINUTE,Integer.parseInt(t.substring(3)));
                c.set(Calendar.SECOND,0);c.set(Calendar.MILLISECOND,0);
                if(c.getTimeInMillis()+60000<=now)c.add(Calendar.DATE,1);
            }
            long start=Math.max(now,c.getTimeInMillis());
            String names="";
            ArrayList<Order> batch=new ArrayList<>();
            for(Order o:selected)if(!o.armed&&!o.user.isEmpty()&&!o.locked()){
                batch.add(o);names+="\n"+o.summary();
            }
            if(batch.isEmpty()){message("ابتدا حساب را تنظیم و قفل قبلی را بررسی کنید");return;}
            new AlertDialog.Builder(this).setMessage("ورود و افزودن مجاز به سبد با تعداد پیش‌فرض فروشگاه؟ پرداخت دستی است. برنامه را باز نگه دارید."+names)
            .setPositiveButton("شروع",(d,i)->{for(Order o:batch)o.begin(start,start+count*60000L);})
            .setNegativeButton("انصراف",null).show();
        }catch(Exception e){message("زمان مثل ۱۴:۳۰ و مدت از ۱ تا ۱۴۴۰ دقیقه");}
    }
    protected void onPause(){
        for(Order o:orders)if(o.armed)o.stop("خروج از برنامه، پایش متوقف شد");
        super.onPause();
    }
    class Order {
        WebView web;
        TextView status;
        SharedPreferences prefs;
        String user="",code="",name="",model="",size="",args;
        JSONArray done;
        int generation,slot;
        boolean armed,waiting,sawLock,loading,prepared,started;
        long start,end;
        final String listing="https://kavirtire.ir/esale/products";
        Order(int index,boolean multi){
            slot=index;
            prefs=getSharedPreferences("order"+slot,MODE_PRIVATE);
            name=prefs.getString("name","");model=prefs.getString("model","");size=prefs.getString("size","");
            LinearLayout row=new LinearLayout(Main.this);
            button(row,"حساب "+index,v->edit());
            button(row,"نمایش",v->show());
            button(row,"شروع",v->startOrders(Collections.singletonList(this)));
            button(row,"توقف",v->{if(armed)stop("متوقف شد");else if(locked())unlock();});
            root.addView(row);
            status=new TextView(Main.this);root.addView(status);
            web=new WebView(Main.this);
            if(multi)WebViewCompat.setProfile(web,"order"+slot);
            pages.addView(web);
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.getSettings().setAllowFileAccess(false);
            web.getSettings().setAllowContentAccess(false);
            web.setWebViewClient(new WebViewClient(){
                public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return !"https".equals(r.getUrl().getScheme());}
                public void onPageStarted(WebView w,String url,android.graphics.Bitmap icon){
                    loading=true;
                    if(armed&&prepared&&!listing.equals(url))stop("صفحه تغییر کرد. سبد را بررسی کنید");
                }
                public void onPageFinished(WebView w,String url){loading=false;}
                public void onReceivedHttpError(WebView w,WebResourceRequest r,WebResourceResponse response){
                    if(armed&&response.getStatusCode()==429)for(Order o:orders)if(o.armed)o.stop("محدودیت درخواست");
                }
            });
            stop(locked()?"قفل سبد • برای بررسی توقف را بزنید":"برای تنظیم، حساب را لمس کنید");
        }
        String summary(){return name+"  "+model+"  "+size;}
        boolean locked(){return prefs.getBoolean("lock",false);}
        void unlock(){
            new AlertDialog.Builder(Main.this).setMessage("سبد قبلی را بررسی کردید و اقدام مجدد مجاز است؟")
            .setPositiveButton("رفع قفل",(d,i)->{prefs.edit().remove("lock").commit();stop("قفل برداشته شد");})
            .setNegativeButton("انصراف",null).show();
        }
        void show(){for(Order o:orders)o.web.setVisibility(o==this?View.VISIBLE:View.INVISIBLE);}
        void edit(){
            if(armed){message("ابتدا پایش را متوقف کنید");return;}
            if(locked()){unlock();return;}
            LinearLayout box=new LinearLayout(Main.this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(32,8,32,8);
            EditText n=field(box,"نام و نام خانوادگی",name),u=field(box,"کد ملی",user),p=field(box,"کد روزانه • در حافظه",""),m=field(box,"کد گل مثل KB77",model),s=field(box,"سایز مثل 205/60R15",size);
            p.setInputType(129);
            ScrollView scroll=new ScrollView(Main.this);scroll.addView(box);
            new AlertDialog.Builder(Main.this).setTitle("حساب "+slot).setView(scroll).setNegativeButton("انصراف",null)
            .setPositiveButton("ذخیره",(d,k)->{
                String id=digits(u.getText().toString()),flower=digits(m.getText().toString()).toUpperCase(Locale.US),tire=digits(s.getText().toString()).toUpperCase(Locale.US);
                if(!id.matches("[0-9]{10}")||!flower.matches("KB[0-9]+[A-Z]?")||!tire.matches("[0-9]{3}/[0-9]{2}R[0-9]{2}")||n.getText().toString().trim().isEmpty()){message("اطلاعات نامعتبر است");return;}
                for(Order o:orders)if(o!=this&&id.equals(o.user)){message("حساب تکراری");return;}
                name=n.getText().toString().trim();model=flower;size=tire;user=id;code=digits(p.getText().toString());
                prefs.edit().putString("name",name).putString("model",model).putString("size",size).apply();
                status.setText(summary()+" • آماده");
            }).show();
        }
        void stop(String text){
            generation++;armed=false;code="";
            status.setText(summary()+" • "+text);
            root.setKeepScreenOn(orders.stream().anyMatch(o->o.armed));
        }
        void begin(long from,long to){
            if(armed||locked())return;
            start=from;end=to;armed=true;prepared=false;started=false;
            done=new JSONArray();
            args="("+JSONObject.quote(model)+","+JSONObject.quote(size)+",";
            root.setKeepScreenOn(true);status.setText(summary()+" • در صف ورود");
            prepare(++generation);
        }
        void prepare(int id){
            if(!armed||generation!=id)return;
            long now=System.currentTimeMillis();
            if(now>=end){stop("پایان پایش");return;}
            if(now<start-120000||loading){web.postDelayed(()->prepare(id),500);return;}
            if(!started){
                started=true;loading=true;
                web.loadUrl("https://kavirtire.ir/esale/login");
                web.postDelayed(()->prepare(id),300);return;
            }
            String url=web.getUrl();
            if(url==null||!url.startsWith("https://kavirtire.ir/esale")){stop("صفحه ورود را بررسی کنید");return;}
            boolean verify=url.split("[?#]")[0].equals("https://kavirtire.ir/esale/verification");
            String input="({user:"+JSONObject.quote(user)+",pass:"+JSONObject.quote(verify?code:"")+",done:"+done+"})";
            if(verify)code="";
            web.evaluateJavascript(login+input,raw->{
                if(!armed||generation!=id)return;
                String value=raw==null?"":raw.replace("\"","");
                if(value.equals("ready")){
                    prepared=true;code="";status.setText(summary()+" • آماده پایش");step(id,"check");return;
                }
                if(value.matches("wrong|identity|basket|outside")){stop("هویت یا سبد حساب را بررسی کنید");return;}
                if(value.matches("user|password|navigate.*")){done.put(value);status.setText(summary()+" • در حال ورود");}
                else if(value.equals("manual")||value.equals("wait"))status.setText(summary()+" • اگر ورود کامل نشد، نمایش را بزنید");
                web.postDelayed(()->prepare(id),300);
            });
        }
    void step(int id,String mode){
        if(!armed||generation!=id)return;
        long now=System.currentTimeMillis();
        if(now>=end){stop("پایان پایش");return;}
        if(!listing.equals(web.getUrl())){stop("صفحه انتخاب محصول را باز کنید");return;}
        if(now<start&&!mode.equals("check")){
            web.postDelayed(()->step(id,"poll"),Math.min(1000,start-now));return;
        }
        web.evaluateJavascript(script+args+JSONObject.quote(mode)+")",raw->{
            if(!armed||generation!=id)return;
            String value=raw==null?"":raw.replace("\"","");
            switch(value){
                case "ok": status.setText(summary()+" • آماده پایش");break;
                case "ready":
                    if(!prefs.edit().putBoolean("lock",true).commit()){stop("خطای ذخیره قفل");return;}
                    step(id,"buy");return;
                case "sent":show();stop("اقدام انجام شد. سبد و تعداد را دستی بررسی کنید");return;
                case "refresh":waiting=true;sawLock=false;status.setText("بروزرسانی ارسال شد");break;
                case "wait":sawLock=true;status.setText("انتظار برای فعال شدن دکمه سایت");break;
                case "open":
                    if((!waiting||sawLock)&&System.currentTimeMillis()>=nextRefresh){nextRefresh=System.currentTimeMillis()+1000;step(id,"refresh");return;}
                    status.setText("پایش صفحه • انتظار برای قفل سایت");break;
                default:stop("تطبیق ممکن نیست. صفحه، مدل و سبد را بررسی کنید");return;
            }
            web.postDelayed(()->step(id,"poll"),100);
        });
    }

    }
}
