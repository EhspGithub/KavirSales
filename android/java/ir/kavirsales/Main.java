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
    String login,script,cart,outcome;
 CharSequence colored(String label,String text){
    android.text.SpannableString line=new android.text.SpannableString(label+text);
    int color=text.endsWith("پرداخت دستی")?0xff087040:
      text.matches(".*(ناموجود|اتمام موجودی|ناموفق|محدودیت|خطا|پیدا نشد).*")?0xffb01627:
      text.matches(".*(بررسی|تأیید نشد|نامشخص).*")?0xff854500:0xff334155;
    line.setSpan(new android.text.style.ForegroundColorSpan(color),label.length(),line.length(),33);
    return line;
 }
 final ArrayList<CharSequence> logs=new ArrayList<>();
 void history(int page){
   int offset=page*8;
   TextView list=new TextView(this);list.setTextSize(12);list.setPadding(35,20,35,20);
   for(CharSequence l:logs.subList(offset,Math.min(offset+8,logs.size()))){list.append(l);list.append("\n\n");}
   AlertDialog.Builder d=new AlertDialog.Builder(this).setTitle("گزارش • صفحه "+(page+1)).setView(list).setNeutralButton("بستن",null);
   if(page>0)d.setNegativeButton("قبلی",(a,b)->history(page-1));
   if(offset+8<logs.size())d.setPositiveButton("بعدی",(a,b)->history(page+1));
   d.show();
 }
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
        try{login=asset("login.js");script=asset("watch.js");cart=asset("cart.js");outcome=asset("outcome.js");}
        catch(Exception e){message("خطای بارگذاری");finish();return;}
        root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        root.setFitsSystemWindows(true);root.setPadding(16,16,16,16);
        TextView heading=new TextView(this);
        heading.setText("v"+BuildConfig.VERSION_NAME+"   •   کویر   •   زمان تهران (خالی برای شروع فوری)   •   مدت به دقیقه");
        root.addView(heading);
        LinearLayout bar=new LinearLayout(this);
        time=field(bar,"HH:mm","");
        minutes=field(bar,"دقیقه","15");
        button(bar,"شروع همه",v->startOrders(orders));
        button(bar,"توقف",v->{for(Order o:orders)if(o.armed)o.stop("متوقف شد");});
        root.addView(bar);
        LinearLayout tools=new LinearLayout(this);
        button(tools,"گزارش",v->history(0));
        button(tools,"ورود از اکسل",v->{
          if(orders.stream().anyMatch(o->o.armed)){message("ابتدا پایش را متوقف کنید");return;}
          startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),42);
        });
        root.addView(tools);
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
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request!=42||result!=RESULT_OK||data==null||data.getData()==null)return;
        new Thread(()->{
            try{
                List<String[]> rows=Sheet.read(getContentResolver().openInputStream(data.getData()));
                runOnUiThread(()->{
                    ArrayList<Order> free=new ArrayList<>();
                    HashSet<String> ids=new HashSet<>();
                    for(Order o:orders){
                        if(!o.armed&&!o.locked()&&o.user.isEmpty()&&o.name.isEmpty())free.add(o);
                        ids.add(o.user);
                    }
                    if(rows.size()>free.size()){message("تعداد جای خالی "+free.size()+" است. حساب قبلی تغییر نمی‌کند");return;}
                    for(String[] r:rows){
                        r[1]=digits(r[1]);r[2]=digits(r[2]);r[3]=digits(r[3]).toUpperCase(Locale.US);r[5]=digits(r[5]);
                        if(r[0].isEmpty()||!ids.add(r[1])||!r[1].matches("[0-9]{10}")||!r[3].matches("[0-9]{3}/[0-9]{2}R[0-9]{2}")||!r[5].matches("[1-4]?")){message("مشخصات نامعتبر یا تکراری است");return;}
                    }
                    new AlertDialog.Builder(this).setMessage("ورود "+rows.size()+" حساب از فایل اکسل؟")
                    .setNegativeButton("انصراف",null).setPositiveButton("ورود",(d,k)->{
                        for(int i=0;i<rows.size();i++){
                            Order o=free.get(i);String[] r=rows.get(i);
                            if(o.armed||!o.user.isEmpty()||o.locked())continue;
                            o.name=r[0];o.user=r[1];o.code=r[2];o.size=r[3];o.model=r[4];o.qty=r[5].isEmpty()?0:Integer.parseInt(r[5]);
                            o.prefs.edit().putString("name",o.name).putString("size",o.size).putString("model",o.model).putInt("qty",o.qty).apply();
                            o.record("آماده");
                        }
                    }).show();
                });
            }catch(Exception e){runOnUiThread(()->message("فایل را طبق قالب xlsx و بدون فرمول بسازید"));}
        }).start();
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
            new AlertDialog.Builder(this).setMessage("ورود و افزودن مجاز به سبد با تعداد انتخابی در محدوده مجاز؟ پرداخت دستی است. برنامه را باز نگه دارید. ورود از دو دقیقه زودتر آغاز می‌شود. مدت پایش از ساعت شروع حساب می‌شود."+names)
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
        int generation,slot,qty,attempt;
        String target="",stock="";
        void record(String text){
            status.setText(colored(summary()+" • ",text));
            logs.add(0,colored(android.text.format.DateFormat.format("HH:mm:ss",new Date())+"  "+summary()+" • ",text));
            if(logs.size()>500)logs.remove(500);
        }
        boolean armed,waiting,sawLock,loading,prepared,started;
        long start,end;
        final String listing="https://kavirtire.ir/esale/products";
        Order(int index,boolean multi){
            slot=index;
            prefs=getSharedPreferences("order"+slot,MODE_PRIVATE);
            qty=prefs.getInt("qty",0);name=prefs.getString("name","");model=prefs.getString("model","");size=prefs.getString("size","");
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
                    if(armed&&prepared&&!locked()&&!listing.equals(url))stop("صفحه تغییر کرد. سبد را بررسی کنید");
                }
                public void onPageFinished(WebView w,String url){loading=false;}
                public void onReceivedHttpError(WebView w,WebResourceRequest r,WebResourceResponse response){
                    if(armed&&response.getStatusCode()==429)for(Order o:orders)if(o.armed)o.stop("محدودیت درخواست");
                }
            });
            stop(locked()?"قفل سبد • برای بررسی توقف را بزنید":"برای تنظیم، حساب را لمس کنید");
        }
        String summary(){return name+"  "+(model.isEmpty()?"همه مدل‌ها":model)+"  "+size+(qty>0?" • "+qty:"");}
        boolean locked(){return prefs.getBoolean("lock",false);}
        void unlock(){
            new AlertDialog.Builder(Main.this).setMessage("قفل از افزودن دوباره جلوگیری می‌کند. رفع آن سبد سایت را تغییر نمی‌دهد. سبد قبلی را بررسی کردید و اقدام مجدد مجاز است؟")
            .setPositiveButton("رفع قفل",(d,i)->{prefs.edit().remove("lock").commit();stop("قفل برداشته شد");})
            .setNegativeButton("انصراف",null).show();
        }
        void show(){for(Order o:orders)o.web.setVisibility(o==this?View.VISIBLE:View.INVISIBLE);}
        void edit(){
            if(armed){message("ابتدا پایش را متوقف کنید");return;}
            if(locked()){unlock();return;}
            LinearLayout box=new LinearLayout(Main.this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(32,8,32,8);
            EditText n=field(box,"نام و نام خانوادگی",name),u=field(box,"کد ملی",user),p=field(box,"کد روزانه • در حافظه",""),m=field(box,"مدل اختیاری مثل KB77",model),s=field(box,"سایز مثل 205/60R15",size),q=field(box,"تعداد ۱ تا ۴ • اختیاری",qty==0?"":String.valueOf(qty));
            p.setInputType(129);
            ScrollView scroll=new ScrollView(Main.this);scroll.addView(box);
            new AlertDialog.Builder(Main.this).setTitle("حساب "+slot).setView(scroll).setNegativeButton("انصراف",null)
            .setPositiveButton("ذخیره",(d,k)->{
                String id=digits(u.getText().toString()),flower=digits(m.getText().toString()).toUpperCase(Locale.US),tire=digits(s.getText().toString()).toUpperCase(Locale.US);
                if(!id.matches("[0-9]{10}")||flower.length()>70||!digits(q.getText().toString()).matches("[1-4]?")||!tire.matches("[0-9]{3}/[0-9]{2}R[0-9]{2}")||n.getText().toString().trim().isEmpty()){message("اطلاعات نامعتبر است");return;}
                for(Order o:orders)if(o!=this&&id.equals(o.user)){message("حساب تکراری");return;}
                qty=digits(q.getText().toString()).isEmpty()?0:Integer.parseInt(digits(q.getText().toString()));name=n.getText().toString().trim();model=flower;size=tire;user=id;code=digits(p.getText().toString());
                prefs.edit().putInt("qty",qty).putString("name",name).putString("model",model).putString("size",size).apply();
                status.setText(summary()+" • آماده");
            }).show();
        }
        void stop(String text){
            generation++;armed=false;code="";
            record(text);
            root.setKeepScreenOn(orders.stream().anyMatch(o->o.armed));
        }
        void begin(long from,long to){
            if(armed||locked())return;
            attempt=0;target=model;stock="";start=from;end=to;armed=true;prepared=false;started=false;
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
    void verifyCart(int id,int prev,long deadline){
        if(!armed||id!=generation)return;
        if(System.currentTimeMillis()>deadline){stop("تعداد تأیید نشد • سبد را بررسی کنید");return;}
        if(!loading&&listing.equals(web.getUrl())){
            web.evaluateJavascript(outcome+"(false)",raw->{
                if(!armed||id!=generation)return;
                if("\"failed\"".equals(raw)){
                    if(attempt>=3){stop("افزودن ناموفق • سه تلاش • بررسی دستی");return;}
                    record("افزودن ناموفق • بررسی برای تلاش "+(attempt+1));
                    web.postDelayed(()->{
                        if(!armed||id!=generation)return;
                        if(listing.equals(web.getUrl()))step(id,"retry");
                        else verifyCart(id,prev,deadline);
                    },attempt*1000L);
                }else if("\"blocked\"".equals(raw))stop("سبد را دستی بررسی کنید");
                else web.postDelayed(()->verifyCart(id,prev,deadline),150);
            });return;
        }
        if(loading||!"https://kavirtire.ir/esale/payment".equals(web.getUrl())){web.postDelayed(()->verifyCart(id,prev,deadline),250);return;}
        String param="({model:"+JSONObject.quote(target)+",size:"+JSONObject.quote(size)+",qty:"+qty+",previous:"+prev+"})";
        web.evaluateJavascript(cart+param,raw->{
            if(!armed||id!=generation)return;
            String value=raw==null?"":raw.replace("\"","");
            if(value.startsWith("done")){stop("وارد سبد شد • "+value.substring(4)+" حلقه • "+target+" • پرداخت دستی");return;}
            if(value.startsWith("limit")){stop("در سبد "+value.substring(5)+" حلقه • بررسی دستی");return;}
            int next=value.startsWith("step")?Integer.parseInt(value.substring(4)):prev;
            web.postDelayed(()->verifyCart(id,next,deadline),220);
        });
    }
    void recordStatus(){status.setText(colored("",status.getText().toString()));}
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
            if((mode.equals("retry")&&!value.equals("ready"))||(mode.equals("buy")&&!value.equals("sent"))){stop("افزودن ناموفق • بررسی دستی");return;}
            if(value.startsWith("target")){
                target=android.net.Uri.decode(value.substring(6));
                if(target.isEmpty()){stop("مدل نامشخص");return;}
                args="("+JSONObject.quote(target)+","+JSONObject.quote(size)+",";
                step(id,"poll");return;
            }
            if(value.endsWith("End")||value.endsWith("Empty")){
                String current=value.endsWith("End")?"اتمام موجودی":"ناموجود";
                if(!stock.equals(current)){stock=current;record(stock+" • ادامه پایش");}
                value=value.substring(0,4);
            }
            switch(value){
                case "ok": status.setText(summary()+" • آماده پایش");break;
                case "ready":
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
                case "open":
                    if((!waiting||sawLock)&&System.currentTimeMillis()>=nextRefresh){nextRefresh=System.currentTimeMillis()+1000;step(id,"refresh");return;}
                    status.setText(summary()+" • "+stock+" • ادامه پایش");recordStatus();break;
                default:stop("تطبیق ممکن نیست. صفحه، مدل و سبد را بررسی کنید");return;
            }
            web.postDelayed(()->step(id,"poll"),100);
        });
    }

    }
}
