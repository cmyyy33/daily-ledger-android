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
import java.util.HashMap;
import java.util.Map;

/** Versioned UTF-8 backup. Each line is a JSON array. A final digest detects incomplete files. */
final class Transfers {
    private static final String FORMAT="cn.richang.ledger.backup";
    private static final String EXPENSES="SELECT uid,day,kind,category,cents,note,tag,refund,reimbursement FROM entries ORDER BY id";

    static void backup(SQLiteDatabase db,OutputStream stream) throws Exception {
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try(BufferedWriter out=new BufferedWriter(new OutputStreamWriter(stream,StandardCharsets.UTF_8))){
            out.write(new JSONArray().put(FORMAT).put(8).toString());out.write('\n');
            db.beginTransactionNonExclusive();
            try {
                try(Cursor books=db.rawQuery("SELECT id,name,selected,folded FROM books ORDER BY rowid",null)){
                    while(books.moveToNext()){
                        String id=books.getString(0);
                        String marker=new JSONArray().put("book").put(id).put(books.getString(1))
                                .put(books.getString(2)).put(books.getString(3)).toString()+"\n";
                        digest.update(marker.getBytes(StandardCharsets.UTF_8));
                        out.write(marker);
                        writeRows(db,out,digest,id,"entry",EXPENSES);
                        writeRows(db,out,digest,id,"category","SELECT kind,name FROM category_list ORDER BY rowid");
                        writeRows(db,out,digest,id,"hidden","SELECT kind,name FROM hidden_categories ORDER BY rowid");
                        writeRows(db,out,digest,id,"pin","SELECT kind,name FROM pins ORDER BY rowid");
                        writeRows(db,out,digest,id,"order","SELECT kind,name FROM category_order ORDER BY position ASC, rowid ASC");
                        writeRows(db,out,digest,id,"note","SELECT note FROM note_history ORDER BY seq");
                        writeRows(db,out,digest,id,"recurring",Recurring.SELECT+" ORDER BY rowid");
                        writeRows(db,out,digest,id,"template","SELECT uid,kind,category,cents,note FROM templates ORDER BY position,rowid");
                        writeRows(db,out,digest,id,"setting","SELECT key,value FROM settings ORDER BY key");
                    }
                }
                out.write(new JSONArray().put("end").put(hex(digest.digest())).toString());out.write('\n');
                db.setTransactionSuccessful();
            } finally {db.endTransaction();}
        }
    }
    private static void writeRows(SQLiteDatabase db,BufferedWriter out,MessageDigest digest,String id,String type,String sql) throws Exception {
        sql=sql.replace(" ORDER BY "," WHERE book_id=? ORDER BY ");
        try(Cursor c=db.rawQuery(sql,new String[]{id})){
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
        return restore(db,stream,false);
    }
    static String restore(SQLiteDatabase db,InputStream stream,boolean replace) throws Exception {
        return restore(db,stream,replace,null);
    }
    static String restore(SQLiteDatabase db,InputStream stream,boolean replace,String expectedBook) throws Exception {
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        int added=0,existing=0;
        Map<String,Integer> orderPos=new HashMap<>();
        try(BufferedReader in=new BufferedReader(new InputStreamReader(stream,StandardCharsets.UTF_8))){
            String first=in.readLine();require(first!=null);
            JSONArray header=new JSONArray(first);
            int version=header.getInt(1);
            require(FORMAT.equals(header.getString(0))&&version>=1&&version<=8);
            db.beginTransaction();
            try {
                require(expectedBook==null||expectedBook.equals(Catalog.current(db)));
                String target=version<8?Catalog.current(db):null,chosen=null;
                java.util.Set<String> seen=new java.util.HashSet<>();
                // A fresh install should open the imported book, not an extra empty default.
                boolean fresh=version==8&&!replace&&Catalog.pristine(db);
                if(replace||fresh){
                    for(String table:Catalog.TABLES)db.delete(table,version<8?Catalog.SCOPE:null,null);
                    if(version==8)db.delete("books",null,null);
                }
                while(true){
                    String line=in.readLine();require(line!=null);
                    JSONArray row=new JSONArray(line);
                    String type=row.getString(0);
                    if(type.equals("end")){
                        require(row.length()==2 && hex(digest.digest()).equals(row.getString(1)) && in.readLine()==null);
                        if(version==8){
                            require(chosen!=null);
                            if(replace||fresh)Catalog.select(db,chosen);
                        }
                        break;
                    }
                    digest.update((line+"\n").getBytes(StandardCharsets.UTF_8));
                    if(version==8&&type.equals("book")){
                        require(row.length()==5);
                        target=field(row,1,32);
                        String name=field(row,2,20),active=field(row,3,1),folded=field(row,4,1);
                        require(target.matches("[0-9a-f]{32}")&&seen.add(target)&&Catalog.validName(name)
                                &&active.matches("[01]")&&folded.matches("[01]"));
                        if(active.equals("1")){
                            require(chosen==null&&folded.equals("0"));
                            chosen=target;
                        }
                        if(!Catalog.exists(db,target)){
                            String base=name;
                            for(int n=2;Catalog.taken(db,name);n++){
                                require(!replace);
                                String suffix=" ("+n+")";
                                int end=Math.min(base.length(),20-suffix.length());
                                if(Character.isHighSurrogate(base.charAt(end-1)))end--;
                                name=base.substring(0,end)+suffix;
                            }
                            db.execSQL("INSERT INTO books VALUES(?,?,0,?)",new Object[]{target,name,folded});
                        }
                        orderPos.clear();
                        continue;
                    }
                    require(target!=null);
                    if(type.equals("entry")){
                        require(row.length()==(version>=7?10:8));
                        String uid=field(row,1,32),day=field(row,2,10);
                        require(uid.matches("[0-9a-f]{32}") && day.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}") && day.equals(LocalDate.parse(day).toString()));
                        long cents=Long.parseLong(field(row,5,11));require(cents>0&&cents<=99999999999L);
                        ContentValues values=new ContentValues();
                        values.put("book_id",target);values.put("uid",uid);values.put("day",day);values.put("kind",kind(row,3));
                        values.put("category",category(row,4));values.put("cents",cents);
                        values.put("note",field(row,6,300));values.put("tag",row.getString(7));
                        if(version>=7){
                            long refund=Long.parseLong(field(row,8,11)),paid=Long.parseLong(field(row,9,11));
                            require(refund>=0&&paid>=0&&refund+paid<=cents&&(refund+paid==0||"out".equals(row.getString(3))));
                            values.put("refund",refund);values.put("reimbursement",paid);
                        }
                        if(!replace){
                            try(Cursor c=db.rawQuery("SELECT 1 FROM entries WHERE book_id=? AND uid=?",new String[]{target,uid})){
                                if(c.moveToFirst()){existing++;continue;}
                            }
                        }
                        db.insertOrThrow("entries",null,values);added++;
                    }else if(version>=3&&type.equals("order")){
                        require(row.length()==3);
                        String k=kind(row,1),cat=category(row,2);
                        int pos=orderPos.getOrDefault(k,0);
                        orderPos.put(k,pos+1);
                        db.execSQL("INSERT OR IGNORE INTO category_order(book_id,kind,name,position) VALUES(?,?,?,?)",new Object[]{target,k,cat,pos});
                    }else if(type.equals("category")||type.equals("hidden")||(version>=2&&type.equals("pin"))){
                        require(row.length()==3);
                        String table=type.equals("pin")?"pins":type.equals("hidden")?"hidden_categories":"category_list";
                        db.execSQL("INSERT OR IGNORE INTO "+table+"(book_id,kind,name) VALUES(?,?,?)",new Object[]{target,kind(row,1),category(row,2)});
                    }else if(type.equals("note")){
                        require(row.length()==2);
                        db.execSQL("INSERT OR IGNORE INTO note_history(book_id,note) VALUES(?,?)",new Object[]{target,field(row,1,300)});
                    }else if(version>=6&&type.equals("recurring")){
                        require(row.length()==(version>=7?12:11));Recurring.restore(db,row,target);
                    }else if(version>=5&&type.equals("template")){
                        require(row.length()==6);
                        String uid=field(row,1,32);
                        long cents=Long.parseLong(field(row,4,11));
                        require(uid.matches("[0-9a-f]{32}")&&cents>0&&cents<=99999999999L);
                        db.execSQL("INSERT OR IGNORE INTO templates SELECT ?,?,?,?,?,?,COALESCE(MAX(position),-1)+1 FROM templates WHERE book_id=?",
                                new Object[]{target,uid,kind(row,2),category(row,3),cents,field(row,5,300),target});
                    }else if(version>=4&&type.equals("setting")){
                        require(row.length()==3);
                        String k=field(row,1,64),v=field(row,2,128);
                        if(replace)db.execSQL("INSERT OR REPLACE INTO settings(book_id,key,value) VALUES(?,?,?)",new Object[]{target,k,v});
                        else db.execSQL("INSERT OR IGNORE INTO settings(book_id,key,value) VALUES(?,?,?)",new Object[]{target,k,v});
                    }else throw new IOException("Unknown record");
                }
                db.setTransactionSuccessful();
            } finally {db.endTransaction();}
        }
        return replace?"已覆盖恢复 "+added+" 笔":"已导入 "+added+" 笔，已有 "+existing+" 笔";
    }
    private static String csvCell(String value){
        // Preserve text as text when a spreadsheet opens the report.
        String trimmed=value.trim();
        if(!trimmed.isEmpty() && "=+-@".indexOf(trimmed.charAt(0))>=0)value="'"+value;
        return "\""+value.replace("\"","\"\"")+"\"";
    }
    static void report(SQLiteDatabase db,OutputStream stream,String start,String end,String search) throws Exception {
        report(db,stream,start,end,search,Catalog.current(db));
    }
    static void report(SQLiteDatabase db,OutputStream stream,String start,String end,String search,String book) throws Exception {
        boolean all=start==null||start.isEmpty()||end==null||end.isEmpty();
        StringBuilder sql=new StringBuilder("SELECT day,kind,category,cents-refund-reimbursement,note,cents,refund,reimbursement FROM entries WHERE book_id=? AND ");
        sql.append(all?"1=1":"day BETWEEN ? AND ?");
        java.util.ArrayList<String> args=new java.util.ArrayList<>();
        args.add(book);
        if(!all){args.add(start);args.add(end);}
        Books.appendSearch(sql,args,search);
        sql.append(" ORDER BY day DESC,id DESC");
        try(BufferedWriter out=new BufferedWriter(new OutputStreamWriter(stream,StandardCharsets.UTF_8));
            Cursor c=db.rawQuery(sql.toString(),args.toArray(new String[0]))){
            out.write("\ufeff日期,类型,类别,净额（元）,备注,原金额（元）,退款（元）,报销（元）\r\n");
            while(c.moveToNext()){
                out.write(c.getString(0)+","+("in".equals(c.getString(1))?"收入":"支出")+","+csvCell(c.getString(2))+","+
                    BigDecimal.valueOf(c.getLong(3),2).toPlainString()+","+csvCell(c.getString(4))+","+
                    BigDecimal.valueOf(c.getLong(5),2).toPlainString()+","+BigDecimal.valueOf(c.getLong(6),2).toPlainString()+","+
                    BigDecimal.valueOf(c.getLong(7),2).toPlainString()+"\r\n");
            }
        }
    }
}
