import json,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from grid import load
from fit import lsq
C=json.load(open('tools/calib.json'))
def dist(a,b): return sum((x-y)**2 for x,y in zip(a,b))**0.5
out={}
for k,c in C.items():
    w,h,P=load(f'ppm/{k}.ppm')
    ax,bx=lsq(c['x']); ay,by=lsq(c['y'])
    ytop=min(p for p,_ in c['y']); ybot=max(p for p,_ in c['y'])
    # plot y range: extend to top/bottom label rows
    allx=[p for p,_ in c['x']]+[p for p,_ in c['edge']]
    pa=(0-bx)/ax; pb=(c['lap']-bx)/ax
    lo=min(pa,pb); hi=max(pa,pb)
    for p,_ in c['edge']:
        if p<(lo+hi)/2: lo=max(lo,p)
        else: hi=min(hi,p)
    xl=int(lo)+2; xr=int(hi)-1
    # if x for 0 or lap not in edge (fukushima_shiba/straight) fine
    vgrid=[p for p,_ in c['x']]+[p for p,_ in c['edge']]
    # fill colour: mode of colours in bottom band
    from collections import Counter
    cnt=Counter(P(x,y) for x in range(xl,xr) for y in range(int(ybot)-6,int(ybot)-1))
    fill=cnt.most_common(1)[0][0]
    # sky colour: mode in top band
    cnt2=Counter(P(x,y) for x in range(xl,xr) for y in range(int(ytop)+2,int(ytop)+5))
    sky=cnt2.most_common(1)[0][0]
    vals=sorted(v for _,v in c['y']); step=min(b-a for a,b in zip(vals,vals[1:]))
    gridrows=set()
    v=vals[0]-3*step
    while v<=vals[-1]+3*step:
        yy=(v-by)/ay
        for r in (int(yy-1),int(yy),int(yy+1),int(yy+2)):
            if abs(r-yy)<=1.2: gridrows.add(r)
        v+=step
    pts=[]
    for x in range(xl,xr):
        if any(abs(x-g)<=1.6 for g in vgrid): continue
        isf0=[dist(P(x,y),fill)<45 for y in range(h)]
        isf=[isf0[y] or (y in gridrows and dist(P(x,y),sky)>=30 and sum(P(x,y))>250 and any(isf0[y-k] for k in (1,2,3) if y-k>=0) and any(isf0[y+k] for k in (1,2,3) if y+k<h)) for y in range(h)]
        top=None
        for y in range(int(ytop)-3,h-3):
            if isf[y] and isf[y+1] and isf[y+2]:
                top=y;break
        if top is None: continue
        # line pixels just above fill: not sky, not fill
        ws=0;wy=0
        for y in range(top-1,max(top-6,0),-1):
            c0=P(x,y)
            if dist(c0,sky)<30: break
            dk=max(0,sum(sky)-sum(c0))
            ws+=dk;wy+=dk*y
        yl=wy/ws if ws>0 else top-0.5
        pts.append((ax*x+bx, ay*yl+by, ay*(top-0.5)+by))
    out[k]={'fill':fill,'sky':sky,'pts':pts}
    hs=[p[1] for p in pts]
    print(f"{k:24s} fill={fill} sky={sky} n={len(pts)} max={max(hs):.2f} min={min(hs):.2f} range={max(hs)-min(hs):.2f}")
json.dump(out,open('raw_digit.json','w'))
