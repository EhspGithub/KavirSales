package ir.kavirsales;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.core.app.ActivityScenario;
import java.util.concurrent.*;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class DashboardTest {
    private String evaluate(ActivityScenario<Main> a,String js) throws Exception {
        ArrayBlockingQueue<String> response=new ArrayBlockingQueue<>(1);
        a.onActivity(activity->activity.dashboard.evaluateJavascript(js,v->response.offer(v==null?"null":v)));
        return response.poll(5,TimeUnit.SECONDS);
    }

    private void waitFor(ActivityScenario<Main> a,String js) throws Exception {
        for(int i=0;i<60;i++){
            if("true".equals(evaluate(a,js)))return;
            Thread.sleep(300);
        }
        fail("Missing UI state: "+js);
    }

    @Test public void earlyWindowDoesNotSpendRefresh(){
        long start=120000L,end=start+60000L;
        assertEquals(1L,Main.watchDelay(start-10001L,start));
        assertEquals(0L,Main.watchDelay(start-10000L,start));
        assertFalse(Main.canRefresh(start-10000L,start,end));
        assertFalse(Main.canRefresh(start-1L,start,end));
        assertTrue(Main.canRefresh(start,start,end));
        assertFalse(Main.canRefresh(end,start,end));
    }

    @Test public void localDashboardAndCompletion() throws Exception {
        try(ActivityScenario<Main> a=ActivityScenario.launch(Main.class)){
            waitFor(a,"!!window.KavirMobile && !!document.querySelector('.intro')");
            waitFor(a,"document.documentElement.scrollWidth <= innerWidth+1");
            waitFor(a,"document.querySelector('.brand img')?.naturalWidth===128");
            evaluate(a,"document.querySelector('header button').click()");
            waitFor(a,"!!document.querySelector('header input[type=password]') && !document.querySelector('header h2 button').disabled");
            evaluate(a,"document.querySelector('header h2 button').click()");
            waitFor(a,"!document.querySelector('header form')");
            evaluate(a,"document.querySelector('.intro .primary').click()");
            waitFor(a,"!!document.querySelector('form [list=groups]')");
            evaluate(a,"document.querySelector('form h2 button').click()");
            a.onActivity(activity->{
                try{
                    org.json.JSONObject fields=new org.json.JSONObject()
                        .put("name","Test Account").put("group","Test Group").put("user","0000000000")
                        .put("size","205/60R15").put("qty",2);
                    assertFalse(activity.command("save",fields).has("error"));
                }catch(Exception e){throw new AssertionError(e);}
            });
            waitFor(a,"document.body.innerText.includes('Test Group')");
            waitFor(a,"document.querySelectorAll('.orders tbody tr:first-child td').length===8 && document.documentElement.scrollWidth <= innerWidth+1");
            evaluate(a,"document.querySelector('.intro button').click()");
            waitFor(a,"document.querySelectorAll('.batch input').length===2");
            evaluate(a,"document.querySelector('.batch input').click();document.querySelector('.sticky').click()");
            waitFor(a,"!!document.querySelector('.agree')");
            evaluate(a,"document.querySelector('form h2 button').click();window.confirm=()=>true;document.querySelector('.complete').click()");
            waitFor(a,"!document.querySelector('.job') && document.querySelector('.intro button').disabled");
            a.recreate();
            waitFor(a,"!!document.querySelector('.filters')");
            evaluate(a,"document.querySelectorAll('.filters button')[1].click()");
            waitFor(a,"document.body.innerText.includes('Test Account') && !document.querySelector('.job .primary')");
        }
    }
}
