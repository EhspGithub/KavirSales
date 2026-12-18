package ir.kavirsales;

import java.util.UUID;
import java.util.Locale;
import android.os.SystemClock;
import org.json.*;

final class Gateway {
    final Main app;
    final Main.Order order;
    static final String CHECKOUT="https://kavirtire.ir/esale/payment";
    static final String LIMIT="تعداد دفعات برای پرداخت از حد مجاز بیشتر می‌باشد.";
    String error="",delivery="",link="",key="",model="";
    java.util.Set<Long> confirmed=new java.util.HashSet<>();
    boolean busy,sent,auto=true;
    long expiry,deadline;
    int qty,generation;
    Gateway(Main app,Main.Order order){this.app=app;this.order=order;}
    static boolean bank(String url){
        return url!=null&&url.matches("https://[a-zA-Z0-9-]+[.]shaparak[.]ir/[^\\s]*");
    }
    static boolean shareable(String url){
        return bank(url)&&url.length()<3500&&!url.toLowerCase(Locale.US).matches(".*(session|cookie|password|authorization|access_token|callback|receipt|result).*");
    }
    boolean valid(){
        return order.web!=null&&!order.completed&&order.locked()&&expiry>SystemClock.elapsedRealtime()&&bank(link)&&link.equals(order.web.getUrl());
    }
    void reset(){confirmed=new java.util.HashSet<>();generation++;error=delivery=link=key="";busy=sent=false;qty=0;}
    void fail(String msg){generation++;busy=false;error=msg;order.record(msg);}
    void start(){
        if(busy||order.armed||order.completed||!order.locked())return;
        if(valid()){order.show();return;}
        confirmed=new java.util.HashSet<>();error=delivery=link=key="";sent=false;
        if(order.web==null||qty<=0||order.qty>0&&order.qty!=qty||!Main.at(order.web.getUrl(),CHECKOUT)){
            fail("صفحه خرید و تعداد را در مرورگر همان حساب بررسی کنید");return;
        }
        busy=true;
        deadline=SystemClock.elapsedRealtime()+20000;
        step(++generation,0,"select");
    }
    void later(int id,int index,String mode,int ms){
        order.web.postDelayed(()->step(id,index,mode),ms);
    }
    void step(int id,int index,String mode){
        if(generation!=id||!busy||order.web==null)return;
        if(index>=3){fail("هیچ درگاه قابل استفاده‌ای پیدا نشد.");return;}
        if(SystemClock.elapsedRealtime()>deadline){fail("انتقال به درگاه تأیید نشد • مرورگر را بررسی کنید");return;}
        String url=order.web.getUrl();
        if(order.loading){later(id,index,mode,180);return;}
        if(bank(url)){
            if(!mode.equals("stable")){later(id,index,"stable",450);return;}
            order.web.evaluateJavascript("!/تراکنش نامعتبر|درگاه در دسترس نیست|خطا در انتقال|سرویس در دسترس نیست|invalid transaction|bad gateway|service unavailable/i.test(document.body.innerText)",raw->{
                if(id!=generation)return;
                if(!"true".equals(raw)||!url.equals(order.web.getUrl())){fail("صفحه درگاه تأیید نشد");return;}
                busy=false;link=url;key=UUID.randomUUID().toString();expiry=SystemClock.elapsedRealtime()+600000;
                order.record("درگاه باز شد • پرداخت دستی");
                if(shareable(link))send(false,null);
            });return;
        }
        if(!Main.at(url,CHECKOUT)||mode.equals("stable")){later(id,index,"wait",200);return;}
        String verify=mode.equals("wait")?"true":app.cart+"({model:"+JSONObject.quote(model)+",size:"+JSONObject.quote(order.size)+",qty:0,previous:0})==='done"+qty+"'";
        order.web.evaluateJavascript(app.gatewayScript+"("+JSONObject.quote(mode)+","+index+","+JSONObject.quote(order.user)+","+verify+")",raw->{
            if(id!=generation)return;
            String value=raw==null?"":raw.replace("\"","");
            switch(value){
                case "limit":fail(LIMIT);return;
                case "next":later(id,index+1,"select",100);return;
                case "selected":later(id,index,"submit",250);return;
                case "rejected":later(id,index+1,"select",500);return;
                case "sent":case "wait":case "outside":case "null":later(id,index,"wait",160);return;
                default:fail("هویت، تعداد یا انتقال به درگاه تأیید نشد");
            }
        });
    }
    void send(boolean manual,JSONArray expected){
        final java.util.Set<Long> receipts=confirmed;final long until=expiry;
        if(!valid()||busy||sent||!shareable(link))return;
        busy=true;
        final int id=generation,count=qty;
        final String url=link,name=order.name,size=order.size;
        app.telegram.queue.execute(()->{
            String result;
            try{result=app.telegram.send(url,name,size,count,manual,receipts,expected,until);}
            catch(Exception e){result="تلگرام • ارسال تأیید نشد، پیام‌ها را بررسی کنید";}
            String outcome=result;
            app.runOnUiThread(()->{
                if(generation!=id)return;
                busy=false;delivery=outcome;sent=delivery.endsWith("ارسال شد");order.record(delivery);
            });
        });
    }
}