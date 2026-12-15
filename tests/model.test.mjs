import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function loadScripts(files) {
    const sandbox = {
        console,
        Intl,
        Date,
        Math,
        Number,
        BigInt,
        Map,
        Set,
        Object,
        Array,
        String,
        Error,
        document: { addEventListener() {} },
        window: { addEventListener() {} },
    };
    vm.createContext(sandbox);
    for (const file of files) {
        const code = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
        vm.runInContext(code, sandbox, { filename: file });
    }
    return sandbox;
}

const ctx = loadScripts(['assets/model.js', 'assets/exchange.js', 'assets/tools.js', 'assets/insights.js']);

test('calculate handles exact decimal arithmetic and precedence', () => {
    assert.equal(ctx.calculate('0.1+0.2'), 30);
    assert.equal(ctx.calculate('12.5×3+1.25'), 3875);
    assert.equal(ctx.calculate('100÷3'), 3333);
    assert.equal(ctx.calculate('200÷3'), 6667);
    assert.equal(ctx.calculate('.5+.25'), 75);
    assert.equal(ctx.calculate('10＋20−5×2'), 2000);
});

test('calculate rejects invalid expressions, zero division, and overflow', () => {
    assert.throws(() => ctx.calculate(''), /请输入完整的算式/);
    assert.throws(() => ctx.calculate('10+'), /请输入完整的算式/);
    assert.throws(() => ctx.calculate('10/0'), /除数不能为零/);
    assert.throws(() => ctx.calculate('10000000000'), /金额超过单笔上限/);
});

test('totals computes income, expense, and balance in cents', () => {
    const res = ctx.totals([
        { kind: 'in', cents: 500000 },
        { kind: 'out', cents: 12345 },
        { kind: 'out', cents: 655 },
    ]);
    assert.deepEqual({ ...res }, { income: 500000, expense: 13000, balance: 487000 });
});

test('exchange fraction and convertedUnits round accurately across currencies', () => {
    assert.equal(ctx.converted('10', 1, 7.25, 2), '72.50');
    assert.equal(ctx.converted('1', 7.25, 1, 2), '0.14');
    assert.equal(ctx.converted('1000', 150, 7.2, 2), '48.00');
    assert.equal(ctx.converted('1', 1, 150.4, 0), '150');
    assert.equal(ctx.converted('1', 1, 150.5, 0), '151');
    assert.equal(ctx.convertedUnits('10', 1, 7.256, 2), 7256n);
});

test('fxCnyCents converts non-CNY pairs accurately to CNY cents', () => {
    const quote = { rates: { USD: 1, CNY: 7.2, EUR: 0.9 } };
    assert.equal(ctx.fxCnyCents({ quote, from: 'USD', to: 'CNY', amount: '10' }), 7200);
    assert.equal(ctx.fxCnyCents({ quote, from: 'EUR', to: 'USD', amount: '9' }), 7200);
    assert.equal(ctx.fxCnyCents({ quote, from: 'USD', to: 'CNY', amount: 'abc' }), 0);
});

test('preferredMeal selects breakfast, lunch, or dinner by time and falls back when hidden', () => {
    const all = ['早餐', '午餐', '晚餐'];
    assert.equal(ctx.preferredMeal(all, 7, 30), '早餐');
    assert.equal(ctx.preferredMeal(all, 10, 29), '早餐');
    assert.equal(ctx.preferredMeal(all, 10, 30), '午餐');
    assert.equal(ctx.preferredMeal(all, 13, 0), '午餐');
    assert.equal(ctx.preferredMeal(all, 16, 29), '午餐');
    assert.equal(ctx.preferredMeal(all, 16, 30), '晚餐');
    assert.equal(ctx.preferredMeal(all, 21, 0), '晚餐');
    assert.equal(ctx.preferredMeal(['午餐', '晚餐'], 8, 0), '午餐');
    assert.equal(ctx.preferredMeal([], 12, 0), '');
});

