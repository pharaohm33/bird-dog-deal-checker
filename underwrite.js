// Underwrite core. Principal-only: first loan auto-sized at the lowest LTV that covers day-1 cash incl. reserves, then DSCR, day-1 cash flow and a balloon-date sale exit check. Interest-only: leverage is REDUCED to the highest LTV where DSCR, day-1 cash flow and the sale exit all work (most cash left in the deal), then the loan cash must cover seller cash, fees, your 3% and reserves.
var BB_A = { rate:8, amort:30, dscr:1.25, appr:3, saleCost:6, minProfit:5, points:2, tf:2.5, esc1:2, esc2:1.5, other:0, myFee:3, maxLtv:45, stdTerm:15, reserveMonths:6 };
// Double escrow fees as % of price (from the admin template): 1st escrow esc1% of price + 2nd escrow esc2% of the seller note (price minus total down), plus any other costs.
function bbEsc(d,A){ return A.esc1+A.esc2*(1-d.down/100)+(A.other||0); }
// Transactional funding fee, same as the calculator: tf% of the funded gap = price - first loan + closing costs (1st escrow, points, your fee; the 2nd escrow is excluded).
function bbTF(P,L,A){ return A.tf/100*Math.max(0,(P-L)+P*A.esc1/100+A.points/100*L+P*A.myFee/100); }
function bbPmtPI(L,rate,yrs){ var r=rate/1200,n=yrs*12; return r===0?L/n:L*r/(1-Math.pow(1+r,-n)); }
function bbBalPI(L,rate,yrs,mo){ var r=rate/1200,n=yrs*12; return r===0?Math.max(0,L-L/n*mo):L*(Math.pow(1+r,n)-Math.pow(1+r,mo))/(Math.pow(1+r,n)-1); }
function bbMinCF(P){ var pts=[[1e6,0],[5e6,2000],[10e6,5000],[15e6,5000],[30e6,10000],[60e6,20000],[90e6,30000]]; if(P<=pts[0][0]) return 0; for(var k=1;k<pts.length;k++){ if(P<=pts[k][0]){ var a=pts[k-1],b=pts[k]; return a[1]+(b[1]-a[1])*(P-a[0])/(b[0]-a[0]); } } return pts[pts.length-1][1]*P/pts[pts.length-1][0]; }
// Seller balance owed at the balloon date. mode 'io': interest-only, principal due at the balloon. Otherwise: flat monthly principal payment, with any interest rate accruing (simple, on the declining balance) and deferred to the balloon.
function bbOwed(d,principal,T){ if(d.mode==='io') return principal; var n=Math.round(T*12), r=(d.rate||0)/1200, b=principal, acc=0; for(var k=0;k<n;k++){ acc+=b*r; b=Math.max(0,b-d.pmt); } return b+acc; }
function bbExit(d,L,T,A){ var P=d.price, principal=P*(1-d.down/100), V=P*Math.pow(1+A.appr/100,T), net=V*(1-A.saleCost/100), Lb=bbBalPI(L,A.rate,A.amort,T*12), sb=bbOwed(d,principal,T), profit=net-Lb-sb; return {yr:T,profit:profit,pct:profit/P*100,ok:profit/P*100>=A.minProfit,sellerBal:sb,loanBal:Lb}; }
// d: {price,noi,down,fee,pmt,rate,mode,bandMax}; T: balloon term in years (default 15). Returns pass, ltv, minYears (shortest whole-year balloon that still nets the profit floor), exits, notes.
function bbUnderwrite(d,T,A){
  A=A||BB_A; T=T||A.stdTerm; var P=d.price, s=d.down-d.fee;
  if(d.mode==='io'){ d=Object.assign({},d,{pmt:P*(1-d.down/100)*(d.rate||0)/1200}); }
  var out={pass:false,notes:[],exits:[],minYears:null};
  if(d.mode==='io') return bbUnderwriteIO(d,T,A,out);
  // Lowest first-loan LTV whose cash covers seller cash, fees, your 3% and the reserves (reserveMonths of first-loan payment + seller payment).
  var ltv=null, L, pmt1, k;
  for(k=1;k<=Math.round(A.maxLtv*2);k++){ L=P*(k/2)/100; pmt1=bbPmtPI(L,A.rate,A.amort); if(L*(1-A.points/100)>=P*(s+d.fee+A.myFee+bbEsc(d,A))/100+bbTF(P,L,A)+A.reserveMonths*(pmt1+d.pmt)){ ltv=k/2; break; } }
  out.ltv=ltv;
  if(ltv===null){ out.notes.push('Even at the '+A.maxLtv+'% max LTV the first loan cash does not cover the seller, the fees, your 3% and '+A.reserveMonths+' months of reserves.'); return out; }
  L=P*ltv/100; pmt1=bbPmtPI(L,A.rate,A.amort); out.loan=L; out.pmt1=pmt1;
  out.cashAvail=L*(1-A.points/100); out.reserves=A.reserveMonths*(pmt1+d.pmt); out.cashNeed=P*(s+d.fee+A.myFee+bbEsc(d,A))/100+bbTF(P,L,A)+out.reserves; out.surplus=out.cashAvail-out.cashNeed;
  out.dscr=(d.noi/12)/pmt1; out.dscrOk=out.dscr>=A.dscr; if(!out.dscrOk) out.notes.push('First loan debt coverage '+out.dscr.toFixed(2)+'x is under '+A.dscr+'x.');
  out.cf=d.noi/12-pmt1-d.pmt; out.cfMin=bbMinCF(P); out.cfOk=out.cf>=out.cfMin; if(!out.cfOk) out.notes.push('Day-1 cash flow '+Math.floor(out.cf)+'/mo is under the end buyer minimum '+Math.floor(out.cfMin)+'/mo.');
  out.principal=P*(1-d.down/100);
  out.maxLtv=ltv; for(k=Math.round(ltv*2)+1;k<=Math.round(A.maxLtv*2);k++){ var lq=P*(k/2)/100, pq=bbPmtPI(lq,A.rate,A.amort); if((d.noi/12)/pq>=A.dscr&&d.noi/12-pq-d.pmt>=bbMinCF(P)&&bbExit(d,lq,T,A).ok) out.maxLtv=k/2; else break; }
  for(var t=1;t<=A.stdTerm;t++){ if(bbExit(d,L,t,A).ok){ out.minYears=t; break; } }
  var x=bbExit(d,L,T,A); out.exits.push(x); if(!x.ok) out.notes.push('A sale at year '+T+' nets '+x.pct.toFixed(1)+'% of price (needs '+A.minProfit+'%+).');
  out.exitOk=x.ok; out.pass=out.dscrOk&&out.cfOk&&out.exitOk;
  return out;
}
// Interest-only: the seller payment (d.pmt) is the interest on the whole note, so the first loan is sized DOWN until cash flow works.
function bbUnderwriteIO(d,T,A,out){
  var P=d.price, s=d.down-d.fee, best=null, k, l, L, p1, dscr, cf, x;
  for(k=1;k<=Math.round(A.maxLtv*2);k++){ l=k/2; L=P*l/100; p1=bbPmtPI(L,A.rate,A.amort); dscr=(d.noi/12)/p1; cf=d.noi/12-p1-d.pmt; x=bbExit(d,L,T,A);
    if(dscr>=A.dscr&&cf>=bbMinCF(P)&&x.ok) best={ltv:l,L:L,pmt1:p1,dscr:dscr,cf:cf,x:x}; }
  out.cfMin=bbMinCF(P); out.principal=P*(1-d.down/100);
  if(!best){ out.ltv=null; out.notes.push('At this interest-only rate no first loan size works: even with the leverage reduced, day-1 cash flow, debt coverage and the sale exit cannot all pass. Lower the rate or pass.'); return out; }
  out.ltv=best.ltv; out.loan=best.L; out.pmt1=best.pmt1; out.dscr=best.dscr; out.dscrOk=true; out.cf=best.cf; out.cfOk=true; out.exits.push(best.x); out.exitOk=true;
  for(var t=1;t<=A.stdTerm;t++){ if(bbExit(d,best.L,t,A).ok){ out.minYears=t; break; } }
  out.cashAvail=best.L*(1-A.points/100); out.reserves=A.reserveMonths*(best.pmt1+d.pmt);
  out.cashNeed=P*(s+d.fee+A.myFee+bbEsc(d,A))/100+bbTF(P,best.L,A)+out.reserves; out.surplus=out.cashAvail-out.cashNeed; out.cashOk=out.surplus>=0;
  if(!out.cashOk) out.notes.push('The first loan at this leverage ('+best.ltv+'% LTV) does not leave enough cash for the seller, the fees, your 3% and '+A.reserveMonths+' months of reserves (short by '+Math.round(-out.surplus)+').');
  out.pass=out.cashOk; return out;
}
// Highest note interest rate (0.25 steps) that still passes: deferred-to-balloon rate for principal-only, or the interest-only rate (4% cap, and the payment must stay within d.bandMax).
function bbMaxRate(d,T,A){ A=A||BB_A; var best=null, cap=d.mode==='io'?4:15; for(var r=(d.mode==='io'?0.25:0); r<=cap+1e-9; r+=0.25){ var dd=Object.assign({},d,{rate:r}); var u=bbUnderwrite(dd,T,A); var pm=dd.mode==='io'?d.price*(1-d.down/100)*r/1200:dd.pmt; if(u.pass) best=r; else break; } return best; }
