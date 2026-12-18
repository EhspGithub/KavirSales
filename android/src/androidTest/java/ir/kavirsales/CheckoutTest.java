package ir.kavirsales;

import android.webkit.*;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.*;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class CheckoutTest {
    private static final String BANK="https://pec.shaparak.ir/checkout?ref=123456789012345";
    private static final String LOGIN="https://kavirtire.ir/esale/login";
    private static final String VERIFY="https://kavirtire.ir/esale/verification/?stage=2";
    private static final String PRODUCTS="https://kavirtire.ir/esale/products/?test=1";
    private static final String PAYMENT="https://kavirtire.ir/esale/payment/?test=1";

    // Intercept every request, including redirects. No contact with a bank or store.
    @Test public void offlineDailyCodeToGateway()throws Exception{
        AtomicInteger carts=new AtomicInteger(),banks=new AtomicInteger();
        AtomicReference<Main.Order> current=new AtomicReference<>();
        try(ActivityScenario<Main> scenario=ActivityScenario.launch(Main.class)){
            scenario.onActivity(a->{
                Main.Order o=a.new Order(991);
                current.set(o);
                try{
                    o.prefs.edit().clear().putString("daily",Dashboard.encrypt("1234"))
                         .putLong("expires",System.currentTimeMillis()+90000).commit();
                }catch(Exception e){throw new AssertionError(e);}
                o.name="Audit";o.user="0000000000";o.model="";o.qty=2;o.size="165/65R13";
                o.ensureWeb();
                WebViewClient real=o.web.getWebViewClient();
                o.web.setWebViewClient(new WebViewClient(){
                    public void onPageStarted(WebView w,String url,android.graphics.Bitmap icon){real.onPageStarted(w,url,icon);}
                    public void onPageFinished(WebView w,String url){real.onPageFinished(w,url);}
                    public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                        String url=r.getUrl().toString();
                        String body="unexpected";
                        if(url.equals(LOGIN)||url.equals(VERIFY)){
                            boolean login=url.equals(LOGIN);
                            body=(login?"کد ملی":"رمز عبور")+"<form method='post' onsubmit=\"if(document.querySelector('input').value==='"+
                                (login?"0000000000":"1234")+"')location.href='"+(login?VERIFY:PRODUCTS)+"';return false\">"+
                                "<input type='"+(login?"text":"password")+"'><button type='submit'>ورود</button></form>";
                        }else if(url.equals(PRODUCTS)){
                            body="<div>کد ملی: 0000000000</div><button disabled>بروزرسانی موجودی</button>"+
                                 "<article><h3>Smart KB26</h3>165/65R13<button onclick=\"location.href='"+PAYMENT+"'\">افزودن به سبد خرید</button></article>"+
                                 "<article><h3>Elegance KB12</h3>165/65R13<button onclick=\"location.href='about:blank'\">خرید</button></article>";
                        }else if(url.equals(PAYMENT)){
                            carts.incrementAndGet();
                            body="<div>کد ملی: 0000000000</div><div>سبد خرید</div><h3>Smart KB26</h3>165/65R13"+
                                "<div role='group' aria-label='تعداد تایر'><span role='status' id='qty'>۱</span><button onclick=\"document.querySelector('#qty').innerText='۲'\">+</button></div>"+
                                "<div role='radiogroup' aria-label='انتخاب درگاه پرداخت'><label><input id='en' name='b' type='radio'>اقتصاد نوین</label><label><input id='other' name='b' type='radio'>صادرات</label></div>"+
                                "<div role='alert' id='notice'></div><button onclick=\"if(en.checked)notice.innerText='درگاه در دسترس نیست';else if(other.checked)location.href='"+BANK+"'\">تایید و پرداخت</button>";
                        }else if(url.equals(BANK)){banks.incrementAndGet();body="<input placeholder='کارت'>";}
                        return new WebResourceResponse("text/html","UTF-8",new ByteArrayInputStream(("<meta charset=utf-8>"+body).getBytes(StandardCharsets.UTF_8)));
                    }
                });
                long now=System.currentTimeMillis();
                o.begin(now,now+30000);
            });
            AtomicReference<String> result=new AtomicReference<>("");
            for(int i=0;i<120;i++){
                Thread.sleep(250);
                scenario.onActivity(a->{
                    Main.Order o=current.get();
                    result.set(o.gateway.valid()&&!o.gateway.busy?o.gateway.link:o.status.getText().toString());
                });
                if(BANK.equals(result.get()))break;
            }
            assertEquals(BANK,result.get());
            assertEquals(1,carts.get());assertEquals(1,banks.get());
            scenario.onActivity(a->{
                Main.Order o=current.get();
                assertEquals(2,o.gateway.qty);assertEquals("Smart KB26",o.gateway.model);
                assertTrue(o.locked());assertFalse(o.gateway.sent);
                assertTrue(o.gateway.delivery.contains("گیرنده تنظیم نشده"));
                o.prefs.edit().clear().commit();o.dispose();
            });
        }
    }
}