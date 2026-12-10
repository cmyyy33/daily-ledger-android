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
const money = cents => (cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});

