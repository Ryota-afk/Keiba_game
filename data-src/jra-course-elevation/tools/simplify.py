import json,sys,os,statistics as st
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from fit import lsq
C=json.load(open('tools/calib.json')); R=json.load(open('raw_digit.json'))
def dp(pts,tol):
    if len(pts)<3: return pts
    (x0,y0),(x1,y1)=pts[0],pts[-1]
    best=-1;bi=0
    for i in range(1,len(pts)-1):
        x,y=pts[i]
        yl=y0+(y1-y0)*(x-x0)/(x1-x0) if x1!=x0 else y0
        d=abs(y-yl)
        if d>best: best=d;bi=i
    if best>tol: return dp(pts[:bi+1],tol)[:-1]+dp(pts[bi:],tol)
    return [pts[0],pts[-1]]
res={}
for k,c in C.items():
    lap=c['lap']; ay=abs(lsq(c['y'])[0])
    p=sorted((r,h) for r,h,_ in R[k]['pts'])
    # median filter 3 on h
    hs=[q[1] for q in p]
    hm=[hs[i] if not (0<i<len(hs)-1 and abs(hs[i]-hs[i-1])>2*ay and abs(hs[i]-hs[i+1])>2*ay) else (hs[i-1]+hs[i+1])/2 for i in range(len(hs))]
    p=[(p[i][0],hm[i]) for i in range(len(p))]
    # fill gaps at vertical gridlines: intersect lines fitted on each side
    mpx=abs(lsq(c['x'])[0]); add=[]
    for i in range(len(p)-1):
        if p[i+1][0]-p[i][0] > 1.8*mpx:
            L=p[max(0,i-5):i+1]; Rr=p[i+1:i+7]
            if len(L)<4 or len(Rr)<4: continue
            a1,b1=lsq(L); a2,b2=lsq(Rr)
            if abs(a1-a2)<1e-4: continue
            xi=(b2-b1)/(a1-a2)
            if p[i][0]-0.5*mpx < xi < p[i+1][0]+0.5*mpx and abs(a1-a2)*mpx>0.3*ay:
                add.append((xi,a1*xi+b1))
    p=sorted(p+add)
    inside=[q for q in p if 0<=q[0]<=lap]
    h0=st.median([h for r,h in p if r<15]) if any(r<15 for r,h in p) else None
    hL=st.median([h for r,h in p if r>lap-30]) if any(r>lap-30 for r,h in p) else None
    ref=h0
    pts=[(r,h-ref) for r,h in inside]
    pts=[(0.0,0.0)]+[q for q in pts if 3<q[0]<lap-3]+[(lap, 0.0 if k!='niigata_shiba_straight' else (hL-ref))]
    s=dp(pts,1.2*ay)
    # remove short-segment glitches (gridline crossings): vertex with a neighbour closer than 15 m
    changed=True
    while changed:
        changed=False
        for i in range(1,len(s)-1):
            (x0,y0),(x1,y1),(x2,y2)=s[i-1],s[i],s[i+1]
            if min(x1-x0,x2-x1)<15:
                dev=abs(y1-(y0+(y2-y0)*(x1-x0)/(x2-x0)))
                if dev<3*ay:
                    del s[i]; changed=True; break
    # max deviation of polyline vs dense data
    import bisect
    xs=[q[0] for q in s]
    def interp(x):
        j=max(1,min(len(xs)-1,bisect.bisect_left(xs,x)))
        (a,b),(c2,d)=s[j-1],s[j]
        return b+(d-b)*(x-a)/(c2-a) if c2!=a else b
    devs=sorted(abs(h-interp(r)) for r,h in pts)
    p95=devs[int(0.95*len(devs))]; mx=devs[-1]
    res[k]={'lap':lap,'h_goal_raw':round(h0,3),'h_edge_raw':round(hL-ref,3) if hL is not None else None,'m_per_px_y':round(ay,4),'dev_p95':round(p95,3),'dev_max':round(mx,3),
            'pts':[[round(r,1),round(h,2)] for r,h in s],'dense':[[round(r,1),round(h,3)] for r,h in pts]}
    hh=[h for _,h in pts]
    print(f"{k:24s} goalraw={h0:+.2f} edge(rel)={(hL-ref) if hL is not None else float('nan'):+.2f} range={max(hh)-min(hh):.2f} npts={len(s)} p95={p95:.2f} max={mx:.2f}")
json.dump(res,open('simp.json','w'))