test('appendExpressionKey prevents duplicate dots, replaces trailing operators, and handles replace mode', () => {
    assert.equal(ctx.appendExpressionKey('', '＋'), '');
    assert.equal(ctx.appendExpressionKey('', '.'), '0.');
    assert.equal(ctx.appendExpressionKey('15＋', '−'), '15−');
    assert.equal(ctx.appendExpressionKey('15−', '×'), '15×');
    assert.equal(ctx.appendExpressionKey('12.5', '.'), '12.5');
    assert.equal(ctx.appendExpressionKey('12.5＋3', '.'), '12.5＋3.');
    assert.equal(ctx.appendExpressionKey('12.5＋', '.'), '12.5＋0.');
    assert.equal(ctx.appendExpressionKey('25.00', '8', true), '8');
    assert.equal(ctx.appendExpressionKey('25.00', '.', true), '0.');
    assert.equal(ctx.appendExpressionKey('25.00', '＋', true), '25.00＋');
    assert.equal(ctx.appendExpressionKey('12.5', '⌫'), '12.');
});

test('all frontend asset scripts parse without syntax errors', () => {
    const scripts = [
        'assets/model.js',
        'assets/icons.js',
        'assets/analytics.js',
        'assets/statements.js',
        'assets/interactions.js',
        'assets/pickers.js',
        'assets/exchange.js',
        'assets/category-drag.js',
        'assets/tools.js',
        'assets/insights.js',
        'assets/annual.js',
        'assets/journal.js',
        'assets/library.js',
        'assets/book.js',
    ];
    for (const file of scripts) {
        const code = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
        assert.doesNotThrow(() => new vm.Script(code, { filename: file }));
    }
});

test('budget includes today, rounds down in fen and handles leap years and overspending', () => {
    assert.deepEqual({...ctx.dailyBudget(100, 0, '2024-02', '2024-02-27')}, {days:3,cents:33});
    assert.equal(ctx.dailyBudget(100, 300, '2024-02', '2024-02-29').cents, 0);
    assert.equal(ctx.dailyBudget(100, 45, '2025-02', '2025-02-28').cents, 55);
    assert.equal(ctx.dailyBudget(100, 0, '2026-01', '2026-02-01'), null);
    assert.equal(ctx.dailyBudget(0, 0, '2026-01', '2026-01-31'), null);
    assert.equal(ctx.crossedThreshold(100,79,80),80);
    assert.equal(ctx.crossedThreshold(100,80,90),90);
    assert.equal(ctx.crossedThreshold(100,30,101),100);
    assert.equal(ctx.crossedThreshold(100,81,89),0);
});

test('calendar ignores future blanks, counts income as logged and aggregates same-day expenses', () => {
    const days=['2026-12-11','2026-12-12','2026-12-13','2026-12-14'];
    const rows=[{day:days[0],kind:'out',cents:100},{day:days[0],kind:'out',cents:215},
        {day:days[1],kind:'in',cents:10000}];
    const stats=ctx.heatStats(days,rows,days[2]);
    assert.equal(stats.peak,315);
    assert.equal(stats.peakDay,days[0]);
    assert.equal(stats.longest,2);
    assert.equal(stats.noSpend,2);
});

test('meal analysis separates income and snacks and averages multiple meals per day', () => {
    const days=['2026-12-11','2026-12-12','2026-12-13'];
    const rows=[{day:days[0],kind:'out',group:'餐饮',cents:300},
        {day:days[1],kind:'out',group:'餐饮',cents:215},
        {day:days[1],kind:'out',group:'餐饮',cents:200},
        {day:days[1],kind:'in',group:'餐饮',cents:9999},
        {day:days[1],kind:'out',group:'零食',cents:9999}];
    const {meals,weekdays,weekends}=ctx.mealBreakdown(days,rows,days[1]);
    assert.deepEqual({...weekdays},{days:1,spent:300});
    assert.deepEqual({...weekends},{days:1,spent:415});
    assert.deepEqual([...ctx.mealTrend(days,meals)],[300,208,0]);
});

test('duplicate warning undoes only the newly saved uid and leaves older entries alone', () => {
    const ui=loadScripts(['assets/tools.js']);
    const removed=[];
    let undo;
    ui.Ledger={duplicate:id=>id===9,remove:uid=>{removed.push(uid);return true}};
    ui.actionNotice=(message,label,callback)=>{
        assert.match(message,/可能重复/);
        assert.equal(label,'撤销本笔');
        undo=callback;
    };
    ui.money=cents=>(cents/100).toFixed(2);
    ui.topPage=()=>null;
    ui.$=()=>({hidden:true});
    ui.renderRoute=()=>{};
    ui.notice=()=>{};
    const item={category:'早餐',cents:700};
    assert.equal(ui.duplicateNotice({...item,id:8,uid:'earlier'},''),false);
    assert.equal(ui.duplicateNotice({...item,id:9,uid:'latest'},''),true);
    assert.deepEqual(removed,[]);
    undo();
    assert.deepEqual(removed,['latest']);
});

