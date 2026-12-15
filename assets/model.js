'use strict';
function calculate(source) {
    const expression = source.replace(/×/g,'*').replace(/÷/g,'/').replace(/＋/g,'+').replace(/−/g,'-').trim();
    const normalized = expression.replace(/(^|[+*/-])(?=\.\d)/g, operator => operator + '0');
    if (expression.length > 60 || !/^\d+(?:\.\d*)?(?:[+\-*/]\d+(?:\.\d*)?)*$/.test(normalized)) throw Error('请输入完整的算式');
    const tokens = normalized.match(/\d+(?:\.\d*)?|[+\-*/]/g);
    function decimal(token) {
        const [whole, fraction=''] = token.split('.');
        return [BigInt(whole+fraction), 10n ** BigInt(fraction.length)];
    }
    // Keep each term as a fraction. Round to fen once, after the final addition.
    let [n,d] = decimal(tokens[0]), sum=0n, denominator=1n;
    for(let i=1;i<tokens.length;i+=2) {
        const [next,base] = decimal(tokens[i+1]);
        switch(tokens[i]) {
            case '*': n*=next; d*=base; break;
            case '/':
                if(next===0n) throw Error('除数不能为零');
                n*=base; d*=next; break;
            default:
                sum=sum*d+n*denominator; denominator*=d;
                n=tokens[i]==='-' ? -next : next; d=base;
        }
    }
    sum=sum*d+n*denominator; denominator*=d;
    const abs=sum<0n ? -sum : sum;
    const cents=(abs*200n+denominator)/(2n*denominator);
    if(cents>99999999999n) throw Error('金额超过单笔上限');
    return Number(sum<0n ? -cents : cents);
}
function totals(rows) {
    let income=0,expense=0;
    for(const row of rows) {
        if(row.kind==='in') income+=row.cents;
        else expense+=row.cents;
    }
    return {income,expense,balance:income-expense};
}
function expensesBy(rows,key) {
    const map = new Map();
    for(const row of rows) if(row.kind==='out') {
        const name=key(row);
        map.set(name,(map.get(name)||0)+row.cents);
    }
    return map;
}
function localISO(date=new Date()) {
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
let amountsHidden=typeof Ledger!=='undefined'&&!!Ledger.masked?.();
function adjustment(original,refundText,paidText){
    function parse(text){
        const raw=text.trim();
        if(!raw)return 0;
        if(!/^(?:\d{1,9}(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw))throw Error('请输入最多两位小数的金额');
        const [a,b='']=raw.split('.');
        return Number(a)*100+Number(b.padEnd(2,'0'));
    }
    const refund=parse(refundText),paid=parse(paidText);
    if(refund+paid>original)throw Error('退款和报销之和不能超过原支出');
    return {refund,paid,net:original-refund-paid};
}
const money = cents => amountsHidden?'••••': (cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
function preferredMeal(meals, hour=new Date().getHours(), minute=new Date().getMinutes()) {
    if (!meals || !meals.length) return '';
    const mins = hour * 60 + minute;
    const target = mins < 630 ? '早餐' : mins < 990 ? '午餐' : '晚餐';
    return meals.includes(target) ? target : meals[0];
}
function appendExpressionKey(current, key, replace=false) {
    const isOp = k => /^[＋−×÷+\-*/]$/.test(k);
    if (key === '⌫') return current.slice(0, -1);
    let base = current;
    if (replace && /^[0-9.]$/.test(key)) base = '';
    if (isOp(key)) {
        if (!base) return '';
        if (isOp(base.slice(-1))) return base.slice(0, -1) + key;
        return base.length < 60 ? base + key : base;
    }
    if (key === '.') {
        const lastNum = base.split(/[＋−×÷+\-*/]/).pop();
        if (lastNum.includes('.')) return base;
        if (!lastNum) return base.length + 2 <= 60 ? base + '0.' : base;
    }
    return base.length < 60 ? base + key : base;
}


