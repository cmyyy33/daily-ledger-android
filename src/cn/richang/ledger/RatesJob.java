package cn.richang.ledger;

import android.app.job.*;
import android.content.*;
import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.TimeUnit;

public final class RatesJob extends JobService {
    private static final int JOB=61901;
    private JobParameters running;
    static void schedule(Context context){
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if(scheduler!=null&&scheduler.getPendingJob(JOB)==null)
            scheduler.schedule(new JobInfo.Builder(JOB,new ComponentName(context,RatesJob.class))
                .setPeriodic(TimeUnit.DAYS.toMillis(1)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true).build());
    }
    @Override public boolean onStartJob(JobParameters params){
        running=params;
        ExchangeRates.worker.execute(()->{
            String error=new ExchangeRates(this).refresh();
            new Handler(Looper.getMainLooper()).post(()->{
                if(running==params){running=null;jobFinished(params,!error.isEmpty());}
            });
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters params){running=null;return true;}
}
