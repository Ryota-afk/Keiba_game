# line-core method: centroid of near-black pixels (profile line) per column
import json,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from grid import load
from fit import lsq
C=json.load(open('tools/calib.json'))
TH=int(sys.argv[1]) if len(sys.argv)>1 else 300
out={}
for k,c in C.items():
    w,h,P=load(f'ppm/{k}.ppm')
    ax,bx=lsq(c['x']); ay,by=lsq(c['y'])
    pa=(0-bx)/ax; pb=(c['lap']-bx)/ax
    lo=min(pa,pb); hi=max(pa,pb)
    for p,_ in c['edge']:
        if p<(lo+hi)/2: lo=max(lo,p)
        else: hi=min(hi,p)
    xl=int(lo)+2; xr=int(hi)-1
    vals=[v for _,v in c['y']]; 
    # plot vertical bounds: from top label row to bottom label row (extend by one step if bottom label missing)
    step=min(abs(a-b) for a,b in zip(sorted(vals),sorted(vals)[1:]))
    ytop=int(min(p for p,_ in c['y']))+2
    ybot=int(max((v-by)/ay for v in [min(vals)-step*3]))  # generous
    ybot=min(ybot,h-1)
    pts=[];miss=0
    for x in range(xl,xr):
        ys=[y for y in range(ytop,ybot) if sum(P(x,y))<TH]
        if not ys: miss+=1; continue
        run=[ys[0]]
        for y in ys[1:]:
            if y-run[-1]<=2: run.append(y)
            else: break
        # include AA neighbours weighted
        y0,y1=run[0]-1,run[-1]+1
        ws=0;wy=0
        for y in range(y0,y1+1):
            d=max(0,TH+150-sum(P(x,y)))
            ws+=d;wy+=d*y
        yl=wy/ws
        pts.append((ax*x+bx, ay*yl+by, 0))
    out[k]={'pts':pts}
    hs=[q[1] for q in pts]
    g=[q[1] for q in pts if q[0]<12]
    print(f"{k:24s} n={len(pts)} miss={miss} goal={sum(g)/len(g) if g else float('nan'):+.2f} range={max(hs)-min(hs):.2f}")
json.dump(out,open('raw_digit2.json','w'))