const annual = loadScripts(['assets/model.js','assets/annual.js']);

test('年度报告按同一日期截止，闰日取去年二月末，往年按全年', () => {
    const leap=annual.annualBounds('2024','2024-02-29');
    assert.deepEqual([...leap.current],['2024-01-01','2024-02-29']);
    assert.deepEqual([...leap.prior],['2023-01-01','2023-02-28']);
    assert.equal(annual.annualBounds('2025','2025-02-28').prior[1],'2024-02-28');
    assert.equal(annual.annualBounds('2026','2026-01-01').prior[1],'2025-01-01');
    assert.equal(annual.annualBounds('2025','2026-07-11').current[1],'2025-12-31');
});

test('同日多笔只算一天，收支分开，餐饮按组汇总', () => {
    const report=annual.annualSummary([
        {day:'2025-01-01',kind:'out',category:'早餐',group:'餐饮',cents:105},
        {day:'2025-01-01',kind:'in',group:'工资',cents:1000},
        {day:'2025-12-31',kind:'out',category:'晚餐',group:'餐饮',cents:295}
    ]);
    assert.equal(report.days,2);
    assert.equal(report.count,3);
    assert.equal(report.balance,600);
    assert.equal(report.rate,'60.0%');
    assert.equal(report.months[11].expense,295);
    assert.equal(report.months[0].income,1000);
    assert.equal(report.months[5].expense,0);
    assert.equal(report.groups.out.get('餐饮'),400);
});

test('分类对比保留今年新增和去年独有的分类，收支同名不串账', () => {
    const row=(group,cents,kind='out')=>({day:'2025-05-07',kind,group,cents});
    const a=annual.annualSummary([row('礼金',150),row('礼金',80,'in'),row('日用',90)]);
    const b=annual.annualSummary([row('礼金',200),row('交通',50)]);
    const list=annual.annualCategories(a,b,'out');
    assert.deepEqual(Array.from(list,r=>[r.name,r.delta]),[['礼金',-50],['日用',90],['交通',-50]]);
    assert.equal(annual.annualCategories(a,b,'in')[0].value,80);
    assert.equal(a.rate,'-200.0%');
    assert.equal(b.rate,'—');
    assert.equal(annual.annualSummary([]).rate,'—');
    assert.equal(annual.annualDelta(0),'持平');
});

test('累计退款与报销按分抵扣，允许全额和撤销', () => {
    assert.deepEqual({...annual.adjustment(105,' .50 ','0.55')},{refund:50,paid:55,net:0});
    assert.equal(annual.adjustment(1000,'','').net,1000);
    assert.equal(annual.adjustment(99999999999,'999999999.98','.01').net,0);
    assert.equal(annual.adjustment(310,'1.2','1.89').net,1);
});

test('超额抵扣、负数、非法输入或超过两位小数不能保存', () => {
    for(const value of ['1.23','-0.01','0.001','1e9','NaN','.','1+2','1,000']){
        assert.throws(()=>annual.adjustment(123,value,'0.01'));
    }
});

test('金额遮挡不影响统计，年度报告保留已全额退回的类别', () => {
    const app=loadScripts(['assets/model.js','assets/analytics.js','assets/annual.js']);
    const report=app.annualSummary([{day:'2026-01-01',kind:'out',group:'交通',cents:0,original:2000}]);
    assert.ok(report.groups.out.has('交通'));
    assert.equal(report.expense,0);
    vm.runInContext('amountsHidden=true',app);
    assert.equal(vm.runInContext('money(12345)',app),'••••');
    assert.equal(vm.runInContext('numberText(12345)',app),'••••');
    assert.equal(app.totals([{kind:'out',cents:580}]).balance,-580);
});

