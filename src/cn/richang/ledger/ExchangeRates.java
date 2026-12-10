package cn.richang.ledger;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.*;
import java.io.*;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class ExchangeRates {
    static final ExecutorService worker=Executors.newSingleThreadExecutor();
    private static final String ENDPOINT="https://open.er-api.com/v6/latest/USD";
    private final SharedPreferences prefs;
    ExchangeRates(Context context){prefs=context.getSharedPreferences("exchange_rates",0);}
    String cached(){return prefs.getString("quote","null");}

    static JSONObject parse(String json)throws JSONException{
        JSONObject data=new JSONObject(json),rates=data.getJSONObject("rates");
        long date=data.getLong("time_last_update_unix"),next=data.getLong("time_next_update_unix");
        if(!"success".equals(data.getString("result"))||!"USD".equals(data.getString("base_code"))
                ||date<=0||next<=date||rates.getDouble("USD")!=1||!rates.has("CNY"))throw new JSONException("invalid quote");
        JSONObject values=new JSONObject();
        for(Iterator<String> keys=rates.keys();keys.hasNext();){
            String code=keys.next();
            double value=rates.getDouble(code);
            if(!code.matches("[A-Z]{3}")||Double.isInfinite(value)||!(value>0))throw new JSONException("invalid currency");
            values.put(code,value);
        }
        return new JSONObject().put("date",date).put("next",next).put("rates",values);
    }
    // All refreshes (scheduled and interactive) share the serial worker and the provider's update deadline.
    String refresh(){
        long now=System.currentTimeMillis()/1000;
        if(now<prefs.getLong("retryAfter",0))return "请求较频繁，请稍后再试";
        if(now<prefs.getLong("due",0)&&!"null".equals(cached()))return "";
        HttpsURLConnection conn=null;
        try{
            conn=(HttpsURLConnection)new URL(ENDPOINT).openConnection();
            conn.setConnectTimeout(9000);conn.setReadTimeout(12000);conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Accept","application/json");conn.setUseCaches(false);
            int code=conn.getResponseCode();
            if(code==429){
                prefs.edit().putLong("retryAfter",now+1200).apply();
                return "请求较频繁，请稍后再试";
            }
            if(code!=200)throw new IOException("HTTP "+code);
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            try(InputStream in=conn.getInputStream()){
                byte[] buf=new byte[4096];int n;
                while((n=in.read(buf))!=-1){
                    if(out.size()+n>131072)throw new IOException("too large");
                    out.write(buf,0,n);
                }
            }
            JSONObject quote=parse(new String(out.toByteArray(),StandardCharsets.UTF_8));
            long published=quote.getLong("date");
            if(published<prefs.getLong("published",0)||published>now+86400)throw new IOException("quote date");
            long due=Math.max(now+3600,Math.min(quote.getLong("next"),now+86400));
            prefs.edit().putString("quote",quote.toString()).putLong("published",published)
                    .putLong("due",due).remove("retryAfter").apply();
            return "";
        }catch(Exception ex){return "汇率更新失败，请检查网络后重试";}
        finally{if(conn!=null)conn.disconnect();}
    }
}
