package cn.richang.ledger;

import android.app.PendingIntent;
import android.appwidget.*;
import android.content.*;
import android.database.Cursor;
import android.widget.RemoteViews;
import java.time.YearMonth;
import java.util.Locale;
import java.util.Map;
import java.math.BigDecimal;
import android.view.View;
import android.text.SpannableString;
import android.text.style.RelativeSizeSpan;
import android.text.Spanned;

public class MonthWidget extends AppWidgetProvider {
    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context,intent);
        String action = intent.getAction();
        if (Intent.ACTION_DATE_CHANGED.equals(action) || Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) refresh(context);
    }
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {refresh(context);}
    static CharSequence amount(long cents) {
        String value = BigDecimal.valueOf(cents, 2).toPlainString();
        SpannableString text = new SpannableString(value);
        text.setSpan(new RelativeSizeSpan(.72f), value.indexOf('.'), value.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return text;
    }
    static int icon(String name) {
        switch (name) {
            case "社交": return R.drawable.ic_social;
            case "旅行": return R.drawable.ic_travel;
            case "烟酒": return R.drawable.ic_wine;
            case "数码": return R.drawable.ic_digital;
            case "汽车": return R.drawable.ic_car;
            case "医疗": return R.drawable.ic_health;
            case "书籍": return R.drawable.ic_books;
            case "学习": return R.drawable.ic_study;
            case "宠物": return R.drawable.ic_pet;
            case "礼金": return R.drawable.ic_cashgift;
            case "礼物": return R.drawable.ic_gift;
            case "办公": return R.drawable.ic_office;
            case "维修": return R.drawable.ic_repair;
            case "捐赠": return R.drawable.ic_donate;
            case "彩票": return R.drawable.ic_ticket;
            case "亲友": return R.drawable.ic_family;
            case "快递": return R.drawable.ic_parcel;
            case "餐饮":
            case "早餐":
            case "午餐":
            case "晚餐": return R.drawable.ic_meal;
            case "零食": return R.drawable.ic_snack;
            case "购物": return R.drawable.ic_shop;
            case "日用": return R.drawable.ic_paper;
            case "交通": return R.drawable.ic_bus;
            case "蔬菜": return R.drawable.ic_carrot;
            case "水果": return R.drawable.ic_fruit;
            case "运动": return R.drawable.ic_sport;
            case "娱乐": return R.drawable.ic_mic;
            case "通讯": return R.drawable.ic_phone;
            case "服饰": return R.drawable.ic_shirt;
            case "美容": return R.drawable.ic_brush;
            case "住房": return R.drawable.ic_home;
            case "居家": return R.drawable.ic_sofa;
            case "孩子":
            case "长辈": return R.drawable.ic_face;
            case "工资":
            case "奖金":
            case "其他收入": return R.drawable.ic_wallet;
            case "其他支出":
            case "自定义": return R.drawable.ic_more;
            default: return R.drawable.ic_more;
        }
    }
    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context,MonthWidget.class);
        if (manager.getAppWidgetIds(component).length==0) return;
        java.time.LocalDate today=java.time.LocalDate.now();
        YearMonth month = YearMonth.from(today);
        MonthTotals totals = new MonthTotals();
        Books books = Books.get(context);
        try (Cursor c=books.getReadableDatabase().rawQuery(
            "SELECT kind,category,SUM(cents-refund-reimbursement) FROM entries WHERE "+Catalog.SCOPE+" AND day>=? AND day<? GROUP BY kind,category",
            new String[]{month.atDay(1).toString(),month.plusMonths(1).atDay(1).toString()})) {
            while(c.moveToNext()) {
                if(c.getLong(2)>0)totals.add(c.getString(0), c.getString(1), c.getLong(2));
            }
        }
        long budget = books.monthlyBudget();
        String titleText = month.getYear()+"年"+month.getMonthValue()+"月";
        boolean hidden=Privacy.maskWidgets(context);
        if(!hidden)titleText=Catalog.title(books.getReadableDatabase())+" · "+titleText;
        if (budget > 0 && !hidden) {
            long remain = budget - totals.expense;
            String moneyStr = BigDecimal.valueOf(Math.abs(remain), 2).stripTrailingZeros().toPlainString();
            titleText += remain >= 0 ? " · 预算余 " + moneyStr : " · 超支 " + moneyStr;
            int daysLeft=month.lengthOfMonth()-today.getDayOfMonth()+1;
            long daily=Math.max(0,remain)/daysLeft;
            titleText+=" · 每日 ¥"+BigDecimal.valueOf(daily,2).toPlainString();
        }
        RemoteViews view=new RemoteViews(context.getPackageName(),R.layout.widget);
        view.setTextViewText(R.id.title,titleText);
        view.setTextViewText(R.id.income,hidden?"••••":amount(totals.income));
        view.setTextViewText(R.id.expense,hidden?"••••":amount(totals.expense));
        view.setTextViewText(R.id.balance,hidden?"••••":amount(totals.income-totals.expense));
        view.setViewVisibility(R.id.empty, totals.expense == 0 ? View.VISIBLE : View.GONE);
        view.removeAllViews(R.id.ranks);
        if(!Privacy.locked(context))for (Map.Entry<String,Long> item : totals.topCategories()) {
            RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.rank_row);
            double share = (double)item.getValue() / totals.expense;
            row.setImageViewResource(R.id.icon,icon(item.getKey()));
            row.setTextViewText(R.id.name,item.getKey()+String.format(Locale.ROOT," %.1f%%",share*100));
            row.setTextViewText(R.id.value,hidden?"••••":BigDecimal.valueOf(item.getValue(),2).stripTrailingZeros().toPlainString());
            row.setProgressBar(R.id.bar,1000,Math.max(1,(int)Math.round(share*1000)),false);
            view.addView(R.id.ranks,row);
        }
        Intent open=new Intent(context,LedgerActivity.class).setAction(LedgerActivity.ADD).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        view.setOnClickPendingIntent(R.id.widget,PendingIntent.getActivity(context,1,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT));
        manager.updateAppWidget(component,view);
    }
}
