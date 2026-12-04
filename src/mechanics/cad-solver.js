// Damped nonlinear least squares for a small, coupled SE(3) repair.
// Residual blocks list only their dependent variables. The normal equations
// are regularized, so redundant constraints and free joint modes are legal.
// Never apply an unconverged estimate to a document.
const norm2=x=>x.reduce((s,v)=>s+v*v,0)
const maxAbs=x=>x.reduce((s,v)=>Math.max(s,Math.abs(v)),0)
function cholesky(A,b,n){
 const L=new Float64Array(n*n)
 for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
  let v=A[i*n+j]
  for(let k=0;k<j;k++)v-=L[i*n+k]*L[j*n+k]
  if(i===j){if(!(v>0)||!Number.isFinite(v))return null;L[i*n+j]=Math.sqrt(v)}
  else L[i*n+j]=v/L[j*n+j]
 }
 const x=new Float64Array(n)
 for(let i=0;i<n;i++){let v=b[i];for(let j=0;j<i;j++)v-=L[i*n+j]*x[j];x[i]=v/L[i*n+i]}
 for(let i=n-1;i>=0;i--){let v=x[i];for(let j=i+1;j<n;j++)v-=L[j*n+i]*x[j];x[i]=v/L[i*n+i]}
 return Array.from(x)
}
// Matrix-free preconditioned CG for large connected groups. J is stored in
// sparse residual rows; the damping term keeps the system positive definite.
function conjugateGradient(rows,diag,g,lambda,{maxSteps,maxWork,signal}){
 const n=g.length,d=Float64Array.from(diag,v=>lambda*Math.max(1,v))
 const x=new Float64Array(n),r=Float64Array.from(g,v=>-v),z=new Float64Array(n),p=new Float64Array(n)
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
 let work=0
 const apply=v=>{
  const out=Float64Array.from(v,(x,i)=>d[i]*x)
  for(const row of rows){
   let a=0
   for(const [k,j] of row){a+=v[k]*j;work++}
   for(const [k,j] of row){out[k]+=a*j;work++}
  }
  return out
 }
 for(let i=0;i<n;i++)p[i]=z[i]=r[i]/(diag[i]+d[i])
 let rz=dot(r,z),initial=Math.sqrt(dot(r,r))
 if(initial<1e-15)return {step:Array.from(x),work}
 for(let k=0;k<maxSteps;k++){
  signal?.throwIfAborted()
  const Ap=apply(p)
  if(work>maxWork)return {step:null,work,limited:true}
  const den=dot(p,Ap)
  if(!(den>0)||!Number.isFinite(den))return {step:null,work}
  const alpha=rz/den
  for(let i=0;i<n;i++){x[i]+=alpha*p[i];r[i]-=alpha*Ap[i]}
  if(Math.sqrt(dot(r,r))<=Math.max(1e-12,initial*1e-8))return {step:Array.from(x),work}
  for(let i=0;i<n;i++)z[i]=r[i]/(diag[i]+d[i])
  const next=dot(r,z),beta=next/rz
  for(let i=0;i<n;i++)p[i]=z[i]+beta*p[i]
  rz=next
 }
 return {step:null,work,limited:true}
}
export function solveConstraintBlocks(blocks,n,{maxIterations=32,maxEvaluations=160000,maxLinearWork=30000000,tolerance=1e-6,difference=1e-5,within=()=>true,allowPartial=false,maxVariables=1536,signal}={}){
 let x=[],evaluations=0,lambda=1e-3,iterations=0,linearWork=0
 if(!Number.isInteger(n)||n<0||n>Math.min(12000,maxVariables))return {ok:false,reason:'variable-limit',iterations,evaluations}
 x=Array(n).fill(0)
 const evaluate=(block,p)=>{
  signal?.throwIfAborted()
  if(++evaluations>maxEvaluations)return null
  const r=block.residual(p)
  return Array.isArray(r)&&r.length&&r.every(Number.isFinite)?r:null
 }
 function all(p){
  const values=[]
  for(const block of blocks){const r=evaluate(block,p);if(!r)return null;values.push(r)}
  return values
 }
 let values=all(x)
 const fail=reason=>({ok:false,reason,iterations,evaluations})
 if(!values)return fail(evaluations>maxEvaluations?'evaluation-limit':'invalid-residual')
 let cost=values.reduce((s,r)=>s+norm2(r),0)
 const initialCost=cost
 // Partial estimates are opt-in and are proposals only. The caller must
 // independently validate the final native geometry and all saved joints.
 const improved=reason=>allowPartial&&initialCost>0&&cost<initialCost*(1-1e-6)
  ?{ok:true,partial:true,reason,x,iterations,evaluations,initialCost,cost}:fail(reason)
 const converged=()=>values.every(r=>maxAbs(r)<=tolerance)
 if(converged())return {ok:true,x,iterations,evaluations,initialCost,cost}
 if(!n)return fail('locked')
 for(;iterations<maxIterations;iterations++){
  signal?.throwIfAborted()
  const dense=n<=144,A=dense?new Float64Array(n*n):null,g=new Float64Array(n),diag=new Float64Array(n),rows=[]
  for(let bi=0;bi<blocks.length;bi++){
   const block=blocks[bi],r=values[bi],columns=[]
   for(const k of [...new Set(block.columns)].sort((a,b)=>a-b)){
    if(!Number.isInteger(k)||k<0||k>=n)return fail('invalid-column')
    // Residual blocks are synchronous and read-only. Perturb one shared
    // scratch vector rather than copying the entire global state per column.
    const old=x[k];let a,b
    try{x[k]=old+difference;a=evaluate(block,x);x[k]=old-difference;b=evaluate(block,x)}finally{x[k]=old}
    if(!a||!b||a.length!==r.length||b.length!==r.length)return evaluations>maxEvaluations?improved('evaluation-limit'):fail('invalid-residual')
    columns.push([k,a.map((v,i)=>(v-b[i])/(2*difference))])
   }
   for(const [k,d] of columns){
    for(let i=0;i<r.length;i++){g[k]+=d[i]*r[i];diag[k]+=d[i]*d[i]}
    if(dense)for(const [j,e] of columns){let v=0;for(let i=0;i<r.length;i++)v+=d[i]*e[i];A[k*n+j]+=v}
   }
   if(!dense)for(let i=0;i<r.length;i++)rows.push(columns.map(([k,d])=>[k,d[i]]).filter(([,v])=>Math.abs(v)>1e-14))
  }
  let accepted=false
  for(let trial=0;trial<8;trial++){
   let step
   if(dense){const damped=A.slice();for(let i=0;i<n;i++)damped[i*n+i]+=lambda*Math.max(1,diag[i]);step=cholesky(damped,Array.from(g,v=>-v),n)}
   else {
    const cg=conjugateGradient(rows,diag,g,lambda,{maxSteps:Math.min(768,n*2),maxWork:maxLinearWork-linearWork,signal})
    linearWork+=cg.work
    if(linearWork>=maxLinearWork)return improved('linear-work-limit')
    step=cg.step
   }
   if(!step||!step.every(Number.isFinite)){lambda*=10;continue}
   const next=x.map((v,i)=>v+step[i])
   if(!within(next)){lambda*=10;continue}
   const r=all(next)
   if(!r)return evaluations>maxEvaluations?improved('evaluation-limit'):fail('invalid-residual')
   const nextCost=r.reduce((s,v)=>s+norm2(v),0)
   if(nextCost<cost){
    x=next;values=r;cost=nextCost;lambda=Math.max(1e-10,lambda/4);accepted=true;break
   }
   lambda*=10
  }
  if(converged())return {ok:true,x,iterations:iterations+1,evaluations,initialCost,cost}
  if(!accepted)return improved('inconsistent-or-stalled')
 }
 return improved('iteration-limit')
}
