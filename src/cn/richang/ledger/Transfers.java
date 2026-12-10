package cn.richang.ledger;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import org.json.JSONArray;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.math.BigDecimal;

/** Versioned UTF-8 backup. Each line is a JSON array. A final digest detects incomplete files. */
final class Transfers {
    private static final String FORMAT="cn.richang.ledger.backup";
    private static final String EXPENSES="SELECT uid,day,kind,category,cents,note,tag FROM entries ORDER BY id";

    static void backup(SQLiteDatabase db,OutputStream stream) throws Exception {
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try(BufferedWriter out=new BufferedWriter(new OutputStreamWriter(stream,StandardCharsets.UTF_8))){
            out.write(new JSONArray().put(FORMAT).put(3).toString());out.write('\n');
            db.beginTransactionNonExclusive();
            try {
                writeRows(db,out,digest,"entry",EXPENSES);
                writeRows(db,out,digest,"category","SELECT kind,name FROM category_list ORDER BY rowid");
                writeRows(db,out,digest,"hidden","SELECT kind,name FROM hidden_categories ORDER BY rowid");
                writeRows(db,out,digest,"pin","SELECT kind,name FROM pins ORDER BY rowid");
                writeRows(db,out,digest,"order","SELECT kind,name FROM category_order ORDER BY rowid");
                writeRows(db,out,digest,"note","SELECT note FROM note_history ORDER BY seq");
                out.write(new JSONArray().put("end").put(hex(digest.digest())).toString());out.write('\n');
                db.setTransactionSuccessful();
            } finally {db.endTransaction();}
        }
    }
    private static void writeRows(SQLiteDatabase db,BufferedWriter out,MessageDigest digest,String type,String sql) throws Exception {
        try(Cursor c=db.rawQuery(sql,null)){
            while(c.moveToNext()){
                JSONArray row=new JSONArray().put(type);
                for(int i=0;i<c.getColumnCount();i++)row.put(c.getString(i));
                String line=row.toString()+"\n";
                digest.update(line.getBytes(StandardCharsets.UTF_8));out.write(line);
            }
        }
    }
    private static String hex(byte[] bytes){
        StringBuilder s=new StringBuilder();
        for(byte b:bytes)s.append(Character.forDigit((b>>4)&15,16)).append(Character.forDigit(b&15,16));
        return s.toString();
    }
    private static void require(boolean ok) throws IOException {
        if(!ok)throw new IOException("Invalid backup");
    }
    private static String field(JSONArray row,int n,int max) throws Exception {
        Object raw=row.get(n);require(raw instanceof String && ((String)raw).length()<=max);return (String)raw;
    }
    private static String kind(JSONArray row,int n) throws Exception {
        String value=field(row,n,3);require("in".equals(value)||"out".equals(value));return value;
    }
    private static String category(JSONArray row,int n) throws Exception {
        String name=field(row,n,16);require(!name.trim().isEmpty());return name;
    }
    static String restore(SQLiteDatabase db,InputStream stream) throws Exception {
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        int added=0,existing=0;
        try(BufferedReader in=new BufferedReader(new InputStreamReader(stream,StandardCharsets.UTF_8))){
            String first=in.readLine();require(first!=null);
            JSONArray header=new JSONArray(first);
            int version=header.getInt(1);
            require(FORMAT.equals(header.getString(0))&&version>=1&&version<=3);
            db.beginTransaction();
            try {
                while(true){
                    String line=in.readLine();require(line!=null);
                    JSONArray row=new JSONArray(line);
                    String type=row.getString(0);
                    if(type.equals("end")){
                        require(row.length()==2 && hex(digest.digest()).equals(row.getString(1)) && in.readLine()==null);
                        break;
                    }
                    digest.update((line+"\n").getBytes(StandardCharsets.UTF_8));
                    if(type.equals("entry")){
                        require(row.length()==8);
                        String uid=field(row,1,32),day=field(row,2,10);
                        require(uid.matches("[0-9a-f]{32}") && day.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}") && day.equals(LocalDate.parse(day).toString()));
                        long cents=Long.parseLong(field(row,5,11));require(cents>0&&cents<=99999999999L);
                        ContentValues values=new ContentValues();
                        values.put("uid",uid);values.put("day",day);values.put("kind",kind(row,3));
                        values.put("category",category(row,4));values.put("cents",cents);
                        values.put("note",field(row,6,300));values.put("tag",row.getString(7));
                        try(Cursor c=db.rawQuery("SELECT 1 FROM entries WHERE uid=?",new String[]{uid})){
                            if(c.moveToFirst()){existing++;continue;}
                        }
                        db.insertOrThrow("entries",null,values);added++;
                    }else if(type.equals("category")||type.equals("hidden")||(version>=2&&type.equals("pin"))||(version>=3&&type.equals("order"))){
                        require(row.length()==3);
                        String table=type.equals("order")?"category_order":type.equals("pin")?"pins":type.equals("hidden")?"hidden_categories":"category_list";
                        db.execSQL("INSERT OR IGNORE INTO "+table+"(kind,name) VALUES(?,?)",new Object[]{kind(row,1),category(row,2)});
                    }else if(type.equals("note")){
                        require(row.length()==2);
                        db.execSQL("INSERT OR IGNORE INTO note_history(note) VALUES(?)",new Object[]{field(row,1,300)});
                    }else throw new IOException("Unknown record");
                }
                db.setTransactionSuccessful();
            } finally {db.endTransaction();}
        }
        return "已导入 "+added+" 笔，已有 "+existing+" 笔";
    }
    private static String csvCell(String value){
        // Preserve text as text when a spreadsheet opens the report.
        String trimmed=value.trim();
        if(!trimmed.isEmpty() && "=+-@".indexOf(trimmed.charAt(0))>=0)value="'"+value;
        return "\""+value.replace("\"","\"\"")+"\"";
    }
    static void report(SQLiteDatabase db,OutputStream stream,String start,String end,String search) throws Exception {
        String sql="SELECT day,kind,category,cents,note FROM entries WHERE day BETWEEN ? AND ? AND instr(lower(note),lower(?))>0 ORDER BY day DESC,id DESC";
        try(BufferedWriter out=new BufferedWriter(new OutputStreamWriter(stream,StandardCharsets.UTF_8));
            Cursor c=db.rawQuery(sql,new String[]{start,end,search})){
            out.write("\ufeff日期,类型,类别,金额（元）,备注\r\n");
            while(c.moveToNext()){
                out.write(c.getString(0)+","+("in".equals(c.getString(1))?"收入":"支出")+","+csvCell(c.getString(2))+","+
                    BigDecimal.valueOf(c.getLong(3),2).toPlainString()+","+csvCell(c.getString(4))+"\r\n");
            }
        }
    }
}
