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