test('portfolio includes folded books, net expenses and empty books', () => {
    const lib=loadScripts(['assets/library.js']);
    assert.equal(lib.portfolioBalance([]),0);
    assert.equal(lib.portfolioBalance([
        {active:true,income:900,expense:1100},
        {folded:true,income:700,expense:600},
        {income:0,expense:0}
    ]),-100);
});

test('book switch clears stale filters and undo state before restoring the new draft', () => {
    const ctx=loadScripts(['assets/library.js']);
    vm.runInContext(`
        let events=[],pages=[{type:'receipt'}],rows=[1],tab='chart',scale='year',date='',chart={group:'餐饮'},
            homeScroll=200,searchAll=true,explicitDateFilter=true,selectedRange=['a','b'],searchTimer=55,
            lastDraft='old',edit={},editorSeed={},category='早餐',kind='in';
        const $=()=>({classList:{remove(){}},replaceChildren(){}}),show=()=>{},localISO=()=>'2026-01-01',
            clearTimeout=()=>{},dismissActionNotice=()=>events.push('undo'),dismissRowMenu=()=>{},dismissTip=()=>{};
        document.querySelectorAll=()=>[];
        bookTitle=()=>events.push('title');
        function renderRoute(){ events.push('render') }
        function resumeDraft(){ events.push('draft') }
        resetBookState();
    `,ctx);
    assert.equal(vm.runInContext("events.join(',')",ctx),'undo,title,render,draft');
    assert.equal(vm.runInContext("!pages.length&&!rows.length&&!searchAll&&!selectedRange&&!edit&&!lastDraft&&!chart.group&&tab==='detail'&&scale==='month'",ctx),true);
});

const journal=loadScripts(['assets/model.js','assets/analytics.js','assets/journal.js']);
test('随手记按短句分笔并保留日期、金额和方向',()=>{
    const list=journal.parseJots('昨天早饭8，午饭18.5 晚餐20；地铁3\n工资6,000元','2026-01-01');
    assert.deepEqual(Array.from(list,r=>[r.category,r.kind,r.amount]),[
        ['早餐','out','8'],['午餐','out','18.5'],['晚餐','out','20'],['交通','out','3'],['工资','in','6000']]);
    assert.equal(list[0].day,'2025-12-31');
    assert.equal(list[1].day,'2026-01-01');
    assert.equal(journal.parseJots('食堂 12','2024-01-01',17,0)[0].category,'晚餐');
    assert.equal(journal.parseJots('收红包100')[0].kind,'in');
    assert.equal(journal.parseJots('发红包100')[0].kind,'out');
});
test('没有可靠金额时保持待核对，不把数量当成金额',()=>{
    for(const raw of ['咖啡','花了1.231','买3个','报销100','退款200','2月30日地铁3','打车12+5']){
        assert.equal(journal.parseJots(raw,'2026-12-15')[0].amount,'',raw);
    }
    assert.equal(journal.parseJots('2月30日地铁3','2026-12-15')[0].day,'');
    assert.equal(journal.parseJots('买了2杯奶茶20元')[0].amount,'20');
    assert.equal(journal.parseJots('地铁3，500元工资').length,2);
    assert.equal(journal.parseJots('2024-02-29 打车30元')[0].day,'2024-02-29');
});
test('时光机正确处理月末、跨年和闰日',()=>{
    assert.equal(journal.memoryDates('2024-02-29')[3][1],'2023-02-28');
    assert.equal(journal.memoryDates('2024-03-31')[2][1],'2024-02-29');
    assert.equal(journal.memoryDates('2026-01-01')[1][1],'2025-12-25');
});
test('加权预测包含零支出日，跳过收入与已录入的未来日期',()=>{
    const row=(n,cents,kind='out')=>({day:'2024-01-'+String(n).padStart(2,'0'),cents,kind});
    const f=journal.spendingForecast([row(1,500),row(6,400),row(10,600),row(4,900,'in')],'2024-01-07');
    assert.deepEqual([...f.averages],[100,200]);
    assert.equal(f.estimate,900+600+17*100+6*200);
    assert.equal(journal.spendingForecast([row(1,100)],'2024-01-01').estimate,3100);
    assert.equal(journal.spendingForecast([row(1,100)],'2024-01-31').estimate,100);
    assert.equal(journal.spendingForecast([],'2024-02-29').estimate,0);
});
