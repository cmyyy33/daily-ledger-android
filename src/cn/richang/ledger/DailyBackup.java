package cn.richang.ledger;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import org.json.*;
import java.io.*;
import java.time.LocalDate;
import java.util.*;

/** Called on the serial file worker. Each destination keeps its own list of app-created files. */
final class DailyBackup {
    static final java.util.concurrent.ExecutorService worker=java.util.concurrent.Executors.newSingleThreadExecutor();
    private final Context context;
    private final SharedPreferences prefs;
    private final LedgerFiles files;
    DailyBackup(Context context){
        this.context=context.getApplicationContext();
        files=new LedgerFiles(context);
        prefs=context.getSharedPreferences("daily_backup",0);
    }
    private boolean enabled(){return prefs.getBoolean("publicEnabled",!prefs.getString("tree","").isEmpty());}
    void enabled(boolean on){
        prefs.edit().putBoolean("publicEnabled",on).remove("error").putLong("publicRevision",-1).apply();
    }
    void error(String message){prefs.edit().putString("error",message).apply();}
    String status(){
        JSONObject info=new JSONObject();
        try{
            info.put("enabled",enabled()).put("time",prefs.getLong("time",0))
                .put("count",prefs.getLong("count",0)).put("error",prefs.getString("error",""));
        }catch(JSONException e){throw new IllegalStateException(e);}
        return info.toString();
    }
    private long scalar(SQLiteDatabase db,String sql){
        try(Cursor c=db.rawQuery(sql,null)){c.moveToFirst();return c.getLong(0);}
    }
    private int verifyBackup(String uri)throws Exception{
        File temp=File.createTempFile("restore-check-",".db",context.getCacheDir());
        try(SQLiteDatabase scratch=SQLiteDatabase.openOrCreateDatabase(temp,null);
            InputStream in=context.getContentResolver().openInputStream(Uri.parse(uri))){
            if(in==null)throw new IOException("open");
            Books.get(context).onCreate(scratch);
            Transfers.restore(scratch,in);
            return (int)scalar(scratch,"SELECT COUNT(*) FROM entries");
        }finally{SQLiteDatabase.deleteDatabase(temp);}
    }
    private String latestAuto()throws JSONException{
        JSONArray history=new JSONArray(prefs.getString("publicHistory","[]"));
        return history.length()==0?"":history.getJSONObject(0).getString("uri");
    }
    String check(){
        try{
            JSONArray list=files.backups();
            String latest=list.length()==0?"":list.getJSONObject(0).getString("uri");
            boolean repaired=false;
            int count=0;
            if(enabled()){
                String automatic=latestAuto();
                try{if(automatic.isEmpty())throw new IOException("missing");count=verifyBackup(automatic);}
                catch(Exception missing){
                    prefs.edit().putLong("publicRevision",-1).commit();
                    run();
                    String fresh=latestAuto();
                    if(fresh.isEmpty()||fresh.equals(automatic))return "自动备份补存失败，请点重试";
                    count=verifyBackup(fresh);repaired=true;
                }
                if(repaired||latest.isEmpty()||latest.equals(automatic))
                    return (repaired?"已自动补存，":"")+"备份可恢复，共 "+count+" 笔";
            }
            if(latest.isEmpty())return "还没有可检查的备份";
            return "最近备份可恢复，共 "+verifyBackup(latest)+" 笔";
        }catch(Exception ex){return "最近备份无法恢复，请重新备份或检查存储权限";}
    }
    // Only retire files recorded after creation by this app. A failed deletion stays queued.
    private void prune(String key,JSONArray history) throws JSONException {
        JSONArray keep=new JSONArray();
        Set<String> dates=new HashSet<>();
        boolean failed=false;
        for(int i=0;i<history.length();i++){
            JSONObject f=history.getJSONObject(i);
            String date=f.getString("day");
            if(dates.size()<7 && dates.add(date)){keep.put(f);continue;}
            if(!files.removeAuto(f)){keep.put(f);failed=true;}
        }
        prefs.edit().putString(key,keep.toString()).putString("error",failed?"部分旧备份未能清理，将在下次重试":"").commit();
    }
    void run(){
        if(!enabled())return;
        String historyKey="publicHistory",pendingKey="publicPending";
        File stage=null;
        try{
            String pending=prefs.getString(pendingKey,"");
            if(!pending.isEmpty()){
                if(!files.removeAuto(new JSONObject(pending)))throw new IOException("partial file");
                prefs.edit().remove(pendingKey).commit();
            }
            JSONArray history=new JSONArray(prefs.getString(historyKey,"[]"));
            SQLiteDatabase db=Books.get(context).getReadableDatabase();
            long rev=scalar(db,"SELECT value FROM backup_revision");
            if(rev==prefs.getLong("publicRevision",-1)){
                if(!prefs.getString("error","").isEmpty())prune(historyKey,history);
                return;
            }
            stage=File.createTempFile("ledger-",".tmp",context.getCacheDir());
            long count;
            db.beginTransactionNonExclusive();
            try(FileOutputStream out=new FileOutputStream(stage)){
                rev=scalar(db,"SELECT value FROM backup_revision");
                count=scalar(db,"SELECT COUNT(*) FROM entries");
                Transfers.backup(db,out);
                db.setTransactionSuccessful();
            }finally{db.endTransaction();}

            String day=LocalDate.now().toString();
            LedgerFiles.Saved saved=files.publish(stage,LedgerFiles.name("自动备份",".ledger"),"application/octet-stream",created->{
                JSONObject item=new JSONObject().put("uri",created.uri.toString()).put("name",created.name);
                if(!prefs.edit().putString(pendingKey,item.toString()).commit())throw new IOException("journal");
            });
            JSONArray files=new JSONArray().put(new JSONObject().put("day",day).put("uri",saved.uri.toString()).put("name",saved.name));
            for(int i=0;i<history.length();i++)files.put(history.get(i));
            if(!prefs.edit().remove(pendingKey).putString(historyKey,files.toString()).putLong("publicRevision",rev)
                    .putLong("time",System.currentTimeMillis()).putLong("count",count).remove("error").commit())
                throw new IOException("publish");
            prune(historyKey,files);
        }catch(Exception e){error("自动备份未完成，请检查备份文件夹后重试");}
        finally{if(stage!=null)stage.delete();}
    }
}
