package cn.richang.ledger;

import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import org.json.*;
import java.io.*;
import java.nio.file.Files;
import java.security.*;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/** Public, user-visible exports. Only completed, verified files enter the import list. */
final class LedgerFiles {
    static final String FOLDER=Environment.DIRECTORY_DOWNLOADS+"/日常账本/";
    private static final String PATH="relative_path", NAME="_display_name", PENDING="is_pending";
    private final ContentResolver resolver;
    private final SharedPreferences prefs;
    LedgerFiles(Context context){
        resolver=context.getContentResolver();
        prefs=context.getSharedPreferences("daily_backup",0);
    }
    private Uri collection(){return MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);}
    private File directory(){
        return new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),"日常账本");
    }
    static String name(String prefix,String extension){
        String time=LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss",Locale.ROOT));
        return prefix+"-"+time+"-"+UUID.randomUUID().toString().substring(0,8)+extension;
    }
    static final class Saved {
        final Uri uri;
        final String name;
        Saved(Uri uri,String name){this.uri=uri;this.name=name;}
    }
    private byte[] copy(InputStream in,OutputStream out) throws Exception {
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        byte[] buf=new byte[32768];int n;
        while((n=in.read(buf))!=-1){digest.update(buf,0,n);if(out!=null)out.write(buf,0,n);}
        return digest.digest();
    }
    interface OnCreate{void record(Saved created)throws Exception;}
    Saved publish(File stage,String name,String mime,OnCreate journal) throws Exception {
        if(Build.VERSION.SDK_INT<29){
            File dir=directory();
            if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("directory");
            File partial=File.createTempFile(".ledger-",".part",dir),dest=new File(dir,name);
            try{
                if(journal!=null)journal.record(new Saved(Uri.fromFile(dest),name));
                byte[] expected;
                try(InputStream in=new FileInputStream(stage);FileOutputStream out=new FileOutputStream(partial)){
                    expected=copy(in,out);out.getFD().sync();
                }
                try(InputStream in=new FileInputStream(partial)){verify(expected,in);}
                Files.move(partial.toPath(),dest.toPath());
                return new Saved(Uri.fromFile(dest),name);
            }finally{partial.delete();}
        }
        ContentValues v=new ContentValues();
        v.put(NAME,name);v.put("mime_type",mime);v.put(PATH,FOLDER);v.put(PENDING,1);
        Uri uri=resolver.insert(collection(),v);
        if(uri==null)throw new IOException("create");
        boolean complete=false;
        try{
            try(Cursor c=resolver.query(uri,new String[]{NAME},null,null,null)){
                if(c!=null&&c.moveToFirst())name=c.getString(0);
            }
            if(journal!=null)journal.record(new Saved(uri,name));
            byte[] expected;
            try(InputStream in=new FileInputStream(stage);OutputStream out=resolver.openOutputStream(uri,"w")){
                if(out==null)throw new IOException("write");
                expected=copy(in,out);
            }
            try(InputStream in=resolver.openInputStream(uri)){verify(expected,in);}
            v.clear();v.put(PENDING,0);
            if(resolver.update(uri,v,null,null)!=1)throw new IOException("publish");
            complete=true;return new Saved(uri,name);
        }finally{if(!complete)resolver.delete(uri,null,null);}
    }
    private void verify(byte[] expected,InputStream in)throws Exception{
        if(in==null||!MessageDigest.isEqual(expected,copy(in,null)))throw new IOException("checksum");
    }
    boolean removeAuto(JSONObject record){
        try{
            Uri uri=Uri.parse(record.getString("uri"));String name=record.getString("name");
            if(!name.startsWith("自动备份-"))return false;
            if(Build.VERSION.SDK_INT<29){
                File file=new File(directory(),name);
                if(!uri.equals(Uri.fromFile(file))||!directory().getCanonicalFile().equals(file.getCanonicalFile().getParentFile()))return false;
                return !file.exists()||file.delete();
            }
            if(!ContentUris.withAppendedId(collection(),ContentUris.parseId(uri)).equals(uri))return false;
            resolver.delete(uri,PATH+"=? AND "+NAME+"=?",new String[]{FOLDER,name});
            return true;
        }catch(Exception e){return false;}
    }
    private void add(List<JSONObject> list,Uri uri,String name,long time,boolean legacy)throws JSONException{
        list.add(new JSONObject().put("uri",uri.toString()).put("name",name).put("time",time).put("legacy",legacy));
    }
    JSONArray backups() throws Exception{
        List<JSONObject> list=new ArrayList<>();
        if(Build.VERSION.SDK_INT>=29){
            Uri base=collection();
            try(Cursor c=resolver.query(base,new String[]{"_id",NAME,"date_modified"},PATH+"=? AND "+PENDING+"=0 AND ("+NAME+" LIKE ? OR "+NAME+" LIKE ?)",
                    new String[]{FOLDER,"%.ledger","%.ledger.bin"},"date_modified DESC,_id DESC")){
                if(c==null)throw new IOException("list");
                while(c.moveToNext())add(list,ContentUris.withAppendedId(base,c.getLong(0)),c.getString(1),c.getLong(2)*1000L,false);
            }
            // Older manual exports used this default name in a user-selected location.
            try(Cursor c=resolver.query(base,new String[]{"_id",NAME,"date_modified",PATH},PATH+"<>? AND "+PENDING+"=0 AND ("+NAME+" LIKE ? OR "+NAME+" LIKE ?)",
                    new String[]{FOLDER,"日常账本备份-%.ledger","日常账本备份-%.ledger.bin"},null)){
                if(c!=null)while(c.moveToNext())add(list,ContentUris.withAppendedId(base,c.getLong(0)),c.getString(3)+c.getString(1),c.getLong(2)*1000L,true);
            }
        }else{
            File[] files=directory().listFiles();
            if(files!=null)for(File file:files)if(file.isFile()&&file.getName().endsWith(".ledger"))
                add(list,Uri.fromFile(file),file.getName(),file.lastModified(),false);
        }
        // 1.8 stored the exact, previously granted document URIs of its automatic snapshots.
        for(String key:prefs.getAll().keySet())if(key.startsWith("files:content://")){
            JSONArray history=new JSONArray(prefs.getString(key,"[]"));
            for(int i=0;i<history.length();i++){
                JSONObject row=history.getJSONObject(i);
                add(list,Uri.parse(row.getString("uri")),"旧版自动备份 · "+row.getString("day"),0,true);
            }
        }
        list.sort((a,b)->Long.compare(b.optLong("time"),a.optLong("time")));
        return new JSONArray(list);
    }
}
