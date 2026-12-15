package cn.richang.ledger;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import java.time.LocalDate;
import java.util.concurrent.TimeUnit;

public final class RecurringJob extends JobService {
    private static final int JOB=61902;
    private JobParameters running;

    static int process(Context context){
        SQLiteDatabase db=Books.get(context).getWritableDatabase();
        int added=Recurring.run(db,LocalDate.now());
        if(added>0)MonthWidget.refresh(context);
        try{remind(context,db,LocalDate.now());}
        catch(Exception ex){Log.w("Ledger","Reminder unavailable",ex);}
        try(Cursor c=db.rawQuery("SELECT 1 FROM recurring WHERE paused=0 "+
                "AND (until_day='' OR through_day<until_day) LIMIT 1",null)){
            JobScheduler scheduler=context.getSystemService(JobScheduler.class);
            if(scheduler!=null){
                boolean active=c.moveToFirst();
                boolean scheduled=scheduler.getPendingJob(JOB)!=null;
                if(active&&!scheduled){
                    scheduler.schedule(new JobInfo.Builder(JOB,new ComponentName(context,RecurringJob.class))
                            .setPeriodic(TimeUnit.HOURS.toMillis(1)).setPersisted(true).build());
                }else if(!active&&scheduled)scheduler.cancel(JOB);
            }
        }catch(RuntimeException e){
            Log.w("Ledger","Background scheduling unavailable",e);
        }
        return added;
    }

    static boolean notificationsEnabled(Context context){
        android.app.NotificationManager manager=context.getSystemService(android.app.NotificationManager.class);
        if(manager==null||!manager.areNotificationsEnabled())return false;
        android.app.NotificationChannel channel=manager.getNotificationChannel("recurring");
        return channel==null||channel.getImportance()!=android.app.NotificationManager.IMPORTANCE_NONE;
    }

    private static void remind(Context context,SQLiteDatabase db,LocalDate today) throws Exception {
        android.app.NotificationManager manager=context.getSystemService(android.app.NotificationManager.class);
        if(!notificationsEnabled(context))return;
        String channel="recurring";
        android.content.SharedPreferences sent=context.getSharedPreferences("reminders",0);
        java.util.Set<String> expired=new java.util.HashSet<>(sent.getAll().keySet());
        org.json.JSONArray rules=Recurring.list(db,true);
        for(int i=0;i<rules.length();i++){
            org.json.JSONObject rule=rules.getJSONObject(i);
            if(rule.getBoolean("paused")||rule.getString("next").isEmpty())continue;
            LocalDate due=Recurring.reminderDate(LocalDate.parse(rule.getString("next")),rule.getInt("lead"),today);
            String book=rule.getString("book"),id=book+"/"+rule.getString("uid");
            if(due==null)continue;
            expired.remove(id);
            if(due.toString().equals(sent.getString(id,"")))continue;
            manager.createNotificationChannel(new android.app.NotificationChannel(channel,"周期记账提醒",
                    android.app.NotificationManager.IMPORTANCE_DEFAULT));
            if(manager.getNotificationChannel(channel).getImportance()==0)return;
            android.content.Intent open=new android.content.Intent(context,LedgerActivity.class)
                    .setData(android.net.Uri.parse("ledger://rules/"+book)).setAction("cn.richang.ledger.RULES").addFlags(android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP);
            String name=Privacy.maskWidgets(context)?"一笔周期账目":rule.getString("title")+" · "+rule.getString("category");
            manager.notify(id,1,new android.app.Notification.Builder(context,channel)
                    .setSmallIcon(R.drawable.notebook).setContentTitle("周期记账提醒")
                    .setContentText(name+" 将于 "+due+" 自动记账")
                    .setTimeoutAfter(java.time.Duration.between(java.time.ZonedDateTime.now(),
                        due.atStartOfDay(java.time.ZoneId.systemDefault())).toMillis())
                    .setVisibility(android.app.Notification.VISIBILITY_PRIVATE)
                    .setContentIntent(android.app.PendingIntent.getActivity(context,9,open,android.app.PendingIntent.FLAG_IMMUTABLE))
                    .setAutoCancel(true).build());
            sent.edit().putString(id,due.toString()).apply();
        }
        for(String id:expired){
            manager.cancel(id,1);
            sent.edit().remove(id).apply();
        }
    }

    @Override public boolean onStartJob(JobParameters params){
        running=params;
        DailyBackup.worker.execute(()->{
            try{
                process(getApplicationContext());
                new DailyBackup(getApplicationContext()).run();
            }catch(RuntimeException e){
                Log.e("Ledger","Recurring check failed",e);
            }finally{
                new Handler(Looper.getMainLooper()).post(()->{
                    if(running==params){
                        running=null;
                        jobFinished(params,false);
                    }
                });
            }
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters params){
        running=null;
        return true;
    }
}
