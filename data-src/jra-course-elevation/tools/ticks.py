import json,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from grid import load
from fit import lsq
C=json.load(open('tools/calib.json'))
out={}
for k,c in C.items():
    w,h,P=load(f'ppm/{k}.ppm')
    ax,bx=lsq(c['x']); ay,by=lsq(c['y'])
    pa=(0-bx)/ax; pb=(c['lap']-bx)/ax; lo,hi=int(min(pa,pb))-3,int(max(pa,pb))+3
    ybot=(min(c['y'],key=lambda q:q[1])[1]-by)  # unused
    ylab=max(p for p,_ in c['y'])
    nonwhite=lambda q: sum(q)<600
    best=None
    for y in range(int(ylab)+8,h-2):
        f=sum(nonwhite(P(x,y)) for x in range(max(lo,0),min(hi,w)))/(hi-lo)
        if f>0.6: best=y;break
    if best is None: print(k,'no arrow row'); continue
    ticks=[]
    for x in range(max(lo,0),min(hi,w)):
        cnt=sum(nonwhite(P(x,y)) for y in range(best-4,best+5) if 0<=y<h)
        if cnt>=6: ticks.append(x)
    # cluster
    cl=[];cur=[]
    for x in ticks:
        if cur and x-cur[-1]>1: cl.append(cur);cur=[]
        cur.append(x)
    if cur: cl.append(cur)
    xs=[sum(q)/len(q) for q in cl]
    rem=[round(ax*x+bx,1) for x in xs]
    out[k]={'arrow_row':best,'ticks_rem':rem}
    print(f"{k:24s} row={best} ticks(rem m)={rem}")
json.dump(out,open('ticks.json','w'),ensure_ascii=False)
