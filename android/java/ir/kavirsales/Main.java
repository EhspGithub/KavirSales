package ir.kavirsales;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.webkit.*;
import android.net.Uri;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.*;
import org.json.*;

public class Main extends Activity {
    LinearLayout root,shop;
    FrameLayout pages;
    WebView dashboard;
    TextView title;
    ValueCallback<Uri[]> picker;
    boolean multi;
    final ArrayList<Order> orders=new ArrayList<>();
    final ArrayList<JSONObject> logs=new ArrayList<>();
    String login,script,cart,outcome,gatewayScript;
final Telegram telegram=new Telegram();
@Override protected void onDestroy(){
    for(Order o:orders)o.gateway.reset();
    telegram.queue.shutdownNow();
    super.onDestroy();
}
    long nextRefresh;
    static boolean at(String url,String expected){return url!=null&&url.split("[?#]",2)[0].replaceFirst("/$","").equals(expected);}
    static long watchDelay(long now,long start) {
        return Math.max(0,start-10000L-now);
    }
    static boolean canRefresh(long now,long start,long end) {
        return now>=start && now<end;
    }
    SharedPreferences registry;
    boolean clearing;
    String asset(String name)throws Exception{
        try(Scanner input=new Scanner(getAssets().open(name),"UTF-8")){
            return "("+input.useDelimiter("\\A").next().trim().replaceFirst(";$","")+")";
        }
    }
    void message(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    protected void onCreate(Bundle bundle){
        super.onCreate(bundle);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        telegram.init(this);try{gatewayScript=asset("gateway.js");login=asset("login.js");script=asset("watch.js");cart=asset("cart.js");outcome=asset("outcome.js");}
        catch(Exception e){message("خطای بارگذاری");finish();return;}
        root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(0xfff3f6f7);
        dashboard=new WebView(this);
        root.addView(dashboard,new LinearLayout.LayoutParams(-1,0,1));
        shop=new LinearLayout(this);
        shop.setOrientation(LinearLayout.VERTICAL);
        LinearLayout bar=new LinearLayout(this);
        Button back=new Button(this);
        back.setText("بازگشت به داشبورد");
        back.setOnClickListener(v->home());
        bar.addView(back);
        title=new TextView(this);
        title.setTextColor(0xff006857);
        title.setMaxLines(2);
        bar.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        shop.addView(bar);
        pages=new FrameLayout(this);
        shop.addView(pages,new LinearLayout.LayoutParams(-1,0,1));
        root.addView(shop,new LinearLayout.LayoutParams(-1,0,1));
        home();
        setContentView(root);
        multi=WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE);
        registry=getSharedPreferences("registry",MODE_PRIVATE);
        for(int i=1;i<=registry.getInt("last",2);i++)
            if(!getSharedPreferences("order"+i,MODE_PRIVATE).getString("name","").isEmpty())orders.add(new Order(i));
        if(!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)){
            new AlertDialog.Builder(this).setMessage("برای نمایش داشبورد، Android System WebView را به‌روز کنید.").setPositiveButton("بستن",(d,i)->finish()).show();return;
        }
        Dashboard.attach(this);
    }
    void home(){shop.setVisibility(View.GONE);dashboard.setVisibility(View.VISIBLE);}
    @Override public void onBackPressed(){
        if(shop.getVisibility()==View.VISIBLE)home();
        else super.onBackPressed();
    }
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==42&&picker!=null){
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));picker=null;
        }
    }
    String digits(String value){
        StringBuilder out=new StringBuilder();
        for(char c:value.trim().toCharArray())out.append(Character.isDigit(c)?Character.forDigit(Character.digit(c,10),10):c);
        return out.toString();
    }
    JSONObject reply(String message)throws JSONException{return new JSONObject().put("error",message);}
    JSONObject command(String action,JSONObject x)throws Exception{
        JSONObject ok=new JSONObject();
        if(action.equals("state")){
            JSONArray rows=new JSONArray();
            for(Order o:orders)rows.put(o.row());
            int offset=Math.max(0,x.optInt("page"))*8;
            int first=Math.min(logs.size(),offset);
            return ok.put("jobs",rows).put("total",logs.size()).put("logs",new JSONArray(logs.subList(first,Math.min(first+8,logs.size()))));
        }
        if(action.equals("arm")){
            if(!x.optBoolean("allowed")||x.optBoolean("preview"))return reply("تأیید شروع لازم است");
            List<Order> selected=new ArrayList<>();
            JSONArray ids=x.getJSONArray("ids");
            int active=0;
            for(Order o:orders){
                if(o.armed)active++;
                for(int i=0;i<ids.length();i++)if(ids.getString(i).equals(""+o.slot)){
                    if(o.completed||o.locked()||o.armed||o.user.isEmpty())return reply("وضعیت حساب تغییر کرده است");
                    selected.add(o);break;
                }
            }
            if(selected.isEmpty()||selected.size()!=ids.length())return reply("انتخاب را بررسی کنید");
            if(selected.size()+active>(multi?2:1))return reply(multi?"در گوشی حداکثر دو حساب هم‌زمان انتخاب کنید":"این WebView فقط یک حساب هم‌زمان را پشتیبانی می‌کند");
            for(Order o:selected){o.ensureWeb();o.gateway.auto=x.optBoolean("autoGateway",true);}
            startOrders(selected,x.getInt("minutes"),x.optString("time"));
            return ok;
        }
        Order o=null;
        for(Order item:orders)if((""+item.slot).equals(x.optString("id")))o=item;
        if(action.equals("stopAll")||action.equals("stop")){
            for(Order item:orders)if(item.armed&&(action.equals("stopAll")||item==o))item.stop("متوقف شد");
            return ok;
        }
        if(o!=null&&action.equals("open")){
            o.ensureWeb();o.show();
            if(o.web.getUrl()==null&&!o.armed)o.web.loadUrl("https://kavirtire.ir/esale/login");
            return ok;
        }
        if(o!=null&&action.equals("paymentLink"))return ok.put("link",o.gateway.valid()&&Gateway.shareable(o.gateway.link)?o.gateway.link:"");
if(o!=null&&o.gateway.busy)return reply("در حال بررسی درگاه");
if(o!=null&&o.armed)return reply("ابتدا پایش را متوقف کنید");
        if(o!=null&&!o.completed&&o.locked()&&action.equals("payment")){o.gateway.start();return ok;}
if(o!=null&&action.equals("sendPayment")){
 if(!o.gateway.valid()||o.gateway.sent||!o.gateway.key.equals(x.optString("key")))return reply("لینک معتبر نیست یا قبلاً ارسال شده است");
 o.gateway.send(true,x.optJSONArray("labels"));return ok;
}
if(o!=null&&!o.completed&&!o.locked()&&action.equals("edit"))return new JSONObject().put("user",o.user).put("saved",o.hasCode());
        if(o!=null&&!o.completed&&!o.locked()&&action.equals("reveal"))return new JSONObject().put("code",o.daily());
        if(o!=null&&action.equals("completion")){
            o.completed=x.getBoolean("completed");
            o.prefs.edit().putBoolean("completed",o.completed).apply();
            if(o.completed){o.gateway.reset();o.code="";o.prefs.edit().remove("daily").remove("expires").apply();}
            o.record(o.completed?"خرید تکمیل شد • خارج از پایش":"بازگشت به فهرست حساب‌ها");
            return ok;
        }
        if(o!=null&&action.equals("delete")){
            o.dispose();orders.remove(o);
            if(!multi){
                clearing=true;
                WebStorage.getInstance().deleteAllData();
                CookieManager.getInstance().removeAllCookies(done->{CookieManager.getInstance().flush();clearing=false;});
            }
            int slot=o.slot;
            logs.removeIf(l->l.optInt("slot")==slot);
            o.prefs.edit().clear().apply();
            return ok;
        }
        if(o!=null&&o.completed)return reply("ابتدا حساب را به فهرست برگردانید");
        if(o!=null&&action.equals("reset")){
            if(!o.prefs.edit().remove("lock").remove("result").commit())return reply("خطای ذخیره");
            o.gateway.reset();o.record("قفل برداشته شد");return ok;
        }
        if(!action.equals("save")||(o==null&&!x.optString("id").isEmpty())||(o!=null&&o.locked()))return reply("حساب قابل ویرایش نیست");
        String id=digits(x.optString("user")),name=x.getString("name").trim(),group=x.optString("group").trim();
        if(id.isEmpty()&&o!=null)id=o.user;
        String size=digits(x.optString("size")).toUpperCase(Locale.US).replace(" ","");
        String model=digits(x.optString("model")).toUpperCase(Locale.US);
        int qty=x.getInt("qty");
        if(!id.matches("[0-9]{10}")||name.isEmpty()||name.length()>40||group.length()>50||model.length()>70||!size.matches("(?:[0-9]{3}/[0-9]{2}R[0-9]{2}[ZR]?|[0-9]{3}R[0-9]{2}C)")||qty<0||qty>4)return reply("نام، کد ملی، سایز و تعداد را بررسی کنید");
        for(Order item:orders)if(item!=o&&item.user.equals(id))return reply("کد ملی تکراری است");
        if(o!=null&&!o.user.isEmpty()&&!o.user.equals(id))return reply("برای تغییر کد ملی، حساب جدید بسازید");
        if(!multi&&o==null&&!orders.isEmpty())return reply("برای جداسازی حساب‌ها WebView چندپروفایلی لازم است");
        String encrypted=Dashboard.encrypt(id);
        if(o==null){
            int slot=registry.getInt("last",2)+1;
            registry.edit().putInt("last",slot).apply();
            o=new Order(slot);orders.add(o);
        }
        o.user=id;o.name=name;o.group=group;o.size=size;o.model=model;o.qty=qty;
        String daily=digits(x.optString("code"));
        if(!daily.isEmpty())o.prefs.edit().putString("daily",Dashboard.encrypt(daily)).putLong("expires",System.currentTimeMillis()+86400000L).apply();
        else if(x.optBoolean("clearCode"))o.prefs.edit().remove("daily").remove("expires").apply();
        o.prefs.edit().putString("make",x.optString("make")).putString("car",x.optString("car")).putString("login",encrypted).putString("name",name).putString("group",group).putString("size",size).putString("model",model).putInt("qty",qty).apply();
        o.record("سفارش ذخیره شد");
        return ok;
    }
    void startOrders(List<Order> selected,int count,String t){
        try{
            if(count<1||count>1440)throw new Exception();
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
            for(Order o:selected)if(!o.completed&&!o.armed&&!o.user.isEmpty()&&!o.locked()){
                batch.add(o);names+="\n"+o.summary();
            }
            if(batch.isEmpty()){message("ابتدا حساب را تنظیم و قفل قبلی را بررسی کنید");return;}
            new AlertDialog.Builder(this).setMessage("ورود و افزودن مجاز به سبد با تعداد انتخابی در محدوده مجاز؟ پرداخت دستی است. برنامه را باز نگه دارید. ورود از دو دقیقه زودتر آغاز می‌شود. پایش صفحه و امکان افزودن از ۱۰ ثانیه قبل آغاز می‌شود. به‌روزرسانی و محاسبه مدت از ساعت عرضه است."+names)
            .setPositiveButton("شروع",(d,i)->{for(Order o:batch)o.begin(start,start+count*60000L);})
            .setNegativeButton("انصراف",null).show();
        }catch(Exception e){message("زمان مثل ۱۴:۳۰ و مدت از ۱ تا ۱۴۴۰ دقیقه");}
    }
    protected void onPause(){
        for(Order o:orders){
            if(o.armed)o.stop("خروج از برنامه، پایش متوقف شد");
            if(o.gateway.busy&&o.gateway.link.isEmpty())o.gateway.fail("بررسی درگاه متوقف شد • صفحه را بررسی کنید");
        }
        super.onPause();
    }
    class Order { final Gateway gateway=new Gateway(Main.this,this);
        WebView web;
        TextView status;
        SharedPreferences prefs;
        String user="",code="",name="",model="",size="",args;
        JSONArray done;
        int generation,slot,qty,attempt;
        String target="",stock="";
        String group="",last="";
        boolean completed;
        void record(String text){
            status.setText(text);
            if(locked()&&!armed&&text.contains("سبد"))prefs.edit().putString("result",text).apply();
            try{logs.add(0,new JSONObject().put("slot",slot).put("name",name).put("msg",text).put("t",java.time.Instant.now().toString()));}
            catch(JSONException ignored){}
            if(logs.size()>500)logs.remove(500);
        }
        JSONObject row() throws JSONException{
            String phase=status.getText().toString();
            if(phase.startsWith(summary()+" • "))phase=phase.substring(summary().length()+3);
            return new JSONObject().put("id",""+slot).put("name",name).put("model",model).put("size",size).put("qty",qty)
                .put("group",group).put("completed",completed).put("phase",phase).put("stock",stock.isEmpty()?"—":stock)
                .put("armed",armed?"yes":"").put("busy",armed||gateway.busy)
.put("gatewayError",gateway.error).put("delivery",gateway.delivery)
.put("sent",gateway.sent).put("paymentKey",gateway.valid()?gateway.key:"")
.put("payment",gateway.valid()?(Gateway.shareable(gateway.link)?"link":"tab"):"").put("configured",!user.isEmpty()).put("hasCode",hasCode()).put("make",prefs.getString("make","")).put("car",prefs.getString("car",""))
                .put("last",last).put("start",start).put("end",end).put("opened",web!=null).put("online",web!=null&&at(web.getUrl(),listing))
                .put("lock",locked()?prefs.getString("result","سبد را بررسی کنید"):"");
        }
        boolean samePageCode,armed,waiting,sawLock,loading,prepared,started;
        long start,end;
        final String listing="https://kavirtire.ir/esale/products";
        Order(int index){
            slot=index;
            prefs=getSharedPreferences("order"+slot,MODE_PRIVATE);
            qty=prefs.getInt("qty",0);name=prefs.getString("name","");model=prefs.getString("model","");size=prefs.getString("size","");
            group=prefs.getString("group","");completed=prefs.getBoolean("completed",false);
            status=new TextView(Main.this);
            try{user=Dashboard.decrypt(prefs.getString("login",""));}catch(Exception e){user="";}
            status.setText(user.isEmpty()?"تکمیل مشخصات":"آماده");
        }
        void ensureWeb(){
            if(web!=null)return;
            if(clearing||(!multi&&orders.size()>1))throw new IllegalStateException();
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
                    if(armed&&prepared&&!locked()&&!at(url,listing))stop("صفحه تغییر کرد. سبد را بررسی کنید");
                }
                public void onPageFinished(WebView w,String url){loading=false;}
                public void onReceivedError(WebView w,WebResourceRequest r,WebResourceError e){
                    if(gateway.busy&&r.isForMainFrame()&&gateway.link.isEmpty())gateway.fail("خطای بارگذاری درگاه");
                }
                public void onReceivedHttpError(WebView w,WebResourceRequest r,WebResourceResponse response){
                    if(gateway.busy&&r.isForMainFrame()&&gateway.link.isEmpty())gateway.fail("خطای بارگذاری درگاه");
if(armed&&response.getStatusCode()==429)for(Order o:orders)if(o.armed)o.stop("محدودیت درخواست");
                }
            });
            web.setVisibility(View.INVISIBLE);
        }
        void dispose(){if(web!=null){pages.removeView(web);web.destroy();web=null;}}
        void show(){
            for(Order o:orders)if(o.web!=null)o.web.setVisibility(o==this?View.VISIBLE:View.INVISIBLE);
            title.setText(name);dashboard.setVisibility(View.GONE);shop.setVisibility(View.VISIBLE);
        }
        String summary(){return name+"  "+(model.isEmpty()?"همه مدل‌ها":model)+"  "+size+(qty>0?" • "+qty:"");}
        boolean hasCode(){
            if(!prefs.contains("daily"))return false;
            if(prefs.getLong("expires",0)>System.currentTimeMillis())return true;
            prefs.edit().remove("daily").remove("expires").apply();return false;
        }
        String daily(){
            try{return hasCode()?Dashboard.decrypt(prefs.getString("daily","")):"";}catch(Exception e){return "";}
        }
        boolean locked(){return prefs.getBoolean("lock",false);}
        void stop(String text){
            generation++;armed=false;code="";
            record(text);
            root.setKeepScreenOn(orders.stream().anyMatch(o->o.armed));
        }
        void begin(long from,long to){
            if(completed||armed||locked())return;
            waiting=false;sawLock=false;attempt=0;target=model;stock="";start=from;end=to;armed=true;prepared=false;started=false;
            samePageCode=false;done=new JSONArray();
            args="("+JSONObject.quote(model)+","+JSONObject.quote(size)+",";
            root.setKeepScreenOn(true);status.setText(summary()+" • در صف ورود");
            prepare(++generation);
        }
        void prepare(int id){
            if(!armed||generation!=id)return;
            long now=System.currentTimeMillis();
            if(now>=end){stop("پایان پایش");return;}
            if(now<start-120000||loading){web.postDelayed(()->prepare(id),loading?80:Math.min(500,start-120000-now));return;}
            if(!started){
                started=true;loading=true;
                web.loadUrl("https://kavirtire.ir/esale/login");
                web.postDelayed(()->prepare(id),100);return;
            }
            String url=web.getUrl();
            if(url==null||!url.startsWith("https://kavirtire.ir/esale")){stop("صفحه ورود را بررسی کنید");return;}
            boolean verify=(samePageCode&&at(url,"https://kavirtire.ir/esale/login"))||at(url,"https://kavirtire.ir/esale/verification");
            if(verify&&!done.toString().contains("password"))code=daily();
            String input="({user:"+JSONObject.quote(user)+",pass:"+JSONObject.quote(verify?code:"")+",done:"+done+"})";
            if(verify)code="";
            web.evaluateJavascript(login+input,raw->{
                if(!armed||generation!=id)return;
                String value=raw==null?"":raw.replace("\"","");
                if(value.equals("needCode"))samePageCode=true;
                if(value.equals("ready")){
                    prepared=true;code="";status.setText(summary()+" • آماده پایش");step(id,"check");return;
                }
                if(value.matches("wrong|identity|basket|outside")){stop("هویت یا سبد حساب را بررسی کنید");return;}
                if(value.matches("user|password|navigate.*")){done.put(value);status.setText(summary()+" • در حال ورود");}
                else if(value.equals("manual")||value.equals("wait"))status.setText(summary()+" • اگر ورود کامل نشد، نمایش را بزنید");
                web.postDelayed(()->prepare(id),50);
            });
        }
    void verifyCart(int id,int prev,long deadline){
        if(!armed||id!=generation)return;
        if(System.currentTimeMillis()>deadline){stop("تعداد تأیید نشد • سبد را بررسی کنید");return;}
        if(!loading&&at(web.getUrl(),listing)){
            web.evaluateJavascript(outcome+"(false)",raw->{
                if(!armed||id!=generation)return;
                boolean temporary="\"retry\"".equals(raw);
                if(temporary||"\"failed\"".equals(raw)){
                    record("افزودن ناموفق • بررسی برای تلاش "+(attempt+1));
                    web.postDelayed(()->{
                        if(!armed||id!=generation)return;
                        if(at(web.getUrl(),listing)){args="("+JSONObject.quote(model)+","+JSONObject.quote(size)+",";step(id,"retry");}
                        else verifyCart(id,prev,deadline);
                    },Math.min(10000L,(temporary?2500L:1000L)<<Math.min(4,attempt-1)));
                }else if("\"blocked\"".equals(raw))stop("سبد را دستی بررسی کنید");
                else web.postDelayed(()->verifyCart(id,prev,deadline),150);
            });return;
        }
        if(loading||!at(web.getUrl(),Gateway.CHECKOUT)){web.postDelayed(()->verifyCart(id,prev,deadline),250);return;}
        String param="({model:"+JSONObject.quote(target)+",size:"+JSONObject.quote(size)+",qty:"+qty+",previous:"+prev+"})";
        web.evaluateJavascript(cart+param,raw->{
            if(!armed||id!=generation)return;
            String value=raw==null?"":raw.replace("\"","");
            if(value.matches("done[1-9][0-9]?")){
 gateway.qty=Integer.parseInt(value.substring(4));gateway.model=target;
 stop("در سبد • "+value.substring(4)+" حلقه • "+target+" • پرداخت دستی");
 if(gateway.auto)gateway.start();
 return;
}
            if(value.startsWith("limit")){stop("در سبد "+value.substring(5)+" حلقه • بررسی دستی");return;}
            int next=value.startsWith("step")?Integer.parseInt(value.substring(4)):prev;
            web.postDelayed(()->verifyCart(id,next,deadline),220);
        });
    }
    void recordStatus(){last=java.time.Instant.now().toString();}
    void step(int id,String mode){
        if(!armed||generation!=id)return;
        long now=System.currentTimeMillis();
        if(now>=end){stop("پایان پایش");return;}
        if(!at(web.getUrl(),listing)){stop("صفحه انتخاب محصول را باز کنید");return;}
        long delay=watchDelay(now,start);
        if(delay>0&&!mode.equals("check")){
            web.postDelayed(()->step(id,"poll"),Math.min(1000,delay));return;
        }
        if(mode.equals("refresh")&&!canRefresh(now,start,end)){step(id,"poll");return;}
        web.evaluateJavascript(script+args+JSONObject.quote(mode)+")",raw->{
            if(!armed||generation!=id)return;
            String value=raw==null?"":raw.replace("\"","");
            if((mode.equals("retry")&&!value.equals("ready")&&!value.startsWith("target"))||(mode.equals("buy")&&!value.equals("sent"))){stop("افزودن ناموفق • بررسی دستی");return;}
            if(value.startsWith("target")){
                target=android.net.Uri.decode(value.substring(6));
                if(target.isEmpty()){stop("مدل نامشخص");return;}
                args="("+JSONObject.quote(target)+","+JSONObject.quote(size)+",";
                step(id,mode.equals("retry")?"retry":"poll");return;
            }
            if(value.endsWith("End")||value.endsWith("Empty")){
                String current=value.endsWith("End")?"اتمام موجودی":"ناموجود";
                if(!stock.equals(current)){stock=current;record(stock+" • ادامه پایش");}
                value=value.substring(0,4);
            }
            switch(value){
                case "ok": status.setText(summary()+" • آماده پایش");break;
                case "ready":
                    stock="موجود";last=java.time.Instant.now().toString();
                    if(!prefs.edit().putBoolean("lock",true).commit()){stop("خطای ذخیره قفل");return;}
                    int currentAttempt=++attempt;
                    web.postDelayed(()->{if(armed&&id==generation&&attempt==currentAttempt)stop("سبد را دستی بررسی کنید");},20000);
                    web.evaluateJavascript(outcome+"(true)",result->{
                        if(!armed||id!=generation)return;
                        if("\"ready\"".equals(result))step(id,"buy");
                        else stop("سبد را دستی بررسی کنید");
                    });return;
                case "sent":show();verifyCart(id,0,System.currentTimeMillis()+18000);return;
                case "refresh":waiting=true;sawLock=false;status.setText("بروزرسانی ارسال شد");break;
                case "wait":sawLock=true;status.setText(summary()+" • "+stock+" • انتظار برای سایت");recordStatus();break;
                case "free":sawLock=true;
                case "open":
                    if(canRefresh(System.currentTimeMillis(),start,end)&&(!waiting||sawLock)&&System.currentTimeMillis()>=nextRefresh){nextRefresh=System.currentTimeMillis()+1000;step(id,"refresh");return;}
                    status.setText(summary()+" • "+stock+" • ادامه پایش");recordStatus();break;
                default:stop("تطبیق ممکن نیست. صفحه، مدل و سبد را بررسی کنید");return;
            }
            long remaining=start-System.currentTimeMillis();
            web.postDelayed(()->step(id,"poll"),remaining>0?Math.min(100,remaining):100);
        });
    }

    }
}
