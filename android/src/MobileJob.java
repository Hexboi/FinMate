package it.finmate.core;

import android.app.job.JobParameters;
import android.app.job.JobService;
import java.util.concurrent.Future;

public final class MobileJob extends JobService {
    private final android.util.SparseArray<Future<?>> tasks=new android.util.SparseArray<>();
    @Override public boolean onStartJob(JobParameters params) {
        int id=params.getJobId();
        tasks.put(id,MobileSync.IO.submit(()->{
            boolean retry=false;
            try {
                if(id==PhoneCheck.JOB)retry=PhoneCheck.run(getApplicationContext(),MobileSync.read(this));
                else if(id==MobileSync.JOB)MobileSync.automatic(getApplicationContext(),true);
            }
            catch(Exception e){ retry=true; }
            if(!Thread.currentThread().isInterrupted())jobFinished(params,retry);
        }));
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) {
        int id=params.getJobId();
        Future<?> current=tasks.get(id);
        tasks.remove(id);
        if(current!=null)current.cancel(true);
        return true;
    }
}
